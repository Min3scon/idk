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

export interface Road { ax: number; az: number; bx: number; bz: number; width: number }
export interface GNode { x: number; z: number; edges: number[]; /** Distance from the node centre to where lanes start (junction box half-size). */ trim: number }
export interface GEdge { a: number; b: number; len: number; dx: number; dz: number; width: number }
export interface RoadGraph { nodes: GNode[]; edges: GEdge[]; totalLen: number }

/** Split road centre lines at every crossing / T-junction and weld nearby endpoints into shared nodes. */
/** Spatial lookup of graph edges on a 64 m grid: `near(x, z, r)` gives the edges whose bounding box comes within about
 *  r of (x, z) (a superset; callers still test the exact distance). Returns a SHARED array, no allocation per call. */
export function edgeLookup(g: RoadGraph, cell = 64): (x: number, z: number, r: number) => number[] {
  const cells = new Map<number, number[]>(), key = (gx: number, gz: number) => (gx + 4096) * 8192 + gz + 4096;
  g.edges.forEach((E, e) => {
    const A = g.nodes[E.a], B = g.nodes[E.b];
    for (let gx = Math.floor(Math.min(A.x, B.x) / cell); gx <= Math.floor(Math.max(A.x, B.x) / cell); gx++)
      for (let gz = Math.floor(Math.min(A.z, B.z) / cell); gz <= Math.floor(Math.max(A.z, B.z) / cell); gz++) {
        const k = key(gx, gz); let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(e);
      }
  });
  const out: number[] = [], stamp = new Uint32Array(g.edges.length);
  let gen = 0;
  return (x, z, r) => {
    out.length = 0;
    if (r === Infinity) { for (let e = 0; e < g.edges.length; e++) out.push(e); return out; }
    gen = (gen + 1) >>> 0; if (gen === 0) { stamp.fill(0); gen = 1; }
    for (let gx = Math.floor((x - r) / cell); gx <= Math.floor((x + r) / cell); gx++)
      for (let gz = Math.floor((z - r) / cell); gz <= Math.floor((z + r) / cell); gz++) {
        const l = cells.get(key(gx, gz)); if (!l) continue;
        for (let i = 0; i < l.length; i++) if (stamp[l[i]] !== gen) { stamp[l[i]] = gen; out.push(l[i]); }
      }
    return out;
  };
}

export function buildRoadGraph(roads: readonly Road[]): RoadGraph {
  const nodes: GNode[] = [], edges: GEdge[] = [];
  const nodeAt = (x: number, z: number) => {
    for (let i = 0; i < nodes.length; i++) if (Math.hypot(nodes[i].x - x, nodes[i].z - z) < 1.5) return i;
    nodes.push({ x, z, edges: [], trim: 0 });
    return nodes.length - 1;
  };
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i], ex = r.bx - r.ax, ez = r.bz - r.az, len = Math.hypot(ex, ez);
    if (len < 0.5) continue;
    const ts: number[] = [0, 1];
    for (let j = 0; j < roads.length; j++) {
      if (j === i) continue;
      const o = roads[j], fx = o.bx - o.ax, fz = o.bz - o.az;
      const den = ex * fz - ez * fx;
      if (Math.abs(den) < 1e-6) continue;
      const t = ((o.ax - r.ax) * fz - (o.az - r.az) * fx) / den, u = ((o.ax - r.ax) * ez - (o.az - r.az) * ex) / den;
      const tolT = 1 / len, tolU = 1 / Math.max(0.5, Math.hypot(fx, fz));
      if (t >= -tolT && t <= 1 + tolT && u >= -tolU && u <= 1 + tolU) ts.push(Math.min(1, Math.max(0, t)));
    }
    ts.sort((a, b) => a - b);
    let prev = nodeAt(r.ax, r.az);
    for (let k = 1; k < ts.length; k++) {
      if ((ts[k] - ts[k - 1]) * len < 1.5) continue;
      const n = nodeAt(r.ax + ex * ts[k], r.az + ez * ts[k]);
      if (n === prev) continue;
      const A = nodes[prev], B = nodes[n], el = Math.hypot(B.x - A.x, B.z - A.z);
      if (!edges.some((e) => (e.a === prev && e.b === n) || (e.a === n && e.b === prev))) {
        edges.push({ a: prev, b: n, len: el, dx: (B.x - A.x) / el, dz: (B.z - A.z) / el, width: r.width });
        A.edges.push(edges.length - 1); B.edges.push(edges.length - 1);
      }
      prev = n;
    }
  }
  for (const n of nodes) {
    let w = 0; for (const e of n.edges) w = Math.max(w, edges[e].width);
    n.trim = n.edges.length >= 2 ? w * 0.55 : 0;
  }
  // keep junction trims from eating short edges
  for (const e of edges) {
    const A = nodes[e.a], B = nodes[e.b];
    if (A.trim + B.trim > e.len * 0.8) { const k = (e.len * 0.8) / (A.trim + B.trim); A.trim *= k; B.trim *= k; }
  }
  let totalLen = 0; for (const e of edges) totalLen += e.len;
  return { nodes, edges, totalLen };
}

/** Distance from (x, z) to the nearest road's tarmac edge (negative = on the road). */
export function roadClearance(roads: readonly Road[], x: number, z: number): number {
  let best = Infinity;
  for (const r of roads) {
    const ex = r.bx - r.ax, ez = r.bz - r.az, l2 = ex * ex + ez * ez || 1;
    const t = Math.max(0, Math.min(1, ((x - r.ax) * ex + (z - r.az) * ez) / l2));
    const d = Math.hypot(x - (r.ax + ex * t), z - (r.az + ez * t)) - r.width / 2;
    if (d < best) best = d;
  }
  return best;
}
