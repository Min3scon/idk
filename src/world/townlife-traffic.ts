// Traffic and parked cars. Moving traffic is simulated on the host (ADR 0011, shared/room/traffic.ts): sync() feeds
// each snapshot's cars into the slots here and they are drawn ~130 ms behind with interpolation, so every friend
// sees the same cars, indicators and honks. Until the first host snapshot (and offline) the old local drive() runs.
// Parked cars stay local (hashed from the road graph, the same on every screen) until a player takes one (car_promote).
// Far away (> NEAR) every car is one of two goofy instanced archetypes (4 draw calls for all of them); close up
// it borrows a pooled real car mesh (createCarMesh) of its model with brake/head lights. Parked cars sit at the
// kerb of the wide roads in spots hashed from the road graph, so friends see the same parked cars.
// Traffic lights on the big junctions run on the room clock, so everyone sees the same reds; cars stop for
// them, for people in the road and for each other, honk when stuck and floor it away from gunfire.
// update() allocates nothing once the near-mesh pool has warmed up.
import {
  BoxGeometry, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Quaternion, SphereGeometry, Vector3, Color,
} from "three";
import { AMBIENT_MODELS, carSpec, type CarModel } from "../../shared/cars";
import { townBlocked } from "../../shared/town";
import { createCarMesh, type CarLightState, type CarMesh, type Quality } from "../vehicles/models";
import { playHonk } from "../vehicles/sound";
import { flat } from "../assets/models";
import { glow, toon } from "./materials";
import { add, edgeLookup, merged, type Parts, type RoadGraph } from "./townlife-geo";
import { createTrack, pushSample, sampleAt } from "../npc/net/interp";
import type { TrafficInfo } from "../../shared/room/traffic";
import { soft } from "./soft";

const B = new BoxGeometry(1, 1, 1), S = new SphereGeometry(1, 12, 8), C = new CylinderGeometry(1, 1, 1, 14), CO = new ConeGeometry(1, 1, 10);

/** Archetype dimensions (metres). 0 = bubble hatch, 1 = boxy van. */
const ARCH = [
  { len: 3.8, wid: 1.8, wheels: [0.82, 1.2, 0.38] },
  { len: 4.6, wid: 2.0, wheels: [0.92, 1.55, 0.42] },
] as const;
/** Real models drawn up close for each archetype (by length). */
const MODELS: CarModel[][] = [AMBIENT_MODELS.filter((m) => carSpec(m)!.length <= 4.4), AMBIENT_MODELS.filter((m) => carSpec(m)!.length > 4.4)];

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

/** Traffic light pole with a two-sided head (one lamp faces each road axis). */
function poleGeo() {
  const p: Parts = [];
  add(p, C, 0x2a2838, 0, 2.1, 0, 0, 0, 0, 0.09, 4.2, 0.09);
  add(p, B, 0x2a2838, 0, 4.3, 0, 0, 0, 0, 0.55, 0.55, 0.55);
  return merged(p);
}

/** What the carjack system needs to know about an ambient car. */
export interface AmbientCar {
  readonly x: number; readonly z: number; readonly fx: number; readonly fz: number; readonly v: number;
  readonly model: CarModel; readonly color: string; readonly parked: boolean; readonly locked: boolean; readonly len: number; readonly wid: number;
  /** Host traffic id (car_promote tid), or -1 for a local car. */
  readonly tid: number;
}

export interface Traffic {
  group: Group;
  update(t: number, dt: number, vx: number, vz: number, blockers: Float32Array, nBlockers: number): void;
  /** Every visible car within r of (x, z) as a rigid body for a car sim (tag = index for knock). No allocation. */
  bodies(x: number, z: number, r: number, add: (tag: number, x: number, z: number, ry: number, vx: number, vz: number, mass: number, length: number, width: number) => void): void;
  /** A crash: car i takes impulse (jx, jz) kg·m/s at (px, pz): it slides and spins, sits dazed, then eases back into its lane. */
  knock(i: number, jx: number, jz: number, px: number, pz: number): void;
  /** Two circles per visible car within reach of (x, z). Fills and returns `out` (reused). */
  solids(x: number, z: number, r: number, out: { x: number; z: number; r: number }[]): void;
  /** Index of the closest visible car whose footprint is within `reach` of (x, z), or -1. */
  nearest(x: number, z: number, reach: number): number;
  car(i: number): AmbientCar;
  /** Stop car i where it is (being stolen); unhold lets it drive on (the theft was refused). */
  hold(i: number): void;
  unhold(i: number): void;
  /** Car i became a networked car: take it out of the ambient world (a parked spot stays empty). */
  release(i: number): void;
  /** Gunfire / explosion at (x, z): cars within r floor it for a few seconds and ignore red lights. */
  panic(x: number, z: number, r: number): void;
  setNight(on: boolean): void;
  /** A host snapshot's traffic: flat [id, x, z, ry, v, flags] per car; info = model + colour for new ids. */
  sync(serverTime: number, flat: readonly number[], info?: readonly TrafficInfo[]): void;
  /** Draw host cars at this server time (~130 ms behind). */
  renderAt: number;
  /** Host car id honked. */
  honk(id: number): void;
  /** Seconds on the room clock (traffic lights). Set by the game; defaults to the local clock. */
  clock: () => number;
}

interface Car extends AmbientCar {
  arch: 0 | 1; slot: number; sc: number;
  x: number; z: number; fx: number; fz: number; v: number; len: number; wid: number; model: CarModel; color: string; parked: boolean; locked: boolean;
  edge: number; dir: number; s: number; vmax: number;
  turning: boolean; tu: number; tLen: number; nEdge: number; nDir: number;
  p0x: number; p0z: number; c1x: number; c1z: number; c2x: number; c2z: number; p1x: number; p1z: number;
  pitch: number; spin: number; stuck: number; ghostUntil: number; hidden: boolean; phase: number;
  held: boolean; gone: boolean; spot: number; mesh: CarMesh | null; panicUntil: number; honkT: number; braking: boolean;
  tid: number; track: Float64Array; flags: number; seen: number;
  /** Crash state: > 0 sliding/dazed seconds, < 0 easing back to the lane, 0 driving. k0* = where the ease starts. */
  knockT: number; kvx: number; kvz: number; kw: number; k0x: number; k0z: number; k0fx: number; k0fz: number;
}

interface Spot { x: number; z: number; fx: number; fz: number; model: CarModel; color: string; locked: boolean; arch: 0 | 1 }

const HIDE = 100, RECYCLE = 140, NEAR = 45, PARK_R = 95, LIGHT_CYCLE = 20;
const GREEN = new Color(0x3dff6e), AMBER = new Color(0xffc23f), RED = new Color(0xff3040);
/** Deterministic 0..1 from integers (same on every client). */
const hash = (a: number, b: number, c: number) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v); };

export function createTraffic(graph: RoadGraph, count: number, rand: () => number, castShadow: boolean, home: { x: number; z: number }, quality: Quality = "low"): Traffic {
  const group = new Group(); group.name = "traffic";
  const { nodes, edges } = graph;
  const nearEdges = edgeLookup(graph);
  const n = edges.length ? count : 0;
  const nB = Math.floor(n / 3), nA = n - nB;

  // ---- parked spots: kerbside on wide roads (lane cars keep 0.8 m clear), hashed per edge
  const spots: Spot[] = [];
  edges.forEach((E, e) => {
    if (E.width < 16) return;
    const A = nodes[E.a], lo = A.trim + 7, hi = E.len - nodes[E.b].trim - 7, off = E.width / 2 - 1.25;
    for (let s = lo, k = 0; s < hi; s += 11, k++) for (const side of [1, -1]) {
      if (hash(e, k, side) > 0.2) continue;
      const arch: 0 | 1 = hash(e, k, side + 5) < 0.65 ? 0 : 1, list = MODELS[arch], model = list[Math.floor(hash(e, k, side + 9) * list.length)];
      const cols = carSpec(model)!.colors;
      spots.push({ x: A.x + E.dx * s - E.dz * off * side, z: A.z + E.dz * s + E.dx * off * side, fx: E.dx * side, fz: E.dz * side, model, color: cols[Math.floor(hash(e, k, side + 13) * cols.length)], locked: hash(e, k, side + 17) < 0.5, arch });
    }
  });
  const nP = spots.length ? (castShadow ? 24 : 14) : 0, nP0 = Math.ceil(nP * 0.65), nP1 = nP - nP0, N = n + nP;
  const spotOwner = new Int16Array(spots.length).fill(-1), spotGone = new Uint8Array(spots.length);

  const bodies = [new InstancedMesh(bodyGeo(0), toon(0xffffff, { vertexColors: true }), Math.max(1, nA + nP0)),
    new InstancedMesh(bodyGeo(1), toon(0xffffff, { vertexColors: true }), Math.max(1, nB + nP1))];
  const wheels = new InstancedMesh(wheelGeo(), toon(0xffffff, { vertexColors: true }), Math.max(1, N * 4));
  const lights = new InstancedMesh(lightsGeo(), glow(0xffffff, { vertexColors: true }), Math.max(1, N));
  bodies[0].count = nA + nP0; bodies[1].count = nB + nP1; wheels.count = N * 4; lights.count = N;
  for (const m of [...bodies, wheels, lights]) { m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = castShadow && m !== lights; group.add(m); }
  const col = new Color();
  const _zero = new Matrix4().makeScale(0, 0, 0);

  const cars: Car[] = [];
  let ia = 0, ib = 0;
  for (let i = 0; i < N; i++) {
    const parked = i >= n;
    const arch: 0 | 1 = parked ? (i - n < nP0 ? 0 : 1) : i % 3 === 2 && ib < nB ? 1 : ia < nA ? 0 : 1;
    const slot = arch === 0 ? ia++ : ib++;
    const sc = parked ? 1 : 0.92 + rand() * 0.16;
    const model = MODELS[arch][Math.floor(rand() * MODELS[arch].length)], cols = carSpec(model)!.colors, color = cols[Math.floor(rand() * cols.length)];
    bodies[arch].setColorAt(slot, col.set(color));
    cars.push({
      arch, slot, sc, len: ARCH[arch].len * sc, wid: ARCH[arch].wid * sc, edge: 0, dir: 0, s: 0, vmax: 6.5 + rand() * 4.5, v: 0,
      turning: false, tu: 0, tLen: 1, nEdge: 0, nDir: 0, p0x: 0, p0z: 0, c1x: 0, c1z: 0, c2x: 0, c2z: 0, p1x: 0, p1z: 0,
      x: parked ? 1e6 : 0, z: parked ? 1e6 : 0, fx: 0, fz: 1, pitch: 0, spin: 0, stuck: 0, ghostUntil: 0, hidden: false, phase: rand() * 10, knockT: 0, kvx: 0, kvz: 0, kw: 0, k0x: 0, k0z: 0, k0fx: 0, k0fz: 1,
      model, color, parked, locked: false, held: false, gone: false, spot: -1, mesh: null, panicUntil: 0, honkT: 0, braking: false,
      tid: -1, track: createTrack(), flags: 0, seen: 0,
    });
  }
  for (const b of bodies) if (b.instanceColor) b.instanceColor.needsUpdate = true;

  // ---- traffic lights: junctions of 3+ roads where a wide road meets
  const lightAt = new Int16Array(nodes.length).fill(-1);
  const lightNodes: number[] = [];
  nodes.forEach((nd, k) => { if (nd.edges.length >= 3 && nd.edges.some((e) => edges[e].width >= 16)) { lightAt[k] = lightNodes.length; lightNodes.push(k); } });
  // the Blender light (assets-src/prop/trafficlight.py, ticket A6): a mast arm to a head over each road; the lit lamps
  // move onto the red / amber / green lens when the stage changes (primitive pole + two lamps until it loads)
  const tl = flat("prop/trafficlight")?.toon, tlFar = flat("prop/trafficlight_lod")?.toon, per = tl ? 4 : 2;
  const poleMat = toon(0xffffff, { vertexColors: true });
  const poles = new InstancedMesh(tl ?? poleGeo(), poleMat, Math.max(1, lightNodes.length));
  const polesFar = tl && tlFar ? new InstancedMesh(tlFar, poleMat, Math.max(1, lightNodes.length)) : null;
  const lamps = new InstancedMesh(tl ? new SphereGeometry(1, 6, 4) : S, glow(0xffffff), Math.max(1, lightNodes.length * per));
  poles.count = lightNodes.length; lamps.count = lightNodes.length * per;
  const lm = new Matrix4(), lq = new Quaternion(), lv = new Vector3(), ls = new Vector3(0.1, 0.1, 0.1);
  const cornerOf = (k: number) => nodes[k].trim * 0.95 + 0.6;
  // there are ~330 light junctions: only those within TL_FAR are drawn, the full model within TL_NEAR, the far LOD beyond
  const TL_NEAR = soft.on ? 0 : quality === "high" ? 90 : 50, TL_FAR = soft.on ? 100 : quality === "high" ? 320 : 220;
  // software tier: cars drawn only within 60 m, full car meshes only within 14 m (the drive logic is the same)
  const hide = soft.on ? 60 : HIDE, near = soft.on ? 14 : NEAR;
  /** Lights near the viewer and their lit lamps for a stage: the east-west head (lenses +-x, 3.4 m towards -z from the pole)
   *  and the north-south one (lenses +-z, 3.4 m towards -x); red 5.25, amber 4.95, green 4.65 m up, 0.19 m out
   *  (assets-src/prop/trafficlight.py). Re-run 4x a second and when the stage changes. */
  function placeLights(st: number, vx: number, vz: number) {
    const ya = st === 0 ? 4.65 : st === 1 ? 4.95 : 5.25, yb = st === 2 ? 4.65 : st === 3 ? 4.95 : 5.25;
    const ca = st === 0 ? GREEN : st === 1 ? AMBER : RED, cb = st === 2 ? GREEN : st === 3 ? AMBER : RED;
    let a = 0, b = 0, l = 0;
    for (let j = 0; j < lightNodes.length; j++) {
      const k = lightNodes[j], o = cornerOf(k), x = nodes[k].x + o, z = nodes[k].z + o, d = Math.hypot(x - vx, z - vz);
      if (d > TL_FAR) continue;
      lm.makeTranslation(x, 0, z);
      if (d < TL_NEAR || !polesFar) poles.setMatrixAt(a++, lm); else polesFar.setMatrixAt(b++, lm);
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        lamps.setMatrixAt(l, lm.compose(lv.set(x + s * 0.19, ya, z - 3.4), lq, ls)); lamps.setColorAt(l++, ca);
        lamps.setMatrixAt(l, lm.compose(lv.set(x - 3.4, yb, z + s * 0.19), lq, ls)); lamps.setColorAt(l++, cb);
      }
    }
    poles.count = a; lamps.count = l;
    poles.instanceMatrix.needsUpdate = lamps.instanceMatrix.needsUpdate = true;
    if (lamps.instanceColor) lamps.instanceColor.needsUpdate = true;
    if (polesFar) { polesFar.count = b; polesFar.instanceMatrix.needsUpdate = true; }
  }
  if (tl) { poles.count = lamps.count = 0; poles.frustumCulled = lamps.frustumCulled = false; if (polesFar) polesFar.frustumCulled = false; }
  else {
    const sv = new Vector3(0.2, 0.2, 0.2);
    lightNodes.forEach((k, j) => {
      const nd = nodes[k], o = cornerOf(k);
      poles.setMatrixAt(j, lm.makeTranslation(nd.x + o, 0, nd.z + o));
      lamps.setMatrixAt(j * 2, lm.compose(lv.set(nd.x + o - 0.3, 4.3, nd.z + o), lq, sv)); // faces the east-west road
      lamps.setMatrixAt(j * 2 + 1, lm.compose(lv.set(nd.x + o, 4.3, nd.z + o - 0.3), lq, sv)); // faces north-south
    });
  }
  for (const m of [poles, lamps, polesFar]) if (m) { m.castShadow = castShadow && m === poles; group.add(m); }
  // indicators: two blinking amber lamps per car (front + back corner on the turning side), one draw call
  const blinkers = new InstancedMesh(B, glow(0xffa020), Math.max(1, N * 2));
  blinkers.instanceMatrix.setUsage(DynamicDrawUsage); blinkers.frustumCulled = false; group.add(blinkers);
  // host traffic: id -> slot, model/colour by id, the latest ids seen
  const slotOf = new Map<number, number>(), infoOf = new Map<number, TrafficInfo>();
  let remote = false, syncs = 0;
  const sp = { x: 0, z: 0, ry: 0 };
  let stage = -1;
  /** 0 = east-west green, 1 = east-west amber, 2 = north-south green, 3 = north-south amber. */
  const stageAt = (T: number) => { const u = ((T % LIGHT_CYCLE) + LIGHT_CYCLE) % LIGHT_CYCLE; return u < 8 ? 0 : u < 10 ? 1 : u < 18 ? 2 : 3; };

  // ---- real car meshes for the cars close by, pooled by model + colour
  const meshPool = new Map<string, CarMesh[]>();
  const lit: CarLightState = { head: false, brake: false };
  let night = false;
  function takeMesh(c: Car) {
    const key = c.model + c.color;
    const m = meshPool.get(key)?.pop() ?? createCarMesh(c.model, c.color, quality);
    if (!m.root.parent) group.add(m.root);
    m.root.visible = true;
    m.setDamage(0);
    c.mesh = m;
  }
  function dropMesh(c: Car) {
    if (!c.mesh) return;
    c.mesh.root.visible = false;
    const key = c.model + c.color;
    let l = meshPool.get(key);
    if (!l) meshPool.set(key, (l = []));
    l.push(c.mesh);
    c.mesh = null;
  }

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
      place(c, e, d, s); c.v = c.vmax * 0.6; c.stuck = 0; c.gone = false; c.held = false;
      return true;
    }
    return false;
  }
  for (let i = 0; i < n; i++) {
    const c = cars[i];
    c.x = c.z = 1e6;
    if (!spawn(c, home.x, home.z, 0, RECYCLE - 10, 40) && !spawn(c, home.x, home.z, 0, Infinity, 40)) { const e = pickEdge(0, 0, Infinity); place(c, e, 0, (sMin(e, 0) + sMax(e, 0)) / 2); }
  }

  /** Parked cars: fill spots near the viewer from the parked pool (matching archetype), free far ones. */
  function parkAround(vx: number, vz: number) {
    for (let i = n; i < N; i++) {
      const c = cars[i];
      if (c.spot >= 0 && (spotGone[c.spot] || Math.hypot(c.x - vx, c.z - vz) > PARK_R + 10)) { spotOwner[c.spot] = -1; c.spot = -1; c.x = c.z = 1e6; dropMesh(c); }
    }
    for (let k = 0; k < spots.length; k++) {
      const p = spots[k];
      if (spotOwner[k] >= 0 || spotGone[k] || Math.abs(p.x - vx) > PARK_R || Math.abs(p.z - vz) > PARK_R || Math.hypot(p.x - vx, p.z - vz) > PARK_R) continue;
      for (let i = n; i < N; i++) {
        const c = cars[i];
        if (c.spot >= 0 || c.arch !== p.arch) continue;
        if (c.model !== p.model || c.color !== p.color) { dropMesh(c); c.model = p.model; c.color = p.color; bodies[c.arch].setColorAt(c.slot, col.set(p.color)); bodies[c.arch].instanceColor!.needsUpdate = true; }
        c.spot = k; spotOwner[k] = i; c.x = p.x; c.z = p.z; c.fx = p.fx; c.fz = p.fz; c.locked = p.locked; c.v = 0; c.held = false; c.gone = false;
        break;
      }
    }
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
  const _q = new Quaternion(), _e = new Euler(0, 0, 0, "YXZ"), _p = new Vector3(), _s = new Vector3();
  let rr = 0, parkT = 0, now = 0;

  const api: Traffic = {
    group,
    clock: () => performance.now() / 1000,
    update(t: number, dt: number, vx: number, vz: number, blk: Float32Array, nBlk: number) {
      if (!N) return;
      dt = Math.min(dt, 0.1);
      now = t;
      if ((parkT -= dt) <= 0) { parkT = 0.25; parkAround(vx, vz); if (tl && stage >= 0) placeLights(stage, vx, vz); }
      // traffic lights: recolour only when the stage changes
      const st = stageAt(api.clock());
      if (st !== stage && lightNodes.length) {
        stage = st;
        if (tl) placeLights(st, vx, vz);
        else {
          for (let j = 0; j < lightNodes.length; j++) {
            lamps.setColorAt(j * 2, st === 0 ? GREEN : st === 1 ? AMBER : RED);
            lamps.setColorAt(j * 2 + 1, st === 2 ? GREEN : st === 3 ? AMBER : RED);
          }
          lamps.instanceColor!.needsUpdate = true;
        }
      }
      if (remote) follow(t);
      // recycle one far car per frame (they are all far beyond the fog wall at 95 m)
      else if (n) {
        const c = cars[rr = (rr + 1) % n];
        if (Math.hypot(c.x - vx, c.z - vz) > RECYCLE || c.gone) { dropMesh(c); spawn(c, vx, vz, HIDE + 4, RECYCLE - 6, 6); }
      }
      for (let i = 0; i < N; i++) {
        const c = cars[i];
        if (c.knockT !== 0 && !c.gone && !remote) knocked(c, dt);
        else if (!c.parked && !c.gone && !remote) drive(c, i, t, dt, vx, vz, blk, nBlk);
        draw(c, i, t, dt, vx, vz);
      }
      bodies[0].instanceMatrix.needsUpdate = true; bodies[1].instanceMatrix.needsUpdate = true;
      wheels.instanceMatrix.needsUpdate = true; lights.instanceMatrix.needsUpdate = true; blinkers.instanceMatrix.needsUpdate = true;
    },
    renderAt: 0,
    sync(serverTime, flat, info) {
      if (info) for (const f of info) infoOf.set(f.id, f);
      if (!remote) { remote = true; for (let i = 0; i < n; i++) { cars[i].gone = true; dropMesh(cars[i]); } } // the host drives now
      syncs++;
      for (let k = 0; k + 5 < flat.length; k += 6) {
        const id = flat[k];
        let i = slotOf.get(id) ?? -1;
        if (i < 0) {
          const f = infoOf.get(id);
          if (!f) continue;
          const model = f.model as CarModel, arch: 0 | 1 = MODELS[1].includes(model) ? 1 : 0;
          for (let j = 0; j < n; j++) if (cars[j].tid < 0 && (i < 0 || cars[j].arch === arch)) { i = j; if (cars[j].arch === arch) break; }
          if (i < 0) continue; // more host cars than slots: the furthest ones wait
          const c = cars[i];
          dropMesh(c);
          c.tid = id; c.model = model; c.color = f.color; c.gone = false; c.held = false; c.track.fill(0);
          bodies[c.arch].setColorAt(c.slot, col.set(f.color)); bodies[c.arch].instanceColor!.needsUpdate = true;
          slotOf.set(id, i);
        }
        const c = cars[i];
        pushSample(c.track, serverTime, flat[k + 1], flat[k + 2], flat[k + 3]);
        c.v = flat[k + 4]; c.flags = flat[k + 5]; c.seen = syncs;
      }
      // cars the host no longer sends me (out of view, stolen, gone) free their slot after a few snapshots
      for (const [id, i] of slotOf) if (syncs - cars[i].seen > 6) { const c = cars[i]; c.tid = -1; c.gone = true; dropMesh(c); slotOf.delete(id); }
    },
    honk(id) {
      const i = slotOf.get(id);
      if (i === undefined) return;
      const c = cars[i], d = Math.hypot(c.x - lastVX, c.z - lastVZ);
      if (d < 60) playHonk(c.model, 0.7 * (1 - d / 60));
    },
    solids(x, z, r, out) { used = 0; solids(x, z, r, out); },
    nearest(x, z, reach) {
      let best = -1, bd = reach;
      for (let i = 0; i < N; i++) {
        const c = cars[i];
        if (c.hidden || c.gone) continue;
        const dx = x - c.x, dz = z - c.z;
        if (Math.abs(dx) > reach + 6 || Math.abs(dz) > reach + 6) continue;
        const along = dx * c.fx + dz * c.fz, side = dx * c.fz - dz * c.fx;
        const d = Math.hypot(Math.max(0, Math.abs(along) - c.len / 2), Math.max(0, Math.abs(side) - c.wid / 2));
        if (d <= bd) { bd = d; best = i; }
      }
      return best;
    },
    car: (i) => cars[i],
    bodies(x, z, r, add) {
      for (let i = 0; i < N; i++) {
        const c = cars[i];
        if (c.hidden || c.gone) continue;
        const reach = r + c.len * 0.5;
        if (Math.abs(c.x - x) > reach || Math.abs(c.z - z) > reach) continue;
        const free = c.knockT > 0;
        add(i, c.x, c.z, Math.atan2(c.fx, c.fz), free ? c.kvx : c.fx * c.v, free ? c.kvz : c.fz * c.v, carSpec(c.model)!.mass, c.len, c.wid);
      }
    },
    knock(i, jx, jz, px, pz) {
      const c = cars[i];
      if (!c || c.gone) return;
      const m = carSpec(c.model)!.mass, I = (m * (c.len * c.len + c.wid * c.wid)) / 12;
      if (c.knockT <= 0) { // leave the lane, keeping its own motion; finish a turn on paper so the ease-back has a lane
        if (c.turning) { const x = c.x, z = c.z, fx = c.fx, fz = c.fz; place(c, c.nEdge, c.nDir, sMin(c.nEdge, c.nDir)); c.x = x; c.z = z; c.fx = fx; c.fz = fz; }
        c.kvx = c.fx * c.v; c.kvz = c.fz * c.v; c.kw = 0; c.v = 0;
      }
      c.kvx += jx / m; c.kvz += jz / m;
      c.kw += ((pz - c.z) * jx - (px - c.x) * jz) / I;
      c.knockT = 2; c.panicUntil = 0;
    },
    hold(i) { cars[i].held = true; },
    unhold(i) { cars[i].held = false; },
    release(i) {
      const c = cars[i];
      if (c.parked && c.spot >= 0) { spotGone[c.spot] = 1; spotOwner[c.spot] = -1; c.spot = -1; }
      c.gone = true; c.held = false; c.x = c.z = 1e6;
      if (c.tid >= 0) { slotOf.delete(c.tid); c.tid = -1; }
      dropMesh(c);
    },
    panic(x, z, r) {
      for (let i = 0; i < n; i++) { const c = cars[i]; if (!c.held && Math.hypot(c.x - x, c.z - z) < r) c.panicUntil = now + 6; }
    },
    setNight(on) { night = on; },
  };

  let lastVX = 0, lastVZ = 0;
  /** Host cars: position from the snapshot track; brake lights and indicators from the flags. */
  function follow(t: number) {
    for (let i = 0; i < n; i++) {
      const c = cars[i];
      if (c.tid < 0 || c.held) continue;
      const px = c.x, pz = c.z;
      sampleAt(c.track, api.renderAt, sp);
      c.x = sp.x; c.z = sp.z; c.fx = Math.sin(sp.ry); c.fz = Math.cos(sp.ry);
      c.braking = (c.flags & 1) !== 0;
      c.spin += Math.hypot(c.x - px, c.z - pz) / 0.4;
      c.phase = c.flags & 6 ? (Math.floor(t * 2.5) & 1) : 0; // reused as the blink state for host cars
    }
  }

  function drive(c: Car, i: number, t: number, dt: number, vx: number, vz: number, blk: Float32Array, nBlk: number) {
    // --- look ahead for cars, pedestrians and the player
    let free = 1e9;
    const panicking = t < c.panicUntil;
    if (t >= c.ghostUntil) {
      const rx = -c.fz, rz = c.fx, look = 14;
      for (let j = 0; j < N; j++) {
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
    let red = false;
    if (!c.turning) { // ease off before the junction; stop at its red light
      const left = sMax(c.edge, c.dir) - c.s;
      if (left < 10) target = Math.min(target, 4 + left * 0.6);
      if (left < 16 && lightAt[endNode(c.edge, c.dir)] >= 0 && !panicking) {
        const ew = Math.abs(c.fx) > Math.abs(c.fz);
        const go = ew ? stage === 0 || (stage === 1 && left < 4) : stage === 2 || (stage === 3 && left < 4);
        if (!go) { red = true; target = Math.min(target, Math.max(0, (left - 1.5) * 1.1)); }
      }
    }
    if (panicking) target = c.vmax * 1.8;
    if (free < 1e8) target = Math.min(target, Math.max(0, (free - 1.8) * 1.4));
    if (c.held) target = 0;
    const prevV = c.v;
    c.v = target > c.v ? Math.min(target, c.v + (panicking ? 7 : 3.2) * dt) : Math.max(target, c.v - (c.held ? 16 : 9) * dt);
    c.braking = c.v < prevV - 1e-4 || (c.v < 0.2 && target < 0.2);
    c.pitch += ((prevV - c.v) / Math.max(dt, 1e-4) * 0.012 - c.pitch) * Math.min(1, dt * 8); // nose dives when braking
    if (c.v < 0.15 && free < 3 && !c.held) {
      c.stuck += dt;
      // lean on the horn at whoever is in the way
      if ((c.honkT += dt) > 1.2) { c.honkT = -2 - rand() * 2; const d = Math.hypot(c.x - vx, c.z - vz); if (d < 40) playHonk(c.model, 0.6 * (1 - d / 40)); }
      if (c.stuck > 6) { c.ghostUntil = t + 2.5; c.stuck = 0; }
    } else { c.stuck = 0; if (!red) c.honkT = 0; }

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
  }

  /** Shoved by a crash: slide and spin on scrubbing tyres, sit dazed, then ease back onto the lane (parked cars stay put). */
  function knocked(c: Car, dt: number) {
    if (c.knockT > 0) {
      const ox = c.x, oz = c.z;
      c.x += c.kvx * dt; c.z += c.kvz * dt;
      if (townBlocked(c.x, c.z, c.wid * 0.5)) { c.x = ox; c.z = oz; c.kvx *= -0.2; c.kvz *= -0.2; }
      const a = Math.atan2(c.fx, c.fz) + c.kw * dt;
      c.fx = Math.sin(a); c.fz = Math.cos(a);
      const k = Math.exp(-2.5 * dt); c.kvx *= k; c.kvz *= k; c.kw *= Math.exp(-3 * dt);
      c.spin += (Math.hypot(c.kvx, c.kvz) * dt) / 0.4;
      if (Math.hypot(c.kvx, c.kvz) < 0.4 && Math.abs(c.kw) < 0.15 && (c.knockT -= dt) <= 0) {
        if (c.parked) { c.knockT = 0; return; }
        c.knockT = -1.5; c.k0x = c.x; c.k0z = c.z; c.k0fx = c.fx; c.k0fz = c.fz;
      }
      return;
    }
    c.knockT = Math.min(0, c.knockT + dt);
    const u = 1 + c.knockT / 1.5, e = u * u * (3 - 2 * u);
    lane(c.edge, c.dir, c.s);
    c.x = c.k0x + (lp.x - c.k0x) * e; c.z = c.k0z + (lp.z - c.k0z) * e;
    const fx = c.k0fx + (lp.fx - c.k0fx) * e, fz = c.k0fz + (lp.fz - c.k0fz) * e, l = Math.hypot(fx, fz) || 1;
    c.fx = fx / l; c.fz = fz / l;
  }

  function hideInstances(c: Car, i: number) {
    blinkers.setMatrixAt(i * 2, _zero); blinkers.setMatrixAt(i * 2 + 1, _zero);
    bodies[c.arch].setMatrixAt(c.slot, _zero); lights.setMatrixAt(i, _zero);
    for (let k = 0; k < 4; k++) wheels.setMatrixAt(i * 4 + k, _zero);
  }

  const _b = new Matrix4(), _bs = new Vector3(0.22, 0.16, 0.22);
  /** The amber corner lamps of a host car that's indicating (blinking), else hidden. */
  function blink(c: Car, i: number, ry: number) {
    const on = c.tid >= 0 && (c.flags & 6) !== 0 && (c.flags & 6) !== 6 && c.phase === 1;
    if (!on) { blinkers.setMatrixAt(i * 2, _zero); blinkers.setMatrixAt(i * 2 + 1, _zero); return; }
    const side = c.flags & 4 ? -1 : 1, cs = Math.cos(ry), sn = Math.sin(ry), lx = side * c.wid * 0.5;
    for (let k = 0; k < 2; k++) {
      const lz = (k === 0 ? 0.5 : -0.5) * c.len;
      blinkers.setMatrixAt(i * 2 + k, _b.compose(_p.set(c.x + lx * cs + lz * sn, 0.75, c.z - lx * sn + lz * cs), _q.identity(), _bs));
    }
  }

  function draw(c: Car, i: number, t: number, dt: number, vx: number, vz: number) {
    lastVX = vx; lastVZ = vz;
    const d = Math.hypot(c.x - vx, c.z - vz);
    if (c.gone || d > hide || (c.parked && c.spot < 0)) {
      if (!c.hidden) { hideInstances(c, i); dropMesh(c); c.hidden = true; }
      return;
    }
    c.hidden = false;
    if (c.mesh && d > near + 5) dropMesh(c);
    else if (!c.mesh && d < near) takeMesh(c);
    const bounce = c.parked ? 0 : Math.abs(Math.sin(t * 7 + c.phase)) * 0.05 * Math.min(1, c.v / 4) + 0.02;
    const ry = Math.atan2(c.fx, c.fz);
    blink(c, i, ry);
    if (c.mesh) {
      // close up: the real car, instanced stand-in hidden
      hideInstances(c, i);
      const m = c.mesh;
      m.root.position.set(c.x, bounce * 0.5, c.z);
      m.root.rotation.y = ry;
      m.bodyRoll.rotation.x = c.pitch;
      m.setWheelSpin(c.v, dt);
      lit.head = night && !c.parked; lit.brake = c.braking && !c.parked;
      m.setLights(lit);
      return;
    }
    _e.set(c.pitch, ry, c.parked ? 0 : Math.sin(t * 3.1 + c.phase) * 0.02 * Math.min(1, c.v / 3));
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

  function solids(x: number, z: number, r: number, out: { x: number; z: number; r: number }[]) {
    for (let i = 0; i < N; i++) {
      const c = cars[i];
      if (c.hidden || c.gone) continue;
      const reach = r + c.len * 0.5 + 1;
      if (Math.abs(c.x - x) > reach || Math.abs(c.z - z) > reach) continue;
      const h = c.len * 0.26, cr = c.wid * 0.5;
      out.push(pool(c.x + c.fx * h, c.z + c.fz * h, cr), pool(c.x - c.fx * h, c.z - c.fz * h, cr));
    }
  }
  // circle pool: solids() hands out pooled objects, reset each call by the caller via resetPool
  const circles = Array.from({ length: Math.max(2, N * 2) }, () => ({ x: 0, z: 0, r: 0 }));
  let used = 0;
  function pool(x: number, z: number, r: number) { const o = circles[used++ % circles.length]; o.x = x; o.z = z; o.r = r; return o; }

  return api;
}
