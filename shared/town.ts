// The town outside the casino: pure data shared by server (bounds, dealership) and client (world, traffic).
// CONTRACT FIRST: export names and shapes here are what room.ts, the dealership, vehicles and town life
// compile against. The town agent fills in districts/buildings; keep these exports and their shapes.

import { overlaps, type Collider } from "./colliders";
import { ARENA, FLOOR } from "./layout";

/** The whole walkable / drivable world. The casino interior (FLOOR) sits near the middle-north. */
export const TOWN_BOUNDS = { minX: -500, maxX: 500, minZ: -480, maxZ: 520 };

/** Casino front wall line (the inside doors are at FLOOR.maxZ + 2.4 in casino.ts). */
const FRONT_Z = FLOOR.maxZ + 2.4;
const DOOR_HALF = 3;

/** Just outside the casino entrance, facing south (away from the doors). */
export const CASINO_EXIT = { x: 0, z: FRONT_Z + 6, ry: 0 };

/** Road centre lines. A grid of avenues plus a ring road. */
export const ROADS: { ax: number; az: number; bx: number; bz: number; width: number }[] = [];
{
  const W = 12;
  // east-west streets
  for (const z of [60, 160, 260, 360, 460, -60, -160, -260, -360]) ROADS.push({ ax: -460, az: z, bx: 460, bz: z, width: W });
  // north-south avenues (skip the casino block between z -60..60 for x = 0 lane)
  for (const x of [-400, -300, -200, -100, 100, 200, 300, 400]) ROADS.push({ ax: x, az: -440, bx: x, bz: 480, width: W });
  ROADS.push({ ax: 0, az: 60, bx: 0, bz: 480, width: 14 }); // the Strip, straight out of the casino
  ROADS.push({ ax: 0, az: -440, bx: 0, bz: -60, width: W });
  // ring road
  ROADS.push({ ax: -460, az: -440, bx: 460, bz: -440, width: 16 }, { ax: -460, az: 480, bx: 460, bz: 480, width: 16 });
  ROADS.push({ ax: -460, az: -440, bx: -460, bz: 480, width: 16 }, { ax: 460, az: -440, bx: 460, bz: 480, width: 16 });
  // short drive from the casino doors to the first street
  ROADS.push({ ax: 0, az: FRONT_Z + 4, bx: 0, bz: 60, width: 10 });
}

/** Uncle Buckle's car dealership: on the first street east of the casino drive. */
export const DEALERSHIP = (() => {
  const x = 60, z = 92, ry = Math.PI; // front faces north, towards the street at z = 60
  const showroom = { minX: x - 12, maxX: x + 12, minZ: z - 9, maxZ: z + 9 };
  const lot: { x: number; z: number; ry: number }[] = [];
  // two rows of four, west of the showroom, nose to the street
  for (let i = 0; i < 8; i++) lot[i] = { x: x - 34 + (i % 4) * 4.5, z: z - 12 + Math.floor(i / 4) * 8, ry: Math.PI };
  return { x, z, ry, showroom, lot };
})();

/** Thin walls around the casino interior with a gap at the entrance, so the old FLOOR clamp isn't needed. */
function casinoShell(): Collider[] {
  const t = 0.6, m = 0.2;
  const b = (minX: number, maxX: number, minZ: number, maxZ: number): Collider => ({ kind: "box", minX, maxX, minZ, maxZ });
  return [
    b(FLOOR.minX - m - t, FLOOR.maxX + m + t, FLOOR.minZ - m - t, FLOOR.minZ - m), // north
    b(FLOOR.minX - m - t, FLOOR.minX - m, FLOOR.minZ - m, FRONT_Z), // west
    b(FLOOR.maxX + m, FLOOR.maxX + m + t, FLOOR.minZ - m, FRONT_Z), // east
    b(FLOOR.minX - m - t, -DOOR_HALF, FRONT_Z - t / 2, FRONT_Z + t / 2), // front, left of doors
    b(DOOR_HALF, FLOOR.maxX + m + t, FRONT_Z - t / 2, FRONT_Z + t / 2), // front, right of doors
  ];
}

/** Every solid outside thing (building footprints, casino shell, fences). Filled in by the town generator. */
export const TOWN_COLLIDERS: Collider[] = [
  ...casinoShell(),
  // the job arena building east of the casino (players only get inside on a job)
  { kind: "box", minX: ARENA.minX - 1, maxX: ARENA.maxX + 1, minZ: ARENA.minZ - 1, maxZ: ARENA.maxZ + 1 },
];

// ---- broad phase: 16 m grid ----
const CELL = 16;
let grid: Map<number, Collider[]> | null = null;
let builtFor = -1;
const key = (cx: number, cz: number) => cx * 100003 + cz;
function cellsOf(c: Collider): [number, number, number, number] {
  const [minX, maxX, minZ, maxZ] = c.kind === "box" ? [c.minX, c.maxX, c.minZ, c.maxZ] : [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r];
  return [Math.floor(minX / CELL), Math.floor(maxX / CELL), Math.floor(minZ / CELL), Math.floor(maxZ / CELL)];
}
function buildGrid() {
  grid = new Map();
  builtFor = TOWN_COLLIDERS.length;
  for (const c of TOWN_COLLIDERS) {
    const [x0, x1, z0, z1] = cellsOf(c);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = key(cx, cz);
      let l = grid.get(k);
      if (!l) grid.set(k, (l = []));
      l.push(c);
    }
  }
}
const out: Collider[] = [];
const seen = new Set<Collider>();
/** Colliders that might touch a circle at (x, z) radius r. The returned array is reused: copy it to keep it. */
export function townCollidersNear(x: number, z: number, r: number): Collider[] {
  if (!grid || builtFor !== TOWN_COLLIDERS.length) buildGrid();
  out.length = 0;
  seen.clear();
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      const l = grid!.get(key(cx, cz));
      if (l) for (const c of l) if (!seen.has(c) && overlaps(c, x, z, r)) { seen.add(c); out.push(c); }
    }
  return out;
}

/** Inside the casino building. */
export function isIndoors(x: number, z: number): boolean {
  return x >= FLOOR.minX - 1 && x <= FLOOR.maxX + 1 && z >= FLOOR.minZ - 1 && z <= FRONT_Z;
}

/** A random point on a sidewalk (beside a road), for pedestrians. */
export function randomSidewalkPoint(rng: () => number): { x: number; z: number; ry: number } {
  const r = ROADS[Math.floor(rng() * ROADS.length)];
  const t = rng(), side = rng() < 0.5 ? -1 : 1;
  const dx = r.bx - r.ax, dz = r.bz - r.az, len = Math.hypot(dx, dz) || 1;
  const off = r.width / 2 + 1.5;
  return { x: r.ax + dx * t + (-dz / len) * off * side, z: r.az + dz * t + (dx / len) * off * side, ry: Math.atan2(dx, dz) };
}
