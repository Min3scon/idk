// Team-owned cars: bought and sold at the dealership with the shared wallet, driven by one player
// (client-simulated, speed-checked here), passengers ride along.

import type { CarState, ClientMsg, RoomState } from "../protocol";
import { TOWN_BOUNDS, DEALERSHIP } from "../town";
import { CAR_ENTER_RANGE, CAR_RESALE, MAX_CAR_SPEED, MAX_CARS, carExitSpot, carSpec, type CarModel } from "../cars";
import { clamp, num, pub, quant, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import type { EconomyModule } from "./economy";
import { RV_COLOR, RV_ID, RV_LOST_RANGE, RV_RESPAWN_MS, RV_STANDING, canBoard } from "../rv";
import { RV_SPOT } from "../town";

export type CarsClientMsg =
  /** Dealership: buy a car with the shared wallet (stand in the showroom). */
  | { t: "buy_car"; model: CarModel; color: string }
  /** Dealership: sell a parked team car back for CAR_RESALE of its price. */
  | { t: "sell_car"; car: string }
  /** Get into a car in reach (driver seat if free, else a passenger seat). */
  | { t: "car_enter"; car: string }
  | { t: "car_exit" }
  /** Driver only: the car's new position (instead of "move" while driving). speed in m/s. */
  | { t: "car_move"; x: number; z: number; ry: number; speed: number }
  | { t: "honk" };

export type CarsServerMsg =
  /** A car was bought, changed driver/passengers, or (gone: true) sold. */
  | { t: "car"; car: CarState; gone?: boolean }
  | { t: "honk"; car: string };

/** Interest radius: cars further than this from you are left out of your snapshots. */
export const CAR_VIEW = 300;
const MSGS = new Set<string>(["buy_car", "sell_car", "car_enter", "car_exit", "car_move", "honk"]);

export function carPub(c: CarState): CarState {
  return { id: c.id, model: c.model, color: c.color, x: c.x, z: c.z, ry: c.ry, driver: c.driver, passengers: [...c.passengers] };
}

export class CarsModule implements RoomModule {
  name = "cars";
  private api!: RoomApi;
  /** speed/lastMoveAt are server-side only. */
  private cars = new Map<string, CarState & { speed: number; lastMoveAt: number }>();
  private nextCarId = 1;

  /** When the empty Rover was first seen with no crew member near it (0 = not lost). */
  private rvLostAt = 0;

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
    const rv = this.cars.get(RV_ID) ?? { id: RV_ID, model: "rv" as CarModel, color: RV_COLOR, x: 0, z: 0, ry: 0, driver: null, passengers: [], speed: 0, lastMoveAt: now };
    Object.assign(rv, { x: RV_SPOT.x, z: RV_SPOT.z, ry: RV_SPOT.ry, speed: 0, lastMoveAt: now });
    this.cars.set(RV_ID, rv);
    this.rvLostAt = 0;
    return rv;
  }

  tick(now: number) {
    const rv = this.rv();
    let near = false;
    for (const p of this.api.players()) if (p.connected && Math.hypot(p.x - rv.x, p.z - rv.z) <= RV_LOST_RANGE) near = true;
    if (rv.driver || rv.passengers.length || near) return void (this.rvLostAt = 0);
    if (!this.rvLostAt) this.rvLostAt = now;
    else if (now - this.rvLostAt >= RV_RESPAWN_MS && (rv.x !== RV_SPOT.x || rv.z !== RV_SPOT.z)) {
      this.api.send(null, { t: "car", car: carPub(this.parkRv()) });
      this.api.send(null, { t: "feed", text: "Someone towed the Lucky Rover back to the trailer park.", kind: "info" });
    }
  }

  onJoin(p: Player) {
    p.lastHonk = 0;
  }

  onLeave(p: Player) {
    if (p.inCar) this.leaveCar(p);
  }

  state(): Partial<RoomState> {
    return { cars: [...this.cars.values()].map(carPub) };
  }

  snapshot(me: Player, out: SnapshotBuilder) {
    out.cars = [...this.cars.values()]
      .filter((c) => Math.hypot(c.x - me.x, c.z - me.z) <= CAR_VIEW)
      .map((c) => ({ id: c.id, x: quant(c.x), z: quant(c.z), ry: quant(c.ry), speed: c.speed }));
  }

  /** New run: everyone out, every car gone. */
  clear() {
    for (const p of this.api.players()) if (p.inCar) this.leaveCar(p);
    for (const c of this.cars.values()) if (c.id !== RV_ID) this.api.send(null, { t: "car", car: carPub(c), gone: true });
    this.cars.clear();
    this.api.send(null, { t: "car", car: carPub(this.parkRv()) });
  }

  private inShowroom(p: Player) {
    const r = DEALERSHIP.showroom;
    return p.x >= r.minX - 0.5 && p.x <= r.maxX + 0.5 && p.z >= r.minZ - 0.5 && p.z <= r.maxZ + 0.5;
  }

  /** p gets out of their car and stands beside it. */
  private leaveCar(p: Player) {
    const car = p.inCar ? this.cars.get(p.inCar) : undefined;
    p.inCar = null;
    if (!car) return;
    const spec = carSpec(car.model)!;
    let seat = 0;
    if (car.driver === p.id) {
      car.driver = null;
      car.speed = 0;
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

  handle(p: Player, msg: ClientMsg): boolean {
    if (!MSGS.has(msg.t)) return false;
    this.on(p, msg as CarsClientMsg);
    return true;
  }

  private on(p: Player, msg: CarsClientMsg) {
    const now = this.api.now();
    const playerId = p.id;
    const err = (m: string) => this.api.error(playerId, m);
    switch (msg.t) {
      case "buy_car": {
        const spec = carSpec(msg.model);
        if (!spec || spec.price <= 0) return; // price 0 = police, army etc.: never for sale
        if (this.api.mod<EconomyModule>("economy").phase !== "playing") return err("The dealership opens when the run starts");
        if (!this.inShowroom(p)) return err("Walk into the showroom to buy");
        if (this.cars.size >= MAX_CARS) return err("The lot is full. Sell one first.");
        const color = spec.colors.includes(msg.color) ? msg.color : spec.colors[0];
        const used = new Set([...this.cars.values()].map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}`));
        const slot = DEALERSHIP.lot.find((l) => !used.has(`${l.x.toFixed(1)},${l.z.toFixed(1)}`)) ?? DEALERSHIP.lot[0];
        if (!this.api.take(p.id, spec.price, `bought a ${spec.name}`)) return err("Not enough cash");
        const car = { id: `c${this.nextCarId++}`, model: spec.model, color, x: slot.x, z: slot.z, ry: slot.ry, driver: null, passengers: [], speed: 0, lastMoveAt: now };
        this.cars.set(car.id, car);
        this.api.send(null, { t: "car", car: carPub(car) });
        this.api.send(null, { t: "feed", text: `${p.name} bought a ${spec.name} for the team!`, kind: "big" });
        this.api.sendState();
        return;
      }
      case "sell_car": {
        const car = this.cars.get(String(msg.car));
        if (!car) return;
        if (car.id === RV_ID) return err("The Lucky Rover isn't for sale. It's family.");
        if (!this.inShowroom(p)) return err("Sell it at the dealership");
        if (car.driver || car.passengers.length) return err("Someone's in it!");
        const spec = carSpec(car.model)!;
        this.cars.delete(car.id);
        this.api.send(null, { t: "car", car: carPub(car), gone: true });
        this.api.give(p.id, Math.floor(spec.price * CAR_RESALE), `sold the ${spec.name}`);
        return;
      }
      case "car_enter": {
        const car = this.cars.get(String(msg.car));
        if (!car || p.inCar || p.seat || p.challenge || p.carrying || p.carriedBy) return;
        const spec = carSpec(car.model)!;
        // Measured to the car's footprint (long cars can be entered from the side), plus jitter slack.
        if (Math.hypot(car.x - p.x, car.z - p.z) > CAR_ENTER_RANGE + spec.length / 2 + 1) return err("Walk up to the car");
        if (car.id === RV_ID && !canBoard(car, p.x, p.z)) return err("Wait till it stops");
        if (!car.driver) car.driver = p.id;
        else if (car.passengers.length < spec.seats - 1 + (car.id === RV_ID ? RV_STANDING : 0)) car.passengers.push(p.id);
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
      case "car_move": {
        const car = p.inCar ? this.cars.get(p.inCar) : undefined;
        if (!car || car.driver !== p.id || !num(msg.x) || !num(msg.z) || !num(msg.ry)) return;
        // Anti-cheat: no car goes faster than the fastest car (plus jitter slack), no teleports.
        const elapsed = Math.max(now - car.lastMoveAt, 1) / 1000;
        const nx = clamp(msg.x, TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX);
        const nz = clamp(msg.z, TOWN_BOUNDS.minZ, TOWN_BOUNDS.maxZ);
        if (Math.hypot(nx - car.x, nz - car.z) > MAX_CAR_SPEED * elapsed + 2) {
          p.strikes++;
          this.api.send(playerId, { t: "car", car: carPub(car) }); // snap back
          return;
        }
        car.x = nx;
        car.z = nz;
        car.ry = msg.ry % (Math.PI * 2);
        car.speed = num(msg.speed) ? clamp(msg.speed, -MAX_CAR_SPEED, MAX_CAR_SPEED) : 0;
        car.lastMoveAt = now;
        for (const id of [car.driver, ...car.passengers]) {
          const q = id ? this.api.player(id) : undefined;
          if (q) { q.x = nx; q.z = nz; q.lastMoveAt = now; }
        }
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
