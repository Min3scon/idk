// Fortune Bay's land: an island with the city on a flat basin by the south coast, a mountain range across the north,
// rolling hills, a lake in the east, and the Dustbowl desert in the west where every run starts (Schedule 1 style:
// you wake up at the RV in the desert and drive back to town). Pure and deterministic, so the client and the host
// agree on every height. One 8 m height grid is built at load; groundY() samples it bilinearly. Highways out of town
// are graded into the grid (flat across, smoothed along). North is -Z. The city (shared/town.ts) and the desert camp
// pad are flat at y = 0, so everything the city generator builds there still sits on 0.

import type { Rect, RoadSeg } from "./town";

/** The island grid, sea included (players are kept on land by WATER_BOXES). Interiors live at x 3800+, off the grid (y 0). */
export const WORLD: Rect = { minX: -3400, maxX: 1800, minZ: -2800, maxZ: 1304 };
/** The city basin: flat (y 0) out to the Outer Loop and down to the beach. Its south edge is the sea (SEA_Z). */
export const CITY: Rect = { minX: -1024, maxX: 1024, minZ: -1024, maxZ: 980 };
export const WATER_Y = -0.4;
/** The desert camp: flat ground (y 0) where the RV is parked and runs start, beside the old gas station and motel. */
export const PAD = { x: -2350, z: -380, r: 170 };
export const LAKE = { x: 1300, z: -1150, r: 150 };
export const STEP = 8;
export const NX = (WORLD.maxX - WORLD.minX) / STEP + 1, NZ = (WORLD.maxZ - WORLD.minZ) / STEP + 1;
/** Named spots for the map. */
export const LANDMARKS = [
  { name: "Dustbowl Desert", x: -2550, z: -150 }, { name: "Jackpot Peak", x: -250, z: -1880 }, { name: "Lake Lucky", x: LAKE.x, z: LAKE.z },
  { name: "Snake Eyes Ridge", x: 700, z: -1700 }, { name: "Busted Flush Mesa", x: -2700, z: -900 },
];

// ---------------------------------------------------------------- noise
function hash(ix: number, iz: number, s: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number, s: number) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, s), b = hash(ix + 1, iz, s), c = hash(ix, iz + 1, s), d = hash(ix + 1, iz + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
/** Fractal value noise, about 0.2..0.8 around 0.5. */
export function fbm(x: number, z: number, s: number, oct: number) {
  let v = 0, a = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { v += a * vnoise(x, z, s + i); n += a; a *= 0.5; x *= 2.03; z *= 2.03; }
  return v / n;
}
export const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- shape
/** Land lobes (centre x, z, radius x, z): the desert, the mountains, the north-east hills, the west hills, the south-west. */
const BLOBS: [number, number, number, number][] = [
  [-2250, -420, 950, 1150], [-300, -1750, 1550, 820], [950, -1250, 650, 600], [-1450, -350, 500, 650], [-1600, 480, 800, 560],
];
const DESERT = { x: -2280, z: -400, rx: 950, rz: 1100 };
/** Flat-topped buttes in the desert: x, z, radius, height. */
const MESAS: [number, number, number, number][] = [[-2700, -900, 120, 48], [-1980, -1020, 90, 36], [-2900, 120, 130, 52], [-2560, 420, 70, 28]];
/** Distance from (x, z) to the city rect (0 inside). */
export const cityOut = (x: number, z: number) => Math.hypot(Math.max(CITY.minX - x, 0, x - CITY.maxX), Math.max(CITY.minZ - z, 0, z - CITY.maxZ));

/** Roughly the distance to the sea in metres: > 0 on land, < 0 at sea. The city's beach edge (z 980) is exact. */
export function coast(x: number, z: number): number {
  let s = Math.min(x - CITY.minX + 320, CITY.maxX + 230 - x, z - CITY.minZ + 320, CITY.maxZ - z);
  for (const [cx, cz, rx, rz] of BLOBS) s = Math.max(s, (1 - Math.hypot((x - cx) / rx, (z - cz) / rz)) * Math.min(rx, rz));
  return s + (fbm(x / 380, z / 380, 11, 3) - 0.5) * 220 * Math.min(1, cityOut(x, z) / 150);
}
/** 1 in the desert, 0 elsewhere, blending over ~300 m. */
export function desertWeight(x: number, z: number): number {
  return smooth(0, 0.3, 1 - Math.hypot((x - DESERT.x) / DESERT.rx, (z - DESERT.z) / DESERT.rz));
}

/** Height before the highways are graded in. */
export function rawHeight(x: number, z: number): number {
  const s = coast(x, z);
  if (s < 0) return Math.max(-40, s * 0.15 - 0.1);
  const f = Math.max(1 - smooth(30, 320, cityOut(x, z)), 1 - smooth(PAD.r, PAD.r + 150, Math.hypot(x - PAD.x, z - PAD.z)));
  if (f >= 1) return 0;
  const inland = smooth(30, 380, s), dw = desertWeight(x, z);
  let relief = 0;
  if (dw < 1) {
    const hills = 67 * Math.pow(fbm(x / 560, z / 560, 3, 3), 1.4) + 9 * fbm(x / 130, z / 130, 5, 2);
    const spine = -1800 + 170 * Math.sin(x / 430 + 1);
    const m = smooth(-2000, -1550, x) * (1 - smooth(850, 1350, x)) * (1 - smooth(0, 720, Math.abs(z - spine)));
    let mountains = 110 * Math.exp(-((x + 250) ** 2 + (z + 1880) ** 2) / 420 ** 2);
    if (m > 0) mountains += m * m * (110 + 170 * (1 - Math.abs(2 * fbm(x / 300, z / 300, 9, 3) - 1)));
    relief += (hills + mountains) * (1 - dw);
  }
  if (dw > 0) {
    const dunes = 3 + 14 * Math.sin(x * 0.013 + z * 0.006 + 4 * fbm(x / 700, z / 700, 13, 2)) ** 2 * fbm(x / 400, z / 400, 15, 2) + 4 * fbm(x / 120, z / 120, 17, 2);
    let mesa = 0;
    for (const [mx, mz, r, hh] of MESAS) {
      const d = Math.hypot(x - mx, z - mz);
      if (d < r * 1.2) mesa = Math.max(mesa, hh * smooth(r, r * 0.82, d * (0.9 + 0.2 * fbm(x / 40, z / 40, 19, 2))));
    }
    relief += Math.max(dunes, mesa) * dw;
  }
  let h = Math.min(s, 80) * 0.025 + inland * relief;
  h += (-4 - h) * (1 - smooth(LAKE.r * 0.7, LAKE.r * 1.4, Math.hypot(x - LAKE.x, z - LAKE.z)));
  return h * (1 - f);
}

// ---------------------------------------------------------------- highways
/** Roads out of town: control points, the first one a junction on a city road (shared/town.ts ROADS). */
const HWY_DEFS: { name: string; width: number; pts: [number, number][] }[] = [
  { name: "Dustbowl Hwy", width: 14, pts: [[-1000, 60], [-1110, 60], [-1240, 30], [-1380, -60], [-1530, -70], [-1680, -150], [-1820, -280], [-1980, -290], [-2110, -360], [-2200, -380]] },
  { name: "Coast Rd", width: 12, pts: [[-1000, 880], [-1160, 880], [-1340, 840], [-1520, 760], [-1700, 640], [-1880, 480], [-2040, 300], [-2180, 100], [-2290, -90], [-2330, -215]] },
  { name: "Summit Rd", width: 10, pts: [[0, -1000], [0, -1090], [180, -1170], [-160, -1250], [180, -1340], [-160, -1430], [-210, -1450]] },
  { name: "Lakeview Dr", width: 10, pts: [[1000, -768], [1090, -770], [1170, -860], [1195, -960], [1215, -1010]] },
];
export interface Highway { name: string; width: number; x: number[]; z: number[]; y: number[] }
/** Catmull-Rom through the control points, a sample about every 12 m; the first and last points are kept exactly. */
function curve(pts: [number, number][]) {
  const x = [pts[0][0]], z = [pts[0][1]], at = [0];
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 12));
    for (let k = 1; k <= n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      x.push(k === n ? p2[0] : f(p0[0], p1[0], p2[0], p3[0])); z.push(k === n ? p2[1] : f(p0[1], p1[1], p2[1], p3[1]));
    }
    at.push(x.length - 1);
  }
  return { x, z, at };
}

// ---------------------------------------------------------------- the grid
const H = new Float32Array(NX * NZ);
/** Distance (m, capped at 255) from each grid node to the nearest highway centreline. */
const RD = new Uint8Array(NX * NZ).fill(255);
const bilinear = (g: ArrayLike<number>, x: number, z: number, out: number) => {
  const gx = (x - WORLD.minX) / STEP, gz = (z - WORLD.minZ) / STEP;
  if (!(gx >= 0 && gz >= 0 && gx < NX - 1 && gz < NZ - 1)) return out;
  const ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, i = ix + iz * NX;
  const a = g[i], b = g[i + 1], c = g[i + NX], d = g[i + NX + 1];
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
};
/** Terrain surface height, sea floor included (for drawing). */
export const terrainY = (x: number, z: number) => bilinear(H, x, z, 0);
/** Where feet and wheels go: the terrain, but never below the water line (the pier, wading at the edge). 0 off the grid. */
export const groundY = (x: number, z: number) => Math.max(0, bilinear(H, x, z, 0));
/** Distance to the nearest highway centreline (255 = far). */
export const roadDist = (x: number, z: number) => bilinear(RD, x, z, 255);
/** The height grid, for drawing the terrain and the map. Read only. */
export const HEIGHTS: { h: Float32Array; nx: number; nz: number; step: number } = { h: H, nx: NX, nz: NZ, step: STEP };

for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) H[ix + iz * NX] = rawHeight(WORLD.minX + ix * STEP, WORLD.minZ + iz * STEP);

export const HIGHWAY_LINES: Highway[] = HWY_DEFS.map((d) => {
  const { x, z, at } = curve(d.pts), n = x.length;
  let y = x.map((_, i) => Math.max(0, terrainY(x[i], z[i])));
  for (let pass = 0; pass < 4; pass++) { // smooth along (about +-60 m), the two ends stay put
    const o = y.slice();
    for (let i = 1; i < n - 1; i++) {
      let sum = 0, c = 0;
      for (let k = Math.max(0, i - 5); k <= Math.min(n - 1, i + 5); k++) { sum += o[k]; c++; }
      y[i] = sum / c;
    }
  }
  y = y.map((v) => Math.max(0, v)); // over water: a causeway at the water line
  y[0] = 0;
  // hairpins are flat (both legs meet at one height), then no grade over 22% (clamped from each end in turn)
  const arc = [0];
  for (let i = 1; i < n; i++) arc.push(arc[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]));
  for (let c = 1; c + 1 < d.pts.length; c++) {
    const [ax, az] = d.pts[c - 1], [bx, bz] = d.pts[c], [cx, cz] = d.pts[c + 1];
    if (Math.abs(Math.atan2((bx - ax) * (cz - bz) - (bz - az) * (cx - bx), (bx - ax) * (cx - bx) + (bz - az) * (cz - bz))) < 1.5) continue;
    for (let i = 1; i < n - 1; i++) if (Math.abs(arc[i] - arc[at[c]]) < 45) y[i] = y[at[c]];
  }
  const grade = (i: number, j: number) => { const g = 0.22 * Math.hypot(x[i] - x[j], z[i] - z[j]); y[i] = Math.max(y[j] - g, Math.min(y[j] + g, y[i])); };
  for (let i = 1; i < n - 1; i++) grade(i, i - 1);
  for (let i = n - 2; i > 0; i--) grade(i, i + 1);
  return { name: d.name, width: d.width, x, z, y };
});
/** Highway centrelines as short straight pieces (any angle). Junctions with the city roads are at their first points. */
export const HIGHWAYS: RoadSeg[] = HIGHWAY_LINES.flatMap((l) => l.x.slice(1).map((_, i) => ({ ax: l.x[i], az: l.z[i], bx: l.x[i + 1], bz: l.z[i + 1], width: l.width, name: l.name })));

// grade the highways in: flat across the road and its shoulders, blending back to the land over 24 m
{
  const best = new Float32Array(NX * NZ).fill(Infinity), bestY = new Float32Array(NX * NZ), bestW = new Float32Array(NX * NZ);
  for (const l of HIGHWAY_LINES) for (let i = 0; i + 1 < l.x.length; i++) {
    const ax = l.x[i], az = l.z[i], bx = l.x[i + 1], bz = l.z[i + 1], reach = l.width / 2 + 30;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const gx0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - WORLD.minX) / STEP)), gx1 = Math.min(NX - 1, Math.ceil((Math.max(ax, bx) + reach - WORLD.minX) / STEP));
    const gz0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - WORLD.minZ) / STEP)), gz1 = Math.min(NZ - 1, Math.ceil((Math.max(az, bz) + reach - WORLD.minZ) / STEP));
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) {
      const px = WORLD.minX + gx * STEP, pz = WORLD.minZ + gz * STEP;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)), d = Math.hypot(px - ax - dx * t, pz - az - dz * t), k = gx + gz * NX;
      if (d < best[k]) { best[k] = d; bestY[k] = l.y[i] + (l.y[i + 1] - l.y[i]) * t; bestW[k] = l.width; }
    }
  }
  for (let k = 0; k < H.length; k++) {
    if (best[k] === Infinity) continue;
    RD[k] = Math.min(255, Math.round(best[k]));
    const px = WORLD.minX + (k % NX) * STEP, pz = WORLD.minZ + Math.floor(k / NX) * STEP;
    if (cityOut(px, pz) < 1 || Math.hypot(px - PAD.x, pz - PAD.z) < PAD.r) continue; // the city and the camp stay flat
    H[k] = bestY[k] + (H[k] - bestY[k]) * smooth(bestW[k] / 2 + 7, bestW[k] / 2 + 30, best[k]) /* flat a grid cell past the edge */;
  }
}

/** The nearest highway piece to (x, z) and how far its centreline is. */
export function nearestHighway(x: number, z: number): { road: RoadSeg; dist: number } {
  let road = HIGHWAYS[0], dist = Infinity;
  for (const r of HIGHWAYS) {
    const dx = r.bx - r.ax, dz = r.bz - r.az, t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / (dx * dx + dz * dz)));
    const d = Math.hypot(x - r.ax - dx * t, z - r.az - dz * t);
    if (d < dist) { dist = d; road = r; }
  }
  return { road, dist };
}

// ---------------------------------------------------------------- the sea as walls
/** Water cells next to land, as boxes (runs along x): nothing walks or drives into the sea or the lake. The pier and
 *  the city's own sea (shared/town.ts colliders, south of the beach) are left to the city. */
export const WATER_BOXES: Rect[] = (() => {
  const CX = NX - 1, CZ = NZ - 1, wet = new Uint8Array(CX * CZ);
  for (let cz = 0; cz < CZ; cz++) for (let cx = 0; cx < CX; cx++) {
    const i = cx + cz * NX;
    wet[cx + cz * CX] = Math.max(H[i], H[i + 1], H[i + NX], H[i + NX + 1]) < WATER_Y + 0.15 ? 1 : 0;
  }
  const out: Rect[] = [];
  for (let cz = 0; cz < CZ; cz++) {
    let run = -1;
    for (let cx = 0; cx <= CX; cx++) {
      let keep = false;
      if (cx < CX && wet[cx + cz * CX]) {
        const x = WORLD.minX + cx * STEP, z = WORLD.minZ + cz * STEP;
        const city = x + STEP > CITY.minX && x < CITY.maxX && z >= CITY.maxZ - STEP; // south of the beach: the city's walls
        if (!city) for (let dz = -2; dz <= 2 && !keep; dz++) for (let dx = -2; dx <= 2 && !keep; dx++) {
          const ax = cx + dx, az = cz + dz;
          if (ax >= 0 && az >= 0 && ax < CX && az < CZ && !wet[ax + az * CX]) keep = true;
        }
      }
      if (keep && run < 0) run = cx;
      if (!keep && run >= 0) {
        out.push({ minX: WORLD.minX + run * STEP, maxX: WORLD.minX + cx * STEP, minZ: WORLD.minZ + cz * STEP, maxZ: WORLD.minZ + (cz + 1) * STEP });
        run = -1;
      }
    }
  }
  return out;
})();

// ---------------------------------------------------------------- scenery
export type DecorKind = "cactus" | "scrub" | "rock" | "pine" | "pole" | "deadtree";
export interface Decor { kind: DecorKind; x: number; z: number; ry: number; s: number }
/** Power line along Dustbowl Hwy: pole positions in order (x, z pairs); wires run between neighbours. */
export const POWER_LINE: number[] = [];
/** Cacti, scrub, rocks and dead trees in the desert, pine woods on the hills, power poles. Each is solid except scrub. */
export const DECOR: Decor[] = (() => {
  const out: Decor[] = [], rng = mulberry32(0x15a1d);
  {
    const l = HIGHWAY_LINES[0];
    let acc = 0;
    for (let i = 1; i < l.x.length; i++) {
      const dx = l.x[i] - l.x[i - 1], dz = l.z[i] - l.z[i - 1], len = Math.hypot(dx, dz);
      acc += len;
      if (acc < 44 || cityOut(l.x[i], l.z[i]) < 40 || Math.hypot(l.x[i] - PAD.x, l.z[i] - PAD.z) < PAD.r + 20) continue;
      acc = 0;
      const x = l.x[i] - (dz / len) * 12, z = l.z[i] + (dx / len) * 12;
      POWER_LINE.push(x, z);
      out.push({ kind: "pole", x, z, ry: Math.atan2(dx, dz), s: 1 });
    }
  }
  for (let gz = WORLD.minZ + 11; gz < WORLD.maxZ; gz += 22) for (let gx = WORLD.minX + 11; gx < WORLD.maxX; gx += 22) {
    const x = gx + (rng() - 0.5) * 18, z = gz + (rng() - 0.5) * 18, r = rng(), ry = rng() * 6.283, s = 0.75 + rng() * 0.6;
    if (cityOut(x, z) < 70 || Math.hypot(x - PAD.x, z - PAD.z) < PAD.r + 15 || roadDist(x, z) < 15) continue;
    const h = terrainY(x, z);
    if (h < 1) continue;
    const slope = Math.hypot(terrainY(x + 3, z) - terrainY(x - 3, z), terrainY(x, z + 3) - terrainY(x, z - 3)) / 6;
    if (desertWeight(x, z) > 0.5) {
      if (slope > 0.5) { if (r < 0.06) out.push({ kind: "rock", x, z, ry, s: s * 1.4 }); continue; }
      const kind: DecorKind | null = r < 0.04 ? "cactus" : r < 0.13 ? "scrub" : r < 0.16 ? "rock" : r < 0.168 ? "deadtree" : null;
      if (kind) out.push({ kind, x, z, ry, s });
    } else if (h < 270 && slope < 0.9) {
      const wood = fbm(x / 260, z / 260, 21, 2) > 0.55;
      if (r < (wood ? 0.5 : 0.07)) out.push({ kind: "pine", x, z, ry, s: s * 1.15 });
      else if (r > 0.975) out.push({ kind: "rock", x, z, ry, s });
    }
  }
  return out;
})();
/** Collider radius of a decor piece (0 = walk through). */
export const decorRadius = (d: Decor) => (d.kind === "scrub" ? 0 : d.kind === "rock" ? 1.1 * d.s : d.kind === "pole" ? 0.25 : d.kind === "cactus" ? 0.35 * d.s : 0.4 * d.s);
