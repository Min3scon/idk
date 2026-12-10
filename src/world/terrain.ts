// The island drawn (shared/terrain.ts): terrain in 256 m chunks on the 8 m height grid, vertex coloured by height,
// slope and biome, with the scenery, power lines and highways merged into each chunk, so a chunk is ONE draw call.
// Chunks build lazily near the viewer (one per frame after the first call), hide past the draw distance and are
// kept (the island is at most 21 x 17 chunks). Plus one flat sea. No per-frame allocation.

import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry, DoubleSide,
  Euler, IcosahedronGeometry, Matrix3, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, Vector3, type Object3D,
} from "three";
import {
  DECOR, HEIGHTS, HIGHWAY_LINES, PAD, POWER_LINE, WATER_Y, WORLD, cityOut, coast, desertWeight, fbm, groundY, roadDist, smooth,
} from "../../shared/terrain";
import { toon } from "./materials";

const CH = 256, Y_BASE = -0.14, ROAD_Y = -0.03;
const { h: H, nx: NX, nz: NZ, step: STEP } = HEIGHTS;
const CX = Math.ceil((NX - 1) * STEP / CH), CZ = Math.ceil((NZ - 1) * STEP / CH);

// ---------------------------------------------------------------- colours
const col = (hex: number) => new Color(hex);
const K = {
  grass: col(0x6fae52), dry: col(0xa4b863), wood: col(0x4f8f45), rock: col(0x948c86), snow: col(0xf2f4ff), sand: col(0xead39c),
  dune: col(0xecc488), dune2: col(0xdca86a), mesa: col(0xc4744c), pad: col(0xd9bc8e), shoulder: col(0xb3a68f), seabed: col(0x2f6470),
};
const _a = new Color(), _b = new Color();
function groundColor(x: number, z: number, h: number, slope: number, out: Color) {
  if (h < WATER_Y) return out.copy(K.seabed);
  const n = fbm(x / 90, z / 90, 31, 2), dw = desertWeight(x, z);
  if (dw < 1) {
    _a.copy(K.grass).lerp(K.dry, smooth(0.42, 0.68, n));
    if (fbm(x / 260, z / 260, 21, 2) > 0.55) _a.lerp(K.wood, 0.6);
    _a.lerp(K.rock, Math.max(smooth(140, 250, h + n * 40), smooth(0.55, 0.95, slope)));
    _a.lerp(K.snow, smooth(250, 300, h + n * 50));
  }
  if (dw > 0) {
    _b.copy(K.dune).lerp(K.dune2, smooth(0.35, 0.7, n)).lerp(K.mesa, smooth(0.5, 0.9, slope));
    if (dw >= 1) _a.copy(_b); else _a.lerp(_b, dw);
  }
  if (h < 5 && cityOut(x, z) > 0) _a.lerp(K.sand, (1 - smooth(20, 70, coast(x, z))) * (1 - smooth(2, 5, h)));
  _a.lerp(K.pad, 1 - smooth(PAD.r - 30, PAD.r + 50, Math.hypot(x - PAD.x, z - PAD.z)));
  _a.lerp(K.shoulder, 1 - smooth(8, 15, roadDist(x, z)));
  return out.copy(_a);
}

// ---------------------------------------------------------------- scenery prototypes (vertex coloured, indexed)
interface Proto { p: Float32Array; n: Float32Array; c: Float32Array; i: ArrayLike<number> }
function proto(parts: [BufferGeometry, number, Matrix4?][]): Proto {
  const p: number[] = [], n: number[] = [], c: number[] = [], i: number[] = [], cc = new Color();
  for (const [g, hex, m] of parts) {
    if (m) g.applyMatrix4(m);
    const base = p.length / 3, pos = g.getAttribute("position"), nor = g.getAttribute("normal");
    cc.setHex(hex);
    for (let k = 0; k < pos.count; k++) { p.push(pos.getX(k), pos.getY(k), pos.getZ(k)); n.push(nor.getX(k), nor.getY(k), nor.getZ(k)); c.push(cc.r, cc.g, cc.b); }
    const idx = g.getIndex();
    if (idx) for (let k = 0; k < idx.count; k++) i.push(base + idx.getX(k)); else for (let k = 0; k < pos.count; k++) i.push(base + k);
    g.dispose();
  }
  return { p: new Float32Array(p), n: new Float32Array(n), c: new Float32Array(c), i };
}
const T = (x: number, y: number, z: number, rz = 0, sx = 1, sy = 1, sz = 1) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(0, 0, rz)), new Vector3(sx, sy, sz));
let PROTOS: Record<string, Proto> | null = null;
function protos() {
  return PROTOS ??= {
    cactus: proto([
      [new CylinderGeometry(0.32, 0.4, 4.2, 6), 0x3f8a4a, T(0, 2.1, 0)],
      [new CylinderGeometry(0.22, 0.22, 1.5, 5), 0x47944f, T(0.85, 2.7, 0)], [new CylinderGeometry(0.2, 0.2, 0.9, 5), 0x47944f, T(0.5, 1.95, 0, Math.PI / 2)],
      [new CylinderGeometry(0.2, 0.2, 1.2, 5), 0x47944f, T(-0.75, 3.1, 0)], [new CylinderGeometry(0.18, 0.18, 0.7, 5), 0x47944f, T(-0.45, 2.5, 0, Math.PI / 2)],
    ]),
    scrub: proto([[new IcosahedronGeometry(0.9, 0), 0x9a9a52, T(0, 0.3, 0, 0, 1, 0.55, 1)], [new IcosahedronGeometry(0.6, 0), 0x8a8a48, T(0.6, 0.25, 0.3, 0, 1, 0.6, 1)]]),
    rock: proto([[new DodecahedronGeometry(1.3, 0), 0xa89280, T(0, 0.35, 0, 0, 1, 0.65, 0.9)]]),
    pine: proto([
      [new CylinderGeometry(0.2, 0.26, 2.2, 5), 0x6a4a2a, T(0, 1.1, 0)],
      [new ConeGeometry(1.7, 4.4, 7), 0x2f6b3c, T(0, 4, 0)], [new ConeGeometry(1.2, 3, 7), 0x3a7c46, T(0, 5.9, 0)],
    ]),
    deadtree: proto([
      [new CylinderGeometry(0.14, 0.24, 3.6, 5), 0x8a7258, T(0, 1.8, 0)],
      [new CylinderGeometry(0.08, 0.11, 1.6, 4), 0x8a7258, T(0.5, 3, 0, -0.8)], [new CylinderGeometry(0.07, 0.1, 1.2, 4), 0x8a7258, T(-0.4, 2.5, 0, 0.9)],
    ]),
    pole: proto([[new CylinderGeometry(0.13, 0.18, 9, 5), 0x6a5038, T(0, 4.5, 0)], [new BoxGeometry(2.6, 0.16, 0.16), 0x5a4430, T(0, 8.6, 0)]]),
  };
}

// ---------------------------------------------------------------- chunk building
class Buf {
  p: number[] = []; n: number[] = []; c: number[] = []; i: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, c: Color) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c.r, c.g, c.b); return this.p.length / 3 - 1; }
  quad(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  build(): BufferGeometry | null {
    if (!this.i.length) return null;
    const g = new BufferGeometry(), nv = this.p.length / 3;
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.c), 3));
    g.setIndex(new BufferAttribute(nv > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
  }
}
const _m = new Matrix4(), _nm = new Matrix3(), _v = new Vector3(), _c = new Color(), _q = new Quaternion(), _e = new Euler(), _s = new Vector3();
function addProto(b: Buf, pr: Proto, x: number, y: number, z: number, ry: number, s: number, tint: number) {
  _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(0, ry, 0)), _s.setScalar(s));
  _nm.getNormalMatrix(_m);
  const base = b.p.length / 3, e = _m.elements, ne = _nm.elements;
  for (let k = 0; k < pr.p.length; k += 3) {
    const px = pr.p[k], py = pr.p[k + 1], pz = pr.p[k + 2], nx = pr.n[k], ny = pr.n[k + 1], nz = pr.n[k + 2];
    b.p.push(e[0] * px + e[4] * py + e[8] * pz + e[12], e[1] * px + e[5] * py + e[9] * pz + e[13], e[2] * px + e[6] * py + e[10] * pz + e[14]);
    b.n.push(ne[0] * nx + ne[3] * ny + ne[6] * nz, ne[1] * nx + ne[4] * ny + ne[7] * nz, ne[2] * nx + ne[5] * ny + ne[8] * nz);
    b.c.push(pr.c[k] * tint, pr.c[k + 1] * tint, pr.c[k + 2] * tint);
  }
  for (let k = 0; k < pr.i.length; k++) b.i.push(base + pr.i[k]);
}
/** A thin wire from a to b sagging `sag` m in the middle: a flat ribbon and a standing one (seen from any side). */
function wire(b: Buf, ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number) {
  _c.setHex(0x2a2a30);
  const N = 4, len = Math.hypot(bx - ax, bz - az), px = -(bz - az) / len * 0.03, pz = (bx - ax) / len * 0.03;
  for (let k = 0; k < N; k++) {
    const t0 = k / N, t1 = (k + 1) / N, y0 = ay + (by - ay) * t0 - sag * 4 * t0 * (1 - t0), y1 = ay + (by - ay) * t1 - sag * 4 * t1 * (1 - t1);
    const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
    b.quad(b.vert(x0 - px, y0, z0 - pz, 0, 1, 0, _c), b.vert(x0 + px, y0, z0 + pz, 0, 1, 0, _c), b.vert(x1 + px, y1, z1 + pz, 0, 1, 0, _c), b.vert(x1 - px, y1, z1 - pz, 0, 1, 0, _c));
    b.quad(b.vert(x0, y0 - 0.03, z0, px, 0, pz, _c), b.vert(x0, y0 + 0.03, z0, px, 0, pz, _c), b.vert(x1, y1 + 0.03, z1, px, 0, pz, _c), b.vert(x1, y1 - 0.03, z1, px, 0, pz, _c));
  }
}

// the scenery and road pieces, bucketed by chunk once
const chunkOf = (x: number, z: number) => Math.min(CX - 1, Math.max(0, Math.floor((x - WORLD.minX) / CH))) + Math.min(CZ - 1, Math.max(0, Math.floor((z - WORLD.minZ) / CH))) * CX;
let BUCKETS: { decor: number[]; road: [number, number][]; poles: number[] }[] | null = null;
function buckets() {
  if (BUCKETS) return BUCKETS;
  BUCKETS = Array.from({ length: CX * CZ }, () => ({ decor: [], road: [], poles: [] }));
  DECOR.forEach((d, i) => BUCKETS![chunkOf(d.x, d.z)].decor.push(i));
  HIGHWAY_LINES.forEach((l, li) => { for (let i = 0; i + 1 < l.x.length; i++) BUCKETS![chunkOf((l.x[i] + l.x[i + 1]) / 2, (l.z[i] + l.z[i + 1]) / 2)].road.push([li, i]); });
  for (let k = 0; k + 2 < POWER_LINE.length; k += 2) BUCKETS[chunkOf(POWER_LINE[k], POWER_LINE[k + 1])].poles.push(k);
  return BUCKETS;
}

const ROADC = { shoulder: col(0xa89c86), line: col(0xf2efe6), asphalt: col(0x625f6e), dash: col(0xf2c230) };
function roadPiece(b: Buf, li: number, i: number) {
  const l = HIGHWAY_LINES[li], hw = l.width / 2;
  // across: shoulder, white edge, asphalt ... (6 points), each end of the piece normal to the road there
  const OFF = [-hw - 1.6, -hw, -hw + 0.3, hw - 0.3, hw, hw + 1.6], CO = [ROADC.shoulder, ROADC.line, ROADC.asphalt, ROADC.asphalt, ROADC.line, ROADC.shoulder];
  const ends: number[][] = [];
  for (const j of [i, i + 1]) {
    const a = Math.max(0, j - 1), c = Math.min(l.x.length - 1, j + 1), dx = l.x[c] - l.x[a], dz = l.z[c] - l.z[a], len = Math.hypot(dx, dz);
    let x0 = l.x[j], z0 = l.z[j];
    if (j === 0) { x0 += dx / len * 7; z0 += dz / len * 7; } // start past the city street's edge
    const nx = -dz / len, nz = dx / len;
    ends.push(OFF.map((o, k) => { const x = x0 + nx * o, z = z0 + nz * o; return b.vert(x, groundY(x, z) + ROAD_Y, z, 0, 1, 0, CO[k]); }));
  }
  for (let k = 0; k < 5; k++) b.quad(ends[0][k], ends[1][k], ends[1][k + 1], ends[0][k + 1]);
  if (i % 2 === 0) { // centre dash
    const x0 = l.x[i], z0 = l.z[i], x1 = (l.x[i] + l.x[i + 1]) / 2, z1 = (l.z[i] + l.z[i + 1]) / 2, len = Math.hypot(x1 - x0, z1 - z0);
    const px = -(z1 - z0) / len * 0.15, pz = (x1 - x0) / len * 0.15, y0 = groundY(x0, z0) + ROAD_Y + 0.02, y1 = groundY(x1, z1) + ROAD_Y + 0.02;
    b.quad(b.vert(x0 - px, y0, z0 - pz, 0, 1, 0, ROADC.dash), b.vert(x1 - px, y1, z1 - pz, 0, 1, 0, ROADC.dash), b.vert(x1 + px, y1, z1 + pz, 0, 1, 0, ROADC.dash), b.vert(x0 + px, y0, z0 + pz, 0, 1, 0, ROADC.dash));
  }
}

function buildChunk(k: number): BufferGeometry | null {
  const cx = k % CX, cz = Math.floor(k / CX), CELLS = CH / STEP;
  const ix0 = cx * CELLS, iz0 = cz * CELLS, ix1 = Math.min(NX - 1, ix0 + CELLS), iz1 = Math.min(NZ - 1, iz0 + CELLS);
  let wet = true;
  for (let iz = iz0; iz <= iz1 && wet; iz++) for (let ix = ix0; ix <= ix1; ix++) if (H[ix + iz * NX] > -4) { wet = false; break; }
  if (wet) return null; // deep sea: the water plane covers it
  const b = new Buf(), w = ix1 - ix0 + 1;
  const hAt = (ix: number, iz: number) => H[Math.min(NX - 1, Math.max(0, ix)) + Math.min(NZ - 1, Math.max(0, iz)) * NX];
  for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
    const x = WORLD.minX + ix * STEP, z = WORLD.minZ + iz * STEP, h = H[ix + iz * NX];
    const gx = (hAt(ix + 1, iz) - hAt(ix - 1, iz)) / (2 * STEP), gz = (hAt(ix, iz + 1) - hAt(ix, iz - 1)) / (2 * STEP), inv = 1 / Math.hypot(gx, 1, gz);
    b.vert(x, h + Y_BASE, z, -gx * inv, inv, -gz * inv, groundColor(x, z, h, Math.hypot(gx, gz), _c));
  }
  for (let iz = 0; iz < iz1 - iz0; iz++) for (let ix = 0; ix < ix1 - ix0; ix++) {
    const a = ix + iz * w;
    b.quad(a, a + w, a + w + 1, a + 1);
  }
  const bk = buckets()[k], P = protos();
  for (const i of bk.decor) {
    const d = DECOR[i];
    addProto(b, P[d.kind], d.x, groundY(d.x, d.z) - 0.15, d.z, d.ry, d.s, 0.85 + ((i * 7919) % 100) / 330);
  }
  for (const [li, i] of bk.road) roadPiece(b, li, i);
  for (const k2 of bk.poles) { // wires from this pole to the next, at the crossbar ends
    const ax = POWER_LINE[k2], az = POWER_LINE[k2 + 1], bx = POWER_LINE[k2 + 2], bz = POWER_LINE[k2 + 3], len = Math.hypot(bx - ax, bz - az);
    if (len > 80) continue;
    const ox = (bz - az) / len * 1.15, oz = -(bx - ax) / len * 1.15, ay = groundY(ax, az) + 8.55, by = groundY(bx, bz) + 8.55;
    for (const s of [1, -1]) wire(b, ax + ox * s, ay, az + oz * s, bx + ox * s, by, bz + oz * s, 0.9);
  }
  return b.build();
}

export interface Terrain {
  /** Builds and shows the chunks around (x, z) out to `dist` m. Call every frame; `warm` builds everything in range now. */
  update(x: number, z: number, dist: number, warm?: boolean): void;
  stats: { chunks: number; triangles: number };
}

export function createTerrain(root: Object3D): Terrain {
  const mat = toon(0xffffff, { vertexColors: true, key: "terrain" });
  mat.side = DoubleSide; // the power wires are single quads
  const sea = new Mesh(new PlaneGeometry(WORLD.maxX - WORLD.minX + 3000, WORLD.maxZ - WORLD.minZ + 3000), new MeshBasicMaterial({ color: 0x0c1f3e }));
  sea.rotation.x = -Math.PI / 2;
  sea.position.set((WORLD.minX + WORLD.maxX) / 2, WATER_Y, (WORLD.minZ + WORLD.maxZ) / 2);
  sea.name = "town-sea";
  root.add(sea);
  const meshes: (Mesh | null | undefined)[] = new Array(CX * CZ); // undefined = not built, null = nothing there
  const stats = { chunks: 0, triangles: 0 };
  const dist2 = (k: number, x: number, z: number) => {
    const x0 = WORLD.minX + (k % CX) * CH, z0 = WORLD.minZ + Math.floor(k / CX) * CH;
    return Math.hypot(Math.max(x0 - x, 0, x - x0 - CH), Math.max(z0 - z, 0, z - z0 - CH));
  };
  return {
    stats,
    update(x, z, dist, warm = false) {
      const r = Math.ceil(dist / CH) + 1, gx = Math.floor((x - WORLD.minX) / CH), gz = Math.floor((z - WORLD.minZ) / CH);
      for (let n = 0; n < (warm ? 999 : 1); n++) { // build the nearest missing chunk in range
        let best = -1, bd = Infinity;
        for (let j = Math.max(0, gz - r); j <= Math.min(CZ - 1, gz + r); j++) for (let i = Math.max(0, gx - r); i <= Math.min(CX - 1, gx + r); i++) {
          const k = i + j * CX;
          if (meshes[k] !== undefined) continue;
          const d = dist2(k, x, z);
          if (d < dist + 64 && d < bd) { bd = d; best = k; }
        }
        if (best < 0) break;
        const g = buildChunk(best);
        if (g) {
          const m = new Mesh(g, mat);
          m.name = "terrain"; m.matrixAutoUpdate = false; m.receiveShadow = true;
          root.add(m);
          stats.chunks++; stats.triangles += g.index!.count / 3;
          meshes[best] = m;
        } else meshes[best] = null;
      }
      for (let k = 0; k < meshes.length; k++) { const m = meshes[k]; if (m) m.visible = dist2(k, x, z) < dist + 32; }
    },
  };
}
