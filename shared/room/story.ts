// The story, host side (ticket ST1; data and rules in shared/story.ts, the plan in docs/spec/story.md). One story per
// crew: chapter, mission and progress live here, are published in the room state and saved with the run. Missions
// finish on story events spotted three ways: messages other modules send (observe), polls once a second, and story
// acts (talking to a story character, the vault). It also runs the scenes between chapters (crew vote skip), the
// story characters (NPCs it spawns where a mission is) and the casino's chapter limits (first in the module list, it
// turns away bets over the chapter's cap before the tables see them).
// Z21: every mission is a GTA Online style job. Nothing counts and no scene plays until a player starts the job (phone >
// Story); the others get an invite and can join or keep free-roaming. Only the job crew's doings count, only they see
// its scene and lines, and everyone in it is paid when it's done.
import type { ClientMsg, RoomState, ServerMsg } from "../protocol";
import { TABLES, VAULT } from "../layout";
import { inHighLimit } from "../house";
import { isLab } from "../lab";
import { RANKS } from "../potions";
import {
  CAMPER_SALE, CAST, CAST_IDLE, CAT_STOOL, CHAPTERS, FREE_PLAY, atFortunePark, NANA, SCENE_LEN, STASH_BUILDING, STORY_DEBT_FIRST,
  goalsOf, jobPay, maxBet, missionAt, needFor, type CastId, type SceneId, type StoryEv,
} from "../story";
import { clamp, num, type Player, type RoomApi, type RoomModule } from "./module";
import type { EconomyModule } from "./economy";
import type { InventoryModule } from "./inventory";
import type { CarsModule } from "./cars";
import type { HomesModule } from "./homes";
import type { PotionEvent, PotionsModule } from "./potions";
import type { RobbingModule } from "./robbing";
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
  /** Start the current job (its chapter scene first, if one waits); joins it if a crewmate already runs it. */
  | { t: "story_start" }
  /** Accept a crewmate's job invite. */
  | { t: "story_join" }
  /** Leave the job (the last one out ends it; progress is kept). */
  | { t: "story_quit" }
  /** Host only (debug): jump to a chapter and mission. */
  | { t: "story_jump"; ch: number; m: number };
export type StoryServerMsg =
  | { t: "story"; ev: "line"; who: string; text: string }
  /** A mission is done; who = the crew members who did a part of it. */
  | { t: "story"; ev: "done"; title: string; who: string[]; pay: number }
  /** A crewmate started a job: join it (phone > Story) or ignore it. */
  | { t: "story"; ev: "invite"; by: string; title: string };

export interface StoryPublic {
  /** Progress per goal: one for a one-step mission, one per part for a crew mission. */
  ch: number; m: number; count: number[]; need: number[];
  /** The scene the job crew is watching: started at room time `at`; votes to skip of `need`. */
  cut: { id: SceneId; at: number; votes: number; need: number } | null;
  /** The chapter's scene, waiting for whoever starts the chapter's first job. */
  pending: SceneId | null;
  /** The job running now: who started it and who is in it (player ids). */
  job: { leader: string; crew: string[] } | null;
}

/** Bet messages and where their stake is. */
const BETS = new Set(["bj_bet", "rl_bet", "play", "horse_bet", "pk_ante", "rr_bet", "wofb_bet"]);
const VAULT_PAY = 5000, VAULT_STARS = 3, ACT_R = 3.5;
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

export class StoryModule implements RoomModule {
  name = "story";
  private api!: RoomApi;
  ch = 1;
  m = 0;
  count: number[] = [0];
  need: number[] = [1];
  private cut: { id: SceneId; at: number; votes: Set<string> } | null = null;
  /** The chapter's scene, waiting for the next job to start. */
  pending: SceneId | null = null;
  /** The job running now (not saved: after a host reload it's one tap to start again; progress is saved). */
  job: { leader: string; crew: Set<string> } | null = null;
  /** Names of the crew members who did part of the current mission (the done line names them). */
  private who = new Set<string>();
  /** npc id -> who, for the story characters out in the world. */
  private cast = new Map<string, CastId>();
  private counted = new Set<string>();
  private lastDebt = -1;
  /** Who paid Sal since the last poll (the done line names them). */
  private payers = new Set<string>();
  /** The mission (ch.m) whose characters are out; "" after a restore, so the next tick puts them back. */
  private castFor = "";
  private nextPoll = 0;

  init(api: RoomApi) {
    this.api = api;
    // EMP1's potion events (DECISIONS 0015): chain whatever hook was there before.
    const pm = api.mod<PotionsModule>("potions");
    if (pm) { const prev = pm.hooks.onEvent; pm.hooks.onEvent = (e) => { prev(e); this.potion(e); }; }
    // ROB1's street robbing (DECISIONS 0018): a pinched pocket counts.
    const rm = api.mod<RobbingModule>("robbing");
    if (rm) { const prev = rm.hooks.onEvent; rm.hooks.onEvent = (e) => { prev(e); if (e.ev === "pinch") this.hit("pinch", 1, e.by); }; }
  }

  private potion(e: PotionEvent) {
    if (e.ev === "sale") { this.hit("sell", 1, e.by); this.hit("camper", 1, e.by); }
    else if (e.ev === "dealer") this.hit("hire", 1, e.by);
  }

  get mission() { return missionAt(this.ch, this.m); }
  private playing() { return this.api.mod<EconomyModule>("economy")?.phase === "playing"; }
  private crew() { return [...this.api.players()].filter((p) => p.connected); }
  private line(to: string | null, who: string, text: string) { this.api.send(to, { t: "story", ev: "line", who, text }); }
  /** A story line for the job crew only: free roamers are never interrupted. */
  private toCrew(who: string, text: string) { for (const id of this.job?.crew ?? []) this.line(id, who, text); }
  /** In the job (true for a by-less event: the crew's state, a collection). */
  private can(p: Player | string | null | undefined) { return !!this.job && (!p || this.job.crew.has(typeof p === "string" ? p : p.id)); }
  /** The job crew who are online. */
  private members() { return this.crew().filter((p) => this.job?.crew.has(p.id)); }

  state(): Partial<RoomState> {
    const c = this.cut;
    return { chapter: this.ch, story: {
      ch: this.ch, m: this.m, count: [...this.count], need: [...this.need],
      cut: c && { id: c.id, at: c.at, votes: c.votes.size, need: this.skipNeed() },
      pending: this.pending,
      job: this.job && { leader: this.job.leader, crew: [...this.job.crew] },
    } };
  }

  // ---------------------------------------------------------------- progress

  /** The current mission still waits for this event (its own, or an unfinished part's). */
  wants(ev: StoryEv) {
    const ms = this.mission;
    return !!ms && goalsOf(ms).some((g, k) => g.ev === ev && this.count[k] < this.need[k]);
  }

  /** A story event happened (amount = how much of it; by = the player who did it, if one did). Only while a job runs,
   *  and only the job crew's doings: a free roamer's sale or stolen car never counts. Missions wait while a scene plays. */
  hit(ev: StoryEv, amount = 1, by?: string | null) {
    const ms = this.mission;
    if (!ms || !this.job || this.cut || this.pending || !this.playing()) return;
    if (by && this.api.player(by) && !this.job.crew.has(by)) return;
    const k = goalsOf(ms).findIndex((g, i) => g.ev === ev && this.count[i] < this.need[i]);
    if (k < 0) return;
    this.count[k] = Math.min(this.need[k], this.count[k] + amount);
    const p = by ? this.api.player(by) : undefined;
    if (p) this.who.add(p.name);
    if (this.count.every((c, i) => c >= this.need[i])) this.complete();
    else this.api.sendState();
  }

  /** The job is done: everyone in it is paid (CO1's 10% crew bonus when there were several), and the next job waits. */
  private complete() {
    const ms = this.mission!, ids = [...this.job!.crew].filter((id) => this.api.player(id)), pay = jobPay(this.ch, ids.length);
    for (const id of ids) this.api.give(id, pay, "story job");
    this.api.send(null, { t: "story", ev: "done", title: ms.title, who: [...this.who], pay });
    if (ms.done) this.toCrew(ms.done[0], ms.done[1]);
    this.job = null;
    this.m++;
    if (this.m >= (CHAPTERS[this.ch - 1]?.missions.length ?? 0)) {
      this.ch++;
      this.m = 0;
      this.pending = (this.ch <= CHAPTERS.length ? CHAPTERS[this.ch - 1].scene : "end") ?? null;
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
    const goals = this.mission ? goalsOf(this.mission) : [];
    this.need = goals.length ? goals.map((g) => needFor(g, this.crew().length)) : [1];
    this.count = this.need.map(() => 0);
    this.who.clear();
    this.counted.clear();
    this.lastDebt = this.api.mod<EconomyModule>("economy")?.debt ?? -1;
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
    if (msg.t === "pay_debt") this.payers.add(p.id); // the economy takes it from here
    switch (msg.t) {
      case "story_act": this.act(p, msg.id); return true;
      case "story_skip": this.vote(p, msg.on === true); return true;
      case "story_start": this.start(p); return true;
      case "story_join": this.join(p); return true;
      case "story_quit": this.quit(p); return true;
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
    const say = (text: string) => { npcs!.say(n.id, text); this.line(p.id, CAST[who].name, text); };
    if (n.mood === "busy" && !n.y) n.ry = Math.atan2(p.x - n.x, p.z - n.z);
    if ((who === "twinA" || who === "twinB") && this.wants("camper") && this.can(p) && !this.pending) {
      const inv = this.api.mod<InventoryModule>("inventory"), s = inv?.inHand(p.id);
      if (s?.id === "potion") {
        inv.takeHand(p.id, 1);
        const value = num(s.data?.value) ? s.data.value : 30;
        this.api.give(p.id, clamp(Math.round(value), 20, 90), "potion sale");
        say(CAMPER_SALE[Math.floor(this.api.rng() * CAMPER_SALE.length)]);
        this.hit("camper", 1, p.id);
        return true;
      }
    } else if (who === "knuckles" && this.wants("knuckles") && this.can(p) && !this.pending) {
      const eco = this.api.mod<EconomyModule>("economy");
      if (this.api.take(p.id, STORY_DEBT_FIRST, "paid Knuckles")) {
        eco.debt = Math.max(0, eco.debt - STORY_DEBT_FIRST);
        this.lastDebt = eco.debt;
        say("Thank you. Sal will be so happy. I might cry anyway.");
        this.hit("knuckles", 1, p.id);
        return true;
      }
      say(`$${STORY_DEBT_FIRST} cash, please. Sell some fizz first. I'll wait. *sniff*`);
      return true;
    } else if (who === "chad" && this.wants("chad_talk") && this.can(p) && !this.pending) {
      say("Okay, okay! I talk! Stop looking at me like that!");
      this.hit("chad_talk", 1, p.id);
      return true;
    }
    say(CAST_IDLE[who][Math.floor(this.api.rng() * CAST_IDLE[who].length)]);
    return true;
  }

  private act(p: Player, id: unknown) {
    const near = (o: { x: number; z: number }, r = ACT_R) => Math.hypot(o.x - p.x, o.z - p.z) <= r;
    if (this.pending || this.cut || !this.can(p)) return;
    if (id === "nana" && this.wants("nana")) {
      const t = TABLES.find((s) => s.id === "bj-2");
      if (t && near(t, t.reach + 1.5)) this.hit("nana", 1, p.id);
    } else if (id === "cat" && this.wants("cat") && near(CAT_STOOL)) this.hit("cat", 1, p.id);
    else if (id === "vault" && this.wants("vault") && near({ x: VAULT.x, z: VAULT.z + 1 })) this.vault(p);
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
    this.hit("vault", 1, p.id);
  }

  private skipNeed() { return Math.floor(this.members().length / 2) + 1; }

  // ---------------------------------------------------------------- jobs

  /** Start the job (a player chose to): the chapter's scene first if one waits, an invite for everyone else. A job a
   *  crewmate is already running is joined instead. */
  private start(p: Player) {
    if (!this.playing() || this.job?.crew.has(p.id)) return;
    if (this.job && this.members().length) return this.join(p);
    if (!this.mission && !this.pending) return;
    this.job = { leader: p.id, crew: new Set([p.id]) };
    if (this.pending) { this.cut = { id: this.pending, at: this.api.now(), votes: new Set() }; this.pending = null; }
    // Nana vouches for the crew, so the dealer mission never waits on a rank they haven't reached.
    const pm = this.api.mod<PotionsModule>("potions");
    if (this.wants("hire") && pm && pm.rep < RANKS[1].rep) pm.addRep(RANKS[1].rep - pm.rep);
    const title = this.mission?.title ?? "The finale";
    for (const q of this.crew()) if (q.id !== p.id) this.api.send(q.id, { t: "story", ev: "invite", by: p.name, title });
    this.api.sendState();
  }

  private join(p: Player) {
    if (!this.job || this.job.crew.has(p.id)) return;
    if (!this.members().length) this.job.leader = p.id; // everyone else went offline: it's yours now
    this.job.crew.add(p.id);
    this.api.sendState();
  }

  /** Leave the job; the last one out ends it (progress stays for next time). */
  private quit(p: Player) {
    if (!this.job?.crew.delete(p.id)) return;
    this.cut?.votes.delete(p.id);
    if (!this.job.crew.size) { this.job = null; this.cut = null; }
    else if (this.job.leader === p.id) this.job.leader = [...this.job.crew][0];
    this.api.sendState();
  }

  private vote(p: Player, on: boolean) {
    if (!this.cut || !this.can(p)) return;
    if (on) this.cut.votes.add(p.id); else this.cut.votes.delete(p.id);
    if (this.cut.votes.size >= this.skipNeed()) this.endCut();
    else this.api.sendState();
  }

  /** The scene is over; the job carries on with its mission (the finale's job ends with it). */
  private endCut() {
    this.cut = null;
    if (!this.mission) this.job = null;
    this.api.sendState();
  }

  private jump(p: Player, ch: unknown, m: unknown) {
    if (p.id !== this.api.hostId() || !Number.isInteger(ch) || !Number.isInteger(m)) return;
    this.ch = clamp(ch as number, 1, FREE_PLAY);
    this.m = clamp(m as number, 0, Math.max(0, (CHAPTERS[this.ch - 1]?.missions.length ?? 1) - 1));
    this.cut = null;
    this.pending = null;
    this.begin();
  }

  /** What other modules said: the events most missions wait for. */
  observe(to: string | null, m: ServerMsg) {
    switch (m.t) {
      case "potion_fx": if (this.api.player(m.id)) this.hit("drink", 1, m.id); break;
      case "car_promoted": this.hit("steal", 1, to); break;
      case "shop": if (m.ev === "robbed") this.hit("rob", 1, m.by); break;
      case "escaped": this.hit("escape", 1, m.id); break;
      case "busted":
        if (this.wants("escape") && this.can(m.id) && !this.pending && !this.cut) { this.toCrew(NANA, "Busted? On my watch? Pay the fine, dear, and let's call that a lesson."); this.hit("escape", 1, m.id); }
        break;
      case "interior": if (m.ev === "looted" && this.api.mod<InteriorsModule>("interiors")?.buildingOf(m.by) === STASH_BUILDING) this.hit("loot_stash", 1, m.by); break;
    }
  }

  /** A job member who drops out stays in the job (a reload comes back to it); only their skip vote goes. */
  onLeave(p: Player) { if (this.cut?.votes.delete(p.id)) this.api.sendState(); }

  // ---------------------------------------------------------------- the clock

  tick(now: number) {
    if (this.cut && (now >= this.cut.at + SCENE_LEN[this.cut.id] * 1000 + 300 || this.cut.votes.size >= this.skipNeed())) this.endCut();
    if (now < this.nextPoll || !this.playing()) return;
    this.nextPoll = now + 1000;
    if (this.castFor !== this.ch + "." + this.m) this.syncCast();
    else if (this.mission?.cast) this.keepCast();
    this.payments(); // keeps the debt mark current; hit() ignores it while no job runs or a scene plays
    const ms = this.mission;
    if (!ms || this.cut || this.pending || !this.job) return;
    const crew = this.members();
    goalsOf(ms).forEach((g, k) => { if (this.count[k] < this.need[k]) this.poll(g.ev, crew); });
  }

  /** Respawn a story character who went missing (a new host, a wander-off): only while their mission runs. */
  private keepCast() {
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (!npcs || !this.mission?.cast) return;
    const ko = goalsOf(this.mission).some((g) => g.ev === "ko_coach" || g.ev === "ko_chad");
    for (const [id, who] of this.cast) {
      const n = npcs.get(id);
      if (ko && this.job && (!n || n.mood === "ko" || n.mood === "dead") && !this.counted.has(id)) {
        this.counted.add(id);
        this.hit(who === "chad" ? "ko_chad" : "ko_coach");
      }
      if (!n && !ko) this.cast.delete(id);
    }
    if (!ko && this.mission?.cast && this.cast.size < this.mission.cast.length) this.syncCast();
  }

  /** Money off the debt counts for "pay Sal": the office, the crew bank's wire, a collection. */
  private payments() {
    const eco = this.api.mod<EconomyModule>("economy");
    // Money off the debt counts when the job crew paid it, or nobody did (a collection); a free roamer's payment doesn't.
    const ids = [...this.payers].filter((id) => this.can(id));
    if (eco && this.lastDebt >= 0 && eco.debt < this.lastDebt && (ids.length || !this.payers.size)) {
      const [first, ...more] = ids;
      for (const id of more) { const q = this.api.player(id); if (q && this.wants("pay_sal")) this.who.add(q.name); }
      this.hit("pay_sal", this.lastDebt - eco.debt, first);
    }
    if (eco) this.lastDebt = eco.debt;
    this.payers.clear();
  }

  /** Missions you can see from the room's state rather than an event. */
  private poll(ev: StoryEv, crew: Player[]) {
    switch (ev) {
      case "brew": { const inv = this.api.mod<InventoryModule>("inventory"), p = crew.find((q) => inv?.has(q.id, "potion")); if (p) this.hit("brew", 1, p.id); break; }
      case "rover_city": { const rv = this.api.mod<CarsModule>("cars")?.rv(); if (rv && atFortunePark(rv.x, rv.z) && Math.abs(rv.speed) < 2) this.hit("rover_city", 1, rv.driver); break; }
      case "own_home": case "lab_gear": {
        const owned = Object.values(this.api.mod<HomesModule>("homes")?.state()?.homes?.owned ?? {});
        if (ev === "own_home" ? owned.length > 0 : owned.some((h) => h.furn.some((f) => isLab(f.kind)))) this.hit(ev);
        break;
      }
      case "mix": if (this.api.mod<PotionsModule>("potions")?.recipes.some((r) => r.mix.length >= 2)) this.hit("mix"); break;
      case "cauldron": if ((this.api.mod<PotionsModule>("potions")?.cauldron ?? 0) >= 1) this.hit("cauldron"); break;
      // Things a crew may have done before the mission asked (Q6 R17: a dealer hired at 60 rep, long before ch3 m5).
      case "hire": if (this.api.mod<PotionsModule>("potions")?.dealers.length) this.hit("hire"); break;
      case "loot_stash": if (this.api.mod<InteriorsModule>("interiors")?.lootedToday(STASH_BUILDING)) this.hit("loot_stash"); break;
      case "pay_sal": if (this.api.mod<EconomyModule>("economy")?.debt! <= 0) this.hit("pay_sal", Infinity); break;
      case "rope": { const p = crew.find((q) => inHighLimit(q.x, q.z)); if (p) this.hit("rope", 1, p.id); break; }
      case "nana": { const p = crew.find((q) => q.seat?.table === "bj-2"); if (p) this.hit("nana", 1, p.id); break; }
      case "sit_high": { const p = crew.find((q) => q.seat && TABLES.find((s) => s.id === q.seat!.table)?.zone === "high"); if (p) this.hit("sit_high", 1, p.id); break; }
    }
  }

  // ---------------------------------------------------------------- save

  /** A scene that was playing comes back as waiting. */
  saveRun() { return { ch: this.ch, m: this.m, count: [...this.count], need: [...this.need], pending: this.cut?.id ?? this.pending }; }

  /** Untrusted (a browser's storage): clamp everything. A scene that was playing is skipped. */
  restoreRun(data: unknown) {
    if (!data || typeof data !== "object") return;
    const d = data as Record<string, unknown>, int = (v: unknown) => (Number.isInteger(v) ? (v as number) : 0);
    this.ch = clamp(int(d.ch) || 1, 1, FREE_PLAY);
    this.m = clamp(int(d.m), 0, Math.max(0, (CHAPTERS[this.ch - 1]?.missions.length ?? 1) - 1));
    const goals = this.mission ? goalsOf(this.mission) : [], arr = (v: unknown) => (Array.isArray(v) ? v : [v]);
    this.need = goals.length ? goals.map((g, k) => clamp(int(arr(d.need)[k]) || needFor(g, 1), 1, 1e6)) : [1];
    this.count = this.need.map((n, k) => clamp(int(arr(d.count)[k]), 0, n));
    if (this.count.every((c, k) => c >= this.need[k])) this.count[0] = this.need[0] - 1; // done missions finish on the next event
    const scenes: unknown[] = ["ch2", "ch3", "ch4", "ch5", "end"];
    this.pending = scenes.includes(d.pending) ? (d.pending as SceneId) : null;
    this.job = null;
    this.who.clear();
    this.cut = null;
    for (const id of this.cast.keys()) this.api.mod<NpcsModule>("npcs")?.remove(id);
    this.cast.clear();
    this.castFor = "";
    this.lastDebt = -1;
  }
}
