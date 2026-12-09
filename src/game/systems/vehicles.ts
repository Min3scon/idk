// Vehicles: drive my car (or ride along), tick everyone else's, and apply car messages.

import { readDrive } from "../../vehicles/drive-input";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;

export const vehiclesSystem: System = {
  name: "vehicles",
  init(c) {
    ctx = c;
    // No day clock yet (ticket 07): headlights stay off unless ?night=1 forces night.
    ctx.world.vehicles.setLights(ctx.params.get("night") === "1");
    ctx.world.townLife.traffic.setNight(ctx.params.get("night") === "1");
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
      const hit = vehicles.takeImpact();
      if (hit > 4) ctx.juice.shake(Math.min(0.6, hit * 0.03), 0.25);
    } else if (!ctx.myCarId()) vehicles.update(dt);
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
    else if (m.t === "welcome") for (const c of m.state.cars ?? []) vehicles.apply(c);
  },
};
