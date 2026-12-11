// Street robbing (ticket ROB1; rules in shared/robbing.ts, research docs/research/robbing-police-empire.md section 1).
// Pickpocket: sneak up behind a passer-by (hold C), E: rounds of a sweeping-arrow minigame, one green zone per thing in
// their pockets; a hit takes it (they keep checking their phone), a miss and they glare, phone the police facing you
// or square up. Bystanders and cops looking your way may spot a pinch. A crewmate chatting to them widens the zones.
// Mug: aim a weapon at someone: hands up and their wallet hits the ground (everyone sees the cash drop), or they run,
// fight, draw or scream. Knock someone out (punches / bat) and they sleep 20 s: search their pockets (they spill out).
// Victims remember you: no potion deals, and they phone the police when they see you again for a few minutes.
// Police only through the wanted API (crime / alarm). Story hooks: hooks.onEvent (ST1 chains it).

import type { ClientMsg } from "../protocol";
import { ITEMS } from "../items";
import { COWER_MS, FIGHT_MS, FLEE_MS, type Npc } from "../npc/sim";
import { SHOUT } from "../npc/life";
import { BEHIND_DOT, CALL_MS, GRUDGE_MS, GRUDGE_R, HAND_MS, LAG_MS, LINES, MUG_R, PINCH_R, ROUND_MS, STREET_KO_MS, caughtReply, isNight, muggedReply, pocketsFor, spots, sweep, zoneAt, zonesFor, type Caught, type Loot, type Mugged } from "../robbing";
import type { CrimeKind, NpcsModule } from "./npcs";
import type { EconomyModule } from "./economy";
import type { InventoryModule } from "./inventory";
import type { InteriorsModule } from "./interiors";
import { interiorFor } from "../interiors";
import { shopKindOf } from "../shops/catalog";
import { TALK_RANGE, type LifeModule } from "./life";
import { clearLine, type WantedModule } from "./wanted";
import { clamp, inVehicle, num, type Player, type RoomApi, type RoomModule } from "./module";
import type { ServerMsg } from "../protocol";

export type RobbingClientMsg =
  /** Start pickpocketing npc (from behind, sneaking). */
  | { t: "rob_pinch"; npc: string }
  /** Stop the arrow ms into the current round (the client's clock since the round arrived). */
  | { t: "rob_grab"; ms: number }
  /** Walk away from a pickpocket. */
  | { t: "rob_quit" }
  /** I'm aiming a weapon at npc (sent while aiming, ~2 Hz). */
  | { t: "rob_mug"; npc: string }
  /** Go through a knocked-out person's pockets. */
  | { t: "rob_search"; npc: string };

export type RobbingServerMsg =
  /** To the thief: a pickpocket round over what's left in their pockets, one [centre, width] green zone per item. */
  | { t: "rob"; ev: "round"; by: string; npc: string; loot: Loot[]; zones: [number, number][] }
  /** Everyone: a pinch landed (pos = where the arrow stopped). */
  | { t: "rob"; ev: "pinched"; by: string; npc: string; loot: Loot; pos: number }
  /** Everyone: they felt it, and how they react. */
  | { t: "rob"; ev: "caught"; by: string; npc: string; outcome: Caught | "spotted"; pos: number }
  /** To the thief: the pickpocket is over (pockets empty, walked off, timed out). */
  | { t: "rob"; ev: "end"; by: string; npc: string }
  /** Everyone: a weapon pointed at them, and what they do. */
  | { t: "rob"; ev: "mug"; by: string; npc: string; reply: Mugged }
  /** Everyone: they threw their wallet down (cash on the ground in front of them). */
  | { t: "rob"; ev: "mugged"; by: string; npc: string; cash: number }
  /** Everyone: a knocked-out person's pockets spilled out (cash and items on the ground). */
  | { t: "rob"; ev: "searched"; by: string; npc: string; cash: number; items: number };

/** Story / game events (ST1 chains hooks.onEvent). first = the crew's first of that kind. */
export type RobEvent =
  | { ev: "pinch"; by: string; npc: string; loot: Loot; first: boolean }
  | { ev: "caught"; by: string; npc: string; outcome: Caught | "spotted" }
  | { ev: "mug"; by: string; npc: string; cash: number; first: boolean }
  | { ev: "search"; by: string; npc: string; first: boolean };

const TARGETS = new Set(["ped", "customer", "cop"]);
const CALM = new Set(["walk", "idle", "busy", "film"]);
const up = (n: Npc) => n.mood !== "ko" && n.mood !== "dead";
const pick = <T>(a: readonly T[], r: number) => a[Math.min(a.length - 1, Math.floor(r * a.length))];

interface Round { npc: string; t0: number; zones: [number, number][]; loot: Loot[] }
/** AC1: how far a pickpocket stop's lag may wander from the player's usual one (network jitter). */
export const LAG_JITTER_MS = 120;
interface Mug { by: string; at: number; reply: Mugged; paid: boolean }

export class RobbingModule implements RoomModule {
  name = "robbing";
  /** ST1 and others chain this (keep calling the previous one). */
  hooks = { onEvent: (_e: RobEvent) => {} };
  /** Crew totals (saved): first pinch / mugging / search for the story. */
  stats = { pinches: 0, mugs: 0, searches: 0 };
  private api!: RoomApi;
  /** NPC id -> what's left in their pockets (rolled the first time someone reaches in). */
  private pockets = new Map<string, Loot[]>();
  private rounds = new Map<string, Round>();
  /** Player id -> their usual pickpocket lag (ms, host time minus their arrow stop; AC1). */
  private lag = new Map<string, number>();
  private mugs = new Map<string, Mug>();
  /** People on the phone to the police about a player: reported at `at` if still on the phone. */
  private calls: { npc: string; pid: string; at: number; kind: CrimeKind }[] = [];
  /** NPC id -> who they're angry at, until when, and when they may call again. */
  private grudges = new Map<string, { pid: string; until: number; next: number }>();
  /** NPC id -> the player who last hurt them (who they wake up angry at). */
  private lastBy = new Map<string, string>();
  private lastTick = 0;
  private lastSweep = 0;

  init(api: RoomApi) {
    this.api = api;
    const npcs = this.npcs();
    if (!npcs) return;
    const prev = npcs.hooks.onCrime;
    npcs.hooks.onCrime = (c) => {
      prev(c);
      if (!c.vid || !this.api.player(c.by)) return;
      this.lastBy.set(c.vid, c.by);
      const n = npcs.get(c.vid), now = this.api.now();
      // A passer-by knocked out sleeps long enough to be searched (cops and goons keep the short knock-out).
      if (n && n.mood === "ko" && (n.kind === "ped" || n.kind === "customer") && n.until < now + STREET_KO_MS) n.until = now + STREET_KO_MS;
    };
  }

  private npcs() { return this.api.mod<NpcsModule>("npcs"); }
  private wanted() { return this.api.mod<WantedModule>("wanted"); }
  private inv() { return this.api.mod<InventoryModule>("inventory"); }
  private send(msg: ServerMsg, to: string | null = null) { this.api.send(to, msg); }
  private say(n: Npc, lines: readonly string[]) { this.npcs()?.say(n.id, pick(lines, this.api.rng())); }
  private emit(e: RobEvent) { this.hooks.onEvent(e); }
  private hour() { return this.api.mod<LifeModule>("life")?.hour() ?? 12; }

  handle(p: Player, m: ClientMsg): boolean {
    switch (m.t) {
      case "rob_pinch": this.pinch(p, m.npc); return true;
      case "rob_grab": this.grab(p, m.ms); return true;
      case "rob_quit": this.end(p.id); return true;
      case "rob_mug": this.mug(p, m.npc); return true;
      case "rob_search": this.search(p, m.npc); return true;
    }
    return false;
  }

  /** What's left in n's pockets (rolled once: their cash and a few things). */
  private pocketsOf(n: Npc): Loot[] {
    let l = this.pockets.get(n.id);
    if (!l) this.pockets.set(n.id, (l = pocketsFor(n.person?.cash ?? 5 + Math.floor(this.api.rng() * 40), n.kind === "cop", () => this.api.rng())));
    return l;
  }

  /** Take one thing out of n's pockets into p's (cash to their wallet; what doesn't fit drops at their feet). */
  private take(p: Player, n: Npc, l: Loot) {
    const left = this.pocketsOf(n);
    left.splice(left.indexOf(l), 1);
    if (l.id === "cash") {
      this.api.give(p.id, l.n, "pickpocketed");
      if (n.person) n.person.cash = 0;
      return;
    }
    const over = this.inv()?.add(p.id, l.id, l.n) ?? l.n;
    if (over) this.inv()?.dropAt(p.x, p.z, { id: l.id, n: over });
  }

  /** n remembers p as the one who robbed them (no potion deals, phone calls on sight). */
  private remember(n: Npc, pid: string) {
    (n.mem ??= {})[pid] = "robbed";
    (n.prov ??= {})[pid] = (n.prov[pid] ?? 0) + 1;
    this.grudges.set(n.id, { pid, until: this.api.now() + GRUDGE_MS, next: this.api.now() + 20_000 });
  }

  /** n phones the police about p, facing them: reported after CALL_MS unless they're knocked out, scared or held up. */
  private phone(n: Npc, p: Player, kind: CrimeKind) {
    const now = this.api.now();
    Object.assign(n, { mood: "film", anim: "phone", gawk: false, fromX: p.x, fromZ: p.z, until: now + CALL_MS + 2000, target: undefined });
    this.calls.push({ npc: n.id, pid: p.id, at: now + CALL_MS, kind });
  }

  // ---------------------------------------------------------------- pickpocketing

  private pinch(p: Player, id: unknown) {
    const n = typeof id === "string" ? this.npcs()?.get(id) : undefined;
    if (!n || !TARGETS.has(n.kind) || !CALM.has(n.mood) || p.inCar || p.aboard || this.rounds.has(p.id)) return;
    if (p.anim !== "sneak") return this.api.error(p.id, "Sneak up on them first (hold C)");
    const dx = p.x - n.x, dz = p.z - n.z, d = Math.hypot(dx, dz) || 1;
    if (d > PINCH_R + 0.5) return this.api.error(p.id, `Get closer to ${n.name}`);
    if ((Math.sin(n.ry) * dx + Math.cos(n.ry) * dz) / d >= BEHIND_DOT) return this.api.error(p.id, `${n.name} can see you: get behind them`);
    if ([...this.rounds.values()].some((r) => r.npc === n.id)) return this.api.error(p.id, "Someone's already in their pockets");
    if (!this.pocketsOf(n).length) return this.api.error(p.id, `${n.name}'s pockets are empty`);
    this.round(p, n);
  }

  /** A round over what's left: they stop to check their phone (oblivious) while the arrow sweeps. */
  private round(p: Player, n: Npc) {
    const now = this.api.now(), loot = this.pocketsOf(n);
    const zones = zonesFor(loot, { cop: n.kind === "cop", distracted: this.distracted(n, p) }, () => this.api.rng());
    this.rounds.set(p.id, { npc: n.id, t0: now, zones, loot: [...loot] });
    if (n.mood === "walk" || n.mood === "idle") Object.assign(n, { mood: "busy", anim: "phone" });
    if (n.until !== Infinity) n.until = Math.max(n.until, now + ROUND_MS + 500);
    this.send({ t: "rob", ev: "round", by: p.id, npc: n.id, loot: [...loot], zones }, p.id);
  }

  /** A crewmate chatting to them: they face someone else in the crew, close, mid-conversation. */
  private distracted(n: Npc, thief: Player): boolean {
    if (n.anim !== "chat") return false;
    for (const q of this.api.players()) {
      if (q === thief || !q.connected) continue;
      const dx = q.x - n.x, dz = q.z - n.z, d = Math.hypot(dx, dz) || 1;
      if (d < TALK_RANGE + 0.5 && (Math.sin(n.ry) * dx + Math.cos(n.ry) * dz) / d > 0.6) return true;
    }
    return false;
  }

  private grab(p: Player, ms: unknown) {
    const r = this.rounds.get(p.id), n = r && this.npcs()?.get(r.npc);
    if (!r || !num(ms)) return;
    if (!n || !CALM.has(n.mood) || Math.hypot(p.x - n.x, p.z - n.z) > PINCH_R + 1.2 || p.inCar) return this.end(p.id);
    const el = this.api.now() - r.t0;
    // The client times its own arrow; its lag (host time - client stop) is a round trip, steady for an honest player.
    // AC1: after the first stop the lag must stay within LAG_JITTER_MS of this player's usual one, so a cheat no longer
    // picks the best moment out of the whole LAG_MS window (half the bar).
    // shortcut: a cheat still gets 2 x LAG_JITTER_MS of choice; run the arrow on the host clock if that is ever abused.
    const usual = this.lag.get(p.id), lo = usual === undefined ? el - LAG_MS : el - Math.min(LAG_MS, usual + LAG_JITTER_MS);
    const stop = clamp(ms, lo, usual === undefined ? el + 50 : Math.min(el + 50, el - usual + LAG_JITTER_MS));
    this.lag.set(p.id, usual === undefined ? el - stop : usual * 0.7 + (el - stop) * 0.3);
    const pos = sweep(stop), i = zoneAt(r.zones, pos);
    if (i < 0) return this.caught(p, n, pos);
    const l = r.loot[i];
    this.take(p, n, l);
    this.stats.pinches++;
    this.send({ t: "rob", ev: "pinched", by: p.id, npc: n.id, loot: l, pos });
    this.emit({ ev: "pinch", by: p.id, npc: n.id, loot: l, first: this.stats.pinches === 1 });
    if (this.seen(p, n)) return;
    if (this.pocketsOf(n).length) this.round(p, n);
    else this.end(p.id);
  }

  /** The pickpocket is over: they carry on with their day. */
  private end(pid: string) {
    const r = this.rounds.get(pid);
    if (!r) return;
    this.rounds.delete(pid);
    const n = this.npcs()?.get(r.npc);
    if (n && n.mood === "busy" && n.anim === "phone" && n.until !== Infinity) n.until = Math.min(n.until, this.api.now() + 1500);
    this.send({ t: "rob", ev: "end", by: pid, npc: r.npc }, pid);
  }

  /** Red: they felt it. A cop always calls it in; anyone else glares and stomps off, phones the police or squares up. */
  private caught(p: Player, n: Npc, pos: number) {
    this.rounds.delete(p.id);
    const now = this.api.now(), rng = () => this.api.rng();
    const outcome: Caught = n.kind === "cop" ? "call" : caughtReply(n.person, rng);
    this.remember(n, p.id);
    if (!n.y) n.ry = Math.atan2(p.x - n.x, p.z - n.z);
    this.send({ t: "rob", ev: "caught", by: p.id, npc: n.id, outcome, pos });
    this.emit({ ev: "caught", by: p.id, npc: n.id, outcome });
    if (n.kind === "cop") { this.say(n, LINES.copSaw); this.wanted()?.alarm({ kind: "pickpocket", x: p.x, z: p.z, by: p.id }); return; }
    if (outcome === "glare") { this.say(n, LINES.glare); Object.assign(n, { mood: "flee", anim: "run", fromX: p.x, fromZ: p.z, until: now + 3500 }); }
    else if (outcome === "call") { this.say(n, LINES.call); this.phone(n, p, "pickpocket"); }
    else { this.say(n, LINES.fight); Object.assign(n, { mood: "fight", anim: "aimMelee", target: p.id, drawn: false, until: now + 6000 }); } // a slap fight, no guns
    this.copsSee(p);
  }

  /** Cops looking this way see whatever p just did. true = someone did. */
  private copsSee(p: Player): boolean {
    for (const c of this.npcs()?.all() ?? []) {
      if ((c.kind !== "cop" && c.kind !== "army") || !up(c)) continue;
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1;
      if (!spots(true, d, (Math.sin(c.ry) * dx + Math.cos(c.ry) * dz) / d, isNight(this.hour()), () => 0) || !clearLine(c.x, c.z, p.x, p.z)) continue;
      this.say(c, LINES.copSaw);
      this.wanted()?.alarm({ kind: "pickpocket", x: p.x, z: p.z, by: p.id });
      return true;
    }
    return false;
  }

  /** A pinch that landed: did a cop or a bystander see it? A bystander shouts and phones the police; the victim knows. */
  private seen(p: Player, n: Npc): boolean {
    if (this.copsSee(p)) { this.caughtBy(p, n); return true; }
    const night = isNight(this.hour()), rng = () => this.api.rng();
    for (const o of this.npcs()?.all() ?? []) {
      if (o === n || !o.person || !CALM.has(o.mood) || o.mood === "film") continue;
      const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz) || 1;
      if (d > 8 || !spots(false, d, (Math.sin(o.ry) * dx + Math.cos(o.ry) * dz) / d, night, rng) || !clearLine(o.x, o.z, p.x, p.z)) continue;
      this.say(o, LINES.spotted);
      this.phone(o, p, "pickpocket");
      this.caughtBy(p, n);
      return true;
    }
    return false;
  }

  /** Someone else blew the whistle: the round ends and the victim turns round, knowing who it was. */
  private caughtBy(p: Player, n: Npc) {
    this.rounds.delete(p.id);
    this.remember(n, p.id);
    if (!n.y) n.ry = Math.atan2(p.x - n.x, p.z - n.z);
    if (n.mood === "busy" && n.until !== Infinity) Object.assign(n, { anim: "handsUp", until: this.api.now() + 1500 });
    this.send({ t: "rob", ev: "caught", by: p.id, npc: n.id, outcome: "spotted", pos: -1 });
    this.emit({ ev: "caught", by: p.id, npc: n.id, outcome: "spotted" });
  }

  // ---------------------------------------------------------------- mugging

  private mug(p: Player, id: unknown) {
    const n = typeof id === "string" ? this.npcs()?.get(id) : undefined, now = this.api.now();
    if (!n || (n.kind !== "ped" && n.kind !== "customer") || !up(n) || p.inCar || p.aboard) return;
    const b = this.api.mod<InteriorsModule>("interiors")?.buildingOf(p.id) ?? -1;
    if (b >= 0 && shopKindOf(interiorFor(b))) return; // in a shop a drawn gun is for the till (shop_rob), not the customers (Q7)
    const held = this.inv()?.inHand(p.id);
    if (!held || ITEMS[held.id].kind !== "weapon" || Math.hypot(p.x - n.x, p.z - n.z) > MUG_R) return;
    const m = this.mugs.get(n.id);
    if (m) { // still pointing it at them: hands stay up
      if (m.by === p.id && n.mood === "cower") n.until = Math.max(n.until, now + COWER_MS);
      return;
    }
    if (n.mood === "fight" || n.mood === "flee" || n.mood === "cower") return; // already reacting to something
    if ((n.mem?.[p.id] === "robbed") && !this.pocketsOf(n).length) { // nothing left: hands up, nothing to give
      Object.assign(n, { mood: "cower", anim: "handsUp", fromX: p.x, fromZ: p.z, until: now + COWER_MS });
      return this.say(n, LINES.again);
    }
    const reply = muggedReply(n.person, () => this.api.rng());
    this.remember(n, p.id);
    this.mugs.set(n.id, { by: p.id, at: now, reply, paid: false });
    // Everyone near sees it (they flee, film, phone it in); the victim calls once you're 5 m+ away (wanted's hold-up rule).
    this.wanted()?.crime({ kind: "rob", x: n.x, z: n.z, by: p.id, victim: n.kind, vid: n.id });
    if (!n.y) n.ry = Math.atan2(p.x - n.x, p.z - n.z);
    const base = { fromX: p.x, fromZ: p.z, target: undefined as string | undefined };
    switch (reply) {
      case "comply": Object.assign(n, base, { mood: "cower", anim: "handsUp", until: now + HAND_MS + COWER_MS }); this.say(n, LINES.comply); break;
      case "run": Object.assign(n, base, { mood: "flee", anim: "run", until: now + FLEE_MS }); this.say(n, LINES.run); break;
      case "scream": Object.assign(n, base, { mood: "flee", anim: "run", until: now + FLEE_MS }); this.say(n, LINES.scream); break;
      case "fight": Object.assign(n, base, { mood: "fight", anim: "aimMelee", target: p.id, drawn: false, until: now + FIGHT_MS }); this.say(n, SHOUT.shoveBack); break;
      case "draw": Object.assign(n, base, { mood: "fight", anim: "aimPistol", target: p.id, drawn: true, until: now + FIGHT_MS, lastSwing: now + 300 }); this.say(n, SHOUT.draw); break; // first shot ~1.3 s later: time to run
    }
    this.send({ t: "rob", ev: "mug", by: p.id, npc: n.id, reply });
  }

  /** Hands up long enough: the wallet hits the ground in front of them (and sometimes their phone). */
  private payUp(now: number) {
    for (const [id, m] of this.mugs) {
      const n = this.npcs()?.get(id), p = this.api.player(m.by);
      if (!n || now - m.at > 60_000) { this.mugs.delete(id); continue; }
      if (m.paid || m.reply !== "comply" || now - m.at < HAND_MS) continue;
      m.paid = true;
      if (!p || n.mood !== "cower" || Math.hypot(p.x - n.x, p.z - n.z) > MUG_R + 2) continue; // you left, or they bolted
      const wallet = this.pocketsOf(n).find((l) => l.id === "cash"), cash = wallet?.n ?? 3 + Math.floor(this.api.rng() * 8);
      if (wallet) this.pocketsOf(n).splice(this.pocketsOf(n).indexOf(wallet), 1);
      if (n.person) n.person.cash = 0;
      const d = Math.hypot(p.x - n.x, p.z - n.z) || 1, x = n.x + ((p.x - n.x) / d) * 0.8, z = n.z + ((p.z - n.z) / d) * 0.8;
      this.api.mod<EconomyModule>("economy")?.dropCash(x, z, cash);
      const phone = this.pocketsOf(n).find((l) => l.id === "stolen_phone");
      if (phone) { this.pocketsOf(n).splice(this.pocketsOf(n).indexOf(phone), 1); this.inv()?.dropAt(x + 0.3, z, { id: phone.id as "stolen_phone", n: 1 }); }
      this.say(n, LINES.paid);
      this.stats.mugs++;
      this.send({ t: "rob", ev: "mugged", by: m.by, npc: id, cash });
      this.emit({ ev: "mug", by: m.by, npc: id, cash, first: this.stats.mugs === 1 });
      this.api.sendState();
    }
  }

  // ---------------------------------------------------------------- knocked out: search their pockets

  private search(p: Player, id: unknown) {
    const n = typeof id === "string" ? this.npcs()?.get(id) : undefined;
    if (!n || n.mood !== "ko" || p.inCar) return;
    if (Math.hypot(p.x - n.x, p.z - n.z) > 2.4) return this.api.error(p.id, `Get closer to ${n.name}`);
    const loot = this.pocketsOf(n);
    if (!loot.length) return this.api.error(p.id, `${n.name}'s pockets are empty`);
    let cash = 0;
    loot.forEach((l, i) => { // everything spills out round them
      const a = (i / loot.length) * Math.PI * 2 + n.ry, x = n.x + Math.sin(a) * 0.8, z = n.z + Math.cos(a) * 0.8;
      if (l.id === "cash") { cash = l.n; this.api.mod<EconomyModule>("economy")?.dropCash(x, z, l.n); }
      else this.inv()?.dropAt(x, z, { id: l.id, n: l.n });
    });
    const items = loot.length - (cash ? 1 : 0);
    loot.length = 0;
    if (n.person) n.person.cash = 0;
    this.remember(n, p.id);
    this.lastBy.set(n.id, p.id);
    this.stats.searches++;
    this.send({ t: "rob", ev: "searched", by: p.id, npc: n.id, cash, items });
    this.emit({ ev: "search", by: p.id, npc: n.id, first: this.stats.searches === 1 });
    this.wanted()?.crime({ kind: "pickpocket", x: n.x, z: n.z, by: p.id, vid: n.id }); // in front of people, that's a crime
  }

  /** Waking up: angry at whoever put them down. Up close the brave come back for more, the rest phone the police. */
  observe(_to: string | null, msg: ServerMsg) {
    if (msg.t !== "npc" || msg.ev !== "wake") return;
    const n = this.npcs()?.get(msg.id), pid = this.lastBy.get(msg.id), p = pid ? this.api.player(pid) : undefined;
    if (!n || !p || (n.kind !== "ped" && n.kind !== "customer")) return;
    if (!n.mem?.[p.id] || n.mem[p.id] === "talked") (n.mem ??= {})[p.id] = "hurt";
    this.grudges.set(n.id, { pid: p.id, until: this.api.now() + GRUDGE_MS, next: this.api.now() + 15_000 });
    if (Math.hypot(p.x - n.x, p.z - n.z) > 25 || !clearLine(n.x, n.z, p.x, p.z)) return; // you got away: they just run
    this.say(n, LINES.wake);
    const t = n.person?.temper;
    if (t === "brave" || t === "grumpy") Object.assign(n, { mood: "fight", anim: "aimMelee", target: p.id, drawn: false, until: this.api.now() + 8000 });
    else this.phone(n, p, n.mem[p.id] === "robbed" ? "rob" : "punch");
  }

  // ---------------------------------------------------------------- tick: calls, wallets, grudges

  tick(now: number) {
    if (this.mugs.size) this.payUp(now);
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const c = this.calls[i];
      if (now < c.at) continue;
      this.calls.splice(i, 1);
      const n = this.npcs()?.get(c.npc), p = this.api.player(c.pid);
      if (!n || !p || n.mood !== "film" || n.anim !== "phone") continue; // knocked out, scared off or held up: no call
      this.wanted()?.alarm({ kind: c.kind, x: p.x, z: p.z, by: p.id });
    }
    for (const [pid, r] of this.rounds) if (now - r.t0 > ROUND_MS) this.end(pid);
    if (now - this.lastTick < 500) return;
    this.lastTick = now;
    const npcs = this.npcs();
    for (const [id, g] of this.grudges) { // they spot you again: phone the police on the spot
      const n = npcs?.get(id), p = this.api.player(g.pid);
      if (!n || now > g.until) { this.grudges.delete(id); continue; }
      if (now < g.next || !p?.connected || inVehicle(p) || (n.mood !== "walk" && n.mood !== "idle" && n.mood !== "busy") || n.until === Infinity) continue;
      const dx = p.x - n.x, dz = p.z - n.z, d = Math.hypot(dx, dz) || 1;
      if (d > GRUDGE_R || ((Math.sin(n.ry) * dx + Math.cos(n.ry) * dz) / d < 0 && d > 4) || !clearLine(n.x, n.z, p.x, p.z)) continue;
      g.next = now + 45_000;
      this.say(n, LINES.grudge);
      this.phone(n, p, "pickpocket");
    }
    if (now - this.lastSweep < 5000 || !npcs) return;
    this.lastSweep = now;
    for (const m of [this.pockets, this.lastBy]) for (const id of m.keys()) if (!npcs.get(id)) m.delete(id); // gone from the street
  }

  onLeave(p: Player) { this.end(p.id); }

  saveRun() { return { stats: this.stats }; }
  restoreRun(data: unknown) {
    const s = data && typeof data === "object" ? (data as { stats?: Record<string, unknown> }).stats : null;
    if (!s || typeof s !== "object") return;
    for (const k of ["pinches", "mugs", "searches"] as const) if (Number.isInteger(s[k]) && (s[k] as number) >= 0) this.stats[k] = s[k] as number;
  }
}
