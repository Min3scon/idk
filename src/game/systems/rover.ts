// The Lucky Rover on the client (ticket R1): the 3D main menu and crew lobby inside it (cinematic camera you
// can drag, your gambler on the sofa, crew hopping in), walking in and out at the door, standing inside
// (floor height, walls), riding along when someone takes the wheel, and the waypoint to Fortune Bay.
import { PointLight, Vector3, type Object3D } from "three";
import { RV_FLOOR, RV_ID, besideDoor, clampInside, doorAction, insideDoor, insideRv, toLocal, toWorld } from "../../../shared/rv";
import { RV_SPOT } from "../../../shared/town";
import { sfxBus } from "../../ui/sounds";
import { createRvMesh, type RvMesh } from "../../vehicles/rv-mesh";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let menuRv: RvMesh | null = null;
let lamp: PointLight;
/** Walking around inside (set at the door, kept until you step out or sit down). */
let inRv = false;
let speed = 0, lastX = NaN, lastZ = NaN, boardAt = 0, chirpAt = 0;
const look = { yaw: 0, pitch: 0, drag: false, x: 0, y: 0 };
/** Crew members hopping in through the door in the lobby: id -> start (ms). */
const hops = new Map<string, number>();
/** Fortune Park, the middle of downtown. */
const CITY = { x: 384, z: -384 };
let waypoint: HTMLElement | null = null;
const _v = new Vector3(), _t = new Vector3();
/** The back sofa (car-local), where you slump on the title screen. */
const SOFA = { x: 0.78, z: -2.3 };

type Pose = { x: number; z: number; ry: number; speed: number; obj: Object3D };

function pose(): Pose | null {
  const obj = ctx.net ? ctx.world.vehicles.carObject(RV_ID) : menuRv?.root;
  return obj ? { x: obj.position.x, z: obj.position.z, ry: obj.rotation.y, speed, obj } : null;
}

/** Menu or crew lobby: the cinematic view inside the Rover. */
export const inRoverView = () => !ctx.net || ctx.net.state.phase === "lobby";

/** What E does at the Rover right now (null: nothing, or not near it). */
export function roverAction(): "enter" | "exit" | "drive" | null {
  const p = pose();
  if (!p || !ctx.net || ctx.mode !== "onFoot" || inRoverView()) return null;
  return doorAction(p, ctx.me.x, ctx.me.z);
}

/** E at the door: step in or out (a short, speed-checked step). */
export function useRoverDoor(): boolean {
  const a = roverAction(), p = pose();
  if (!p || (a !== "enter" && a !== "exit") || ctx.modalOpen) return false;
  const to = a === "enter" ? insideDoor(p) : besideDoor(p);
  inRv = a === "enter";
  ctx.me.x = to.x;
  ctx.me.z = to.z;
  ctx.me.vx = ctx.me.vz = 0;
  creak();
  return true;
}

/** The Rover's walls for someone walking outside it (circles along its length). */
export function roverSolids(x: number, z: number, add: (x: number, z: number, r: number) => void) {
  const p = pose();
  if (!p || Math.hypot(x - p.x, z - p.z) > 12 || insideRv(p, x, z)) return;
  for (const lz of [-3.2, -1.6, 0, 1.6, 3.2]) {
    const w = toWorld(p, 0, lz);
    add(w.x, w.z, 1.25);
  }
}

/** Arrow to Fortune Bay after the intro, until you get there. */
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
/** Crickets outside the window. */
function chirp() { for (let i = 0; i < 3; i++) blip(4400 + Math.random() * 300, i * 0.06, 0.04, 0.012); }

function cinematicCamera(p: Pose, t: number) {
  const cam = ctx.camera;
  if (!ctx.net) {
    const yaw = look.yaw + Math.sin(t * 0.13) * 0.06, pitch = look.pitch + Math.sin(t * 0.21) * 0.03;
    const from = toWorld(p, -0.15, 0.9), to = toWorld(p, 1.05 - yaw * 3, -2.0);
    cam.position.set(from.x, 1.95, from.z);
    cam.lookAt(_t.set(to.x, 1.2 + pitch * 3, to.z));
    return;
  }
  const pos = toWorld(p, -0.2, -3.05);
  // Look past your gambler on the sofa (screen left) towards the cab; drift slowly; drag to look around.
  const yaw = look.yaw + Math.sin(t * 0.13) * 0.08, pitch = look.pitch + Math.sin(t * 0.21) * 0.03;
  const tg = toWorld(p, 0.15 - yaw * 4, 1.4);
  cam.position.set(pos.x, 2.05, pos.z);
  cam.lookAt(_t.set(tg.x, 1.45 + pitch * 4, tg.z));
}

function hop(id: string, now: number, p: Pose) {
  const start = hops.get(id)!, av = ctx.avatarOf(id);
  const t = (now - start) / 1000;
  if (!av || t > 3) return void hops.delete(id);
  const end = id === ctx.net.myId ? { x: ctx.me.x, z: ctx.me.z } : { x: av.root.position.x, z: av.root.position.z };
  if (t < 1.4) {
    const a = besideDoor(p), b = insideDoor(p), k = Math.min(1, t / 0.6), k2 = Math.max(0, (t - 0.6) / 0.8);
    const x = t < 0.6 ? a.x + (b.x - a.x) * k : b.x + (end.x - b.x) * k2, z = t < 0.6 ? a.z + (b.z - a.z) * k : b.z + (end.z - b.z) * k2;
    av.root.position.set(x, t < 0.6 ? RV_FLOOR * k : RV_FLOOR, z);
    av.root.rotation.y = Math.atan2(t < 0.6 ? b.x - a.x : end.x - b.x, t < 0.6 ? b.z - a.z : end.z - b.z);
    av.setAnim("walk");
  } else {
    av.root.rotation.y = Math.atan2(-(p.x + Math.sin(p.ry) * -3 - end.x), -(p.z + Math.cos(p.ry) * -3 - end.z)) + Math.PI;
    av.setAnim("cheer"); // the wave hello
  }
}

export const roverSystem: System = {
  name: "rover",
  init(c) {
    ctx = c;
    lamp = new PointLight(0xffb36b, 0, 9, 1.6); // warm reading lamp; added before the first compile, off outside
    ctx.scene.add(lamp);
    menuRv = createRvMesh();
    menuRv.root.position.set(RV_SPOT.x, 0, RV_SPOT.z);
    menuRv.root.rotation.y = RV_SPOT.ry;
    menuRv.setInside(true);
    menuRv.setLights(true);
    ctx.scene.add(menuRv.root);
    const view = ctx.renderer.domElement;
    view.addEventListener("pointerdown", (e) => { if (inRoverView()) Object.assign(look, { drag: true, x: e.clientX, y: e.clientY }); });
    addEventListener("pointerup", () => { look.drag = false; });
    addEventListener("pointermove", (e) => {
      if (!look.drag || !inRoverView()) return;
      look.yaw = Math.max(-0.7, Math.min(0.7, look.yaw + (e.clientX - look.x) * 0.003));
      look.pitch = Math.max(-0.3, Math.min(0.25, look.pitch - (e.clientY - look.y) * 0.003));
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
    const { me, myAvatar } = ctx;
    const view = inRoverView();
    const car = ctx.net ? ctx.myCarId() : null;
    // Judged on last frame's state: this frame's step may already have crossed a wall.
    const meInside = (inRv = !car && !!ctx.net && ctx.mode === "onFoot" && (inRv || insideRv(p, me.x, me.z)));
    (p.obj.userData.setInside as ((on: boolean) => void) | undefined)?.(view || meInside);
    const lampAt = toWorld(p, 0.1, 0.6);
    lamp.position.set(lampAt.x, 2.5, lampAt.z);
    lamp.intensity = view || meInside ? 5 : 0;

    if (!ctx.net) {
      // Title: you, slumped on the sofa.
      const s = toWorld(p, SOFA.x, SOFA.z);
      myAvatar.root.position.set(s.x, RV_FLOOR, s.z);
      myAvatar.root.rotation.y = p.ry - Math.PI / 2;
      myAvatar.setAnim("sit");
      myAvatar.update(dt, 0);
    } else {
      const rvState = ctx.world.vehicles.state(RV_ID);
      const riding = new Set([rvState?.driver, ...(rvState?.passengers ?? [])]);
      if (meInside && ctx.mode === "onFoot") {
        const c = clampInside(p, me.x, me.z);
        me.x = c.x;
        me.z = c.z;
        myAvatar.root.position.set(me.x, myAvatar.root.position.y + RV_FLOOR, me.z);
        // Keep the camera boom short so it stays in the Rover (the shell is hidden: a dollhouse cutaway).
        if (!view) {
          _t.set(me.x, RV_FLOOR + 1.45, me.z);
          _v.copy(ctx.camera.position).sub(_t);
          if (_v.length() > 2.3) ctx.camera.position.copy(_t).addScaledVector(_v.normalize(), 2.3);
          ctx.camera.position.y = Math.max(ctx.camera.position.y, RV_FLOOR + 1.9);
          ctx.camera.lookAt(_t);
        }
        // Someone took the wheel: grab a seat (or a strap) so the Rover doesn't drive off without you.
        if (rvState?.driver && !view && now - boardAt > 1000) {
          boardAt = now;
          ctx.net.send({ t: "car_enter", car: RV_ID });
        }
      }
      for (const [id, r] of ctx.remotes) {
        const at = r.avatar.root.position;
        if (!riding.has(id) && insideRv(p, at.x, at.z)) at.y += RV_FLOOR;
      }
      if (view) for (const av of [myAvatar, ...[...ctx.remotes.values()].map((r) => r.avatar)]) av.root.rotation.y = p.ry + Math.PI; // face the lobby camera
      for (const id of hops.keys()) hop(id, now, p);
    }
    if (view) {
      cinematicCamera(p, now / 1000);
      if (now > chirpAt) { chirpAt = now + 900 + Math.random() * 1400; chirp(); }
    } else look.yaw = look.pitch = 0;

    if (waypoint) {
      const d = Math.hypot(CITY.x - me.x, CITY.z - me.z);
      if (d < 150) { waypoint.remove(); waypoint = null; return; }
      ctx.camera.getWorldDirection(_v);
      const rel = Math.atan2(CITY.x - me.x, CITY.z - me.z) - Math.atan2(_v.x, _v.z);
      (waypoint.firstElementChild as HTMLElement).style.transform = `rotate(${-rel}rad)`;
      waypoint.lastElementChild!.textContent = d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
    }
  },
  onMessage(m) {
    if (m.t === "welcome") {
      // Stand where the host put you: your lobby spot inside the Rover, or beside it if the run already started.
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
  },
};

/** Debug: where am I relative to the Rover (car-local metres)? */
export const roverDebug = () => { const p = pose(); return p ? { ...toLocal(p, ctx.me.x, ctx.me.z), speed, inside: insideRv(p, ctx.me.x, ctx.me.z) } : null; };
