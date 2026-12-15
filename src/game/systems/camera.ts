// Camera: third-person orbit on foot, over-the-shoulder when seated, higher in jobs, chase camera in a car.

import { Vector3 } from "three";
import { carSpec } from "../../../shared/cars";
import { ARENA, FLOOR, OBSTACLES, TABLES } from "../../../shared/layout";
import { groundY } from "../../../shared/terrain";
import { isIndoors } from "../../../shared/town";
import { chaseCamera, resetChaseCamera } from "../../vehicles/camera";
import { applyAimCamera } from "../../combat/aim";
import { camPullSmoother, cameraCollide, collideBoxes, collideCircles, overheadDip } from "../../world/camera-collide";
import { roverAboard, roverSolids } from "./rover";
import { peopleNear } from "./npcs";
import type { GameCtx } from "../context";
import { actFrame } from "./acts";
import { tankAim } from "./tank";
import type { System } from "../system";

let ctx: GameCtx;
let camTarget: Vector3;
const camPos = new Vector3();
const pulled = new Vector3();
/** Outdoors the camera boom is pulled in front of buildings: fast in, slow back out. */
const smoothPull = camPullSmoother();
/** Under a canopy, awning or balcony the boom dips under it (fast in, eases back up): the share of its rise kept. */
const smoothDip = camPullSmoother();

/** The Rover's body near you, refilled each frame (no allocation): the boom stops at its side instead of inside it. */
const rv = Array.from({ length: 6 }, () => ({ x: 0, z: 0, r: 0 }));
let nRv = 0;
const addRv = (x: number, z: number, r: number) => { if (nRv < rv.length) { const c = rv[nRv++]; c.x = x; c.z = z; c.r = r; } };
/** Casino pillars (their plinths are wider than the shaft) and the chip fountain. */
const PILLARS = OBSTACLES.map((o) => ({ x: o.x, z: o.z, r: o.r * 1.4 }));
/** People around you (NPCs, walkers), refilled each frame: the boom stops in front of them, not inside a head. */
const ppl = Array.from({ length: 16 }, () => ({ x: 0, z: 0, r: 0 }));
/** Cars near you on foot (the boom stops at a roof, not inside the body), refilled each frame. */
const cars = Array.from({ length: 8 }, () => ({ x: 0, z: 0, r: 0 }));
let nCars = 0;
const addCar = (x: number, z: number, r: number) => { if (nCars < cars.length) { const c = cars[nCars++]; c.x = x; c.z = z; c.r = r; } };
let nPpl = 0;
const addPpl = (x: number, z: number, r: number) => { if (nPpl < ppl.length) { const c = ppl[nPpl++]; c.x = x; c.z = z; c.r = r; } };
function peoplePull(head: Vector3, pos: Vector3): number {
  nPpl = 0;
  for (const n of ctx.world.props.npcs) if (Math.abs(n.x - head.x) < 7 && Math.abs(n.z - head.z) < 7) addPpl(n.x, n.z, 0.45);
  peopleNear(head.x, head.z, 7, addPpl);
  for (const r of ctx.remotes.values()) { const p = r.avatar.root.position; if (r.avatar.root.visible && Math.abs(p.x - head.x) < 7 && Math.abs(p.z - head.z) < 7) addPpl(p.x, p.z, 0.45); } // the crew crowding round
  return nPpl ? collideCircles(head, pos, pulled, ppl, head.y + 0.35, nPpl) : 1;
}
/** Fraction of the boom head -> pos that is clear of buildings, props, the Rover, cars and (on foot) people. */
function keep(head: Vector3, pos: Vector3, onFoot: boolean) {
  const gy = groundY(head.x, head.z);
  return Math.min(cameraCollide(head, pos, pulled), nRv ? collideCircles(head, pos, pulled, rv, gy + 3.4, nRv) : 1, nCars ? collideCircles(head, pos, pulled, cars, gy + 1.5, nCars) : 1, onFoot ? peoplePull(head, pos) : 1);
}
/** Which way the boom swings along a wall you're backed against (+1 / -1 yaw); 0 while it has room. */
let slide = 0;
const SLIDE_C = Math.cos(0.8), SLIDE_S = Math.sin(0.8);
function collide(head: Vector3, pos: Vector3, dt: number, onFoot = false) {
  nRv = 0;
  nCars = 0;
  if (onFoot) { roverSolids(head.x, head.z, addRv); ctx.world.vehicles.solids(head.x, head.z, 6, addCar, "rv"); } // not from a seat: the chase camera would hit the van it follows
  const dip = smoothDip(overheadDip(head, pos), dt);
  if (dip < 1 && pos.y > head.y) pos.y = head.y + (pos.y - head.y) * dip;
  const k = keep(head, pos, onFoot);
  const len = head.distanceTo(pos), hx = pos.x - head.x, hz = pos.z - head.z, hl = Math.hypot(hx, hz);
  // backed against a wall on foot: the boom swings along it (to the side with more room, else the way it already
  // went) until it has room again, instead of only rising over your head and looking straight down (Z10)
  if (onFoot && !ctx.combat.aim && k < 0.45 && hl > 1e-3) {
    _up.set(head.x + hx * SLIDE_C + hz * SLIDE_S, pos.y, head.z - hx * SLIDE_S + hz * SLIDE_C);
    const a = keep(head, _up, true);
    _up.set(head.x + hx * SLIDE_C - hz * SLIDE_S, pos.y, head.z + hx * SLIDE_S + hz * SLIDE_C);
    const b = keep(head, _up, true);
    slide = a > b + 0.05 ? 1 : b > a + 0.05 ? -1 : slide || 1;
    if (Math.max(a, b) > k * 1.1) ctx.cam.yaw += slide * Math.min(dt, 0.05) * 2.5; // a corner (no room either way): rise as below
  } else slide = 0;
  pos.lerpVectors(head, pos, smoothPull(k, dt));
  // backed against a wall the boom has no room behind you: rather than sit in your head it rises over it and looks
  // down (straight up is clear of every wall you are outside of), a hand's width back so the view keeps its heading
  const h = Math.hypot(pos.x - head.x, pos.z - head.z), want = Math.min(1.1, len * 0.5);
  if (h < want && hl > 1e-3) {
    const rise = (want - h) * 1.8, back = Math.max(h, 0.2);
    _up.set(head.x, head.y + rise, head.z);
    pos.set(head.x + (hx / hl) * back, Math.max(pos.y, head.y + rise * Math.min(1, cameraCollide(head, _up, pulled))), head.z + (hz / hl) * back);
  }
}
const _up = new Vector3();
/** Seconds left to swing the camera round to face the table you just sat at. */
let seatTurn = 0;
/** Smoothed framing for big action moments (smash, safe, carjack...): pull in, drop, swing to a 3/4 view. */
let frame = 0;
const ROOM = { ...FLOOR, top: 5.2 }; // casino.ts ceiling at 6 with coffer beams down to 5.7: the lens stays under them
const ARENA_BOX = { minX: ARENA.minX - 5, maxX: ARENA.maxX + 5, minZ: ARENA.minZ - 5, maxZ: ARENA.maxZ + 5, top: 30 };
const OPEN_SKY = { minX: -1e4, maxX: 1e4, minZ: -1e4, maxZ: 1e4, top: 1e4 };

function resize() {
  const { renderer, camera } = ctx;
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = ctx.settings.fov + (camera.aspect < 1 ? 10 : 0);
  camera.updateProjectionMatrix();
}

/** Shoe shop fitting room: the camera drops to your feet and slowly walks round them (shops.ts). */
let fitting = false;
export const setFitting = (on: boolean) => { fitting = on; };

function placeCamera(dt: number) {
  const { camera, cam, me, net, challenge } = ctx;
  if (roverAboard()) return void (cam.snap = true); // inside the Rover: rover.ts flies the camera in the van's frame
  const vehicles = ctx.world.vehicles;
  const mine = net && ctx.myCarId() ? vehicles.myCar() : null;
  if (mine) {
    const st = vehicles.state(mine.id);
    // a tank's driver aims the turret with the mouse: the camera swings round to look down the barrel (tank.ts)
    const gun = st?.model === "tank" && st.driver === net!.myId ? tankAim(cam.yaw, mine.ry) : 0;
    chaseCamera(camera, mine, dt, gun, st ? carSpec(st.model)?.length : undefined);
    camTarget.set(mine.x, 1.55 + groundY(mine.x, mine.z), mine.z);
    collide(camTarget, camera.position, dt);
    cam.yaw = mine.ry + gun + Math.PI;
    return;
  }
  const seat = net ? ctx.mySeat() : null;
  const table = seat ? TABLES.find((x) => x.id === seat.table) : null;
  let pitch = cam.pitch;
  let dist = cam.dist * (camera.aspect < 1 ? 1.25 : 1);
  let px = me.x, pz = me.z, py = 1.55 + groundY(me.x, me.z);
  if (challenge) {
    // Jobs have walls and corridors: look down over them from a bit higher.
    pitch = Math.max(pitch, 0.7);
    dist = Math.max(dist, 6);
  }
  if (ctx.world.interior.active) {
    // Inside a building: look down into it over the cut-away walls.
    pitch = Math.max(pitch, 0.8);
    dist = Math.max(dist, 7.5);
  }
  if (table) {
    // Seated: over your shoulder towards the table, a bit higher so the felt is readable.
    const want = Math.atan2(me.x - table.x, me.z - table.z);
    if (seatTurn > 0) {
      seatTurn = Math.max(0, seatTurn - dt);
      cam.yaw += Math.atan2(Math.sin(want - cam.yaw), Math.cos(want - cam.yaw)) * Math.min(1, dt * 5);
    }
    // aim past the middle of the table and look down over your own head: it never covers the wheel or the cards
    px = me.x + (table.x - me.x) * 0.65;
    pz = me.z + (table.z - me.z) * 0.65;
    py = 1.0;
    pitch = Math.max(pitch, 0.72);
    dist = Math.max(dist, 3.2 + table.r);
  }
  const tk = !table && !challenge ? ctx.talking?.talker : null;
  if (tk) {
    // talking: swing to over your shoulder and aim between you, so they aren't hidden behind your body (Q4 R14)
    const want = Math.atan2(me.x - tk.x, me.z - tk.z) + 0.55;
    cam.yaw += Math.atan2(Math.sin(want - cam.yaw), Math.cos(want - cam.yaw)) * Math.min(1, dt * 4);
    px = me.x + (tk.x - me.x) * 0.5;
    pz = me.z + (tk.z - me.z) * 0.5;
    py -= 0.6; // look a little low: their face sits above the talk panel
    dist = Math.min(dist, 4.5);
  }
  if (fitting && !table) {
    px = me.x; pz = me.z; py = 0.45 + groundY(me.x, me.z);
    pitch = 0.32; dist = 2.6;
    cam.yaw += dt * 0.45;
  }
  if (!net) cam.yaw += dt * 0.06; // slow orbit behind the title screen
  frame += (actFrame() - frame) * Math.min(1, dt * 4);
  dist *= 1 - 0.3 * frame;
  pitch += (0.22 - pitch) * 0.6 * frame;
  const yaw = cam.yaw + 0.5 * frame;
  const k = cam.snap ? 1 : Math.min(1, dt * 10);
  cam.snap = false;
  camTarget.x += (px - camTarget.x) * k;
  camTarget.y += (py - camTarget.y) * k;
  camTarget.z += (pz - camTarget.z) * k;

  // Keep the camera inside the room (or the arena) so it never looks through a wall.
  // Outdoors there's no room to stay inside: only keep the camera above the ground.
  const inside = ctx.world.interior.active;
  const outdoors = !challenge && !inside && !isIndoors(camTarget.x, camTarget.z);
  const b = challenge ? ARENA_BOX : inside ? ctx.world.interior.box : outdoors ? OPEN_SKY : ROOM;
  const ox = Math.sin(yaw) * Math.cos(pitch);
  const oy = Math.sin(pitch);
  const oz = Math.cos(yaw) * Math.cos(pitch);
  let d = dist;
  const m = 0.35;
  if (ox > 0) d = Math.min(d, (b.maxX - m - camTarget.x) / ox);
  if (ox < 0) d = Math.min(d, (b.minX + m - camTarget.x) / ox);
  if (oz > 0) d = Math.min(d, (b.maxZ + (challenge || inside ? -m : 2.0) - camTarget.z) / oz);
  if (oz < 0) d = Math.min(d, (b.minZ + m - camTarget.z) / oz);
  if (oy > 0) d = Math.min(d, (b.top - camTarget.y) / oy);
  d = Math.max(0.8, d);
  const camX = camTarget.x + ox * d, camZ = camTarget.z + oz * d;
  camPos.set(camX, Math.max(groundY(camX, camZ) + 0.35, camTarget.y + oy * d), camZ);
  if (outdoors) collide(camTarget, camPos, dt, !seat);
  else if (!challenge && !inside) camPos.lerpVectors(camTarget, camPos, smoothPull(Math.min(collideCircles(camTarget, camPos, pulled, PILLARS, 5.6), seat ? 1 : peoplePull(camTarget, camPos)), dt));
  else if (inside) camPos.lerpVectors(camTarget, camPos, smoothPull(Math.min(collideBoxes(camTarget, camPos, pulled, ctx.world.interior.camWalls, inside.height), seat ? 1 : peoplePull(camTarget, camPos)), dt));
  camera.position.copy(camPos);
  camera.lookAt(camTarget.x, camTarget.y + 0.15, camTarget.z);
  applyAimCamera(camera, me.x, me.z, cam.yaw, cam.pitch, ctx.combat.aim, dt);
  if (inside) ctx.world.interior.cutaway(camera.position.x, camera.position.z);
}

export const cameraSystem: System = {
  name: "camera",
  init(c) {
    ctx = c;
    addEventListener("resize", resize);
    ctx.bus.on("settings", () => { ctx.cam.dist = ctx.settings.camDistance; resize(); });
    resize();
    camTarget = new Vector3(ctx.me.x, 1.5, ctx.me.z);
    ctx.bus.on("sat", () => {
      seatTurn = 0.8;
    });
    ctx.bus.on("leftCar", () => {
      resetChaseCamera(ctx.camera);
      ctx.cam.snap = true;
    });
  },
  update(dt) {
    placeCamera(dt);
  },
};
