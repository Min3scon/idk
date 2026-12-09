// GPS: shortest route along the road network. Every road is an axis-aligned centreline (shared/town.ts ROADS), so
// the graph is road ends + crossings (a side street that stops at a kerb counts as joining), and A* runs on it.

import { ROADS, type RoadSeg } from "../../shared/town";

export interface RoadGraph { x: number[]; z: number[]; adj: number[][]; edges: [number, number][] }
export interface Route { points: [number, number][]; length: number }

export function roadGraph(roads: RoadSeg[] = ROADS): RoadGraph {
  const g: RoadGraph = { x: [], z: [], adj: [], edges: [] };
  const ids = new Map<string, number>();
  const node = (x: number, z: number) => {
    const k = `${Math.round(x)},${Math.round(z)}`;
    let i = ids.get(k);
    if (i === undefined) {
      ids.set(k, (i = g.x.length));
      g.x.push(x); g.z.push(z); g.adj.push([]);
    }
    return i;
  };
  const horiz = (r: RoadSeg) => r.az === r.bz;
  for (const r of roads) {
    const h = horiz(r), lo = h ? Math.min(r.ax, r.bx) : Math.min(r.az, r.bz), hi = h ? Math.max(r.ax, r.bx) : Math.max(r.az, r.bz);
    const along = [lo, hi]; // positions along r (x for horizontal roads, z for vertical)
    for (const q of roads) {
      if (horiz(q) === h) continue;
      const tol = (r.width + q.width) / 2;
      const at = h ? q.ax : q.az; // where q's line crosses r
      const line = h ? r.az : r.ax; // r's line, must lie within q
      const qlo = h ? Math.min(q.az, q.bz) : Math.min(q.ax, q.bx), qhi = h ? Math.max(q.az, q.bz) : Math.max(q.ax, q.bx);
      if (at >= lo - tol && at <= hi + tol && line >= qlo - tol && line <= qhi + tol) along.push(at);
    }
    along.sort((a, b) => a - b);
    let prev = -1;
    for (const t of along) {
      const i = h ? node(t, r.az) : node(r.ax, t);
      if (prev >= 0 && prev !== i && !g.adj[prev].includes(i)) {
        g.adj[prev].push(i); g.adj[i].push(prev); g.edges.push([prev, i]);
      }
      prev = i;
    }
  }
  return g;
}

/** Nearest point on any road edge. Edges are axis-aligned, so clamping each axis gives the closest point. */
function snap(g: RoadGraph, x: number, z: number) {
  let best = { x: 0, z: 0, a: -1, b: -1, d: Infinity };
  for (const [a, b] of g.edges) {
    const px = Math.min(Math.max(x, Math.min(g.x[a], g.x[b])), Math.max(g.x[a], g.x[b]));
    const pz = Math.min(Math.max(z, Math.min(g.z[a], g.z[b])), Math.max(g.z[a], g.z[b]));
    const d = Math.hypot(px - x, pz - z);
    if (d < best.d) best = { x: px, z: pz, a, b, d };
  }
  return best.a < 0 ? null : best;
}

export function findRoute(g: RoadGraph, fx: number, fz: number, tx: number, tz: number): Route | null {
  const s = snap(g, fx, fz), e = snap(g, tx, tz);
  if (!s || !e) return null;
  if ((s.a === e.a && s.b === e.b) || (s.a === e.b && s.b === e.a))
    return { points: [[s.x, s.z], [e.x, e.z]], length: Math.hypot(e.x - s.x, e.z - s.z) };
  const n = g.x.length, S = n, E = n + 1;
  const X = (i: number) => (i === S ? s.x : i === E ? e.x : g.x[i]);
  const Z = (i: number) => (i === S ? s.z : i === E ? e.z : g.z[i]);
  const next = (i: number) => (i === S ? [s.a, s.b] : i === e.a || i === e.b ? [...g.adj[i], E] : g.adj[i]);
  const cost = new Float64Array(n + 2).fill(Infinity), prev = new Int32Array(n + 2).fill(-1), done = new Uint8Array(n + 2);
  const h = (i: number) => Math.hypot(X(i) - e.x, Z(i) - e.z);
  cost[S] = 0;
  // shortcut: linear-scan open list (a few hundred junctions, routed on demand); use a heap if the city grows 10x
  const open = [S];
  while (open.length) {
    let k = 0;
    for (let j = 1; j < open.length; j++) if (cost[open[j]] + h(open[j]) < cost[open[k]] + h(open[k])) k = j;
    const i = open[k];
    open[k] = open[open.length - 1];
    open.pop();
    if (i === E) break;
    if (done[i]) continue;
    done[i] = 1;
    for (const j of next(i)) {
      const c = cost[i] + Math.hypot(X(j) - X(i), Z(j) - Z(i));
      if (c < cost[j]) { cost[j] = c; prev[j] = i; open.push(j); }
    }
  }
  if (prev[E] < 0) return null;
  const points: [number, number][] = [];
  for (let i = E; i >= 0; i = prev[i]) {
    const p: [number, number] = [X(i), Z(i)];
    const last = points[points.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) points.push(p);
  }
  return { points: points.reverse(), length: Math.round(cost[E] * 1000) / 1000 };
}
