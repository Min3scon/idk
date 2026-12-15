// Chunky, goofy, original low-poly cars (19 models). Per car, at most 6 draw calls:
//   body   merged vertex-coloured toon; dents (tilted panels) and broken windows rewrite its buffers
//   lamps  unlit; every vertex carries a light channel, so setLights only rewrites colours
//   glow   additive beams + ground pools (no real three.js lights), hidden while nothing is lit
//   wheels one InstancedMesh; `wheels` are invisible handles copied in by syncWheels()
//   plate  canvas-texture number plates, front + back
//   smoke  smoke puffs (+ flames when nearly wrecked), only while damaged
// Geometry is built once per model+quality and cloned per car; the paint colour is applied per car.
// Blender cars (ticket A3, public/models/car/<model>.glb, assets-src/car/kit.py) replace body, glass, lamps, wheels and seats
// once loaded; a car made before they land is upgraded in place, and stays procedural only if loading fails.
// GLB car: body (+ doors swung by setDoor) / glass (window_* panes) / lamps / wheels / plate = 5 draw calls at rest.
// Facing +Z, origin at ground centre. Spin a wheel with wheel.rotation.x, steer it with wheel.rotation.y (order YXZ).
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, ConeGeometry, CylinderGeometry,
  DoubleSide, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, SRGBColorSpace,
  SphereGeometry, TorusGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Material } from "three";
import { CARS, type CarModel } from "../../shared/cars";
import { TANK_TURRET } from "../../shared/room/combat";
import { load, MODELS, peek, type ModelName } from "../assets/models";
import { toon } from "../world/materials";
import { createRvMesh } from "./rv-mesh";

export type Quality = "low" | "high";
/** Missing keys keep their current value. */
export interface CarLightState { head?: boolean; brake?: boolean; reverse?: boolean; siren?: boolean }

export interface CarMesh {
  root: Group;
  /** Invisible handles: set rotation.x (spin) / rotation.y (steer), then call syncWheels(). Or use setWheelSpin/setSteer. */
  wheels: Object3D[];
  /** Front wheels (subset of `wheels`) that steer. */
  frontWheels: Object3D[];
  /** Radius (m) of the first wheel, for spin = distance / radius. */
  wheelRadius: number;
  /** Tilt this for body roll / pitch (wheels stay planted). */
  bodyRoll: Object3D;
  /** Copy wheel handle transforms into the instanced wheel mesh. */
  syncWheels(): void;
  /** Seat spots in car-local space (x right-ish, y seat height, z forward); index 0 is the driver. */
  seats: { x: number; y: number; z: number }[];
  /** How many windows setWindowBroken can break (0..windowCount-1). */
  windowCount: number;
  /** `true`/`false` = headlights (old API). Siren flashes on its own while on. */
  setLights(on: boolean | CarLightState): void;
  /** 0..1 (1 - hp share): panels tilt off from ~0.12, paint chars from 0.45, smoke from 0.5, thick dark smoke from 0.75,
   *  a little fire from 0.9. */
  setDamage(d: number): void;
  /** Z24 crash dents 0..1 per side [nose, tail, +X flank, -X flank] (shared/crash.ts); null = none. That end squashes in,
   *  sags and wrinkles, its paint scuffs; a caved nose kills the headlights, a hanging bumper sags; a caved flank springs its door. */
  setDents(d: readonly number[] | null | undefined): void;
  /** Body height (m) from the ground line, for flips (pivot about the middle). */
  height: number;
  setWindowBroken(i: number, broken?: boolean): void;
  /** Roll every wheel: speed m/s at the tyre (CarSim.wheelSpeed) over dt seconds. Syncs the wheels. */
  setWheelSpin(speed: number, dt: number): void;
  /** Front-wheel angle (rad, + = right, same as CarSim.steerAngle). Syncs the wheels. */
  setSteer(angle: number): void;
  setPlate(text: string): void;
  plate: string;
  /** Swing door 0 (left, the driver's) or 1 (right) open by angle rad about its hinge; 0 shuts it. No-op without doors. */
  setDoor(i: number, angle: number): void;
  /** Tanks: turn the turret to yaw rad from straight ahead (+ = towards +X), barrel pushed back by recoil 0..1. No-op otherwise. */
  setTurret(yaw: number, recoil?: number): void;
  dispose(): void;
}

type Parts = BufferGeometry[];
type Col = number | Color;
interface Wheel { x: number; z: number; r: number; w: number; front: boolean }
interface Seat { x: number; y: number; z: number }
const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _p = new Vector3(), _c = new Color(), _e = new Euler(), _q2 = new Quaternion(), UP = new Vector3(0, 1, 0);

// paint roles: build() uses these instead of real colours so one cached geometry serves every paint job
const PAINT = new Color(), DARK = new Color(), LIGHT = new Color();

function add(parts: Parts, geo: BufferGeometry, color: Col, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute("uv");
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  const n = g.getAttribute("position").count, col = new Float32Array(n * 3), fade = g.getAttribute("color");
  const role = color === PAINT ? 1 : color === DARK ? 2 : color === LIGHT ? 3 : 0;
  if (typeof color === "number") _c.setHex(color); else _c.copy(color);
  _c.convertSRGBToLinear();
  for (let i = 0; i < n; i++) {
    const k = fade ? fade.getX(i) : 1; // glow shapes carry a baked 1 -> 0 fade
    col[i * 3] = role ? -role : _c.r * k; col[i * 3 + 1] = role ? 0 : _c.g * k; col[i * 3 + 2] = role ? 0 : _c.b * k;
  }
  g.setAttribute("color", new BufferAttribute(col, 3));
  parts.push(g);
}

interface Geos { box: BufferGeometry; cyl: BufferGeometry; sph: BufferGeometry; cone: BufferGeometry; wedge: BufferGeometry; torus: BufferGeometry; arch: BufferGeometry; lip: BufferGeometry; beam: BufferGeometry; disc: BufferGeometry }
const geoCache = new Map<Quality, Geos>();
function geos(q: Quality): Geos {
  let g = geoCache.get(q);
  if (!g) {
    const seg = q === "high" ? 16 : 10;
    // wedge: a box whose top-front edge is pulled down (unit cube, front = +Z)
    const wedge = new BoxGeometry(1, 1, 1).toNonIndexed();
    const pos = wedge.getAttribute("position");
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0 && pos.getZ(i) > 0) pos.setY(i, -0.2);
    wedge.computeVertexNormals();
    const faded = (geo: BufferGeometry, f: (x: number, y: number) => number) => {
      const p = geo.getAttribute("position"), c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) c.fill(Math.max(0, f(p.getX(i), p.getY(i))), i * 3, i * 3 + 3);
      geo.setAttribute("color", new BufferAttribute(c, 3));
      return geo;
    };
    g = {
      box: new BoxGeometry(1, 1, 1), cyl: new CylinderGeometry(1, 1, 1, seg), sph: new SphereGeometry(1, seg, Math.max(6, (seg * 0.6) | 0)),
      cone: new ConeGeometry(1, 1, seg), wedge, torus: new TorusGeometry(1, 0.25, 6, seg),
      arch: new CylinderGeometry(1, 1, 1, seg, 1, true, 0, Math.PI), // half shell over a tyre (axis Y, top half after rz = 90°)
      lip: new TorusGeometry(1, 0.2, 5, seg, Math.PI), // fender lip, top half ring
      beam: faded(new ConeGeometry(1, 1, seg, 1, true), (_x, y) => 0.5 + y), // apex (+Y) bright
      disc: faded(new CircleGeometry(1, seg * 2), (x, y) => 1 - Math.hypot(x, y)), // centre bright
    };
    geoCache.set(q, g);
  }
  return g;
}

// Wheel: fat rounded tyre + hubcap with a bar across it (so you can see it spin). Unit radius, unit width, axle along X.
const wheelGeoCache = new Map<Quality, BufferGeometry>();
function wheelGeo(q: Quality): BufferGeometry {
  let w = wheelGeoCache.get(q);
  if (!w) {
    const { cyl, box, torus } = geos(q);
    const p: Parts = [];
    const Z = Math.PI / 2;
    add(p, cyl, 0x26222e, 0, 0, 0, 0, 0, Z, 0.9, 0.8, 0.9); // tread
    for (const s of [-1, 1]) {
      add(p, torus, 0x26222e, s * 0.36, 0, 0, 0, Z, 0, 0.78, 0.78, 0.9); // round shoulders: toy tyre
      add(p, cyl, 0xd9d4e6, s * 0.48, 0, 0, 0, 0, Z, 0.5, 0.1, 0.5); // hubcap
      add(p, box, 0xff4fa3, s * 0.54, 0, 0, 0, 0, 0, 0.06, 0.8, 0.16); // spinner bar
      add(p, cyl, 0xffc83d, s * 0.55, 0, 0, 0, 0, Z, 0.14, 0.06, 0.14); // nut
    }
    w = mergeGeometries(p);
    wheelGeoCache.set(q, w);
  }
  return w;
}

const GLASS = 0x2b3f6b, TRIM = 0x3a3444, CHROME = 0xd9d4e6, HEAD = 0xfff1b8, TAIL = 0xff2a4a, BLACK = 0x1b1b24, GOLD = 0xffc83d, HOLE = 0x0e0c14;
// light channels (lamps + glow)
const MARK = 0, HEADL = 1, TAILL = 2, REVL = 3, SIRA = 4, SIRB = 5;

interface Raw {
  body: Parts; panels: number[]; windows: number[];
  lamps: Parts; lampCh: number[]; glow: Parts; glowCh: number[];
  wheels: Wheel[]; seats: Seat[];
  /** [y, z] per plate, front then back; null = none. */
  plates: ([number, number] | null)[];
  arches: boolean;
  engine?: [number, number];
}

const wheels4 = (x: number, zf: number, zb: number, r: number, w: number, rr = r, rw = w): Wheel[] => [
  { x: -x, z: zf, r, w, front: true }, { x, z: zf, r, w, front: true },
  { x: -x, z: zb, r: rr, w: rw, front: false }, { x, z: zb, r: rr, w: rw, front: false },
];

function build(model: CarModel, g: Geos): Raw {
  const r: Raw = { body: [], panels: [], windows: [], lamps: [], lampCh: [], glow: [], glowCh: [], wheels: [], seats: [], plates: [null, null], arches: true };
  const b = r.body, c = PAINT, dark = DARK, light = LIGHT, P = Math.PI;
  const box = (col: Col, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0, ry = 0, rz = 0) => add(b, g.box, col, x, y, z, rx, ry, rz, sx, sy, sz);
  /** A loose panel: tilts off as the car takes damage. */
  const pan = (col: Col, x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0) => { r.panels.push(b.length); box(col, x, y, z, sx, sy, sz, rx); };
  /** A breakable window. */
  const win = (x: number, y: number, z: number, sx: number, sy: number, sz: number, rx = 0) => { r.windows.push(b.length); box(GLASS, x, y, z, sx, sy, sz, rx); };
  /** Fat round bumper across the car (a loose panel); the number plate sits on its face. */
  const bump = (z: number, y: number, w: number, rad = 0.16, col: Col = TRIM) => {
    r.panels.push(b.length);
    add(b, g.cyl, col, 0, y, z, 0, 0, P / 2, rad, w, rad);
    for (const s of [-1, 1]) add(b, g.sph, col, s * w / 2, y, z, 0, 0, 0, rad);
    r.plates[z > 0 ? 0 : 1] = [y, z + Math.sign(z) * (rad + 0.012)];
  };
  const lamp = (ch: number, geo: BufferGeometry, col: Col, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => {
    r.lampCh.push(ch); add(r.lamps, geo, col, x, y, z, rx, ry, rz, sx, sy, sz);
  };
  const glow = (ch: number, geo: BufferGeometry, col: Col, x: number, y: number, z: number, rx: number, sx: number, sy: number, sz: number) => {
    r.glowCh.push(ch); add(r.glow, geo, col, x, y, z, rx, 0, 0, sx, sy, sz);
  };
  const pool = (ch: number, col: Col, x: number, z: number, rx: number, rz: number) => glow(ch, g.disc, col, x, 0.04, z, -P / 2, rx, rz, 1);
  const headGlow = (x: number, y: number, z: number, s: number) => {
    glow(HEADL, g.beam, 0x4a4535, x, y, z + 2.2, -P / 2, s * 4, 4.4, s * 4); // cone apex sits on the lamp
    pool(HEADL, 0x6a6248, x * 0.7, z + 3.4, 1.2, 2.0);
  };
  /** Head, tail and reverse lamps in pairs at ±x, with chrome rings and glow. */
  const lamps = (x: number, y: number, zf: number, zb: number, s = 0.18) => {
    for (const sx of [-x, x]) {
      lamp(HEADL, g.cyl, HEAD, sx, y, zf, P / 2, 0, 0, s, 0.06, s);
      add(b, g.torus, CHROME, sx, y, zf - 0.02, 0, 0, 0, s * 1.05, s * 1.05, s * 1.5);
      headGlow(sx, y, zf, s);
      lamp(TAILL, g.box, TAIL, sx, y, zb, 0, 0, 0, s * 1.4, s * 0.8, 0.06);
      lamp(REVL, g.box, 0xffffff, sx * 0.62, y, zb, 0, 0, 0, s * 0.6, s * 0.5, 0.06);
      pool(TAILL, 0x902030, sx, zb - 0.7, 0.8, 0.8);
    }
    pool(REVL, 0x606060, 0, zb - 1.6, 1.1, 1.3);
  };
  /** Police-style light bar: left half SIRA, right half SIRB; they flash in turn. */
  const bar = (y: number, z: number, w: number, a = 0xff2a4a, bc = 0x2a6bff) => {
    box(BLACK, 0, y, z, w + 0.1, 0.1, 0.4);
    lamp(SIRA, g.box, a, -w / 4, y + 0.13, z, 0, 0, 0, w / 2 - 0.04, 0.17, 0.32);
    lamp(SIRB, g.box, bc, w / 4, y + 0.13, z, 0, 0, 0, w / 2 - 0.04, 0.17, 0.32);
    pool(SIRA, new Color(a).multiplyScalar(0.45), -1.9, z, 1.8, 2.4);
    pool(SIRB, new Color(bc).multiplyScalar(0.45), 1.9, z, 1.8, 2.4);
  };
  const mirrors = (x: number, y: number, z: number, col: Col = c) => {
    for (const s of [-1, 1]) { box(col, s * x, y, z, 0.22, 0.16, 0.1); box(TRIM, s * (x - 0.12), y - 0.06, z, 0.12, 0.04, 0.04); }
  };
  const antenna = (x: number, y: number, z: number, h: number, ball: Col = 0xff4fa3) => {
    add(b, g.cyl, BLACK, x, y + h / 2, z, 0, 0, 0, 0.015, h, 0.015);
    add(b, g.sph, ball, x, y + h, z, 0, 0, 0, 0.07);
  };
  /** Two-box-ish car cabin: side glass band (one window), windscreen and rear screen. */
  const cabin = (y: number, z: number, w: number, h: number, len: number, rake = 0.5, roof: Col = light) => {
    box(c, 0, y, z, w, h, len);
    win(0, y + 0.02, z, w + 0.04, h * 0.7, len - 0.3);
    win(0, y, z + len / 2 - 0.08, w - 0.16, h * 0.86, 0.1, -rake);
    win(0, y, z - len / 2 + 0.08, w - 0.16, h * 0.86, 0.1, rake);
    box(roof, 0, y + h / 2 + 0.03, z, w - 0.06, 0.06, len - 0.2);
  };

  switch (model) {
    case "putt": {
      // tiny bubble car: round tub, huge glass bubble, one cyclops headlight, a flag on a whip antenna
      add(b, g.sph, c, 0, 0.5, 0, 0, 0, 0, 0.66, 0.36, 1.0);
      box(c, 0, 0.36, 0, 1.2, 0.3, 1.9);
      r.windows.push(b.length); add(b, g.sph, 0x9fd8ff, 0, 0.78, -0.1, 0, 0, 0, 0.5, 0.42, 0.6); // bubble
      add(b, g.torus, dark, 0, 0.7, -0.1, P / 2, 0, 0, 0.5, 0.6, 0.6);
      bump(1.02, 0.24, 1.1, 0.1); bump(-1.02, 0.24, 1.1, 0.1);
      add(b, g.cyl, BLACK, 0.45, 0.6, -0.85, 0.3, 0, 0, 0.015, 1.4, 0.015); // whip antenna
      add(b, g.cone, 0xff4fa3, 0.52, 1.28, -1.05, 0, 0, -P / 2, 0.1, 0.2, 0.04); // pennant
      box(GOLD, 0, 0.5, -0.98, 0.4, 0.22, 0.04); // wind-up key plate
      lamp(HEADL, g.cyl, HEAD, 0, 0.58, 0.98, P / 2, 0, 0, 0.17, 0.08, 0.17);
      headGlow(0, 0.58, 0.98, 0.17);
      for (const s of [-1, 1]) { lamp(TAILL, g.sph, TAIL, s * 0.4, 0.45, -0.98, 0, 0, 0, 0.08); pool(TAILL, 0x902030, s * 0.4, -1.6, 0.6, 0.6); }
      r.wheels = wheels4(0.58, 0.68, -0.68, 0.24, 0.22); r.seats = [{ x: 0, y: 0.45, z: -0.1 }];
      break;
    }
    case "sedan":
    case "taxi": {
      const taxi = model === "taxi";
      const L = taxi ? 4.4 : 4.2;
      // three-box family car: hood, cabin, boot. Very sensible. Square everything.
      box(c, 0, 0.62, 0, 1.86, 0.56, L - 0.1);
      cabin(1.17, -0.25, 1.66, 0.56, 2.1);
      pan(c, 0, 0.92, L / 2 - 0.62, 1.7, 0.05, 1.1); // hood
      bump(L / 2, 0.42, 1.86, 0.15); bump(-L / 2, 0.42, 1.86, 0.15);
      box(CHROME, 0, 0.66, L / 2 + 0.01, 0.8, 0.18, 0.06); // grille
      for (const sx of [-1, 1]) pan(dark, sx * 0.94, 0.68, 0, 0.04, 0.08, L - 0.6); // side trim
      mirrors(0.95, 1.12, 0.6);
      if (taxi) {
        // checker band down each side, a roof sign, and a little meter bump
        for (const sx of [-1, 1]) for (let i = 0; i < 12; i++) box(i % 2 ? BLACK : 0xffffff, sx * 0.945, 0.8, -1.8 + i * 0.32, 0.03, 0.14, 0.32);
        box(BLACK, 0, 1.55, -0.2, 0.9, 0.1, 0.36);
        lamp(MARK, g.box, 0xffa53d, 0, 1.75, -0.2, 0, 0, 0, 0.82, 0.32, 0.3); // glowing roof sign
        lamp(MARK, g.box, 0xfff6c8, 0, 1.75, -0.2, 0, 0, 0, 0.6, 0.12, 0.32); // its bright stripe
      } else {
        box(CHROME, 0, 1.52, -0.25, 1.2, 0.05, 0.05); // roof rack bars
        box(CHROME, 0, 1.52, -0.75, 1.2, 0.05, 0.05);
        box(0xffe9b0, 0.4, 1.0, -1.4, 0.22, 0.08, 0.3, 0, 0.2); // tissue box on the parcel shelf
      }
      lamps(0.62, 0.7, L / 2, -L / 2, 0.17);
      r.wheels = wheels4(0.86, L / 2 - 0.85, -L / 2 + 0.85, 0.36, 0.32);
      r.seats = [{ x: 0.4, y: 0.62, z: 0.1 }, { x: -0.4, y: 0.62, z: 0.1 }, { x: 0.4, y: 0.62, z: -0.9 }, { x: -0.4, y: 0.62, z: -0.9 }];
      break;
    }
    case "pickup": {
      // tall cab up front, open bed at the back with a roll bar and a spare tyre
      box(c, 0, 0.9, 1.35, 2.0, 0.7, 2.0); // hood + cab base
      box(c, 0, 1.55, 0.6, 1.9, 0.7, 1.5); // cab
      win(0, 1.58, 0.6, 1.94, 0.46, 1.2);
      win(0, 1.6, 1.36, 1.7, 0.5, 0.08, -0.35);
      pan(c, 0, 1.27, 1.85, 1.8, 0.05, 1.0); // hood
      box(dark, 0, 0.72, -1.25, 2.0, 0.34, 2.3); // bed floor block
      for (const sx of [-1, 1]) pan(c, sx * 0.95, 1.05, -1.25, 0.1, 0.5, 2.3); // bed sides
      pan(c, 0, 1.05, -2.36, 2.0, 0.5, 0.1); // tailgate
      box(CHROME, 0, 2.0, -0.15, 1.9, 0.1, 0.1); // roll bar
      for (const sx of [-1, 1]) box(CHROME, sx * 0.9, 1.6, -0.15, 0.1, 0.8, 0.1);
      add(b, g.torus, BLACK, 0, 1.0, -1.1, P / 2, 0, 0, 0.42, 0.42, 0.6); // spare tyre lying in the bed
      box(0xc0582f, 0.45, 1.05, -1.9, 0.5, 0.4, 0.5, 0, 0.4); // a crate
      bump(2.38, 0.6, 2.1, 0.18, CHROME); bump(-2.42, 0.55, 2.1, 0.16, CHROME);
      box(TRIM, 0, 0.95, 2.36, 1.3, 0.36, 0.06); // grille
      for (const sx of [-1, 1]) box(TRIM, sx * 1.04, 0.85, 1.35, 0.06, 0.12, 1.4); // side steps
      mirrors(1.05, 1.55, 1.2);
      lamps(0.75, 1.0, 2.4, -2.42, 0.18);
      lamp(MARK, g.box, 0xffb14a, 0, 1.94, 1.35, 0, 0, 0, 0.8, 0.06, 0.06); // roof marker strip
      r.wheels = wheels4(0.92, 1.45, -1.5, 0.45, 0.4); r.seats = [{ x: 0.42, y: 0.95, z: 0.55 }, { x: -0.42, y: 0.95, z: 0.55 }];
      break;
    }
    case "sports": {
      // wedge: knife nose, glass bubble set far back, side scoops, a spoiler like a park bench
      add(b, g.wedge, c, 0, 0.55, 0.9, 0, 0, 0, 1.86, 0.5, 2.4); // nose wedge
      box(c, 0, 0.52, -1.15, 1.86, 0.45, 1.8); // tail
      r.windows.push(b.length); add(b, g.wedge, GLASS, 0, 0.92, -0.35, 0, 0, 0, 1.4, 0.4, 1.6); // canopy
      box(c, 0, 1.1, -0.95, 1.36, 0.05, 0.6); // roof behind canopy
      pan(BLACK, 0, 1.1, -2.05, 1.9, 0.06, 0.36); // spoiler blade
      for (const sx of [-1, 1]) {
        box(BLACK, sx * 0.7, 0.88, -2.0, 0.06, 0.4, 0.14); // spoiler legs
        box(BLACK, sx * 0.94, 0.55, -0.5, 0.04, 0.22, 0.7); // side scoops
        box(light, sx * 0.5, 0.79, 0.9, 0.18, 0.02, 2.0, -0.12); // racing stripes
      }
      bump(2.08, 0.32, 1.8, 0.12); bump(-2.08, 0.34, 1.8, 0.12);
      add(b, g.cyl, CHROME, -0.35, 0.38, -2.15, P / 2, 0, 0, 0.09, 0.2, 0.09); // exhausts
      add(b, g.cyl, CHROME, 0.35, 0.38, -2.15, P / 2, 0, 0, 0.09, 0.2, 0.09);
      mirrors(0.86, 0.9, 0.3);
      for (const sx of [-0.62, 0.62]) { lamp(HEADL, g.box, HEAD, sx, 0.58, 2.0, -0.4, 0, 0, 0.44, 0.07, 0.2); headGlow(sx, 0.58, 2.0, 0.15); } // slit headlights
      lamp(TAILL, g.box, TAIL, 0, 0.6, -2.08, 0, 0, 0, 1.6, 0.1, 0.06); // light bar
      for (const sx of [-0.4, 0.4]) { lamp(REVL, g.box, 0xffffff, sx, 0.48, -2.08, 0, 0, 0, 0.16, 0.06, 0.06); pool(TAILL, 0x902030, sx * 1.6, -2.8, 0.8, 0.8); }
      pool(REVL, 0x606060, 0, -3.6, 1.1, 1.3);
      r.wheels = wheels4(0.9, 1.35, -1.35, 0.36, 0.4, 0.38, 0.46); r.seats = [{ x: 0.36, y: 0.42, z: -0.3 }, { x: -0.36, y: 0.42, z: -0.3 }];
      break;
    }
    case "limo": {
      // absurdly long: hood, a cabin that keeps going, five windows a side, a tiny flag, a hot tub hatch
      const L = 7.5;
      box(c, 0, 0.62, 0, 2.06, 0.6, L - 0.1);
      box(c, 0, 1.2, -0.45, 1.9, 0.58, 5.4);
      for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) win(sx * 0.955, 1.2, -2.7 + i * 1.02, 0.04, 0.38, 0.84);
      win(0, 1.2, 2.25, 1.7, 0.5, 0.1, -0.5);
      win(0, 1.2, -3.15, 1.7, 0.5, 0.1, 0.5);
      box(light, 0, 1.5, -0.45, 1.82, 0.04, 5.2);
      box(0x7dd8ff, 0, 1.53, -1.2, 0.9, 0.04, 1.2); // sunroof / suspicious hot tub
      for (const sx of [-1, 1]) pan(CHROME, sx * 1.04, 0.62, 0, 0.03, 0.06, L - 0.8); // chrome strip
      pan(c, 0, 0.94, 2.9, 1.9, 0.05, 1.3); // hood
      bump(L / 2, 0.42, 2.06, 0.15, CHROME); bump(-L / 2, 0.42, 2.06, 0.15, CHROME);
      box(CHROME, 0, 0.7, L / 2 + 0.02, 1.0, 0.22, 0.05); // grille
      add(b, g.cyl, CHROME, 0.75, 1.1, 3.5, 0, 0, 0, 0.012, 0.6, 0.012); // flag pole
      box(0x9b6bff, 0.9, 1.3, 3.5, 0.3, 0.18, 0.01); // flag
      add(b, g.sph, GOLD, 0, 0.98, 3.66, 0, 0, 0, 0.09); // bonnet ornament (a gold duck-ish blob)
      mirrors(1.05, 1.1, 2.0);
      lamps(0.7, 0.7, L / 2, -L / 2, 0.18);
      r.wheels = [...wheels4(0.92, 2.8, -2.8, 0.38, 0.32), { x: -0.92, z: -1.6, r: 0.38, w: 0.32, front: false }, { x: 0.92, z: -1.6, r: 0.38, w: 0.32, front: false }];
      r.seats = [{ x: 0.42, y: 0.62, z: 1.4 }, { x: -0.42, y: 0.62, z: 1.4 }, { x: 0.45, y: 0.62, z: -0.5 }, { x: -0.45, y: 0.62, z: -0.5 }, { x: 0.45, y: 0.62, z: -2.0 }, { x: -0.45, y: 0.62, z: -2.0 }];
      break;
    }
    case "monster": {
      // little truck body perched on stilts over four enormous wheels
      const y = 1.55;
      r.arches = false;
      box(c, 0, y + 0.3, 0.2, 1.8, 0.6, 3.6);
      box(c, 0, y + 0.9, -0.2, 1.6, 0.66, 1.6);
      win(0, y + 0.92, -0.2, 1.64, 0.42, 1.3);
      win(0, y + 0.92, 0.62, 1.4, 0.46, 0.08, -0.4);
      pan(c, 0, y + 0.62, 1.4, 1.6, 0.05, 1.1); // hood
      for (const sx of [-1, 1]) {
        // flame-ish zigzag decal
        for (let i = 0; i < 4; i++) add(b, g.cone, 0xff6b00, sx * 0.91, y + 0.3, 1.3 - i * 0.5, P / 2, 0, 0, 0.16, 0.6, 0.02);
        box(BLACK, sx * 0.6, y - 0.4, 0, 0.12, 0.9, 3.0); // chassis rails
      }
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        add(b, g.cyl, GOLD, sx * 0.7, y - 0.55, sz * 1.45, 0, 0, sx * 0.6, 0.1, 0.9, 0.1); // springy struts
        add(b, g.torus, GOLD, sx * 0.7, y - 0.55, sz * 1.45, 0, 0, sx * 0.6 + P / 2, 0.14, 0.14, 0.14);
      }
      box(CHROME, 0, y + 1.28, -0.2, 1.7, 0.08, 0.1); // roof light bar
      bump(2.05, y + 0.1, 1.9, 0.16, CHROME); bump(-1.75, y + 0.1, 1.9, 0.14, CHROME);
      box(BLACK, 0, y - 0.1, 0, 1.2, 0.3, 3.2); // underbody
      lamps(0.6, y + 0.35, 2.02, -1.62, 0.2);
      for (const sx of [-0.55, -0.18, 0.18, 0.55]) lamp(HEADL, g.cyl, HEAD, sx, y + 1.36, -0.12, P / 2, 0, 0, 0.12, 0.12, 0.12); // roof spots
      r.wheels = wheels4(1.0, 1.45, -1.45, 0.95, 0.8); r.seats = [{ x: 0.4, y: y + 0.4, z: -0.1 }, { x: -0.4, y: y + 0.4, z: -0.1 }];
      break;
    }
    case "hatchback": {
      // stubby jellybean: short nose, tall cabin, chopped tail, ball antenna
      box(c, 0, 0.6, 0, 1.72, 0.58, 3.3);
      cabin(1.12, -0.3, 1.6, 0.58, 2.2, 0.55);
      pan(c, 0, 0.92, 1.2, 1.5, 0.05, 0.85, -0.1); // hood
      pan(dark, 0, 0.72, -1.62, 1.5, 0.3, 0.06); // hatch panel
      box(dark, 0, 1.46, -1.36, 1.5, 0.08, 0.3); // roof spoiler nub
      for (const sx of [-1, 1]) pan(dark, sx * 0.87, 0.62, 0, 0.04, 0.1, 2.6);
      bump(1.66, 0.42, 1.72, 0.15); bump(-1.66, 0.42, 1.72, 0.15);
      mirrors(0.88, 1.02, 0.55);
      antenna(-0.55, 1.44, -1.2, 0.5);
      lamps(0.58, 0.72, 1.66, -1.66, 0.17);
      r.wheels = wheels4(0.8, 1.1, -1.1, 0.34, 0.34);
      r.seats = [{ x: 0.38, y: 0.6, z: 0.1 }, { x: -0.38, y: 0.6, z: 0.1 }, { x: 0.38, y: 0.6, z: -0.8 }, { x: -0.38, y: 0.6, z: -0.8 }];
      break;
    }
    case "muscle": {
      // long hood with a blower sticking out of it, fastback, duck-tail, fat rear tyres, side pipes
      box(c, 0, 0.62, 0, 1.96, 0.56, 4.55);
      box(c, 0, 1.1, -0.55, 1.7, 0.46, 1.7);
      win(0, 1.12, -0.55, 1.74, 0.32, 1.3);
      win(0, 1.1, 0.36, 1.55, 0.42, 0.08, -0.7);
      win(0, 1.06, -1.45, 1.5, 0.38, 0.08, 0.9);
      pan(c, 0, 0.92, 1.35, 1.75, 0.06, 1.9); // hood
      box(CHROME, 0, 1.08, 1.25, 0.56, 0.24, 0.56); // blower
      for (const sx of [-0.13, 0.13]) add(b, g.cyl, BLACK, sx, 1.3, 1.25, 0, 0, 0, 0.1, 0.22, 0.1);
      for (const sx of [-0.28, 0.28]) { box(light, sx, 0.956, 1.0, 0.2, 0.02, 2.5); box(light, sx, 1.34, -0.55, 0.2, 0.02, 1.6); } // stripes
      pan(c, 0, 0.95, -2.15, 1.9, 0.08, 0.35, 0.25); // duck-tail
      for (const sx of [-1, 1]) add(b, g.cyl, CHROME, sx * 1.04, 0.38, 0.1, P / 2, 0, 0, 0.07, 1.8, 0.07); // side pipes
      box(BLACK, 0, 0.68, 2.29, 1.4, 0.24, 0.04); // grille
      bump(2.3, 0.42, 2.0, 0.15, CHROME); bump(-2.3, 0.42, 2.0, 0.15, CHROME);
      mirrors(0.98, 1.0, 0.25);
      lamps(0.72, 0.7, 2.3, -2.3, 0.2);
      r.wheels = wheels4(0.9, 1.45, -1.45, 0.36, 0.36, 0.44, 0.52);
      r.seats = [{ x: 0.4, y: 0.6, z: -0.5 }, { x: -0.4, y: 0.6, z: -0.5 }];
      break;
    }
    case "van": {
      // tall box on wheels, short nose, sliding door, ladder on the roof, a cheerful swoosh
      box(c, 0, 1.25, -0.35, 2.06, 1.7, 4.1);
      box(c, 0, 0.8, 1.95, 1.96, 0.8, 0.9);
      pan(c, 0, 1.22, 1.95, 1.8, 0.05, 0.8); // hood
      win(0, 1.62, 1.6, 1.86, 0.7, 0.08, -0.35);
      for (const sx of [-1, 1]) {
        win(sx * 1.04, 1.62, 1.0, 0.03, 0.55, 0.75);
        box(light, sx * 1.035, 1.15, -0.6, 0.03, 0.3, 3.4); // swoosh
        box(dark, sx * 1.036, 0.95, -0.6, 0.03, 0.1, 3.4);
        pan(c, sx * 1.04, 1.25, -0.2, 0.03, 1.2, 1.3); // sliding door
        box(CHROME, sx * 0.6, 2.18, -0.4, 0.06, 0.06, 3.2); // ladder rails
      }
      for (let i = 0; i < 6; i++) box(CHROME, 0, 2.18, -1.9 + i * 0.6, 1.2, 0.05, 0.05);
      for (const sx of [-0.45, 0.45]) win(sx, 1.6, -2.42, 0.7, 0.45, 0.03);
      bump(2.42, 0.5, 2.06, 0.16); bump(-2.45, 0.5, 2.06, 0.16);
      mirrors(1.12, 1.5, 1.45);
      lamps(0.72, 0.9, 2.42, -2.42, 0.18);
      r.wheels = wheels4(0.92, 1.6, -1.55, 0.4, 0.36);
      r.seats = [{ x: 0.45, y: 0.95, z: 1.0 }, { x: -0.45, y: 0.95, z: 1.0 }, { x: 0.5, y: 0.9, z: -0.5 }, { x: -0.5, y: 0.9, z: -0.5 }, { x: 0.5, y: 0.9, z: -1.5 }, { x: -0.5, y: 0.9, z: -1.5 }];
      break;
    }
    case "police": {
      // black-and-white cruiser: light bar, push bar, gold star on the doors
      box(c, 0, 0.62, 0, 1.9, 0.56, 4.4);
      cabin(1.17, -0.2, 1.7, 0.56, 2.1, 0.5, 0xffffff);
      for (const sx of [-1, 1]) {
        pan(0xffffff, sx * 0.955, 0.66, -0.1, 0.03, 0.5, 2.2); // white doors
        add(b, g.cyl, GOLD, sx * 0.975, 0.7, -0.1, 0, 0, P / 2, 0.17, 0.03, 0.17); // star-ish badge
      }
      pan(c, 0, 0.92, 1.6, 1.74, 0.05, 1.1); // hood
      bar(1.55, -0.2, 1.3);
      for (const y of [0.55, 0.85]) box(BLACK, 0, y, 2.42, 1.3, 0.08, 0.08); // push bar
      for (const sx of [-0.55, 0.55]) box(BLACK, sx, 0.7, 2.38, 0.08, 0.45, 0.08);
      bump(2.22, 0.42, 1.9, 0.15); bump(-2.22, 0.42, 1.9, 0.15);
      mirrors(0.96, 1.12, 0.7);
      antenna(-0.6, 1.45, -1.2, 0.8, BLACK);
      lamps(0.64, 0.7, 2.25, -2.25, 0.17);
      r.wheels = wheels4(0.88, 1.4, -1.4, 0.37, 0.34);
      r.seats = [{ x: 0.4, y: 0.62, z: 0.2 }, { x: -0.4, y: 0.62, z: 0.2 }, { x: 0.4, y: 0.62, z: -0.8 }, { x: -0.4, y: 0.62, z: -0.8 }];
      break;
    }
    case "swat": {
      // armoured brick: slit windows, a battering-ram plate, rivets, roof hatch, light bar
      box(c, 0, 1.35, -0.2, 2.26, 1.9, 4.6);
      box(c, 0, 0.95, 2.25, 2.2, 1.1, 0.7);
      win(0, 1.85, 2.08, 1.9, 0.34, 0.06, -0.3);
      for (const sx of [-1, 1]) {
        for (const z of [1.0, -0.4, -1.6]) win(sx * 1.14, 1.9, z, 0.03, 0.2, 0.8);
        box(light, sx * 1.14, 1.2, -0.2, 0.02, 0.25, 4.4);
        for (let i = 0; i < 6; i++) add(b, g.sph, CHROME, sx * 1.14, 0.55, -2.2 + i * 0.85, 0, 0, 0, 0.05);
        pan(c, sx * 1.15, 1.3, 0.6, 0.03, 1.3, 1.2); // side armour plate
      }
      pan(BLACK, 0, 0.72, 2.72, 2.3, 0.62, 0.12); // ram plate
      add(b, g.cyl, dark, 0, 2.34, -0.9, 0, 0, 0, 0.36, 0.1, 0.36); // roof hatch
      bar(2.35, 0.7, 1.4);
      bump(-2.52, 0.55, 2.2, 0.17, BLACK);
      r.plates[0] = [0.72, 2.79];
      mirrors(1.24, 1.7, 2.0, BLACK);
      lamps(0.8, 1.3, 2.61, -2.51, 0.17);
      r.wheels = wheels4(1.0, 1.75, -1.6, 0.5, 0.48);
      r.seats = [{ x: 0.45, y: 1.0, z: 1.6 }, { x: -0.45, y: 1.0, z: 1.6 }, { x: 0.55, y: 1.0, z: 0.3 }, { x: -0.55, y: 1.0, z: 0.3 }, { x: 0.55, y: 1.0, z: -1.0 }, { x: -0.55, y: 1.0, z: -1.0 }];
      break;
    }
    case "ambulance": {
      // white cab up front, a big box behind with a red stripe and crosses, lights on the box brow
      box(c, 0, 0.75, 1.9, 2.1, 0.8, 1.7);
      box(c, 0, 1.5, 1.55, 2.0, 0.7, 1.0);
      win(0, 1.55, 2.06, 1.8, 0.56, 0.08, -0.35);
      pan(c, 0, 1.17, 2.3, 1.9, 0.05, 0.8); // hood
      box(c, 0, 1.5, -0.9, 2.2, 2.2, 3.8);
      for (const sx of [-1, 1]) {
        win(sx * 1.0, 1.55, 1.55, 0.03, 0.5, 0.75);
        box(0xff2a4a, sx * 1.105, 1.0, -0.9, 0.02, 0.22, 3.8); // stripe on the box
        box(0xff2a4a, sx * 1.055, 0.9, 1.9, 0.02, 0.18, 1.7); // and on the cab
        box(0xff2a4a, sx * 1.11, 1.95, -0.9, 0.02, 0.7, 0.24); // cross
        box(0xff2a4a, sx * 1.11, 1.95, -0.9, 0.02, 0.24, 0.7);
        pan(c, sx * 1.11, 1.5, -2.2, 0.02, 1.6, 0.9); // side locker door
      }
      box(0xff2a4a, 0, 1.95, -2.81, 0.7, 0.24, 0.02); box(0xff2a4a, 0, 1.95, -2.81, 0.24, 0.7, 0.02);
      box(BLACK, 0, 1.5, -2.81, 0.03, 2.0, 0.02); // rear door seam
      for (const sx of [-0.55, 0.55]) win(sx, 2.25, -2.81, 0.5, 0.36, 0.03);
      bar(2.62, 0.95, 1.6);
      bump(2.78, 0.5, 2.1, 0.16); bump(-2.84, 0.5, 2.2, 0.16);
      mirrors(1.14, 1.4, 1.9);
      lamps(0.75, 0.95, 2.76, -2.81, 0.18);
      r.wheels = wheels4(0.95, 1.85, -1.75, 0.42, 0.38);
      r.seats = [{ x: 0.45, y: 0.95, z: 1.5 }, { x: -0.45, y: 0.95, z: 1.5 }, { x: 0.55, y: 0.9, z: -0.8 }, { x: -0.55, y: 0.9, z: -1.6 }];
      break;
    }
    case "bus": {
      // long yellow snooze-mobile: rows of windows, black rub strips, a stop-sign arm, amber roof lamps
      box(c, 0, 1.65, -0.4, 2.46, 2.3, 8.7);
      box(c, 0, 1.0, 4.3, 2.3, 1.0, 0.9);
      pan(c, 0, 1.52, 4.3, 2.1, 0.05, 0.8); // hood
      win(0, 2.1, 3.98, 2.2, 0.9, 0.08, -0.15);
      win(0, 2.1, -4.76, 1.8, 0.7, 0.03);
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 6; i++) win(sx * 1.235, 2.15, 2.6 - i * 1.3, 0.03, 0.6, 1.0);
        for (const y of [1.3, 1.62]) box(BLACK, sx * 1.236, y, -0.4, 0.02, 0.08, 8.6);
        pan(c, sx * 1.24, 1.0, -3.6, 0.02, 0.5, 1.4); // engine flap
      }
      box(light, 0, 2.83, -0.4, 2.3, 0.08, 8.5);
      add(b, g.cyl, 0xff2a4a, 1.4, 1.75, 3.2, 0, 0, P / 2, 0.3, 0.03, 0.3); // stop sign arm
      box(0xffffff, 1.415, 1.75, 3.2, 0.01, 0.08, 0.36);
      for (const sx of [-0.9, 0.9]) for (const z of [3.92, -4.82]) lamp(MARK, g.box, 0xffa53d, sx, 2.7, z, 0, 0, 0, 0.3, 0.14, 0.06);
      bump(4.78, 0.6, 2.4, 0.18, BLACK); bump(-4.78, 0.6, 2.4, 0.18, BLACK);
      mirrors(1.32, 1.95, 4.1, BLACK);
      lamps(0.85, 1.05, 4.76, -4.76, 0.2);
      r.wheels = wheels4(1.05, 3.3, -2.8, 0.5, 0.42);
      r.seats = [{ x: 0.7, y: 1.0, z: 3.6 }, { x: 0.6, y: 1.0, z: 2.2 }, { x: -0.6, y: 1.0, z: 2.2 }, { x: 0.6, y: 1.0, z: 0.8 }, { x: -0.6, y: 1.0, z: 0.8 }, { x: 0.6, y: 1.0, z: -0.6 }, { x: -0.6, y: 1.0, z: -0.6 }, { x: 0.6, y: 1.0, z: -2.0 }];
      break;
    }
    case "truck": {
      // cab + a giant cardboard-looking box with a cardboard box painted on it, roll-up door, exhaust stack
      box(c, 0, 0.95, 2.65, 2.2, 1.1, 1.5);
      box(c, 0, 1.9, 2.5, 2.1, 0.8, 1.2);
      win(0, 1.95, 3.12, 1.9, 0.62, 0.08, -0.2);
      pan(c, 0, 1.52, 3.0, 2.0, 0.05, 0.7); // hood
      box(BLACK, 0, 0.6, -0.6, 1.6, 0.3, 5.0); // chassis
      box(0xf4eee0, 0, 2.0, -1.1, 2.4, 2.4, 4.4); // the box
      for (const sx of [-1, 1]) {
        win(sx * 1.06, 1.95, 2.5, 0.03, 0.55, 0.8);
        box(c, sx * 1.205, 2.75, -1.1, 0.02, 0.3, 4.3); // stripe
        box(0xc0582f, sx * 1.21, 1.85, -1.1, 0.02, 1.1, 1.5); // painted cardboard box
        box(0xe8c27a, sx * 1.215, 1.85, -1.1, 0.02, 1.1, 0.25); // its tape
        pan(0xf4eee0, sx * 1.21, 1.2, -2.6, 0.02, 0.7, 1.2); // side panel
      }
      box(0xd8d0c0, 0, 2.0, -3.31, 2.2, 2.2, 0.02); // roll-up door
      for (let i = 0; i < 5; i++) box(0xa89f90, 0, 1.1 + i * 0.42, -3.32, 2.2, 0.03, 0.02);
      add(b, g.cyl, CHROME, 1.0, 2.7, 1.95, 0, 0, 0, 0.08, 1.6, 0.08); // exhaust stack
      box(CHROME, 0, 0.95, 3.41, 1.5, 0.5, 0.04); // grille
      bump(3.42, 0.6, 2.3, 0.18, CHROME); bump(-3.36, 0.62, 2.3, 0.16, BLACK);
      mirrors(1.26, 1.9, 2.95, BLACK);
      for (const sx of [-0.6, 0.6]) lamp(MARK, g.box, 0xffa53d, sx, 2.33, 2.95, 0, 0, 0, 0.2, 0.08, 0.1);
      lamps(0.8, 0.9, 3.41, -3.33, 0.19);
      r.wheels = wheels4(1.05, 2.5, -1.9, 0.5, 0.42, 0.5, 0.62);
      r.seats = [{ x: 0.45, y: 1.2, z: 2.4 }, { x: -0.45, y: 1.2, z: 2.4 }];
      break;
    }
    case "armoredVan": {
      // cash truck: grey riveted vault on wheels, slit windows, big gold coin logo, safe-wheel on the back, amber beacon
      box(c, 0, 0.9, 2.1, 2.2, 1.0, 1.4);
      box(c, 0, 1.75, 1.95, 2.1, 0.7, 1.1);
      win(0, 1.82, 2.5, 1.8, 0.36, 0.08, -0.2);
      pan(c, 0, 1.42, 2.4, 2.0, 0.05, 0.6); // hood
      box(c, 0, 1.6, -0.75, 2.3, 2.3, 3.9);
      for (const sx of [-1, 1]) {
        win(sx * 1.06, 1.82, 1.95, 0.03, 0.26, 0.6);
        box(GOLD, sx * 1.155, 1.15, -0.75, 0.02, 0.18, 3.8); // gold stripe
        add(b, g.cyl, GOLD, sx * 1.16, 2.0, -0.75, 0, 0, P / 2, 0.48, 0.03, 0.48); // coin
        add(b, g.cyl, 0xe0a020, sx * 1.175, 2.0, -0.75, 0, 0, P / 2, 0.34, 0.03, 0.34);
        box(0x2fa56a, sx * 1.19, 2.0, -0.75, 0.02, 0.5, 0.1); // the $ bar
        for (let i = 0; i < 5; i++) for (const y of [0.6, 2.62]) add(b, g.sph, CHROME, sx * 1.155, y, -2.45 + i * 0.85, 0, 0, 0, 0.06); // rivets
        pan(c, sx * 1.16, 1.4, 0.7, 0.03, 1.4, 0.8); // side hatch
      }
      box(BLACK, 0, 1.6, -2.71, 0.03, 2.1, 0.02); // rear door seam
      add(b, g.torus, CHROME, 0, 1.6, -2.73, 0, 0, 0, 0.24, 0.24, 0.3); // safe wheel
      for (const a of [0, P / 3, -P / 3]) box(CHROME, 0, 1.6, -2.74, 0.04, 0.48, 0.03, 0, 0, a);
      bar(2.8, -0.75, 0.6, 0xffa53d, 0xffa53d);
      bump(2.82, 0.55, 2.3, 0.18, BLACK); bump(-2.76, 0.55, 2.3, 0.18, BLACK);
      mirrors(1.22, 1.6, 2.4, BLACK);
      lamps(0.8, 0.95, 2.81, -2.71, 0.18);
      r.wheels = wheels4(1.0, 1.85, -1.6, 0.48, 0.44);
      r.seats = [{ x: 0.45, y: 1.0, z: 1.9 }, { x: -0.45, y: 1.0, z: 1.9 }];
      break;
    }
    case "tank": {
      // goofy army tank: chunky treads, round turret, a long barrel with a fat muzzle, a pink pennant
      r.arches = false;
      for (const sx of [-1, 1]) {
        box(BLACK, sx * 1.25, 0.55, 0, 0.7, 1.0, 5.6); // tread
        for (const z of [-2.8, 2.8]) add(b, g.cyl, BLACK, sx * 1.25, 0.55, z, 0, 0, P / 2, 0.5, 0.7, 0.5); // rounded tread ends
        for (let i = 0; i < 12; i++) box(0x34303c, sx * 1.6, 0.55, -2.75 + i * 0.5, 0.02, 0.9, 0.12); // tread lugs
        pan(c, sx * 1.25, 1.1, 0, 0.84, 0.08, 6.2); // mud guards
      }
      box(c, 0, 1.15, -0.2, 2.0, 0.7, 5.2);
      pan(c, 0, 1.15, 2.6, 2.0, 0.5, 0.7, 0.6); // sloped glacis
      add(b, g.sph, c, 0, 1.6, -0.4, 0, 0, 0, 1.1, 0.6, 1.3); // turret
      add(b, g.cyl, dark, 0, 1.52, -0.4, 0, 0, 0, 1.15, 0.12, 1.15);
      add(b, g.cyl, c, 0, 1.75, 1.9, P / 2, 0, 0, 0.13, 3.2, 0.13); // barrel
      add(b, g.cyl, dark, 0, 1.75, 3.55, P / 2, 0, 0, 0.22, 0.4, 0.22); // muzzle
      add(b, g.cyl, dark, 0.35, 2.2, -0.7, 0, 0, 0, 0.3, 0.08, 0.3); // hatch
      for (const sx of [-1, 1]) {
        add(b, g.cyl, 0xffffff, sx * 1.06, 1.62, -0.4, 0, 0, P / 2, 0.24, 0.03, 0.24); // roundel
        add(b, g.cyl, 0xff4fa3, sx * 1.075, 1.62, -0.4, 0, 0, P / 2, 0.12, 0.03, 0.12);
      }
      add(b, g.cyl, BLACK, -0.5, 2.5, -1.2, 0, 0, 0, 0.015, 1.4, 0.015); // whip antenna
      add(b, g.cone, 0xff4fa3, -0.4, 3.05, -1.2, 0, 0, -P / 2, 0.12, 0.24, 0.04); // pennant
      lamps(0.8, 1.3, 2.9, -2.82, 0.14);
      for (let i = 0; i < 5; i++) for (const sx of [-1.25, 1.25]) r.wheels.push({ x: sx, z: -2.2 + i * 1.1, r: 0.36, w: 0.74, front: false });
      r.seats = [{ x: 0, y: 1.6, z: -0.4 }];
      r.engine = [1.5, -1.8];
      break;
    }
    case "lowrider": {
      // long, low, purple, wire-wheel tiny tyres, vinyl roof, continental kit, fuzzy dice
      box(c, 0, 0.5, 0, 1.96, 0.46, 5.0);
      cabin(0.98, -0.5, 1.8, 0.5, 2.0, 0.6);
      pan(c, 0, 0.75, 1.55, 1.8, 0.05, 1.8); // hood
      for (const sx of [-1, 1]) {
        pan(CHROME, sx * 0.99, 0.52, 0, 0.03, 0.05, 4.8);
        box(GOLD, sx * 0.985, 0.64, 1.3, 0.02, 0.04, 1.6, 0.12); // pinstripe swoosh
        box(GOLD, sx * 0.985, 0.6, 0.0, 0.02, 0.04, 1.2, -0.08);
      }
      add(b, g.cyl, BLACK, 0, 0.75, -2.72, P / 2, 0, 0, 0.32, 0.2, 0.32); // continental kit
      add(b, g.cyl, CHROME, 0, 0.75, -2.83, P / 2, 0, 0, 0.2, 0.04, 0.2);
      box(0xffffff, 0.12, 1.02, 0.25, 0.08, 0.08, 0.08, 0.4, 0.3); // fuzzy dice
      box(0xffffff, -0.02, 0.96, 0.25, 0.08, 0.08, 0.08, 0.2, -0.5);
      box(CHROME, 0, 0.55, 2.52, 1.3, 0.3, 0.04); // grille
      bump(2.55, 0.36, 2.0, 0.13, CHROME); bump(-2.55, 0.36, 2.0, 0.13, CHROME);
      mirrors(0.98, 0.86, 0.5, CHROME);
      lamps(0.7, 0.58, 2.52, -2.52, 0.16);
      r.wheels = wheels4(0.88, 1.6, -1.6, 0.3, 0.28);
      r.seats = [{ x: 0.4, y: 0.4, z: -0.1 }, { x: -0.4, y: 0.4, z: -0.1 }, { x: 0.4, y: 0.4, z: -1.0 }, { x: -0.4, y: 0.4, z: -1.0 }];
      break;
    }
    case "beachBuggy": {
      // open tub, roll cage, surfboard on the roof, engine hanging out the back, big knobbly rear wheels
      r.arches = false;
      box(c, 0, 0.7, -0.1, 1.5, 0.5, 2.7);
      pan(c, 0, 0.82, 1.4, 1.4, 0.3, 0.7, 0.5); // nose
      for (const sx of [-0.35, 0.35]) box(BLACK, sx, 1.08, -0.45, 0.5, 0.6, 0.12); // seat backs
      for (const sx of [-1, 1]) {
        box(CHROME, sx * 0.66, 1.4, -0.75, 0.08, 1.2, 0.08); // cage uprights
        box(CHROME, sx * 0.66, 1.4, 0.25, 0.08, 1.0, 0.08, -0.35);
        add(b, g.cyl, CHROME, sx * 0.28, 1.05, -1.62, 0, 0, 0, 0.12, 0.3, 0.12); // engine pots
      }
      box(CHROME, 0, 2.0, -0.75, 1.4, 0.08, 0.08);
      box(CHROME, 0, 1.88, 0.4, 1.4, 0.08, 0.08);
      add(b, g.sph, 0x7ef0c8, 0, 2.08, -0.2, 0, 0, 0, 0.36, 0.05, 1.5); // surfboard
      box(0xff4fa3, 0, 2.13, -0.2, 0.08, 0.02, 2.4);
      win(0, 1.15, 0.72, 1.3, 0.4, 0.05, -0.4);
      box(TRIM, 0, 0.9, -1.62, 0.9, 0.3, 0.4); // engine block
      add(b, g.cyl, CHROME, 0.4, 1.2, -1.75, -0.4, 0, 0, 0.06, 0.6, 0.06); // exhaust
      bump(1.78, 0.45, 1.5, 0.12, CHROME); bump(-1.86, 0.5, 1.2, 0.12, CHROME);
      lamps(0.45, 0.98, 1.66, -1.5, 0.15);
      for (const sx of [-0.4, 0.4]) lamp(HEADL, g.cyl, HEAD, sx, 2.1, 0.45, P / 2, 0, 0, 0.12, 0.12, 0.12); // roof spots
      r.wheels = wheels4(0.85, 1.1, -1.05, 0.38, 0.32, 0.48, 0.48);
      r.seats = [{ x: 0.35, y: 0.75, z: -0.2 }, { x: -0.35, y: 0.75, z: -0.2 }];
      break;
    }
  }
  return r;
}

interface Range { start: number; count: number; cx: number; cy: number; cz: number; hx: number; y0: number; y1: number; z0: number; z1: number }
interface Door { start: number; count: number; x: number; z: number }
interface Baked {
  body: BufferGeometry; roles: Uint8Array; panels: Range[]; windows: Range[];
  /** Blender cars: windows are panes of this glass geometry (procedural ones are dark body panels). */
  glass: BufferGeometry | null; glassMat: Material | null; doors: Door[]; wheelGeo: BufferGeometry | null;
  lamps: BufferGeometry; lampCh: Uint8Array; glow: BufferGeometry; glowCh: Uint8Array;
  puffs: BufferGeometry; smoke: BufferGeometry; engine: Vector3;
  plate: BufferGeometry | null; wheels: Wheel[]; seats: Seat[];
  /** Body bounds in car space (crumple zones). */
  box: Box;
}
interface Box { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
const boxOf = (g: BufferGeometry): Box => { const r = span(g.getAttribute("position").array, 0, g.getAttribute("position").count); return { x0: r.cx - r.hx, x1: r.cx + r.hx, y0: r.y0, y1: r.y1, z0: r.z0, z1: r.z1 }; };
const baked = new Map<string, Baked>();

/** Per-part values expanded to one per vertex (parts are merged in order). */
function perVertex(parts: Parts, v: number[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.getAttribute("position").count, 0));
  let o = 0;
  parts.forEach((p, i) => { const n = p.getAttribute("position").count; out.fill(v[i], o, o + n); o += n; });
  return out;
}

function bake(model: CarModel, q: Quality): Baked {
  const key = `${model}:${q}`;
  const hit = baked.get(key);
  if (hit) return hit;
  const g = geos(q), r = build(model, g);
  const P = Math.PI;
  // fender arches: a shell over the top of each tyre plus a fat lip on the outside
  if (r.arches) for (const w of r.wheels) {
    add(r.body, g.arch, DARK, w.x, w.r, w.z, 0, 0, P / 2, w.r + 0.12, w.w + 0.12, w.r + 0.12);
    add(r.body, g.lip, PAINT, w.x + Math.sign(w.x) * (w.w / 2 + 0.06), w.r, w.z, 0, P / 2, 0, w.r + 0.12, w.r + 0.12, w.r + 0.12);
  }
  const starts: number[] = [];
  let n = 0;
  for (const p of r.body) { starts.push(n); n += p.getAttribute("position").count; }
  const body = mergeGeometries(r.body);
  const col = body.getAttribute("color").array as Float32Array, pos = body.getAttribute("position").array as Float32Array;
  const roles = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (col[i * 3] < 0) { roles[i] = -col[i * 3]; col[i * 3] = 0; }
  const range = (i: number): Range => span(pos, starts[i], r.body[i].getAttribute("position").count);
  body.computeBoundingBox();
  const bb = body.boundingBox!;
  const [ey, ez] = r.engine ?? [bb.max.y * 0.62, bb.max.z - 0.9];

  // smoke: puffs first, then flames, so the puff-only version is a prefix
  const puffParts: Parts = [];
  for (const [col2, x, y, z, s] of [[0xd8d4e0, 0.1, 0.3, 0, 0.32], [0xbcb8c6, -0.2, 0.7, -0.1, 0.42], [0xe6e2ee, 0.18, 1.1, 0.05, 0.48], [0xa8a4b2, -0.05, 1.6, 0, 0.58]]) add(puffParts, g.sph, col2, x, y, z, 0, 0, 0, s);
  const flameParts: Parts = [];
  for (const [col2, x, y, z, s] of [[0xb0acb8, 0.1, 0.3, 0, 0.36], [0xa09ca8, -0.2, 0.75, -0.1, 0.5], [0xbab6c2, 0.18, 1.2, 0.05, 0.58], [0x908c98, -0.05, 1.75, 0, 0.7]]) add(flameParts, g.sph, col2, x, y, z, 0, 0, 0, s);
  for (const [col2, x, z, s, h] of [[0xff6b00, 0, 0, 0.36, 0.9], [GOLD, 0.16, 0.1, 0.2, 0.55], [0xff3b3b, -0.18, -0.06, 0.22, 0.6]]) add(flameParts, g.cone, col2, x, h / 2, z, 0, 0, 0, s, h, s);

  let plate: BufferGeometry | null = null;
  const spots = r.plates.flatMap((s, i) => (s ? [{ y: s[0], z: s[1], back: i === 1 }] : []));
  if (spots.length) {
    plate = mergeGeometries(spots.map((s) => {
      const pg = new PlaneGeometry(0.56, 0.17);
      if (s.back) pg.rotateY(Math.PI);
      return pg.translate(0, s.y, s.z);
    }));
  }

  const out: Baked = {
    body, roles, panels: r.panels.map(range), windows: r.windows.map(range),
    lamps: mergeGeometries(r.lamps), lampCh: perVertex(r.lamps, r.lampCh),
    glow: mergeGeometries(r.glow), glowCh: perVertex(r.glow, r.glowCh),
    puffs: mergeGeometries(puffParts), smoke: mergeGeometries(flameParts), engine: new Vector3(0, ey, ez),
    plate, wheels: r.wheels, seats: r.seats, glass: null, glassMat: null, doors: [], wheelGeo: null, box: boxOf(body),
  };
  baked.set(key, out);
  return out;
}

/** Bounds of a vertex range. */
function span(pos: ArrayLike<number>, start: number, count: number): Range {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let v = start; v < start + count; v++) {
    x0 = Math.min(x0, pos[v * 3]); x1 = Math.max(x1, pos[v * 3]);
    y0 = Math.min(y0, pos[v * 3 + 1]); y1 = Math.max(y1, pos[v * 3 + 1]);
    z0 = Math.min(z0, pos[v * 3 + 2]); z1 = Math.max(z1, pos[v * 3 + 2]);
  }
  return { start, count, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, hx: (x1 - x0) / 2, y0, y1, z0, z1 };
}

const glbName = (m: CarModel) => `car/${m}` as ModelName;
let carsLoading: Promise<void> | null = null;
/** Start (once) loading every car GLB; resolves when all are ready. */
export function loadCarModels(): Promise<void> {
  carsLoading ??= Promise.resolve().then(() => Promise.all(CARS.map((c) => glbName(c.model)).filter((n) => MODELS.includes(n)).map((n) => load(n)))).then(() => undefined); // no loader in node: reject, never throw
  return carsLoading;
}

/** A GLB mesh node's geometry in car space with plain float attributes (the GLBs are quantized). */
function carSpace(m: Mesh): BufferGeometry {
  const src = m.geometry, out = new BufferGeometry();
  for (const k of ["position", "normal", "color"]) {
    const a = src.getAttribute(k), f = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
    out.setAttribute(k, new BufferAttribute(f, 3));
  }
  out.setIndex(Array.from(src.index!.array));
  m.updateWorldMatrix(true, false);
  return out.applyMatrix4(m.matrixWorld);
}

const LIGHT_CH: Record<string, number> = { light_head: HEADL, light_brake: TAILL, light_reverse: REVL, siren_r: SIRA, siren_b: SIRB };

/** Bake a loaded Blender car. Glow beams, plates and the smoke spot stay ticket 05's: the GLB lamps sit on the same spots. */
function bakeGlb(model: CarModel, q: Quality, scene: Object3D): Baked {
  const key = `${model}:${q}:glb`;
  const hit = baked.get(key);
  if (hit) return hit;
  const pro = bake(model, q), meshes: Mesh[] = [];
  scene.traverse((o) => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
  const named = (re: RegExp) => meshes.filter((m) => re.test(m.name)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }));
  const sizes = (ps: BufferGeometry[]) => ps.map((p) => p.getAttribute("position").count);
  // body + doors in one geometry; a door is a vertex range swung about its hinge
  const shell = named(/^body/), doorMs = named(/^door_/), parts = [...shell, ...doorMs].map(carSpace), n = sizes(parts);
  const body = mergeGeometries(parts);
  let at = n.slice(0, shell.length).reduce((a, b) => a + b, 0);
  const doors = doorMs.map((m, i) => { const d = { start: at, count: n[shell.length + i], x: m.position.x, z: m.position.z }; at += d.count; return d; });
  // tint mask: pure greyscale is paint (white = paint, darker = the shaded paint role)
  const col = body.getAttribute("color").array as Float32Array, roles = new Uint8Array(col.length / 3);
  for (let i = 0; i < roles.length; i++) if (col[i * 3] === col[i * 3 + 1] && col[i * 3 + 1] === col[i * 3 + 2]) roles[i] = col[i * 3] > 0.8 ? 1 : 2;
  const winMs = named(/^window_/), panes = winMs.map(carSpace), glass = panes.length ? mergeGeometries(panes) : null;
  let w0 = 0;
  const windows = sizes(panes).map((c) => { const r = span(glass!.getAttribute("position").array, w0, c); w0 += c; return r; });
  const lampMs = meshes.filter((m) => m.name in LIGHT_CH), lampParts = lampMs.map(carSpace);
  // wheels: hubs and sizes from the nodes; one unit geometry (from wheel_fl, they are symmetric) instanced on all
  const wheelMs = named(/^wheel_/), wheels: Wheel[] = wheelMs.map((m) => {
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!, s = m.scale.x;
    return { x: m.position.x, z: m.position.z, r: ((b.max.y - b.min.y) / 2) * s, w: (b.max.x - b.min.x) * s, front: model !== "tank" && /^wheel_f/.test(m.name) };
  });
  const fl = wheelMs[0], u = wheels[0];
  const wheelGeo = carSpace(fl).translate(-fl.position.x, -fl.position.y, -fl.position.z).scale(1 / u.w, 1 / u.r, 1 / u.r);
  const seats = ["seat_driver", ...pro.seats.map((_, i) => `seat_${i}`).slice(1)].map((nm) => scene.getObjectByName(nm)!.position).map(({ x, y, z }) => ({ x, y, z }));
  const out: Baked = {
    ...pro, body, roles, panels: [], windows, glass, glassMat: winMs.length ? (winMs[0].material as Material) : null, doors,
    lamps: mergeGeometries(lampParts), lampCh: perVertex(lampParts, lampMs.map((m) => LIGHT_CH[m.name])), wheels, seats, wheelGeo, box: boxOf(body),
  };
  baked.set(key, out);
  return out;
}

const TURRET_Z = TANK_TURRET.z;
let lampMat: MeshBasicMaterial | null = null, glowMat: MeshBasicMaterial | null = null, smokeMat: MeshBasicMaterial | null = null, darkSmokeMat: MeshBasicMaterial | null = null;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const SOOT = new Color(0x2a2430).convertSRGBToLinear(), HOLE_C = new Color(HOLE).convertSRGBToLinear();
const VANITY = ["LUCKY 7", "BIG WIN", "ALL IN", "NO BRAKES", "GO BRRR", "HONK 2X", "LOL OK", "BRB"];

/** Random UK-style plate (AB12 CDE), now and then a silly vanity plate. */
export function randomPlate(rand: () => number = Math.random): string {
  if (rand() < 0.12) return VANITY[Math.floor(rand() * VANITY.length)];
  const L = "ABCDEFGHJKLMNPRSTUVWXYZ", D = "0123456789", p = (s: string) => s[Math.floor(rand() * s.length)];
  return `${p(L)}${p(L)}${p(D)}${p(D)} ${p(L)}${p(L)}${p(L)}`;
}

export function createCarMesh(model: CarModel, color: string, quality: Quality = "low"): CarMesh {
  if (model === "rv") return createRvMesh(); // the Lucky Rover is a Blender GLB, not a procedural body
  const glb = peek(glbName(model));
  const k = glb ? bakeGlb(model, quality, glb) : bake(model, quality);
  const root = new Group();
  root.name = `car:${model}`;
  const bodyRoll = new Group();
  root.add(bodyRoll);

  // --- body: per-car copy so paint, dents and broken windows are ours
  const bodyGeo = k.body.clone();
  const body = new Mesh(bodyGeo, toon(0xffffff, { vertexColors: true }));
  body.castShadow = true;
  body.receiveShadow = quality === "high";
  bodyRoll.add(body);
  const baseCol = k.body.getAttribute("color").array as Float32Array, basePos = k.body.getAttribute("position").array as Float32Array;
  const bodyCol = bodyGeo.getAttribute("color") as BufferAttribute, bodyPos = bodyGeo.getAttribute("position") as BufferAttribute;
  const bodyNor = bodyGeo.getAttribute("normal") as BufferAttribute, baseNor = k.body.getAttribute("normal").array as Float32Array;
  const glassGeo = k.glass?.clone() ?? null;
  if (glassGeo) bodyRoll.add(new Mesh(glassGeo, k.glassMat!));
  const paint = new Color(color), roleCol = [paint, paint.clone().multiplyScalar(0.6), paint.clone().lerp(new Color(0xffffff), 0.35)];
  for (const rc of roleCol) rc.convertSRGBToLinear();
  const broken = new Set<number>();
  let damage = 0;
  // --- Z24 crumple zones: dents [nose, tail, +X, -X] squash that end in (body, glass, lamps and plate alike) and scuff its paint
  const dents = [0, 0, 0, 0], B = k.box, L = Math.max(1, B.z1 - B.z0), W = Math.max(0.5, B.x1 - B.x0), H = Math.max(0.5, B.y1 - B.y0);
  const zoneL = Math.min(1.4, L * 0.3), zoneW = W * 0.38, zc = (B.z0 + B.z1) / 2;
  let dented = false;
  /** How deep in each crumple zone a point is (into zw). */
  const zw = [0, 0, 0, 0];
  const zones = (x: number, z: number) => {
    const bell = 0.35 + 0.65 * clamp01(1 - ((2 * (z - zc)) / L) ** 2); // a flank caves most in the middle
    zw[0] = clamp01((z - (B.z1 - zoneL)) / zoneL); zw[1] = clamp01((B.z0 + zoneL - z) / zoneL);
    zw[2] = clamp01((x - (B.x1 - zoneW)) / zoneW) * bell; zw[3] = clamp01((B.x0 + zoneW - x) / zoneW) * bell;
  };
  /** Crumple points src[start .. start + count) into dst (may be the same array). */
  const crumple = (dst: Float32Array, src: ArrayLike<number>, start: number, count: number) => {
    const [f, r, px, nx] = dents, hangF = clamp01((f - 0.45) / 0.35), hangR = clamp01((r - 0.45) / 0.35);
    for (let v = start; v < start + count; v++) {
      const x = src[v * 3], y = src[v * 3 + 1], z = src[v * 3 + 2];
      zones(x, z);
      const low = y < B.y0 + 0.42 * H ? 1 : 0, wob = Math.sin(x * 7.3 + y * 5.1), wz = Math.sin(z * 6.1 + y * 4.7);
      let ox = 0, oy = 0, oz = 0;
      if (f > 0 && zw[0] > 0) { const q = f * zw[0] * zw[0]; oz -= q * (0.72 + 0.2 * wob); oy -= q * (0.18 - 0.1 * wob); ox += q * 0.16; oy -= low * hangF * 0.28 * zw[0]; } // bonnet folds, bumper hangs
      if (r > 0 && zw[1] > 0) { const q = r * zw[1] * zw[1]; oz += q * (0.62 + 0.18 * wob); oy -= q * (0.15 - 0.09 * wob); ox -= q * 0.14; oy -= low * hangR * 0.28 * zw[1]; }
      if (px > 0 && zw[2] > 0) { const q = px * zw[2]; ox -= q * (0.45 + 0.12 * wz); oy += q * 0.08 * wz; }
      if (nx > 0 && zw[3] > 0) { const q = nx * zw[3]; ox += q * (0.45 + 0.12 * wz); oy += q * 0.08 * wz; }
      dst[v * 3] = x + ox; dst[v * 3 + 1] = Math.max(Math.min(y, 0.03), y + oy); dst[v * 3 + 2] = z + oz;
    }
  };
  const paintBody = () => {
    const a = bodyCol.array as Float32Array, soot = Math.min(1, Math.max(0, damage - 0.45) * 1.5);
    a.set(baseCol);
    for (let i = 0; i < k.roles.length; i++) {
      const role = k.roles[i];
      if (!role) continue;
      const rc = roleCol[role - 1];
      a[i * 3] = rc.r + (SOOT.r - rc.r) * soot; a[i * 3 + 1] = rc.g + (SOOT.g - rc.g) * soot; a[i * 3 + 2] = rc.b + (SOOT.b - rc.b) * soot;
    }
    if (dented) for (let i = 0; i < k.roles.length; i++) { // scuffed, patchy darker paint where it was hit
      const x = basePos[i * 3], z = basePos[i * 3 + 2];
      zones(x, z);
      const sc = Math.max(dents[0] * zw[0], dents[1] * zw[1], dents[2] * zw[2], dents[3] * zw[3]);
      if (sc > 0) { const m = 1 - 0.65 * sc * (0.6 + 0.4 * Math.sin(x * 13 + z * 11 + basePos[i * 3 + 1] * 9)); a[i * 3] *= m; a[i * 3 + 1] *= m; a[i * 3 + 2] *= m; }
    }
    if (!glassGeo) for (const i of broken) { const w = k.windows[i]; for (let v = w.start; v < w.start + w.count; v++) HOLE_C.toArray(a, v * 3); }
    bodyCol.needsUpdate = true;
  };
  const doorAng = k.doors.map(() => 0), doorRest = k.doors.map(() => 0);
  // --- tank turret: the body's vertices above the hull deck (dome, barrel, hatch, aerial) turn about the turret ring
  let turretV: Uint32Array | null = null, barrelV: Uint8Array | null = null, turretYaw = 0, recoilK = 0;
  if (model === "tank") {
    // whole pieces (connected vertex islands) whose middle is above the deck, so nothing is half turned
    const idx = k.body.index, deck = glb ? 1.45 : 1.55, nv = basePos.length / 3, up = new Int32Array(nv).map((_, i) => i);
    const find = (i: number): number => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
    const at = (t: number) => (idx ? idx.getX(t) : t), nt = idx ? idx.count : nv, same = new Map<string, number>();
    for (let t = 0; t < nt; t += 3) { const a = find(at(t)); up[find(at(t + 1))] = a; up[find(at(t + 2))] = a; }
    if (!idx) for (let i = 0; i < nv; i++) { // procedural bodies aren't indexed: weld corners that sit on the same spot
      const key = `${basePos[i * 3].toFixed(4)},${basePos[i * 3 + 1].toFixed(4)},${basePos[i * 3 + 2].toFixed(4)}`, o = same.get(key);
      if (o === undefined) same.set(key, i); else up[find(i)] = find(o);
    }
    const sumY = new Float64Array(nv), cnt = new Uint32Array(nv), on = new Uint8Array(nv);
    for (let i = 0; i < nv; i++) { const r = find(i); sumY[r] += basePos[i * 3 + 1]; cnt[r]++; }
    for (let i = 0; i < nv; i++) { const r = find(i); on[i] = sumY[r] / cnt[r] > deck ? 1 : 0; }
    const list: number[] = [];
    on.forEach((v, i) => { if (v) list.push(i); });
    turretV = Uint32Array.from(list);
    barrelV = Uint8Array.from(list, (i) => (basePos[i * 3 + 2] - TURRET_Z > 1.25 && Math.abs(basePos[i * 3]) < 0.3 ? 1 : 0));
  }
  /** Turret vertices (and normals) turned by turretYaw from the base shape into p, the barrel pushed back by recoilK. */
  const turn = (p: Float32Array) => {
    if (!turretV) return;
    const c = Math.cos(turretYaw), sn = Math.sin(turretYaw), nn = bodyNor.array as Float32Array, back = recoilK * 0.55;
    for (let j = 0; j < turretV.length; j++) {
      const v = turretV[j], x = basePos[v * 3], z = basePos[v * 3 + 2] - TURRET_Z - (barrelV![j] ? back : 0), nx = baseNor[v * 3], nz = baseNor[v * 3 + 2];
      p[v * 3] = x * c + z * sn; p[v * 3 + 1] = basePos[v * 3 + 1]; p[v * 3 + 2] = TURRET_Z - x * sn + z * c;
      nn[v * 3] = nx * c + nz * sn; nn[v * 3 + 2] = -nx * sn + nz * c;
    }
    bodyNor.needsUpdate = true;
  };
  /** Door i's vertices (and normals) swung about its hinge by doorAng[i], from the base shape into p. */
  const swing = (i: number, p: Float32Array) => {
    const d = k.doors[i], t = i === 0 ? -doorAng[i] : doorAng[i], c = Math.cos(t), sn = Math.sin(t), nn = bodyNor.array as Float32Array;
    for (let v = d.start; v < d.start + d.count; v++) {
      const x = basePos[v * 3] - d.x, z = basePos[v * 3 + 2] - d.z, nx = baseNor[v * 3], nz = baseNor[v * 3 + 2];
      p[v * 3] = d.x + x * c + z * sn; p[v * 3 + 1] = basePos[v * 3 + 1]; p[v * 3 + 2] = d.z - x * sn + z * c;
      nn[v * 3] = nx * c + nz * sn; nn[v * 3 + 2] = -nx * sn + nz * c;
    }
    bodyNor.needsUpdate = true;
  };
  /** Rebuild the body's shape: base, loose panels (procedural cars), open doors (Blender cars), crumple zones. */
  const shape = () => {
    const a = bodyPos.array as Float32Array;
    a.set(basePos);
    k.panels.forEach((p, i) => {
      const amt = Math.min(1, Math.max(0, (damage - (0.12 + 0.18 * (i % 4))) / 0.25));
      const side = i % 2 ? 1 : -1, px = p.cx + side * p.hx;
      const az = side * 0.4 * amt * Math.min(1, 0.6 / Math.max(p.hx, 0.01)), ax = ((i >> 1) % 2 ? 1 : -1) * 0.25 * amt, drop = 0.06 * amt;
      const cz = Math.cos(az), sz = Math.sin(az), cx = Math.cos(ax), sx = Math.sin(ax);
      for (let v = p.start; v < p.start + p.count; v++) {
        const dx = basePos[v * 3] - px, dy = basePos[v * 3 + 1] - p.cy, dz = basePos[v * 3 + 2] - p.cz;
        // hinge at one end (roll about Z), then tilt about X
        const x1 = dx * cz - dy * sz, y1 = dx * sz + dy * cz;
        a[v * 3] = px + x1; a[v * 3 + 1] = p.cy + y1 * cx - dz * sx - drop; a[v * 3 + 2] = p.cz + y1 * sx + dz * cx;
      }
    });
    for (let i = 0; i < k.doors.length; i++) if (doorAng[i]) swing(i, a);
    if (turretV && (turretYaw || recoilK)) turn(a);
    if (dented) crumple(a, a, 0, a.length / 3);
    bodyPos.needsUpdate = true;
  };
  const shapeGlass = () => {
    if (!glassGeo) return;
    const at = glassGeo.getAttribute("position") as BufferAttribute, a = at.array as Float32Array;
    a.set(k.glass!.getAttribute("position").array as Float32Array);
    for (const i of broken) { const w = k.windows[i]; for (let v = w.start; v < w.start + w.count; v++) { a[v * 3] = w.cx; a[v * 3 + 1] = w.cy; a[v * 3 + 2] = w.cz; } } // a broken pane collapses (gone)
    if (dented) crumple(a, a, 0, a.length / 3);
    at.needsUpdate = true;
  };
  paintBody();

  // --- lamps + glow: colours = baked colour × level of the vertex's channel
  const lamps = new Mesh(k.lamps.clone(), (lampMat ??= new MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
  bodyRoll.add(lamps);
  const glowMesh = new Mesh(k.glow.clone(), (glowMat ??= new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, toneMapped: false, side: DoubleSide })));
  glowMesh.renderOrder = 2;
  root.add(glowMesh);
  const lit = { head: false, brake: false, reverse: false, siren: false };
  let phase = false;
  const tint = (mesh: Mesh, base: BufferGeometry, ch: Uint8Array, lv: number[]) => {
    const src = base.getAttribute("color").array as Float32Array, attr = mesh.geometry.getAttribute("color") as BufferAttribute, a = attr.array as Float32Array;
    for (let i = 0; i < ch.length; i++) { const m = lv[ch[i]]; a[i * 3] = src[i * 3] * m; a[i * 3 + 1] = src[i * 3 + 1] * m; a[i * 3 + 2] = src[i * 3 + 2] * m; }
    attr.needsUpdate = true;
  };
  const relight = () => {
    const { head, brake, reverse, siren } = lit, on = phase ? 1 : 0.12, off = phase ? 0.12 : 1, hd = dents[0] < 0.55, td = dents[1] < 0.55; // smashed lamps stay dark
    tint(lamps, k.lamps, k.lampCh, [head ? 1 : 0.5, !hd ? 0.12 : head ? 1 : 0.45, !td ? 0.15 : brake ? 1 : head ? 0.7 : 0.4, reverse ? 1 : 0.35, siren ? on : 0.35, siren ? off : 0.35]);
    const glv = [0, head && hd ? 1 : 0, !td ? 0 : brake ? 1 : head ? 0.3 : 0, reverse ? 1 : 0, siren ? on : 0, siren ? off : 0];
    glowMesh.visible = glv.some((v) => v > 0);
    tint(glowMesh, k.glow, k.glowCh, glv);
  };
  relight();
  lamps.onBeforeRender = () => {
    if (!lit.siren) return;
    const p = Math.floor(performance.now() / 180) % 2 === 0;
    if (p !== phase) { phase = p; relight(); }
  };

  // --- smoke + fire (shared geometry and materials, swapped by damage stage: grey, thick and dark, dark with flames)
  smokeMat ??= new MeshBasicMaterial({ vertexColors: true });
  darkSmokeMat ??= new MeshBasicMaterial({ vertexColors: true, color: 0xa29cab });
  const smoke = new Mesh(k.puffs, smokeMat);
  smoke.position.copy(k.engine);
  smoke.visible = false;
  bodyRoll.add(smoke);
  let smokeK = 1;
  smoke.onBeforeRender = () => {
    const t = performance.now() / 1000, s = smokeK * (1 + 0.1 * Math.sin(t * 7));
    // always rises, even from a car on its side or roof (Z24): undo the car's own turn, then the slow swirl
    bodyRoll.getWorldQuaternion(_q).invert();
    smoke.quaternion.copy(_q).multiply(_q2.setFromAxisAngle(UP, t * 1.3));
    smoke.scale.set(s, smokeK * (1 + 0.15 * Math.sin(t * 5.3)), s);
  };

  // --- wheels
  const wg = k.wheelGeo ?? wheelGeo(quality);
  const inst = new InstancedMesh(wg, toon(0xffffff, { vertexColors: true }), k.wheels.length);
  inst.castShadow = true;
  inst.frustumCulled = false; // instance bounds don't follow the handles
  root.add(inst);
  const wheels: Object3D[] = [], frontWheels: Object3D[] = [];
  for (const w of k.wheels) {
    const o = new Object3D();
    o.rotation.order = "YXZ";
    o.position.set(w.x, w.r, w.z);
    o.scale.set(w.w, w.r, w.r);
    o.visible = false;
    root.add(o);
    wheels.push(o);
    if (w.front) frontWheels.push(o);
  }
  const syncWheels = () => {
    for (let i = 0; i < wheels.length; i++) { wheels[i].updateMatrix(); inst.setMatrixAt(i, wheels[i].matrix); }
    inst.instanceMatrix.needsUpdate = true;
  };
  syncWheels();

  // --- number plates (one canvas texture for front + back)
  let plateTex: CanvasTexture | null = null, plateMat: MeshBasicMaterial | null = null, canvas: HTMLCanvasElement | null = null, plateGeo: BufferGeometry | null = null;
  if (k.plate && typeof document !== "undefined") {
    canvas = document.createElement("canvas");
    canvas.width = 128; canvas.height = 40;
    plateTex = new CanvasTexture(canvas);
    plateTex.colorSpace = SRGBColorSpace;
    plateMat = new MeshBasicMaterial({ map: plateTex, color: 0xdddddd });
    bodyRoll.add(new Mesh((plateGeo = k.plate.clone()), plateMat));
  }

  const mesh: CarMesh = {
    root, wheels, frontWheels, wheelRadius: k.wheels[0].r, bodyRoll, syncWheels, seats: k.seats, windowCount: k.windows.length, plate: "", height: B.y1,
    setLights(on) {
      const { head, brake, reverse, siren } = lit;
      Object.assign(lit, typeof on === "boolean" ? { head: on } : on);
      if (head !== lit.head || brake !== lit.brake || reverse !== lit.reverse || siren !== lit.siren) relight(); // cheap to call every frame
    },
    setDamage(d) {
      d = Math.min(1, Math.max(0, d));
      if (d === damage) return;
      damage = d;
      shape(); paintBody();
      smoke.visible = d >= 0.5;
      smoke.geometry = d >= 0.9 ? k.smoke : k.puffs;
      smoke.material = d >= 0.75 && d < 0.9 ? darkSmokeMat! : smokeMat!;
      smokeK = d >= 0.75 ? 1.25 : 1;
    },
    setDents(nd) {
      let same = true;
      for (let i = 0; i < 4; i++) { const v = clamp01(nd?.[i] ?? 0); if (v !== dents[i]) { dents[i] = v; same = false; } }
      if (same) return;
      dented = dents[0] + dents[1] + dents[2] + dents[3] > 0;
      // a caved flank springs that side's door ajar
      k.doors.forEach((d, i) => { doorRest[i] = dents[d.x > 0 ? 2 : 3] > 0.6 ? 0.35 : 0; doorAng[i] = Math.max(doorAng[i], doorRest[i]); if (!doorRest[i]) doorAng[i] = 0; });
      shape(); shapeGlass(); paintBody(); relight();
      const lp = lamps.geometry.getAttribute("position") as BufferAttribute;
      crumple(lp.array as Float32Array, k.lamps.getAttribute("position").array, 0, lp.count);
      lp.needsUpdate = true;
      if (plateGeo) { const pp = plateGeo.getAttribute("position") as BufferAttribute; crumple(pp.array as Float32Array, k.plate!.getAttribute("position").array, 0, pp.count); pp.needsUpdate = true; }
    },
    setWindowBroken(i, isBroken = true) {
      if (i < 0 || i >= k.windows.length || broken.has(i) === isBroken) return;
      if (isBroken) broken.add(i); else broken.delete(i);
      if (!glassGeo) return paintBody();
      shapeGlass(); // Blender glass: a broken pane collapses to its centre (gone), a fixed one comes back
    },
    setWheelSpin(speed, dt) {
      for (let i = 0; i < wheels.length; i++) wheels[i].rotation.x += (speed * dt) / k.wheels[i].r;
      syncWheels();
    },
    setSteer(angle) {
      for (const w of frontWheels) w.rotation.y = -angle;
      syncWheels();
    },
    setPlate(text) {
      mesh.plate = text;
      if (!canvas || !plateTex) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#1b0f2e"; ctx.fillRect(0, 0, 128, 40);
      ctx.fillStyle = "#fff4c2"; ctx.fillRect(3, 3, 122, 34);
      ctx.fillStyle = "#1b0f2e"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = `bold ${text.length > 8 ? 20 : 25}px monospace`;
      ctx.fillText(text, 64, 21, 118);
      plateTex.needsUpdate = true;
    },
    setTurret(yaw, recoil = 0) {
      if (!turretV || (Math.abs(yaw - turretYaw) < 0.002 && Math.abs(recoil - recoilK) < 0.01)) return;
      turretYaw = yaw; recoilK = recoil;
      if (dented) return shape();
      turn(bodyPos.array as Float32Array);
      bodyPos.needsUpdate = true;
    },
    setDoor(i, angle) {
      const d = k.doors[i];
      if (!d) return;
      doorAng[i] = Math.max(angle, doorRest[i]); // a sprung door hangs ajar
      const p = bodyPos.array as Float32Array;
      swing(i, p);
      if (dented) crumple(p, p, d.start, d.count);
      bodyPos.needsUpdate = true;
    },
    dispose() {
      gone = true;
      bodyGeo.dispose(); lamps.geometry.dispose(); glowMesh.geometry.dispose(); inst.dispose(); glassGeo?.dispose();
      plateTex?.dispose(); plateMat?.dispose(); plateGeo?.dispose();
    },
  };
  let gone = false;
  mesh.setPlate(randomPlate());
  // Blender car not loaded yet: start loading, then swap the Blender car into this same root and object
  if (!glb) loadCarModels().then(() => {
    if (gone) return;
    const up = createCarMesh(model, color, quality), setPlate = up.setPlate;
    up.setPlate(mesh.plate); up.setLights({ ...lit }); up.setDamage(damage); up.setDents(dents); up.setTurret(turretYaw, recoilK);
    mesh.dispose();
    root.clear();
    root.add(...up.root.children);
    Object.assign(mesh, up, { root, setPlate: (t: string) => { setPlate(t); mesh.plate = t; } });
  }, () => {});
  return mesh;
}
