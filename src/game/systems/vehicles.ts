// Vehicles: drive my car (or ride along), tick everyone else's, and apply car messages.

import { RUN_OVER_MIN, carHits, carSpec } from "../../../shared/cars";
import { readDrive } from "../../vehicles/drive-input";
import { bumpPed, npcsTouching } from "./npcs";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;

// ---- running people over: my client spots the touch, the host checks it and does the damage (car_hit)
const hitAt = new Map<string, number>();
const touchedNpcs: string[] = [];
const pose = { x: 0, z: 0, ry: 0, len: 0, wid: 0 };
let pedT = 0, panicT = 0;
const touches = (x: number, z: number) => carHits(pose.x, pose.z, pose.ry, pose.len, pose.wid, x, z, 0.4);
function hit(kind: "player" | "npc", id: string, now: number) {
  if (now - (hitAt.get(id) ?? 0) < 800) return;
  if (hitAt.size > 100) hitAt.clear();
  hitAt.set(id, now);
  ctx.net.send({ t: "car_hit", kind, id });
}
function runOvers(dt: number) {
  const vehicles = ctx.world.vehicles, car = vehicles.myCar(), st = car && vehicles.state(car.id);
  const spec = st && carSpec(st.model);
  if (!car || !spec || st.driver !== ctx.net.myId) return;
  const sp = Math.abs(car.speed), sg = car.speed < 0 ? -1 : 1;
  // people just ahead of a speeding car flinch, too late to clear it: a driver who aims at them hits them (Jack, 2026-12-11)
  if (sp > 9 && (panicT -= dt) <= 0) { panicT = 0.5; ctx.world.townLife.peds.panic(car.x + Math.sin(car.ry) * 4 * sg, car.z + Math.cos(car.ry) * 4 * sg, 3); }
  if (sp < RUN_OVER_MIN) return;
  pose.x = car.x; pose.z = car.z; pose.ry = car.ry; pose.len = spec.length; pose.wid = spec.width;
  const now = performance.now();
  for (const [id, r] of ctx.remotes) if (r.buf[r.buf.length - 1]?.[4] !== 1 && touches(r.avatar.root.position.x, r.avatar.root.position.z)) hit("player", id, now); // not the crew riding inside the Rover
  for (let i = npcsTouching(touches, touchedNpcs) - 1; i >= 0; i--) hit("npc", touchedNpcs[i], now);
  if ((pedT -= dt) <= 0 && bumpPed(car.x, car.z, spec.length / 2 + 0.5, touches)) pedT = 0.3;
}

export const vehiclesSystem: System = {
  name: "vehicles",
  init(c) {
    ctx = c;
  },
  update(dt) {
    if (!ctx.net) return;
    const { me, net } = ctx;
    const vehicles = ctx.world.vehicles;
    if (ctx.mode === "driving") {
      // In a car: the car moves us (driver steers it, passengers ride along).
      const mine = vehicles.myCar();
      vehicles.update(dt, mine && !ctx.closeBoard && !ctx.talking ? readDrive(ctx.input) : undefined);
      const seat = vehicles.seatPosition(ctx.myCarId()!, net.myId);
      if (seat) {
        me.x = seat.x;
        me.z = seat.z;
        me.ry = seat.ry;
      }
      me.speed = 0;
      runOvers(dt);
    } else if (!ctx.myCarId()) vehicles.update(dt);
    // Z24: a crash shakes the camera by how hard it was: mine, a car I ride in, a big one close by
    const bump = vehicles.takeImpact();
    if (bump > 2) ctx.juice.shake(Math.min(0.85, bump * 0.04), 0.2 + Math.min(0.4, bump * 0.02));
    if (bump > 12) ctx.juice.punch(Math.min(6, bump * 0.25), 0.3);
  },
  onMessage(m) {
    const vehicles = ctx.world.vehicles;
    if (m.t === "car") vehicles.apply(m.car, m.gone);
    else if (m.t === "honk") vehicles.honk(m.car);
    else if (m.t === "car_fx") vehicles.fx(m.car, m.fx);
    // gunfire and explosions: nearby traffic floors it
    else if (m.t === "shot") ctx.world.townLife.traffic.panic(m.ox, m.oz, 35);
    else if (m.t === "boom") ctx.world.townLife.traffic.panic(m.x, m.z, 50);
    else if (m.t === "snap" && m.cars) vehicles.snap(m.serverTime, m.cars);
    // full car list (welcome, run state): add any car this client missed, drop ones the host no longer has
    else if (m.t === "welcome") vehicles.sync(m.state.cars ?? []);
    else if (m.t === "state" && m.state.cars) vehicles.sync(m.state.cars);
  },
};
