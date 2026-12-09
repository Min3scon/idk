// Ambient NPC traffic: goofy cars (googly-eye headlights) cruising the road graph. Client-side decoration only.
// 4 draw calls total: two body archetypes, one wheel InstancedMesh, one unlit "eyes + tail lights" InstancedMesh.
// update() allocates nothing; cars far from the viewer are hidden and recycled into the fogged ring around them.
import {
  BoxGeometry, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Quaternion, SphereGeometry, Vector3, Color,
} from "three";
import { glow, toon } from "./materials";
import { add, edgeLookup, merged, type Parts, type RoadGraph } from "./townlife-geo";

const B = new BoxGeometry(1, 1, 1), S = new SphereGeometry(1, 12, 8), C = new CylinderGeometry(1, 1, 1, 14), CO = new ConeGeometry(1, 1, 10);

/** Archetype dimensions (metres). 0 = bubble hatch, 1 = boxy van. */
const ARCH = [
  { len: 3.8, wid: 1.8, wheels: [0.82, 1.2, 0.38] },
  { len: 4.6, wid: 2.0, wheels: [0.92, 1.55, 0.42] },
] as const;

function bodyGeo(arch: 0 | 1) {
  const p: Parts = [], W = 0xffffff, D = 0x22202e, G = 0x9a9a9a;
  if (arch === 0) {
    add(p, B, W, 0, 0.62, 0, 0, 0, 0, 1.78, 0.56, 3.7);          // tub
    add(p, S, W, 0, 0.9, -0.15, 0, 0, 0, 0.86, 0.62, 1.35);       // bubble cabin
    add(p, S, D, 0, 1.0, -0.12, 0, 0, 0, 0.8, 0.42, 1.27);        // windows band
    add(p, S, W, 0, 1.14, -0.15, 0, 0, 0, 0.74, 0.36, 1.12);      // roof cap over the windows
    add(p, B, G, 0, 0.42, 1.88, 0, 0, 0, 1.7, 0.22, 0.14);        // bumpers
    add(p, B, G, 0, 0.42, -1.88, 0, 0, 0, 1.7, 0.22, 0.14);
    add(p, B, D, 0, 0.62, 1.86, 0, 0, 0, 0.7, 0.14, 0.04);        // grille smile
    add(p, C, G, 0.45, 1.62, -0.5, 0, 0, 0, 0.012, 0.5, 0.012);   // antenna
    add(p, S, 0xff4fa3, 0.45, 1.88, -0.5, 0, 0, 0, 0.07);          // antenna ball (pink, gets tinted: fine)
  } else {
    add(p, B, W, 0, 1.1, 0, 0, 0, 0, 1.98, 1.5, 4.5);             // box
    add(p, B, D, 0, 1.45, 0.25, 0, 0, 0, 2.02, 0.5, 3.4);         // side windows
    add(p, B, D, 0, 1.4, 2.26, -0.15, 0, 0, 1.7, 0.6, 0.04);      // windscreen
    add(p, B, G, 0, 0.45, 2.3, 0, 0, 0, 1.9, 0.24, 0.14);
    add(p, B, G, 0, 0.45, -2.3, 0, 0, 0, 1.9, 0.24, 0.14);
    add(p, B, G, 0, 1.92, -0.2, 0, 0, 0, 1.6, 0.06, 2.6);         // roof rack
    add(p, S, 0xffd23f, 0, 2.25, -0.4, 0, 0, 0, 0.42, 0.34, 0.5); // the rubber duck on the roof (tinted, still a duck)
    add(p, S, 0xffd23f, 0, 2.62, 0.0, 0, 0, 0, 0.24);
    add(p, CO, 0xff8c1a, 0, 2.6, 0.28, Math.PI / 2, 0, 0, 0.1, 0.2, 0.06);
  }
  return merged(p);
}

function wheelGeo() {
  const p: Parts = [];
  add(p, C, 0x1a1a1a, 0, 0, 0, 0, 0, Math.PI / 2, 1, 0.3, 1);
  add(p, C, 0xd8d8d8, 0, 0, 0, 0, 0, Math.PI / 2, 0.45, 0.32, 0.45);
  add(p, B, 0x888888, 0, 0, 0, 0, 0, 0, 0.33, 0.12, 0.7);            // spoke, so spinning reads
  return merged(p);
}

/** Unlit googly-eye headlights + red tail lights, laid out for archetype 0 (archetype 1 gets a scale). */
function lightsGeo() {
  const p: Parts = [];
  for (const s of [-1, 1]) {
    add(p, S, 0xfffbe0, s * 0.5, 0.95, 1.72, 0, 0, 0, 0.26);
    add(p, S, 0x111111, s * 0.5 + s * 0.06, 0.9, 1.95, 0, 0, 0, 0.1);
    add(p, B, 0xff2030, s * 0.7, 0.72, -1.88, 0, 0, 0, 0.3, 0.14, 0.06);
  }
  return merged(p);
}

export interface Traffic {
  group: Group;
  update(t: number, dt: number, vx: number, vz: number, blockers: Float32Array, nBlockers: number): void;
  /** Two circles per visible car within reach of (x, z). Fills and returns `out` (reused). */
  solids(x: number, z: number, r: number, out: { x: number; z: number; r: number }[]): void;
}

interface Car {
  arch: 0 | 1; slot: number; len: number; wid: number; sc: number;
  edge: number; dir: number; s: number; vmax: number; v: number;
  turning: boolean; tu: number; tLen: number; nEdge: number; nDir: number;
  p0x: number; p0z: number; c1x: number; c1z: number; c2x: number; c2z: number; p1x: number; p1z: number;
  x: number; z: number; fx: number; fz: number; pitch: number; spin: number; stuck: number; ghostUntil: number; hidden: boolean; phase: number;
}

const HIDE = 100, RECYCLE = 140;

export function createTraffic(graph: RoadGraph, count: number, rand: () => number, castShadow: boolean, home: { x: number; z: number }): Traffic {
  const group = new Group(); group.name = "traffic";
  const { nodes, edges } = graph;
  const nearEdges = edgeLookup(graph);
  const n = edges.length ? count : 0;
  const nB = Math.floor(n / 3), nA = n - nB;
  const bodies = [new InstancedMesh(bodyGeo(0), toon(0xffffff, { vertexColors: true }), Math.max(1, nA)),
    new InstancedMesh(bodyGeo(1), toon(0xffffff, { vertexColors: true }), Math.max(1, nB))];
  const wheels = new InstancedMesh(wheelGeo(), toon(0xffffff, { vertexColors: true }), Math.max(1, n * 4));
  const lights = new InstancedMesh(lightsGeo(), glow(0xffffff, { vertexColors: true }), Math.max(1, n));
  bodies[0].count = nA; bodies[1].count = nB; wheels.count = n * 4; lights.count = n;
  for (const m of [...bodies, wheels, lights]) { m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = castShadow && m !== lights; group.add(m); }
  const paint = [0xff6b6b, 0x5ad1ff, 0xffc83d, 0x7ef0c8, 0xff8fb8, 0x9b6bff, 0xffffff, 0xff8c1a, 0xb6f59a, 0xd8c7a3];
  const col = new Color();

  const cars: Car[] = [];
  let ia = 0, ib = 0;
  for (let i = 0; i < n; i++) {
    const arch: 0 | 1 = i % 3 === 2 && ib < nB ? 1 : ia < nA ? 0 : 1;
    const slot = arch === 0 ? ia++ : ib++;
    const sc = 0.92 + rand() * 0.16;
    bodies[arch].setColorAt(slot, col.setHex(paint[Math.floor(rand() * paint.length)]));
    cars.push({
      arch, slot, sc, len: ARCH[arch].len * sc, wid: ARCH[arch].wid * sc, edge: 0, dir: 0, s: 0, vmax: 6.5 + rand() * 4.5, v: 0,
      turning: false, tu: 0, tLen: 1, nEdge: 0, nDir: 0, p0x: 0, p0z: 0, c1x: 0, c1z: 0, c2x: 0, c2z: 0, p1x: 0, p1z: 0,
      x: 0, z: 0, fx: 0, fz: 1, pitch: 0, spin: 0, stuck: 0, ghostUntil: 0, hidden: false, phase: rand() * 10,
    });
  }
  for (const b of bodies) if (b.instanceColor) b.instanceColor.needsUpdate = true;

  // ---- lane helpers (no allocation: write into `lp`)
  const lp = { x: 0, z: 0, fx: 0, fz: 0 };
  const startNode = (e: number, d: number) => (d === 0 ? edges[e].a : edges[e].b);
  const endNode = (e: number, d: number) => (d === 0 ? edges[e].b : edges[e].a);
  const sMin = (e: number, d: number) => nodes[startNode(e, d)].trim;
  const sMax = (e: number, d: number) => edges[e].len - nodes[endNode(e, d)].trim;
  function lane(e: number, d: number, s: number) {
    const E = edges[e], A = nodes[startNode(e, d)], sg = d === 0 ? 1 : -1;
    lp.fx = E.dx * sg; lp.fz = E.dz * sg;
    const off = E.width * 0.25;
    lp.x = A.x + lp.fx * s - lp.fz * off; lp.z = A.z + lp.fz * s + lp.fx * off;
  }
  function place(c: Car, e: number, d: number, s: number) {
    c.edge = e; c.dir = d; c.s = s; c.turning = false;
    lane(e, d, s); c.x = lp.x; c.z = lp.z; c.fx = lp.fx; c.fz = lp.fz;
  }
  /** Random edge (length-weighted) among those passing within `reach` of (vx, vz). No allocation: two passes. */
  function pickEdge(vx: number, vz: number, reach: number): number {
    const cand = nearEdges(vx, vz, reach);
    let total = 0;
    for (let i = 0; i < cand.length; i++) if (edgeDist(cand[i], vx, vz) <= reach) total += edges[cand[i]].len;
    if (total <= 0) return -1;
    let r = rand() * total;
    for (let i = 0; i < cand.length; i++) if (edgeDist(cand[i], vx, vz) <= reach) { r -= edges[cand[i]].len; if (r <= 0) return cand[i]; }
    return -1;
  }
  function edgeDist(e: number, x: number, z: number) {
    const E = edges[e], A = nodes[E.a];
    const t = Math.max(0, Math.min(E.len, (x - A.x) * E.dx + (z - A.z) * E.dz));
    return Math.hypot(x - (A.x + E.dx * t), z - (A.z + E.dz * t));
  }
  function clearOf(x: number, z: number, self: Car, d: number) {
    for (const o of cars) if (o !== self && Math.abs(o.x - x) < d && Math.abs(o.z - z) < d && Math.hypot(o.x - x, o.z - z) < d) return false;
    return true;
  }
  /** Put a car somewhere on a lane, optionally inside a distance band around (vx, vz). */
  function spawn(c: Car, vx: number, vz: number, dMin: number, dMax: number, tries: number) {
    for (let k = 0; k < tries; k++) {
      const e = pickEdge(vx, vz, dMax);
      if (e < 0) return false;
      const d = rand() < 0.5 ? 0 : 1, lo = sMin(e, d), hi = sMax(e, d);
      if (hi - lo < 1) continue;
      const s = lo + rand() * (hi - lo);
      lane(e, d, s);
      const dv = Math.hypot(lp.x - vx, lp.z - vz);
      if (dv < dMin || dv > dMax || !clearOf(lp.x, lp.z, c, 9)) continue;
      place(c, e, d, s); c.v = c.vmax * 0.6; c.stuck = 0;
      return true;
    }
    return false;
  }
  for (const c of cars) {
    c.x = c.z = 1e6;
    if (!spawn(c, home.x, home.z, 0, RECYCLE - 10, 40) && !spawn(c, home.x, home.z, 0, Infinity, 40)) { const e = pickEdge(0, 0, Infinity); place(c, e, 0, (sMin(e, 0) + sMax(e, 0)) / 2); }
  }

  /** At the end of a lane: choose where to go and build a Bezier turn from here to the next lane's start. */
  function beginTurn(c: Car) {
    const node = nodes[endNode(c.edge, c.dir)], opts = node.edges;
    let ne = c.edge;
    if (opts.length > 1) {
      // weighted pick: going straight is likelier, never U-turn when there's a choice
      let best = -1, bestScore = -Infinity;
      for (const e of opts) {
        if (e === c.edge) continue;
        const E = edges[e], sg = E.a === endNode(c.edge, c.dir) ? 1 : -1;
        const straight = E.dx * sg * c.fx + E.dz * sg * c.fz;
        const score = rand() + straight * 0.35;
        if (score > bestScore) { bestScore = score; best = e; }
      }
      ne = best;
    }
    const nd = edges[ne].a === endNode(c.edge, c.dir) ? 0 : 1;
    lane(ne, nd, sMin(ne, nd));
    c.p0x = c.x; c.p0z = c.z; c.p1x = lp.x; c.p1z = lp.z;
    const dist = Math.hypot(c.p1x - c.p0x, c.p1z - c.p0z), k = Math.max(1.6, dist * 0.5);
    c.c1x = c.p0x + c.fx * k; c.c1z = c.p0z + c.fz * k; c.c2x = c.p1x - lp.fx * k; c.c2z = c.p1z - lp.fz * k;
    c.tLen = Math.max(0.5, (dist + Math.hypot(c.c1x - c.p0x, c.c1z - c.p0z) + Math.hypot(c.c2x - c.c1x, c.c2z - c.c1z) + Math.hypot(c.p1x - c.c2x, c.p1z - c.c2z)) / 2);
    c.tu = 0; c.turning = true; c.nEdge = ne; c.nDir = nd;
  }

  const _m = new Matrix4(), _w = new Matrix4(), _wl = new Matrix4(), _vanScale = new Matrix4().makeScale(ARCH[1].wid / ARCH[0].wid, 1.25, ARCH[1].len / ARCH[0].len);
  const _q = new Quaternion(), _e = new Euler(0, 0, 0, "YXZ"), _p = new Vector3(), _s = new Vector3(), _zero = new Matrix4().makeScale(0, 0, 0);
  let rr = 0;

  function update(t: number, dt: number, vx: number, vz: number, blk: Float32Array, nBlk: number) {
    if (!n) return;
    dt = Math.min(dt, 0.1);
    // recycle one far car per frame (they are all far beyond the fog wall at 95 m)
    {
      const c = cars[rr = (rr + 1) % n];
      if (Math.hypot(c.x - vx, c.z - vz) > RECYCLE) spawn(c, vx, vz, HIDE + 4, RECYCLE - 6, 6);
    }
    for (let i = 0; i < n; i++) {
      const c = cars[i];
      // --- look ahead for cars, pedestrians and the player
      let free = 1e9;
      if (t >= c.ghostUntil) {
        const rx = -c.fz, rz = c.fx, look = 14;
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          const o = cars[j], dx = o.x - c.x, dz = o.z - c.z;
          if (dx > look || dx < -look || dz > look || dz < -look) continue;
          const al = dx * c.fx + dz * c.fz;
          if (al <= 0) continue;
          const lat = dx * rx + dz * rz;
          if (lat > 1.7 || lat < -1.7) continue;
          // ignore oncoming cars that are merely passing us
          if (o.fx * c.fx + o.fz * c.fz < -0.5 && (lat > 0.9 || lat < -0.9)) continue;
          const g = al - (c.len + o.len) * 0.5;
          if (g < free) free = g;
        }
        for (let j = 0; j <= nBlk; j++) {
          const bx = j === nBlk ? vx : blk[j * 2], bz = j === nBlk ? vz : blk[j * 2 + 1];
          const dx = bx - c.x, dz = bz - c.z;
          if (dx > look || dx < -look || dz > look || dz < -look) continue;
          const al = dx * c.fx + dz * c.fz;
          if (al <= 0) continue;
          const lat = dx * rx + dz * rz;
          if (lat > 1.5 || lat < -1.5) continue;
          const g = al - c.len * 0.5 - 0.6;
          if (g < free) free = g;
        }
      }
      let target = c.turning ? Math.max(3.5, c.vmax * 0.45) : c.vmax;
      if (!c.turning) { // ease off before the junction
        const left = sMax(c.edge, c.dir) - c.s;
        if (left < 10) target = Math.min(target, 4 + left * 0.6);
      }
      if (free < 1e8) target = Math.min(target, Math.max(0, (free - 1.8) * 1.4));
      const prevV = c.v;
      c.v = target > c.v ? Math.min(target, c.v + 3.2 * dt) : Math.max(target, c.v - 9 * dt);
      c.pitch += ((prevV - c.v) / Math.max(dt, 1e-4) * 0.012 - c.pitch) * Math.min(1, dt * 8); // nose dives when braking
      if (c.v < 0.15 && free < 3) { c.stuck += dt; if (c.stuck > 6) { c.ghostUntil = t + 2.5; c.stuck = 0; } } else c.stuck = 0;

      // --- advance
      let step = c.v * dt;
      c.spin += step / 0.4;
      if (!c.turning) {
        c.s += step;
        const hi = sMax(c.edge, c.dir);
        if (c.s >= hi) { step = c.s - hi; c.s = hi; lane(c.edge, c.dir, hi); c.x = lp.x; c.z = lp.z; beginTurn(c); } else { lane(c.edge, c.dir, c.s); c.x = lp.x; c.z = lp.z; c.fx = lp.fx; c.fz = lp.fz; step = 0; }
      }
      if (c.turning && step > 0) {
        c.tu += step / c.tLen;
        if (c.tu >= 1) place(c, c.nEdge, c.nDir, sMin(c.nEdge, c.nDir) + (c.tu - 1) * c.tLen);
        else {
          const u = c.tu, a = (1 - u) * (1 - u) * (1 - u), b = 3 * (1 - u) * (1 - u) * u, cc = 3 * (1 - u) * u * u, d = u * u * u;
          const x = a * c.p0x + b * c.c1x + cc * c.c2x + d * c.p1x, z = a * c.p0z + b * c.c1z + cc * c.c2z + d * c.p1z;
          const hx = x - c.x, hz = z - c.z, hl = Math.hypot(hx, hz);
          if (hl > 1e-4) { c.fx = hx / hl; c.fz = hz / hl; }
          c.x = x; c.z = z;
        }
      }

      // --- draw
      const hidden = Math.hypot(c.x - vx, c.z - vz) > HIDE;
      if (hidden) {
        if (!c.hidden) {
          bodies[c.arch].setMatrixAt(c.slot, _zero); lights.setMatrixAt(i, _zero);
          for (let k = 0; k < 4; k++) wheels.setMatrixAt(i * 4 + k, _zero);
          c.hidden = true;
        }
        continue;
      }
      c.hidden = false;
      const bounce = Math.abs(Math.sin(t * 7 + c.phase)) * 0.05 * Math.min(1, c.v / 4) + 0.02;
      _e.set(c.pitch, Math.atan2(c.fx, c.fz), Math.sin(t * 3.1 + c.phase) * 0.02 * Math.min(1, c.v / 3));
      _m.compose(_p.set(c.x, bounce, c.z), _q.setFromEuler(_e), _s.set(c.sc, c.sc, c.sc));
      bodies[c.arch].setMatrixAt(c.slot, _m);
      if (c.arch === 1) { _w.multiplyMatrices(_m, _vanScale); lights.setMatrixAt(i, _w); } else lights.setMatrixAt(i, _m);
      const [wx, wz, wr] = ARCH[c.arch].wheels;
      for (let k = 0; k < 4; k++) {
        _wl.makeRotationX(c.spin);
        _wl.scale(_s.set(wr, wr, wr));
        _wl.setPosition((k & 1 ? 1 : -1) * wx, wr - bounce, (k & 2 ? 1 : -1) * wz);
        _w.multiplyMatrices(_m, _wl);
        wheels.setMatrixAt(i * 4 + k, _w);
      }
    }
    bodies[0].instanceMatrix.needsUpdate = true; bodies[1].instanceMatrix.needsUpdate = true;
    wheels.instanceMatrix.needsUpdate = true; lights.instanceMatrix.needsUpdate = true;
  }

  function solids(x: number, z: number, r: number, out: { x: number; z: number; r: number }[]) {
    for (let i = 0; i < n; i++) {
      const c = cars[i];
      if (c.hidden) continue;
      const reach = r + c.len * 0.5 + 1;
      if (Math.abs(c.x - x) > reach || Math.abs(c.z - z) > reach) continue;
      const h = c.len * 0.26, cr = c.wid * 0.5;
      out.push(pool(c.x + c.fx * h, c.z + c.fz * h, cr), pool(c.x - c.fx * h, c.z - c.fz * h, cr));
    }
  }
  // circle pool: solids() hands out pooled objects, reset each call by the caller via resetPool
  const circles = Array.from({ length: Math.max(2, n * 2) }, () => ({ x: 0, z: 0, r: 0 }));
  let used = 0;
  function pool(x: number, z: number, r: number) { const o = circles[used++ % circles.length]; o.x = x; o.z = z; o.r = r; return o; }

  return {
    group, update,
    solids(x, z, r, out) { used = 0; solids(x, z, r, out); },
  };
}
