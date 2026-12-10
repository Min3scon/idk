// Small shared helpers for the town-life modules: vertex-coloured part merging, a seeded RNG and a
// road graph built from shared/town.ts ROADS (centre lines split at every crossing).
import { BufferAttribute, BufferGeometry, Color, Euler, Matrix4, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Parts = BufferGeometry[];
const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _p = new Vector3(), _c = new Color(), _e = new Euler();

/** Add a coloured, transformed, non-indexed copy of `geo` (no uv) to `parts`. */
export function add(parts: Parts, geo: BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute("uv");
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  const n = g.getAttribute("position").count, col = new Float32Array(n * 3);
  _c.setHex(color).convertSRGBToLinear();
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute("color", new BufferAttribute(col, 3));
  parts.push(g);
}
export const merged = (parts: Parts) => mergeGeometries(parts)!;

/** Same as add() but rotated by `yaw` around a pivot (px, pz) after the local transform: handy for props placed at an angle. */
export function addAt(parts: Parts, geo: BufferGeometry, color: number, px: number, pz: number, yaw: number,
  x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  add(parts, geo, color, px + x * c + z * s, y, pz - x * s + z * c, rx, ry + yaw, rz, sx, sy, sz);
}

/** mulberry32: small, fast, deterministic. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cycle through lines in order so repeats feel deliberate. */
export function lines(list: string[]) { let i = 0; return () => list[i++ % list.length]; }

export { buildRoadGraph, edgeLookup, roadClearance, type GEdge, type GNode, type Road, type RoadGraph } from "../../shared/roadgraph";
