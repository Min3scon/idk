// The Lucky Rover on the client (tickets R1/R2/RV3): the 3D main menu and crew lobby OUTSIDE it at the trailer park
// (golden hour, awning, string lights, camp chairs, campfire, a slow draggable orbit; crew walk out of the door and
// line up), the walk-in cabin (RV3: walk in at the side door and around the aisle while it drives, in the van's own
// frame on every screen; take the wheel from inside; sit up front; step or jump out), the tight over-shoulder camera
// inside it, the awning (out only once it has stood parked with nobody at the wheel), eased camera blends between
// menu and play, and the waypoint to Fortune Bay.
import "../../ui/waypoint.css";
import { ConeGeometry, CylinderGeometry, Group, Mesh, PointLight, Quaternion, SphereGeometry, BoxGeometry, Vector3, type Object3D } from "three";
import type { Avatar } from "../../avatar/avatar";
import type { Collider } from "../../../shared/colliders";
import { RV_BEHIND_WHEEL, RV_CABIN, RV_CABIN_SOLIDS, RV_ENTER_MAX_SPEED, RV_FLOOR, RV_ID, RV_IN, besideDoor, cabinAction, canReachWheel, doorAction, toLocal, toWorld } from "../../../shared/rv";
import { RV_SPOT } from "../../../shared/town";
import { street } from "../../../shared/interiors";
import { wallSafePush } from "../../../shared/combat/weapons";
import { missionAt } from "../../../shared/story";
import { sfxBus } from "../../ui/sounds";
import { RV_PASSENGER_SEAT, RV_SIT_Y, createRvMesh, type RvMesh } from "../../vehicles/rv-mesh";
import { brakeToStop } from "../../vehicles/drive-input";
import { camPullSmoother, cameraCollide } from "../../world/camera-collide";
import { glow, toon } from "../../world/materials";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { setTime } from "./world";
import { getRoute, getWaypoint } from "../../hud/hud";
import { lookAhead, routeLeft } from "../../hud/gps";

let ctx: GameCtx;
let menuRv: RvMesh | null = null;
let lamp: PointLight, fire: PointLight, flame: Mesh, camp: Group;
let speed = 0, lastX = NaN, lastZ = NaN, doorOpen = 0, doorUntil = 0, doorAsk = 0;
let lastCar: string | null = null, lastPhase = "", lastView = true, blendT = 1, blendDur = 0.5;
let clouds: Object3D | undefined;
const look = { yaw: 0, pitch: 0, drag: false, x: 0, y: 0 };
/** Crew members walking out of the door in the lobby: id -> start (ms). */
const hops = new Map<string, number>();
/** Fortune Park, the middle of downtown. */
const CITY = { x: 384, z: -384 };
/** Golden hour for the title and the lobby. */
const MENU_HOUR = 18.6;
let waypoint: HTMLElement | null = null;
const _q = new Quaternion(), _v = new Vector3(), _t = new Vector3(), prevPos = new Vector3(), prevQuat = new Quaternion(), fromPos = new Vector3(), fromQuat = new Quaternion();

// ---- the walk-in cabin (RV3)
/** My spot in the Rover, car-local (null: not inside). The controller walks it in a far-off scratch space (no town
 *  colliders there) and players.ts draws it on the van. */
let cabin: { x: number; z: number; ry: number } | null = null;
let sitting = false;
const SCRATCH = { x: 3800, z: 3800 };
const CABIN_REALM = {
  bounds: { minX: SCRATCH.x + RV_CABIN.minX, maxX: SCRATCH.x + RV_CABIN.maxX, minZ: SCRATCH.z + RV_CABIN.minZ, maxZ: SCRATCH.z + RV_CABIN.maxZ },
  solids: RV_CABIN_SOLIDS.map((c): Collider => c.kind === "box" ? { ...c, minX: c.minX + SCRATCH.x, maxX: c.maxX + SCRATCH.x, minZ: c.minZ + SCRATCH.z, maxZ: c.maxZ + SCRATCH.z } : { ...c, x: c.x + SCRATCH.x, z: c.z + SCRATCH.z }),
};
const NO_SOLIDS: never[] = [];
/** The van's body frame this frame (synced once by players.ts): position, and rotation as a quaternion. */
let body: Object3D | null = null;
const bodyQuat = new Quaternion(), _bp = new Vector3(), _bs = new Vector3(), _yq = new Quaternion(), UP = new Vector3(0, 1, 0);
/** World facing I last gave me.ry (anything else changing it, e.g. aiming, turns me in the cabin by as much). */
let ryGiven = NaN;
/** The Rover's heading last frame: the camera turns with the van. */
let lastRvRy = NaN;
const _a = new Vector3(), _b = new Vector3(), _m = new Vector3(), _o = new Vector3();
/** The title orbit eases in front of a rock and back out (camera-collide). */
const menuPull = camPullSmoother(20, 2);
/** Awning: 0 rolled up .. 1 out; out at the start, then only after PARK_MS parked with nobody at the wheel. */
let awning = 1, parkedAt = -Infinity;
/** Door move I made before the host said so (a joiner waited a round trip for every E: it felt laggy). The host still
 *  rules: its rv_door confirms it (or corrects the spot); no answer in PREDICT_MS and it is undone. */
let predicted: { in: boolean; at: number; x: number; z: number; ry: number; cabin: { x: number; z: number; ry: number } | null } | null = null;
const PREDICT_MS = 1500;
/** E/F at the wheel while it rolls: brake to a stop, then stand up. When the screen last dipped (one dip per cut). */
let standWhenStopped = false, dipAt = -Infinity;
/** Cabin ceiling (rv_interior.py C = 3.05) and the over-cab bunk's underside up front, body frame: the eye stays under. */
const CEIL_Y = 3.05 - 0.22, BUNK_Y = 2.06 - 0.16, BUNK_Z = 2.42;
const PARK_MS = 8000;

type Pose = { x: number; z: number; ry: number; speed: number; obj: Object3D };

function pose(): Pose | null {
  const obj = ctx.net ? ctx.world.vehicles.carObject(RV_ID) : menuRv?.root;
  return obj ? { x: obj.position.x, z: obj.position.z, ry: obj.rotation.y, speed, obj } : null;
}

/** Title or crew lobby: the cinematic view outside the Rover. */
const menuView = () => !ctx.net || ctx.net.state.phase === "lobby";
/** Walking (or sitting) inside the Rover. */
export const roverAboard = () => !!cabin && !!ctx?.net;
/** Where the Rover is now, for the maps (Z22: they drew it at the camp forever, even after the crew drove it to town). */
export const roverAt = (): { x: number; z: number } => (ctx?.net && ctx.world.vehicles.carObject(RV_ID)?.position) || RV_SPOT;
/** My car-local spot inside the Rover (null: not inside). */
export const cabinPose = () => (ctx?.net ? cabin : null);
/** Sitting in the front passenger seat. */
export const roverSitting = () => roverAboard() && sitting;

/** What E does at the Rover right now (null: nothing, or not near it). */
export function roverAction(): "enter" | "exit" | "jump" | "drive" | "sit" | "stand" | null {
  if (!ctx.net || ctx.mode !== "onFoot" || menuView()) return null;
  if (cabin) {
    if (sitting) return "stand";
    const a = cabinAction(cabin.x, cabin.z);
    return a === "exit" && Math.abs(speed) > RV_ENTER_MAX_SPEED ? "jump" : a;
  }
  const p = pose();
  return p ? doorAction(p, ctx.me.x, ctx.me.z) : null;
}

/** E at the Rover: step in or out at the door, sit up front or stand up. Never the wheel: that is F, inside and out,
 *  so E by the wheel can't drive the crew off when you meant to get out (Q4 R18). */
export function useRoverDoor(): boolean {
  const a = roverAction();
  if (!a || ctx.modalOpen || a === "drive") return false;
  if (a === "sit" || a === "stand") {
    sitting = a === "sit";
    if (!sitting && cabin) Object.assign(cabin, { x: -0.45, z: 1.95 }); // back on your feet beside the seat
    const p = pose();
    if (sitting && p) ctx.cam.yaw = p.ry + Math.PI; // looking out of the windscreen
    ctx.me.vx = ctx.me.vz = 0;
    return true;
  }
  ctx.net.send({ t: "rv_door", in: a === "enter" });
  doorUntil = performance.now() + 1200;
  creak();
  predictDoor(a === "enter");
  return true;
}

/** F inside the Rover: take the wheel from the front of the aisle. The cut waits for the host (it seats drivers), so
 *  the screen dips at once: the key answers this frame, the new view comes in under the fade. */
export function roverWheel(): boolean {
  if (!cabin || !canReachWheel(cabin.x, cabin.z)) return false;
  ctx.net.send({ t: "car_enter", car: RV_ID });
  if (!ctx.world.vehicles.state(RV_ID)?.driver) dip();
  return true;
}

/** E or F at the Rover's wheel: stand up into the cabin behind the seat; rolling, it brakes to a stop first. */
export function roverLeaveWheel(): boolean {
  if (ctx.myCarId() !== RV_ID) return false;
  if (Math.abs(ctx.world.vehicles.myCar()?.speed ?? speed) > RV_ENTER_MAX_SPEED * 0.75) {
    standWhenStopped = true;
    brakeToStop(true);
  } else standUp();
  return true;
}
function standUp() {
  standWhenStopped = false;
  brakeToStop(false);
  ctx.net.send({ t: "car_exit" });
  dip();
}
/** The prompt at the Rover's wheel. */
export const roverWheelLabel = () =>
  standWhenStopped ? "Stopping..." : Math.abs(ctx.world.vehicles.myCar()?.speed ?? speed) > RV_ENTER_MAX_SPEED * 0.75 ? "Stop and stand up" : "Stand up";

/** Step in or out now, as the host will (in: just inside the door; out: beside it, clear of crewmates). */
function predictDoor(goIn: boolean) {
  const p = pose(), { me, cam } = ctx;
  if (!p || predicted || (goIn ? cabin : !cabin)) return;
  predicted = { in: goIn, at: performance.now(), x: me.x, z: me.z, ry: me.ry, cabin: cabin && { ...cabin } };
  if (goIn) {
    cabin = { x: RV_IN.x, z: RV_IN.z, ry: RV_IN.ry };
    sitting = false;
    ryGiven = NaN;
    me.vx = me.vz = 0;
    me.jump();
    dip();
    cam.yaw = p.ry + Math.PI;
    cam.pitch = 0.3;
    return;
  }
  let out = besideDoor(p);
  for (let k = 1; k < 6 && [...ctx.remotes.values()].some((r) => Math.hypot(r.avatar.root.position.x - out.x, r.avatar.root.position.z - out.z) < 0.8); k++) out = besideDoor(p, k);
  stepOut(out.x, out.z, p.ry - Math.PI / 2);
}

/** Out on the street beside the door, the camera out in front looking back at you and the door. */
function stepOut(x: number, z: number, ry: number) {
  const { me, cam } = ctx;
  leaveCabin();
  me.x = x; me.z = z; me.vx = me.vz = 0; me.ry = ry;
  // Outside you face away from the van, so a camera behind you would sit in its body (Q1 bug 2): it stands out in
  // front, a little to the side, looking back at you and the door; towards the van's back, so a van you jumped
  // out of drives away from the lens, never through it (Z10)
  cam.yaw = ry - 0.6;
  cam.pitch = Math.max(cam.pitch, 0.2); // not higher: from above the awning you'd see its roof, not you (Z15 tried 0.55)
  cam.snap = true;
  dip();
}

/** The Rover's body for someone walking outside it (circles along its length). */
export function roverSolids(x: number, z: number, add: (x: number, z: number, r: number) => void) {
  const p = pose();
  if (!p || roverAboard() || Math.hypot(x - p.x, z - p.z) > 12) return;
  for (const lz of [-3.2, -1.6, 0, 1.6, 3.2]) {
    const w = toWorld(p, 0, lz);
    add(w.x, w.z, 1.25);
  }
}

/** Once a frame, after the cars moved (players.ts): the van's body frame for everyone drawn inside it. */
export function syncRover(): boolean {
  const root = ctx.world.vehicles.carObject(RV_ID);
  body = (root?.userData.body as Object3D | undefined) ?? null;
  if (!root || !body) return false;
  root.updateMatrixWorld();
  body.matrixWorld.decompose(_bp, bodyQuat, _bs);
  return true;
}

/** Draw someone (avatar root) standing at car-local (x, z) facing ry, y metres over the cabin floor, inside the van. */
export function drawAboard(root: Object3D, x: number, z: number, ry: number, y: number, sit = false): boolean {
  if (!body) return false;
  const s = RV_PASSENGER_SEAT;
  if (sit) root.position.set(s.x, RV_SIT_Y, s.z);
  else root.position.set(x, RV_FLOOR + y, z);
  root.position.applyMatrix4(body.matrixWorld);
  _yq.setFromAxisAngle(UP, sit ? 0 : ry);
  root.quaternion.copy(bodyQuat).multiply(_yq);
  return true;
}

/** players.ts, on foot inside the Rover: walk the aisle in the van's frame (ix, iy: the world move input). */
export function cabinWalk(dt: number, ix: number, iy: number) {
  const p = pose(), me = ctx.me;
  if (!cabin || !p) return;
  if (Number.isFinite(ryGiven)) cabin.ry += me.ry - ryGiven; // someone turned me (aiming...)
  const c = Math.cos(p.ry), s = Math.sin(p.ry);
  if (sitting) {
    Object.assign(cabin, { x: RV_PASSENGER_SEAT.x, z: RV_PASSENGER_SEAT.z, ry: 0 });
    me.speed = me.vx = me.vz = 0;
  } else {
    // crewmates in here: nobody stands inside anybody (0.4 m apart, so you still squeeze past in the narrow aisle), and
    // the spot behind the wheel is taken while someone stands on it (Q4 R18: two players merged on it)
    for (const [id, r] of ctx.remotes) {
      const b = r.buf[r.buf.length - 1];
      if (!b || b[4] !== 1 || r.anim === "sit") continue;
      const dx = cabin.x - b[1], dz = cabin.z - b[2], d = Math.hypot(dx, dz);
      const min = Math.hypot(b[1] - RV_BEHIND_WHEEL.x, b[2] - RV_BEHIND_WHEEL.z) < 0.4 ? 0.75 : 0.4;
      if (d >= min || (d < 1e-3 && id < ctx.net.myId)) continue; // on the very same spot only the lower id steps aside (else both step back together, forever)
      cabin.x = b[1] + (d > 1e-3 ? dx / d : 0) * min;
      cabin.z = b[2] + (d > 1e-3 ? dz / d : -1) * min; // same spot: step back down the aisle
    }
    // into the scratch space, one step of the usual controller (walls = the aisle, solids = the counters), back
    const vx = me.vx, vz = me.vz;
    me.realm = CABIN_REALM;
    me.x = SCRATCH.x + cabin.x;
    me.z = SCRATCH.z + cabin.z;
    me.ry = cabin.ry;
    me.vx = vx * c - vz * s;
    me.vz = vx * s + vz * c;
    me.setExtraSolids(NO_SOLIDS);
    me.update(dt, ix * c - iy * s, ix * s + iy * c);
    cabin.x = me.x - SCRATCH.x;
    cabin.z = me.z - SCRATCH.z;
    cabin.ry = me.ry;
    const lx = me.vx, lz = me.vz;
    me.vx = lx * c + lz * s;
    me.vz = -lx * s + lz * c;
    me.realm = null;
    // Walking into the door: out you go (parked only; at speed jumping out is E).
    const a = cabinAction(cabin.x, cabin.z), push = ix * c - iy * s;
    if (a === "exit" && push < -0.5 && Math.abs(speed) <= 1 && cabin.x < -0.7) askDoor(false);
    // the walk-out predicts at once: stepOut already put me on the street and cleared the cabin (GitHub #39: reading
    // cabin.x below threw, which stopped the frame loop and froze the game)
    if (!cabin) return;
  }
  const w = toWorld(p, cabin.x, cabin.z);
  me.x = w.x;
  me.z = w.z;
  me.ry = ryGiven = p.ry + cabin.ry;
}

/** One door request at a time (walking into the doorway asks every frame). */
function askDoor(goIn: boolean) {
  const now = performance.now();
  if (now < doorAsk) return;
  doorAsk = now + 700;
  ctx.net.send({ t: "rv_door", in: goIn });
  doorUntil = now + 1200;
  creak();
  predictDoor(goIn);
}

/** In the job that drives the Rover to the city. */
const cityJob = () => { const st = ctx.net?.state.story; return !!st?.job?.crew.includes(ctx.net.myId) && !st.cut && missionAt(st.ch, st.m)?.ev === "rover_city"; };

/** Arrow to Fortune Bay while you're in the city job. */
export function showWaypoint() {
  waypoint?.remove();
  waypoint = document.createElement("div");
  waypoint.className = "hm-waypoint";
  waypoint.innerHTML = `<i></i><b>Fortune Bay</b><span></span>`;
  ctx.uiRoot.append(waypoint);
}

function blip(freq: number, at: number, len: number, vol: number, type: OscillatorType = "sine") {
  const bus = sfxBus();
  if (!bus) return;
  const o = bus.ac.createOscillator(), g = bus.ac.createGain(), t = bus.ac.currentTime + at;
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(bus.out);
  o.start(t);
  o.stop(t + len + 0.02);
}
const creak = () => { blip(180, 0, 0.18, 0.08, "sawtooth"); blip(120, 0.12, 0.2, 0.06, "sawtooth"); };

/** Ease the camera from where it was last frame to wherever the camera system puts it now. */
function blend(seconds: number) {
  fromPos.copy(prevPos);
  fromQuat.copy(prevQuat);
  blendT = 0;
  blendDur = seconds;
}

/** A camera cut through the van's wall (in, out, onto the wheel): a short dip to dark instead of a blend through it. */
let fadeEl: HTMLElement;
function dip() {
  const now = performance.now();
  if (now - dipAt < 600) return; // already dipped for this cut (the key did it; the host's answer comes in under it)
  dipAt = now;
  blendT = 1;
  fadeEl.style.transition = "none";
  fadeEl.style.opacity = "0.85";
  requestAnimationFrame(() => requestAnimationFrame(() => { fadeEl.style.transition = "opacity .32s ease-out"; fadeEl.style.opacity = "0"; }));
}

/** The trailer-park camp beside the Rover's parking spot: string lights, two camp chairs, a campfire. */
function buildCamp(): Group {
  const camp = new Group();
  const at = (lx: number, lz: number) => toWorld(RV_SPOT, lx, lz);
  const bulbs = [0xffd27a, 0xff8fb1, 0x8fe3ff, 0xfff1a8];
  const bulb = new SphereGeometry(0.07, 8, 6);
  for (let i = 0; i <= 12; i++) {
    const lz = -1.85 + (i / 12) * 3.9, sag = Math.sin((i / 12) * Math.PI) * 0.18, w = at(-3.42, lz);
    const m = new Mesh(bulb, glow(bulbs[i % 4]));
    m.position.set(w.x, 2.82 - sag, w.z);
    camp.add(m);
  }
  const fabric = [toon(0x2fb9a8), toon(0xff7a59)], leg = toon(0x3a3550);
  // against the van behind the lobby line-up (lobbySpot: x -2.7..-3.2), turned to the fire: the title orbit sees the
  // crew in front of them, never standing in one
  for (const [i, [lx, lz]] of ([[-1.95, -1.9], [-1.95, -3.1]] as const).entries()) {
    const chair = new Group(), w = at(lx, lz), face = Math.atan2(-5.6 - lx, -0.5 - lz);
    const seat = new Mesh(new BoxGeometry(0.55, 0.08, 0.5), fabric[i]);
    seat.position.y = 0.42;
    const back = new Mesh(new BoxGeometry(0.55, 0.55, 0.07), fabric[i]);
    back.position.set(0, 0.72, -0.25);
    back.rotation.x = -0.18;
    chair.add(seat, back);
    for (const [x, z] of [[-0.24, -0.22], [0.24, -0.22], [-0.24, 0.22], [0.24, 0.22]]) {
      const l = new Mesh(new CylinderGeometry(0.025, 0.025, 0.42, 6), leg);
      l.position.set(x, 0.21, z);
      chair.add(l);
    }
    chair.position.set(w.x, 0, w.z);
    chair.rotation.y = RV_SPOT.ry + face;
    camp.add(chair);
  }
  const f = at(-5.6, -0.5), logMat = toon(0x7a4a2a), log = new CylinderGeometry(0.08, 0.08, 0.7, 7);
  for (let i = 0; i < 3; i++) {
    const l = new Mesh(log, logMat);
    l.rotation.set(Math.PI / 2, 0, (i / 3) * Math.PI);
    l.position.set(f.x, 0.1, f.z);
    camp.add(l);
  }
  flame = new Mesh(new ConeGeometry(0.22, 0.6, 7), glow(0xff9a2e));
  flame.position.set(f.x, 0.42, f.z);
  camp.add(flame);
  fire.position.set(f.x, 0.9, f.z);
  return camp;
}

/** Inside the Rover: a tight over-shoulder boom in the van's frame, held inside its walls and above the counters,
 *  so it rides along with every bump and turn; sitting up front, a look out of the windscreen. Crew right in front
 *  of the lens are hidden rather than filling the screen. */
function cabinCamera(p: Pose) {
  const { camera, cam, me } = ctx;
  if (!cabin || !body) return;
  const yawL = cam.yaw - p.ry;
  if (sitting) {
    // look out of the windscreen from the seat, free to glance about (kept within a half turn of straight ahead)
    const off = Math.atan2(Math.sin(yawL - Math.PI), Math.cos(yawL - Math.PI)), lim = 1.4;
    if (Math.abs(off) > lim) cam.yaw -= (off - Math.sign(off) * lim);
    // eye leaned forward and level: the windscreen fills the view, not the dark dashboard (Z10)
    const yl = cam.yaw - p.ry, pitch = Math.max(-0.3, Math.min(cam.pitch - 0.35, 0.4)), s = RV_PASSENGER_SEAT;
    _a.set(s.x, RV_SIT_Y + 1.35, s.z + 0.3);
    _b.set(_a.x - Math.sin(yl) * Math.cos(pitch), _a.y - Math.sin(pitch), _a.z - Math.cos(yl) * Math.cos(pitch));
    ctx.myAvatar.root.visible = false;
  } else {
    // standing: your own eyes (GTA-style interior view), your body hidden. The over-shoulder boom had your head and
    // cap over a third to half of the aisle, the cab and the cauldron (Q4 R11/R18); the eye stays inside your own
    // collision circle, so it never pokes through a wall or the counters
    const pitch = Math.max(-0.3, Math.min(cam.pitch - 0.35, 0.6));
    const fx = -Math.sin(yawL) * Math.cos(pitch), fz = -Math.cos(yawL) * Math.cos(pitch);
    const duck = 0.3 * Math.max(0, Math.min(1, (cabin.z - 1.2) / 0.7)); // ducking under the over-cab bunk up front: the windscreen, not its edge
    _a.set(cabin.x - fx * 0.12, RV_FLOOR + me.y + ctx.myAvatar.height * 0.8 - duck, cabin.z - fz * 0.12);
    _a.y = Math.min(_a.y, _a.z > BUNK_Z ? BUNK_Y : CEIL_Y); // a jump: the eye stops under the roof (Z15: it went through)
    _b.set(_a.x + fx, _a.y - Math.sin(pitch), _a.z + fz);
    ctx.myAvatar.root.visible = false;
  }
  _a.applyMatrix4(body.matrixWorld);
  _b.applyMatrix4(body.matrixWorld);
  camera.position.copy(_a);
  camera.lookAt(_b);
  // crewmates right by the lens: hide them this frame (they're back as soon as there's room); no name tags in here,
  // they're right beside you. Measured to the nearest point of their body from the hips up to the top of the head,
  // so the seated driver's head beside the passenger seat goes too (Z15, Q7 #4: it filled a third of the screen).
  for (const r of ctx.remotes.values()) {
    const at = r.avatar.root.position, y = Math.min(at.y + 1.7, Math.max(at.y + 0.6, _a.y));
    r.avatar.root.visible = Math.hypot(at.x - _a.x, y - _a.y, at.z - _a.z) > 1.6;
    r.plate.sprite.visible = false;
  }
}

/** Title and lobby: a slow orbit over the camp, door side, golden hour; drag to swing it. */
function menuCamera(p: Pose, t: number) {
  const c = toWorld(p, -3.4, -0.6), a = p.ry - Math.PI / 2 + 0.5 + Math.sin(t * 0.06) * 0.45 + look.yaw * 2;
  const r = 9.5 - Math.sin(t * 0.09) * 0.8;
  _t.set(c.x, 1.25, c.z);
  _m.set(c.x + Math.sin(a) * r, 2.6 + look.pitch * 6 + Math.sin(t * 0.11) * 0.25, c.z + Math.cos(a) * r);
  ctx.camera.position.lerpVectors(_t, _m, menuPull(cameraCollide(_t, _m, _o), 1 / 60)); // the desert rocks: swing in front of one, not through
  ctx.camera.lookAt(_t);
}

/** A crewmate walking out of the door to their spot in the line-up, then waving at the camera. */
function hop(id: string, now: number, p: Pose) {
  const start = hops.get(id)!, av = ctx.avatarOf(id);
  const t = (now - start) / 1000;
  if (!av || t > 2.6) return void hops.delete(id);
  doorUntil = Math.max(doorUntil, now + 300);
  const end = id === ctx.net.myId ? { x: ctx.me.x, z: ctx.me.z } : { x: av.root.position.x, z: av.root.position.z };
  if (t < 1.5) {
    const a = toWorld(p, -0.75, 1.35), b = besideDoor(p), k = Math.min(1, t / 0.5), k2 = Math.max(0, (t - 0.5) / 1.0);
    const from = t < 0.5 ? a : b, to = t < 0.5 ? b : end, f = t < 0.5 ? k : k2;
    av.root.position.set(from.x + (to.x - from.x) * f, t < 0.5 ? RV_FLOOR * (1 - k) : 0, from.z + (to.z - from.z) * f);
    av.root.rotation.y = Math.atan2(to.x - from.x, to.z - from.z);
    av.setAnim("walk");
  } else av.setAnim(t < 2.5 ? "cheer" : "idle"); // the wave hello
}

/** Out of the van (door, jump, wasted, a new host...): back to the street. */
function leaveCabin() {
  cabin = null;
  sitting = false;
  ryGiven = NaN;
  ctx.myAvatar.root.visible = true;
  for (const r of ctx.remotes.values()) r.avatar.root.visible = r.plate.sprite.visible = true;
}

export const roverSystem: System = {
  name: "rover",
  init(c) {
    ctx = c;
    // Both lights exist before the first compile (adding lights later recompiles every material).
    lamp = new PointLight(0xffb36b, 0, 6, 1.6);
    fire = new PointLight(0xff8a3a, 0, 9, 1.8);
    ctx.scene.add(lamp, fire, (camp = buildCamp()));
    menuRv = createRvMesh();
    menuRv.root.position.set(RV_SPOT.x, 0, RV_SPOT.z);
    menuRv.root.rotation.y = RV_SPOT.ry;
    menuRv.setLights(true);
    ctx.scene.add(menuRv.root);
    fadeEl = document.createElement("div");
    fadeEl.style.cssText = "position:fixed;inset:0;background:#120a20;opacity:0;pointer-events:none;z-index:30";
    document.body.append(fadeEl);
    const view = ctx.renderer.domElement;
    view.addEventListener("pointerdown", (e) => { if (menuView()) Object.assign(look, { drag: true, x: e.clientX, y: e.clientY }); });
    addEventListener("pointerup", () => { look.drag = false; });
    addEventListener("pointermove", (e) => {
      if (!look.drag || !menuView()) return;
      look.yaw = Math.max(-1, Math.min(1, look.yaw + (e.clientX - look.x) * 0.003));
      look.pitch = Math.max(-0.15, Math.min(0.25, look.pitch - (e.clientY - look.y) * 0.003));
      look.x = e.clientX;
      look.y = e.clientY;
    });
  },
  update(dt, now) {
    if (ctx.net && menuRv) {
      ctx.scene.remove(menuRv.root); // the crew car takes over
      menuRv = null;
    }
    const p = pose();
    if (!p) return;
    if (dt > 0 && Number.isFinite(lastX)) speed += (Math.hypot(p.x - lastX, p.z - lastZ) / dt - speed) * Math.min(1, dt * 6);
    lastX = p.x;
    lastZ = p.z;
    const { me, myAvatar, camera, cam } = ctx;
    const view = menuView(), t = now / 1000;
    const inside = roverAboard();
    // The camera turns with the van while you're in it (your view of the cabin holds still as it corners).
    if (inside && Number.isFinite(lastRvRy)) cam.yaw += Math.atan2(Math.sin(p.ry - lastRvRy), Math.cos(p.ry - lastRvRy));
    lastRvRy = p.ry;

    // Awning: rolled up the moment anyone takes the wheel; out again once it has stood parked, wheel empty, PARK_MS.
    const driver = ctx.net ? ctx.world.vehicles.state(RV_ID)?.driver ?? null : null;
    if (driver || speed > 0.3) parkedAt = now;
    const want = driver ? 0 : now - parkedAt >= PARK_MS ? 1 : awning > 0 && !ctx.net ? 1 : 0;
    if (want !== awning) awning = want < awning ? Math.max(0, awning - dt * 2.5) : Math.min(1, awning + dt * 0.8); // settled: no flip-flop (Q4 R20)
    (p.obj.userData.setAwning as ((k: number) => void) | undefined)?.(awning * awning * (3 - 2 * awning));
    (p.obj.userData.setInside as ((on: boolean) => void) | undefined)?.(inside);

    // Camp: the fire flickers. It only stands while the Rover is parked at home with its awning out.
    const flick = 0.85 + Math.sin(t * 11) * 0.08 + Math.sin(t * 23.7) * 0.06;
    camp.visible = Math.hypot(p.x - RV_SPOT.x, p.z - RV_SPOT.z) < 4 && awning > 0.6;
    fire.intensity = !camp.visible ? 0 : 3.2 * flick;
    flame.scale.set(1, flick * 1.1, 1);
    lamp.intensity = inside ? 3 : 0; // the cabin's ceiling lamp, for you inside (nights are dark in there)
    if (inside && body) lamp.position.set(0, 2.75, 0.6).applyMatrix4(body.matrixWorld);
    if (view) setTime(MENU_HOUR);
    else if (lastView) setTime(); // back to the room clock, however you left the title (a friend joining mid-run skips the lobby)
    lastView = view;
    // title and lobby: no clouds (the low golden-hour orbit showed a lone orange puff at the top of the sky, Q3 #22)
    const cl = (clouds ??= ctx.scene.getObjectByName("sky-clouds"));
    if (cl) cl.visible = !view;
    const phase = ctx.net?.state.phase ?? "menu";
    if (lastPhase === "lobby" && phase !== "lobby") {
      blend(0.9); // swoop from the orbit down behind your gambler
      ctx.cam.yaw = p.ry - Math.PI / 2 + 0.9;
      ctx.cam.pitch = 0.28;
    }
    lastPhase = phase;

    if (!ctx.net) {
      // Title: you, standing by the door under the awning; now and then a little cheer.
      const s = toWorld(p, -2.9, 0.1);
      me.x = s.x;
      me.z = s.z;
      myAvatar.root.position.set(s.x, 0, s.z);
      myAvatar.root.rotation.y = Math.atan2(camera.position.x - s.x, camera.position.z - s.z) * 0.6 + (p.ry - Math.PI / 2) * 0.4;
      myAvatar.setAnim(now % 9000 < 1600 ? "cheer" : "idle");
      myAvatar.update(dt, 0);
    } else {
      const car = ctx.myCarId();
      if (car !== RV_ID && standWhenStopped) { standWhenStopped = false; brakeToStop(false); } // out some other way
      if (standWhenStopped && Math.abs(ctx.world.vehicles.myCar()?.speed ?? 0) < 0.5) standUp();
      if (predicted && now - predicted.at > PREDICT_MS) { // the host never said yes: put it back
        const was = predicted;
        predicted = null;
        if (was.in) { leaveCabin(); Object.assign(me, { x: was.x, z: was.z, ry: was.ry, vx: 0, vz: 0 }); }
        else if (was.cabin) { cabin = was.cabin; ryGiven = NaN; ctx.myAvatar.root.visible = false; }
      }
      if (car !== lastCar) {
        if (car === RV_ID && cabin) { leaveCabin(); dip(); } // took the wheel from inside: cut to the chase camera
        else if (lastCar === RV_ID && cabin) dip(); // stood up from the wheel into the cabin
        else {
          blend(0.5); // into a seat or out of one: ease, don't snap
          if (lastCar && !car) {
            me.jump(); // hop down from the seat
            if (lastCar === RV_ID) doorUntil = now + 900;
          }
        }
        lastCar = car;
      }
      if (view) {
        // Lobby: everyone faces the camera (after walking out).
        for (const av of [myAvatar, ...[...ctx.remotes.values()].map((r) => r.avatar)]) {
          const at = av.root.position;
          av.root.rotation.y = Math.atan2(camera.position.x - at.x, camera.position.z - at.z);
        }
      }
      for (const id of hops.keys()) hop(id, now, p);
      // Walking into the open doorway from outside steps you in (E works too).
      if (!cabin && !view && ctx.mode === "onFoot" && doorAction(p, me.x, me.z) === "enter") {
        const l = toLocal(p, me.x, me.z), c = Math.cos(p.ry), s = Math.sin(p.ry);
        if (l.x > -1.95 && Math.abs(l.z - 1.35) < 0.5 && ctx.moveInput.x * c - ctx.moveInput.y * s > 0.5) askDoor(true);
      }
    }

    // The side door swings open for anyone near it or stepping through it, and shuts behind them.
    const bd = besideDoor(p);
    const near = !view && ctx.mode === "onFoot" && Math.abs(speed) < RV_ENTER_MAX_SPEED && (cabin ? cabinAction(cabin.x, cabin.z) === "exit" : Math.hypot(me.x - bd.x, me.z - bd.z) < 1.6); // shut while it drives
    doorOpen += ((now < doorUntil || near ? 1 : 0) - doorOpen) * Math.min(1, dt * 6);
    (p.obj.userData.setDoor as ((k: number) => void) | undefined)?.(doorOpen);

    if (view) menuCamera(p, t);
    else {
      look.yaw = look.pitch = 0;
      if (inside) cabinCamera(p);
    }
    if (blendT < 1) {
      blendT = Math.min(1, blendT + dt / blendDur);
      const k = blendT * blendT * (3 - 2 * blendT);
      camera.position.lerpVectors(fromPos, camera.position, k);
      camera.quaternion.slerpQuaternions(fromQuat, _q.copy(camera.quaternion), k);
    }
    prevPos.copy(camera.position);
    prevQuat.copy(camera.quaternion);

    if (!waypoint && cityJob()) showWaypoint();
    if (waypoint) {
      const me = street(ctx.me.x, ctx.me.z); // Z22: inside a building, from its door (not its far-off slot)
      const d = Math.hypot(CITY.x - me.x, CITY.z - me.z);
      // Only while I'm in the "Drive the Rover to Fortune Bay" job (Z21: nothing the story points at is forced on everyone).
      if (!cityJob()) { waypoint.remove(); waypoint = null; return; }
      camera.getWorldDirection(_v);
      // Follow the GPS route to Fortune Bay (the goal pins it) rather than straight across the sand.
      const wp = getWaypoint(), route = wp && Math.hypot(wp.x - CITY.x, wp.z - CITY.z) < 200 ? getRoute() : null;
      const [ax, az] = route ? lookAhead(route.points, me.x, me.z, 45) : [CITY.x, CITY.z];
      const left = route ? routeLeft(route.points, me.x, me.z) : d;
      const rel = Math.atan2(ax - me.x, az - me.z) - Math.atan2(_v.x, _v.z);
      (waypoint.firstElementChild as HTMLElement).style.transform = `rotate(${-rel}rad)`;
      waypoint.lastElementChild!.textContent = left > 1000 ? `${(left / 1000).toFixed(1)} km` : `${Math.round(left)} m`;
    }
  },
  onMessage(m) {
    if (m.t === "welcome") {
      leaveCabin(); // a (new) host starts everyone on the street
      // Stand where the host put you: your line-up spot, or beside the door if the run already started.
      const mine = m.state.players.find((q) => q.id === m.you);
      if (mine && !mine.inCar) {
        ctx.me.x = mine.x;
        ctx.me.z = mine.z;
        ctx.me.vx = ctx.me.vz = 0;
      }
      if (m.state.phase === "lobby") hops.set(m.you, performance.now());
      else {
        ctx.me.jump();
        ctx.myAnim = "cheer";
        ctx.myAvatar.setAnim("cheer");
        ctx.reactUntil = performance.now() + 1500;
      }
    } else if (m.t === "join" && ctx.net?.state.phase === "lobby") hops.set(m.player.id, performance.now());
    else if (m.t === "rv_door") {
      const now = performance.now(), p = pose();
      doorUntil = now + 900;
      if (m.id !== ctx.net.myId) {
        const av = ctx.avatarOf(m.id);
        if (m.tumble && av && p) tumble(av, p.ry, m.tumble, m.x, m.z);
        return;
      }
      const { me, cam } = ctx;
      const mine = predicted, far = (d: number) => d > 0.9;
      predicted = null;
      if (mine && mine.in === m.in) { // what I already did: only correct the spot if the host put me elsewhere
        if (m.in && cabin && far(Math.hypot(cabin.x - m.x, cabin.z - m.z))) Object.assign(cabin, { x: m.x, z: m.z });
        if (!m.in && far(Math.hypot(me.x - m.x, me.z - m.z))) { me.x = m.x; me.z = m.z; }
        if (!m.in && m.tumble && p) tumble(ctx.myAvatar, p.ry, m.tumble, m.x, m.z);
        return;
      }
      if (m.in) {
        const fresh = !cabin;
        cabin = { x: m.x, z: m.z, ry: m.ry }; // (also the host snapping a refused move back)
        me.vx = me.vz = 0;
        if (fresh) {
          sitting = false;
          ryGiven = NaN;
          if (!ctx.myCarId()) { me.jump(); dip(); } // up the step and in (from the wheel the car change dips)
          if (p) cam.yaw = p.ry + Math.PI; // from behind you down the aisle, looking up front at the cab and the road
          cam.pitch = 0.3;
        }
        return;
      }
      stepOut(m.x, m.z, m.ry);
      if (m.tumble && p) tumble(ctx.myAvatar, p.ry, m.tumble, m.x, m.z);
    }
  },
};

/** Jumped out of the rolling Rover: thrown out sideways and along, up again 1.3 s later on the avatar's own clock,
 *  the same on every screen (Z23: a setTimeout getUp once left the jumper lying flat on her own screen). */
function tumble(av: Avatar, ry: number, speed: number, x: number, z: number) {
  const imp = { x: Math.sin(ry) * speed * 0.15 - Math.cos(ry) * 1.2, y: 2.6, z: Math.cos(ry) * speed * 0.15 + Math.sin(ry) * 1.2 };
  av.ragdoll(imp, 1.3, wallSafePush(x, z, imp));
}

/** Debug: where am I relative to the Rover (car-local metres)? */
export const roverDebug = () => {
  const p = pose();
  return p ? { ...(cabin ? { x: cabin.x, z: cabin.z } : toLocal(p, ctx.me.x, ctx.me.z)), speed, aboard: roverAboard(), sitting, action: roverAction(), awning } : null;
};
/** Debug (tests): step to car-local (x, z) inside the Rover (the host still checks the walk). */
export const roverTo = (x: number, z: number) => { if (cabin) Object.assign(cabin, { x, z }); };
