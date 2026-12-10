// World: builds the casino, the town and everything in them at boot; ticks every world module after the camera moves.

import { Box3, Frustum, Matrix4, Vector3, type InstancedMesh, type Mesh, type Object3D, type PerspectiveCamera, type Scene } from "three";
import { FLOOR } from "../../../shared/layout";
import { carSpec } from "../../../shared/cars";
import { DAY_MINUTES, START_HOUR } from "../../../shared/room/clock";
import { CASINO_DOOR, CASINO_SHELL, isIndoors, townCollidersNear } from "../../../shared/town";
import { createVehicles, type VehiclesOpts } from "../../vehicles/manager";
import { createBank } from "../../world/bank";
import { createCasino } from "../../world/casino";
import { daylightAt } from "../../world/daylight";
import { createDealership } from "../../world/dealership";
import { createEffects } from "../../world/effects";
import { createExtras } from "../../world/extras";
import { createHorseTrack } from "../../world/horses3d";
import { createMachines3D } from "../../world/machines3d";
import { createPokerTable3D } from "../../world/poker3d";
import { createProps } from "../../world/props";
import { createSky } from "../../world/sky";
import { createInteriorView } from "../../world/interior";
import { createDoors } from "../../world/doors";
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
  const sky = createSky(scene, quality, town.atmos);
  const townLife = createTownLife(scene, quality);
  // my car crashes into ambient traffic and parked cars too, and shoves them
  const vehicles = createVehicles(scene, quality, {
    ...vehicleOpts,
    collide: (x, z, r) => {
      const near = townCollidersNear(x, z, r);
      for (const g of townLife.gagColliders) if (g.kind === "circle" && Math.hypot(g.x - x, g.z - z) < r + g.r) return [...near, g]; // only beside a street gag
      return near;
    },
    bodies: (x, z, r, add) => townLife.traffic.bodies(x, z, r, add),
    knock: (i, jx, jz, px, pz) => {
      // host traffic: the host knocks its own car (one message per car per 0.3 s of contact); local cars knock here
      const c = townLife.traffic.car(i), m = c && carSpec(c.model)?.mass;
      if (!c || c.tid < 0 || !m) return townLife.traffic.knock(i, jx, jz, px, pz);
      const t = performance.now();
      if (!ctx?.net || t < (knockAt.get(c.tid) ?? 0)) return;
      knockAt.set(c.tid, t + 300);
      ctx.net.send({ t: "traffic_knock", id: c.tid, vx: jx / m, vz: jz / m });
    },
  });
  const interior = createInteriorView(scene);
  const doors = createDoors(scene);
  return { casino, effects, machines3d, horseTrack, poker3d, props, bank, extras, dealership, town, sky, casinoExt, townLife, vehicles, interior, doors };
}
export type World = ReturnType<typeof buildWorld>;

let ctx: GameCtx;
const knockAt = new Map<number, number>();
let wasOutside = false;
let compiled = false;
let forced: number | null = null, scale = 1, lampsOn: boolean | null = null;
/** The hour the world is drawn at (the Rover room paints its window backdrop to match). */
export let currentHour = 8;

// ---- casino interior culling (PF1): the shell is closed but for the door, so from outside its floor is only seen through
// the door. Meshes wholly inside the floor go on their own camera layer, drawn while the camera is inside, near the shell,
// in the film, or has the door in view. ~50 draw calls (tables, machines, the House floor) saved around Lucky Lane.
const INSIDE_LAYER = 1;
/** Top-level groups never tagged: they move, stream or hold the player. */
const NOT_INTERIOR = new Set(["town", "townlife", "sky", "avatar", "interior", "casino-exterior", "lucky-rover", "doors"]);
/** Pure casino modules: their unculled instanced parts (reels, levers, horses) never leave the floor either. */
const CASINO_ONLY = new Set(["machines3d", "horse-track"]);
let interiorTagged = false, seeInside = true;
const _box = new Box3(), _fr = new Frustum(), _pv = new Matrix4();
const doorBox = new Box3(new Vector3(CASINO_DOOR.x - CASINO_DOOR.halfWidth - 0.5, -0.5, CASINO_DOOR.z - 1), new Vector3(CASINO_DOOR.x + CASINO_DOOR.halfWidth + 0.5, 5, CASINO_DOOR.z + 0.5));
function tagInterior(scene: Scene) {
  interiorTagged = true;
  const inFloor = (b: Box3) => !b.isEmpty() && b.min.x > FLOOR.minX && b.max.x < FLOOR.maxX && b.min.z > FLOOR.minZ && b.max.z < FLOOR.maxZ;
  for (const top of scene.children) {
    if (NOT_INTERIOR.has(top.name)) continue;
    top.updateMatrixWorld(true);
    const pure = CASINO_ONLY.has(top.name);
    top.traverse((o: Object3D) => {
      const m = o as Mesh, im = o as InstancedMesh;
      if (!m.isMesh || !(m.frustumCulled || (pure && im.isInstancedMesh))) return; // other unculled meshes (particles) may be drawn anywhere
      if (im.isInstancedMesh) { if (!im.count) return; im.computeBoundingBox(); _box.copy(im.boundingBox!); }
      else { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); _box.copy(m.geometry.boundingBox!); }
      if (inFloor(_box.applyMatrix4(m.matrixWorld))) m.layers.set(INSIDE_LAYER);
    });
  }
}
function cullInterior(cam: PerspectiveCamera, outside: boolean) {
  const p = cam.position, S = CASINO_SHELL;
  let see = !outside || film.on || (p.x > S.minX - 2 && p.x < S.maxX + 2 && p.z > S.minZ - 2 && p.z < S.maxZ + 2);
  if (!see && p.z > CASINO_DOOR.z - 1) {
    cam.updateMatrixWorld();
    _fr.setFromProjectionMatrix(_pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    see = _fr.intersectsBox(doorBox);
  }
  if (see === seeInside) return;
  seeInside = see;
  if (see) cam.layers.enable(INSIDE_LAYER); else cam.layers.disable(INSIDE_LAYER);
}

/** Debug (__ll.setTime): run the day from this hour; no argument goes back to the room clock. */
export function setTime(hour?: number) {
  forced = hour === undefined ? null : ((hour % 24) + 24) % 24;
  if (forced === null) scale = 1;
}
/** Debug (__ll.timeScale): how fast the day runs, 1 = the room clock's pace. */
export function setTimeScale(x: number) { scale = x; }
/** The opening film (systems/cutscene.ts) points the world at its shot: stream round here, lit indoors or out. */
export const film = { on: false, x: 0, z: 0, indoors: false };

const dayMs = () => ctx.net?.state.clock?.dayMs ?? DAY_MINUTES * 60_000;
/** Hour of day as a fraction (timeOfDay's maths without its rounding to minutes); a local clock until we're online. */
function roomHour(now: number) {
  const c = ctx.net?.state.clock;
  const days = c ? Math.max(0, ctx.net.serverNow() - c.epoch) / c.dayMs : START_HOUR / 24 + now / dayMs();
  return (days - Math.floor(days)) * 24;
}

function applyDrawDistance(s: Settings) {
  const d = s.drawDistance === "auto" ? (ctx.quality === "high" ? 400 : 250) : s.drawDistance;
  ctx.world.town.setDrawDistance(d);
  ctx.camera.far = d + 20;
  ctx.camera.updateProjectionMatrix();
}

export const worldSystem: System = {
  name: "world",
  init(c) {
    ctx = c;
    applyDrawDistance(ctx.settings);
    ctx.camera.layers.enable(INSIDE_LAYER);
    onSettingsChange(applyDrawDistance);
    if (ctx.params.get("night") === "1") setTime(23); // old dev flag
  },
  update(dt, now) {
    const t = now / 1000;
    const { casino, effects, props, extras, dealership, townLife, town, casinoExt, bank, poker3d, machines3d, horseTrack } = ctx.world;
    const { me, net } = ctx;
    const focus = film.on ? film : me;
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
      townLife.update(t, dt, focus);
      town.update(t, dt, focus, ctx.camera);
      // doors swing for me and the crew (positions everyone has, so every screen agrees)
      const mv = ctx.world.doors.movers;
      mv.length = 0;
      mv.push(me);
      for (const r of ctx.remotes.values()) mv.push(r.avatar.root.position);
      ctx.world.doors.update(dt);
    }
    casinoExt.update(t, dt);
    const outside = film.on ? !film.indoors : !ctx.challenge && !inside && !ctx.me.realm && !isIndoors(ctx.camera.position.x, ctx.camera.position.z);
    if (outside !== wasOutside) {
      wasOutside = outside;
      town.setOutside(outside);
    }
    if (outside && !interiorTagged) tagInterior(ctx.scene);
    // Compile every town shader once, up front, so the first look down a new street doesn't stall.
    if (outside && !compiled) {
      compiled = true;
      ctx.renderer.compile(ctx.scene, ctx.camera);
    }
    cullInterior(ctx.camera, outside); // after the compile, so interior shaders are ready when the door comes into view
    // day and night
    if (forced === null && scale !== 1) forced = roomHour(now);
    const hour = forced === null ? roomHour(now) : (forced = (forced + ((dt * 1000) / dayMs()) * 24 * scale) % 24);
    currentHour = hour;
    const day = daylightAt(hour);
    town.setNight(day.lamps);
    if (day.lamps > 0.5 !== lampsOn) { lampsOn = day.lamps > 0.5; ctx.world.vehicles.setLights(lampsOn); ctx.world.townLife.traffic.setNight(lampsOn); }
    ctx.world.sky.root.visible = outside;
    if (outside) ctx.world.sky.update(day, ctx.camera, focus, t);
    if (net) bank.update(t, net.state.savings ?? 0);
    poker3d.update(t, dt);
    if (net) {
      machines3d.update(t, dt, net.serverNow());
      horseTrack.update(t, dt, net.serverNow());
    }
  },
};
