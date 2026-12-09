// World: builds the casino, the town and everything in them at boot; ticks every world module after the camera moves.

import type { Scene } from "three";
import { isIndoors } from "../../../shared/town";
import { createVehicles, type VehiclesOpts } from "../../vehicles/manager";
import { createBank } from "../../world/bank";
import { createCasino } from "../../world/casino";
import { createDealership } from "../../world/dealership";
import { createEffects } from "../../world/effects";
import { createExtras } from "../../world/extras";
import { createHorseTrack } from "../../world/horses3d";
import { createMachines3D } from "../../world/machines3d";
import { createPokerTable3D } from "../../world/poker3d";
import { createProps } from "../../world/props";
import { createInteriorView } from "../../world/interior";
import { createTown } from "../../world/town";
import { createCasinoExterior } from "../../world/town-exterior";
import { createTownLife } from "../../world/townlife";
import { onSettingsChange, type Settings } from "../../ui/settings";
import type { GameCtx } from "../context";
import type { System } from "../system";

/** Builds the whole world synchronously, in the order the scene has always been filled. */
export function buildWorld(scene: Scene, quality: "low" | "high", vehicleOpts: VehiclesOpts) {
  const casino = createCasino(scene, quality);
  const effects = createEffects(scene, quality);
  const machines3d = createMachines3D(scene, quality);
  const horseTrack = createHorseTrack(scene, quality);
  const poker3d = createPokerTable3D(scene, quality);
  const props = createProps(scene, quality);
  const bank = createBank(scene, quality);
  const extras = createExtras(scene, quality);
  const dealership = createDealership(scene, quality);
  const town = createTown(scene, quality);
  const casinoExt = createCasinoExterior(scene, quality);
  const townLife = createTownLife(scene, quality);
  const vehicles = createVehicles(scene, quality, vehicleOpts);
  const interior = createInteriorView(scene);
  return { casino, effects, machines3d, horseTrack, poker3d, props, bank, extras, dealership, town, casinoExt, townLife, vehicles, interior };
}
export type World = ReturnType<typeof buildWorld>;

let ctx: GameCtx;
let wasOutside = false;
let compiled = false;

function applyDrawDistance(s: Settings) {
  ctx.world.town.setDrawDistance(s.drawDistance === "auto" ? (ctx.quality === "high" ? 400 : 250) : s.drawDistance);
}

export const worldSystem: System = {
  name: "world",
  init(c) {
    ctx = c;
    applyDrawDistance(ctx.settings);
    onSettingsChange(applyDrawDistance);
  },
  update(dt, now) {
    const t = now / 1000;
    const { casino, effects, props, extras, dealership, townLife, town, casinoExt, bank, poker3d, machines3d, horseTrack } = ctx.world;
    const { me, net } = ctx;
    casino.update(t, dt);
    effects.update(dt);
    props.update(t, dt);
    extras.update(t, dt);
    dealership.update(t, dt);
    // Inside a building the city is hidden and stops streaming (it stays built in memory).
    const inside = !!ctx.world.interior.active;
    townLife.root.visible = !inside;
    if (inside) town.root.visible = false;
    else {
      townLife.update(t, dt, me);
      town.update(t, dt, me, ctx.camera);
    }
    casinoExt.update(t, dt);
    const outside = !ctx.challenge && !inside && !isIndoors(ctx.camera.position.x, ctx.camera.position.z);
    if (outside !== wasOutside) {
      wasOutside = outside;
      town.setOutside(outside);
    }
    // Compile every town shader once, up front, so the first look down a new street doesn't stall.
    if (outside && !compiled) {
      compiled = true;
      ctx.renderer.compile(ctx.scene, ctx.camera);
    }
    if (net) bank.update(t, net.state.savings ?? 0);
    poker3d.update(t, dt);
    if (net) {
      machines3d.update(t, dt, net.serverNow());
      horseTrack.update(t, dt, net.serverNow());
    }
  },
};
