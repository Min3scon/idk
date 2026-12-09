// Networked NPCs (ADR 0001: ambient is local, consequences are shared). The host runs every NPC that
// matters at 10 Hz with the brains in shared/npc/sim.ts; players get the ones within NPC_VIEW in their
// snapshot (full details the first time), one-off changes as "npc" events. A client promotes an ambient
// pedestrian it touched with npc_promote; the room hands back the new id so it can hide its local copy.

import type { Anim, ClientMsg, Look } from "../protocol";
import { onRoad, townBlocked } from "../town";
import type { CarsModule } from "./cars";
import { hurt, makeNpc, npcName, scare, stepNpc, type DamageKind, type Npc, type NpcKind, type NpcState, type NpcWorld } from "../npc/sim";
import type { CombatModule } from "./combat";
import { WEAPON } from "../combat/weapons";
import { num, quant, validLook, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import type { ScuffleModule } from "./scuffle";

export type PromoteReason = "punch" | "shoot" | "talk" | "rob" | "car";
const REASONS: readonly string[] = ["punch", "shoot", "talk", "rob", "car"];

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
export interface NpcSnap { id: string; x: number; z: number; ry: number; anim: Anim; full?: NpcState }
export type CrimeKind = DamageKind | "rob" | "shoot" | "car_theft" | "carjack" | "car_alarm" | "burglary" | "trespass";
/** A crime by player `by` at (x, z). victim = the kind of NPC hurt (dead: killed). */
export interface Crime { kind: CrimeKind; x: number; z: number; by: string; victim?: NpcKind; dead?: boolean }

export const NPC_CAP = 64;
export const NPC_TICK_MS = 100;
export const NPC_VIEW = 160;
/** Despawn when no player has been within NPC_KEEP for NPC_KEEP_MS. */
export const NPC_KEEP = 220;
export const NPC_KEEP_MS = 20_000;
export const PROMOTE_RANGE = 12;
export const DEAD_MS = 10_000;
export const PANIC_R = 30;
export const NPC_PUNCH = 34;

/** What a ped says when hurt, by what hurt them (a random line out of context reads as a bug). */
export const OUCH: Record<DamageKind, readonly string[]> = {
  punch: ["Not the face!", "I'm telling my mum!", "Hey! I just got this shirt!", "Rude!!", "Ow! What was that for?"],
  bullet: ["I'm hit! I'm HIT!", "Who's shooting?!", "Help! Police! ...Anyone?", "That's a real gun!"],
  car: ["Watch where you're driving!", "My legs!", "Learn to drive!"],
  explosion: ["My ears!", "What just blew up?!", "My eyebrows!"],
};
const COLORS = ["#9ad8ff", "#ffb3e0", "#b6f59a", "#ffd28a", "#d0b0ff", "#ff9a8a", "#7ef0c8", "#fff35c"];
const HATS = ["none", "none", "cap", "beanie", "cowboy", "tophat"] as const;
const OUTFITS = ["tee", "tee", "hoodie", "vest", "jacket", "suit"] as const;
const pick = <T>(a: readonly T[], rng: () => number) => a[Math.floor(rng() * a.length)];
const randomLook = (rng: () => number): Look => ({ color: pick(COLORS, rng), hat: pick(HATS, rng), outfit: pick(OUTFITS, rng), accessory: "none" });

type HostNpc = Npc & { seenAt: number };

export class NpcsModule implements RoomModule {
  name = "npcs";
  /** Later brains (police calls, goons...) replace these. Default: the witness runs, cowers or fights. */
  hooks = { onWitness: (n: Npc, c: Crime) => scare(n, c.x, c.z, this.api.now(), c.by), onCrime: (_c: Crime) => {} };
  private api!: RoomApi;
  private world!: NpcWorld;
  private npcs = new Map<string, HostNpc>();
  /** Player id -> NPC ids whose full details that player already has. */
  private known = new Map<string, Set<string>>();
  private nextId = 1;
  private lastTick = 0;
  private lastPanic = -Infinity;

  init(api: RoomApi) {
    this.api = api;
    // walkers go round cars too (the cars module is looked up lazily: it may be registered after this one)
    this.world = { blocked: (x, z, r) => townBlocked(x, z, r) || !!api.mod<CarsModule>("cars")?.blocks(x, z, r), road: onRoad, pos: (id) => api.player(id) ?? this.npcs.get(id), rng: () => api.rng() };
  }

  get(id: string): Npc | undefined { return this.npcs.get(id); }
  all(): IterableIterator<Npc> { return this.npcs.values(); }
  count() { return this.npcs.size; }

  /** A new networked NPC, or null at the cap. */
  spawn(kind: NpcKind, x: number, z: number, o: { ry?: number; look?: Look; name?: string } = {}): Npc | null {
    if (this.npcs.size >= NPC_CAP) return null;
    const rng = () => this.api.rng(), now = this.api.now();
    const n = makeNpc(`n:${this.nextId++}`, kind, x, z, o.ry ?? 0, o.look ?? randomLook(rng), o.name ?? npcName(rng), rng) as HostNpc;
    n.seenAt = now;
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
    if (r === "hit" && this.api.rng() < 0.5) this.api.send(null, { t: "npc", ev: "say", id, text: pick(OUCH[kind], () => this.api.rng()) });
    const p = this.api.player(byPlayerId);
    this.crime({ kind, x: p?.x ?? n.x - dx * 2, z: p?.z ?? n.z - dz * 2, by: byPlayerId, victim: n.kind, dead: r === "dead" });
    return r;
  }

  /** A crime at (x, z): NPCs near it witness it (the victim too), and every client's crowd panics. */
  crime(c: Crime) {
    this.hooks.onCrime(c);
    for (const n of this.npcs.values()) if (Math.hypot(n.x - c.x, n.z - c.z) < PANIC_R) this.hooks.onWitness(n, c);
    const now = this.api.now();
    if (now - this.lastPanic < 500) return;
    this.lastPanic = now;
    this.api.send(null, { t: "panic", x: quant(c.x), z: quant(c.z), r: PANIC_R });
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
    else if (m.reason !== "talk") scare(n, p.x, p.z, this.api.now());
    return true;
  }

  tick(now: number) {
    if (now - this.lastTick < NPC_TICK_MS) return;
    const dt = Math.min(0.25, (now - this.lastTick) / 1000);
    this.lastTick = now;
    for (const n of this.npcs.values()) {
      if (n.mood === "dead") { if (now >= n.until) this.remove(n.id); continue; }
      if (this.anyoneWithin(n, NPC_KEEP)) n.seenAt = now;
      else if (now - n.seenAt > NPC_KEEP_MS) { this.remove(n.id); continue; }
      const e = stepNpc(n, this.world, dt, now);
      if (e === "wake") this.api.send(null, { t: "npc", ev: "wake", id: n.id });
      else if (e === "swing" && n.target && !this.api.player(n.target)?.inCar) { // nobody punches through a car door
        this.api.send(null, { t: "npc", ev: "swing", id: n.id, target: n.target });
        // The swing lands through the combat module's damage path, like a punch.
        const v = this.api.player(n.target), d = v ? Math.hypot(v.x - n.x, v.z - n.z) : Infinity;
        if (v && d < 2.5) this.api.mod<CombatModule>("combat")?.damage(v, WEAPON.fists.damage, null, "fists", "body", d > 0.01 ? (v.x - n.x) / d : 0, d > 0.01 ? (v.z - n.z) / d : 0);
      }
    }
  }

  private anyoneWithin(n: Npc, r: number) {
    for (const p of this.api.players()) if (p.connected && Math.hypot(p.x - n.x, p.z - n.z) <= r) return true;
    return false;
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
    const list: NpcSnap[] = [];
    for (const n of this.npcs.values()) {
      if (Math.abs(n.x - p.x) > NPC_VIEW || Math.abs(n.z - p.z) > NPC_VIEW || Math.hypot(n.x - p.x, n.z - p.z) > NPC_VIEW) continue;
      const e: NpcSnap = { id: n.id, x: quant(n.x), z: quant(n.z), ry: quant(n.ry), anim: n.anim };
      if (!k.has(n.id)) { k.add(n.id); e.full = { id: n.id, kind: n.kind, x: e.x, z: e.z, ry: e.ry, anim: n.anim, hp: n.hp, look: { ...n.look }, mood: n.mood, name: n.name, ...(n.target ? { target: n.target } : {}) }; }
      list.push(e);
    }
    if (list.length) out.npcs = list;
  }
}
