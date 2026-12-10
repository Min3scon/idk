// Ambient people on the host (ADR 0011 supersedes 0001's "ambient is local"): the street crowd near every player is
// made of real networked NPCs, so friends see the same people doing the same things. Each person comes from a seed:
// job by district, uniform, temperament, armed or not (shared/npc/life.ts). People walk, stop to do something that
// fits the hour (phone, sitting, window shopping), stand chatting in little groups, and react to what they see
// (shared/npc/sim.ts react / provoke). Far from everyone they are removed; new ones appear out of sight.
// Talk: npc_talk {id} within 3.5 m -> they stop, face you and say something that fits them, what you did to them and
// what they can see (shared/npc/talk.ts: you downed, broke, wanted, armed, in a stolen car, a crime or a fight nearby,
// a potion, shop staff about their shop). Nobody repeats a line while they have another; no player hears one twice.

import type { ClientMsg, Look } from "../protocol";
import { randomLook } from "../look";
import { buildRoadGraph, edgeLookup } from "../roadgraph";
import { ROADS, districtOf, onRoad, townBlocked, type District } from "../town";
import { crowdAt, dress, personFor, seeded, type Job, type Person } from "../npc/life";
import { talkLine, type TalkCtx } from "../npc/talk";
import { interiorFor } from "../interiors";
import { shopKindOf } from "../shops/catalog";
import { npcName, type Npc } from "../npc/sim";
import { timeOfDay, type ClockModule } from "./clock";
import { NPC_CAP, type NpcsModule } from "./npcs";
import type { Crime } from "./npcs";
import type { CarsModule } from "./cars";
import type { CombatModule } from "./combat";
import type { InteriorsModule } from "./interiors";
import type { WantedModule } from "./wanted";
import type { Player, RoomApi, RoomModule } from "./module";

export type LifeClientMsg = { t: "npc_talk"; id: string };

/** Street people per player at the busiest hour (shared by players standing near each other). */
export const PEDS_PER_PLAYER = 22;
export const LIFE_R = 110;
/** New people appear at least this far from every player (behind the fog, round corners). */
export const SPAWN_MIN = 45;
export const DESPAWN_R = 135;
export const TALK_RANGE = 3.5;
/** NPC slots kept free for cops, carjacked drivers and the people inside buildings. */
export const RESERVED = 24;

/** Who a seed is: their life, their clothes for the job and their name. */
export function citizen(seed: number, district: District, job?: Job): { person: Person; look: Look; name: string } {
  const p = personFor(seed, district), r = seeded(seed);
  if (job) p.job = job;
  return { person: p, look: dress(randomLook(r), p.job), name: npcName(r) };
}

const CALM = new Set(["walk", "idle", "busy"]);
const FIGHTS = new Set<Crime["kind"]>(["punch", "bullet", "shoot", "explosion"]);
/** How many lines a person / a player remembers saying / hearing. */
const SAID = 10, HEARD = 40;

export class LifeModule implements RoomModule {
  name = "life";
  private api!: RoomApi;
  private g = buildRoadGraph(ROADS);
  private near = edgeLookup(this.g);
  private lastPop = 0;
  private talkAt = new Map<string, number>();
  private crimes: { x: number; z: number; at: number; by: string; kind: Crime["kind"] }[] = [];
  private hooked = false;
  private said = new Map<string, string[]>();
  private heard = new Map<string, string[]>();
  /** Player id -> under a potion (or the bar's grog) until (potions / shops set it). */
  readonly tipsy = new Map<string, number>();
  /** Ids of the street people this module looks after. */
  readonly ambient = new Set<string>();

  init(api: RoomApi) { this.api = api; }

  hour(): number {
    const c = this.api.mod<ClockModule>("clock");
    return c ? timeOfDay(c.clock, this.api.now()).hour : 12;
  }

  /** A new person at (x, z) with a life (job from the district unless given). ambient = the street crowd (despawns). */
  person(x: number, z: number, ry: number, o: { job?: Job; ambient?: boolean; seed?: number } = {}): Npc | null {
    const npcs = this.api.mod<NpcsModule>("npcs");
    const c = citizen(o.seed ?? Math.floor(this.api.rng() * 2 ** 31), districtOf(x, z), o.job);
    const n = npcs?.spawn("ped", x, z, { ry, look: c.look, name: c.name });
    if (!n) return null;
    n.person = c.person;
    n.brave = c.person.temper === "brave";
    if (o.ambient !== false) this.ambient.add(n.id);
    return n;
  }

  tick(now: number) {
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (npcs && !this.hooked) { // chained after every module's init (wanted, house) so their hooks keep working
      this.hooked = true;
      const prev = npcs.hooks.onCrime;
      npcs.hooks.onCrime = (c: Crime) => { prev(c); this.crimes.push({ x: c.x, z: c.z, at: this.api.now(), by: c.by, kind: c.kind }); if (this.crimes.length > 40) this.crimes.shift(); };
    }
    if (now - this.lastPop < 1000) return;
    this.lastPop = now;
    if (!npcs) return;
    const players: Player[] = [];
    for (const p of this.api.players()) if (p.connected && !p.realm) players.push(p);
    for (const id of this.ambient) {
      const n = npcs.get(id);
      if (!n) { this.ambient.delete(id); continue; }
      if (CALM.has(n.mood) && !players.some((p) => Math.hypot(p.x - n.x, p.z - n.z) < DESPAWN_R)) { npcs.remove(id); this.ambient.delete(id); }
    }
    const want = Math.round(PEDS_PER_PLAYER * crowdAt(this.hour()));
    for (const p of players) {
      let have = 0;
      for (const id of this.ambient) { const n = npcs.get(id)!; if (Math.hypot(n.x - p.x, n.z - p.z) < DESPAWN_R) have++; } // everyone still kept counts
      // driving into town from the desert: a thin street fills twice as fast so the city has life when you arrive
      for (let k = 0, n = have < want / 2 ? 6 : 3; k < n && have < want && npcs.count() < NPC_CAP - RESERVED; k++) have += this.spawnNear(p, players, now) || want; // no spot: try next second
    }
  }

  /** Someone (or a little group chatting) on a sidewalk 45-110 m from p and out of everyone's face. */
  private spawnNear(p: Player, players: Player[], now: number): number {
    const rng = () => this.api.rng();
    for (let tries = 0; tries < 6; tries++) {
      const cand = this.near(p.x, p.z, LIFE_R);
      if (!cand.length) return 0;
      const E = this.g.edges[cand[Math.floor(rng() * cand.length)]], A = this.g.nodes[E.a];
      const s = rng() * E.len, side = rng() < 0.5 ? 1 : -1, off = E.width / 2 + 1.6;
      const x = A.x + E.dx * s - E.dz * off * side, z = A.z + E.dz * s + E.dx * off * side;
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < SPAWN_MIN || d > LIFE_R || players.some((o) => Math.hypot(o.x - x, o.z - z) < SPAWN_MIN) || townBlocked(x, z, 0.6) || onRoad(x, z)) continue;
      const group = rng() < 0.22 ? (rng() < 0.3 ? 3 : 2) : 1, sg = rng() < 0.5 ? 1 : -1, hx = E.dx * sg, hz = E.dz * sg;
      let made = 0;
      for (let i = 0; i < group; i++) {
        const a = (i / group) * Math.PI * 2, gx = group > 1 ? x + Math.sin(a) * 0.85 : x, gz = group > 1 ? z + Math.cos(a) * 0.85 : z;
        const n = this.person(gx, gz, Math.atan2(hx, hz));
        if (!n) break;
        made++;
        if (group > 1) { n.mood = "busy"; n.anim = i === 0 || rng() < 0.5 ? "chat" : "idle"; n.until = now + 20_000 + rng() * 40_000; n.ry = Math.atan2(x - gx, z - gz); }
        else { n.mood = "walk"; n.anim = "walk"; n.hx = hx; n.hz = hz; n.until = now + 6000 + rng() * 10_000; }
      }
      return made;
    }
    return 0;
  }

  handle(p: Player, m: ClientMsg): boolean {
    if (m.t !== "npc_talk") return false;
    const npcs = this.api.mod<NpcsModule>("npcs"), n = typeof m.id === "string" ? npcs?.get(m.id) : undefined, now = this.api.now();
    if (!n || n.mood === "dead" || n.mood === "ko" || Math.hypot(n.x - p.x, n.z - p.z) > TALK_RANGE) return true;
    if (now - (this.talkAt.get(p.id) ?? -Infinity) < 1200) return true;
    this.talkAt.set(p.id, now);
    const mem = n.mem?.[p.id] ?? null, rng = () => this.api.rng();
    const said = this.said.get(n.id) ?? [], heard = this.heard.get(p.id) ?? [];
    const text = talkLine(n.person ?? { job: n.kind === "cop" ? "police" : n.kind === "clerk" ? "clerk" : "local", temper: "chill", armed: false, cash: 0 }, mem, this.seen(p, n), rng, [...said, ...heard]);
    said.push(text); heard.push(text);
    if (said.length > SAID) said.shift();
    if (heard.length > HEARD) heard.shift();
    this.said.delete(n.id); this.said.set(n.id, said); // newest last: the oldest person is forgotten first
    if (this.said.size > 300) this.said.delete(this.said.keys().next().value!);
    this.heard.set(p.id, heard);
    if (CALM.has(n.mood)) { // stop, face you and talk (or back off if you've been trouble)
      n.mood = "busy"; n.anim = mem && mem !== "talked" ? "handsUp" : "chat"; n.until = Math.max(n.until === Infinity ? Infinity : 0, now + 5000);
      if (!n.y) n.ry = Math.atan2(p.x - n.x, p.z - n.z);
    }
    if (!mem) (n.mem ??= {})[p.id] = "talked";
    npcs!.say(n.id, text);
    return true;
  }

  /** What a person can see when p talks to them. */
  private seen(p: Player, n: Npc): TalkCtx {
    const now = this.api.now(), combat = this.api.mod<CombatModule>("combat"), near = (o: { x: number; z: number }, r: number) => Math.hypot(o.x - n.x, o.z - n.z) < r;
    const crimes = this.crimes.filter((c) => now - c.at < 90_000 && near(c, 45));
    const car = p.inCar ? this.api.mod<CarsModule>("cars")?.get(p.inCar) : undefined;
    let crewFight = crimes.some((c) => c.by !== p.id && FIGHTS.has(c.kind) && now - c.at < 12_000 && near(c, 30) && this.api.player(c.by));
    for (const q of this.api.players()) if (q !== p && q.connected && now - q.lastPunchAt < 8000 && near(q, 30)) crewFight = true;
    let shop: TalkCtx["shop"] = null;
    if (n.kind === "clerk") {
      const b = this.api.mod<InteriorsModule>("interiors")?.buildingOf(p.id) ?? -1, it = b >= 0 ? interiorFor(b) : null, kind = it && shopKindOf(it);
      if (it && kind) shop = { kind, name: it.name };
    }
    return {
      hour: this.hour(), name: p.name, cash: p.cash, bank: p.bank, shop,
      downed: !!combat?.isDowned(p.id) || p.koUntil > now,
      stars: this.api.mod<WantedModule>("wanted")?.stars(p.id) ?? 0,
      armed: (combat?.heldBy(p.id) ?? "fists") !== "fists",
      stolenCar: !!car && car.owner !== "crew",
      crime: crimes.some((c) => c.by === p.id) ? "you" : crimes.length ? "near" : null,
      crewFight, tipsy: (this.tipsy.get(p.id) ?? 0) > now,
      district: p.realm ? undefined : districtOf(n.x, n.z),
    };
  }

  onLeave(p: Player) { this.talkAt.delete(p.id); this.heard.delete(p.id); this.tipsy.delete(p.id); }
}
