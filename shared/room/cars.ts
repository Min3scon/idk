// Networked cars: team cars bought at the dealership, plus world cars stolen from ambient traffic or the
// kerb (car_promote, ADR 0001). Driven by one player (client-simulated, speed-checked here), passengers
// ride along. Cars have health: crashes, bullets and blasts take it down; at 0 they burn, then explode.

import type { CarOwner, CarState, ClientMsg, Look, RoomState } from "../protocol";
import { TOWN_BOUNDS, DEALERSHIP, nearestRoad } from "../town";
import { RUN_OVER_MIN, carHits, runOverDamage } from "../cars";
import { AMBIENT_MODELS, CAR_CAP, CAR_ENTER_RANGE, CAR_RESALE, CRASH_DAMAGE, MAX_CAR_SPEED, MAX_CARS, carExitSpot, carSpec, type CarModel } from "../cars";
import { CAR_HP } from "../combat/weapons";
import { DENT_PER_HP, FLIP_REST_MS, addDent, flipDone, flipMs, isSide, rollFlip, type Flip } from "../crash";
import { clamp, moveCredit, num, pub, quant, validLook, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import type { EconomyModule } from "./economy";
import { RV_COLOR, RV_ID, RV_RESPAWN_MS, canBoard } from "../rv";
import { RV_SPOT } from "../town";
import type { NpcsModule } from "./npcs";
import type { CombatModule } from "./combat";
import type { CrimeKind } from "./npcs";
import type { WantedModule } from "./wanted";
import type { LifeModule } from "./life";
import type { TrafficModule } from "./traffic";

export type CarsClientMsg =
  /** Dealership: buy a car with the shared wallet (stand in the showroom). */
  | { t: "buy_car"; model: CarModel; color: string }
  /** Dealership: sell a parked team car back for CAR_RESALE of its price. */
  | { t: "sell_car"; car: string }
  /** Get into a car in reach (driver seat if free, else a passenger seat). */
  | { t: "car_enter"; car: string }
  | { t: "car_exit" }
  | { t: "car_siren"; on: boolean }
  /** Driver only: the car's new position (instead of "move" while driving). speed in m/s. */
  | { t: "car_move"; x: number; z: number; ry: number; speed: number; /** driver's performance.now() when the car was there */ at?: number }
  /** Driver only: impact energy (kJ) my car took since the last report, and the side the biggest hit landed on (crash.ts Side). */
  | { t: "car_crash"; kj: number; side?: number; /** flip speed of that hit (m/s): no more than the closing speed */ v?: number }
  /** Driver only (Z24): my car hit car `car`, which no player drives (a cop's, a parked one): the energy it took and where. */
  | { t: "car_ram"; car: string; kj: number; side: number; v?: number }
  /** Z24: push car `car` (lying on its side or roof) back onto its wheels: its driver (Space) or anyone beside it (F). */
  | { t: "car_right"; car: string }
  /** Driver only: my car hit this player / networked NPC (the host checks speed and reach, then hurts and flings them). */
  | { t: "car_hit"; kind: "player" | "npc"; id: string }
  /** Take ambient car `local` (my traffic / parked car): it becomes a world car and I get in. occupied = someone was driving it
   *  (carjack); locked = I smashed a window first (sets the alarm off). */
  | { t: "car_promote"; local: number; model: CarModel; color: string; x: number; z: number; ry: number; speed: number; occupied: boolean; driverLook?: Look; locked: boolean; /** A host traffic car (its model, spot and driver are the host's, not the sender's). */ tid?: number }
  | { t: "honk" }
  /** Phone: pay the mechanic MECHANIC_FEE cash to bring the nearest parked crew car to the road next to you. */
  | { t: "car_deliver" };

export type CarsServerMsg =
  /** A car was bought, stolen, changed driver/passengers/health, or (gone: true) sold / despawned. */
  | { t: "car"; car: CarState; gone?: boolean }
  /** To the promoter only: your ambient car `local` is networked car `id` now (hide your copy). */
  | { t: "car_promoted"; local: number; id: string }
  /** One-off car moments: the driver's door yanked open, a window smashed. */
  | { t: "car_fx"; car: string; fx: "jack" | "smash" }
  | { t: "honk"; car: string };

/** Interest radius: cars further than this from you are left out of your snapshots. */
export const CAR_VIEW = 300;
/** A world car nobody comes within KEEP_R of for KEEP_MS is cleared away. */
export const KEEP_R = 200;
export const KEEP_MS = 120_000;
/** What a carjacked driver shouts once they hit the tarmac. */
const JACKED = ["Hey! That's MY car!", "I just had that car cleaned!", "Give me back my ride!", "Not my car! Not again!"];
/** On fire this long, then it explodes; the wreck stays WRECK_MS. */
export const BURN_MS = 6000;
export const WRECK_MS = 60_000;
export const BOOM_R = 7;
export const BOOM_DAMAGE = 90;
export const ALARM_MS = 20_000;
export const ALARM_ODDS = 1; // C3: a smashed window always sets the alarm off (playtest: stealing felt silent)
/** Slack for a moving car (it rolls on a little after you grabbed it on your screen). */
const PROMOTE_SLACK = 3;
const MSGS = new Set<string>(["buy_car", "sell_car", "car_enter", "car_exit", "car_move", "car_crash", "car_ram", "car_right", "car_hit", "car_promote", "honk", "car_deliver", "car_siren"]);
/** Phone: what the mechanic charges (cash) to bring a parked crew car to the road next to you. */
export const MECHANIC_FEE = 50;

/** bought: from the dealership (saved with the run; garage cars go home with the house instead). */
type Car = CarState & { speed: number; lastMoveAt: number; seenAt: number; burnAt: number; wreckAt: number; crashAt: number; bought?: boolean;
  /** Room time the car was at x/z (VEH3: snapshots carry it so watchers space samples right); off/offBy/offAt map the driver's clock to it. */
  at?: number; off?: number; offBy?: string; offAt?: number;
  /** AC1: metres the driver's next moves may still cover (moveCredit), and the speed the host last measured (m/s). */
  credit?: number; seen?: number };

export function carPub(c: CarState): CarState {
  const o: CarState = { id: c.id, model: c.model, color: c.color, x: c.x, z: c.z, ry: c.ry, driver: c.driver, passengers: [...c.passengers] };
  if (c.owner && c.owner !== "crew") o.owner = c.owner;
  if (c.hp !== undefined && c.hp < CAR_HP) o.hp = Math.ceil(c.hp);
  if (c.wreck) o.wreck = true;
  if (c.siren) o.siren = true;
  if (c.locked) o.locked = true;
  if (c.smashed) o.smashed = true;
  if (c.alarm) o.alarm = c.alarm;
  if (c.dents) o.dents = [...c.dents];
  if (c.flip) o.flip = { ...c.flip };
  return o;
}

/** Saved dents / flip (untrusted): four 0..1 numbers; a car lying on its side or roof lands there again and rests (Z24). */
const RESTORED_REST_MS = 5 * FLIP_REST_MS;

function restoreCrash(o: { dents?: unknown; flip?: unknown }, now: number): Pick<CarState, "dents" | "flip"> {
  const d = Array.isArray(o.dents) && o.dents.length === 4 && o.dents.every(num) ? (o.dents as number[]).map((v) => clamp(v, 0, 1)) : undefined;
  const f = o.flip as Partial<Flip> | null | undefined;
  const ok = !!f && typeof f === "object" && (f.ax === 0 || f.ax === 1) && (f.dir === 1 || f.dir === -1) && (f.turns === 0 || f.turns === 1) && (f.land === 1 || f.land === 2);
  // rests long enough that the crew, back from the reload, finds it as it was; then it rights itself or gets pushed
  const flip = ok ? { ax: f!.ax!, dir: f!.dir!, turns: f!.turns!, land: f!.land!, at: 0, up: now + RESTORED_REST_MS } : undefined;
  if (flip) flip.at = now - flipMs(flip);
  return { dents: d?.some((v) => v > 0) ? d : undefined, flip };
}

export class CarsModule implements RoomModule {
  name = "cars";
  private api!: RoomApi;
  private cars = new Map<string, Car>();
  private nextCarId = 1;
  private promotedAt = new Map<string, number>();

  init(api: RoomApi) {
    this.api = api;
    this.parkRv();
  }

  /** The crew's Lucky Rover: always there, never sold. */
  rv() {
    return this.cars.get(RV_ID)!;
  }

  private parkRv() {
    const now = this.api.now();
    const rv: Car = this.cars.get(RV_ID) ?? { id: RV_ID, model: "rv" as CarModel, color: RV_COLOR, x: 0, z: 0, ry: 0, driver: null, passengers: [], owner: "crew", speed: 0, lastMoveAt: now, seenAt: now, burnAt: 0, wreckAt: 0, crashAt: 0 };
    Object.assign(rv, { x: RV_SPOT.x, z: RV_SPOT.z, ry: RV_SPOT.ry, speed: 0, lastMoveAt: now, wreck: false, hp: carSpec("rv")!.hp, dents: undefined, flip: undefined });
    this.cars.set(RV_ID, rv);
    return rv;
  }

  /** Wrecked: back to the trailer park after RV_RESPAWN_MS. Otherwise it stays where the crew parked it, however far
   *  away they are (wasted at the hospital, across town): the map and the phone's mechanic find it. */
  private tickRv(now: number) {
    const rv = this.rv();
    if (rv.wreck && now - rv.wreckAt >= RV_RESPAWN_MS) this.api.send(null, { t: "car", car: carPub(this.parkRv()) });
  }

  onJoin(p: Player) {
    p.lastHonk = 0;
  }

  /** Reload / host migration: the Rover where the crew left it (heading, hp, wreck) and the dealership cars. */
  saveRun() {
    const keep = (c: Car) => ({ model: c.model, color: c.color, x: c.x, z: c.z, ry: c.ry, hp: c.hp, wreck: !!c.wreck, ...(c.dents && { dents: c.dents }), ...(c.flip && { flip: c.flip }) });
    const all = [...this.cars.values()];
    // driven: a crewmate's stolen car (a cop car too) comes back parked where they left it, not gone (Z18)
    return { rv: keep(this.rv()), bought: all.filter((c) => c.bought).map(keep), driven: all.filter((c) => !c.bought && c.id !== RV_ID && c.driver && !c.driver.startsWith("n:")).map(keep) };
  }

  /** Untrusted (sessionStorage / a crewmate's save): bad numbers, unknown or unbuyable models are dropped. Nobody is in a car after. */
  restoreRun(data: unknown) {
    const d = (data && typeof data === "object" ? data : {}) as { rv?: unknown; bought?: unknown; driven?: unknown };
    const now = this.api.now(), B = TOWN_BOUNDS;
    const put = (car: Car, v: unknown, maxHp: number) => {
      const o = v as Partial<Record<keyof CarState, unknown>> | null;
      if (!o || typeof o !== "object" || !num(o.x) || !num(o.z) || !num(o.ry)) return false;
      const hp = num(o.hp) ? clamp(o.hp, 0, maxHp) : maxHp, wreck = o.wreck === true || hp === 0;
      Object.assign(car, { x: clamp(o.x, B.minX, B.maxX), z: clamp(o.z, B.minZ, B.maxZ), ry: o.ry % (Math.PI * 2), hp: wreck ? 0 : hp, wreck, wreckAt: now, speed: 0, driver: null, passengers: [], lastMoveAt: now, ...restoreCrash(o, now) });
      if (car.model === "rv") delete car.flip;
      return true;
    };
    put(this.rv(), d.rv, carSpec("rv")!.hp);
    for (const v of Array.isArray(d.bought) ? d.bought.slice(0, MAX_CARS - 1) : []) {
      const spec = carSpec(String((v as { model?: unknown } | null)?.model));
      if (!spec || spec.price <= 0) continue;
      const color = String((v as { color?: unknown }).color);
      const car = this.add({ model: spec.model, color: spec.colors.includes(color) ? color : spec.colors[0], x: 0, z: 0, ry: 0, driver: null, passengers: [], owner: "crew", bought: true, speed: 0, lastMoveAt: now });
      if (!put(car, v, CAR_HP)) this.cars.delete(car.id);
      else if (!car.wreck && car.hp === CAR_HP) delete car.hp; // as bought: a full bar
    }
    for (const v of Array.isArray(d.driven) ? d.driven.slice(0, MAX_CARS) : []) {
      const spec = carSpec(String((v as { model?: unknown } | null)?.model));
      if (!spec || spec.model === "rv" || this.cars.size >= MAX_CARS) continue;
      const color = String((v as { color?: unknown }).color);
      const car = this.add({ model: spec.model, color: spec.colors.includes(color) ? color : spec.colors[0], x: 0, z: 0, ry: 0, driver: null, passengers: [], owner: "world", speed: 0, lastMoveAt: now });
      if (!put(car, v, spec.hp)) this.cars.delete(car.id);
      else if (!car.wreck && car.hp === spec.hp) delete car.hp;
    }
  }

  onLeave(p: Player) {
    if (p.inCar) this.leaveCar(p);
  }

  state(): Partial<RoomState> {
    return { cars: [...this.cars.values()].map(carPub) };
  }

  get(id: string): CarState | undefined {
    return this.cars.get(id);
  }

  list(): IterableIterator<CarState> {
    return this.cars.values();
  }

  /** True if a body of radius r at (x, z) would stand inside a car (NPC walkers go round parked and moving cars). */
  blocks(x: number, z: number, r: number): boolean {
    for (const c of this.cars.values()) {
      if (Math.abs(c.x - x) > 6 || Math.abs(c.z - z) > 6) continue;
      const s = carSpec(c.model);
      if (s && carHits(c.x, c.z, c.ry, s.length, s.width, x, z, r)) return true;
    }
    return false;
  }

  private hitAt = new Map<string, number>();
  private flings: { kind: "player" | "npc"; id: string; by: string; dmg: number; dx: number; dz: number; at: number }[] = [];
  /** Driver p says their car hit someone. Checks: p drives a working car, it is going at least RUN_OVER_MIN, the target is
   *  at the car (slack for lag grows with speed), once per target per 0.8 s. The hit lands a beat later (a just-promoted
   *  pedestrian's body exists on every screen by then) as damage plus a fling along the car's motion. */
  runOver(p: Player, kind: "player" | "npc", id: string): boolean {
    const car = p.inCar ? this.cars.get(p.inCar) : undefined;
    if (!car || car.driver !== p.id || car.wreck || typeof id !== "string") return false;
    const now = this.api.now();
    // AC1: no faster than the host saw it go (a parked car can't claim top speed); a car that stopped reporting has stopped.
    const seen = now - car.lastMoveAt < 400 ? car.seen ?? 0 : 0;
    const speed = Math.min(Math.abs(car.speed), seen + 3), spec = carSpec(car.model);
    if (!spec || speed < RUN_OVER_MIN) return false;
    const t = kind === "player" ? this.api.player(id) : kind === "npc" ? this.api.mod<NpcsModule>("npcs")?.get(id) : undefined;
    if (!t || (kind === "player" && (id === p.id || (t as Player).inCar || (t as Player).aboard))) return false; // aboard: riding inside the Rover
    if (kind === "npc" && (t as { anim?: string }).anim === "drive") return false; // a cop at the wheel of a cruiser that rams you isn't run over (GitHub #32)
    if (!carHits(car.x, car.z, car.ry, spec.length, spec.width, t.x, t.z, 0.45 + 2 + speed * 0.25)) return false;
    if (now - (this.hitAt.get(id) ?? 0) < 800) return false;
    if (this.hitAt.size > 200) this.hitAt.clear();
    this.hitAt.set(id, now);
    const sg = car.speed < 0 ? -1 : 1, fling = Math.min(2.5, speed / 8);
    this.flings.push({ kind, id, by: p.id, dmg: runOverDamage(speed, spec.mass), dx: Math.sin(car.ry) * sg * fling, dz: Math.cos(car.ry) * sg * fling, at: now + 150 });
    return true;
  }

  /** Z23: no car runs player `id` over for the next `ms` (thrown clear of the Rover they just jumped out of). */
  spare(id: string, ms: number) {
    this.hitAt.set(id, this.api.now() + ms - 800); // runOver's 0.8 s per-target cooldown then runs until now + ms
  }

  private landFlings(now: number) {
    for (let i = this.flings.length - 1; i >= 0; i--) {
      const f = this.flings[i];
      if (now < f.at) continue;
      this.flings.splice(i, 1);
      if (f.kind === "npc") { this.api.mod<NpcsModule>("npcs")?.damage(f.id, f.dmg, f.by, "car", { x: f.dx, z: f.dz }); continue; }
      const v = this.api.player(f.id);
      if (v) this.api.mod<CombatModule>("combat")?.damage(v, f.dmg, this.api.player(f.by) ?? null, "fists", "body", f.dx, f.dz, true);
    }
  }

  snapshot(me: Player, out: SnapshotBuilder) {
    out.cars = [...this.cars.values()]
      .filter((c) => Math.hypot(c.x - me.x, c.z - me.z) <= CAR_VIEW)
      .map((c) => ({ id: c.id, x: quant(c.x), z: quant(c.z), ry: quant(c.ry), speed: c.speed, at: Math.round(c.at ?? c.lastMoveAt) }));
  }

  /** New run: everyone out, every car gone. */
  clear() {
    for (const p of this.api.players()) if (p.inCar) this.leaveCar(p);
    for (const c of this.cars.values()) if (c.id !== RV_ID) this.api.send(null, { t: "car", car: carPub(c), gone: true });
    this.cars.clear();
    this.api.send(null, { t: "car", car: carPub(this.parkRv()) });
  }

  /** The one damage path for cars: bullets, blasts (combat.ts) and crashes. Returns the hp left, null if no such car. */
  damage(id: string, amount: number, by: string | null): number | null {
    const c = this.cars.get(id);
    if (!c || !(amount > 0)) return c ? c.hp ?? CAR_HP : null;
    if (c.wreck || c.hp === 0) return 0;
    c.hp = Math.max(0, (c.hp ?? CAR_HP) - amount);
    if (c.hp === 0) {
      c.burnAt = this.api.now() + BURN_MS;
      this.api.send(null, { t: "feed", text: `A ${carSpec(c.model)!.name} is on fire! Get clear!`, kind: "danger" });
    }
    this.api.send(null, { t: "car", car: carPub(c) });
    if (c.hp === 0) this.boomBy.set(c.id, by);
    return c.hp;
  }
  private boomBy = new Map<string, string | null>();

  /** A crash of `kj` on `side` (Z24): damage the way the client sim counts wreckage (kJ / spec.hp of the bar, at most 30% a
   *  report), a dent on that side, and a big enough hit rolls or flips it (crash.ts; never the Rover). */
  private crash(c: Car, kj: number, side: unknown, v?: unknown) {
    const spec = carSpec(c.model)!, now = this.api.now();
    c.crashAt = now;
    const share = Math.min(0.3, (kj * CRASH_DAMAGE) / spec.hp);
    if (isSide(side) && !c.wreck && c.hp !== 0) {
      c.dents = addDent(c.dents, side, share);
      const vk = Math.sqrt((2000 * kj) / spec.mass); // the impact speed the energy stands for; the driver's v caps it
      c.flip ??= rollFlip(spec, num(v) && v >= 0 ? Math.min(vk, v) : vk, side, now, () => this.api.rng()) ?? undefined;
    }
    this.damage(c.id, share * CAR_HP, null);
  }

  /** Lying on its side or roof (not tumbling, not already rolling back). */
  private lying(c: Car, now: number) {
    return !!c.flip && c.flip.land > 0 && now >= c.flip.at + flipMs(c.flip) && now < c.flip.up;
  }

  /** A car the host drives (police units): driver may be an NPC id. null at the cap. */
  spawn(model: CarModel, color: string, x: number, z: number, ry: number, owner: CarOwner, driver: string | null): CarState | null {
    if (this.cars.size >= CAR_CAP) return null;
    const c = this.add({ model, color, x, z, ry, driver, passengers: [], owner, hp: CAR_HP, speed: 0, lastMoveAt: this.api.now() });
    this.changed(c.id);
    return c;
  }
  /** Host-driven cars move here (snapshots carry it). */
  place(id: string, x: number, z: number, ry: number, speed: number) {
    const c = this.cars.get(id);
    if (c) { c.x = x; c.z = z; c.ry = ry; c.speed = speed; c.at = this.api.now(); }
  }
  /** Tell everyone about a car whose driver / paint the host changed. */
  changed(id: string) { const c = this.cars.get(id); if (c) this.api.send(null, { t: "car", car: carPub(c) }); }
  repaint(id: string, color: string) { const c = this.cars.get(id); if (c) { c.color = color; this.changed(id); } }
  despawn(id: string) { const c = this.cars.get(id); if (c) this.remove(c); }

  tick(now: number) {
    if (this.flings.length) this.landFlings(now);
    for (const c of [...this.cars.values()]) {
      if (c.hp === 0 && !c.wreck && now >= c.burnAt) this.explode(c, now);
      else if (c.wreck && c.id !== RV_ID && now - c.wreckAt >= WRECK_MS) this.remove(c);
      else if (c.owner && c.owner !== "crew") {
        let near = !!c.driver || c.passengers.length > 0;
        for (const p of this.api.players()) if (!near && p.connected && Math.hypot(p.x - c.x, p.z - c.z) <= KEEP_R) near = true;
        if (near) c.seenAt = now;
        else if (now - c.seenAt >= KEEP_MS) this.remove(c);
      }
      if (c.alarm && now >= c.alarm) { c.alarm = 0; if (this.cars.has(c.id)) this.api.send(null, { t: "car", car: carPub(c) }); }
      if (c.flip && flipDone(c.flip, now) && this.cars.has(c.id)) { delete c.flip; this.changed(c.id); } // back on its wheels on every screen already
    }
    this.tickRv(now);
  }

  /** Cartoon explosion: everyone out, a blast for people, NPCs and other cars nearby; the wreck stays a minute. */
  private explode(c: Car, now: number) {
    for (const id of [c.driver, ...c.passengers]) { const p = id ? this.api.player(id) : undefined; if (p) this.leaveCar(p); }
    c.wreck = true; c.wreckAt = now; c.speed = 0; c.alarm = 0;
    this.api.send(null, { t: "car", car: carPub(c) });
    const by = this.boomBy.get(c.id) ?? null;
    this.boomBy.delete(c.id);
    this.api.mod<CombatModule>("combat")?.explode(by, c.x, 0.8, c.z, BOOM_R, BOOM_DAMAGE, "launcher");
  }

  private remove(c: Car) {
    for (const id of [c.driver, ...c.passengers]) { const p = id ? this.api.player(id) : undefined; if (p) this.leaveCar(p); }
    this.cars.delete(c.id);
    this.api.send(null, { t: "car", car: carPub(c), gone: true });
  }

  private crime(kind: CrimeKind, x: number, z: number, by: string) {
    this.api.mod<WantedModule>("wanted")?.crime({ kind, x, z, by });
  }

  private inShowroom(p: Player) {
    const r = DEALERSHIP.showroom;
    return p.x >= r.minX - 0.5 && p.x <= r.maxX + 0.5 && p.z >= r.minZ - 0.5 && p.z <= r.maxZ + 0.5;
  }

  /** Downed or knocked out: no getting into a car or the Rover (GitHub #29). */
  down(p: Player, now: number) {
    return !!this.api.mod<CombatModule>("combat")?.isDowned(p.id) || p.koUntil > now;
  }

  /** p gets out of their car and stands beside it (combat.wasted moves them on to the hospital). */
  leaveCar(p: Player) {
    const car = p.inCar ? this.cars.get(p.inCar) : undefined;
    p.inCar = null;
    if (!car) return;
    const spec = carSpec(car.model)!;
    let seat = 0;
    if (car.driver === p.id) {
      car.driver = null;
      car.speed = 0;
      delete car.siren;
    } else {
      seat = car.passengers.indexOf(p.id) + 1;
      car.passengers = car.passengers.filter((id) => id !== p.id);
    }
    const spot = carExitSpot(car, spec, seat);
    p.x = clamp(spot.x, TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX);
    p.z = clamp(spot.z, TOWN_BOUNDS.minZ, TOWN_BOUNDS.maxZ);
    p.lastMoveAt = this.api.now();
    p.anim = "idle";
    this.api.send(null, { t: "car", car: carPub(car) });
    this.api.send(null, { t: "player", player: pub(p) });
  }

  /** The Rover's driver stands up into its cabin (the lobby module has put them there): the seat empties, the van stops. */
  standUp(p: Player) {
    const rv = this.rv();
    if (rv.driver !== p.id) return;
    rv.driver = null;
    rv.speed = 0;
    p.inCar = null;
    p.anim = "idle";
    this.api.send(null, { t: "car", car: carPub(rv) });
    this.api.send(null, { t: "player", player: pub(p) });
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (!MSGS.has(msg.t)) return false;
    this.on(p, msg as CarsClientMsg);
    return true;
  }

  private add(c: Omit<Car, "seenAt" | "burnAt" | "wreckAt" | "crashAt" | "id">): Car {
    const now = this.api.now();
    const car: Car = { ...c, id: `c${this.nextCarId++}`, seenAt: now, burnAt: 0, wreckAt: 0, crashAt: 0 };
    this.cars.set(car.id, car);
    return car;
  }

  private promote(p: Player, m: Extract<CarsClientMsg, { t: "car_promote" }>): void {
    const now = this.api.now();
    const err = (s: string) => this.api.error(p.id, s);
    if (!num(m.x) || !num(m.z) || !num(m.ry) || !Number.isInteger(m.local) || m.local < 0 || m.local > 1e6) return;
    if (m.tid !== undefined && !Number.isInteger(m.tid)) return;
    const traffic = this.api.mod<TrafficModule>("traffic"), tc = m.tid !== undefined ? traffic?.get(m.tid) : undefined;
    if (m.tid !== undefined) {
      if (!tc) return err("It drove off");
      m = { ...m, model: tc.model, color: tc.color, x: tc.x, z: tc.z, ry: Math.atan2(tc.fx, tc.fz), speed: tc.v, occupied: true, locked: false };
    }
    if (!AMBIENT_MODELS.includes(m.model)) return;
    if (p.inCar || p.seat || p.challenge || p.carrying || p.carriedBy || this.down(p, now)) return;
    const spec = carSpec(m.model)!;
    if (Math.hypot(m.x - p.x, m.z - p.z) > CAR_ENTER_RANGE + spec.length / 2 + PROMOTE_SLACK) return err("Walk up to the car");
    // A crewmate already took this one (parked cars are the same on every screen): just get in.
    for (const c of this.cars.values()) if (Math.hypot(c.x - m.x, c.z - m.z) < 2.5) {
      this.api.send(p.id, { t: "car_promoted", local: m.local, id: c.id });
      return this.on(p, { t: "car_enter", car: c.id });
    }
    if (now - (this.promotedAt.get(p.id) ?? -Infinity) < 1000) return;
    if (this.cars.size - 1 >= CAR_CAP) { // - 1: the crew's Rover is always there and never counts
      let old: Car | null = null;
      for (const c of this.cars.values()) if (c.owner && c.owner !== "crew" && !c.driver && !c.passengers.length && (!old || c.seenAt < old.seenAt)) old = c;
      if (!old) return err("Too many cars about. Ditch one first.");
      this.remove(old);
    }
    this.promotedAt.set(p.id, now);
    if (tc) traffic!.take(tc.id);
    const x = clamp(m.x, TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX), z = clamp(m.z, TOWN_BOUNDS.minZ, TOWN_BOUNDS.maxZ);
    const color = spec.colors.includes(m.color) ? m.color : spec.colors[0];
    const car = this.add({ model: spec.model, color, x, z, ry: m.ry % (Math.PI * 2), driver: null, passengers: [], owner: "world" as CarOwner, hp: CAR_HP, speed: 0, lastMoveAt: now });
    if (tc && tc.dent > 0 && isSide(tc.dentSide)) car.dents = addDent(undefined, tc.dentSide, tc.dent / DENT_PER_HP); // a knocked-about car keeps its dent
    this.api.send(null, { t: "car", car: carPub(car) });
    this.api.send(p.id, { t: "car_promoted", local: m.local, id: car.id });
    if (m.locked) {
      car.smashed = true;
      this.api.send(null, { t: "car_fx", car: car.id, fx: "smash" });
      if (this.api.rng() < ALARM_ODDS) {
        car.alarm = now + ALARM_MS;
        this.crime("car_alarm", x, z, p.id);
      }
    }
    if (m.occupied) {
      // The driver is yanked out by the door and stumbles (a hit), then flees or squares up (npc brain).
      this.api.send(null, { t: "car_fx", car: car.id, fx: "jack" });
      const npcs = this.api.mod<NpcsModule>("npcs");
      const spot = carExitSpot(car, spec, 0);
      // A traffic car's driver is a person with a life (job, temperament, maybe armed); they react to you by it.
      const life = this.api.mod<LifeModule>("life");
      const n = tc && life ? life.person(spot.x, spot.z, car.ry + Math.PI / 2) : npcs?.spawn("ped", spot.x, spot.z, { ry: car.ry + Math.PI / 2, look: validLook(m.driverLook) ?? undefined });
      if (n && tc) { n.person = tc.driver.person; n.look = tc.driver.look; n.name = tc.driver.name; n.brave = tc.driver.person.temper === "brave"; }
      const dx = spot.x - x, dz = spot.z - z, d = Math.hypot(dx, dz) || 1;
      if (n) {
        const line = npcs!.jackedOut(n.id, p, dx / d, dz / d);
        this.api.send(null, { t: "npc", ev: "say", id: n.id, text: line ?? JACKED[Math.floor(this.api.rng() * JACKED.length)] });
      }
    }
    this.crime(m.occupied ? "carjack" : "car_theft", x, z, p.id);
    this.on(p, { t: "car_enter", car: car.id });
  }

  private on(p: Player, msg: CarsClientMsg): void {
    const now = this.api.now();
    const playerId = p.id;
    const err = (m: string) => this.api.error(playerId, m);
    switch (msg.t) {
      case "car_promote":
        return this.promote(p, msg);
      case "buy_car": {
        const spec = carSpec(msg.model);
        if (!spec || spec.price <= 0) return; // price 0 = police, army etc.: never for sale
        if (this.api.mod<EconomyModule>("economy").phase !== "playing") return err("The dealership opens when the run starts");
        if (!this.inShowroom(p)) return err("Walk into the showroom to buy");
        if ([...this.cars.values()].filter((c) => !c.owner || c.owner === "crew").length >= MAX_CARS) return err("The lot is full. Sell one first.");
        if (this.cars.size - 1 >= CAR_CAP) return err("Too many cars about. Ditch one first.");
        const color = spec.colors.includes(msg.color) ? msg.color : spec.colors[0];
        const used = new Set([...this.cars.values()].map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}`));
        const slot = DEALERSHIP.lot.find((l) => !used.has(`${l.x.toFixed(1)},${l.z.toFixed(1)}`)) ?? DEALERSHIP.lot[0];
        if (!this.api.take(p.id, spec.price, `bought a ${spec.name}`)) return err("Not enough cash");
        const car = this.add({ model: spec.model, color, x: slot.x, z: slot.z, ry: slot.ry, driver: null, passengers: [], owner: "crew", bought: true, speed: 0, lastMoveAt: now });
        this.api.send(null, { t: "car", car: carPub(car) });
        this.api.send(null, { t: "feed", text: `${p.name} bought a ${spec.name} for the team!`, kind: "big" });
        this.api.sendState();
        return;
      }
      case "sell_car": {
        const car = this.cars.get(String(msg.car));
        if (!car || (car.owner && car.owner !== "crew")) return;
        if (car.id === RV_ID) return err("The Lucky Rover isn't for sale. It's family.");
        if (!this.inShowroom(p)) return err("Sell it at the dealership");
        if (car.driver || car.passengers.length) return err("Someone's in it!");
        const spec = carSpec(car.model)!;
        this.cars.delete(car.id);
        this.api.send(null, { t: "car", car: carPub(car), gone: true });
        // A wreck sells for scrap (a tenth).
        this.api.give(p.id, Math.floor(spec.price * CAR_RESALE * (car.wreck ? 0.2 : 1)), `sold the ${spec.name}`);
        return;
      }
      case "car_enter": {
        const car = this.cars.get(String(msg.car));
        if (!car || p.inCar || p.seat || p.challenge || p.carrying || p.carriedBy || this.down(p, now)) return; // GitHub #29: downed players drove off
        // No seats in the lobby: the crew waits outside the Rover (R1 handed one out and Jack got stuck in it).
        if (this.api.mod<EconomyModule>("economy").phase === "lobby") return;
        if (car.wreck) return err("It's a smoking wreck");
        if (car.locked) return err("It's locked");
        if (this.lying(car, now)) return err("Flip it back over first");
        const spec = carSpec(car.model)!;
        // Measured to the car's footprint (long cars can be entered from the side), plus jitter slack.
        if (Math.hypot(car.x - p.x, car.z - p.z) > CAR_ENTER_RANGE + spec.length / 2 + 1) return err("Walk up to the car");
        if (car.id === RV_ID && !canBoard(car)) return err("Wait till it stops");
        // A cop at the wheel (VEH3): pull them out if the cruiser has (nearly) stopped and take it.
        const cop = car.driver?.startsWith("n:") ? car.driver : null;
        if (cop && Math.abs(car.speed) > 4) return err("It's moving too fast");
        if (cop) {
          const n = this.api.mod<NpcsModule>("npcs")?.get(cop), out = carExitSpot(car, spec, 0);
          if (n) { n.x = out.x; n.z = out.z; n.anim = "idle"; }
          car.driver = null;
          this.api.send(null, { t: "car_fx", car: car.id, fx: "jack" });
        }
        // Taking a police car (from its cop, a roadblock or the station) is a crime the police see at once;
        // it's a stolen world car from now on, so the police unit lets go of it (wanted.ts).
        if (!car.driver && car.owner === "police") {
          car.owner = "world";
          delete car.siren;
          this.api.mod<WantedModule>("wanted")?.alarm({ kind: "carjack", x: car.x, z: car.z, by: p.id, victim: "cop" });
        }
        if (!car.driver) car.driver = p.id;
        else if (car.id !== RV_ID && car.passengers.length < spec.seats - 1) car.passengers.push(p.id); // the Rover: walk in (lobby.ts)
        else return err("Car's full");
        p.inCar = car.id;
        p.x = car.x;
        p.z = car.z;
        this.api.send(null, { t: "car", car: carPub(car) });
        this.api.send(null, { t: "player", player: pub(p) });
        return;
      }
      case "car_exit":
        if (p.inCar) this.leaveCar(p);
        return;
      case "car_hit":
        if (msg.kind === "player" || msg.kind === "npc") this.runOver(p, msg.kind, msg.id);
        return;
      case "car_crash": {
        const car = p.inCar ? this.cars.get(p.inCar) : undefined;
        if (!car || car.driver !== p.id || !num(msg.kj) || msg.kj <= 0 || now - car.crashAt < 200) return;
        return this.crash(car, msg.kj, msg.side, msg.v);
      }
      case "car_ram": {
        // A car no player drives can't report its own crash: the driver who hit it does, from beside it.
        const mine = p.inCar ? this.cars.get(p.inCar) : undefined, c = this.cars.get(String(msg.car));
        if (!mine || mine.driver !== p.id || !c || c === mine || !num(msg.kj) || msg.kj <= 0 || now - c.crashAt < 200) return;
        if (c.driver && !c.driver.startsWith("n:")) return;
        const ms = carSpec(mine.model)!, cs = carSpec(c.model)!;
        if (Math.hypot(c.x - mine.x, c.z - mine.z) > (ms.length + cs.length) / 2 + 4) return;
        return this.crash(c, msg.kj, msg.side, msg.v);
      }
      case "car_right": {
        const car = this.cars.get(String(msg.car)), spec = car && carSpec(car.model);
        if (!car || !spec || !this.lying(car, now)) return;
        if (p.inCar !== car.id && Math.hypot(car.x - p.x, car.z - p.z) > CAR_ENTER_RANGE + spec.length / 2 + 1) return err("Walk up to the car");
        car.flip!.up = now;
        return this.changed(car.id);
      }
      case "car_siren": {
        const car = p.inCar ? this.cars.get(p.inCar) : undefined;
        if (!car || car.driver !== p.id || carSpec(car.model)?.class !== "emergency") return;
        if (msg.on) car.siren = true; else delete car.siren;
        this.changed(car.id);
        return;
      }
      case "car_move": {
        const car = p.inCar ? this.cars.get(p.inCar) : undefined;
        if (!car || car.driver !== p.id || car.wreck || !num(msg.x) || !num(msg.z) || !num(msg.ry)) return;
        // Anti-cheat (AC1): no car beats its own top speed (+25%) on average, no teleports; jitter comes out of a credit.
        const elapsed = Math.max(now - car.lastMoveAt, 1) / 1000;
        const nx = clamp(msg.x, TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX);
        const nz = clamp(msg.z, TOWN_BOUNDS.minZ, TOWN_BOUNDS.maxZ);
        const top = (carSpec(car.model)?.topSpeed ?? MAX_CAR_SPEED) * 1.25, d = Math.hypot(nx - car.x, nz - car.z), credit = moveCredit(car.credit, top, elapsed, 2);
        if (d > credit) {
          p.strikes++;
          this.api.send(playerId, { t: "car", car: carPub(car) }); // snap back
          return;
        }
        car.credit = Math.max(0, credit - d);
        // The speed the host saw (runOver trusts no faster claim); bunched packets count as 50 ms apart.
        car.seen = Math.max(d / Math.max(elapsed, 0.05), (car.seen ?? 0) / 2);
        car.x = nx;
        car.z = nz;
        car.ry = msg.ry % (Math.PI * 2);
        car.speed = num(msg.speed) ? clamp(msg.speed, -top, top) : 0;
        car.lastMoveAt = now;
        // When the driver's car was there, in room time: their clock plus the smallest lag seen so far (may creep up
        // 2 ms/s for clock drift), so a late packet reads as late, not as a car that slowed down and caught up.
        if (num(msg.at)) {
          const lag = now - msg.at;
          car.off = car.offBy === p.id && car.off !== undefined ? Math.min(car.off + (now - car.offAt!) * 0.002, lag) : lag;
          car.offBy = p.id; car.offAt = now;
          car.at = Math.min(now, msg.at + car.off);
        } else car.at = now;
        for (const id of [car.driver, ...car.passengers]) {
          const q = id ? this.api.player(id) : undefined;
          if (q) { q.x = nx; q.z = nz; q.lastMoveAt = now; }
        }
        return;
      }
      case "car_deliver": {
        // Phone: the mechanic brings the crew's nearest parked car to the near side of the road next to you.
        if (p.inCar) return;
        let car: (CarState & { speed: number; lastMoveAt: number }) | null = null;
        for (const c of this.cars.values())
          if (c.id !== RV_ID && !c.driver && !c.passengers.length && (!car || Math.hypot(c.x - p.x, c.z - p.z) < Math.hypot(car.x - p.x, car.z - p.z))) car = c;
        if (!car) return err("No parked crew car to bring");
        if (!this.api.take(p.id, MECHANIC_FEE, "mechanic")) return err(`The mechanic wants $${MECHANIC_FEE} cash`);
        const { road } = nearestRoad(p.x, p.z);
        const horiz = road.az === road.bz;
        const off = (road.width / 4) * ((horiz ? Math.sign(p.z - road.az) : Math.sign(p.x - road.ax)) || 1);
        car.x = horiz ? clamp(p.x, Math.min(road.ax, road.bx), Math.max(road.ax, road.bx)) : road.ax + off;
        car.z = horiz ? road.az + off : clamp(p.z, Math.min(road.az, road.bz), Math.max(road.az, road.bz));
        car.ry = horiz ? Math.PI / 2 : 0;
        car.speed = 0;
        car.lastMoveAt = now;
        // Z24: and fixed up on the way (dents, health, right way up); a wreck stays a wreck
        if (!car.wreck) { delete car.hp; delete car.dents; delete car.flip; }
        this.api.send(null, { t: "car", car: carPub(car) });
        this.api.sendState();
        return;
      }
      case "honk": {
        if (!p.inCar || now - p.lastHonk < 300) return;
        p.lastHonk = now;
        this.api.send(null, { t: "honk", car: p.inCar });
        return;
      }
    }
  }
}
