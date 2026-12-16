// Networked NPCs (ADR 0001: ambient is local, consequences are shared). The host runs every NPC that
// matters at 10 Hz with the brains in shared/npc/sim.ts; players get the ones within NPC_VIEW in their
// snapshot (full details the first time), one-off changes as "npc" events. A client promotes an ambient
// pedestrian it touched with npc_promote; the room hands back the new id so it can hide its local copy.

import type { Anim, ClientMsg, Look } from "../protocol";
import { onRoad } from "../town";
import { DOORS, blockedAt, slotOf } from "../interiors";
import { carjacked, hurt, makeNpc, npcName, provoke, react, scare, stepNpc, type DamageKind, type Npc, type NpcKind, type NpcState, type NpcWorld } from "../npc/sim";
import { SHOUT, seeded, shovedBy } from "../npc/life";
import { randomLook } from "../look";
import { CAST } from "../story";
import { districtOf } from "../town";
import { timeOfDay, type ClockModule } from "./clock";
import type { TrafficModule } from "./traffic";
import type { CarsModule } from "./cars";
import type { CombatModule } from "./combat";
import { WEAPON } from "../combat/weapons";
import { inVehicle, num, quant, validLook, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import type { ScuffleModule } from "./scuffle";
import type { PotionsModule } from "./potions";

export type PromoteReason = "punch" | "shoot" | "talk" | "rob" | "car" | "shove";
const REASONS: readonly string[] = ["punch", "shoot", "talk", "rob", "car", "shove"];
/** How far a shove reaches (the client aims at 2 m; slack for lag). */
const SHOVE_R = 3;

export type NpcsClientMsg =
  /** I touched my ambient pedestrian `local`: make them a networked NPC where I see them. */
  { t: "npc_promote"; local: number; x: number; z: number; ry: number; look: Look; seed: number; reason: PromoteReason };

export type NpcsServerMsg =
  /** To the promoter only: your ambient pedestrian `local` is now `id` (hide your copy). */
  | { t: "npc"; ev: "promoted"; id: string; local: number }
  /** (dx, dz) = direction the hit pushed them. */
  | { t: "npc"; ev: "hit"; id: string; hp: number; by: string; kind: DamageKind; dx: number; dz: number }
  | { t: "npc"; ev: "ko"; id: string; until: number }
  | { t: "npc"; ev: "wake"; id: string }
  | { t: "npc"; ev: "die"; id: string; dx: number; dz: number }
  | { t: "npc"; ev: "say"; id: string; text: string }
  | { t: "npc"; ev: "swing"; id: string; target: string }
  | { t: "npc"; ev: "gone"; id: string }
  /** Violence at (x, z): every client's ambient crowd within r runs away. */
  | { t: "panic"; x: number; z: number; r: number };

/** One NPC in a snapshot (quantised); `full` the first time this player sees it. */
export interface NpcSnap { id: string; x: number; z: number; ry: number; anim: Anim; full?: NpcState; /** Seat / bed height when not 0. */ y?: number }
export type CrimeKind = DamageKind | "rob" | "pickpocket" | "shoot" | "car_theft" | "carjack" | "car_alarm" | "burglary" | "trespass" | "fizz" | "curfew" | "flee";
/** A crime by player `by` at (x, z). victim = the kind of NPC hurt (dead: killed). */
export interface Crime { kind: CrimeKind; x: number; z: number; by: string; victim?: NpcKind; dead?: boolean; /** The NPC it was done to (provoked, not a witness). */ vid?: string }

export const NPC_CAP = 120;
/** Strangers within this of each other never share a name (128 first x last names; the crowd near you is far fewer). */
export const NAME_R = 150;
const CAST_NAMES = new Set(Object.values(CAST).map((c) => c.name));
/** Further than this from you, an NPC is sent in every other snapshot (clients draw them at 15 Hz anyway). */
export const NPC_FAR = 70;
export const NPC_TICK_MS = 100;
export const NPC_VIEW = 160;
/** Despawn when no player has been within NPC_KEEP for NPC_KEEP_MS. */
export const NPC_KEEP = 220;
export const NPC_KEEP_MS = 20_000;
export const PROMOTE_RANGE = 12;
export const DEAD_MS = 10_000;
export const PANIC_R = 30;
export const NPC_PUNCH = 34;
/** Two people on their feet never stand closer than this (cheap separation, both bodies' radius). */
export const NPC_SEP = 0.7;

/** Solid for an NPC: the city, parked cars, or inside a building's interior slot its walls and furniture
 *  (the city's colliders don't reach out there, so everyone in there used to be boxed in). */
function solid(x: number, z: number, r: number, cars: () => CarsModule | undefined): boolean {
  return blockedAt(x, z, r) || (slotOf(x, z) < 0 && !!cars()?.blocks(x, z, r));
}

/** What a ped says when hurt, by what hurt them (a random line out of context reads as a bug). */
export const OUCH: Record<DamageKind, readonly string[]> = {
  punch: ["Not the face!", "I'm telling my mum!", "Hey! I just got this shirt!", "Rude!!", "Ow! What was that for?"],
  bullet: ["I'm hit! I'm HIT!", "Who's shooting?!", "Help! Police! ...Anyone?", "That's a real gun!"],
  car: ["Watch where you're driving!", "My legs!", "Learn to drive!"],
  explosion: ["My ears!", "What just blew up?!", "My eyebrows!"],
};
const pick = <T>(a: readonly T[], rng: () => number) => a[Math.floor(rng() * a.length)];

type HostNpc = Npc & { seenAt: number; k: number };

export class NpcsModule implements RoomModule {
  name = "npcs";
  /** Later brains (police calls, goons...) replace these. Default: the witness runs, cowers or fights. */
  hooks = { onWitness: (n: Npc, c: Crime) => this.witness(n, c), onCrime: (_c: Crime) => {} };
  private api!: RoomApi;
  private world!: NpcWorld;
  private npcs = new Map<string, HostNpc>();
  /** Player id -> NPC ids whose full details that player already has. */
  private known = new Map<string, Set<string>>();
  private nextId = 1;
  private lastTick = 0;
  private lastPanic = -Infinity;
  private n = 0;
  /** NPCs about to shove a player back (a beat after they were shoved). */
  private shoveBacks: { id: string; target: string; at: number }[] = [];
  private standing: HostNpc[] = [];

  init(api: RoomApi) {
    this.api = api;
    this.world = {
      // walkers go round cars too (the cars module is looked up lazily: it may be registered after this one)
      blocked: (x, z, r) => solid(x, z, r, () => api.mod<CarsModule>("cars")), road: onRoad, pos: (id) => api.player(id) ?? this.npcs.get(id), rng: () => api.rng(), district: districtOf,
      hour: () => { const c = api.mod<ClockModule>("clock"); return c ? timeOfDay(c.clock, api.now()).hour : 12; },
    };
  }

  get(id: string): Npc | undefined { return this.npcs.get(id); }
  all(): IterableIterator<Npc> { return this.npcs.values(); }
  count() { return this.npcs.size; }

  private nameNear(name: string, x: number, z: number) {
    for (const n of this.npcs.values()) if (n.name === name && Math.hypot(n.x - x, n.z - z) < NAME_R) return true;
    return false;
  }

  /** A new networked NPC, or null at the cap. */
  spawn(kind: NpcKind, x: number, z: number, o: { ry?: number; look?: Look; name?: string } = {}): Npc | null {
    if (this.npcs.size >= NPC_CAP) return null;
    const rng = () => this.api.rng(), now = this.api.now();
    const k = this.nextId++;
    let name = o.name ?? npcName(rng);
    // A stranger's name is unique among the people around, so "Offer ... to Shirley Bloop" means one person (Q6 R7).
    // Story cast keep theirs (the three Momentum Coaches are meant to match).
    if (kind === "ped" && !CAST_NAMES.has(name)) { const r = seeded(k * 7919 + 1); for (let i = 0; i < 12 && this.nameNear(name, x, z); i++) name = npcName(r); } // own rng: the room's sequence stays the same
    const n = makeNpc(`n:${k}`, kind, x, z, o.ry ?? 0, o.look ?? randomLook(rng), name, rng) as HostNpc;
    n.seenAt = now; n.k = k;
    n.until = now + 500 + rng() * 2000;
    this.npcs.set(n.id, n);
    return n;
  }

  /** The combat API. dir = direction the hit came along (pushes the body that way). */
  damage(id: string, amount: number, byPlayerId: string, kind: DamageKind, dir: { x: number; z: number }): "hit" | "ko" | "dead" | null {
    const n = this.npcs.get(id);
    if (!n || !num(amount) || amount <= 0) return null;
    const now = this.api.now();
    const r = hurt(n, amount, kind, now);
    if (!r) return null;
    const d = Math.hypot(dir.x, dir.z) || 1, dx = quant(dir.x / d), dz = quant(dir.z / d);
    this.api.send(null, { t: "npc", ev: "hit", id, hp: n.hp, by: byPlayerId, kind, dx, dz });
    if (r === "ko") this.api.send(null, { t: "npc", ev: "ko", id, until: n.until });
    if (r === "dead") { n.until = now + DEAD_MS; this.api.send(null, { t: "npc", ev: "die", id, dx, dz }); }
    const p = this.api.player(byPlayerId), rng = () => this.api.rng(), fx = p?.x ?? n.x - dx * 2, fz = p?.z ?? n.z - dz * 2;
    if (r === "hit") { // the victim reacts by temperament: armed people draw only when properly provoked
      const pr = provoke(n, byPlayerId, kind, fx, fz, now, rng);
      if (pr === "draw") this.say(id, pick(SHOUT.draw, rng));
      else if (rng() < 0.5) this.say(id, pick(OUCH[kind], rng));
    }
    this.crime({ kind, x: fx, z: fz, by: byPlayerId, victim: n.kind, dead: r === "dead", vid: id });
    return r;
  }

  /** A crime at (x, z): NPCs near it witness it (the victim too), and every client's crowd panics. */
  crime(c: Crime) {
    this.hooks.onCrime(c);
    this.api.mod<TrafficModule>("traffic")?.crime(c);
    for (const n of this.npcs.values()) if (Math.hypot(n.x - c.x, n.z - c.z) < PANIC_R) this.hooks.onWitness(n, c);
    const now = this.api.now();
    if (now - this.lastPanic < 500) return;
    this.lastPanic = now;
    this.api.send(null, { t: "panic", x: quant(c.x), z: quant(c.z), r: PANIC_R });
  }

  say(id: string, text: string) { this.api.send(null, { t: "npc", ev: "say", id, text }); }

  /** Player p shoved NPC id (V): a stumble step away, then a yelp, a run or a shove back, by temperament. */
  shove(p: Player, id: string): boolean {
    const n = this.npcs.get(id), now = this.api.now();
    if (!n || n.mood === "ko" || n.mood === "dead") return false;
    const dx = n.x - p.x, dz = n.z - p.z, d = Math.hypot(dx, dz);
    if (d > SHOVE_R) return false;
    const ux = d > 0.01 ? dx / d : Math.sin(p.ry), uz = d > 0.01 ? dz / d : Math.cos(p.ry);
    const brute = !!this.api.mod<PotionsModule>("potions")?.brute(p.id), step = brute ? 1.8 : 0.7; // EMP2: a Knuckle Dragger's shove sends them flying
    if (!this.world.blocked(n.x + ux * step, n.z + uz * step, 0.4)) { n.x += ux * step; n.z += uz * step; }
    const rng = () => this.api.rng(), r = brute ? "flee" : n.person ? shovedBy(n.person, rng) : "flee";
    if (r === "flee") scare(n, p.x, p.z, now);
    if (r === "shove" && !this.shoveBacks.some((s) => s.id === id)) this.shoveBacks.push({ id, target: p.id, at: now + 450 });
    this.say(id, pick(r === "shove" ? SHOUT.shoveBack : SHOUT.yelp, rng));
    return true;
  }

  private landShoveBacks(now: number) {
    for (let i = this.shoveBacks.length - 1; i >= 0; i--) {
      const s = this.shoveBacks[i];
      if (now < s.at) continue;
      this.shoveBacks.splice(i, 1);
      const n = this.npcs.get(s.id), p = this.api.player(s.target);
      if (!n || !p || inVehicle(p) || n.mood === "ko" || n.mood === "dead" || Math.hypot(p.x - n.x, p.z - n.z) > SHOVE_R) continue;
      n.ry = Math.atan2(p.x - n.x, p.z - n.z);
      this.api.send(null, { t: "act", id: n.id, kind: "shove", target: p.id });
    }
  }

  /** Bystanders: flee, cower, film it on their phone or come and gawp (life.witness); never join in. */
  private witness(n: Npc, c: Crime) {
    if (n.id === c.vid) return; // the victim was provoked in damage()
    const rng = () => this.api.rng(), r = react(n, c.kind, c.x, c.z, this.api.now(), rng, c.by);
    if ((r === "film" || r === "gawk") && rng() < 0.3) this.say(n.id, pick(SHOUT[r], rng));
  }

  /** Driver `id` was yanked out of their car by p: a stumble, then they chase, draw, cower or phone the police.
   *  Returns what they shout, if anything. */
  jackedOut(id: string, p: Player, dx: number, dz: number): string | null {
    const n = this.npcs.get(id);
    if (!n) return null;
    this.api.send(null, { t: "npc", ev: "hit", id, hp: n.hp, by: p.id, kind: "punch", dx: quant(dx), dz: quant(dz) });
    const rng = () => this.api.rng(), r = carjacked(n, p.id, p.x, p.z, this.api.now(), rng);
    const lines = r === "fight" ? SHOUT.draw : r === "chase" ? SHOUT.chase : r === "call" ? SHOUT.call : null;
    return lines ? pick(lines, rng) : null;
  }

  handle(p: Player, m: ClientMsg): boolean {
    if (m.t !== "npc_promote") return false;
    if (!num(m.x) || !num(m.z) || !num(m.ry) || !num(m.seed) || !Number.isInteger(m.local) || m.local < 0 || m.local > 1e6 || !REASONS.includes(m.reason)) return true;
    // Anti-cheat: you can only promote someone standing near you (a car can bump from further).
    if (Math.hypot(m.x - p.x, m.z - p.z) > (m.reason === "car" ? 30 : PROMOTE_RANGE)) return true;
    let s = Math.abs(Math.floor(m.seed)) % 2147483646 + 1;
    const n = this.spawn("ped", m.x, m.z, { ry: m.ry, look: validLook(m.look) ?? undefined, name: npcName(() => ((s = (s * 16807) % 2147483647) / 2147483647)) });
    if (!n) return true;
    this.api.send(p.id, { t: "npc", ev: "promoted", id: n.id, local: m.local });
    // A punch goes through the scuffle module's rules (range, cooldown...), then lands via damage().
    if (m.reason === "punch") this.api.mod<ScuffleModule>("scuffle").handle(p, { t: "punch", target: n.id });
    else if (m.reason === "car") { if (!this.api.mod<CarsModule>("cars")?.runOver(p, "npc", n.id)) scare(n, p.x, p.z, this.api.now()); }
    else if (m.reason === "shove") this.shove(p, n.id);
    else if (m.reason !== "talk") scare(n, p.x, p.z, this.api.now());
    return true;
  }

  tick(now: number) {
    if (this.shoveBacks.length) this.landShoveBacks(now);
    if (now - this.lastTick < NPC_TICK_MS) return;
    const dt = Math.min(0.25, (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.n++;
    for (const n of this.npcs.values()) {
      if (n.mood === "dead") { if (now >= n.until) this.remove(n.id); continue; }
      const d = this.nearest(n);
      if (d <= NPC_KEEP) n.seenAt = now;
      else if (now - n.seenAt > NPC_KEEP_MS) { this.remove(n.id); continue; }
      // Importance: brains near a player run every tick, further ones every 2nd / 4th tick (busy people cost nothing).
      const every = d < 70 ? 1 : d < 140 ? 2 : 4;
      if (this.n % every !== n.k % every) continue;
      const e = stepNpc(n, this.world, dt * every, now);
      if (e === "shoot" && n.target) { this.shoot(n, n.target); continue; }
      if (e === "wake") this.api.send(null, { t: "npc", ev: "wake", id: n.id });
      else if (e === "swing" && n.target && !this.api.player(n.target)?.inCar && !this.api.player(n.target)?.aboard) { // nobody punches through a car door
        this.api.send(null, { t: "npc", ev: "swing", id: n.id, target: n.target });
        // The swing lands through the combat module's damage path, like a punch.
        const v = this.api.player(n.target), d = v ? Math.hypot(v.x - n.x, v.z - n.z) : Infinity;
        if (v && d < 2.5) this.api.mod<CombatModule>("combat")?.damage(v, WEAPON.fists.damage, null, "fists", "body", d > 0.01 ? (v.x - n.x) / d : 0, d > 0.01 ? (v.z - n.z) / d : 0, false, `${n.name}'s punch`);
      }
    }
    this.separate();
  }

  /** People on their feet push apart instead of standing inside each other. Only passers-by and customers get
   *  pushed: cops, staff at their posts, drivers and anyone seated or lying down hold their spot. */
  private separate() {
    const s = this.standing;
    s.length = 0;
    for (const n of this.npcs.values()) if (n.mood !== "ko" && n.mood !== "dead" && !n.y && n.anim !== "drive") s.push(n);
    const free = (n: HostNpc) => (n.kind === "ped" || n.kind === "customer") && n.until !== Infinity;
    // shortcut: all pairs over at most NPC_CAP (120) people at 10 Hz (~0.05 ms); bucket them in a grid if the cap grows.
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      const a = s[i], b = s[j], dx = b.x - a.x, dz = b.z - a.z;
      if (dx >= NPC_SEP || dx <= -NPC_SEP || dz >= NPC_SEP || dz <= -NPC_SEP) continue;
      const d = Math.hypot(dx, dz), fa = free(a), fb = free(b);
      if (d >= NPC_SEP || (!fa && !fb)) continue;
      const ux = d > 1e-3 ? dx / d : 1, uz = d > 1e-3 ? dz / d : 0, push = NPC_SEP - d, ka = fa ? (fb ? 0.5 : 1) : 0;
      this.nudge(a, -ux * push * ka, -uz * push * ka);
      this.nudge(b, ux * push * (1 - ka), uz * push * (1 - ka));
    }
  }

  private nudge(n: HostNpc, dx: number, dz: number) {
    if ((dx || dz) && !this.world.blocked(n.x + dx, n.z + dz, 0.3)) { n.x += dx; n.z += dz; }
  }

  private nearest(n: Npc) {
    let d = Infinity;
    for (const p of this.api.players()) {
      if (!p.connected) continue;
      d = Math.min(d, Math.hypot(p.x - n.x, p.z - n.z));
      // inside a building the street round its door stays alive too (GitHub #34: the police waiting at the door)
      const door = p.realm ? DOORS[slotOf(p.x, p.z)] : null;
      if (door) d = Math.min(d, Math.hypot(door.x - n.x, door.z - n.z));
    }
    return d;
  }

  /** A provoked armed NPC fires at player `pid` through the combat module (like a cop's pistol). */
  private shoot(n: Npc, pid: string) {
    const v = this.api.player(pid);
    if (!v || inVehicle(v)) return;
    const dx = v.x - n.x, dz = v.z - n.z, d = Math.hypot(dx, dz) || 1, hit = this.api.rng() < (d < 6 ? 0.55 : 0.3), gun = n.gun ?? "pistol";
    const ex = hit ? v.x : v.x + (this.api.rng() - 0.5) * 3, ez = hit ? v.z : v.z + (this.api.rng() - 0.5) * 3;
    this.api.send(null, { t: "shot", by: n.id, weapon: gun, ox: quant(n.x), oy: 1.4, oz: quant(n.z), ex: quant(ex), ey: 1, ez: quant(ez), hit });
    if (hit) this.api.mod<CombatModule>("combat")?.damage(v, gun === "shotgun" ? WEAPON.shotgun.damage * 3 : WEAPON.pistol.damage, null, gun, "body", dx / d, dz / d, false, `${n.name}'s ${WEAPON[gun].name.toLowerCase()}`); // shotgun: ~3 of 8 pellets land
  }

  remove(id: string) {
    this.npcs.delete(id);
    for (const k of this.known.values()) k.delete(id);
    this.api.send(null, { t: "npc", ev: "gone", id });
  }

  onLeave(p: Player) {
    this.known.delete(p.id); // a reconnect starts from a fresh welcome: send full details again
  }

  snapshot(p: Player, out: SnapshotBuilder) {
    let k = this.known.get(p.id);
    if (!k) this.known.set(p.id, (k = new Set()));
    const list: NpcSnap[] = [], half = (Math.floor(this.api.now() / 80) & 1) === 1;
    for (const n of this.npcs.values()) {
      if (Math.abs(n.x - p.x) > NPC_VIEW || Math.abs(n.z - p.z) > NPC_VIEW) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d > NPC_VIEW || (half && d > NPC_FAR && k.has(n.id))) continue;
      const e: NpcSnap = { id: n.id, x: quant(n.x), z: quant(n.z), ry: quant(n.ry), anim: n.anim };
      if (n.y) e.y = n.y;
      if (!k.has(n.id)) { k.add(n.id); e.full = { id: n.id, kind: n.kind, x: e.x, z: e.z, ry: e.ry, anim: n.anim, hp: n.hp, look: { ...n.look }, mood: n.mood, name: n.name, ...(n.target ? { target: n.target } : {}), ...(n.y ? { y: n.y } : {}), ...(n.held ? { held: n.held } : {}) }; }
      list.push(e);
    }
    if (list.length) out.npcs = list;
  }
}
