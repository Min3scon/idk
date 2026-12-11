// The city around the casino: roads, blocks, buildings, props, places and their colliders. Pure data, no DOM/three.
// Same units as layout.ts (1 unit ≈ 1 m, X right/east, Z towards the camera/south, Y up). The ground is flat (y = 0).
// Everything is generated deterministically from one seed, so client and server agree on every collider.
//
// About 2 km across (north is up = -Z). The casino (FLOOR), Lucky Lane (z 60), the Strip (x 0) and the dealership
// stay exactly where the old 400 m town had them; that town is now the Casino Strip district in the middle.
//
//  z=-1000 +======================== Outer Loop =========================================+
//          |OUT-|                    THE HILLS (mansions on big lots)                      |
//  z= -512 |SKI-|=========+================ Big Wheel Hwy (ring) ================+=========|
//          |RTS |OLD TOWN | old town      | downtown  [FORTUNE PARK] | downtown  | east    |
//  z= -256 |    |         +---------------+-----------+--------------+           | suburbs |
//          |trlr|OLD TOWN | CASINO STRIP (the old town: casino, Wobbly Flamingo) | DOWNTWN |         |
//  z=   60 |====|=========|========== Lucky Lane =========================================|
//          |    | SUBURBS        | strip: motel, dealership, duck pond |  SUBURBS          |
//  z=  316 |    |                |---------- Sundown Blvd -------------|                   |
//  z=  572 |    |=========================== Big Wheel Hwy ===========+=====================|
//          |    | SUBURBS                       |S|                    | DOCKS & INDUSTRY  |
//  z=  880 |==================================== Seaside Drive ==================================|
//          |  beach, boardwalk                  [pier]                | quays, cranes     |
//  z=  980 ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~ sea ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
//        x=-1000 -768  -512          -256       0       256           512        768      1000

import { overlaps, type Collider } from "./colliders";
import { ARENA, FLOOR } from "./layout";
import { BEACH_NAMES, PLACE_NAMES, SHOP_NAMES, STREETS, STRIP_NAMES, TOWER_NAMES, WAREHOUSE_NAMES } from "./city/names";
import { DECOR, PAD, WATER_BOXES, WATER_Y, WORLD, decorRadius, desertWeight, terrainY } from "./terrain";

export interface Rect { minX: number; maxX: number; minZ: number; maxZ: number }
export interface RoadSeg { ax: number; az: number; bx: number; bz: number; width: number; name: string }
export interface SidewalkSeg { ax: number; az: number; bx: number; bz: number; width: number }

export type District =
  | "casino" | "strip" | "downtown" | "oldtown" | "suburb" | "hills" | "beach" | "industrial" | "outskirts" | "desert"
  // old names, no longer produced by districtOf (kept so older callers still type-check)
  | "plaza" | "midtown" | "park" | "edge";
export type BuildingStyle =
  | "tower" | "office" | "shop" | "apartment" | "house" | "warehouse" | "hotel" | "motel" | "diner" | "chapel"
  | "gas" | "pawn" | "shack" | "stadium"
  | "mansion" | "trailer" | "bank" | "police" | "hospital";
/** 0 = front faces +Z (south), 1 = +X (east), 2 = -Z (north), 3 = -X (west). */
export type Facing = 0 | 1 | 2 | 3;

export interface TownBuilding {
  x: number; z: number; w: number; d: number; h: number;
  style: BuildingStyle;
  district: District;
  color: number;
  trim: number;
  front: Facing;
  /** Sign text (drawn from a shared atlas); neon signs glow, others are painted. */
  sign?: string;
  signColor?: string;
  neon?: boolean;
  /** Random per-building number the renderer uses for window patterns, roof clutter, etc. */
  seed: number;
}

export type PropKind =
  | "tree" | "pine" | "palm" | "bush" | "lamp" | "hydrant" | "bench" | "container" | "dumpster" | "umbrella"
  | "lifeguard" | "pump" | "canopyPost" | "rock" | "billboard" | "fountain" | "bandstand" | "valet" | "pylon" | "column"
  | "crane" | "watertower" | "atm" | "cone" | "meter" | "fence" | "sign" | "phonebox";
export interface TownProp { kind: PropKind; x: number; z: number; ry: number; s: number; color?: number }

export type AreaKind = "lawn" | "park" | "path" | "sand" | "lot" | "parking" | "plaza" | "yard" | "pond" | "carpet" | "dirt" | "boardwalk";
export interface TownArea extends Rect { kind: AreaKind }

export type PlaceKind =
  | "convenience" | "gun" | "clothes" | "shoes" | "diner" | "bar" | "jeweller" | "barber" | "bank" | "atm" | "gas" | "spray"
  | "chop" | "hospital" | "police" | "realestate" | "house" | "sharkOffice" | "casino" | "dealership" | "pawn" | "hardware" | "garden";
/** A place you can walk into or use. (x, z) is its building, `door` the spot to stand on, `lot` its property (centre
 *  and size). ry is the way the front faces (0 = +Z). Houses for sale carry a price. */
export interface Place {
  id: string; kind: PlaceKind; name: string; district: District;
  x: number; z: number; ry: number;
  door: { x: number; z: number };
  lot: { x: number; z: number; w: number; d: number };
  price?: number;
}

/** The whole walkable/drivable world: the island (shared/terrain.ts). The sea is solid (colliders) except for the pier. */
export const TOWN_BOUNDS: Rect = WORLD;
/** The city on its flat basin, down to the beach and the pier. Its sea starts at SEA_Z. */
export const CITY_BOUNDS: Rect = { minX: -1024, maxX: 1024, minZ: -1024, maxZ: 1060 };
export const SEA_Z = 980;
const RV_AT = { x: PAD.x + 15, z: PAD.z - 15, ry: Math.PI / 2 };
export const CITY_SEED = 0x10cb1;

// ---------------------------------------------------------------- casino building
/** The casino building shell (interior FLOOR plus walls), outer faces. The south face holds the entrance. */
export const CASINO_SHELL: Rect = { minX: FLOOR.minX - 1.5, maxX: FLOOR.maxX + 1.5, minZ: FLOOR.minZ - 1.5, maxZ: FLOOR.maxZ + 3.4 };
/** Entrance gap (matches casino.ts: south wall at FLOOR.maxZ + 2.4, door gap ±2.6 around SPAWN.x = 0). */
export const CASINO_DOOR = { x: 0, halfWidth: 3, z: FLOOR.maxZ + 2.4 };
/** Interior (for atmosphere switching): the floor plus the entrance hall up to the doors. */
const INDOOR: Rect = { minX: FLOOR.minX - 0.5, maxX: FLOOR.maxX + 0.5, minZ: FLOOR.minZ - 0.5, maxZ: CASINO_DOOR.z + 0.25 };
export function isIndoors(x: number, z: number): boolean {
  return x > INDOOR.minX && x < INDOOR.maxX && z > INDOOR.minZ && z < INDOOR.maxZ;
}
/** Off the land (Z19): in the sea or a lake, or off the island (an interior slot's spot while not inside one). The pier
 *  stands over the sea, so it counts as land. */
export function offLand(x: number, z: number): boolean {
  if (x < WORLD.minX || x > WORLD.maxX || z < WORLD.minZ || z > WORLD.maxZ) return true;
  if (Math.abs(x) < 7 && z > SEA_Z - 8 && z < SEA_Z + 72) return false; // Lucky Pier (generateTown: PW 7, PEND SEA_Z + 72)
  return terrainY(x, z) < WATER_Y;
}
/** Just outside the entrance, facing away from the casino (ry 0 = facing +Z). */
export const CASINO_EXIT = { x: 0, z: 30, ry: 0 };

// ---------------------------------------------------------------- dealership plot
/** Car dealership plot across Lucky Lane from the casino, east of the Strip. Left EMPTY here: the dealership module
 *  (shared/dealership.ts) adds its own building and colliders. Showroom at the back, 8 parking slots in front facing
 *  the road (ry π = facing -Z, towards the casino). */
export const DEALERSHIP = {
  x: 60, z: 92, ry: Math.PI,
  plot: { minX: 34, maxX: 86, minZ: 72, maxZ: 118 } as Rect,
  showroom: { minX: 42, maxX: 78, minZ: 95, maxZ: 113 } as Rect,
  lot: Array.from({ length: 8 }, (_, i) => ({ x: 39 + i * 6, z: 81, ry: Math.PI })),
};

// ---------------------------------------------------------------- arterial roads
/** Casino frontage road (E-W) that the casino doors face. */
export const FRONT_Z = 60;
const OUTER = 1000, SEASIDE_Z = 880;
/** The ring highway around the centre. */
const RING = { minX: -512, maxX: 512, minZ: -512, maxZ: 572 };
/** Arterial grid lines: x of north-south roads, z of east-west roads. Cells between them are split by local streets. */
const XS = [-OUTER, -768, -512, -256, 0, 256, 512, 768, OUTER];
const ZS = [-OUTER, -768, -512, -256, FRONT_Z, 316, 572, SEASIDE_Z];
/** The downtown cell left whole for Fortune Park. */
const PARK_CELL = { x0: 256, z0: -512 };
const ns = (x: number, z0: number, z1: number, width: number, name: string): RoadSeg => ({ ax: x, az: z0, bx: x, bz: z1, width, name });
const ew = (z: number, x0: number, x1: number, width: number, name: string): RoadSeg => ({ ax: x0, az: z, bx: x1, bz: z, width, name });
const ARTERIALS: RoadSeg[] = (() => {
  const G = RING, O = OUTER, S = SEASIDE_Z;
  return [
    ew(G.minZ, G.minX, G.maxX, 24, "Big Wheel Hwy"), ew(G.maxZ, G.minX, G.maxX, 24, "Big Wheel Hwy"),
    ns(G.minX, G.minZ, G.maxZ, 24, "Big Wheel Hwy"), ns(G.maxX, G.minZ, G.maxZ, 24, "Big Wheel Hwy"),
    ew(-O, -O, O, 12, "Outer Loop"), ns(-O, -O, S, 12, "Outer Loop"), ns(O, -O, S, 12, "Outer Loop"),
    ew(S, -O, O, 16, "Seaside Drive"),
    ns(-768, -O, S, 16, "Tumbleweed Rd"),
    ns(-512, -O, G.minZ, 16, "Westgate Ave"), ns(-512, G.maxZ, S, 16, "Westgate Ave"),
    ns(-256, -O, S, 18, "Penny Ave"),
    ns(0, -O, -256, 16, "Uptown Ave"), ns(0, FRONT_Z, S, 16, "The Strip"),
    ns(256, -O, S, 18, "Dollar Ave"),
    ns(512, -O, G.minZ, 16, "Eastgate Ave"), ns(512, G.maxZ, S, 16, "Eastgate Ave"),
    ns(768, -O, S, 16, "Payday Pkwy"),
    ew(-768, -O, O, 16, "Ridgeway"),
    ew(G.minZ, -O, G.minX, 16, "Northgate Rd"), ew(G.minZ, G.maxX, O, 16, "Northgate Rd"),
    ew(-256, -O, O, 18, "High Roller Blvd"),
    ew(FRONT_Z, -O, -256, 16, "Lucky Lane"), ew(FRONT_Z, -256, 256, 14, "Lucky Lane"), ew(FRONT_Z, 256, O, 16, "Lucky Lane"),
    ew(316, -O, O, 18, "Sundown Blvd"),
    ew(G.maxZ, -O, G.minX, 16, "Southgate Rd"), ew(G.maxZ, G.maxX, O, 16, "Southgate Rd"),
  ];
})();

// ---------------------------------------------------------------- districts (zoning)
/** District of a point, by zone: the edges of the zones run along arterials (and the casino block's streets). */
export function districtOf(x: number, z: number): District {
  if (x < CITY_BOUNDS.minX || x > CITY_BOUNDS.maxX || z < CITY_BOUNDS.minZ) return desertWeight(x, z) > 0.5 ? "desert" : z < CITY_BOUNDS.minZ ? "hills" : "outskirts";
  if (z > SEASIDE_Z) return x > RING.maxX ? "industrial" : "beach";
  if (x < -768) return "outskirts";
  if (z < RING.minZ) return "hills";
  if (x > RING.maxX && z > RING.maxZ) return "industrial";
  if (Math.abs(x) < 256 && z > -256 && z < 316) return Math.abs(x) < 100 && z > -60 && z < FRONT_Z ? "casino" : "strip";
  if (x < 768 && (z < -256 || (z < FRONT_Z && Math.abs(x) > 256))) return x > 0 ? "downtown" : "oldtown";
  return "suburb";
}
/** Local street layout per district: [streets across x, streets across z, width, jitter]. */
const CUTS: Partial<Record<District, [number, number, number, number]>> = {
  downtown: [3, 3, 12, 6], oldtown: [4, 4, 10, 9], suburb: [2, 3, 10, 10], hills: [2, 2, 10, 14], outskirts: [1, 2, 10, 12], industrial: [2, 2, 12, 8],
};
/** Frontage lots per district: [depth, min width, max width, gap between lots]. */
const LOTS: Partial<Record<District, [number, number, number, number]>> = {
  strip: [30, 20, 34, 3], downtown: [28, 26, 40, 4], oldtown: [16, 9, 15, 0], suburb: [32, 22, 30, 0], hills: [52, 44, 60, 0], outskirts: [24, 16, 26, 4], industrial: [40, 34, 52, 6],
};

/** Bush collider radius per unit of prop scale (src/world/town.ts draws an ico of radius 0.9 * s; the leafy rim gives a little). */
const BUSH_R = 0.75;
/** Bush top per unit of scale (src/world/town.ts: crown centred at 0.4 * s, 0.7 * s tall): low enough to vault. */
const BUSH_H = 0.75;
/** Sidewalk width beside every road. */
export const SIDEWALK_W = 4;

// ---------------------------------------------------------------- geometry helpers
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
const rectOverlap = (a: Rect, b: Rect, m = 0) => a.minX < b.maxX + m && a.maxX > b.minX - m && a.minZ < b.maxZ + m && a.maxZ > b.minZ - m;
function pointSegDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
/** Outward normal of each Facing. */
const FACE: readonly (readonly [number, number])[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

const PALETTES: Record<string, number[]> = {
  tower: [0x3a4f7a, 0x2f6d7a, 0x6a5a8a, 0x4a4f5a, 0x7a6a5a, 0x2f3f5f, 0x5a7a9a],
  strip: [0xff4fa3, 0x7a3fbf, 0x1fb5a8, 0xffb13d, 0xd7263d, 0x3f6fff, 0xb83fff],
  shop: [0xe8b27a, 0xd97a5a, 0x9ab87a, 0x7ab8c8, 0xe8d07a, 0xc88ab8, 0xb8b8a8, 0xe89a9a],
  oldtown: [0xb8553a, 0xc87a4a, 0x8a4a3a, 0xd8b88a, 0x6a7a5a, 0xa86a5a, 0xe8d0a8],
  house: [0xf5e0b0, 0xb8e0f0, 0xf0b8c8, 0xc8f0b8, 0xf0d8a0, 0xd8c8f0, 0xffffff, 0xf5c08a],
  mansion: [0xfff8ee, 0xf0e8d8, 0xe8f0f8, 0xf8e8e0, 0xd8e8d0],
  trailer: [0xd8d8d0, 0xa8c8d8, 0xe8d8a8, 0xc8a888, 0xb8c8a8],
  warehouse: [0x8a8f96, 0x7a6a5a, 0x5a6a7a, 0x9a8a6a, 0x6a7a6a],
  roof: [0x8a3a2a, 0x3a3a4a, 0x5a2a1a, 0x2a4a5a, 0x6a2a3a],
};
const NEON = ["#ff3fbf", "#3ff6ff", "#fff35c", "#7dff5c", "#ff8c1a", "#ffffff"];

// ---------------------------------------------------------------- generation
export interface TownData {
  buildings: TownBuilding[];
  props: TownProp[];
  areas: TownArea[];
  colliders: Collider[];
  /** Named spots for map labels (districts, landmarks). */
  places: { name: string; x: number; z: number }[];
  blocks: (Rect & { district: District })[];
  roads: RoadSeg[];
  placeList: Place[];
}
interface Block extends Rect { district: District; side: RoadSeg[] }
interface Lot { x: number; z: number; w: number; d: number; front: Facing; district: District; road: RoadSeg }

export function generateTown(seed: number = CITY_SEED): TownData {
  const rng = mulberry32(seed);
  const R = (a: number, b: number) => a + (b - a) * rng();
  const pick = <T>(a: readonly T[]) => a[Math.floor(rng() * a.length)];
  const buildings: TownBuilding[] = [];
  const props: TownProp[] = [];
  const areas: TownArea[] = [];
  const colliders: Collider[] = [];
  const places: { name: string; x: number; z: number }[] = [];
  const blocks: Block[] = [];
  const roads: RoadSeg[] = [...ARTERIALS];
  const box = (minX: number, maxX: number, minZ: number, maxZ: number, h?: number): Collider => (h ? { kind: "box", minX, maxX, minZ, maxZ, h } : { kind: "box", minX, maxX, minZ, maxZ });
  const circle = (x: number, z: number, r: number, h?: number): Collider => (h ? { kind: "circle", x, z, r, h } : { kind: "circle", x, z, r });

  // "taken" footprints, bucketed in 32 m cells (generation only)
  const B = CITY_BOUNDS, W = TOWN_BOUNDS, TG = 32, TW = Math.ceil((W.maxX - W.minX) / TG) + 1, TH = Math.ceil((W.maxZ - W.minZ) / TG) + 1;
  const takenCells: Rect[][] = Array.from({ length: TW * TH }, () => []);
  const eachCell = (q: Rect, m: number, fn: (c: Rect[]) => boolean | void) => {
    const gx0 = Math.max(0, Math.floor((q.minX - m - W.minX) / TG)), gx1 = Math.min(TW - 1, Math.floor((q.maxX + m - W.minX) / TG));
    const gz0 = Math.max(0, Math.floor((q.minZ - m - W.minZ) / TG)), gz1 = Math.min(TH - 1, Math.floor((q.maxZ + m - W.minZ) / TG));
    for (let gz = gz0; gz <= gz1; gz++) for (let gx = gx0; gx <= gx1; gx++) if (fn(takenCells[gx + gz * TW])) return true;
    return false;
  };
  const take = (q: Rect) => { eachCell(q, 0, (c) => { c.push(q); }); };
  const free = (q: Rect, m = 1) => !eachCell(q, m, (c) => c.some((t) => rectOverlap(t, q, m)));

  const fp = (b: { x: number; z: number; w: number; d: number }): Rect => ({ minX: b.x - b.w / 2, maxX: b.x + b.w / 2, minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2 });
  function addBuilding(b: Omit<TownBuilding, "seed" | "trim"> & { trim?: number }, collide = true) {
    const full: TownBuilding = { trim: 0xf5f0e6, ...b, seed: Math.floor(rng() * 1e6) };
    buildings.push(full);
    const q = fp(full);
    take(q);
    if (collide) colliders.push(box(q.minX, q.maxX, q.minZ, q.maxZ));
    return full;
  }
  function addProp(kind: PropKind, x: number, z: number, ry = 0, s = 1, color?: number) {
    props.push({ kind, x, z, ry, s, color });
    switch (kind) {
      case "tree": case "pine": case "palm": colliders.push(circle(x, z, 0.4 * s)); break;
      case "lamp": colliders.push(circle(x, z, 0.18)); break;
      case "hydrant": colliders.push(circle(x, z, 0.25, 0.9)); break;
      case "umbrella": colliders.push(circle(x, z, 0.12)); break;
      case "canopyPost": colliders.push(circle(x, z, 0.35)); break;
      case "pylon": case "column": colliders.push(circle(x, z, 0.9 * s)); break;
      case "rock": colliders.push(circle(x, z, 1.1 * s)); break;
      case "fountain": colliders.push(circle(x, z, 4.2 * s)); break;
      case "bandstand": colliders.push(circle(x, z, 5 * s)); break;
      case "watertower": colliders.push(circle(x, z, 5 * s)); break;
      case "crane": for (const a of [-4, 4]) for (const b of [-5, 5]) colliders.push(circle(x + a, z + b, 0.6)); break; // four legs
      case "atm": colliders.push(box(x - 0.4, x + 0.4, z - 0.4, z + 0.4)); break;
      case "bench": {
        const alongX = Math.abs(Math.cos(ry)) > 0.5, hx = alongX ? 0.9 : 0.35, hz = alongX ? 0.35 : 0.9;
        colliders.push(box(x - hx, x + hx, z - hz, z + hz, 1.0)); break; // the back rest's top (src/world/town.ts)
      }
      case "container": colliders.push(box(x - 6.1, x + 6.1, z - 1.25, z + 1.25)); break; // always along X
      case "dumpster": colliders.push(box(x - 1, x + 1, z - 0.6, z + 0.6)); break;
      case "pump": colliders.push(box(x - 0.45, x + 0.45, z - 0.3, z + 0.3)); break;
      case "lifeguard": colliders.push(box(x - 1.2, x + 1.2, z - 1.2, z + 1.2)); break;
      case "valet": colliders.push(box(x - 0.5, x + 0.5, z - 0.4, z + 0.4)); break;
      case "billboard": colliders.push(circle(x - 4 * Math.cos(ry), z + 4 * Math.sin(ry), 0.4), circle(x + 4 * Math.cos(ry), z - 4 * Math.sin(ry), 0.4)); break;
      case "cone": colliders.push(circle(x, z, 0.22, 0.6)); break;
      case "meter": case "sign": colliders.push(circle(x, z, 0.12)); break;
      case "phonebox": colliders.push(box(x - 0.55, x + 0.55, z - 0.55, z + 0.55)); break;
      case "fence": { // a 2.3 m panel along its local x
        const alongX = Math.abs(Math.cos(ry)) > 0.5, hx = alongX ? 1.2 : 0.15, hz = alongX ? 0.15 : 1.2;
        colliders.push(box(x - hx, x + hx, z - hz, z + hz, 1.1)); break;
      }
      default: break;
    }
  }
  const placeList: Place[] = [];
  const kindN: Record<string, number> = {};
  const RY = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
  /** A place at building b; its door is 1 m out from the middle of the front face (kept clear of later props). */
  function addPlace(kind: PlaceKind, name: string, b: { x: number; z: number; w: number; d: number; front: Facing }, lot: { x: number; z: number; w: number; d: number }, district: District, door?: { x: number; z: number }, price?: number) {
    const [nx, nz] = FACE[b.front];
    door ??= { x: b.x + nx * (b.w / 2 + 1), z: b.z + nz * (b.d / 2 + 1) };
    const p: Place = { id: `${kind}-${(kindN[kind] = (kindN[kind] ?? 0) + 1)}`, kind, name, district, x: b.x, z: b.z, ry: RY[b.front], door, lot: { x: lot.x, z: lot.z, w: lot.w, d: lot.d } };
    if (price !== undefined) p.price = price;
    placeList.push(p);
    take({ minX: door.x - 1.5, maxX: door.x + 1.5, minZ: door.z - 1.5, maxZ: door.z + 1.5 });
    return p;
  }
  /** A cash machine against a building's front, beside its door. */
  function atm(b: TownBuilding) {
    const [nx, nz] = FACE[b.front], u = Math.min(3, (b.front % 2 === 0 ? b.w : b.d) / 2 - 0.8);
    const x = b.x + nx * (b.w / 2 + 0.45) + nz * u, z = b.z + nz * (b.d / 2 + 0.45) - nx * u;
    addProp("atm", x, z, RY[b.front]);
    addPlace("atm", "Bank of Lucky ATM", { x, z, w: 0.8, d: 0.8, front: b.front }, { x, z, w: 1, d: 1 }, b.district);
  }
  /** Scatter n props of a kind over a rect, keeping clear of anything taken. */
  function scatter(q: Rect, n: number, kind: () => PropKind, size: [number, number] = [0.8, 1.3]) {
    for (let k = 0; k < n; k++) {
      const x = R(q.minX + 1.5, q.maxX - 1.5), z = R(q.minZ + 1.5, q.maxZ - 1.5), t = { minX: x - 1.2, maxX: x + 1.2, minZ: z - 1.2, maxZ: z + 1.2 };
      if (!free(t, 0.3)) continue;
      const kd = kind();
      if (kd === "bush") { const s = R(size[0], size[1]); props.push({ kind: kd, x, z, ry: R(0, 6), s }); colliders.push(circle(x, z, BUSH_R * s, BUSH_H * s)); continue; }
      take(t); addProp(kd, x, z, R(0, 6), R(size[0], size[1]));
    }
  }

  // ---- casino building walls (the exterior is rendered by src/world/town-exterior.ts)
  {
    const S = CASINO_SHELL, D = CASINO_DOOR;
    const wallIn = D.z; // inner face of the south wall
    take({ minX: S.minX - 1, maxX: S.maxX + 1, minZ: S.minZ - 1, maxZ: S.maxZ });
    colliders.push(
      box(S.minX, S.maxX, S.minZ, FLOOR.minZ - 0.01),                // north
      box(S.minX, FLOOR.minX - 0.01, S.minZ, S.maxZ),                // west
      box(FLOOR.maxX + 0.01, S.maxX, S.minZ, S.maxZ),                // east
      box(S.minX, D.x - D.halfWidth, wallIn, S.maxZ),                // south, west of the doors
      box(D.x + D.halfWidth, S.maxX, wallIn, S.maxZ),                // south, east of the doors
    );
    // the facade, doors, canopy, valet stand and carpet belong to src/world/town-exterior.ts (and its own colliders);
    // the forecourt in front of the doors is left open for it.
    take({ minX: -40, maxX: 40, minZ: S.maxZ, maxZ: 48.5 });
    areas.push({ kind: "plaza", minX: -40, maxX: 40, minZ: S.maxZ, maxZ: 48.5 });
    for (const x of [-36, 36]) for (const z of [30, 44]) addProp("palm", x, z, 0, 1.1);
    // parking lot west, loading dock behind
    areas.push({ kind: "parking", minX: -88, maxX: -42, minZ: -40, maxZ: 20 });
    take({ minX: -88, maxX: -42, minZ: -48, maxZ: 46 });
    areas.push({ kind: "lot", minX: -30, maxX: 30, minZ: -50, maxZ: S.minZ });
    take({ minX: -34, maxX: 34, minZ: -50, maxZ: S.minZ });
    for (const x of [-20, -16, 14]) addProp("dumpster", x, -33, 0);
    places.push({ name: "The House", x: 0, z: 0 });
    const shell = { x: 0, z: (S.minZ + S.maxZ) / 2, w: S.maxX - S.minX, d: S.maxZ - S.minZ, front: 0 as Facing };
    addPlace("casino", "The House", shell, shell, "casino", { x: CASINO_EXIT.x, z: CASINO_EXIT.z });
  }
  // the job arena (layout.ts ARENA, x 40..70, z -15..15) is a locked building beside the casino: a solid stadium shell
  // around it, with the arena itself left free inside for players teleported in.
  {
    const A = ARENA, m = 4;
    const sh = { minX: A.minX - m, maxX: A.maxX + m, minZ: A.minZ - m, maxZ: A.maxZ + m };
    take({ minX: sh.minX - 1, maxX: sh.maxX + 1, minZ: sh.minZ - 1, maxZ: sh.maxZ + 1 });
    colliders.push(
      box(sh.minX, A.minX - 0.5, sh.minZ, sh.maxZ), box(A.maxX + 0.5, sh.maxX, sh.minZ, sh.maxZ),
      box(A.minX - 0.5, A.maxX + 0.5, sh.minZ, A.minZ - 0.5), box(A.minX - 0.5, A.maxX + 0.5, A.maxZ + 0.5, sh.maxZ),
    );
    buildings.push({ x: (sh.minX + sh.maxX) / 2, z: (sh.minZ + sh.maxZ) / 2, w: sh.maxX - sh.minX, d: sh.maxZ - sh.minZ, h: 9, style: "stadium", district: "casino", color: 0x5b2a86, trim: 0xf2c230, front: 0, sign: "CHALLENGE DOME", signColor: "#ff3fbf", neon: true, seed: 7 });
    places.push({ name: "Challenge Dome", x: (A.minX + A.maxX) / 2, z: 0 });
  }

  // ---- the dealership plot stays empty (another module builds it)
  take(DEALERSHIP.plot);
  areas.push({ kind: "lot", ...DEALERSHIP.plot });
  places.push({ name: "Dealership", x: DEALERSHIP.x, z: DEALERSHIP.z });
  { // the door is the lot's entrance on Lucky Lane
    const P = DEALERSHIP.plot, lot = { x: (P.minX + P.maxX) / 2, z: (P.minZ + P.maxZ) / 2, w: P.maxX - P.minX, d: P.maxZ - P.minZ, front: 2 as Facing };
    addPlace("dealership", "Wheel Deal Motors", lot, lot, "strip");
  }

  // ---- hand-placed strip landmarks (from the old town)
  const L = (name: string, b: Omit<TownBuilding, "seed" | "trim" | "district"> & { district?: District; trim?: number }) => {
    const out = addBuilding({ district: "strip", ...b });
    places.push({ name, x: b.x, z: b.z });
    return out;
  };
  L("The Wobbly Flamingo", { x: -142, z: -14, w: 40, d: 44, h: 50, style: "hotel", color: 0xff6fb0, front: 0, sign: "The Wobbly Flamingo", signColor: "#ff3fbf", neon: true });
  L("Hotel Questionable", { x: 142, z: 14, w: 40, d: 40, h: 64, style: "hotel", color: 0x3a5fbf, front: 0, sign: "Hotel Questionable", signColor: "#3ff6ff", neon: true });
  addProp("pylon", -118, 42, 0, 1); addProp("pylon", 118, 42, 0, 1);
  // motel (an L of rooms around its parking), the diner, the wedding chapel and the pawn shop
  L("Totally Legit Motel", { x: -66, z: 142, w: 40, d: 10, h: 7, style: "motel", color: 0xf0c27a, trim: 0x2a8a8a, front: 2, sign: "Totally Legit Motel", signColor: "#7dff5c", neon: true });
  addBuilding({ x: -83, z: 120, w: 10, d: 32, h: 7, style: "motel", district: "strip", color: 0xf0c27a, trim: 0x2a8a8a, front: 1 });
  areas.push({ kind: "parking", minX: -76, maxX: -46, minZ: 104, maxZ: 135 });
  take({ minX: -76, maxX: -46, minZ: 104, maxZ: 135 });
  const dinah = L("Dinah's Diner", { x: -32, z: 80, w: 20, d: 12, h: 6, style: "diner", color: 0xd7e8f0, trim: 0xd7263d, front: 2, sign: "Dinah's Diner: Pie Is Life", signColor: "#ff3f5f", neon: true });
  L("Chapel of Questionable Vows", { x: -76, z: 86, w: 14, d: 20, h: 9, style: "chapel", color: 0xfff4f8, trim: 0xff8fb8, front: 2, sign: "Chapel of Questionable Vows", signColor: "#ff8fd8", neon: true });
  const pawn = L("Pawn Again", { x: -22, z: 138, w: 16, d: 14, h: 7, style: "pawn", color: 0xc8a050, trim: 0x2a2a2a, front: 1, sign: "Pawn Again Pawn Shop", signColor: "#fff35c", neon: true });
  L("Bob's Discount Lawyers", { x: -30, z: 108, w: 18, d: 14, h: 9, style: "shop", color: 0x9ab87a, front: 1, sign: "Bob's Discount Lawyers", signColor: "#3ff6ff", neon: true });
  // gas station: canopy over two islands of pumps, shop beside it
  {
    const cx = 50, cz = 135;
    places.push({ name: "Gas-o-Rama", x: cx, z: cz });
    areas.push({ kind: "lot", minX: 30, maxX: 89, minZ: 122, maxZ: 150 });
    take({ minX: 30, maxX: 89, minZ: 122, maxZ: 150 });
    for (const [x, z] of [[cx - 10, cz - 6], [cx + 10, cz - 6], [cx - 10, cz + 6], [cx + 10, cz + 6]]) addProp("canopyPost", x, z);
    for (const x of [cx - 5, cx + 5]) for (const z of [cz - 3, cz + 3]) addProp("pump", x, z);
    const gas = addBuilding({ x: 79, z: 137, w: 18, d: 16, h: 6, style: "gas", district: "strip", color: 0xf5f0e6, trim: 0xff6b00, front: 0, sign: "Gas-o-Rama", signColor: "#ff8c1a", neon: true });
    addPlace("gas", "Gas-o-Rama", gas, { x: 59.5, z: 136, w: 59, d: 28 }, "strip");
    atm(gas);
  }
  addPlace("diner", "Dinah's Diner", dinah, dinah, "strip");
  addPlace("pawn", "Pawn Again", pawn, pawn, "strip");

  // ---- cells between the arterials, split by local streets into blocks
  const cover = (vertical: boolean, at: number, lo: number, hi: number) => ARTERIALS.find((r) => vertical
    ? r.ax === at && r.bx === at && r.az <= lo && r.bz >= hi
    : r.az === at && r.bz === at && r.ax <= lo && r.bx >= hi);
  const nameIx: Record<string, number> = {};
  const streetName = (d: District) => {
    const [a, b] = STREETS[d] ?? STREETS.suburb, i = nameIx[d] = (nameIx[d] ?? -1) + 1;
    return `${a[i % a.length]} ${b[(i + Math.floor(i / a.length)) % b.length]}`;
  };
  const pad = (r: RoadSeg) => r.width / 2 + SIDEWALK_W + 0.5;
  let cellNo = 0;
  for (let j = 0; j + 1 < ZS.length; j++) {
    const z0 = ZS[j], z1 = ZS[j + 1];
    for (let i = 0; i + 1 < XS.length;) {
      let k = i + 1;
      while (!cover(true, XS[k], z0, z1)) k++; // a north-south line that stops short (the Strip at the casino) merges cells
      const x0 = XS[i], x1 = XS[k], d = districtOf((x0 + x1) / 2, (z0 + z1) / 2);
      const xs: RoadSeg[] = [], zs: RoadSeg[] = [];
      if (d === "strip") { // the old town's own streets
        for (const [x, name] of [[-100, "Jackpot Way"], [100, "Bluff Blvd"]] as const) if (x > x0 && x < x1) xs.push(ns(x, z0, z1, 12, name));
        zs.push(z1 <= FRONT_Z ? ew(-60, x0, x1, 11, "Back Alley Ave") : ew(160, x0, x1, 11, "Coupon Ct"));
      } else if (!(x0 === PARK_CELL.x0 && z0 === PARK_CELL.z0)) {
        let [nx, nz, w, jit] = CUTS[d]!;
        if (d === "suburb" && cellNo % 2) [nx, nz] = [nz, nx]; // long blocks run both ways
        for (let c = 1; c < nx; c++) xs.push(ns(Math.round(x0 + (x1 - x0) * c / nx + R(-jit, jit)), z0, z1, w, streetName(d)));
        for (let c = 1; c < nz; c++) zs.push(ew(Math.round(z0 + (z1 - z0) * c / nz + R(-jit, jit)), x0, x1, w, streetName(d)));
      }
      roads.push(...xs, ...zs);
      const xl = [cover(true, x0, z0, z1)!, ...xs, cover(true, x1, z0, z1)!], zl = [cover(false, z0, x0, x1)!, ...zs, cover(false, z1, x0, x1)!];
      for (let a = 0; a + 1 < xl.length; a++) for (let b = 0; b + 1 < zl.length; b++) {
        const W = xl[a], E = xl[a + 1], N = zl[b], S = zl[b + 1];
        const blk = { minX: W.ax + pad(W), maxX: E.ax - pad(E), minZ: N.az + pad(N), maxZ: S.az - pad(S) };
        for (const r of ARTERIALS) { // a wider road ending at a junction (the ring's corners) pokes into the corner block
          const m = pad(r), q = { minX: r.ax - m, maxX: r.bx + m, minZ: r.az - m, maxZ: r.bz + m };
          if (!rectOverlap(blk, q)) continue;
          const cut = [q.maxX - blk.minX, blk.maxX - q.minX, q.maxZ - blk.minZ, blk.maxZ - q.minZ], k = cut.indexOf(Math.min(...cut));
          if (k === 0) blk.minX = q.maxX; else if (k === 1) blk.maxX = q.minX; else if (k === 2) blk.minZ = q.maxZ; else blk.maxZ = q.minZ;
        }
        blocks.push({ ...blk, district: districtOf((blk.minX + blk.maxX) / 2, (blk.minZ + blk.maxZ) / 2), side: [S, E, N, W] });
      }
      cellNo++;
      i = k;
    }
  }

  // ---- lots: rects along a block edge, facing its street
  const lotRect = (l: Lot): Rect => fp(l);
  /** A point in lot space: u along the street (from the lot centre), v inwards from the front edge. */
  const lotPt = (l: Lot, u: number, v: number) => {
    const [nx, nz] = FACE[l.front];
    return { x: l.x + nx * l.w / 2 + nz * u - nx * v, z: l.z + nz * l.d / 2 - nx * u - nz * v };
  };
  const alongOf = (l: Lot) => (l.front % 2 === 0 ? l.w : l.d), deepOf = (l: Lot) => (l.front % 2 === 0 ? l.d : l.w);
  /** A building in a lot: `along` the street, `deep` into the lot, set back from the front edge. */
  function put(l: Lot, along: number, deep: number, setback: number, b: Omit<TownBuilding, "x" | "z" | "w" | "d" | "front" | "district" | "seed" | "trim"> & { trim?: number }) {
    along = Math.min(along, alongOf(l)); deep = Math.min(deep, deepOf(l) - setback);
    const c = lotPt(l, 0, setback + deep / 2), alongX = l.front % 2 === 0;
    return addBuilding({ ...b, x: c.x, z: c.z, w: alongX ? along : deep, d: alongX ? deep : along, front: l.front, district: l.district });
  }
  const lotOn = (blk: Block, front: Facing, from: number, to: number, depth: number): Lot => {
    const road = blk.side[front];
    switch (front) {
      case 0: return { x: (from + to) / 2, z: blk.maxZ - depth / 2, w: to - from, d: depth, front, district: blk.district, road };
      case 2: return { x: (from + to) / 2, z: blk.minZ + depth / 2, w: to - from, d: depth, front, district: blk.district, road };
      case 1: return { x: blk.maxX - depth / 2, z: (from + to) / 2, w: depth, d: to - from, front, district: blk.district, road };
      default: return { x: blk.minX + depth / 2, z: (from + to) / 2, w: depth, d: to - from, front, district: blk.district, road };
    }
  };
  /** Lots all round a block (north and south rows full width, east and west rows between them). */
  function frontage(blk: Block, [depth, wMin, wMax, gap]: [number, number, number, number]): Lot[] {
    const out: Lot[] = [], bw = blk.maxX - blk.minX, bd = blk.maxZ - blk.minZ;
    const row = (front: Facing, a: number, b: number, dep: number) => {
      for (let s = a; b - s >= wMin;) {
        let w = R(wMin, wMax);
        if (b - s - w < wMin) w = b - s; // the last lot takes what is left
        const l = lotOn(blk, front, s, s + w, dep);
        if (free(lotRect(l), 0.5)) out.push(l);
        s += w + gap;
      }
    };
    if (bd < 2 * depth + gap) { row(0, blk.minX, blk.maxX, Math.min(depth, bd)); return out; }
    row(0, blk.minX, blk.maxX, depth); row(2, blk.minX, blk.maxX, depth);
    if (bw >= 2 * depth + gap) { row(1, blk.minZ + depth + gap, blk.maxZ - depth - gap, depth); row(3, blk.minZ + depth + gap, blk.maxZ - depth - gap, depth); }
    return out;
  }

  // ---- whole-block landmarks
  const used = new Set<Block>();
  const nearest = (d: District, x: number, z: number) => {
    let best = blocks[0], bd = Infinity;
    for (const b of blocks) if (b.district === d && !used.has(b)) { const dd = Math.hypot((b.minX + b.maxX) / 2 - x, (b.minZ + b.maxZ) / 2 - z); if (dd < bd) { bd = dd; best = b; } }
    used.add(best);
    return best;
  };
  const mid = (q: Rect) => ({ x: (q.minX + q.maxX) / 2, z: (q.minZ + q.maxZ) / 2 });
  function park(blk: Block, name: string, pondR: number, trees: number) {
    areas.push({ kind: "park", ...blk });
    const { x: cx, z: cz } = mid(blk);
    areas.push({ kind: "path", minX: cx - 2, maxX: cx + 2, minZ: blk.minZ, maxZ: blk.maxZ });
    areas.push({ kind: "path", minX: blk.minX, maxX: blk.maxX, minZ: cz - 2, maxZ: cz + 2 });
    take({ minX: cx - 3, maxX: cx + 3, minZ: blk.minZ, maxZ: blk.maxZ }); take({ minX: blk.minX, maxX: blk.maxX, minZ: cz - 3, maxZ: cz + 3 });
    const px = cx - pondR - 4, pz = cz + pondR + 3;
    areas.push({ kind: "pond", minX: px - pondR, maxX: px + pondR, minZ: pz - pondR, maxZ: pz + pondR });
    colliders.push(circle(px, pz, pondR - 0.5));
    take({ minX: px - pondR, maxX: px + pondR, minZ: pz - pondR, maxZ: pz + pondR });
    places.push({ name, x: cx, z: cz }, { name: `${name} Pond`, x: px, z: pz });
    addProp("bandstand", cx + 15, cz - 14, 0, 1);
    take({ minX: cx + 9, maxX: cx + 21, minZ: cz - 20, maxZ: cz - 8 });
    for (const [bx, bz, r] of [[cx + 4, cz - 10, Math.PI / 2], [cx - 4, cz + 10, -Math.PI / 2], [cx - 10, cz - 4, 0], [cx + 10, cz + 4, Math.PI]] as const) addProp("bench", bx, bz, r);
    scatter(blk, trees, () => (rng() < 0.25 ? "bush" : rng() < 0.3 ? "pine" : "tree"), [0.9, 1.5]);
  }
  const fortune = nearest("downtown", 384, -384), fc = mid(fortune);
  addProp("fountain", fc.x + 40, fc.z + 40, 0, 1.4); take({ minX: fc.x + 33, maxX: fc.x + 47, minZ: fc.z + 33, maxZ: fc.z + 47 });
  park(fortune, "Fortune Park", 26, 260);
  park(nearest("strip", -176, 238), "Duck Pond Park", 11, 60);
  {
    const sq = nearest("oldtown", -128, -384), c = mid(sq);
    areas.push({ kind: "plaza", ...sq });
    addProp("fountain", c.x, c.z, 0, 1.2);
    for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      addProp("column", c.x + dx * (sq.maxX - sq.minX) * 0.35, c.z + dz * (sq.maxZ - sq.minZ) * 0.35, 0, 0.8);
      addProp("bench", c.x + dx * 9, c.z + dz * 9, dx * dz > 0 ? 0 : Math.PI / 2);
      addProp("tree", c.x + dx * 15, c.z + dz * 4, 0, 1.1);
    }
    places.push({ name: "Old Town Square", ...c });
  }
  {
    const wt = nearest("outskirts", -884, -128), c = mid(wt);
    areas.push({ kind: "dirt", ...wt });
    addProp("watertower", c.x, c.z, 0, 1);
    take({ minX: c.x - 7, maxX: c.x + 7, minZ: c.z - 7, maxZ: c.z + 7 });
    scatter(wt, 40, () => (rng() < 0.4 ? "rock" : rng() < 0.5 ? "bush" : "pine"));
    places.push({ name: "Water Tower", ...c });
  }
  {
    const tp = nearest("outskirts", -884, 444), c = mid(tp);
    areas.push({ kind: "dirt", ...tp });
    for (const l of frontage(tp, [18, 8, 9, 3])) put(l, 4.5, 13, 3, { h: 3.2, style: "trailer", color: pick(PALETTES.trailer), trim: 0xf5f0e6 });
    places.push({ name: "Shady Acres Trailer Park", ...c });
  }
  // ---- the desert camp where runs start (flat ground, y 0): the RV's spot kept clear, an abandoned gas station at the
  // end of Dustbowl Hwy, a dead motel, two old trailers and a water tower
  {
    const P = PAD;
    take({ minX: RV_AT.x - 18, maxX: RV_AT.x + 18, minZ: RV_AT.z - 16, maxZ: RV_AT.z + 16 });
    const gas = addBuilding({ x: P.x + 110, z: P.z - 52, w: 16, d: 12, h: 5, style: "gas", district: "desert", color: 0xd8cfc0, trim: 0x9a6a4a, front: 0, sign: "LAST CHANCE GAS", signColor: "#c8783a", neon: false });
    areas.push({ kind: "lot", minX: gas.x - 26, maxX: gas.x + 20, minZ: gas.z - 6, maxZ: gas.z + 34 });
    take({ minX: gas.x - 26, maxX: gas.x + 20, minZ: gas.z + 6, maxZ: gas.z + 34 });
    for (const [x, z] of [[-9, 12], [9, 12], [-9, 26], [9, 26]]) addProp("canopyPost", gas.x - 4 + x, gas.z + z);
    for (const x of [-8, 0]) addProp("pump", gas.x + x, gas.z + 19);
    places.push({ name: "Last Chance Gas", x: gas.x, z: gas.z });
    addBuilding({ x: P.x - 20, z: P.z + 100, w: 44, d: 10, h: 6, style: "motel", district: "desert", color: 0xd8b48a, trim: 0x5a8a8a, front: 2, sign: "DUSTY REST MOTEL", signColor: "#5a8a8a", neon: false });
    addBuilding({ x: P.x - 47, z: P.z + 78, w: 10, d: 30, h: 6, style: "motel", district: "desert", color: 0xd8b48a, trim: 0x5a8a8a, front: 1 });
    areas.push({ kind: "parking", minX: P.x - 40, maxX: P.x + 2, minZ: P.z + 64, maxZ: P.z + 94 });
    take({ minX: P.x - 40, maxX: P.x + 2, minZ: P.z + 64, maxZ: P.z + 94 });
    places.push({ name: "Dusty Rest Motel", x: P.x - 20, z: P.z + 100 });
    for (const [x, z] of [[-95, 10], [-92, -30]]) addBuilding({ x: P.x + x, z: P.z + z, w: 5, d: 13, h: 3.2, style: "trailer", district: "desert", color: pick(PALETTES.trailer), trim: 0x9a8a7a, front: 1 });
    addProp("watertower", P.x - 60, P.z - 90, 0, 1);
    take({ minX: P.x - 67, maxX: P.x - 53, minZ: P.z - 97, maxZ: P.z - 83 });
    addProp("billboard", P.x + 70, P.z + 30, Math.PI / 2);
    take({ minX: P.x + 69, maxX: P.x + 71, minZ: P.z + 25, maxZ: P.z + 35 });
    scatter({ minX: P.x - 140, maxX: P.x + 140, minZ: P.z - 140, maxZ: P.z + 140 }, 60, () => (rng() < 0.5 ? "rock" : "bush"), [0.6, 1.3]);
    places.push({ name: "Dustbowl Camp", x: RV_AT.x, z: RV_AT.z });
  }
  const whole = new Set(used);

  // ---- civic corners: the bank, hospitals, police stations and gas stations, each on a block's south-west corner
  const corner = (blk: Block, along: number, deep: number) => {
    const l = lotOn(blk, 0, blk.minX, Math.min(blk.maxX, blk.minX + along), Math.min(deep, blk.maxZ - blk.minZ));
    take(lotRect(l));
    return l;
  };
  function civic(kind: PlaceKind, name: string, d: District, x: number, z: number, along: number, deep: number, b: { h: number; style: BuildingStyle; color: number; trim: number; signColor: string }) {
    const blk = nearest(d, x, z), l = corner(blk, along, deep);
    areas.push({ kind: "parking", ...lotRect(l) });
    const bb = put(l, alongOf(l) - 12, deepOf(l) - 8, 1, { ...b, sign: name, neon: true });
    addPlace(kind, name, bb, l, blk.district);
    return bb;
  }
  atm(civic("bank", "Bank of Lucky", "downtown", 640, -384, 40, 30, { h: 48, style: "bank", color: 0xe8e0d0, trim: 0xf2c230, signColor: "#fff35c" }));
  civic("hospital", "Saint Jinx General Hospital", "downtown", 384, -128, 72, 40, { h: 24, style: "hospital", color: 0xf5f5f5, trim: 0xd7263d, signColor: "#ff3f5f" });
  civic("hospital", "Seaside Mercy Hospital", "suburb", -128, 700, 72, 40, { h: 18, style: "hospital", color: 0xf0f5f8, trim: 0x2a8a8a, signColor: "#ff3f5f" });
  civic("police", "Lucky PD Central", "downtown", 128, -384, 46, 30, { h: 12, style: "police", color: 0x2f3f6f, trim: 0xf5f5f5, signColor: "#3ff6ff" });
  civic("police", "Old Town Precinct", "oldtown", -384, -128, 46, 30, { h: 10, style: "police", color: 0x3a4a6a, trim: 0xf5f5f5, signColor: "#3ff6ff" });
  civic("police", "Southside Precinct", "suburb", 384, 444, 46, 30, { h: 10, style: "police", color: 0x2f3f6f, trim: 0xf5f5f5, signColor: "#3ff6ff" });
  for (const [name, d, x, z] of [["Last Gas Before Nowhere", "outskirts", -884, 60], ["Pump & Circumstance", "suburb", -384, 200], ["Fill 'Er Up Phil's", "suburb", 640, 200], ["Petrol Pals", "industrial", 640, 700]] as const) {
    const blk = nearest(d, x, z), l = corner(blk, 46, 30);
    areas.push({ kind: "lot", ...lotRect(l) });
    const b = put({ ...l, x: l.x - 16, w: 14 }, 14, 12, 0.5, { h: 5, style: "gas", color: 0xf5f0e6, trim: 0xff6b00, sign: name, signColor: "#ff8c1a", neon: true });
    const cx = l.x + 7, cz = l.z; // canopy and pumps beside the shop
    for (const [px, pz] of [[cx - 10, cz - 6], [cx + 10, cz - 6], [cx - 10, cz + 6], [cx + 10, cz + 6]]) addProp("canopyPost", px, pz);
    for (const px of [cx - 5, cx + 5]) for (const pz of [cz - 3, cz + 3]) addProp("pump", px, pz);
    addPlace("gas", name, b, l, blk.district);
    atm(b);
  }

  // ---- every other block: lots along its streets
  const greens: Partial<Record<District, AreaKind>> = { suburb: "lawn", hills: "lawn", outskirts: "dirt", industrial: "yard", strip: "lot" };
  const lotsOf: [Block, Lot[]][] = [];
  for (const blk of blocks) {
    if (whole.has(blk) || blk.district === "casino") continue;
    const g = greens[blk.district];
    if (g) areas.push({ kind: g, minX: blk.minX, maxX: blk.maxX, minZ: blk.minZ, maxZ: blk.maxZ });
    lotsOf.push([blk, frontage(blk, LOTS[blk.district]!)]);
  }
  // shops and houses for sale take lots, spread round-robin over the districts each kind belongs in
  const chosen = new Map<Lot, [PlaceKind, string]>();
  const pool = (d: District, ok: (l: Lot) => boolean = () => true) => {
    const c: Lot[] = [];
    for (const [b, ls] of lotsOf) if (b.district === d) for (const l of ls) if (!chosen.has(l) && ok(l)) c.push(l);
    return c;
  };
  const S24 = Array<District>(24).fill("suburb"), H9 = Array<District>(9).fill("hills"), O7 = Array<District>(7).fill("outskirts");
  const PLAN: [PlaceKind, number, District[]][] = [
    ["sharkOffice", 1, ["oldtown"]], ["realestate", 1, ["oldtown"]], ["jeweller", 1, ["downtown"]], ["chop", 1, ["industrial"]],
    ["convenience", 8, ["oldtown", "suburb", "strip", "outskirts", "downtown", "suburb", "industrial", "suburb"]],
    ["gun", 3, ["oldtown", "outskirts", "industrial"]], ["clothes", 3, ["downtown", "strip", "oldtown"]], ["shoes", 2, ["downtown", "oldtown"]],
    ["diner", 3, ["suburb", "outskirts", "oldtown"]], ["bar", 3, ["oldtown", "strip", "industrial"]], ["barber", 2, ["oldtown", "suburb"]],
    ["bank", 2, ["oldtown", "suburb"]], ["spray", 3, ["industrial", "outskirts", "suburb"]],
    ["house", 40, [...S24, ...H9, ...O7]],
  ];
  const PRICE: Partial<Record<District, [number, number]>> = { outskirts: [2500, 4500], suburb: [12000, 22000], hills: [60000, 120000] };
  for (const [kind, n, ds] of PLAN) for (let i = 0; i < n; i++) {
    const d = ds[i % ds.length];
    let c = pool(d, kind === "sharkOffice" ? (l) => l.road.name === "Crooked Alley" : undefined); // the loan shark keeps to the back alleys
    if (!c.length) c = pool(d);
    const l = c[Math.floor(rng() * c.length)];
    if (!l) continue;
    let name = PLACE_NAMES[kind]?.[i] ?? kind;
    if (kind === "house") { // a street address
      const along = l.road.ax === l.road.bx ? l.z - l.road.az : l.x - l.road.ax;
      name = `${Math.max(1, Math.round(along / 10)) * 2 + (l.front < 2 ? 1 : 0)} ${l.road.name}`;
    }
    chosen.set(l, [kind, name]);
  }
  const atmSpots: TownBuilding[] = [];
  for (const [blk, ls] of lotsOf) {
    for (const l of ls) {
      const c = chosen.get(l);
      if (c && c[0] !== "house") { shopLot(l, c[0], c[1]); continue; }
      const b = buildLot(l, !!c);
      if (!b) continue;
      if (c) {
        const [lo, hi] = PRICE[l.district]!;
        Object.assign(b, { sign: "FOR SALE", signColor: "#ff3f5f", neon: false });
        addPlace("house", c[1], b, l, l.district, undefined, Math.round(R(lo, hi) / 500) * 500);
      } else if ((b.style === "shop" || b.style === "hotel" || b.style === "office") && rng() < 0.1) atmSpots.push(b);
    }
    if (blk.district === "outskirts") scatter(blk, 12, () => (rng() < 0.4 ? "rock" : rng() < 0.6 ? "bush" : "pine"));
    if (blk.district === "industrial" && rng() < 0.5) containerYard(blk);
  }
  for (let i = 0; i < 13 && atmSpots.length; i++) atm(atmSpots.splice(Math.floor(rng() * atmSpots.length), 1)[0]);
  // Ticket 14: plain shops become a hardware store and a garden centre. No rng here, so the rest of the city stays put.
  for (const [kind, name, ds] of [["hardware", "Nuts, Bolts & Regrets", ["industrial", "outskirts", "oldtown", "strip"]], ["garden", "Grow Your Own Way", ["suburb", "outskirts", "oldtown", "strip"]]] as const) {
    const free = (b: TownBuilding) => b.style === "shop" && !!b.sign && !placeList.some((p) => p.x === b.x && p.z === b.z) && !atmSpots.includes(b);
    const b = ds.map((d) => buildings.find((x) => x.district === d && free(x))).find(Boolean);
    if (b) { b.sign = name; addPlace(kind, name, b, b, b.district); }
  }

  function shopLot(l: Lot, kind: PlaceKind, name: string) {
    const d = l.district, old = d === "oldtown";
    const style: BuildingStyle = kind === "diner" ? "diner" : kind === "bank" ? "bank" : kind === "spray" || kind === "chop" ? "warehouse" : "shop";
    const h = old ? Math.round(R(2, 4.4)) * 3.3 : d === "downtown" ? R(10, 16) : style === "warehouse" ? R(7, 9) : R(5, 8);
    const b = put(l, old ? alongOf(l) : Math.min(alongOf(l) - 1, 24), Math.min(deepOf(l) - 1, 16), 0.5, { h, style, color: pick(old ? PALETTES.oldtown : d === "strip" ? PALETTES.strip : PALETTES.shop), sign: name, signColor: pick(NEON), neon: true });
    addPlace(kind, name, b, l, d);
    if (kind === "convenience" || kind === "bank") atm(b);
  }
  function buildLot(l: Lot, keep: boolean): TownBuilding | undefined {
    const along = alongOf(l), deep = deepOf(l);
    switch (l.district) {
      case "strip": {
        const big = rng() < 0.4;
        return put(l, along - R(0.5, 3), deep - R(0.5, 4), 0.5, { h: Math.round(big ? R(24, 40) : R(8, 16)), style: big ? "hotel" : "shop", color: pick(PALETTES.strip), trim: 0xf2c230, sign: pick(big ? STRIP_NAMES : SHOP_NAMES), signColor: pick(NEON), neon: true });
      }
      case "downtown": {
        const core = Math.max(0, 1 - Math.hypot(l.x - 384, l.z + 384) / 520); // tallest around the park
        const h = Math.round(Math.min(140, R(40, 64) + R(20, 80) * core));
        return put(l, along - R(2, 5), deep - R(1, 5), 1, { h, style: h > 70 ? "tower" : "office", color: pick(PALETTES.tower), sign: h > 70 || rng() < 0.4 ? pick(TOWER_NAMES) : undefined, signColor: pick(NEON), neon: true });
      }
      case "oldtown": {
        const shop = rng() < 0.55;
        return put(l, along, deep - R(0, 4), 0.5, { h: Math.round(R(2, 4.4)) * 3.3, style: shop ? "shop" : "apartment", color: pick(PALETTES.oldtown), trim: pick([0xf5f0e6, 0x2a4a3a, 0x4a2a2a]), sign: shop ? pick(SHOP_NAMES) : undefined, signColor: pick(NEON), neon: rng() < 0.4 });
      }
      case "suburb": {
        const b = put(l, R(10, 13), R(8, 10), 6, { h: R(3.2, 4.4), style: "house", color: pick(PALETTES.house), trim: pick(PALETTES.roof) });
        if (rng() < 0.7) { const p = lotPt(l, R(-along / 3, along / 3), deep - 5); addProp("tree", p.x, p.z, R(0, 6), R(0.8, 1.2)); }
        for (const u of [-4, 4]) { const p = lotPt(l, u + R(-1, 1), 5), s = R(0.7, 1.1); props.push({ kind: "bush", x: p.x, z: p.z, ry: R(0, 6), s }); colliders.push(circle(p.x, p.z, BUSH_R * s, BUSH_H * s)); }
        return b;
      }
      case "hills": {
        const b = put(l, R(18, 26), R(14, 18), 7, { h: R(8, 11), style: "mansion", color: pick(PALETTES.mansion), trim: pick(PALETTES.roof) });
        for (const u of [-along / 2 + 4, along / 2 - 4]) { const p = lotPt(l, u, deep - 5); addProp("pine", p.x, p.z, R(0, 6), R(1, 1.4)); }
        return b;
      }
      case "outskirts": // scrubland: only some lots have a trailer on them
        return keep || rng() < 0.5 ? put(l, 5, 13, 3, { h: 3.2, style: "trailer", color: pick(PALETTES.trailer) }) : undefined;
      case "industrial":
        return put(l, along - R(2, 6), deep - R(3, 8), 1.5, { h: Math.round(R(9, 16)), style: "warehouse", color: pick(PALETTES.warehouse), trim: 0xffd23f, sign: rng() < 0.5 ? pick(WAREHOUSE_NAMES) : undefined, signColor: "#ffd23f", neon: false });
      default: return undefined;
    }
  }
  function containerYard(q: Rect) {
    const cols = [0xd7263d, 0x1f6fbf, 0x2fa56a, 0xff8c1a, 0x8a8f96, 0xffd23f];
    for (let z = q.minZ + 3; z < q.maxZ - 2; z += 7.5) for (let x = q.minX + 7.5; x < q.maxX - 6; x += 15) {
      if (rng() < 0.25) continue;
      const t = { minX: x - 6.2, maxX: x + 6.2, minZ: z - 1.3, maxZ: z + 1.3 };
      if (!free(t, 0.5)) continue;
      addProp("container", x, z, 0, 1, pick(cols));
      take(t);
      const stack = rng() < 0.5 ? 1 + Math.floor(rng() * 2) : 0;
      for (let k = 0; k < stack; k++) props.push({ kind: "container", x, z, ry: 0, s: k + 2, color: pick(cols) }); // s = stack level (2, 3)
    }
  }

  // ---- the coast: beach and boardwalk, the pier at the foot of the Strip, quays and cranes at the docks
  {
    const z0 = SEASIDE_Z + 8 + SIDEWALK_W + 0.5, split = RING.maxX - 12;
    areas.push({ kind: "boardwalk", minX: B.minX, maxX: split, minZ: z0, maxZ: z0 + 10 });
    areas.push({ kind: "sand", minX: B.minX, maxX: split, minZ: z0 + 10, maxZ: SEA_Z });
    blocks.push({ minX: B.minX, maxX: split, minZ: z0, maxZ: SEA_Z, district: "beach", side: [] });
    for (let x = B.minX + 12; x < split; x += 24) if (Math.abs(x) > 10) addProp("palm", x + R(-2, 2), z0 + 11, R(0, 6), R(0.9, 1.2));
    for (let x = B.minX + 80; x < split; x += 160) addProp("lifeguard", x, SEA_Z - 22);
    BEACH_NAMES.forEach((name, k) => {
      const x = -900 + k * 230 + 40, z = z0 + 13.5;
      addBuilding({ x, z, w: 7, d: 3, h: 3.4, style: "shack", district: "beach", color: pick(PALETTES.house), trim: 0x1fb5a8, front: 2, sign: name, signColor: "#ffd23f", neon: true });
      places.push({ name, x, z });
    });
    scatter({ minX: B.minX, maxX: split, minZ: z0 + 18, maxZ: SEA_Z - 6 }, 90, () => "umbrella", [1, 1]);
    for (const p of props) if (p.kind === "umbrella" && p.color === undefined) p.color = pick([0xff4fa3, 0x3ff6ff, 0xfff35c, 0x7dff5c, 0xff8c1a]);
    // the pier: a deck out over the water; the sea either side is solid
    const PW = 7, PEND = SEA_Z + 72;
    areas.push({ kind: "boardwalk", minX: -PW, maxX: PW, minZ: SEA_Z - 6, maxZ: PEND });
    for (let z = SEA_Z + 4; z < PEND - 2; z += 12) for (const x of [-PW + 0.6, PW - 0.6]) addProp("lamp", x, z);
    addBuilding({ x: 0, z: PEND - 4, w: 8, d: 4, h: 3.6, style: "shack", district: "beach", color: 0xfff4f8, trim: 0x1fb5a8, front: 2, sign: "Pier Pressure Bait & Tackle", signColor: "#3ff6ff", neon: true });
    places.push({ name: "Lucky Pier", x: 0, z: SEA_Z + 30 }, { name: "Boardwalk", x: -300, z: z0 + 5 });
    colliders.push(box(B.minX, -PW, SEA_Z, B.maxZ), box(PW, B.maxX, SEA_Z, B.maxZ), box(-PW, PW, PEND, B.maxZ));
    // docks: a concrete quay with cranes at the water and container stacks behind
    const dock = { minX: split, maxX: B.maxX, minZ: z0, maxZ: SEA_Z };
    areas.push({ kind: "yard", ...dock });
    blocks.push({ ...dock, district: "industrial", side: [] });
    for (let x = split + 40; x < B.maxX - 20; x += 70) { addProp("crane", x, SEA_Z - 8, 0, 1); take({ minX: x - 6, maxX: x + 6, minZ: SEA_Z - 15, maxZ: SEA_Z }); }
    containerYard({ ...dock, maxZ: SEA_Z - 18 });
    places.push({ name: "The Docks", x: 760, z: 930 });
  }

  // ---- street furniture along every road: lamps, hydrants, street trees, the odd bench (kerb side, clear of junctions)
  for (const r of roads) {
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az), ux = (r.bx - r.ax) / len, uz = (r.bz - r.az) / len, nx = -uz, nz = ux;
    const vert = r.ax === r.bx, junctions: number[] = [];
    for (const o of roads) {
      if (o === r || (o.ax === o.bx) === vert) continue;
      const at = vert ? o.az - r.az : o.ax - r.ax, cross = vert ? r.ax : r.az, lo = vert ? o.ax : o.az, hi = vert ? o.bx : o.bz;
      if (at > -o.width && at < len + o.width && cross >= lo - r.width && cross <= hi + r.width) junctions.push(at, o.width / 2 + SIDEWALK_W + 3);
    }
    const off = r.width / 2 + 0.7, ry = Math.atan2(ux, uz);
    const place = (kind: PropKind, along: number, side: number) => {
      for (let q = 0; q < junctions.length; q += 2) if (Math.abs(along - junctions[q]) < junctions[q + 1]) return;
      const x = r.ax + ux * along + nx * off * side, z = r.az + uz * along + nz * off * side;
      if (Math.abs(x) < 8 && z > 25 && z < 60) return; // the casino doors
      const dist = districtOf(x, z);
      if (kind === "tree") {
        if (dist === "downtown" || dist === "industrial" || dist === "casino") return;
        kind = dist === "strip" || dist === "beach" ? "palm" : dist === "hills" || dist === "outskirts" ? "pine" : "tree";
      }
      if ((kind === "bench" || kind === "meter" || kind === "phonebox") && dist !== "strip" && dist !== "oldtown" && dist !== "downtown") return;
      if ((kind === "cone" || kind === "fence") && (dist === "casino" || dist === "strip" || dist === "beach" || dist === "hills" || dist === "outskirts")) return;
      const face = ry + (side > 0 ? -Math.PI / 2 : Math.PI / 2); // turned to the pavement
      addProp(kind, x, z, kind === "bench" || kind === "meter" || kind === "phonebox" ? face : kind === "fence" ? face + Math.PI : ry, 1);
    };
    for (const side of [1, -1]) for (let s = 15, k = 0; s < len - 5; s += 30, k++) {
      place("lamp", s, side);
      if (k % 3 === 1) place("hydrant", s + 5, side);
      place("tree", s + 15, side);
      if (k % 4 === 2) place("bench", s + 9, side);
      // ticket A6: parking meters and the odd phone box in town, road works (a fence panel between two cones) elsewhere
      if (k % 2 === 0) place("meter", s + 22, side);
      if (k % 5 === 3) place("phonebox", s + 26.5, side);
      if (k % 6 === 3) { place("cone", s + 4.4, side); place("fence", s + 7, side); place("cone", s + 9.6, side); }
    }
    // a street sign at the kerb before each junction, clear of the 30 m furniture rhythm above
    const busy = (a: number) => { const u = (((a - 15) % 30) + 30) % 30; return (u > 3.4 && u < 10.8) || [0, 15, 22, 26.5, 30].some((o) => Math.abs(u - o) < 1.4); };
    for (let q = 0; q < junctions.length; q += 2) {
      let a = junctions[q] - junctions[q + 1] - 1;
      for (let i = 0; i < 6 && busy(a); i++) a -= 1.5;
      if (a > 3 && !busy(a)) place("sign", a, 1);
    }
  }

  // a few big goofy billboards
  const BB: [number, number, number][] = [[-60, 44, 0], [150, 74, 0], [-150, 152, Math.PI], [60, -74, 0]];
  for (const [x, z, ry] of BB) { const q = { minX: x - 5, maxX: x + 5, minZ: z - 1, maxZ: z + 1 }; if (free(q, 0.5)) { addProp("billboard", x, z, ry); take(q); } }

  places.push(
    { name: "Casino Strip", x: 0, z: 200 }, { name: "Downtown", x: 384, z: -128 }, { name: "Old Town", x: -384, z: -384 },
    { name: "Suburbs", x: -384, z: 444 }, { name: "The Hills", x: 0, z: -768 }, { name: "Seaside", x: -300, z: 930 }, { name: "The Outskirts", x: -884, z: 0 },
  );
  // building parts that stand out in front of the footprint (src/world/town.ts): mansion porch and bank columns
  for (const b of buildings) {
    if (b.style !== "mansion" && b.style !== "bank") continue;
    const ns = b.front % 2 === 0, [fx, fz] = FACE[b.front], half = ns ? b.d / 2 : b.w / 2, width = ns ? b.w : b.d;
    const at = (u: number, o: number) => colliders.push(circle(b.x + fx * (half + o) + (ns ? u : 0), b.z + fz * (half + o) + (ns ? 0 : -u * fx), b.style === "bank" ? 0.35 : 0.3));
    if (b.style === "mansion") for (const u of [-0.27, -0.09, 0.09, 0.27]) at(u * width, 2.4);
    else for (let i = 0; i < 4; i++) at((i / 3 - 0.5) * width * 0.65, 1.2);
  }
  // the island: scenery that stands in the way, and the sea and the lake as walls
  for (const d of DECOR) { const r = decorRadius(d); if (r) colliders.push(circle(d.x, d.z, r)); }
  for (const w of WATER_BOXES) colliders.push(box(w.minX, w.maxX, w.minZ, w.maxZ));
  return { buildings, props, areas, colliders, places, blocks: blocks.map(({ side: _s, ...b }) => b), roads, placeList };
}

export const TOWN: TownData = generateTown();
export const TOWN_BUILDINGS = TOWN.buildings;
export const TOWN_PROPS = TOWN.props;
export const TOWN_AREAS = TOWN.areas;
export const TOWN_PLACES = TOWN.places;
export const TOWN_COLLIDERS: Collider[] = TOWN.colliders;
export const ROADS: RoadSeg[] = TOWN.roads;
/** Where the crew's RV is parked and new runs start: the desert camp, facing east down Dustbowl Hwy towards the city. */
export const RV_SPOT: { x: number; z: number; ry: number } = RV_AT;
/** Every place you can use: shops, ATMs, gas, hospitals, police, houses for sale, the casino and the dealership. */
export const PLACES: Place[] = TOWN.placeList;

/** The place whose lot contains (x, z); the smallest one wins (an ATM over the shop behind it). */
export function placeAt(x: number, z: number): Place | undefined {
  let best: Place | undefined, area = Infinity;
  for (const p of PLACES) {
    const l = p.lot;
    if (Math.abs(x - l.x) <= l.w / 2 && Math.abs(z - l.z) <= l.d / 2 && l.w * l.d < area) { best = p; area = l.w * l.d; }
  }
  return best;
}
/** Places whose door is within r of (x, z). */
export function placesNear(x: number, z: number, r: number): Place[] {
  return PLACES.filter((p) => Math.hypot(p.door.x - x, p.door.z - z) <= r);
}

/** Sidewalk centre-lines: one each side of every road (pedestrians walk along these). */
export const SIDEWALKS: SidewalkSeg[] = ROADS.flatMap((r) => {
  const len = Math.hypot(r.bx - r.ax, r.bz - r.az), nx = -(r.bz - r.az) / len, nz = (r.bx - r.ax) / len, o = r.width / 2 + SIDEWALK_W / 2;
  return [1, -1].map((s) => ({ ax: r.ax + nx * o * s, az: r.az + nz * o * s, bx: r.bx + nx * o * s, bz: r.bz + nz * o * s, width: SIDEWALK_W - 0.5 }));
});
/** Distance from a point to the nearest road centre-line, and that road. */
export function nearestRoad(x: number, z: number): { road: RoadSeg; dist: number } {
  let best = ROADS[0], bd = Infinity;
  for (const r of ROADS) { const d = pointSegDist(x, z, r.ax, r.az, r.bx, r.bz); if (d < bd) { bd = d; best = r; } }
  return { road: best, dist: bd };
}
/** True if (x, z) is on a road surface. */
export function onRoad(x: number, z: number): boolean {
  for (const r of ROADS) if (pointSegDist(x, z, r.ax, r.az, r.bx, r.bz) <= r.width / 2) return true;
  return false;
}

// ---------------------------------------------------------------- broad phase
export const TOWN_CELL = 16;
const GX0 = Math.floor(TOWN_BOUNDS.minX / TOWN_CELL) - 1, GZ0 = Math.floor(TOWN_BOUNDS.minZ / TOWN_CELL) - 1;
const GW = Math.ceil((TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX) / TOWN_CELL) + 3, GH = Math.ceil((TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ) / TOWN_CELL) + 3;
const cellIx = (gx: number, gz: number) => Math.max(0, Math.min(GW - 1, gx - GX0)) + Math.max(0, Math.min(GH - 1, gz - GZ0)) * GW;
/** Flat grid (CSR): the colliders of cell c are cellItems[cellStart[c] .. cellStart[c + 1]). */
const cellStart = new Uint32Array(GW * GH + 1);
let cellItems = new Uint32Array(0);
for (let pass = 0; pass < 2; pass++) {
  const cursor = pass ? cellStart.slice() : cellStart;
  TOWN_COLLIDERS.forEach((c, i) => {
    const [minX, maxX, minZ, maxZ] = c.kind === "box" ? [c.minX, c.maxX, c.minZ, c.maxZ] : [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r];
    for (let gx = Math.floor(minX / TOWN_CELL); gx <= Math.floor(maxX / TOWN_CELL); gx++)
      for (let gz = Math.floor(minZ / TOWN_CELL); gz <= Math.floor(maxZ / TOWN_CELL); gz++) {
        const k = cellIx(gx, gz);
        if (pass) cellItems[cursor[k]++] = i; else cellStart[k + 1]++;
      }
  });
  if (!pass) { for (let k = 0; k < GW * GH; k++) cellStart[k + 1] += cellStart[k]; cellItems = new Uint32Array(cellStart[GW * GH]); }
}
const stamp = new Uint32Array(TOWN_COLLIDERS.length);
let stampGen = 0;
const nearOut: Collider[] = [];
/** Town colliders whose cell is within `r` of (x, z). Returns a SHARED array: use it before the next call. */
export function townCollidersNear(x: number, z: number, r: number): Collider[] {
  nearOut.length = 0;
  stampGen = (stampGen + 1) >>> 0;
  if (stampGen === 0) { stamp.fill(0); stampGen = 1; }
  const gx0 = Math.floor((x - r) / TOWN_CELL), gx1 = Math.floor((x + r) / TOWN_CELL);
  const gz0 = Math.floor((z - r) / TOWN_CELL), gz1 = Math.floor((z + r) / TOWN_CELL);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    if (gx - GX0 < 0 || gx - GX0 >= GW || gz - GZ0 < 0 || gz - GZ0 >= GH) continue;
    const c = cellIx(gx, gz);
    for (let k = cellStart[c]; k < cellStart[c + 1]; k++) {
      const i = cellItems[k];
      if (stamp[i] !== stampGen) { stamp[i] = stampGen; nearOut.push(TOWN_COLLIDERS[i]); }
    }
  }
  return nearOut;
}

// ---------------------------------------------------------------- chunks (for building and culling the city piece by piece)
export const CHUNK = 128;
export const CHUNKS_X = Math.ceil((TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX) / CHUNK);
export const CHUNKS_Z = Math.ceil((TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ) / CHUNK);
/** Index into TOWN_CHUNKS of the chunk holding (x, z) (clamped to the city). */
export function chunkIndex(x: number, z: number): number {
  const cx = Math.max(0, Math.min(CHUNKS_X - 1, Math.floor((x - TOWN_BOUNDS.minX) / CHUNK)));
  const cz = Math.max(0, Math.min(CHUNKS_Z - 1, Math.floor((z - TOWN_BOUNDS.minZ) / CHUNK)));
  return cx + cz * CHUNKS_X;
}
/** Indices into TOWN_BUILDINGS / TOWN_PROPS (by position) and TOWN_AREAS (every chunk an area overlaps: clip to the chunk). */
export interface TownChunk { cx: number; cz: number; minX: number; minZ: number; buildings: Uint32Array; props: Uint32Array; areas: Uint32Array }
export const TOWN_CHUNKS: TownChunk[] = (() => {
  const lists = Array.from({ length: CHUNKS_X * CHUNKS_Z }, () => ({ b: [] as number[], p: [] as number[], a: [] as number[] }));
  TOWN_BUILDINGS.forEach((b, i) => lists[chunkIndex(b.x, b.z)].b.push(i));
  TOWN_PROPS.forEach((p, i) => lists[chunkIndex(p.x, p.z)].p.push(i));
  TOWN_AREAS.forEach((a, i) => {
    const lo = chunkIndex(a.minX, a.minZ), hi = chunkIndex(a.maxX - 1e-6, a.maxZ - 1e-6);
    for (let cz = Math.floor(lo / CHUNKS_X); cz <= Math.floor(hi / CHUNKS_X); cz++) for (let cx = lo % CHUNKS_X; cx <= hi % CHUNKS_X; cx++) lists[cx + cz * CHUNKS_X].a.push(i);
  });
  return lists.map((l, k) => {
    const cx = k % CHUNKS_X, cz = Math.floor(k / CHUNKS_X);
    return { cx, cz, minX: TOWN_BOUNDS.minX + cx * CHUNK, minZ: TOWN_BOUNDS.minZ + cz * CHUNK, buildings: Uint32Array.from(l.b), props: Uint32Array.from(l.p), areas: Uint32Array.from(l.a) };
  });
})();
/** True if a circle of radius r at (x, z) hits any town collider or leaves TOWN_BOUNDS. */
export function townBlocked(x: number, z: number, r: number): boolean {
  const B = TOWN_BOUNDS;
  if (x - r < B.minX || x + r > B.maxX || z - r < B.minZ || z + r > B.maxZ) return true;
  for (const c of townCollidersNear(x, z, r)) if (overlaps(c, x, z, r)) return true;
  return false;
}

// ---------------------------------------------------------------- sidewalks for pedestrians
const swLen = SIDEWALKS.map((s) => Math.hypot(s.bx - s.ax, s.bz - s.az));
const swTotal = swLen.reduce((a, b) => a + b, 0);
/** A random free point on a sidewalk, with the heading along it (ry, 0 = +Z) and which sidewalk it is on. */
export function randomSidewalkPoint(rng: () => number = Math.random): { x: number; z: number; ry: number; seg: number } {
  for (let tries = 0; tries < 20; tries++) {
    let t = rng() * swTotal, i = 0;
    while (i < swLen.length - 1 && t > swLen[i]) { t -= swLen[i]; i++; }
    const s = SIDEWALKS[i], f = Math.min(1, t / swLen[i]);
    const x = s.ax + (s.bx - s.ax) * f, z = s.az + (s.bz - s.az) * f;
    const ry = Math.atan2(s.bx - s.ax, s.bz - s.az) + (rng() < 0.5 ? Math.PI : 0);
    if (!townBlocked(x, z, 0.4) && !onRoad(x, z)) return { x, z, ry, seg: i };
  }
  return { x: CASINO_EXIT.x + 3, z: CASINO_EXIT.z, ry: 0, seg: 0 };
}
