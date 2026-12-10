// GPS: shortest route along the road network: the city's axis-aligned streets (shared/town.ts ROADS) plus the
// highways out of town (shared/terrain.ts HIGHWAYS, short pieces at any angle). The graph is road ends + crossings
// (a side street that stops at a kerb counts as joining; a highway joins a street where its end lies on it), and A*
// runs on it.

import { HIGHWAYS } from "../../shared/terrain";
import { ROADS, type RoadSeg } from "../../shared/town";

export interface RoadGraph { x: number[]; z: number[]; adj: number[][]; edges: [number, number][] }
export interface Route { points: [number, number][]; length: number }

export function roadGraph(roads: RoadSeg[] = [...ROADS, ...HIGHWAYS]): RoadGraph {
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
  const axis = (r: RoadSeg) => r.az === r.bz || r.ax === r.bx;
  for (const r of roads) {
    if (!axis(r)) { // a highway piece: its two ends
      const a = node(r.ax, r.az), b = node(r.bx, r.bz);
      if (a !== b && !g.adj[a].includes(b)) { g.adj[a].push(b); g.adj[b].push(a); g.edges.push([a, b]); }
      continue;
    }
    const h = horiz(r), lo = h ? Math.min(r.ax, r.bx) : Math.min(r.az, r.bz), hi = h ? Math.max(r.ax, r.bx) : Math.max(r.az, r.bz);
    const along = [lo, hi]; // positions along r (x for horizontal roads, z for vertical)
    for (const q of roads) {
      if (!axis(q)) { // a highway joins r where one of its ends lies on r
        for (const [px, pz] of [[q.ax, q.az], [q.bx, q.bz]]) {
          const at = h ? px : pz, off = h ? pz - r.az : px - r.ax;
          if (Math.abs(off) <= r.width / 2 && at >= lo - 1 && at <= hi + 1) along.push(at);
        }
        continue;
      }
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

/** Nearest point on any road edge. */
function snap(g: RoadGraph, x: number, z: number) {
  let best = { x: 0, z: 0, a: -1, b: -1, d: Infinity };
  for (const [a, b] of g.edges) {
    const ax = g.x[a], az = g.z[a], dx = g.x[b] - ax, dz = g.z[b] - az, l2 = dx * dx + dz * dz;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(px - x, pz - z);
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

/** Nearest point of a polyline to (x, z): segment index and how far along it (0..1). */
function nearestOn(pts: readonly [number, number][], x: number, z: number): [number, number] {
  let best = Infinity, bi = 0, bt = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), ex = ax + dx * t - x, ez = az + dz * t - z;
    if (ex * ex + ez * ez < best) { best = ex * ex + ez * ez; bi = i; bt = t; }
  }
  return [bi, bt];
}

/** The point `ahead` metres down the route from the nearest point to (x, z): where the waypoint arrow aims. */
export function lookAhead(pts: readonly [number, number][], x: number, z: number, ahead: number): [number, number] {
  let [i, t] = nearestOn(pts, x, z);
  for (; i < pts.length - 1; i++, t = 0) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = Math.hypot(bx - ax, bz - az), left = len * (1 - t);
    if (ahead <= left) { const k = t + ahead / (len || 1); return [ax + (bx - ax) * k, az + (bz - az) * k]; }
    ahead -= left;
  }
  return [...pts[pts.length - 1]] as [number, number];
}

/** Metres left along the route from the nearest point to (x, z). */
export function routeLeft(pts: readonly [number, number][], x: number, z: number): number {
  const [i, t] = nearestOn(pts, x, z);
  let d = 0;
  for (let k = i; k < pts.length - 1; k++) d += Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]) * (k === i ? 1 - t : 1);
  return d;
}
