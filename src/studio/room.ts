// The dev team's apartment: a Strip tower penthouse from the game (shared/homes.ts "apt-1", its interiorFor() seed, so
// src/world/interior.ts gives it that apartment's colours), re-planned as a studio: a desk cluster, a glass meeting
// corner, a test wall, a lounge with a big TV, a kitchen with a stove and an island, a whiteboard and a reading nook.
// The north wall is floor-to-ceiling glass. Also every spot people use and a grid path finder that keeps them out of
// the furniture. Pure (no three.js), tested in room.test.ts.
import { WALL_T, interiorFor, type Furniture, type Interior, type Room } from "../../shared/interiors";
import { LISTING_BY } from "../../shared/homes";
import type { Rect } from "../../shared/town";
import type { Key } from "./team";

export const B: Rect = { minX: -10, maxX: 10, minZ: -6.5, maxZ: 6.5 };
const T = WALL_T, PI = Math.PI;
const listing = LISTING_BY.get("apt-1")!;
const base = interiorFor(listing.building);
export const HOME_NAME = listing.name;
export const H = base.height;

const f = (kind: Furniture["kind"], x: number, z: number, ry: number, w: number, d: number, h: number): Furniture => {
  const q = Math.abs(Math.sin(ry)) > 0.5; // w x d given facing +Z; the footprint is world-axis
  return { kind, x, z, ry, w: q ? d : w, d: q ? w : d, h };
};

// ---- desks: two rows of five back to back; ry 0 sits facing +Z (the chair is at local z -0.42, the desk top in front)
export const DESK_X = [-3.75, -2.25, -0.75, 0.75, 2.25];
export const DESK_Z = [-3.25, -1.75];
/** Who sits where: row 0 faces the room (south), row 1 faces the windows. "spare" is the hot desk. */
export const DESK_OF: (Key | "spare")[] = ["producer", "art", "perf", "release", "spare", "vehicles", "ai", "combat", "world", "network"];
export const DESKS = DESK_OF.map((who, i) => ({ who, x: DESK_X[i % 5], z: DESK_Z[Math.floor(i / 5)], ry: i < 5 ? 0 : PI }));

/** Meeting room: the north-east corner behind glass; the test wall on the east wall; the kitchen on the west wall. */
export const MEET = { x: 7.5, z: -4.25, glassX: 5, glassZ: -2, doorX: [5.6, 6.8] as const };
export const DINE = { x: -4.4, z: 4.6 };
export const ISLAND: Rect = { minX: -8.05, maxX: -7.15, minZ: 1.7, maxZ: 3.9 };
export const BENCH: Rect = { minX: 9.25, maxX: B.maxX - T / 2, minZ: 0, maxZ: 4.4 };
export const SOFA = { x: -7.5, z: -2.9 };
export const TV = { x: -7.5, z: -5.7, w: 2.1, d: 0.6, h: 1.6 };
export const STOVE = { x: -9.5, z: 3.8 };
/** Wall-mounted: the whiteboard (west wall) and the meeting screen (east wall), centre and size on the wall. */
export const BOARD = { x: B.minX + T / 2, z: -0.8, w: 2.8, y0: 0.9, h: 1.6 };
export const SCREEN = { x: B.maxX - T / 2, z: MEET.z, w: 1.8, y0: 1.0, h: 1.0 };
export const PLANTS = [[-9.4, -6.0], [4.4, -6.0], [9.4, -6.0], [-9.4, 6.0], [9.4, 6.0], [3.0, 6.0]] as const;

const FURNITURE: Furniture[] = [
  ...DESKS.map((d) => f("desk", d.x, d.z, d.ry, 1.5, 1.5, 0.75)),
  f("longtable", MEET.x, MEET.z, 0, 3.2, 1.9, 0.78),
  f("longtable", DINE.x, DINE.z, 0, 3.2, 1.9, 0.78),
  f("rug", -7.5, -4.3, 0, 4.2, 3.2, 0.02),
  f("tv", TV.x, TV.z, 0, TV.w, TV.d, TV.h),
  f("sofa", SOFA.x, SOFA.z, PI, 2.2, 0.9, 0.85),
  f("coffee", -7.5, -4.5, 0, 1.1, 0.6, 0.42),
  f("armchair", -9.3, -4.3, PI / 2, 0.9, 0.9, 0.85),
  f("kitchen", -9.5, 2.2, PI / 2, 2.4, 0.7, 0.95),
  f("stove", STOVE.x, STOVE.z, PI / 2, 0.8, 0.7, 0.95),
  f("fridge", -9.48, 4.75, PI / 2, 0.9, 0.75, 1.9),
  f("bookshelf", -1.0, 6.15, PI, 1.2, 0.4, 1.9),
  f("armchair", 0.4, 5.3, PI, 0.9, 0.9, 0.85),
  f("rug", 8.6, -0.8, 0, 2.2, 1.6, 0.02),
  f("pool", 3.0, 2.8, 0, 2.4, 1.4, 0.85),
  f("jukebox", 4.4, 6.05, PI, 0.9, 0.6, 1.6),
  ...PLANTS.map(([x, z]) => f("plant", x, z, 0, 0.6, 0.6, 1.3)),
  f("lamp", -5.9, -5.9, 0, 0.5, 0.5, 1.6),
  f("lamp", 1.6, 6.0, 0, 0.5, 0.5, 1.6),
  f("lamp", 5.5, -6.0, 0, 0.5, 0.5, 1.6),
];

/** Full-height posts at the two corners of the glass wall. */
const POSTS: Rect[] = [
  { minX: B.minX - T / 2, maxX: B.minX + T / 2 + 0.05, minZ: B.minZ - 0.25, maxZ: B.minZ + T / 2 },
  { minX: B.maxX - T / 2 - 0.05, maxX: B.maxX + T / 2, minZ: B.minZ - 0.25, maxZ: B.minZ + T / 2 },
];
/** The game's Interior for interior.ts: outer walls W, E and S (with the front door); the north side is glass (scene). */
export function studioInterior(): Interior {
  const rooms: Room[] = [
    { kind: "living", minX: B.minX, maxX: MEET.glassX, minZ: B.minZ, maxZ: 0.5 },
    { kind: "living", minX: -4, maxX: MEET.glassX, minZ: 0.5, maxZ: B.maxZ },
    { kind: "study", minX: MEET.glassX, maxX: B.maxX, minZ: B.minZ, maxZ: MEET.glassZ },
    { kind: "open", minX: MEET.glassX, maxX: B.maxX, minZ: MEET.glassZ, maxZ: B.maxZ },
    { kind: "kitchen", minX: B.minX, maxX: -4, minZ: 0.5, maxZ: B.maxZ },
  ];
  const door = { x: 6.5, z: B.maxZ, w: 1.2, axis: "x" as const };
  const e = T / 2;
  const walls: Rect[] = [
    { minX: B.minX - e, maxX: B.minX + e, minZ: B.minZ - e, maxZ: B.maxZ + e },
    { minX: B.maxX - e, maxX: B.maxX + e, minZ: B.minZ - e, maxZ: B.maxZ + e },
    { minX: B.minX - e, maxX: door.x - door.w / 2, minZ: B.maxZ - e, maxZ: B.maxZ + e },
    { minX: door.x + door.w / 2, maxX: B.maxX + e, minZ: B.maxZ - e, maxZ: B.maxZ + e },
    ...POSTS,
  ];
  // a window each side (interior.ts builds every outer side from walls and windows, so the glass side gets one hidden in a corner post)
  const windows = [
    { x: B.minX, z: B.minZ, w: 0.01, axis: "x" as const },
    { x: B.maxX, z: -1.0, w: 1.4, axis: "z" as const },
    { x: B.minX, z: -4.0, w: 1.4, axis: "z" as const },
  ];
  return {
    ...base, name: HOME_NAME, bounds: B, rooms, walls, doors: [door], windows, furniture: FURNITURE, containers: [], spawns: [],
    exit: { x: door.x, z: B.maxZ - 1.2 }, solids: blockers.map((r) => ({ kind: "box" as const, ...r })),
  };
}

// ---- what you can't walk through (before the walker's radius is added)
const rot = (fx: number, fz: number, ry: number, lx: number, lz: number) => [fx + lx * Math.cos(ry) + lz * Math.sin(ry), fz - lx * Math.sin(ry) + lz * Math.cos(ry)] as const;
/** A local rect (in the piece's facing frame) to a world rect; ry is a quarter turn. */
function box(fx: number, fz: number, ry: number, x0: number, x1: number, z0: number, z1: number): Rect {
  const [ax, az] = rot(fx, fz, ry, x0, z0), [bx, bz] = rot(fx, fz, ry, x1, z1);
  return { minX: Math.min(ax, bx), maxX: Math.max(ax, bx), minZ: Math.min(az, bz), maxZ: Math.max(az, bz) };
}
const GLASS = 0.04;
export const blockers: Rect[] = [
  { minX: B.minX - T, maxX: B.minX + T / 2, minZ: B.minZ - T, maxZ: B.maxZ + T },
  { minX: B.maxX - T / 2, maxX: B.maxX + T, minZ: B.minZ - T, maxZ: B.maxZ + T },
  { minX: B.minX - T, maxX: B.maxX + T, minZ: B.maxZ - T / 2, maxZ: B.maxZ + T }, // the front door stays shut
  { minX: B.minX - T, maxX: B.maxX + T, minZ: B.minZ - T, maxZ: B.minZ + T / 2 }, // the window wall
  ...POSTS,
  // the meeting room's glass: the west pane, then the south pane with its doorway
  { minX: MEET.glassX - GLASS, maxX: MEET.glassX + GLASS, minZ: B.minZ, maxZ: MEET.glassZ + GLASS },
  { minX: MEET.glassX - GLASS, maxX: MEET.doorX[0], minZ: MEET.glassZ - GLASS, maxZ: MEET.glassZ + GLASS },
  { minX: MEET.doorX[1], maxX: B.maxX, minZ: MEET.glassZ - GLASS, maxZ: MEET.glassZ + GLASS },
  ISLAND, BENCH,
  ...FURNITURE.flatMap((p): Rect[] => {
    switch (p.kind) {
      case "rug": return [];
      case "desk": return [box(p.x, p.z, p.ry, -0.75, 0.75, 0, 0.75), box(p.x, p.z, p.ry, -0.25, 0.25, -0.67, -0.17)];
      case "longtable": return [box(p.x, p.z, 0, -1.5, 1.5, -0.45, 0.45), ...[-0.8, 0.8].flatMap((x) => [-0.72, 0.72].map((z) => box(p.x, p.z, 0, x - 0.23, x + 0.23, z - 0.23, z + 0.23)))];
      default: return [{ minX: p.x - p.w / 2, maxX: p.x + p.w / 2, minZ: p.z - p.d / 2, maxZ: p.z + p.d / 2 }];
    }
  }),
];

// ---- spots
export type Area = "desk" | "test" | "meet" | "sofa" | "lounge" | "read" | "dine" | "stove" | "coffee" | "chat" | "window" | "board" | "plant";
export interface Spot {
  id: string; area: Area; x: number; z: number; ry: number;
  /** Where you walk to; a seat is then a short hop away (you never walk through a chair). */
  ax: number; az: number;
  /** Seats: the seat top's height. */
  seat?: number;
}
const face = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);
const stand = (id: string, area: Area, x: number, z: number, ry: number): Spot => ({ id, area, x, z, ry, ax: x, az: z });
/** A seat at local (lx, lz) of a piece at (fx, fz) facing ry; approach at local (ax, az). */
function seat(id: string, area: Area, fx: number, fz: number, ry: number, lx: number, lz: number, ax: number, az: number, top: number): Spot {
  const [x, z] = rot(fx, fz, ry, lx, lz), [sx, sz] = rot(fx, fz, ry, ax, az);
  return { id, area, x, z, ry, ax: sx, az: sz, seat: top };
}
/** Chairs at a long table: (±0.8, ∓0.72) facing in, reached from beside them. */
const tableSeats = (id: string, area: Area, fx: number, fz: number): Spot[] => [-1, 1].flatMap((side) => [-0.8, 0.8].map((lx) =>
  seat(`${id}${side < 0 ? "n" : "s"}${lx < 0 ? "w" : "e"}`, area, fx, fz, side < 0 ? 0 : PI, side < 0 ? lx : -lx, -0.7, side < 0 ? lx + 0.55 * Math.sign(lx) : -lx - 0.55 * Math.sign(lx), -0.8, 0.45)));

export const SPOTS: Spot[] = [
  ...DESKS.map((d, i) => seat(`desk${i}`, "desk", d.x, d.z, d.ry, 0, -0.36, 0.62, -0.42, 0.47)),
  ...[0.55, 1.65, 2.75, 3.85].map((z, i) => stand(`test${i}`, "test", 8.65, z, PI / 2)),
  ...tableSeats("meet", "meet", MEET.x, MEET.z),
  stand("meetE", "meet", 9.45, MEET.z, -PI / 2), stand("meetW", "meet", 5.55, MEET.z, PI / 2),
  ...[-0.6, 0, 0.6].map((lx, i) => seat(`sofa${i}`, "sofa", SOFA.x, SOFA.z, PI, lx, 0.06, lx, 0.85, 0.535)),
  seat("armchair", "lounge", -9.3, -4.3, PI / 2, 0, 0.06, 0, 0.85, 0.535),
  seat("reading", "read", 0.4, 5.3, PI, 0, 0.06, 0, 0.85, 0.535),
  ...tableSeats("dine", "dine", DINE.x, DINE.z),
  stand("stove", "stove", -8.6, STOVE.z, -PI / 2),
  stand("coffee", "coffee", -7.6, 1.25, 0),
  stand("chat0", "chat", -6.8, 2.3, -PI / 2), stand("chat1", "chat", -6.8, 3.3, -PI / 2), stand("chat2", "chat", -7.6, 4.35, PI),
  ...[-4.0, 0.0, 3.6].map((x, i) => stand(`window${i}`, "window", x, -5.8, PI)),
  stand("board0", "board", -9.0, BOARD.z - 0.6, -PI / 2), stand("board1", "board", -9.0, BOARD.z + 0.6, -PI / 2),
  // where you stand to water each plant (beside it, clear of the TV, armchair and walls)
  ...([[-9.4, -5.25], [4.4, -5.25], [8.65, -6.0], [-8.65, 6.0], [8.65, 6.0], [3.0, 5.25]] as const).map(([x, z], i) => stand(`plant${i}`, "plant", x, z, face(x, z, PLANTS[i][0], PLANTS[i][1]))),
];
export const SPOT = new Map(SPOTS.map((s) => [s.id, s]));
export const deskSpot = (i: number) => SPOT.get(`desk${i}`)!;

// ---- paths: A* on a 0.2 m grid with the walker's radius added to every blocker, then pulled straight
export const RADIUS = 0.25;
const CELL = 0.2, GX = Math.round((B.maxX - B.minX) / CELL), GZ = Math.round((B.maxZ - B.minZ) / CELL);
const grown = blockers.map((r) => ({ minX: r.minX - RADIUS, maxX: r.maxX + RADIUS, minZ: r.minZ - RADIUS, maxZ: r.maxZ + RADIUS }));
export const free = (x: number, z: number) => !grown.some((r) => x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ);
const solid = new Uint8Array(GX * GZ);
for (let i = 0; i < GX; i++) for (let j = 0; j < GZ; j++) solid[i + j * GX] = free(B.minX + (i + 0.5) * CELL, B.minZ + (j + 0.5) * CELL) ? 0 : 1;

/** Does the straight walk from a to b stay clear of every grown blocker? (slab test per box) */
export function clear(ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax, dz = bz - az;
  for (const r of grown) {
    let t0 = 0, t1 = 1;
    for (const [p, d, lo, hi] of [[ax, dx, r.minX, r.maxX], [az, dz, r.minZ, r.maxZ]] as const) {
      if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) { t0 = 2; break; } continue; }
      let a = (lo - p) / d, b = (hi - p) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 >= t1) break;
    }
    if (t0 < t1) return false;
  }
  return true;
}

const cellOf = (x: number, z: number) => {
  const i = Math.min(GX - 1, Math.max(0, Math.floor((x - B.minX) / CELL))), j = Math.min(GZ - 1, Math.max(0, Math.floor((z - B.minZ) / CELL)));
  return i + j * GX;
};
const cx = (c: number) => B.minX + ((c % GX) + 0.5) * CELL, cz = (c: number) => B.minZ + (Math.floor(c / GX) + 0.5) * CELL;

/** The nearest open cell to (x, z) that a straight step from (x, z) reaches. */
function openNear(x: number, z: number): number {
  const c0 = cellOf(x, z);
  if (!solid[c0] && clear(x, z, cx(c0), cz(c0))) return c0;
  let best = -1, bd = Infinity;
  for (let c = 0; c < GX * GZ; c++) {
    if (solid[c]) continue;
    const d = (cx(c) - x) ** 2 + (cz(c) - z) ** 2;
    if (d < bd && d < 4 && clear(x, z, cx(c), cz(c))) { bd = d; best = c; }
  }
  return best < 0 ? c0 : best;
}

const g = new Float32Array(GX * GZ), from = new Int32Array(GX * GZ), shut = new Uint8Array(GX * GZ);
/** Waypoints [x0, z0, x1, z1, ...] from a to b, ending exactly at b; just [b] when the way is straight and clear. */
export function findPath(ax: number, az: number, bx: number, bz: number): number[] {
  if (clear(ax, az, bx, bz)) return [bx, bz];
  const s = openNear(ax, az), e = openNear(bx, bz);
  g.fill(Infinity); from.fill(-1); shut.fill(0);
  const open: number[] = [s], h = (c: number) => { const ex = Math.abs((c % GX) - (e % GX)), ez = Math.abs(Math.floor(c / GX) - Math.floor(e / GX)); return Math.max(ex, ez) + 0.414 * Math.min(ex, ez); };
  const fs = new Float32Array(GX * GZ).fill(Infinity);
  g[s] = 0; fs[s] = h(s);
  while (open.length) {
    let k = 0;
    for (let q = 1; q < open.length; q++) if (fs[open[q]] < fs[open[k]]) k = q;
    const c = open[k];
    open[k] = open[open.length - 1]; open.pop();
    if (c === e) break;
    if (shut[c]) continue;
    shut[c] = 1;
    const i = c % GX, j = Math.floor(c / GX);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= GX || nj >= GZ) continue;
      const n = ni + nj * GX;
      if (solid[n] || shut[n] || (di && dj && (solid[i + di + j * GX] || solid[i + nj * GX]))) continue; // no corner cutting
      const ng = g[c] + (di && dj ? 1.414 : 1);
      if (ng < g[n]) { g[n] = ng; fs[n] = ng + h(n); from[n] = c; open.push(n); }
    }
  }
  if (from[e] < 0 && e !== s) return [bx, bz]; // shortcut: no way round (never for the spots, room.test.ts); walk straight
  const cells: number[] = [];
  for (let c = e; c >= 0; c = from[c]) { cells.push(c); if (c === s) break; }
  cells.reverse();
  const pts: number[] = [ax, az, ...cells.flatMap((c) => [cx(c), cz(c)]), bx, bz];
  // pull the string: from each kept point jump to the furthest point still in a clear straight line
  const out: number[] = [];
  let p = 0;
  const n = pts.length / 2;
  while (p < n - 1) {
    let q = n - 1;
    while (q > p + 1 && !clear(pts[p * 2], pts[p * 2 + 1], pts[q * 2], pts[q * 2 + 1])) q--;
    out.push(pts[q * 2], pts[q * 2 + 1]);
    p = q;
  }
  return out;
}
