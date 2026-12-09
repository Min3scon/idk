// Seven chunky, cartoony, original low-poly cars. Each car is three draw calls:
//   body (merged, vertex-coloured toon) + lights (merged, unlit, per-car material so setLights works)
//   + wheels (one InstancedMesh; `wheels` are invisible Object3D handles whose transforms are copied in each frame).
// Facing +Z, origin at ground centre. Spin a wheel with wheel.rotation.x, steer it with wheel.rotation.y (order YXZ).
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, Group, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, Object3D, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { CarModel } from "../../shared/cars";
import { toon } from "../world/materials";

export type Quality = "low" | "high";

export interface CarMesh {
  root: Group;
  /** Invisible handles: set rotation.x (spin) / rotation.y (steer), then call syncWheels(). */
  wheels: Object3D[];
  /** Front wheels (subset of `wheels`) that steer. */
  frontWheels: Object3D[];
  /** Wheel radius (m), for spin = distance / radius. */
  wheelRadius: number;
  setLights(on: boolean): void;
  /** Tilt this for body roll / pitch (wheels stay planted). */
  bodyRoll: Object3D;
  /** Copy wheel handle transforms into the instanced wheel mesh. Call once per frame after moving wheels. */
  syncWheels(): void;
  /** Seat spots in car-local space (x right-ish, y seat height, z forward); index 0 is the driver. */
  seats: { x: number; y: number; z: number }[];
  dispose(): void;
}

type Parts = BufferGeometry[];
const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _p = new Vector3(), _c = new Color(), _e = new Euler();

function add(parts: Parts, geo: BufferGeometry, color: number | Color, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute("uv");
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  const n = g.getAttribute("position").count, col = new Float32Array(n * 3);
  if (typeof color === "number") _c.setHex(color); else _c.copy(color);
  _c.convertSRGBToLinear();
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute("color", new BufferAttribute(col, 3));
  parts.push(g);
}

interface Geos { box: BufferGeometry; cyl: BufferGeometry; sph: BufferGeometry; cone: BufferGeometry; wedge: BufferGeometry; torus: BufferGeometry }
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
    g = {
      box: new BoxGeometry(1, 1, 1), cyl: new CylinderGeometry(1, 1, 1, seg), sph: new SphereGeometry(1, seg, Math.max(6, (seg * 0.6) | 0)),
      cone: new ConeGeometry(1, 1, seg), wedge, torus: new TorusGeometry(1, 0.25, 6, seg),
    };
    geoCache.set(q, g);
  }
  return g;
}

// Wheel: tyre + hubcap with a bar across it (so you can see it spin). Unit radius, unit width, axle along X.
const wheelGeoCache = new Map<Quality, BufferGeometry>();
function wheelGeo(q: Quality): BufferGeometry {
  let w = wheelGeoCache.get(q);
  if (!w) {
    const { cyl, box } = geos(q);
    const p: Parts = [];
    const Z = Math.PI / 2;
    add(p, cyl, 0x26222e, 0, 0, 0, 0, 0, Z, 1, 1, 1); // tyre
    add(p, cyl, 0x3a3444, 0, 0, 0, 0, 0, Z, 0.82, 1.04, 0.82); // sidewall ring
    for (const s of [-1, 1]) {
      add(p, cyl, 0xd9d4e6, s * 0.5, 0, 0, 0, 0, Z, 0.5, 0.1, 0.5); // hubcap
      add(p, box, 0xff4fa3, s * 0.55, 0, 0, 0, 0, 0, 0.06, 0.8, 0.16); // spinner bar
      add(p, cyl, 0xffc83d, s * 0.56, 0, 0, 0, 0, Z, 0.14, 0.06, 0.14); // nut
    }
    w = mergeGeometries(p);
    wheelGeoCache.set(q, w);
  }
  return w;
}

const shade = (hex: string, k: number) => new Color(hex).multiplyScalar(k);
const mix = (hex: string, other: number, t: number) => new Color(hex).lerp(new Color(other), t);

const GLASS = 0x2b3f6b, TRIM = 0x3a3444, CHROME = 0xd9d4e6, HEAD = 0xfff1b8, TAIL = 0xff2a4a, BLACK = 0x1b1b24;

interface Spec {
  body: Parts;
  lights: Parts;
  wheels: { x: number; z: number; r: number; w: number; front: boolean }[];
  seats: { x: number; y: number; z: number }[];
}

/** Front/rear lights helper: pairs at ±x. */
function lamps(l: Parts, g: Geos, x: number, y: number, zf: number, zb: number, s = 0.18) {
  for (const sx of [-x, x]) {
    add(l, g.cyl, HEAD, sx, y, zf, Math.PI / 2, 0, 0, s, 0.06, s);
    add(l, g.box, TAIL, sx, y, zb, 0, 0, 0, s * 1.4, s * 0.8, 0.05);
  }
}
const wheels4 = (x: number, zf: number, zb: number, r: number, w: number) => [
  { x: -x, z: zf, r, w, front: true }, { x, z: zf, r, w, front: true },
  { x: -x, z: zb, r, w, front: false }, { x, z: zb, r, w, front: false },
];

function build(model: CarModel, color: string, g: Geos): Spec {
  const b: Parts = [], l: Parts = [];
  const c = new Color(color), dark = shade(color, 0.6), light = mix(color, 0xffffff, 0.35);
  const P = Math.PI;
  switch (model) {
    case "putt": {
      // tiny bubble car: round tub, huge glass bubble, one cyclops headlight, a flag on a whip antenna
      add(b, g.sph, c, 0, 0.5, 0, 0, 0, 0, 0.66, 0.36, 1.0);
      add(b, g.box, c, 0, 0.36, 0, 0, 0, 0, 1.2, 0.3, 1.9);
      add(b, g.sph, 0x9fd8ff, 0, 0.78, -0.1, 0, 0, 0, 0.5, 0.42, 0.6); // bubble
      add(b, g.torus, dark, 0, 0.7, -0.1, P / 2, 0, 0, 0.5, 0.6, 0.6);
      add(b, g.box, TRIM, 0, 0.22, 1.02, 0, 0, 0, 1.1, 0.14, 0.14); // bumper
      add(b, g.box, TRIM, 0, 0.22, -1.02, 0, 0, 0, 1.1, 0.14, 0.14);
      add(b, g.cyl, BLACK, 0.45, 0.6, -0.85, 0.3, 0, 0, 0.015, 1.4, 0.015); // whip antenna
      add(b, g.cone, 0xff4fa3, 0.52, 1.28, -1.05, 0, 0, -P / 2, 0.1, 0.2, 0.04); // pennant
      add(b, g.box, 0xffc83d, 0, 0.5, -0.98, 0, 0, 0, 0.4, 0.22, 0.04); // wind-up key plate
      add(l, g.cyl, HEAD, 0, 0.58, 0.98, P / 2, 0, 0, 0.17, 0.08, 0.17);
      add(l, g.sph, TAIL, -0.4, 0.45, -0.98, 0, 0, 0, 0.08);
      add(l, g.sph, TAIL, 0.4, 0.45, -0.98, 0, 0, 0, 0.08);
      return { body: b, lights: l, wheels: wheels4(0.58, 0.68, -0.68, 0.24, 0.2), seats: [{ x: 0, y: 0.45, z: -0.1 }] };
    }
    case "sedan":
    case "taxi": {
      const taxi = model === "taxi";
      const L = taxi ? 4.4 : 4.2;
      // three-box family car: hood, cabin, boot. Very sensible. Square everything.
      add(b, g.box, c, 0, 0.62, 0, 0, 0, 0, 1.86, 0.56, L - 0.1);
      add(b, g.box, c, 0, 1.17, -0.25, 0, 0, 0, 1.66, 0.56, 2.1);
      add(b, g.box, GLASS, 0, 1.19, -0.25, 0, 0, 0, 1.7, 0.4, 1.8); // side windows band
      add(b, g.box, GLASS, 0, 1.17, 0.82, -0.5, 0, 0, 1.5, 0.48, 0.1); // windscreen
      add(b, g.box, GLASS, 0, 1.17, -1.32, 0.5, 0, 0, 1.5, 0.48, 0.1); // rear screen
      add(b, g.box, light, 0, 1.46, -0.25, 0, 0, 0, 1.6, 0.06, 1.9); // roof cap
      add(b, g.box, TRIM, 0, 0.42, L / 2 - 0.02, 0, 0, 0, 1.9, 0.2, 0.16); // bumpers
      add(b, g.box, TRIM, 0, 0.42, -L / 2 + 0.02, 0, 0, 0, 1.9, 0.2, 0.16);
      add(b, g.box, CHROME, 0, 0.66, L / 2 + 0.01, 0, 0, 0, 0.8, 0.18, 0.06); // grille
      for (const sx of [-1, 1]) add(b, g.box, dark, sx * 0.94, 0.68, 0, 0, 0, 0, 0.04, 0.08, L - 0.6); // side trim
      for (const sx of [-1, 1]) add(b, g.box, c, sx * 0.93, 1.12, 0.6, 0, 0, 0, 0.18, 0.1, 0.14); // wing mirrors
      if (taxi) {
        // checker band down each side, a roof sign, and a little meter bump
        for (const sx of [-1, 1]) for (let i = 0; i < 12; i++) add(b, g.box, i % 2 ? BLACK : 0xffffff, sx * 0.945, 0.8, -1.8 + i * 0.32, 0, 0, 0, 0.03, 0.14, 0.32);
        add(b, g.box, BLACK, 0, 1.55, -0.2, 0, 0, 0, 0.9, 0.1, 0.36);
        add(l, g.box, 0xffa53d, 0, 1.75, -0.2, 0, 0, 0, 0.82, 0.32, 0.3); // glowing roof sign
        add(l, g.box, 0xfff6c8, 0, 1.75, -0.2, 0, 0, 0, 0.6, 0.12, 0.32); // its bright stripe
      } else {
        add(b, g.box, CHROME, 0, 1.52, -0.25, 0, 0, 0, 1.2, 0.05, 0.05); // roof rack bars
        add(b, g.box, CHROME, 0, 1.52, -0.75, 0, 0, 0, 1.2, 0.05, 0.05);
        add(b, g.box, 0xffe9b0, 0.4, 1.0, -1.4, 0, 0.2, 0, 0.22, 0.08, 0.3); // tissue box on the parcel shelf
      }
      lamps(l, g, 0.62, 0.7, L / 2, -L / 2, 0.17);
      return {
        body: b, lights: l, wheels: wheels4(0.86, L / 2 - 0.85, -L / 2 + 0.85, 0.36, 0.3),
        seats: [{ x: 0.4, y: 0.62, z: 0.1 }, { x: -0.4, y: 0.62, z: 0.1 }, { x: 0.4, y: 0.62, z: -0.9 }, { x: -0.4, y: 0.62, z: -0.9 }],
      };
    }
    case "pickup": {
      // tall cab up front, open bed at the back with a roll bar and a spare tyre
      add(b, g.box, c, 0, 0.9, 1.35, 0, 0, 0, 2.0, 0.7, 2.0); // hood + cab base
      add(b, g.box, c, 0, 1.55, 0.6, 0, 0, 0, 1.9, 0.7, 1.5); // cab
      add(b, g.box, GLASS, 0, 1.58, 0.6, 0, 0, 0, 1.94, 0.46, 1.2);
      add(b, g.box, GLASS, 0, 1.6, 1.36, -0.35, 0, 0, 1.7, 0.5, 0.08);
      add(b, g.box, dark, 0, 0.72, -1.25, 0, 0, 0, 2.0, 0.34, 2.3); // bed floor block
      for (const sx of [-1, 1]) add(b, g.box, c, sx * 0.95, 1.05, -1.25, 0, 0, 0, 0.1, 0.5, 2.3); // bed sides
      add(b, g.box, c, 0, 1.05, -2.36, 0, 0, 0, 2.0, 0.5, 0.1); // tailgate
      add(b, g.box, CHROME, 0, 2.0, -0.15, 0, 0, 0, 1.9, 0.1, 0.1); // roll bar
      for (const sx of [-1, 1]) add(b, g.box, CHROME, sx * 0.9, 1.6, -0.15, 0, 0, 0, 0.1, 0.8, 0.1);
      add(b, g.torus, BLACK, 0, 1.0, -1.1, P / 2, 0, 0, 0.42, 0.42, 0.6); // spare tyre lying in the bed
      add(b, g.box, 0xc0582f, 0.45, 1.05, -1.9, 0, 0.4, 0, 0.5, 0.4, 0.5); // a crate
      add(b, g.box, CHROME, 0, 0.6, 2.38, 0, 0, 0, 2.1, 0.28, 0.2); // big bumpers
      add(b, g.box, CHROME, 0, 0.55, -2.42, 0, 0, 0, 2.1, 0.22, 0.14);
      add(b, g.box, TRIM, 0, 0.95, 2.36, 0, 0, 0, 1.3, 0.36, 0.06); // grille
      for (const sx of [-1, 1]) add(b, g.box, TRIM, sx * 1.04, 0.85, 1.35, 0, 0, 0, 0.06, 0.12, 1.4); // side steps
      lamps(l, g, 0.75, 1.0, 2.4, -2.42, 0.18);
      add(l, g.box, 0xffb14a, 0, 1.94, 1.35, 0, 0, 0, 0.8, 0.06, 0.06); // roof marker strip
      return { body: b, lights: l, wheels: wheels4(0.92, 1.45, -1.5, 0.45, 0.36), seats: [{ x: 0.42, y: 0.95, z: 0.55 }, { x: -0.42, y: 0.95, z: 0.55 }] };
    }
    case "sports": {
      // wedge: knife nose, glass bubble set far back, side scoops, a spoiler like a park bench
      add(b, g.wedge, c, 0, 0.55, 0.9, 0, 0, 0, 1.86, 0.5, 2.4); // nose wedge
      add(b, g.box, c, 0, 0.52, -1.15, 0, 0, 0, 1.86, 0.45, 1.8); // tail
      add(b, g.wedge, GLASS, 0, 0.92, -0.35, 0, 0, 0, 1.4, 0.4, 1.6); // canopy
      add(b, g.box, c, 0, 1.1, -0.95, 0, 0, 0, 1.36, 0.05, 0.6); // roof behind canopy
      add(b, g.box, BLACK, 0, 1.1, -2.05, 0, 0, 0, 1.9, 0.06, 0.36); // spoiler blade
      for (const sx of [-1, 1]) {
        add(b, g.box, BLACK, sx * 0.7, 0.88, -2.0, 0, 0, 0, 0.06, 0.4, 0.14); // spoiler legs
        add(b, g.box, BLACK, sx * 0.94, 0.55, -0.5, 0, 0, 0, 0.04, 0.22, 0.7); // side scoops
        add(b, g.box, light, sx * 0.5, 0.79, 0.9, -0.12, 0, 0, 0.18, 0.02, 2.0); // racing stripes
      }
      add(b, g.box, TRIM, 0, 0.3, 2.08, 0, 0, 0, 1.9, 0.12, 0.2); // splitter
      add(b, g.cyl, CHROME, -0.35, 0.38, -2.1, P / 2, 0, 0, 0.09, 0.2, 0.09); // exhausts
      add(b, g.cyl, CHROME, 0.35, 0.38, -2.1, P / 2, 0, 0, 0.09, 0.2, 0.09);
      for (const sx of [-0.62, 0.62]) add(l, g.box, HEAD, sx, 0.58, 2.0, -0.4, 0, 0, 0.44, 0.07, 0.2); // slit headlights
      add(l, g.box, TAIL, 0, 0.6, -2.06, 0, 0, 0, 1.6, 0.08, 0.04); // light bar
      return { body: b, lights: l, wheels: wheels4(0.9, 1.35, -1.35, 0.36, 0.38), seats: [{ x: 0.36, y: 0.42, z: -0.3 }, { x: -0.36, y: 0.42, z: -0.3 }] };
    }
    case "limo": {
      // absurdly long: hood, a cabin that keeps going, five windows a side, a tiny flag, a hot tub hatch
      const L = 7.5;
      add(b, g.box, c, 0, 0.62, 0, 0, 0, 0, 2.06, 0.6, L - 0.1);
      add(b, g.box, c, 0, 1.2, -0.45, 0, 0, 0, 1.9, 0.58, 5.4);
      for (let i = 0; i < 5; i++) for (const sx of [-1, 1]) add(b, g.box, GLASS, sx * 0.955, 1.2, -2.7 + i * 1.02, 0, 0, 0, 0.04, 0.38, 0.84);
      add(b, g.box, GLASS, 0, 1.2, 2.25, -0.5, 0, 0, 1.7, 0.5, 0.1);
      add(b, g.box, GLASS, 0, 1.2, -3.15, 0.5, 0, 0, 1.7, 0.5, 0.1);
      add(b, g.box, light, 0, 1.5, -0.45, 0, 0, 0, 1.82, 0.04, 5.2);
      add(b, g.box, 0x7dd8ff, 0, 1.53, -1.2, 0, 0, 0, 0.9, 0.04, 1.2); // sunroof / suspicious hot tub
      for (const sx of [-1, 1]) add(b, g.box, CHROME, sx * 1.04, 0.62, 0, 0, 0, 0, 0.03, 0.06, L - 0.8); // chrome strip
      add(b, g.box, CHROME, 0, 0.42, L / 2, 0, 0, 0, 2.06, 0.2, 0.14);
      add(b, g.box, CHROME, 0, 0.42, -L / 2, 0, 0, 0, 2.06, 0.2, 0.14);
      add(b, g.box, CHROME, 0, 0.7, L / 2 + 0.02, 0, 0, 0, 1.0, 0.22, 0.05); // grille
      add(b, g.cyl, CHROME, 0.75, 1.1, 3.5, 0, 0, 0, 0.012, 0.6, 0.012); // flag pole
      add(b, g.box, 0x9b6bff, 0.9, 1.3, 3.5, 0, 0, 0, 0.3, 0.18, 0.01); // flag
      add(b, g.sph, 0xffc83d, 0, 0.98, 3.66, 0, 0, 0, 0.09); // bonnet ornament (a gold duck-ish blob)
      lamps(l, g, 0.7, 0.7, L / 2, -L / 2, 0.18);
      return {
        body: b, lights: l,
        wheels: [...wheels4(0.92, 2.8, -2.8, 0.38, 0.3), { x: -0.92, z: -1.6, r: 0.38, w: 0.3, front: false }, { x: 0.92, z: -1.6, r: 0.38, w: 0.3, front: false }],
        seats: [{ x: 0.42, y: 0.62, z: 1.4 }, { x: -0.42, y: 0.62, z: 1.4 }, { x: 0.45, y: 0.62, z: -0.5 }, { x: -0.45, y: 0.62, z: -0.5 }, { x: 0.45, y: 0.62, z: -2.0 }, { x: -0.45, y: 0.62, z: -2.0 }],
      };
    }
    case "monster": {
      // little truck body perched on stilts over four enormous wheels
      const y = 1.55;
      add(b, g.box, c, 0, y + 0.3, 0.2, 0, 0, 0, 1.8, 0.6, 3.6);
      add(b, g.box, c, 0, y + 0.9, -0.2, 0, 0, 0, 1.6, 0.66, 1.6);
      add(b, g.box, GLASS, 0, y + 0.92, -0.2, 0, 0, 0, 1.64, 0.42, 1.3);
      add(b, g.box, GLASS, 0, y + 0.92, 0.62, -0.4, 0, 0, 1.4, 0.46, 0.08);
      for (const sx of [-1, 1]) {
        // flame-ish zigzag decal
        for (let i = 0; i < 4; i++) add(b, g.cone, 0xff6b00, sx * 0.91, y + 0.3, 1.3 - i * 0.5, P / 2, 0, 0, 0.16, 0.6, 0.02);
        add(b, g.box, BLACK, sx * 0.6, y - 0.4, 0, 0, 0, 0, 0.12, 0.9, 3.0); // chassis rails
      }
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
        add(b, g.cyl, 0xffc83d, sx * 0.7, y - 0.55, sz * 1.45, 0, 0, sx * 0.6, 0.1, 0.9, 0.1); // springy struts
        add(b, g.torus, 0xffc83d, sx * 0.7, y - 0.55, sz * 1.45, 0, 0, sx * 0.6 + P / 2, 0.14, 0.14, 0.14);
      }
      add(b, g.box, CHROME, 0, y + 1.28, -0.2, 0, 0, 0, 1.7, 0.08, 0.1); // roof light bar
      add(b, g.box, CHROME, 0, y + 0.1, 2.05, 0, 0, 0, 1.9, 0.3, 0.2);
      add(b, g.box, BLACK, 0, y - 0.1, 0, 0, 0, 0, 1.2, 0.3, 3.2); // underbody
      lamps(l, g, 0.6, y + 0.35, 2.02, -1.62, 0.2);
      for (const sx of [-0.55, -0.18, 0.18, 0.55]) add(l, g.cyl, HEAD, sx, y + 1.36, -0.12, P / 2, 0, 0, 0.12, 0.12, 0.12); // roof spots
      return { body: b, lights: l, wheels: wheels4(1.0, 1.45, -1.45, 0.95, 0.8), seats: [{ x: 0.4, y: y + 0.4, z: -0.1 }, { x: -0.4, y: y + 0.4, z: -0.1 }] };
    }
  }
}

export function createCarMesh(model: CarModel, color: string, quality: Quality = "low"): CarMesh {
  const g = geos(quality);
  const spec = build(model, color, g);
  const root = new Group();
  root.name = `car:${model}`;
  const bodyRoll = new Group();
  root.add(bodyRoll);

  const bodyGeo = mergeGeometries(spec.body);
  const body = new Mesh(bodyGeo, toon(0xffffff, { vertexColors: true }));
  body.castShadow = true;
  body.receiveShadow = quality === "high";
  bodyRoll.add(body);

  const lightGeo = mergeGeometries(spec.lights);
  const lightMat = new MeshBasicMaterial({ color: 0xffffff, vertexColors: true, toneMapped: false });
  const lightsMesh = new Mesh(lightGeo, lightMat);
  bodyRoll.add(lightsMesh);

  const wg = wheelGeo(quality);
  const inst = new InstancedMesh(wg, toon(0xffffff, { vertexColors: true }), spec.wheels.length);
  inst.castShadow = true;
  inst.frustumCulled = false; // instance bounds don't follow the handles
  root.add(inst);
  const wheels: Object3D[] = [], frontWheels: Object3D[] = [];
  for (const w of spec.wheels) {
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

  return {
    root, wheels, frontWheels, wheelRadius: spec.wheels[0].r, bodyRoll, syncWheels, seats: spec.seats,
    setLights(on) { lightMat.color.setScalar(on ? 1 : 0.45); },
    dispose() { bodyGeo.dispose(); lightGeo.dispose(); lightMat.dispose(); inst.dispose(); },
  };
}
