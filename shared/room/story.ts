// The story, host side (ticket ST1; data and rules in shared/story.ts, the plan in docs/spec/story.md). One story per
// crew: chapter, mission and progress live here, are published in the room state and saved with the run. Missions
// finish on story events spotted three ways: messages other modules send (observe), polls once a second, and story
// acts (talking to a story character, the vault). It also runs the scenes between chapters (crew vote skip), the
// story characters (NPCs it spawns where a mission is) and the casino's chapter limits (first in the module list, it
// turns away bets over the chapter's cap before the tables see them).
import type { ClientMsg, RoomState, ServerMsg } from "../protocol";
import { TABLES, VAULT } from "../layout";
import { inHighLimit } from "../house";
import { isLab } from "../lab";
import { RANKS } from "../potions";
import {
  CAMPER_SALE, CAST, CAST_IDLE, CAT_STOOL, CHAPTERS, FORTUNE_BAY, FREE_PLAY, NANA, SCENE_LEN, STASH_BUILDING, STORY_DEBT_FIRST,
  maxBet, missionAt, needFor, type CastId, type SceneId, type StoryEv,
} from "../story";
import { clamp, num, type Player, type RoomApi, type RoomModule } from "./module";
import type { EconomyModule } from "./economy";
import type { InventoryModule } from "./inventory";
import type { CarsModule } from "./cars";
import type { HomesModule } from "./homes";
import type { PotionEvent, PotionsModule } from "./potions";
import type { InteriorsModule } from "./interiors";
import type { NpcsModule } from "./npcs";
import type { WantedModule } from "./wanted";
import { timeOfDay, type ClockModule } from "./clock";
import { TALK_RANGE } from "./life";

export type StoryClientMsg =
  /** A story action at a spot: "nana" (her table), "vault", "cat". */
  | { t: "story_act"; id: string }
  /** Vote to skip the scene that's playing (on = holding skip). */
  | { t: "story_skip"; on: boolean }
  /** Host only (debug): jump to a chapter and mission. */
  | { t: "story_jump"; ch: number; m: number };
export type StoryServerMsg = { t: "story"; ev: "line"; who: string; text: string };

export interface StoryPublic {
  ch: number; m: number; count: number; need: number;
  /** The scene everyone is watching: started at room time `at`; votes to skip of `need`. */
  cut: { id: SceneId; at: number; votes: number; need: number } | null;
}

/** Bet messages and where their stake is. */
const BETS = new Set(["bj_bet", "rl_bet", "play", "horse_bet", "pk_ante", "rr_bet", "wofb_bet"]);
const VAULT_PAY = 5000, VAULT_STARS = 3, TIP_MS = 15_000, ACT_R = 3.5;
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

export class StoryModule implements RoomModule {
  name = "story";
  private api!: RoomApi;
  ch = 1;
  m = 0;
  count = 0;
  need = 1;
  private since = 0;
  private tipped = false;
  private cut: { id: SceneId; at: number; votes: Set<string> } | null = null;
  /** npc id -> who, for the story characters out in the world. */
  private cast = new Map<string, CastId>();
  private counted = new Set<string>();
  private lastDebt = -1;
  /** The mission (ch.m) whose characters are out; "" after a restore, so the next tick puts them back. */
  private castFor = "";
  private nextPoll = 0;

  init(api: RoomApi) {
    this.api = api;
    // EMP1's potion events (DECISIONS 0015): chain whatever hook was there before.
    const pm = api.mod<PotionsModule>("potions");
    if (pm) { const prev = pm.hooks.onEvent; pm.hooks.onEvent = (e) => { prev(e); this.potion(e); }; }
  }

  private potion(e: PotionEvent) {
    if (e.ev === "sale") { this.hit("sell"); this.hit("camper"); }
    else if (e.ev === "dealer") this.hit("hire");
  }

  get mission() { return missionAt(this.ch, this.m); }
  private playing() { return this.api.mod<EconomyModule>("economy")?.phase === "playing"; }
  private crew() { return [...this.api.players()].filter((p) => p.connected); }
  private line(to: string | null, who: string, text: string) { this.api.send(to, { t: "story", ev: "line", who, text }); }

  state(): Partial<RoomState> {
    const c = this.cut;
    return { chapter: this.ch, story: { ch: this.ch, m: this.m, count: this.count, need: this.need, cut: c && { id: c.id, at: c.at, votes: c.votes.size, need: this.skipNeed() } } };
  }

  // ---------------------------------------------------------------- progress

  /** A story event happened (amount = how much of it). */
  hit(ev: StoryEv, amount = 1) {
    const ms = this.mission;
    if (!ms || ms.ev !== ev || this.cut || !this.playing()) return;
    this.count = Math.min(this.need, this.count + amount);
    if (this.count >= this.need) this.complete();
    else this.api.sendState();
  }

  private complete() {
    const ms = this.mission!;
    if (ms.done) this.line(null, ms.done[0], ms.done[1]);
    this.m++;
    if (this.m >= (CHAPTERS[this.ch - 1]?.missions.length ?? 0)) {
      this.ch++;
      this.m = 0;
      const scene = this.ch <= CHAPTERS.length ? CHAPTERS[this.ch - 1].scene : "end";
      if (scene) this.cut = { id: scene, at: this.api.now(), votes: new Set() };
      if (this.ch === 2) this.daylight();
      this.api.send(null, { t: "feed", text: this.ch <= CHAPTERS.length ? `Chapter ${this.ch}: ${CHAPTERS[this.ch - 1].title}` : "The story is done. The city is yours.", kind: "big" });
    }
    this.begin();
  }

  /** Rolling into Fortune Bay late would start the city at curfew (Q3 playtest): the crew sleeps in the Rover and
   *  the arrival scene ends at 08:00. Sal's 06:00 collection still happens on the way, as it would have. */
  private daylight() {
    const clock = this.api.mod<ClockModule>("clock"), now = this.api.now();
    if (!clock) return;
    const { day, hour } = timeOfDay(clock.clock, now);
    if (hour >= 6 && hour < 16) return;
    const days = (hour < 6 ? day - 1 : day) + 8 / 24;
    clock.clock = { epoch: Math.round(now - days * clock.clock.dayMs), dayMs: clock.clock.dayMs };
    this.api.send(null, { t: "feed", text: "The crew parked up and slept in the Rover. Fortune Bay, 08:00.", kind: "info" });
  }

  /** Start the current mission: fresh count, its quota for this crew, its characters. */
  private begin() {
    this.count = 0;
    this.need = this.mission ? needFor(this.mission, this.crew().length) : 1;
    this.since = this.api.now();
    this.tipped = false;
    this.counted.clear();
    this.lastDebt = this.api.mod<EconomyModule>("economy")?.debt ?? -1;
    // Nana vouches for the crew, so the dealer mission never waits on a rank they haven't reached.
    const pm = this.api.mod<PotionsModule>("potions");
    if (this.mission?.ev === "hire" && pm && pm.rep < RANKS[1].rep) pm.addRep(RANKS[1].rep - pm.rep);
    this.syncCast();
    this.api.sendState();
  }

  /** Keep the characters this mission wants (Chad stays down between the fight and the talk), spawn the rest. */
  private syncCast() {
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (!npcs) return;
    this.castFor = this.ch + "." + this.m;
    const want = [...(this.mission?.cast ?? [])];
    for (const [id, who] of this.cast) {
      const k = want.findIndex((w) => w.who === who);
      if (k >= 0 && npcs.get(id)) want.splice(k, 1);
      else { this.cast.delete(id); if (npcs.get(id)) npcs.remove(id); }
    }
    for (const w of want) {
      const c = CAST[w.who], n = npcs.spawn("ped", w.x, w.z, { ry: w.ry ?? 0, look: c.look, name: c.name });
      if (!n) continue;
      Object.assign(n, { mood: "busy", anim: w.who === "coach" || w.who === "chad" ? "chat" : "idle", until: Infinity, brave: w.who === "coach" || w.who === "chad" || w.who === "knuckles" });
      this.cast.set(n.id, w.who);
    }
  }

  // ---------------------------------------------------------------- messages

  handle(p: Player, msg: ClientMsg): boolean {
    if (BETS.has(msg.t)) return this.capped(p, msg);
    if (msg.t === "sit") {
      const spot = TABLES.find((s) => s.id === msg.table);
      if (spot?.zone === "high" && this.ch < 4) { this.api.error(p.id, "The high-limit room is closed. Come back later in the story"); return true; }
      return false;
    }
    if (msg.t === "npc_talk") return this.talk(p, msg.id);
    switch (msg.t) {
      case "story_act": this.act(p, msg.id); return true;
      case "story_skip": this.vote(p, msg.on === true); return true;
      case "story_jump": this.jump(p, msg.ch, msg.m); return true;
    }
    return false;
  }

  /** Chapter table limits: same odds, smaller stakes early on. */
  private capped(p: Player, msg: ClientMsg): boolean {
    const amount = (msg as { amount?: unknown }).amount, cap = maxBet(this.ch);
    if (!num(amount) || amount <= cap) return false;
    this.api.error(p.id, `Table limit in chapter ${this.ch}: ${money(cap)} a bet. The limits grow with the story`);
    return true;
  }

  /** Talking to a story character is the mission (true = it was one of ours). */
  private talk(p: Player, id: unknown): boolean {
    const who = typeof id === "string" ? this.cast.get(id) : undefined;
    if (!who) return false;
    const npcs = this.api.mod<NpcsModule>("npcs"), n = npcs?.get(id as string);
    if (!n || Math.hypot(n.x - p.x, n.z - p.z) > TALK_RANGE) return true;
    const ms = this.mission, say = (text: string) => { npcs!.say(n.id, text); this.line(p.id, CAST[who].name, text); };
    if (n.mood === "busy" && !n.y) n.ry = Math.atan2(p.x - n.x, p.z - n.z);
    if ((who === "twinA" || who === "twinB") && ms?.ev === "camper") {
      const inv = this.api.mod<InventoryModule>("inventory"), s = inv?.inHand(p.id);
      if (s?.id === "potion") {
        inv.takeHand(p.id, 1);
        const value = num(s.data?.value) ? s.data.value : 30;
        this.api.give(p.id, clamp(Math.round(value), 20, 90), "potion sale");
        say(CAMPER_SALE[Math.floor(this.api.rng() * CAMPER_SALE.length)]);
        this.hit("camper");
        return true;
      }
    } else if (who === "knuckles" && ms?.ev === "knuckles") {
      const eco = this.api.mod<EconomyModule>("economy");
      if (this.api.take(p.id, STORY_DEBT_FIRST, "paid Knuckles")) {
        eco.debt = Math.max(0, eco.debt - STORY_DEBT_FIRST);
        this.lastDebt = eco.debt;
        say("Thank you. Sal will be so happy. I might cry anyway.");
        this.hit("knuckles");
        return true;
      }
      say(`$${STORY_DEBT_FIRST} cash, please. Sell some fizz first. I'll wait. *sniff*`);
      return true;
    } else if (who === "chad" && ms?.ev === "chad_talk") {
      say("Okay, okay! I talk! Stop looking at me like that!");
      this.hit("chad_talk");
      return true;
    }
    say(CAST_IDLE[who][Math.floor(this.api.rng() * CAST_IDLE[who].length)]);
    return true;
  }

  private act(p: Player, id: unknown) {
    const near = (o: { x: number; z: number }, r = ACT_R) => Math.hypot(o.x - p.x, o.z - p.z) <= r;
    const ev = this.mission?.ev;
    if (id === "nana" && ev === "nana") {
      const t = TABLES.find((s) => s.id === "bj-2");
      if (t && near(t, t.reach + 1.5)) this.hit("nana");
    } else if (id === "cat" && ev === "cat" && near(CAT_STOOL)) this.hit("cat");
    else if (id === "vault" && ev === "vault" && near({ x: VAULT.x, z: VAULT.z + 1 })) this.vault(p);
  }

  /** The heist: the crew's IOU is shredded (debt cleared), cash for whoever cracked it, and the alarm. */
  private vault(p: Player) {
    const eco = this.api.mod<EconomyModule>("economy");
    eco.debt = 0;
    this.lastDebt = 0;
    if (!eco.cleared) {
      eco.cleared = true;
      this.api.send(null, { t: "debt_cleared" });
      this.api.send(null, { t: "feed", text: "DEBT CLEARED! The crew's IOU is confetti.", kind: "big" });
    }
    this.api.give(p.id, VAULT_PAY, "the Owner's vault");
    this.api.mod<WantedModule>("wanted")?.set(p.id, VAULT_STARS);
    this.hit("vault");
  }

  private skipNeed() { return Math.floor(this.crew().length / 2) + 1; }

  private vote(p: Player, on: boolean) {
    if (!this.cut) return;
    if (on) this.cut.votes.add(p.id); else this.cut.votes.delete(p.id);
    if (this.cut.votes.size >= this.skipNeed()) this.endCut();
    else this.api.sendState();
  }

  private endCut() {
    this.cut = null;
    this.since = this.api.now();
    this.api.sendState();
  }

  private jump(p: Player, ch: unknown, m: unknown) {
    if (p.id !== this.api.hostId() || !Number.isInteger(ch) || !Number.isInteger(m)) return;
    this.ch = clamp(ch as number, 1, FREE_PLAY);
    this.m = clamp(m as number, 0, Math.max(0, (CHAPTERS[this.ch - 1]?.missions.length ?? 1) - 1));
    this.cut = null;
    this.begin();
  }

  /** What other modules said: the events most missions wait for. */
  observe(to: string | null, m: ServerMsg) {
    switch (m.t) {
      case "potion_fx": if (this.api.player(m.id)) this.hit("drink"); break;
      case "car_promoted": this.hit("steal"); break;
      case "shop": if (m.ev === "robbed") this.hit("rob"); break;
      case "escaped": this.hit("escape"); break;
      case "busted":
        if (this.mission?.ev === "escape") { this.line(null, NANA, "Busted? On my watch? Pay the fine, dear, and let's call that a lesson."); this.hit("escape"); }
        break;
      case "interior": if (m.ev === "looted" && this.api.mod<InteriorsModule>("interiors")?.buildingOf(m.by) === STASH_BUILDING) this.hit("loot_stash"); break;
    }
  }

  onLeave(p: Player) { if (this.cut?.votes.delete(p.id)) this.api.sendState(); }

  // ---------------------------------------------------------------- the clock

  tick(now: number) {
    if (this.cut && (now >= this.cut.at + SCENE_LEN[this.cut.id] * 1000 + 300 || this.cut.votes.size >= this.skipNeed())) this.endCut();
    if (now < this.nextPoll || !this.playing()) return;
    this.nextPoll = now + 1000;
    if (this.castFor !== this.ch + "." + this.m) this.syncCast();
    else if (this.mission?.cast) this.keepCast();
    const ms = this.mission;
    if (!ms || this.cut) return;
    const crew = this.crew(), ev = ms.ev;
    if (ev === "escape" && !this.tipped && now - this.since > TIP_MS) this.tipOff(crew);
    this.poll(ev, crew);
  }

  /** Respawn a story character who went missing (a new host, a wander-off): only while their mission runs. */
  private keepCast() {
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (!npcs || !this.mission?.cast) return;
    const ko = this.mission.ev === "ko_coach" || this.mission.ev === "ko_chad";
    for (const [id, who] of this.cast) {
      const n = npcs.get(id);
      if (ko && (!n || n.mood === "ko" || n.mood === "dead") && !this.counted.has(id)) {
        this.counted.add(id);
        if (who === "chad" ? this.mission.ev === "ko_chad" : who === "coach" && this.mission.ev === "ko_coach") this.hit(who === "chad" ? "ko_chad" : "ko_coach");
      }
      if (!n && !ko) this.cast.delete(id);
    }
    if (!ko && this.mission?.cast && this.cast.size < this.mission.cast.length) this.syncCast();
  }

  /** Nana's "here come the police": nobody had stars when the mission started, so someone gets a tip-off. */
  private tipOff(crew: Player[]) {
    this.tipped = true;
    const wanted = this.api.mod<WantedModule>("wanted");
    if (!wanted || crew.some((p) => wanted.stars(p.id) > 0)) return;
    const out = crew.filter((p) => !p.realm);
    const p = out[Math.floor(this.api.rng() * out.length)];
    if (p) wanted.alarm({ kind: "fizz", x: p.x, z: p.z, by: p.id });
  }

  private poll(ev: StoryEv, crew: Player[]) {
    const eco = this.api.mod<EconomyModule>("economy");
    if (eco && this.lastDebt >= 0 && eco.debt < this.lastDebt) this.hit("pay_sal", this.lastDebt - eco.debt); // the office, a collection, the bank...
    if (eco) this.lastDebt = eco.debt;
    switch (ev) {
      case "brew": { const inv = this.api.mod<InventoryModule>("inventory"); if (crew.some((p) => inv?.has(p.id, "potion"))) this.hit("brew"); break; }
      case "rover_city": { const rv = this.api.mod<CarsModule>("cars")?.rv(); if (rv && Math.hypot(rv.x - FORTUNE_BAY.x, rv.z - FORTUNE_BAY.z) < 80 && Math.abs(rv.speed) < 2) this.hit("rover_city"); break; }
      case "own_home": case "lab_gear": {
        const owned = Object.values(this.api.mod<HomesModule>("homes")?.state()?.homes?.owned ?? {});
        if (ev === "own_home" ? owned.length > 0 : owned.some((h) => h.furn.some((f) => isLab(f.kind)))) this.hit(ev);
        break;
      }
      case "mix": if (this.api.mod<PotionsModule>("potions")?.recipes.some((r) => r.mix.length >= 2)) this.hit("mix"); break;
      case "cauldron": if ((this.api.mod<PotionsModule>("potions")?.cauldron ?? 0) >= 1) this.hit("cauldron"); break;
      case "rope": if (crew.some((p) => inHighLimit(p.x, p.z))) this.hit("rope"); break;
      case "nana": if (crew.some((p) => p.seat?.table === "bj-2")) this.hit("nana"); break;
      case "sit_high": if (crew.some((p) => p.seat && TABLES.find((s) => s.id === p.seat!.table)?.zone === "high")) this.hit("sit_high"); break;
    }
  }

  // ---------------------------------------------------------------- save

  saveRun() { return { ch: this.ch, m: this.m, count: this.count, need: this.need }; }

  /** Untrusted (a browser's storage): clamp everything. A scene that was playing is skipped. */
  restoreRun(data: unknown) {
    if (!data || typeof data !== "object") return;
    const d = data as Record<string, unknown>, int = (v: unknown) => (Number.isInteger(v) ? (v as number) : 0);
    this.ch = clamp(int(d.ch) || 1, 1, FREE_PLAY);
    this.m = clamp(int(d.m), 0, Math.max(0, (CHAPTERS[this.ch - 1]?.missions.length ?? 1) - 1));
    this.need = clamp(int(d.need) || 1, 1, 1e6);
    this.count = clamp(int(d.count), 0, this.need - 1);
    this.cut = null;
    for (const id of this.cast.keys()) this.api.mod<NpcsModule>("npcs")?.remove(id);
    this.cast.clear();
    this.castFor = "";
    this.lastDebt = -1;
  }
}
