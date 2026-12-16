// Interiors: walking into buildings (DECISIONS 0008) and robbing them. The layouts come from shared/interiors
// (pure, deterministic); this module holds who is inside where, keeps their moves inside that interior's slot
// (Player.realm), times container searches, pays the loot and refills it each in-game day, spawns the people who
// live or work there, and reports crimes to a wanted module if the room has one.

import type { ServerMsg } from "../protocol";
import { DOORS, ENTER_RANGE, SEARCH_MS, SEARCH_RANGE, interiorFor, safeSpot, type Interior } from "../interiors";
import { AGENCY_BUILDING } from "../homes";
import { TOWN_BUILDINGS, offLand } from "../town";
import { pub, type Player, type RoomApi, type RoomModule } from "./module";
import { timeOfDay, type ClockModule } from "./clock";
import type { InventoryModule } from "./inventory";
import type { NpcsModule } from "./npcs";
import type { NpcKind } from "../npc/sim";
import { interiorCrowd } from "../npc/life";
import type { LifeModule } from "./life";

export type InteriorsClientMsg =
  /** At a building's front door (within ENTER_RANGE). */
  | { t: "enter"; building: number }
  /** At the interior's entrance. */
  | { t: "exit" }
  /** Start searching (hold E), then done: true when the client's timer ran out; the host times it too. */
  | { t: "search"; container: string; done?: boolean }
  /** Z19: Pause's "Get unstuck", or auto: my own screen has me off the land (the host checks for itself). */
  | { t: "unstuck"; auto?: boolean };

/** Z19: off the land this long and the host washes you up at the nearest street spot; Pause's button waits this long. */
export const STRANDED_MS = 2000, UNSTUCK_COOLDOWN_MS = 60_000;
/** Pause's button is not a getaway: not at 3+ stars, nor while the police can see you. */
export const canUnstuck = (stars: number, searching: boolean) => stars < 3 && (stars === 0 || searching);

export type InteriorsServerMsg =
  /** You are inside (to you): stand at (x, z); looted = containers still empty. */
  | { t: "interior"; ev: "enter"; building: number; x: number; z: number; looted: string[] }
  /** You are back outside the door (to you). */
  | { t: "interior"; ev: "exit"; building: number; x: number; z: number; ry: number }
  | { t: "interior"; ev: "search"; id: string; by: string; ms: number }
  | { t: "interior"; ev: "looted"; id: string; by: string; amount: number }
  /** A safe being cracked: loud. */
  | { t: "interior"; ev: "noise"; x: number; z: number }
  /** Z19: washed up / unstuck (to you): stand here, however near (a "player" nudge under 4 m is ignored). */
  | { t: "interior"; ev: "moved"; x: number; z: number; ry: number };

/** Network jitter allowance on a search timer. */
export const SEARCH_SLACK_MS = 250;
const NPC_OF: Record<Interior["spawns"][number]["role"], NpcKind> = { resident: "ped", clerk: "clerk", worker: "ped", guard: "cop" };

import type { WantedModule } from "./wanted";
import type { HomesModule } from "./homes";

export class InteriorsModule implements RoomModule {
  name = "interiors";
  private api!: RoomApi;
  /** player id -> building index they are inside */
  private inside = new Map<string, number>();
  private searching = new Map<string, { id: string; at: number }>();
  /** container id -> the in-game day it was emptied */
  private looted = new Map<string, number>();
  private people = new Map<number, string[]>();
  /** Z19: player id -> when they were first seen off the land / when Pause's "Get unstuck" works again. */
  private stranded = new Map<string, number>();
  private unstuckAt = new Map<string, number>();

  init(api: RoomApi) {
    this.api = api;
  }

  onJoin(p: Player) {
    p.realm = null;
  }

  onLeave(p: Player) {
    if (this.inside.has(p.id)) this.leave(p);
  }

  /** Which building a player is inside, or -1. */
  buildingOf(pid: string): number {
    return this.inside.get(pid) ?? -1;
  }

  handle(p: Player, m: Parameters<NonNullable<RoomModule["handle"]>>[1]): boolean {
    switch (m.t) {
      case "enter": this.enter(p, m.building); return true;
      case "exit": this.exit(p); return true;
      case "search": this.search(p, m.container, m.done === true); return true;
      case "unstuck": this.unstuck(p, m.auto === true); return true;
    }
    return false;
  }

  private time() {
    return timeOfDay(this.api.mod<ClockModule>("clock").clock, this.api.now());
  }

  private send(to: string | null, msg: InteriorsServerMsg) {
    this.api.send(to, msg as ServerMsg);
  }

  private enter(p: Player, b: unknown) {
    if (typeof b !== "number" || !Number.isInteger(b) || b < 0 || b >= TOWN_BUILDINGS.length || !DOORS[b]) return;
    if (this.inside.has(p.id) || p.inCar || p.seat || p.carriedBy || p.carrying || p.challenge) return;
    const d = DOORS[b]!;
    if (Math.hypot(p.x - d.x, p.z - d.z) > ENTER_RANGE) return this.api.error(p.id, "Walk up to the door");
    const it = interiorFor(b), homes = this.api.mod<HomesModule>("homes"), home = homes?.ownedAt(b) ?? false;
    const locked = homes?.lockedOut(p, b);
    if (locked) return this.api.error(p.id, locked);
    this.inside.set(p.id, b);
    this.searching.delete(p.id);
    Object.assign(p, { realm: it.bounds, x: it.exit.x, z: it.exit.z, ry: Math.PI, lastMoveAt: this.api.now() });
    this.send(p.id, { t: "interior", ev: "enter", building: b, x: it.exit.x, z: it.exit.z, looted: it.containers.filter((c) => home || this.empty(c.id)).map((c) => c.id) });
    this.api.send(null, { t: "player", player: pub(p) });
    const night = this.time().night >= 0.5;
    // Shut for the night (nobody on an "always" shift): being in here is trespass.
    if (night && !homes?.opens(p.id, b) && !it.spawns.some((s) => s.when === "always")) this.wanted(p, "trespass", b);
    this.api.mod<WantedModule>("wanted")?.entered?.(p.id, b); // #34: a cop who saw you go in follows you in
    // a crew home: nobody else lives here now, and it's a safe spot (unseen, the police lose you)
    if (home) this.api.mod<WantedModule>("wanted")?.hide?.(p.id);
    else this.populate(it, night);
  }

  /** Residents and staff, once per visit: nobody is spawned while the last lot are still about. */
  private populate(it: Interior, night: boolean) {
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (!npcs || this.people.get(it.building)?.some((id) => npcs.get(id))) return;
    const ids: string[] = [];
    for (const s of it.spawns) {
      if (s.when !== "always" && (s.when === "night") !== night) continue;
      if (s.role === "worker" && it.building === AGENCY_BUILDING) continue; // the homes module's estate agent is the staff here
      const n = npcs.spawn(it.kind === "police" && s.role === "worker" ? "cop" : NPC_OF[s.role], s.x, s.z, { ry: s.ry });
      if (!n) continue;
      n.until = Infinity; // stay put (the city's walk brain doesn't know about interior walls)
      n.mood = "busy";
      if (s.when === "night") { n.anim = "sleep"; n.y = 0.6; n.x -= Math.sin(s.ry) * 0.75; n.z -= Math.cos(s.ry) * 0.75; } // asleep in bed
      ids.push(n.id);
    }
    // Everyone else the place is for (patients, worshippers, office workers, shoppers, drinkers), each in uniform.
    const life = this.api.mod<LifeModule>("life");
    if (life) for (const o of interiorCrowd(it, night, () => this.api.rng())) {
      const n = life.person(o.x, o.z, o.ry, { job: o.job, ambient: false, seed: it.seed * 131 + ids.length });
      if (!n) break;
      n.mood = "busy"; n.anim = o.anim; n.until = Infinity;
      if (o.y) n.y = o.y;
      ids.push(n.id);
    }
    this.people.set(it.building, ids);
  }

  private exit(p: Player) {
    const b = this.inside.get(p.id);
    if (b === undefined || p.carriedBy) return;
    const it = interiorFor(b);
    if (Math.hypot(p.x - it.exit.x, p.z - it.exit.z) > ENTER_RANGE) return this.api.error(p.id, "Walk to the door");
    this.leave(p);
  }

  /** Out of the interior: to its front door, or to `to` (a viewing elsewhere). */
  leave(p: Player, to?: { x: number; z: number; ry: number }) {
    const b = this.inside.get(p.id);
    if (b === undefined) return;
    const d = to ?? DOORS[b]!;
    this.inside.delete(p.id);
    this.searching.delete(p.id);
    Object.assign(p, { realm: null, x: d.x, z: d.z, ry: d.ry, lastMoveAt: this.api.now() });
    this.send(p.id, { t: "interior", ev: "exit", building: b, x: d.x, z: d.z, ry: d.ry });
    this.api.send(null, { t: "player", player: pub(p) });
  }

  /** Some container in this building was emptied today (the story's stash raid counts a raid done earlier). */
  lootedToday(b: number): boolean {
    return interiorFor(b).containers.some((c) => this.empty(c.id));
  }

  private empty(id: string) {
    const day = this.looted.get(id);
    return day !== undefined && day >= this.time().day;
  }

  private search(p: Player, id: unknown, done: boolean) {
    const b = this.inside.get(p.id);
    if (b === undefined || typeof id !== "string") return;
    const it = interiorFor(b), c = it.containers.find((k) => k.id === id);
    if (!c) return;
    if (this.api.mod<HomesModule>("homes")?.ownedAt(b)) return this.api.error(p.id, "It's the crew's own place");
    if (Math.hypot(p.x - c.x, p.z - c.z) > SEARCH_RANGE) return this.api.error(p.id, "Get closer");
    if (this.empty(id)) return this.api.error(p.id, "Already cleaned out");
    const now = this.api.now(), ms = SEARCH_MS[c.kind];
    if (!done) {
      this.searching.set(p.id, { id, at: now });
      this.send(null, { t: "interior", ev: "search", id, by: p.id, ms });
      if (c.kind === "safe") {
        this.send(null, { t: "interior", ev: "noise", x: c.x, z: c.z });
        this.api.mod<NpcsModule>("npcs")?.crime({ kind: "rob", x: c.x, z: c.z, by: p.id });
      }
      return;
    }
    const s = this.searching.get(p.id);
    if (!s || s.id !== id || now - s.at < ms - SEARCH_SLACK_MS) return this.api.error(p.id, "Keep at it");
    this.searching.delete(p.id);
    this.looted.set(id, this.time().day);
    this.api.give(p.id, c.loot, `robbed ${it.name}`);
    this.api.mod<InventoryModule>("inventory")?.loot(p, c.kind);
    this.send(null, { t: "interior", ev: "looted", id, by: p.id, amount: c.loot });
    this.api.mod<NpcsModule>("npcs")?.crime({ kind: "rob", x: c.x, z: c.z, by: p.id });
    this.wanted(p, "burglary", b);
  }

  /** Crimes happen at the building's front door as far as the city (and its police) is concerned. */
  private wanted(p: Player, kind: "burglary" | "trespass", b: number) {
    const d = DOORS[b]!;
    this.api.mod<WantedModule>("wanted")?.crime({ kind, x: d.x, z: d.z, by: p.id });
  }

  /** Free to be moved: on their own feet, not in a car, a seat, the Rover, someone's arms or a challenge. */
  private loose(p: Player) {
    return p.connected && !p.realm && !p.aboard && !p.inCar && !p.seat && !p.carriedBy && !p.challenge && p.koUntil <= this.api.now();
  }

  /** Z19: out of the sea (or wherever) to the nearest street spot. Cash and bag stay as they are. */
  private washUp(p: Player) {
    const s = safeSpot(p.x, p.z);
    this.stranded.delete(p.id);
    Object.assign(p, { x: s.x, z: s.z, ry: s.ry, lastMoveAt: this.api.now() });
    this.api.send(null, { t: "player", player: pub(p) });
    this.send(p.id, { t: "interior", ev: "moved", x: s.x, z: s.z, ry: s.ry });
    this.api.send(p.id, { t: "feed", text: `Washed up at ${s.name}`, kind: "info" });
  }

  private unstuck(p: Player, auto: boolean) {
    if (auto) {
      // my screen says I'm off the land: if the host agrees it's a wash-up, else the host's spot is the truth
      if (this.loose(p) && offLand(p.x, p.z)) this.washUp(p);
      else this.api.send(p.id, { t: "player", player: pub(p) });
      return;
    }
    const now = this.api.now(), w = this.api.mod<WantedModule>("wanted");
    if (now < (this.unstuckAt.get(p.id) ?? 0)) return this.api.error(p.id, `Try again in ${Math.ceil(((this.unstuckAt.get(p.id) ?? 0) - now) / 1000)} s`);
    if (w && !canUnstuck(w.stars(p.id), w.searching(p.id))) return this.api.error(p.id, "Not with the cops on you");
    if (this.inside.has(p.id) ? p.carriedBy || p.koUntil > now : !this.loose(p)) return this.api.error(p.id, "Can't right now");
    this.unstuckAt.set(p.id, now + UNSTUCK_COOLDOWN_MS);
    if (this.inside.has(p.id)) return this.leave(p);
    this.washUp(p);
  }

  tick() {
    // Z19: off the land for STRANDED_MS (the sea, a lake, an interior slot without being inside): washed up.
    const now = this.api.now();
    for (const p of this.api.players()) {
      if (!this.loose(p) || this.inside.has(p.id) || !offLand(p.x, p.z)) { this.stranded.delete(p.id); continue; }
      const t = this.stranded.get(p.id);
      if (t === undefined) this.stranded.set(p.id, now);
      else if (now - t >= STRANDED_MS) this.washUp(p);
    }
    // Someone moved out of their interior by another module (knocked out and woken elsewhere...): they're out.
    for (const [pid, b] of this.inside) {
      const p = this.api.player(pid), r = interiorFor(b).bounds;
      if (p && p.x > r.minX - 2 && p.x < r.maxX + 2 && p.z > r.minZ - 2 && p.z < r.maxZ + 2) continue;
      this.inside.delete(pid);
      if (!p) continue;
      p.realm = null;
      this.send(p.id, { t: "interior", ev: "exit", building: b, x: p.x, z: p.z, ry: p.ry });
    }
  }
  // shortcut: looted containers and who is inside are not in saveRun, so a P2P host migration refills everything.
}
