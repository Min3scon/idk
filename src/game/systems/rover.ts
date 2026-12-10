// The Lucky Rover on the client (tickets R1/R2): the 3D main menu and crew lobby OUTSIDE it at the trailer park
// (golden hour, awning, string lights, camp chairs, campfire, a slow draggable orbit; crew walk out of the door
// and line up), the doors (E at the side door: its room; E/F at the driver's door: drive), the Rover's room (a
// realm far from town, rv_interior scaled up, painted window backdrop, third-person camera held inside its
// walls), eased camera blends between menu, play and seats, and the waypoint to Fortune Bay.
import "../../ui/waypoint.css";
import { BackSide, BufferAttribute, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PointLight, Quaternion, SphereGeometry, BoxGeometry, Vector3, type Material, type Object3D } from "three";
import { RV_ID, RV_REALM, RV_ROOM, RV_ROOM_SOLIDS, RV_SCALE, RV_FLOOR, besideDoor, doorAction, realmDoor, toLocal, toWorld } from "../../../shared/rv";
import { CITY_BOUNDS, RV_SPOT } from "../../../shared/town";
import { load } from "../../assets/models";
import { sfxBus } from "../../ui/sounds";
import { createRvMesh, type RvMesh } from "../../vehicles/rv-mesh";
import { daylightAt } from "../../world/daylight";
import { glow, toon } from "../../world/materials";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { currentHour, setTime } from "./world";
import { getRoute, getWaypoint } from "../../hud/hud";
import { lookAhead, routeLeft } from "../../hud/gps";

let ctx: GameCtx;
let menuRv: RvMesh | null = null;
let lamp: PointLight, fire: PointLight, flame: Mesh, room: Group, backdrop: Mesh, camp: Group;
let speed = 0, lastX = NaN, lastZ = NaN, paintedAt = -1, doorOpen = 0, doorUntil = 0, roomD = 3;
let lastCar: string | null = null, lastPhase = "", lastView = true, blendT = 1, blendDur = 0.5;
const look = { yaw: 0, pitch: 0, drag: false, x: 0, y: 0 };
/** Crew members walking out of the door in the lobby: id -> start (ms). */
const hops = new Map<string, number>();
/** Fortune Park, the middle of downtown. */
const CITY = { x: 384, z: -384 };
/** Golden hour for the title and the lobby. */
const MENU_HOUR = 18.6;
let waypoint: HTMLElement | null = null;
const _q = new Quaternion(), _v = new Vector3(), _t = new Vector3(), prevPos = new Vector3(), prevQuat = new Quaternion(), fromPos = new Vector3(), fromQuat = new Quaternion();
/** The room's inner walls and ceiling (the camera stays inside them). */
const S = RV_SCALE, BOX = { minX: RV_REALM.x - 1.1 * S, maxX: RV_REALM.x + 1.1 * S, minZ: RV_REALM.z - 3.6 * S, maxZ: RV_REALM.z + 2.45 * S, top: 2.2 * S }; // maxZ: stop behind the over-cab bunk (rv_interior y -2.5), or the camera sits in it

type Pose = { x: number; z: number; ry: number; speed: number; obj: Object3D };

function pose(): Pose | null {
  const obj = ctx.net ? ctx.world.vehicles.carObject(RV_ID) : menuRv?.root;
  return obj ? { x: obj.position.x, z: obj.position.z, ry: obj.rotation.y, speed, obj } : null;
}

/** Title or crew lobby: the cinematic view outside the Rover. */
const menuView = () => !ctx.net || ctx.net.state.phase === "lobby";
/** Standing in the Rover's room. */
export const inRoverRoom = () => ctx.me.realm?.bounds === RV_ROOM;

/** What E does at the Rover right now (null: nothing, or not near it). */
export function roverAction(): "enter" | "exit" | "drive" | null {
  if (!ctx.net || ctx.mode !== "onFoot" || menuView()) return null;
  if (inRoverRoom()) return realmDoor(ctx.me.x, ctx.me.z) ? "exit" : null;
  const p = pose();
  return p ? doorAction(p, ctx.me.x, ctx.me.z) : null;
}

/** E at a door: ask the host to step into (or out of) the Rover's room. */
export function useRoverDoor(): boolean {
  const a = roverAction();
  if ((a !== "enter" && a !== "exit") || ctx.modalOpen) return false;
  ctx.net.send({ t: "rv_door", in: a === "enter" });
  doorUntil = performance.now() + 1200;
  creak();
  return true;
}

/** The Rover's body for someone walking outside it (circles along its length). */
export function roverSolids(x: number, z: number, add: (x: number, z: number, r: number) => void) {
  const p = pose();
  if (!p || Math.hypot(x - p.x, z - p.z) > 12) return;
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

/** Ease the camera from where it was last frame to wherever the camera system puts it now. */
function blend(seconds: number) {
  fromPos.copy(prevPos);
  fromQuat.copy(prevQuat);
  blendT = 0;
  blendDur = seconds;
}

/** Short fade over a teleport (the room is 3.8 km from town). */
let fadeEl: HTMLElement;
function fadeOver(work: () => void) {
  fadeEl.style.transition = "opacity .16s ease-in";
  fadeEl.style.opacity = "1";
  setTimeout(() => {
    work();
    requestAnimationFrame(() => { fadeEl.style.transition = "opacity .35s ease-out"; fadeEl.style.opacity = "0"; });
  }, 170);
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
  for (const [i, [lx, lz, face]] of ([[-4.3, 1.0, -2.4], [-4.7, -2.1, -0.6]] as const).entries()) {
    const chair = new Group(), w = at(lx, lz);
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

/** Paint the window backdrop for this hour: sky gradient over rolling toy hills (no real outside in the room). */
function paintBackdrop(hour: number) {
  const d = daylightAt(hour), pos = backdrop.geometry.getAttribute("position"), col = backdrop.geometry.getAttribute("color") as BufferAttribute;
  const zen = new Color(d.zenith), hor = new Color(d.horizon), hill = new Color(d.hemiGround).lerp(new Color(0x2b6b4a), 0.5).multiplyScalar(0.55 + 0.45 * (1 - d.lamps)), far = hill.clone().lerp(hor, 0.45), c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), a = Math.atan2(x, z), e = y / 30;
    const ridge = 0.05 + 0.05 * Math.sin(a * 3 + 1) + 0.03 * Math.sin(a * 7), ridge2 = 0.12 + 0.06 * Math.sin(a * 2 + 4) + 0.03 * Math.sin(a * 11);
    if (e < ridge) c.copy(hill);
    else if (e < ridge2) c.copy(far);
    else c.copy(hor).lerp(zen, Math.min(1, (e - ridge2) * 2.2));
    col.setXYZ(i, c.r, c.g, c.b);
  }
  col.needsUpdate = true;
}

function buildRoom(): Group {
  const g = new Group();
  g.position.set(RV_REALM.x, 0, RV_REALM.z);
  g.visible = false;
  const sphere = new SphereGeometry(30, 64, 40);
  sphere.setAttribute("color", new BufferAttribute(new Float32Array(sphere.getAttribute("position").count * 3), 3));
  backdrop = new Mesh(sphere, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false }));
  g.add(backdrop);
  // Windows let the painted backdrop through (the van's own glass stays as it is on the street).
  const glass = new MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.18, depthWrite: false });
  void load("rv/rv_interior").then((src) => {
    const inner = src.clone(true);
    for (const o of [...inner.children]) if (o.name.startsWith("spawn_")) inner.remove(o);
    inner.scale.setScalar(S);
    inner.position.y = -RV_FLOOR * S; // floor at y = 0
    inner.traverse((o) => {
      o.castShadow = o.receiveShadow = false;
      const m = o as Mesh;
      if (m.isMesh && (m.material as Material).name === "glass") m.material = glass;
    });
    g.add(inner);
  });
  return g;
}

/** Third-person in the room: the usual boom, pulled in so it never leaves the walls or ceiling. */
function roomCamera(dt: number) {
  const { camera, cam, me } = ctx;
  _t.set(me.x, 1.45, me.z);
  const pitch = Math.max(0.12, Math.min(cam.pitch, 0.85));
  const ox = Math.sin(cam.yaw) * Math.cos(pitch), oy = Math.sin(pitch), oz = Math.cos(cam.yaw) * Math.cos(pitch);
  let d = Math.min(cam.dist, 3.4);
  if (ox > 0) d = Math.min(d, (BOX.maxX - _t.x) / ox);
  if (ox < 0) d = Math.min(d, (BOX.minX - _t.x) / ox);
  if (oz > 0) d = Math.min(d, (BOX.maxZ - _t.z) / oz);
  if (oz < 0) d = Math.min(d, (BOX.minZ - _t.z) / oz);
  if (oy > 0) d = Math.min(d, (BOX.top - _t.y) / oy);
  d = Math.max(0.6, d);
  roomD = d < roomD ? d : roomD + (d - roomD) * Math.min(1, dt * 4); // pull in at once, ease back out
  ctx.myAvatar.root.visible = roomD > 0.9; // boom squeezed into a corner: hide yourself rather than fill the screen
  camera.position.set(_t.x + ox * roomD, _t.y + oy * roomD, _t.z + oz * roomD);
  camera.lookAt(_t.x, _t.y + 0.15, _t.z);
}

/** Title and lobby: a slow orbit over the camp, door side, golden hour; drag to swing it. */
function menuCamera(p: Pose, t: number) {
  const c = toWorld(p, -3.4, -0.6), a = p.ry - Math.PI / 2 + 0.5 + Math.sin(t * 0.06) * 0.45 + look.yaw * 2;
  const r = 9.5 - Math.sin(t * 0.09) * 0.8;
  ctx.camera.position.set(c.x + Math.sin(a) * r, 2.6 + look.pitch * 6 + Math.sin(t * 0.11) * 0.25, c.z + Math.cos(a) * r);
  ctx.camera.lookAt(_t.set(c.x, 1.25, c.z));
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

export const roverSystem: System = {
  name: "rover",
  init(c) {
    ctx = c;
    // Both lights exist before the first compile (adding lights later recompiles every material).
    lamp = new PointLight(0xffb36b, 0, 9, 1.6);
    fire = new PointLight(0xff8a3a, 0, 9, 1.8);
    ctx.scene.add(lamp, fire, (camp = buildCamp()), (room = buildRoom()));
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
    const { me, myAvatar, camera } = ctx;
    const view = menuView(), t = now / 1000;
    const inside = !!ctx.net && inRoverRoom();

    // Camp: the fire flickers; the room's lamp is on while you're in it.
    const flick = 0.85 + Math.sin(t * 11) * 0.08 + Math.sin(t * 23.7) * 0.06;
    // The camp only stands while the Rover is parked at home (it packs up when you drive off).
    camp.visible = Math.hypot(p.x - RV_SPOT.x, p.z - RV_SPOT.z) < 4 && speed < 0.5; // with the awning: rolled up as soon as it rolls
    fire.intensity = inside || !camp.visible ? 0 : 3.2 * flick;
    flame.scale.set(1, flick * 1.1, 1);
    room.visible = inside;
    lamp.intensity = inside ? 4 : 0;
    if (inside) {
      lamp.position.set(RV_REALM.x, 2.6, RV_REALM.z);
      if (Math.abs(currentHour - paintedAt) > 0.1) paintBackdrop((paintedAt = currentHour));
    }
    if (view) setTime(MENU_HOUR);
    else if (lastView) setTime(); // back to the room clock, however you left the title (a friend joining mid-run skips the lobby)
    lastView = view;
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
      if (car !== lastCar) {
        blend(0.5); // into a seat or out of one: ease, don't snap
        if (lastCar && !car) {
          me.jump(); // hop down from the seat
          if (lastCar === RV_ID) doorUntil = now + 900;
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
    }

    // The side door swings open for anyone stepping through it, and shuts behind them.
    const near = !inside && Math.hypot(me.x - besideDoor(p).x, me.z - besideDoor(p).z) < 1.1 && ctx.mode === "onFoot" && !view;
    doorOpen += ((now < doorUntil || near ? 1 : 0) - doorOpen) * Math.min(1, dt * 6);
    (p.obj.userData.setDoor as ((k: number) => void) | undefined)?.(doorOpen);

    if (view) menuCamera(p, t);
    else {
      look.yaw = look.pitch = 0;
      if (inside) roomCamera(dt);
      else ctx.myAvatar.root.visible = true; // left the room any way at all (door, wasted, busted, new host)
    }
    if (blendT < 1) {
      blendT = Math.min(1, blendT + dt / blendDur);
      const k = blendT * blendT * (3 - 2 * blendT);
      camera.position.lerpVectors(fromPos, camera.position, k);
      camera.quaternion.slerpQuaternions(fromQuat, _q.copy(camera.quaternion), k);
    }
    prevPos.copy(camera.position);
    prevQuat.copy(camera.quaternion);

    if (waypoint) {
      const d = Math.hypot(CITY.x - me.x, CITY.z - me.z);
      const inCity = me.x > CITY_BOUNDS.minX + 250 && me.x < CITY_BOUNDS.maxX && me.z > CITY_BOUNDS.minZ && me.z < CITY_BOUNDS.maxZ; // past the outskirts: you are there
      if (d < 150 || inCity) { waypoint.remove(); waypoint = null; return; }
      waypoint.style.display = inside ? "none" : "";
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
      fadeOver(() => {
        const { me, cam } = ctx;
        me.realm = m.in ? { bounds: RV_ROOM, solids: RV_ROOM_SOLIDS } : null;
        me.x = m.x; me.z = m.z; me.vx = me.vz = 0; me.ry = m.ry;
        // inside: boom out towards the cab, looking down the aisle. Outside you face away from the van, so a camera behind
        // you would sit in its body (Q1 bug 2): it stands out in front, a little to the side, looking back at you and the door.
        cam.yaw = m.in ? 0 : m.ry + 0.6;
        cam.pitch = m.in ? 0.35 : Math.max(cam.pitch, 0.2);
        ctx.myAvatar.root.visible = true;
        cam.snap = true;
        roomD = 0.6;
        blendT = 1;
        if (!m.in) doorUntil = performance.now() + 900;
      });
    }
  },
};

/** Debug: where am I relative to the Rover (car-local metres)? */
export const roverDebug = () => { const p = pose(); return p ? { ...toLocal(p, ctx.me.x, ctx.me.z), speed, room: inRoverRoom(), action: roverAction() } : null; };
