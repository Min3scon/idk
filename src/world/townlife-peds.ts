// Townsfolk: waddling low-poly pedestrians on the sidewalks (crossing at junctions), chatty idle groups and a
// handful of special characters (luck preacher, "genuine" watch seller, mime, a dog walking its human, a pigeon
// gang, plus the hot-dog vendor and the busker that stand at their gags).
// 5 draw calls: body / head / hat InstancedMeshes shared by everyone, one for pigeons, one for the dog.
// Only people near the viewer are animated; far wanderers are hidden and recycled into the fog ring.
import { BoxGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Quaternion, SphereGeometry, Vector3 } from "three";
import { PALETTE as P, toon } from "./materials";
import { flat, type ModelName } from "../assets/models";
import { add, edgeLookup, merged, roadClearance, type Parts, type Road, type RoadGraph } from "./townlife-geo";

const B = new BoxGeometry(1, 1, 1), S = new SphereGeometry(1, 10, 8), C = new CylinderGeometry(1, 1, 1, 10), CO = new ConeGeometry(1, 1, 8);

export type SpecialKind = "preacher" | "watches" | "mime" | "dog" | "pigeons" | "vendor" | "busker";
export interface Spot { x: number; z: number; ry: number }

export interface Peds {
  group: Group;
  update(t: number, dt: number, vx: number, vz: number): void;
  /** Positions of visible people (x, z pairs) for traffic to stop for. */
  blockers: Float32Array;
  nBlockers(): number;
  /** Nearest special character to (x, z) within `range`, or null. Writes position into `at`. */
  nearestSpecial(x: number, z: number, range: number, at: { x: number; y: number; z: number }): SpecialKind | null;
  /** Nearest visible ordinary person within range, or -1. Writes position, yaw and colours into `at`. */
  nearestPed(x: number, z: number, range: number, at: PedInfo): number;
  /** Every visible person (not the pigeons) within r of (x, z) on each axis: add(x, z) (walking into them, the camera). */
  near(x: number, z: number, r: number, add: (x: number, z: number) => void): void;
  /** Hide person i for good (they became a networked NPC); a far walker comes back as someone new when recycled. */
  hidePed(i: number): void;
  /** Danger at (x, z): walkers within r turn and run away from it, people standing about cower. */
  panic(x: number, z: number, r: number): void;
}
export interface PedInfo { x: number; z: number; ry: number; shirt: number; hat: number }

function bodyGeo() {
  const p: Parts = [];
  add(p, S, 0xffffff, 0, 0.62, 0, 0, 0, 0, 0.36, 0.44, 0.3);                  // pear-shaped torso
  add(p, S, 0xffffff, 0, 0.42, 0, 0, 0, 0, 0.4, 0.3, 0.34);
  for (const s of [-1, 1]) {
    add(p, S, 0x3a2a20, s * 0.15, 0.06, 0.05, 0, 0, 0, 0.12, 0.07, 0.18);     // shoes (dark, stays dark when tinted)
    add(p, C, 0x3a3a50, s * 0.14, 0.2, 0, 0, 0, 0, 0.07, 0.3, 0.07);          // stubby legs
    add(p, S, 0xf1b98a, s * 0.4, 0.55, 0.06, 0, 0, s * 0.4, 0.08, 0.2, 0.08); // arms (skin-ish, tinted)
  }
  return merged(p);
}
function headGeo() {
  const p: Parts = [];
  add(p, S, 0xffffff, 0, 0, 0, 0, 0, 0, 0.24, 0.26, 0.24);
  for (const s of [-1, 1]) {
    add(p, S, 0xffffff, s * 0.09, 0.04, 0.2, 0, 0, 0, 0.065);                 // eye whites (tinted to skin: fine, reads as lids)
    add(p, S, 0x111111, s * 0.09, 0.04, 0.255, 0, 0, 0, 0.032);
    add(p, S, 0xffffff, s * 0.24, 0, 0, 0, 0, 0, 0.05, 0.08, 0.05);           // ears
  }
  add(p, S, 0xff9a80, 0, -0.03, 0.25, 0, 0, 0, 0.07, 0.06, 0.08);             // big nose
  add(p, B, 0x5a2020, 0, -0.12, 0.215, 0, 0, 0, 0.1, 0.022, 0.02);            // mouth
  return merged(p);
}
function hatGeo() {
  const p: Parts = [];
  add(p, C, 0xffffff, 0, 0.18, 0, -0.1, 0, 0.1, 0.27, 0.03, 0.27);
  add(p, C, 0xffffff, 0, 0.3, -0.01, -0.1, 0, 0.1, 0.17, 0.24, 0.17);
  add(p, C, 0x444444, 0, 0.22, -0.01, -0.1, 0, 0.1, 0.175, 0.05, 0.175);
  return merged(p);
}
function pigeonGeo() {
  const p: Parts = [];
  add(p, S, 0x8a8fa0, 0, 0.16, 0, 0, 0, 0, 0.12, 0.11, 0.18);
  add(p, S, 0x5a8f7a, 0, 0.27, 0.1, 0, 0, 0, 0.07);                            // iridescent neck
  add(p, S, 0x8a8fa0, 0, 0.33, 0.13, 0, 0, 0, 0.06);
  add(p, CO, 0xffb030, 0, 0.32, 0.2, Math.PI / 2, 0, 0, 0.018, 0.06, 0.018);
  add(p, B, 0x111111, 0, 0.35, 0.165, 0, 0, 0, 0.1, 0.025, 0.03);              // tiny sunglasses: it's a gang
  add(p, B, 0x6a6f80, 0, 0.16, -0.2, 0.3, 0, 0, 0.12, 0.03, 0.14);             // tail
  for (const s of [-1, 1]) add(p, C, 0xff7060, s * 0.05, 0.03, 0, 0, 0, 0, 0.012, 0.08, 0.012);
  return merged(p);
}
function dogGeo() {
  // a big upright dog holding a leash that runs back to its human's collar (human crawls 1.6 m behind)
  const p: Parts = [], fur = 0xc98a4a, dark = 0x6a4020;
  add(p, S, fur, 0, 0.7, 0, 0, 0, 0, 0.3, 0.42, 0.26);
  add(p, S, 0xf4e2c8, 0, 0.66, 0.12, 0, 0, 0, 0.2, 0.3, 0.16);
  add(p, S, fur, 0, 1.25, 0.02, 0, 0, 0, 0.22);
  add(p, S, 0xf4e2c8, 0, 1.19, 0.22, 0, 0, 0, 0.13, 0.1, 0.14);
  add(p, S, 0x111111, 0, 1.24, 0.35, 0, 0, 0, 0.05);
  for (const s of [-1, 1]) {
    add(p, S, dark, s * 0.2, 1.3, -0.02, 0, 0, s * 0.5, 0.07, 0.2, 0.1);       // floppy ears
    add(p, S, 0x111111, s * 0.08, 1.32, 0.18, 0, 0, 0, 0.035);
    add(p, C, fur, s * 0.13, 0.18, 0.02, 0, 0, 0, 0.08, 0.36, 0.08);           // legs
    add(p, S, 0xf4e2c8, s * 0.13, 0.03, 0.08, 0, 0, 0, 0.09, 0.05, 0.13);
  }
  add(p, C, fur, -0.3, 0.8, 0.12, 0.9, 0, 0.3, 0.06, 0.3, 0.06);              // arm forward holding the leash
  add(p, S, 0xd7263d, 0, 1.02, 0.02, 0, 0, 0, 0.19, 0.04, 0.17);              // red collar on the dog too
  add(p, C, dark, 0, 0.75, -0.3, -0.8, 0, 0, 0.04, 0.3, 0.04);                // wagging tail stub
  // leash from the paw (-0.32, 0.85, 0.3) back to the human's neck (0, 0.55, -1.35)
  const ax = -0.32, ay = 0.85, az = 0.3, bx = 0, by = 0.55, bz = -1.35, len = Math.hypot(bx - ax, by - ay, bz - az);
  const g = new CylinderGeometry(0.015, 0.015, len, 5);
  g.rotateX(Math.PI / 2);
  const tmp: Parts = []; add(tmp, g, P.red, 0, 0, 0);
  const lg = tmp[0];
  lg.lookAt(new Vector3(bx - ax, by - ay, bz - az));
  lg.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  p.push(lg);
  return merged(p);
}

interface Ped {
  kind: "walk" | "idle" | SpecialKind;
  // lane walking
  e: number; d: number; side: number; s: number; off: number; speed: number;
  // transit (crossing / turning a corner)
  tr: boolean; tx0: number; tz0: number; tx1: number; tz1: number; tu: number; tl: number; ne: number; nd: number; nside: number;
  x: number; z: number; yaw: number; phase: number; pauseUntil: number; fixed: boolean; hidden: boolean; scale: number;
  /** Promoted away (hidden until recycled); running / cowering until this time. */
  gone: boolean; flee: number;
  // idle: face this yaw
  homeX: number; homeZ: number; homeYaw: number;
}

const SHOW = 70, RECYCLE = 96;
const shirts = [0x9ad8ff, 0xffb3e0, 0xb6f59a, 0xffd28a, 0xd0b0ff, 0xff9a8a, 0x7ef0c8, 0xfff35c, 0xf5f0e6, 0x5ad1ff, 0xff6b6b, 0xc0a0ff];
const skins = [0xf1b98a, 0xd99a6c, 0xa86a42, 0x6e4426, 0xffd9b8, 0xc98a5e];
const hats = [P.black, P.red, P.purple, P.teal, P.gold, 0x6a4020, P.pink, 0x2a6ad0];

export function createPeds(opts: {
  graph: RoadGraph; roads: readonly Road[]; count: number; rand: () => number; castShadow: boolean; home: { x: number; z: number };
  blocked: (x: number, z: number) => boolean;
  specials: { kind: SpecialKind; spot: Spot }[]; groups: Spot[];
  stat: Parts;
}): Peds {
  const { graph, roads, rand, home } = opts;
  const { nodes, edges } = graph;
  const nearEdges = edgeLookup(graph);
  const group = new Group(); group.name = "townsfolk";

  // ---- sidewalks: which edge sides are walkable (no building, not on another road)
  const pedTrim = (node: number) => {
    let w = 0; for (const e of nodes[node].edges) w = Math.max(w, edges[e].width);
    return nodes[node].edges.length >= 2 ? w / 2 + 1.6 : 1;
  };
  const trims = nodes.map((_, i) => pedTrim(i));
  const walkable = new Uint8Array(edges.length * 2);
  for (let e = 0; e < edges.length; e++) {
    const E = edges[e], A = nodes[E.a], lo = trims[E.a], hi = E.len - trims[E.b];
    for (let si = 0; si < 2; si++) {
      const side = si ? 1 : -1, off = E.width / 2 + 1.5;
      let ok = hi - lo > 2;
      for (let s = lo; ok && s <= hi; s += 5) {
        const x = A.x + E.dx * s - E.dz * off * side, z = A.z + E.dz * s + E.dx * off * side;
        if (opts.blocked(x, z) || roadClearance(roads, x, z) < 0.3) ok = false;
      }
      walkable[e * 2 + si] = ok ? 1 : 0;
    }
  }
  const physSide = (d: number, side: number) => (d === 0 ? side : -side);
  const isWalkable = (e: number, d: number, side: number) => walkable[e * 2 + (physSide(d, side) > 0 ? 1 : 0)] === 1;
  const startNode = (e: number, d: number) => (d === 0 ? edges[e].a : edges[e].b);
  const endNode = (e: number, d: number) => (d === 0 ? edges[e].b : edges[e].a);
  const sLo = (e: number, d: number) => trims[startNode(e, d)];
  const sHi = (e: number, d: number) => edges[e].len - trims[endNode(e, d)];
  const wp = { x: 0, z: 0, fx: 0, fz: 0 };
  function walkPoint(e: number, d: number, side: number, s: number, off: number) {
    const E = edges[e], A = nodes[startNode(e, d)], sg = d === 0 ? 1 : -1;
    wp.fx = E.dx * sg; wp.fz = E.dz * sg;
    const o = E.width / 2 + off;
    wp.x = A.x + wp.fx * s - wp.fz * o * side; wp.z = A.z + wp.fz * s + wp.fx * o * side;
  }
  let walkLen = 0;
  for (let e = 0; e < edges.length; e++) walkLen += (walkable[e * 2] + walkable[e * 2 + 1]) * edges[e].len;

  // ---- people
  const peds: Ped[] = [];
  const mk = (kind: Ped["kind"]): Ped => ({
    kind, e: 0, d: 0, side: 1, s: 0, off: 0.9 + rand() * 1.3, speed: 0.9 + rand() * 0.7,
    tr: false, tx0: 0, tz0: 0, tx1: 0, tz1: 0, tu: 0, tl: 1, ne: 0, nd: 0, nside: 1,
    x: 0, z: 0, yaw: 0, phase: rand() * 10, pauseUntil: 0, fixed: kind !== "walk" && kind !== "dog", hidden: false, scale: 0.85 + rand() * 0.35, gone: false, flee: 0,
    homeX: 0, homeZ: 0, homeYaw: 0,
  });
  const specialOf = new Map<SpecialKind, Ped>();
  let pigeonSpot: Spot | null = null;
  for (const sp of opts.specials) {
    if (sp.kind === "pigeons") { pigeonSpot = sp.spot; continue; }
    const p = mk(sp.kind);
    p.x = p.homeX = sp.spot.x; p.z = p.homeZ = sp.spot.z; p.yaw = p.homeYaw = sp.spot.ry; p.scale = 1;
    peds.push(p); specialOf.set(sp.kind, p);
  }
  for (const g of opts.groups) {
    for (let k = 0; k < 3; k++) {
      const p = mk("idle"), a = g.ry + (k / 3) * Math.PI * 2;
      p.x = p.homeX = g.x + Math.sin(a) * 0.85; p.z = p.homeZ = g.z + Math.cos(a) * 0.85; p.yaw = p.homeYaw = a + Math.PI;
      peds.push(p);
    }
  }
  const specialList = [...specialOf].map(([k, p]) => ({ k, p }));
  const dogPed = specialOf.get("dog");
  if (dogPed) { dogPed.fixed = false; dogPed.speed = 1.2; dogPed.off = 1.4; }
  while (peds.length < opts.count) peds.push(mk("walk"));
  const n = peds.length;

  /** Put a walker at a random walkable sidewalk spot within [dMin, dMax] of (vx, vz). */
  function spawn(p: Ped, vx: number, vz: number, dMin: number, dMax: number, tries: number) {
    if (walkLen <= 0) return false;
    for (let k = 0; k < tries; k++) {
      // length-weighted pick among nearby edges (two passes, no allocation)
      const cand = nearEdges(vx, vz, dMax);
      let total = 0;
      for (let i = 0; i < cand.length; i++) { const e = cand[i]; if (near(e, vx, vz, dMax)) total += (walkable[e * 2] + walkable[e * 2 + 1]) * edges[e].len; }
      if (total <= 0) return false;
      let r = rand() * total, pick = -1;
      for (let i = 0; i < cand.length && pick < 0; i++) { const e = cand[i]; if (near(e, vx, vz, dMax)) { r -= (walkable[e * 2] + walkable[e * 2 + 1]) * edges[e].len; if (r <= 0) pick = e; } }
      if (pick < 0) continue;
      const d = rand() < 0.5 ? 0 : 1;
      let side = rand() < 0.5 ? -1 : 1;
      if (!isWalkable(pick, d, side)) side = -side;
      if (!isWalkable(pick, d, side)) continue;
      const lo = sLo(pick, d), hi = sHi(pick, d), s = lo + rand() * (hi - lo);
      walkPoint(pick, d, side, s, p.off);
      const dv = Math.hypot(wp.x - vx, wp.z - vz);
      if (dv < dMin || dv > dMax) continue;
      p.e = pick; p.d = d; p.side = side; p.s = s; p.tr = false; p.x = wp.x; p.z = wp.z; p.yaw = Math.atan2(wp.fx, wp.fz);
      return true;
    }
    return false;
  }
  function near(e: number, x: number, z: number, reach: number) {
    if (!(walkable[e * 2] | walkable[e * 2 + 1])) return false;
    if (reach === Infinity) return true;
    const E = edges[e], A = nodes[E.a];
    const t = Math.max(0, Math.min(E.len, (x - A.x) * E.dx + (z - A.z) * E.dz));
    return Math.hypot(x - (A.x + E.dx * t), z - (A.z + E.dz * t)) <= reach;
  }
  for (const p of peds) if (!p.fixed) { if (!spawn(p, home.x, home.z, 0, 90, 30)) spawn(p, home.x, home.z, 0, Infinity, 30); }
  if (dogPed) { // the dog starts near its spot
    if (!spawn(dogPed, dogPed.homeX, dogPed.homeZ, 0, 25, 40)) dogPed.fixed = true;
  }

  /** At the end of a sidewalk: turn the corner, cross a street, or (rarely / dead end) turn back. */
  function chooseNext(p: Ped) {
    const N = endNode(p.e, p.d), node = nodes[N];
    walkPoint(p.e, p.d, p.side, sHi(p.e, p.d), p.off);
    const x0 = wp.x, z0 = wp.z;
    let bestScore = -Infinity, be = p.e, bd = 1 - p.d, bs = -p.side;
    for (const e of node.edges) {
      const d = edges[e].a === N ? 0 : 1;
      for (let side = -1; side <= 1; side += 2) {
        if (!isWalkable(e, d, side)) continue;
        walkPoint(e, d, side, sLo(e, d), p.off);
        const dx = wp.x - x0, dz = wp.z - z0, L = Math.hypot(dx, dz);
        const back = e === p.e && physSide(d, side) === physSide(p.d, p.side);
        // no diagonal crossings through the middle of the junction
        if (L > 1) {
          const t = Math.max(0, Math.min(1, ((node.x - x0) * dx + (node.z - z0) * dz) / (L * L)));
          if (Math.hypot(node.x - (x0 + dx * t), node.z - (z0 + dz * t)) < edges[e].width * 0.4) continue;
        }
        const score = rand() + (back ? -2 : 0) + (L > 6 ? -0.15 : 0);
        if (score > bestScore) { bestScore = score; be = e; bd = d; bs = side; }
      }
    }
    walkPoint(be, bd, bs, sLo(be, bd), p.off);
    p.tr = true; p.tx0 = x0; p.tz0 = z0; p.tx1 = wp.x; p.tz1 = wp.z; p.tu = 0; p.tl = Math.max(0.3, Math.hypot(wp.x - x0, wp.z - z0));
    p.ne = be; p.nd = bd; p.nside = bs;
    if (rand() < 0.3) p.pauseUntil = -1; // pause at the kerb (set relative to t in update)
  }

  // ---- meshes
  const bodies = new InstancedMesh(bodyGeo(), toon(0xffffff, { vertexColors: true }), Math.max(1, n));
  const heads = new InstancedMesh(headGeo(), toon(0xffffff, { vertexColors: true }), Math.max(1, n));
  const hatsM = new InstancedMesh(hatGeo(), toon(0xffffff, { vertexColors: true }), Math.max(1, n));
  const NP = pigeonSpot ? 7 : 0;
  const pigeons = new InstancedMesh(pigeonGeo(), toon(0xffffff, { vertexColors: true }), Math.max(1, NP));
  pigeons.count = NP;
  const dog = new InstancedMesh(dogGeo(), toon(0xffffff, { vertexColors: true }), 1);
  dog.count = dogPed ? 1 : 0;
  const col = new Color(), shirtOf = new Uint32Array(n), hatOf = new Uint32Array(n), skinOf = new Uint32Array(n);
  const slotOf = new Int32Array(n).fill(-1); // which ped each drawn slot holds: shown peds are packed first, count skips the rest
  for (let i = 0; i < n; i++) {
    const p = peds[i];
    let shirt = shirts[Math.floor(rand() * shirts.length)], skin = skins[Math.floor(rand() * skins.length)], hat = hats[Math.floor(rand() * hats.length)];
    if (p.kind === "preacher") { shirt = 0x2a1240; hat = P.gold; }
    if (p.kind === "watches") { shirt = 0x9a7a50; hat = 0x5a4a3a; }
    if (p.kind === "mime") { shirt = 0xf5f5f5; skin = 0xffffff; hat = P.black; }
    if (p.kind === "vendor") { shirt = 0xffffff; hat = P.red; }
    if (p.kind === "busker") { shirt = 0x3a6ad0; hat = 0x6a4020; }
    bodies.setColorAt(i, col.setHex(shirt)); heads.setColorAt(i, col.setHex(skin)); hatsM.setColorAt(i, col.setHex(hat));
    shirtOf[i] = shirt; hatOf[i] = hat; skinOf[i] = skin; slotOf[i] = i;
  }
  for (const m of [bodies, heads, hatsM, pigeons, dog]) {
    m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = opts.castShadow; group.add(m);
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  // ---- static props for the specials (merged by the caller)
  const st = opts.stat;
  const prop = (k: SpecialKind, f: (x: number, z: number, ry: number) => void) => { const p = specialOf.get(k); if (p) f(p.homeX, p.homeZ, p.homeYaw); };
  /** A special's Blender kit (assets-src/prop/<name>.py, ticket A7) merged into the statics at its home; false until it loads. */
  const glb = (name: ModelName, x: number, z: number, ry: number) => {
    const g = flat(name)?.toon;
    if (g) st.push(g.clone().applyMatrix4(new Matrix4().compose(new Vector3(x, 0, z), new Quaternion().setFromEuler(new Euler(0, ry, 0)), new Vector3(1, 1, 1))));
    return !!g;
  };
  prop("preacher", (x, z, ry) => { if (!glb("prop/soapbox", x, z, ry)) { add(st, B, 0x9a6a3a, x, 0.2, z, 0, 0, 0, 0.9, 0.4, 0.7); add(st, B, 0x6a4020, x, 0.41, z, 0, 0, 0, 0.92, 0.02, 0.72); } });
  prop("watches", (x, z, ry) => {
    if (glb("prop/watchtable", x, z, ry)) return;
    const fx = Math.sin(ry), fz = Math.cos(ry);
    add(st, B, 0x4a3a2a, x + fx * 0.75, 0.42, z + fz * 0.75, 0, ry, 0, 0.9, 0.04, 0.5);            // folding table
    for (const s of [-1, 1]) add(st, C, 0x333333, x + fx * 0.75 + Math.cos(ry) * s * 0.4, 0.2, z + fz * 0.75 - Math.sin(ry) * s * 0.4, 0, 0, 0, 0.02, 0.4, 0.02);
    for (let k = 0; k < 6; k++) {
      const lx = (k % 3 - 1) * 0.26, lz = Math.floor(k / 3) * 0.2 - 0.1;
      add(st, C, P.gold, x + fx * (0.75 + lz) + Math.cos(ry) * lx, 0.46, z + fz * (0.75 + lz) - Math.sin(ry) * lx, 0, 0, 0, 0.06, 0.03, 0.06);
    }
  });
  prop("mime", (x, z) => { add(st, B, 0xffffff, x, 0.01, z, 0, 0, 0, 1.6, 0.02, 1.6); }); // chalk square of his invisible box

  // ---- per-frame
  const _m = new Matrix4(), _h = new Matrix4(), _l = new Matrix4(), _q = new Quaternion(), _e = new Euler(0, 0, 0, "YXZ"), _p = new Vector3(), _s = new Vector3();
  const _zero = new Matrix4().makeScale(0, 0, 0);
  const blockers = new Float32Array(n * 2);
  let nBlk = 0, rr = 0, panicX = 0, panicZ = 0, panicR = 0;
  const fly = { until: -1, t0: 0 };

  function hide(i: number) { bodies.setMatrixAt(i, _zero); heads.setMatrixAt(i, _zero); hatsM.setMatrixAt(i, _zero); }

  function update(t: number, dt: number, vx: number, vz: number) {
    dt = Math.min(dt, 0.1);
    nBlk = 0;
    if (n) { // recycle one far wanderer per frame
      const p = peds[rr = (rr + 1) % n];
      if (!p.fixed && p.kind === "walk" && Math.hypot(p.x - vx, p.z - vz) > RECYCLE) { spawn(p, vx, vz, SHOW + 4, RECYCLE - 4, 4); p.gone = false; }
    }
    if (panicR > 0) {
      for (let i = 0; i < n; i++) {
        const p = peds[i];
        if (p.gone || p.kind === "dog" || Math.hypot(p.x - panicX, p.z - panicZ) > panicR) continue;
        p.flee = t + 6;
        if (p.fixed || p.tr) continue;
        p.pauseUntil = t;
        walkPoint(p.e, p.d, p.side, p.s, p.off);
        // Heading toward the danger: turn round in the same lane.
        if (wp.fx * (panicX - p.x) + wp.fz * (panicZ - p.z) > 0) { p.s = edges[p.e].len - p.s; p.d = 1 - p.d; p.side = -p.side; }
      }
      panicR = 0;
    }
    let j = 0, recolor = false;
    for (let i = 0; i < n; i++) {
      const p = peds[i];
      if (p.gone) { if (!p.hidden) { hide(i); p.hidden = true; } continue; }
      const dist = Math.hypot(p.x - vx, p.z - vz);
      if (dist > SHOW) { if (!p.hidden) { hide(i); p.hidden = true; } if (p === dogPed) dog.count = 0; continue; }
      p.hidden = false;
      let moving = false, pitch = 0, bobAmp = 0.05, roll = 0, headNod = 0, yOff = 0;
      if (!p.fixed) {
        if (p.pauseUntil < 0) p.pauseUntil = t + 0.8 + rand() * 2.2;
        if (t >= p.pauseUntil) {
          moving = true;
          const step = p.speed * dt * (t < p.flee ? 3.5 : 1);
          if (p.tr) {
            p.tu += step / p.tl;
            if (p.tu >= 1) { p.tr = false; p.e = p.ne; p.d = p.nd; p.side = p.nside; p.s = sLo(p.e, p.d); }
            else { const hx = p.tx1 - p.tx0, hz = p.tz1 - p.tz0; p.x = p.tx0 + hx * p.tu; p.z = p.tz0 + hz * p.tu; p.yaw = Math.atan2(hx, hz); }
          }
          if (!p.tr) {
            p.s += step;
            if (p.s >= sHi(p.e, p.d)) { p.s = sHi(p.e, p.d); chooseNext(p); }
            walkPoint(p.e, p.d, p.side, p.s, p.off);
            if (!p.tr) { p.x = wp.x; p.z = wp.z; p.yaw = Math.atan2(wp.fx, wp.fz); }
          }
          if (p.tr) { blockers[nBlk * 2] = p.x; blockers[nBlk * 2 + 1] = p.z; nBlk++; }
        }
      } else {
        const ph = t + p.phase;
        switch (p.kind) {
          case "preacher": yOff = 0.42; bobAmp = 0.08; p.yaw = p.homeYaw + Math.sin(ph * 0.7) * 0.8; pitch = Math.sin(ph * 2.3) > 0.6 ? -0.25 : 0; headNod = Math.sin(ph * 5) * 0.15; break;
          case "watches": p.yaw = p.homeYaw + (Math.sin(ph * 1.3) > 0.3 ? 0.9 : Math.sin(ph * 1.3) < -0.3 ? -0.9 : 0); bobAmp = 0.02; break;
          case "mime": { const w = Math.sin(ph * 1.6); p.x = p.homeX + Math.cos(p.homeYaw) * Math.max(-0.45, Math.min(0.45, w * 0.7)); p.z = p.homeZ - Math.sin(p.homeYaw) * Math.max(-0.45, Math.min(0.45, w * 0.7)); roll = Math.abs(w) > 0.64 ? Math.sign(w) * -0.25 : 0; break; }
          case "busker": bobAmp = 0; headNod = Math.sin(ph * 6.8) * 0.2; break; // body still: his guitar and strap (prop/busker) are static
          case "vendor": headNod = Math.sin(ph * 0.9) * 0.1; p.yaw = p.homeYaw + Math.sin(ph * 0.4) * 0.3; break;
          default: p.yaw = p.homeYaw + Math.sin(ph * 0.5) * 0.25; headNod = Math.sin(ph * 2.2) > 0.7 ? 0.25 : 0; bobAmp = 0.03; // chatting
        }
      }
      if (p.fixed && t < p.flee) { roll = Math.sin(t * 45) * 0.12; headNod = 0.35; } // cower and tremble
      // dog walks; its human crawls behind on all fours
      let x = p.x, z = p.z;
      if (p === dogPed) {
        _m.compose(_p.set(p.x, Math.abs(Math.sin((t + p.phase) * 7)) * 0.05, p.z), _q.setFromEuler(_e.set(0, p.yaw, Math.sin((t + p.phase) * 7) * 0.08)), _s.set(1, 1, 1));
        dog.setMatrixAt(0, _m); dog.count = 1;
        x = p.x - Math.sin(p.yaw) * 1.6; z = p.z - Math.cos(p.yaw) * 1.6;
        pitch = 1.15; yOff = -0.05; bobAmp = 0.03;
      }
      const ph = (t + p.phase) * (moving ? p.speed * (t < p.flee ? 12 : 5.5) : 1.5);
      const bob = Math.abs(Math.sin(ph)) * (moving ? 0.07 : bobAmp * 0.6);
      if (moving) roll = Math.sin(ph) * 0.14;
      _e.set(pitch, p.yaw, roll);
      _m.compose(_p.set(x, yOff + bob, z), _q.setFromEuler(_e), _s.set(p.scale, p.scale, p.scale));
      if (slotOf[j] !== i) { slotOf[j] = i; bodies.setColorAt(j, col.setHex(shirtOf[i])); heads.setColorAt(j, col.setHex(skinOf[i])); hatsM.setColorAt(j, col.setHex(hatOf[i])); recolor = true; }
      bodies.setMatrixAt(j, _m);
      _l.makeRotationX(headNod + (moving ? Math.sin(ph * 2) * 0.05 : 0)).setPosition(0, 1.12, 0);
      _h.multiplyMatrices(_m, _l);
      heads.setMatrixAt(j, _h); hatsM.setMatrixAt(j++, _h);
    }
    bodies.count = heads.count = hatsM.count = j;
    if (recolor) for (const m of [bodies, heads, hatsM]) m.instanceColor!.needsUpdate = true;
    // pigeon gang: peck around their spot, scatter when someone walks through, come back acting like nothing happened
    if (pigeonSpot && NP) {
      const dv = Math.hypot(pigeonSpot.x - vx, pigeonSpot.z - vz);
      if (dv < 3.2 && t > fly.until) { fly.t0 = t; fly.until = t + 5; }
      pigeons.count = dv > SHOW ? 0 : NP;
      if (dv <= SHOW) for (let k = 0; k < NP; k++) {
        const a = k * 2.39996, r = 0.5 + (k % 3) * 0.45, ph = t * (1.2 + k * 0.13) + k;
        let x = pigeonSpot.x + Math.cos(a + Math.sin(ph * 0.3) * 0.4) * r, z = pigeonSpot.z + Math.sin(a + Math.sin(ph * 0.3) * 0.4) * r, y = 0;
        let yaw = a + Math.PI / 2 + Math.sin(ph * 0.7) * 1.2, pitch = Math.max(0, Math.sin(ph * 4)) * 0.7, sc = 1;
        if (t < fly.until) {
          const u = (t - fly.t0) / 5, up = Math.sin(Math.min(1, u) * Math.PI);
          x += Math.cos(a) * up * 5; z += Math.sin(a) * up * 5; y = up * 4.5; pitch = -0.3; yaw = a + Math.PI / 2; sc = 1 + Math.sin(t * 30 + k) * 0.12;
        }
        _m.compose(_p.set(x, y + Math.max(0, Math.sin(ph * 2)) * 0.05, z), _q.setFromEuler(_e.set(pitch, yaw, 0)), _s.set(sc * 1.1, 1.1, 1.1));
        pigeons.setMatrixAt(k, _m);
      }
      pigeons.instanceMatrix.needsUpdate = true;
    }
    bodies.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true; hatsM.instanceMatrix.needsUpdate = true;
    if (dogPed) dog.instanceMatrix.needsUpdate = true;
  }

  function nearestSpecial(x: number, z: number, range: number, at: { x: number; y: number; z: number }): SpecialKind | null {
    let best: SpecialKind | null = null, bd = range;
    for (let i = 0; i < specialList.length; i++) { const k = specialList[i].k, p = specialList[i].p;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = k; at.x = p.x; at.z = p.z; at.y = k === "preacher" ? 2.9 : k === "dog" ? 2.1 : 2.45; }
    }
    if (pigeonSpot) { const d = Math.hypot(pigeonSpot.x - x, pigeonSpot.z - z); if (d < bd) { best = "pigeons"; at.x = pigeonSpot.x; at.z = pigeonSpot.z; at.y = 1.1; } }
    return best;
  }

  function nearestPed(x: number, z: number, range: number, at: PedInfo): number {
    let best = -1, bd = range;
    for (let i = 0; i < n; i++) {
      const p = peds[i];
      if (p.hidden || p.gone || (p.kind !== "walk" && p.kind !== "idle")) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) { const p = peds[best]; at.x = p.x; at.z = p.z; at.ry = p.yaw; at.shirt = shirtOf[best]; at.hat = hatOf[best]; }
    return best;
  }
  function peopleNear(x: number, z: number, r: number, add: (x: number, z: number) => void) {
    for (let i = 0; i < n; i++) {
      const p = peds[i];
      if (!p.hidden && !p.gone && p.kind !== "pigeons" && Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) add(p.x, p.z);
    }
  }
  const hidePed = (i: number) => { if (peds[i]) peds[i].gone = true; };
  const panic = (x: number, z: number, r: number) => { panicX = x; panicZ = z; panicR = r; };

  return { group, update, blockers, nBlockers: () => nBlk, nearestSpecial, nearestPed, near: peopleNear, hidePed, panic };
}
