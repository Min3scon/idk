// Host traffic (ADR 0011): ~10 cars per player within 120 m, shared between players standing near each other, driven
// by shared/npc/traffic.ts at 10 Hz (every car every tick: a car stepped every 2nd / 4th tick stop-starts on screen). Lights run on the room clock. Every car has a driver
// with a life (citizen), so a carjack pulls out a real person who reacts by temperament. Gunfire makes drivers floor
// it; a timid driver stopped next to it abandons the car (it stays as a stealable world car) and runs.
// Snapshots carry cars as a flat number list [id, x, z, ry, v, flags, ...] (~30 bytes a car) and ttime, the room time
// of the step they come from (clients interpolate on that, not on the snapshot's time); model and colour go once per
// player in tinfo. Honks are events to players within 80 m.

import { AMBIENT_MODELS, carExitSpot, carSpec, runOverDamage, type CarModel } from "../cars";
import { buildRoadGraph, edgeLookup } from "../roadgraph";
import { ROADS, districtOf } from "../town";
import { hitSide } from "../crash";
import { SHOUT } from "../npc/life";
import { carFlags, knockCar, lane, lightNodes, lightStage, makeCar, placeCar, sMax, sMin, stepCar, type CarEvent, type Obstacle, type TCar } from "../npc/traffic";
import { citizen, type LifeModule } from "./life";
import type { CarsModule } from "./cars";
import type { CombatModule } from "./combat";
import type { Crime, NpcsModule } from "./npcs";
import type { ClientMsg } from "../protocol";
import { inVehicle, num, quant, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";

export type TrafficServerMsg = { t: "traffic"; ev: "honk"; id: number };
/** My car hit host traffic car id: the shove it took (m/s). The host checks I'm driving next to it. */
export type TrafficClientMsg = { t: "traffic_knock"; id: number; vx: number; vz: number };
export interface TrafficInfo { id: number; model: string; color: string }

export const TRAFFIC_PER_PLAYER = 10;
export const TRAFFIC_CAP = 36;
export const TRAFFIC_R = 120;
/** New cars appear at least this far from every player (clients hide traffic past ~100 m). */
export const TRAFFIC_SPAWN_MIN = 75;
export const TRAFFIC_VIEW = 125;
export const TRAFFIC_TICK_MS = 100;
/** Clients draw traffic this many ms behind the host (a sample can be one tick + one snapshot + network jitter old),
 *  and carry a car on at its last speed for up to TRAFFIC_AHEAD ms when a snapshot is later than that. */
export const TRAFFIC_DELAY = 230, TRAFFIC_AHEAD = 150;
/** Least damage of a run-over (a shove-through at walking pace); faster cars hurt more (runOverDamage). */
export const RUN_OVER_DAMAGE = 30;
const LOUD = new Set(["shoot", "bullet", "explosion"]);

export class TrafficModule implements RoomModule {
  name = "traffic";
  readonly g = buildRoadGraph(ROADS);
  private lights = lightNodes(this.g);
  private near = edgeLookup(this.g);
  private api!: RoomApi;
  private cars = new Map<number, TCar>();
  private known = new Map<string, Set<number>>();
  private obs: Obstacle[] = [];
  /** Where each player was when last seen moving, and when: standing still vs stepping out (npc/traffic REACT_MS). */
  private seen = new Map<string, { x: number; z: number; at: number }>();
  private nObs = 0;
  private nextId = 1;
  private lastTick = 0;
  private lastPop = 0;
  private n = 0;

  init(api: RoomApi) { this.api = api; }
  get(id: number) { return this.cars.get(id); }
  count() { return this.cars.size; }
  all() { return this.cars.values(); }

  /** Carjack / abandon: the car leaves traffic (it becomes a networked car). */
  take(id: number): TCar | undefined {
    const c = this.cars.get(id);
    if (c) { this.cars.delete(id); for (const k of this.known.values()) k.delete(id); }
    return c;
  }

  /** Called by npcs.crime: gunfire and blasts make drivers floor it; a timid one stopped close by bails out. */
  crime(c: Crime) {
    if (!LOUD.has(c.kind)) return;
    const now = this.api.now();
    for (const t of [...this.cars.values()]) {
      const d = Math.hypot(t.x - c.x, t.z - c.z);
      if (d > 40) continue;
      t.panicUntil = now + 6000;
      const timid = t.driver.person.temper === "nervous" || t.driver.person.temper === "chill";
      if (d < 14 && timid && t.v < 5 && this.api.rng() < 0.6) this.abandon(t, c);
    }
  }

  private abandon(t: TCar, c: Crime) {
    const cars = this.api.mod<CarsModule>("cars"), spec = carSpec(t.model);
    if (!cars || !spec) return;
    const ry = Math.atan2(t.fx, t.fz), car = cars.spawn(t.model, t.color, t.x, t.z, ry, "world", null);
    if (!car) return;
    this.take(t.id);
    const spot = carExitSpot({ x: t.x, z: t.z, ry }, spec, 0);
    const n = this.api.mod<LifeModule>("life")?.person(spot.x, spot.z, ry, { ambient: true });
    if (!n) return;
    n.person = t.driver.person; n.look = t.driver.look; n.name = t.driver.name;
    n.fromX = c.x; n.fromZ = c.z; n.mood = "flee"; n.anim = "run"; n.until = this.api.now() + 9000;
    this.api.mod<NpcsModule>("npcs")?.say(n.id, SHOUT.abandon[Math.floor(this.api.rng() * SHOUT.abandon.length)]);
  }

  tick(now: number) {
    if (now - this.lastTick < TRAFFIC_TICK_MS) return;
    const dt = Math.min(0.25, (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.n++;
    const players: Player[] = [];
    for (const p of this.api.players()) if (p.connected && !p.realm) players.push(p);
    if (now - this.lastPop >= 1000) { this.lastPop = now; this.populate(players); }
    if (!this.cars.size) return;
    // what's in the road: people on foot (players and NPCs) and the networked cars (crew, stolen, police)
    this.nObs = 0;
    for (const p of players) if (!inVehicle(p)) this.ob(p.id, p.x, p.z, 0.4, true, true, this.moving(p, now));
    const npcs = this.api.mod<NpcsModule>("npcs");
    if (npcs) for (const n of npcs.all()) if (n.x < 3000) this.ob(n.id, n.x, n.z, 0.35, true, false, false); // interiors live at x 4000+
    const cars = this.api.mod<CarsModule>("cars");
    if (cars) for (const c of cars.list()) this.ob(c.id, c.x, c.z, 1.3, false, false, false);
    this.obs.length = this.nObs;
    const stage = lightStage(now / 1000), rng = () => this.api.rng();
    for (const c of [...this.cars.values()]) {
      const ev = stepCar(c, this.g, this.lights, stage, this.cars.values(), this.obs, dt, now, rng);
      if (ev) this.event(c, ev, players);
    }
  }

  private ob(id: string, x: number, z: number, r: number, person: boolean, player: boolean, moving: boolean) {
    const o = this.obs[this.nObs] ??= { id, x, z, r, person, player, moving };
    o.id = id; o.x = x; o.z = z; o.r = r; o.person = person; o.player = player; o.moving = moving;
    this.nObs++;
  }

  /** Moved over 5 cm since it last did, under 0.4 s ago (moves come at ~10 Hz like the ticks, so allow a missed one). */
  private moving(p: Player, now: number) {
    let s = this.seen.get(p.id);
    if (!s) this.seen.set(p.id, (s = { x: p.x, z: p.z, at: 0 }));
    if (Math.abs(p.x - s.x) + Math.abs(p.z - s.z) > 0.05) { s.x = p.x; s.z = p.z; s.at = now; }
    return now - s.at < 400;
  }

  private event(c: TCar, ev: Exclude<CarEvent, null>, players: Player[]) {
    if (ev === "around") return;
    if (ev === "honk") {
      for (const p of players) if (Math.hypot(p.x - c.x, p.z - c.z) < 80) this.api.send(p.id, { t: "traffic", ev: "honk", id: c.id });
      return;
    }
    const v = this.api.player(ev.hit);
    if (v && !inVehicle(v)) this.api.mod<CombatModule>("combat")?.damage(v, Math.max(RUN_OVER_DAMAGE, runOverDamage(c.v, carSpec(c.model)?.mass ?? 1200)), null, "fists", "body", c.fx, c.fz, true);
  }

  /** Cars nobody is near go; each player gets up to TRAFFIC_PER_PLAYER around them (2 new ones a second). */
  private populate(players: Player[]) {
    if (!players.length) return; // everyone's away (or reconnecting after a host change): keep the street as it is
    for (const c of [...this.cars.values()]) if (!players.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < TRAFFIC_R + 30)) this.take(c.id);
    for (const p of players) {
      let have = 0;
      for (const c of this.cars.values()) if (Math.hypot(c.x - p.x, c.z - p.z) < TRAFFIC_R + 30) have++; // everything still kept counts
      for (let k = 0; k < 2 && have < TRAFFIC_PER_PLAYER && this.cars.size < TRAFFIC_CAP; k++) have += this.spawnNear(p, players) ? 1 : TRAFFIC_PER_PLAYER;
    }
  }

  private spawnNear(p: Player, players: Player[]): boolean {
    const rng = () => this.api.rng();
    for (let tries = 0; tries < 6; tries++) {
      const cand = this.near(p.x, p.z, TRAFFIC_R);
      if (!cand.length) return false;
      const e = cand[Math.floor(rng() * cand.length)], d = rng() < 0.5 ? 0 : 1, lo = sMin(this.g, e, d), hi = sMax(this.g, e, d);
      if (hi - lo < 2) continue;
      const s = lo + rng() * (hi - lo), at = lane(this.g, e, d, s), x = at.x, z = at.z;
      const dp = Math.hypot(x - p.x, z - p.z);
      if (dp > TRAFFIC_R || players.some((o) => Math.hypot(o.x - x, o.z - z) < TRAFFIC_SPAWN_MIN)) continue;
      let clear = true;
      for (const o of this.cars.values()) if (Math.abs(o.x - x) < 10 && Math.abs(o.z - z) < 10) { clear = false; break; }
      if (!clear) continue;
      const model = AMBIENT_MODELS[Math.floor(rng() * AMBIENT_MODELS.length)], cols = carSpec(model)!.colors;
      const c = makeCar(this.nextId++, model, cols[Math.floor(rng() * cols.length)], citizen(Math.floor(rng() * 2 ** 31), districtOf(x, z)), 8 + rng() * 5);
      placeCar(c, this.g, e, d, s);
      c.v = c.vmax * 0.6;
      this.cars.set(c.id, c);
      return true;
    }
    return false;
  }

  snapshot(p: Player, out: SnapshotBuilder) {
    if (!this.cars.size) return;
    let k = this.known.get(p.id);
    if (!k) this.known.set(p.id, (k = new Set()));
    const flat: number[] = [], info: TrafficInfo[] = [];
    for (const c of this.cars.values()) {
      if (Math.abs(c.x - p.x) > TRAFFIC_VIEW || Math.abs(c.z - p.z) > TRAFFIC_VIEW) continue;
      flat.push(c.id, quant(c.x), quant(c.z), quant(Math.atan2(c.fx, c.fz)), quant(c.v), carFlags(c));
      if (!k.has(c.id)) { k.add(c.id); info.push({ id: c.id, model: c.model, color: c.color }); }
    }
    if (flat.length) { out.traffic = flat; out.ttime = this.lastTick; }
    if (info.length) out.tinfo = info;
  }

  onLeave(p: Player) { this.known.delete(p.id); this.seen.delete(p.id); }

  handle(p: Player, msg: ClientMsg): boolean {
    if (msg.t !== "traffic_knock") return false;
    const c = this.cars.get(msg.id);
    if (!c || !p.inCar || !num(msg.vx) || !num(msg.vz) || Math.hypot(c.x - p.x, c.z - p.z) > 12) return true;
    const k = Math.min(1, 12 / (Math.hypot(msg.vx, msg.vz) || 1)); // no flinging cars across town
    knockCar(c, msg.vx * k, msg.vz * k, this.api.now());
    // Z24: a hard knock dents it on the side it came from (the push points away from the hit)
    const dv = Math.hypot(msg.vx, msg.vz) * k;
    if (dv > 2) { c.dent = Math.min(1, c.dent + dv / 16); c.dentSide = hitSide(Math.atan2(c.fx, c.fz), -msg.vx, -msg.vz, c.len, carSpec(c.model)?.width ?? 1.9); }
    return true;
  }

  /** Traffic survives a save / host migration: [edge, dir, s, model index, colour, vmax] per car (drivers are re-rolled). */
  saveRun() {
    const cars: (number | string)[] = [];
    for (const c of this.cars.values()) cars.push(c.edge, c.dir, Math.round(c.s), AMBIENT_MODELS.indexOf(c.model), c.color, Math.round(c.vmax * 10) / 10);
    return { cars };
  }

  /** Untrusted: drop anything that isn't a real lane on this road graph. */
  restoreRun(data: unknown) {
    const a = data && typeof data === "object" ? (data as { cars?: unknown }).cars : null;
    if (!Array.isArray(a)) return;
    for (let i = 0; i + 5 < a.length && this.cars.size < TRAFFIC_CAP; i += 6) {
      const [e, d, s, m, col, vmax] = a.slice(i, i + 6), model = AMBIENT_MODELS[m as number] as CarModel | undefined;
      if (!num(e) || !this.g.edges[e] || (d !== 0 && d !== 1) || !num(s) || !model || typeof col !== "string" || col.length > 9 || !num(vmax)) continue;
      const lo = sMin(this.g, e, d), hi = sMax(this.g, e, d), seed = Math.floor(this.api.rng() * 2 ** 31);
      const at = lane(this.g, e, d, Math.max(lo, Math.min(hi, s)));
      const c = makeCar(this.nextId++, model, col, citizen(seed, districtOf(at.x, at.z)), Math.max(4, Math.min(13, vmax)));
      placeCar(c, this.g, e, d, Math.max(lo, Math.min(hi, s)));
      this.cars.set(c.id, c);
    }
  }
}
