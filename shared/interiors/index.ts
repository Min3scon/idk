// Procedural building interiors (DECISIONS 0008: every building can be entered and robbed). interiorFor(i) turns
// city building i into a furnished floor plan, deterministic from the building's seed. Interiors live outside the
// city, each in its own 64 m slot at x, z >= 4000, so positions stay 2D. One floor only for now: taller buildings
// get stairs as a decorative prop. Pure (no DOM, no three): the host validates moves and searches with it, the client
// draws it and walks into its solids.
//
// Layout: a rectangle sized from the footprint (8-40 m), the entrance in the middle of its south (+Z) wall. A main room
// spans the front; behind it, columns of rooms (one or two deep), each with a door towards the front. Furniture
// hugs the walls (clear of door zones, N/S walls first, then W/E between them) and the middle gets a grid with 1 m
// aisles, so every room, container and spawn stays reachable by construction (shared/interiors.test.ts floods it).

import { overlaps, type Collider } from "../colliders";
import { CASINO_SHELL, DEALERSHIP, PLACES, TOWN_BUILDINGS, townBlocked, type Place, type PlaceKind, type Rect, type TownBuilding } from "../town";

export type InteriorKind = "house" | "apartment" | "office" | "shop" | "warehouse" | "diner" | "bar" | "bank" | "police" | "hospital" | "mansion" | "trailer" | "chapel";
export type RoomKind =
  | "living" | "kitchen" | "bedroom" | "bath" | "hall" | "open" | "boss" | "breakroom" | "shopfloor" | "stock" | "storage"
  | "dining" | "barroom" | "lobby" | "vault" | "cells" | "ward" | "study" | "diningroom" | "nave";
/** Furniture is drawn by kind (src/world/interior.ts), later swappable for Blender GLBs named furniture/<kind>. */
export type FurnitureKind =
  | "rug" | "sofa" | "armchair" | "tv" | "shelf" | "bookshelf" | "plant" | "lamp" | "dresser" | "coffee" | "kitchen" | "stove"
  | "fridge" | "dinette" | "bed" | "wardrobe" | "tub" | "toilet" | "sink" | "bench" | "mailbox" | "desk" | "bigdesk" | "safe"
  | "counter" | "gondola" | "display" | "rack" | "crate" | "pallet" | "booth" | "jukebox" | "pool" | "cell" | "hbed"
  | "cabinet" | "stairs" | "barberchair" | "water" | "longtable" | "piano" | "locker"
  | "lab_cauldron" | "lab_bottler" | "lab_mixer" | "lab_rack" | "lab_fridge"; // H2 home lab gear (shared/lab.ts)
export type ContainerKind = "drawer" | "register" | "safe" | "jewels" | "locker";

export interface Room extends Rect { kind: RoomKind }
/** A gap in a wall. axis "x": the wall runs along X (door faces Z). */
export interface Door { x: number; z: number; w: number; axis: "x" | "z" }
/** (x, z) centre; w, d the world-axis footprint (already rotated); ry the way its front faces (0 = +Z). */
export interface Furniture { kind: FurnitureKind; x: number; z: number; ry: number; w: number; d: number; h: number }
/** (x, z) is where you stand to search it: just in front of its furniture. */
export interface Container { id: string; kind: ContainerKind; x: number; z: number; loot: number }
export interface Spawn { role: "resident" | "clerk" | "worker" | "guard"; x: number; z: number; ry: number; when: "day" | "night" | "always" }
export interface Interior {
  building: number; kind: InteriorKind; sub: PlaceKind | null; name: string; seed: number;
  bounds: Rect; height: number;
  rooms: Room[]; walls: Rect[]; doors: Door[]; windows: Door[];
  furniture: Furniture[]; containers: Container[]; spawns: Spawn[];
  /** Where you appear inside (facing -Z, into the building); the entrance door is doors[0]. */
  exit: { x: number; z: number };
  /** The building's front door in the city; ry faces out. */
  door: { x: number; z: number; ry: number };
  /** Walls and furniture you can't walk through. */
  solids: Collider[];
}

export const SLOT_X0 = 4000, SLOT_Z0 = 4000, SLOT = 64, SLOT_COLS = 64;
export const ENTER_RANGE = 3;
export const SEARCH_RANGE = 1.6;
export const SEARCH_MS: Record<ContainerKind, number> = { drawer: 1500, locker: 2000, jewels: 2500, register: 3000, safe: 6000 };
export const WALL_T = 0.25;

export const slotCentre = (i: number) => ({ x: SLOT_X0 + (i % SLOT_COLS) * SLOT, z: SLOT_Z0 + Math.floor(i / SLOT_COLS) * SLOT });
/** The building whose interior slot holds (x, z), or -1 (the city). */
export function slotOf(x: number, z: number): number {
  const gx = Math.round((x - SLOT_X0) / SLOT), gz = Math.round((z - SLOT_Z0) / SLOT);
  if (gx < 0 || gz < 0 || gx >= SLOT_COLS) return -1;
  const i = gx + gz * SLOT_COLS;
  return i < TOWN_BUILDINGS.length ? i : -1;
}
/** A spot inside an interior (its building's slot far off the map) is that building's front door: for the police,
 *  the map and a crew put back after a host move. Anywhere else is itself. */
export function street(x: number, z: number): { x: number; z: number } {
  const d = x >= SLOT_X0 - 32 ? DOORS[slotOf(x, z)] : null;
  return d ? { x: d.x, z: d.z } : { x, z };
}
/** Z19: where someone stuck off the land goes: the door of the interior slot they're at, else the nearest front door
 *  (a street spot every building has), with its name for the "Washed up at ..." line. */
export function safeSpot(x: number, z: number): { x: number; z: number; ry: number; name: string } {
  const b = x >= SLOT_X0 - 32 ? slotOf(x, z) : -1;
  let best = b >= 0 && DOORS[b] ? b : -1, bd = Infinity;
  if (best < 0) DOORS.forEach((d, i) => { const dd = d ? Math.hypot(d.x - x, d.z - z) : Infinity; if (dd < bd) { bd = dd; best = i; } });
  const d = DOORS[best]!;
  return { x: d.x, z: d.z, ry: d.ry, name: interiorFor(best).name };
}

const RY = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const FACE = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
function rngOf(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Building index -> its place (shop, bank, house for sale...), matched by position. */
const PLACE_OF: (Place | undefined)[] = (() => {
  const by = new Map<string, Place>();
  for (const p of PLACES) if (p.kind !== "atm") by.set(`${p.x},${p.z}`, p);
  return TOWN_BUILDINGS.map((b) => by.get(`${b.x},${b.z}`));
})();

/** The casino and the dealership have their own walk-in interiors (src/world/casino.ts, dealership.ts). */
const ownInterior = (b: TownBuilding) =>
  (b.x > CASINO_SHELL.minX - 2 && b.x < CASINO_SHELL.maxX + 2 && b.z > CASINO_SHELL.minZ - 2 && b.z < CASINO_SHELL.maxZ + 2) ||
  (Math.abs(b.x - DEALERSHIP.x) < 30 && Math.abs(b.z - DEALERSHIP.z) < 30);

/** Front door of every building (null: no generated interior). Places keep theirs; others stand 1 m out from the
 *  middle of the front face, nudged along it if a prop or a neighbour is in the way. */
export const DOORS: ({ x: number; z: number; ry: number } | null)[] = TOWN_BUILDINGS.map((b, i) => {
  if (ownInterior(b)) return null;
  const ry = RY[b.front], p = PLACE_OF[i];
  if (p) return { x: p.door.x, z: p.door.z, ry };
  const [nx, nz] = FACE[b.front], half = (b.front % 2 === 0 ? b.w : b.d) / 2;
  for (const out of [1, 1.6, 0.7]) for (const u of [0, 1.5, -1.5, 3, -3]) {
    if (Math.abs(u) > half - 0.8 && u !== 0) continue;
    const x = b.x + nx * (b.w / 2 + out) + nz * u, z = b.z + nz * (b.d / 2 + out) - nx * u;
    if (!townBlocked(x, z, 0.3)) return { x, z, ry };
  }
  return null;
});

function kindOf(b: TownBuilding, p: Place | undefined): InteriorKind {
  switch (p?.kind) {
    case "diner": case "bar": case "bank": case "police": case "hospital": return p.kind;
    case "spray": case "chop": return "warehouse";
    case "sharkOffice": case "realestate": return "office";
    case "house": return b.style === "mansion" || b.style === "trailer" ? b.style : "house";
    case undefined: break;
    default: return "shop";
  }
  switch (b.style) {
    case "chapel": return "chapel";
    case "tower": case "office": return "office";
    case "shop": case "pawn": case "gas": return "shop";
    case "apartment": case "hotel": case "motel": return "apartment";
    case "house": case "shack": return "house";
    case "warehouse": case "stadium": return "warehouse";
    default: return b.style;
  }
}

/** back: rooms in columns behind the main room; side: a column of rooms down one side; hall: a lobby, then a corridor
 *  with rooms either side. Each building picks one of its kind's modes by seed (I2: no two alike). */
type Mode = "back" | "side" | "hall";
interface Plan { main: RoomKind; back: RoomKind[]; front: number; rows: boolean; h: number; label: string; modes: Mode[] }
const PLANS: Record<InteriorKind, Plan> = {
  house: { main: "living", back: ["kitchen", "bedroom", "bath", "bedroom"], front: 0.5, rows: true, h: 3, label: "House", modes: ["back", "side", "hall"] },
  apartment: { main: "hall", back: ["living", "bedroom", "kitchen", "bedroom", "bath", "living"], front: 0.4, rows: true, h: 3, label: "Apartments", modes: ["hall", "hall", "back"] },
  mansion: { main: "living", back: ["diningroom", "kitchen", "study", "bedroom", "bedroom", "bath"], front: 0.45, rows: true, h: 3.6, label: "Mansion", modes: ["back", "hall", "side"] },
  trailer: { main: "living", back: ["bedroom", "bath"], front: 0.6, rows: false, h: 2.6, label: "Trailer", modes: ["side", "back"] },
  office: { main: "open", back: ["boss", "breakroom", "open"], front: 0.55, rows: true, h: 3.4, label: "Offices", modes: ["back", "hall", "side"] },
  shop: { main: "shopfloor", back: ["stock"], front: 0.7, rows: false, h: 3.6, label: "Shop", modes: ["back", "side"] },
  warehouse: { main: "storage", back: ["boss", "stock", "breakroom"], front: 0.72, rows: false, h: 6, label: "Warehouse", modes: ["back", "side"] },
  diner: { main: "dining", back: ["kitchen", "stock"], front: 0.68, rows: false, h: 3.4, label: "Diner", modes: ["back", "side"] },
  bar: { main: "barroom", back: ["stock", "bath"], front: 0.68, rows: false, h: 3.4, label: "Bar", modes: ["back", "side"] },
  bank: { main: "lobby", back: ["vault", "boss"], front: 0.6, rows: false, h: 4, label: "Bank", modes: ["back", "side"] },
  police: { main: "lobby", back: ["open", "cells", "boss", "cells"], front: 0.5, rows: true, h: 3.4, label: "Police Station", modes: ["hall", "back"] },
  hospital: { main: "lobby", back: ["ward", "ward", "open", "ward"], front: 0.45, rows: true, h: 3.4, label: "Hospital", modes: ["hall", "back"] },
  chapel: { main: "nave", back: ["boss"], front: 0.8, rows: false, h: 5, label: "Chapel", modes: ["back", "side"] },
};

// [kind, along the wall, depth, height, only this side (0 N, 1 E, 2 S, 3 W), gap to the wall]
type WallItem = [FurnitureKind, number, number, number, number?, number?];
// [kind, w, d, h, aisle, at most]
type Grid = [FurnitureKind, number, number, number, number, number];
interface Recipe { wall: WallItem[]; grid?: Grid; rug?: boolean }
const PLANT: WallItem = ["plant", 0.6, 0.6, 1.3];
const LAMP: WallItem = ["lamp", 0.5, 0.5, 1.6];
const TILL: WallItem = ["counter", 4, 0.8, 1.05, 3, 1.2];
const TV: WallItem = ["tv", 1.5, 0.5, 1.2], ARMCHAIR: WallItem = ["armchair", 0.9, 0.9, 0.85], WATER: WallItem = ["water", 0.5, 0.5, 1.3];
const FRIDGE: WallItem = ["fridge", 1.8, 0.8, 2], SHELF: WallItem = ["shelf", 2.4, 0.6, 1.9], CRATE: WallItem = ["crate", 1, 1, 0.9];
const BOOKS: WallItem = ["bookshelf", 1.2, 0.4, 1.9], PIANO: WallItem = ["piano", 1.6, 0.7, 1.2], JUKEBOX: WallItem = ["jukebox", 0.9, 0.6, 1.6];
const BOOTH: WallItem = ["booth", 1.4, 1.9, 1], LOCKER: WallItem = ["locker", 1.6, 0.5, 1.9], DISPLAY: WallItem = ["display", 1.6, 0.6, 1];
/** A few hand-made looks per room kind; each room picks one by seed (I2). */
const RECIPES: Record<RoomKind, Recipe[]> = {
  living: [
    { wall: [["sofa", 2.2, 0.9, 0.85], TV, BOOKS, PLANT, LAMP, ["dresser", 1.2, 0.5, 0.9], ARMCHAIR], grid: ["coffee", 1.1, 0.6, 0.42, 1, 1], rug: true },
    { wall: [["sofa", 2.6, 0.9, 0.85], PIANO, ARMCHAIR, ARMCHAIR, PLANT, ["cabinet", 1.2, 0.5, 0.95], LAMP], grid: ["coffee", 1.3, 0.7, 0.42, 1, 1], rug: true },
    { wall: [TV, ["sofa", 2, 0.9, 0.85], ["sofa", 2, 0.9, 0.85], ["shelf", 1.6, 0.45, 1.6], JUKEBOX, PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1, 1] },
  ],
  kitchen: [
    { wall: [["kitchen", 2.4, 0.7, 0.95], ["fridge", 0.9, 0.75, 1.9], ["stove", 0.8, 0.7, 0.95], ["cabinet", 1.2, 0.5, 0.95], PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1, 1] },
    { wall: [["kitchen", 3.2, 0.7, 0.95], ["stove", 0.8, 0.7, 0.95], ["fridge", 0.9, 0.75, 1.9], ["sink", 0.6, 0.5, 0.9], ["cabinet", 1, 0.5, 0.95]], grid: ["longtable", 2.6, 1.9, 0.78, 1, 1] },
    { wall: [["fridge", 0.9, 0.75, 1.9], ["kitchen", 1.8, 0.7, 0.95], ["stove", 0.8, 0.7, 0.95], ["kitchen", 1.6, 0.7, 0.95], WATER, LAMP] },
  ],
  bedroom: [
    { wall: [["bed", 1.6, 2.1, 0.6, 0], ["dresser", 1.2, 0.5, 1], ["wardrobe", 1.4, 0.65, 2.1], ["lamp", 0.45, 0.45, 1.3], PLANT], rug: true },
    { wall: [["bed", 1, 2, 0.6, 0], ["bed", 1, 2, 0.6, 0], ["dresser", 1, 0.5, 1], ["lamp", 0.45, 0.45, 1.3], ["shelf", 1.2, 0.4, 1.6]] },
    { wall: [["bed", 1.8, 2.1, 0.6], ["wardrobe", 1.4, 0.65, 2.1], ["desk", 1.4, 0.9, 0.75], TV, ARMCHAIR], rug: true },
  ],
  bath: [
    { wall: [["tub", 1.7, 0.8, 0.6], ["toilet", 0.5, 0.7, 0.8], ["sink", 0.6, 0.5, 0.9], ["cabinet", 0.6, 0.35, 0.8]] },
    { wall: [["toilet", 0.5, 0.7, 0.8], ["sink", 0.6, 0.5, 0.9], ["sink", 0.6, 0.5, 0.9], ["tub", 1.5, 0.8, 0.6], PLANT] },
  ],
  hall: [
    { wall: [["mailbox", 2, 0.4, 1.6], ["bench", 1.6, 0.5, 0.5], ["plant", 0.7, 0.7, 1.4], ["plant", 0.7, 0.7, 1.4], LAMP], rug: true },
    { wall: [["mailbox", 1.6, 0.4, 1.6], BOOKS, ARMCHAIR, PLANT, WATER] },
  ],
  open: [
    { wall: [WATER, ["cabinet", 1, 0.5, 1.3], ["plant", 0.7, 0.7, 1.4], BOOKS, ["cabinet", 1, 0.5, 1.3], PLANT], grid: ["desk", 1.5, 1.5, 0.75, 1.1, 12] },
    { wall: [["cabinet", 1, 0.5, 1.3], ["sofa", 2, 0.9, 0.85], TV, PLANT, ["plant", 0.7, 0.7, 1.4], WATER], grid: ["longtable", 3, 1.9, 0.78, 1.3, 3] },
    { wall: [BOOKS, BOOKS, ["cabinet", 1, 0.5, 1.3], WATER, LAMP], grid: ["desk", 1.5, 1.5, 0.75, 0.8, 16] },
  ],
  boss: [
    { wall: [["safe", 0.8, 0.8, 1], ["bookshelf", 1.4, 0.4, 2], ["plant", 0.7, 0.7, 1.4], ["sofa", 2, 0.9, 0.85]], grid: ["bigdesk", 2, 1.7, 0.8, 1, 1], rug: true },
    { wall: [["safe", 0.8, 0.8, 1], TV, ARMCHAIR, ARMCHAIR, BOOKS], grid: ["bigdesk", 2, 1.7, 0.8, 1, 1] },
  ],
  breakroom: [
    { wall: [["kitchen", 2, 0.7, 0.95], ["fridge", 0.9, 0.75, 1.9], WATER, PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1, 2] },
    { wall: [["kitchen", 1.6, 0.7, 0.95], ["fridge", 0.9, 0.75, 1.9], TV, ["sofa", 2, 0.9, 0.85], LOCKER], grid: ["dinette", 1.9, 1.7, 0.75, 1, 1] },
  ],
  shopfloor: [{ wall: [TILL, FRIDGE, FRIDGE, SHELF, SHELF, PLANT], grid: ["gondola", 3, 0.9, 1.5, 1.3, 8] }],
  stock: [
    { wall: [["safe", 0.8, 0.8, 1], ["shelf", 2, 0.6, 2], ["shelf", 2, 0.6, 2], CRATE, CRATE, ["cabinet", 1, 0.5, 1.3]] },
    { wall: [["safe", 0.8, 0.8, 1], CRATE, CRATE, CRATE, ["rack", 2, 0.5, 2], LOCKER] },
  ],
  storage: [
    { wall: [["crate", 1.2, 1.2, 1.1], ["crate", 1.2, 1.2, 1.1], ["shelf", 3, 0.8, 2.6], ["shelf", 3, 0.8, 2.6], ["crate", 1.2, 1.2, 1.1], ["locker", 1.6, 0.5, 1.9]], grid: ["pallet", 4, 1.3, 3.2, 2, 24] },
    { wall: [["shelf", 3, 0.8, 2.6], ["locker", 1.6, 0.5, 1.9], ["crate", 1.2, 1.2, 1.1], WATER], grid: ["crate", 1.6, 1.6, 1.4, 1.8, 30] },
    { wall: [["crate", 1.2, 1.2, 1.1], ["crate", 1.2, 1.2, 1.1], ["locker", 1.6, 0.5, 1.9], ["kitchen", 2, 0.7, 0.95]], grid: ["rack", 3, 1, 2.4, 2.2, 16] },
  ],
  dining: [
    { wall: [TILL, BOOTH, BOOTH, BOOTH, JUKEBOX, PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1.1, 6] },
    { wall: [TILL, BOOTH, BOOTH, BOOTH, BOOTH, PLANT], grid: ["booth", 1.4, 1.9, 1, 1.3, 6] },
    { wall: [TILL, JUKEBOX, FRIDGE, PLANT, LAMP], grid: ["dinette", 1.9, 1.7, 0.75, 1.4, 9] },
  ],
  barroom: [
    { wall: [["counter", 4.5, 0.8, 1.1, 3, 1.3], JUKEBOX, BOOTH, BOOTH, ["shelf", 2, 0.5, 1.9], PLANT], grid: ["pool", 2.4, 1.4, 0.85, 1.6, 1] },
    { wall: [["counter", 4.5, 0.8, 1.1, 3, 1.3], PIANO, BOOTH, BOOTH, TV, LAMP], grid: ["dinette", 1.9, 1.7, 0.75, 1.2, 4] },
    { wall: [["counter", 4.5, 0.8, 1.1, 3, 1.3], BOOTH, BOOTH, JUKEBOX, ["shelf", 2, 0.5, 1.9], PLANT], grid: ["pool", 2.4, 1.4, 0.85, 1.6, 2] },
  ],
  lobby: [
    { wall: [["counter", 5, 0.8, 1.1, 3, 1.3], ["bench", 1.8, 0.5, 0.5], ["plant", 0.8, 0.8, 1.6], ["plant", 0.8, 0.8, 1.6], WATER], rug: true },
    { wall: [["counter", 5, 0.8, 1.1, 3, 1.3], ["sofa", 2.2, 0.9, 0.85], ARMCHAIR, TV, PLANT, WATER], grid: ["bench", 2, 0.6, 0.5, 1.3, 4] },
  ],
  vault: [{ wall: [["safe", 1, 0.9, 1.4], ["safe", 1, 0.9, 1.4], ["locker", 2, 0.5, 2], ["locker", 2, 0.5, 2], ["safe", 1, 0.9, 1.4]] }],
  cells: [{ wall: [["cell", 2.6, 2, 2.4, 0], ["bench", 1.6, 0.5, 0.5], ["locker", 1.6, 0.5, 1.9]] }],
  nave: [{ wall: [["longtable", 3, 0.9, 1, 0], ["piano", 1.6, 0.7, 1.2], ["plant", 0.8, 0.8, 1.6], ["plant", 0.8, 0.8, 1.6], LAMP, LAMP], grid: ["bench", 3, 0.6, 0.5, 0.9, 12] }],
  ward: [
    { wall: [["hbed", 1, 2.1, 0.75, 0], ["hbed", 1, 2.1, 0.75, 0], ["hbed", 1, 2.1, 0.75, 0], ["cabinet", 0.9, 0.5, 1.4], PLANT] },
    { wall: [["hbed", 1, 2.1, 0.75, 0], ["hbed", 1, 2.1, 0.75, 2], ["hbed", 1, 2.1, 0.75, 0], ["hbed", 1, 2.1, 0.75, 2], TV, WATER] },
  ],
  study: [{ wall: [["bookshelf", 1.6, 0.45, 2.2], ["bookshelf", 1.6, 0.45, 2.2], ["safe", 0.8, 0.8, 1], ARMCHAIR, ["plant", 0.7, 0.7, 1.4]], grid: ["bigdesk", 2, 1.7, 0.8, 1, 1], rug: true }],
  diningroom: [
    { wall: [["cabinet", 1.6, 0.5, 1], ["plant", 0.8, 0.8, 1.5], ["piano", 1.6, 0.7, 1.1], LAMP], grid: ["longtable", 3.2, 1.9, 0.78, 1, 1], rug: true },
    { wall: [["cabinet", 1.6, 0.5, 1], ["cabinet", 1.6, 0.5, 1], ARMCHAIR, PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1, 2], rug: true },
  ],
};
/** Shop floors by place kind, or by the look of a plain shop's sign (SIGN_SHOP). */
const SHOPS: Record<string, Recipe[]> = {
  convenience: [
    RECIPES.shopfloor[0],
    { wall: [TILL, FRIDGE, FRIDGE, FRIDGE, WATER, LAMP], grid: ["gondola", 2.4, 0.9, 1.5, 1.2, 10] },
    { wall: [TILL, SHELF, SHELF, SHELF, FRIDGE, CRATE], grid: ["gondola", 3.6, 0.9, 1.3, 1.5, 4] },
  ],
  gas: [
    { wall: [TILL, FRIDGE, FRIDGE, FRIDGE, ["kitchen", 2, 0.7, 0.95], WATER], grid: ["gondola", 2, 0.9, 1.3, 1.3, 3] },
    { wall: [TILL, FRIDGE, FRIDGE, SHELF, WATER, PLANT], grid: ["gondola", 2.4, 0.9, 1.3, 1.4, 4] },
  ],
  pawn: [{ wall: [TILL, DISPLAY, DISPLAY, TV, PIANO, JUKEBOX, BOOKS, ARMCHAIR, LAMP], grid: ["display", 1.6, 0.7, 1, 1.4, 3] }],
  garden: [{ wall: [TILL, ["shelf", 2, 0.6, 1.6], CRATE, CRATE, WATER, ["plant", 0.9, 0.9, 1.7], ["plant", 0.9, 0.9, 1.7]], grid: ["plant", 0.9, 0.9, 1.5, 1, 16] }],
  hardware: [{ wall: [TILL, ["rack", 2.4, 0.5, 2.2], ["rack", 2.4, 0.5, 2.2], ["shelf", 2.4, 0.6, 2.2], LOCKER, CRATE], grid: ["pallet", 3, 1.2, 2.4, 1.6, 6] }],
  jeweller: [
    { wall: [TILL, DISPLAY, DISPLAY, PLANT, LAMP], grid: ["display", 1.6, 0.7, 1, 1.2, 6], rug: true },
    { wall: [TILL, DISPLAY, DISPLAY, DISPLAY, ["safe", 0.8, 0.8, 1], LAMP, LAMP, PLANT], grid: ["display", 1.2, 1.2, 1, 1.4, 4], rug: true },
  ],
  gun: [
    { wall: [TILL, ["rack", 2.4, 0.4, 2], ["rack", 2.4, 0.4, 2], DISPLAY, PLANT], grid: ["display", 1.6, 0.7, 1, 1.2, 4] },
    { wall: [TILL, ["rack", 2.4, 0.4, 2], LOCKER, LOCKER, ["safe", 0.8, 0.8, 1], CRATE, CRATE], grid: ["display", 1.6, 0.7, 1, 1.5, 4] },
  ],
  clothes: [
    { wall: [TILL, ["shelf", 2.4, 0.5, 1.9], ["shelf", 2.4, 0.5, 1.9], ["wardrobe", 1.4, 0.65, 2.1], ["wardrobe", 1.4, 0.65, 2.1], LAMP, PLANT], grid: ["rack", 1.8, 0.6, 1.5, 1.2, 8], rug: true },
    { wall: [TILL, ["rack", 2.4, 0.5, 1.8], ["rack", 2.4, 0.5, 1.8], ["wardrobe", 1.4, 0.65, 2.1], ARMCHAIR, PLANT], grid: ["display", 1.4, 0.8, 1, 1.4, 4] },
  ],
  shoes: [
    { wall: [TILL, SHELF, SHELF, SHELF, ["bench", 1.6, 0.5, 0.5], PLANT], grid: ["bench", 1.8, 0.6, 0.5, 1.4, 4] },
    { wall: [TILL, SHELF, SHELF, ARMCHAIR, ARMCHAIR, LAMP], grid: ["display", 1.4, 0.7, 1, 1.3, 6], rug: true },
  ],
  barber: [
    { wall: [TILL, ["barberchair", 0.9, 1.1, 1], ["barberchair", 0.9, 1.1, 1], ["barberchair", 0.9, 1.1, 1], ["sink", 0.6, 0.5, 0.9], ["bench", 1.8, 0.5, 0.5], PLANT] },
    { wall: [TILL, ["barberchair", 0.9, 1.1, 1], ["barberchair", 0.9, 1.1, 1], ["sink", 0.6, 0.5, 0.9], ["sink", 0.6, 0.5, 0.9], ["sofa", 2, 0.9, 0.85], TV, WATER] },
  ],
  cafe: [
    { wall: [TILL, FRIDGE, ["kitchen", 2.4, 0.7, 0.95], PLANT, LAMP, JUKEBOX], grid: ["dinette", 1.9, 1.7, 0.75, 1.1, 6] },
    { wall: [TILL, ["kitchen", 2.4, 0.7, 0.95], BOOTH, BOOTH, PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1.3, 4] },
  ],
  office: [{ wall: [TILL, ["cabinet", 1, 0.5, 1.3], BOOKS, WATER, PLANT, ["sofa", 2, 0.9, 0.85]], grid: ["desk", 1.5, 1.5, 0.75, 1.2, 4] }],
  beds: [{ wall: [TILL, ["bed", 1.6, 2.1, 0.6], PLANT, LAMP], grid: ["bed", 1.6, 2.1, 0.6, 1.2, 8] }],
  lamps: [{ wall: [TILL, LAMP, LAMP, LAMP, LAMP, ["shelf", 2, 0.5, 1.6]], grid: ["lamp", 0.5, 0.5, 1.6, 1, 20] }],
  gallery: [{ wall: [TILL, PLANT, PLANT, LAMP, LAMP, PIANO], grid: ["bench", 2, 0.6, 0.5, 2, 4], rug: true }],
  goat: [{ wall: [TILL, CRATE, CRATE, WATER, PLANT, PLANT], grid: ["crate", 1.2, 1.2, 1.1, 1.6, 8] }],
  gym: [{ wall: [TILL, LOCKER, LOCKER, WATER, TV, PLANT], grid: ["bench", 1.8, 0.6, 0.5, 1.4, 6] }],
};
/** Plain high-street shops look like what their sign says. */
const SIGN_SHOP: Record<string, string> = {
  ...Object.fromEntries(["Brew-ha-ha Coffee", "Bubble Tea Trouble", "Donut Disturb", "Fried Everything", "Hot Dog Hotline", "Juice Is Loose", "Nacho Average Store",
    "Pizza Pizzazz", "Taco 'Bout It", "Waffle Shuffle", "Wok This Way", "Spoons R Us"].map((n) => [n, "cafe"])),
  ...Object.fromEntries(["Bob's Discount Lawyers", "Insurance Maybe", "Loans Loans Loans", "Tax Advice (Probably)", "Bank of Mattress", "Copy Shop Copy Shop", "Psychic (Closed)"].map((n) => [n, "office"])),
  ...Object.fromEntries(["Big Hat Emporium", "Knit Wits", "Llama Laundromat", "Cheap Wigs"].map((n) => [n, "clothes"])),
  ...Object.fromEntries(["Nail It Salon", "Tattoos & Apologies", "Discount Dentist"].map((n) => [n, "barber"])),
  ...Object.fromEntries(["Second Hand First Rate", "Vacuum Sales (Sucks)", "Pet Rocks Unlimited"].map((n) => [n, "pawn"])),
  ...Object.fromEntries(["The Velvet Painting Gallery", "Moustache Museum", "Clown College"].map((n) => [n, "gallery"])),
  "Socks & Regret": "shoes", "Mattress Mountain": "beds", "Lamps & Lamps": "lamps", "Rent-a-Goat": "goat", "Gym & Tonic": "gym",
};
/** One or two extra pieces per room, so rooms of a kind don't match (I2). */
const HOMEY = new Set<InteriorKind>(["house", "apartment", "mansion", "trailer"]);
const DECOR: WallItem[] = [PLANT, LAMP, BOOKS, TV, ARMCHAIR, ["plant", 0.8, 0.8, 1.6], ["cabinet", 1, 0.5, 0.95]];
const WORK_DECOR: WallItem[] = [PLANT, WATER, LAMP, ["cabinet", 1, 0.5, 1.3], ["plant", 0.8, 0.8, 1.6]];

const MUST: Partial<Record<InteriorKind, RoomKind>> = { house: "bedroom", apartment: "bedroom", mansion: "bedroom", trailer: "bedroom", bank: "vault", police: "cells", hospital: "ward", shop: "stock", bar: "stock", diner: "kitchen" };
const LOOT: Record<ContainerKind, [number, number]> = { drawer: [15, 60], locker: [20, 90], register: [60, 220], jewels: [150, 500], safe: [300, 1200] };
const RICH: Partial<Record<InteriorKind, number>> = { mansion: 2.5, bank: 4, trailer: 0.4, office: 1.3 };
const COMMERCIAL = new Set<InteriorKind>(["shop", "diner", "bar", "bank"]);

export function generateInterior(i: number): Interior {
  const b = TOWN_BUILDINGS[i], place = PLACE_OF[i] ?? null;
  const rnd = rngOf((b.seed * 7919 + i * 104729) | 0);
  const kind = kindOf(b, place ?? undefined), plan = PLANS[kind];
  const along = b.front % 2 === 0 ? b.w : b.d, deep = b.front % 2 === 0 ? b.d : b.w;
  const W = clamp(Math.round(along), 8, 40), D = clamp(Math.round(deep), 8, 40), c = slotCentre(i);
  const bounds: Rect = { minX: c.x - W / 2, maxX: c.x + W / 2, minZ: c.z - D / 2, maxZ: c.z + D / 2 };
  const T = WALL_T;
  const walls: Rect[] = [], doors: Door[] = [], rooms: Room[] = [];
  const half = (v: number) => Math.round(v * 2) / 2;
  const pick = <V,>(a: readonly V[]): V => a[Math.floor(rnd() * a.length)];
  const shuffle = <V,>(a: V[]): V[] => { for (let k = a.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [a[k], a[j]] = [a[j], a[k]]; } return a; };
  /** a..e cut into n pieces, each within 15% of even, on half metres. */
  const cuts = (a: number, e: number, n: number) => {
    const w = Array.from({ length: n }, () => 0.85 + rnd() * 0.3), s = w.reduce((p, q) => p + q, 0), out = [a];
    for (let k = 0; k < n - 1; k++) out.push(half(out[k] + ((e - a) * w[k]) / s));
    return [...out, e];
  };

  /** A wall along X at z (axis "x") or along Z at x (axis "z"), from a to b, with door gaps of width gw. */
  function wall(axis: "x" | "z", at: number, a: number, e: number, gaps: number[], gw: number) {
    const seg = (p: number, q: number) => { if (q - p > 0.01) walls.push(axis === "x" ? { minX: p, maxX: q, minZ: at - T / 2, maxZ: at + T / 2 } : { minX: at - T / 2, maxX: at + T / 2, minZ: p, maxZ: q }); };
    let p = a;
    for (const g of gaps) {
      seg(p, g - gw / 2);
      p = g + gw / 2;
      doors.push(axis === "x" ? { x: g, z: at, w: gw, axis } : { x: at, z: g, w: gw, axis });
    }
    seg(p, e);
  }
  // I2: the floor plan by seed: which mode, which side, how deep, the entrance off-centre in wide buildings
  const spin = Math.floor(rnd() * plan.back.length), back = [...plan.back.slice(spin), ...plan.back.slice(0, spin)];
  let mode = pick(plan.modes);
  if (mode === "hall" && (W < 10 || D < 9)) mode = "back";
  if (mode === "side" && W < 9) mode = "back";
  const west = rnd() < 0.5, sw = clamp(half(W * (0.3 + rnd() * 0.1)), 3.5, 9), cw = rnd() < 0.5 ? 2.2 : 2.8;
  let ex = c.x + (W >= 14 ? pick([0, -1, 1]) * half(W / 4) : 0);
  if (mode === "side") ex = clamp(ex, (west ? bounds.minX + sw : bounds.minX) + 1.6, (west ? bounds.maxX : bounds.maxX - sw) - 1.6);
  if (mode === "hall") ex = clamp(half(ex), bounds.minX + 3.2 + cw / 2, bounds.maxX - 3.2 - cw / 2);
  wall("x", bounds.maxZ, bounds.minX - T / 2, bounds.maxX + T / 2, [ex], 1.8); // entrance: doors[0]
  wall("x", bounds.minZ, bounds.minX - T / 2, bounds.maxX + T / 2, [], 0);
  wall("z", bounds.minX, bounds.minZ, bounds.maxZ, [], 0);
  wall("z", bounds.maxX, bounds.minZ, bounds.maxZ, [], 0);

  if (mode === "side") { // the main room full depth, a column of rooms down one side
    const xw = west ? bounds.minX + sw : bounds.maxX - sw, a = west ? bounds.minX : xw, e = west ? xw : bounds.maxX;
    rooms.push({ kind: plan.main, minX: west ? xw : bounds.minX, maxX: west ? bounds.maxX : xw, minZ: bounds.minZ, maxZ: bounds.maxZ });
    const n = Math.max(1, Math.min(back.length, Math.floor(D / 3.8))), zs = cuts(bounds.minZ, bounds.maxZ, n);
    wall("z", xw, bounds.minZ, bounds.maxZ, zs.slice(0, n).map((z, k) => (z + zs[k + 1]) / 2), 1.2);
    for (let k = 0; k < n; k++) {
      if (k) wall("x", zs[k], a, e, [], 0);
      rooms.push({ kind: back[k % back.length], minX: a, maxX: e, minZ: zs[k], maxZ: zs[k + 1] });
    }
  } else if (mode === "hall") { // a lobby across the front, a corridor from the entrance, rooms either side
    const zs = bounds.maxZ - Math.max(3.5, half(D * (0.25 + rnd() * 0.1))), l = ex - cw / 2, r = ex + cw / 2;
    rooms.push({ kind: plan.main, minX: bounds.minX, maxX: bounds.maxX, minZ: zs, maxZ: bounds.maxZ });
    rooms.push({ kind: "hall", minX: l, maxX: r, minZ: bounds.minZ, maxZ: zs });
    wall("x", zs, bounds.minX, bounds.maxX, [ex], cw);
    let k = 0;
    for (const [a, e, at] of [[bounds.minX, l, l], [r, bounds.maxX, r]]) {
      const n = Math.max(1, Math.floor((zs - bounds.minZ) / 3.6)), z = cuts(bounds.minZ, zs, n);
      wall("z", at, bounds.minZ, zs, z.slice(0, n).map((v, j) => (v + z[j + 1]) / 2), 1.1);
      for (let j = 0; j < n; j++) {
        if (j) wall("x", z[j], a, e, [], 0);
        rooms.push({ kind: back[k++ % back.length], minX: a, maxX: e, minZ: z[j], maxZ: z[j + 1] });
      }
    }
  } else { // the main room across the front; columns of back rooms behind it, one or two deep
    let fd = Math.max(4, half(D * (plan.front + (rnd() - 0.5) * 0.14)));
    if (D - fd < 3.5) fd = D;
    const zs = bounds.maxZ - fd;
    rooms.push({ kind: plan.main, minX: bounds.minX, maxX: bounds.maxX, minZ: zs, maxZ: bounds.maxZ });
    if (fd < D) {
      const rows = plan.rows && zs - bounds.minZ >= 7.2 && rnd() < 0.75 ? 2 : 1;
      const most = Math.max(1, Math.min(Math.ceil(back.length / rows), Math.floor(W / 3.6)));
      const n = most > 1 && rnd() < 0.3 ? most - 1 : most, xs = cuts(bounds.minX, bounds.maxX, n);
      const mids = xs.slice(0, n).map((x, k) => (x + xs[k + 1]) / 2);
      wall("x", zs, bounds.minX, bounds.maxX, mids, 1.2);
      for (let k = 1; k < n; k++) wall("z", xs[k], bounds.minZ, zs, [], 0);
      const zr = rows === 2 ? clamp(half(bounds.minZ + (zs - bounds.minZ) * (0.4 + rnd() * 0.2)), bounds.minZ + 3.5, zs - 3.5) : bounds.minZ;
      for (let k = 0; k < n; k++) {
        rooms.push({ kind: back[k % back.length], minX: xs[k], maxX: xs[k + 1], minZ: zr, maxZ: zs });
        if (rows === 2) {
          wall("x", zr, xs[k], xs[k + 1], [mids[k]], 1.1);
          rooms.push({ kind: back[(n + k) % back.length], minX: xs[k], maxX: xs[k + 1], minZ: bounds.minZ, maxZ: zr });
        }
      }
    }
  }

  // the room a building can't do without (a bed to sleep in, the bank's vault) takes the biggest back room if the plan lost it
  const need = MUST[kind];
  if (need && !rooms.some((m) => m.kind === need)) {
    const big = rooms.slice(1).filter((m) => m.kind !== "hall").sort((p, q) => (q.maxX - q.minX) * (q.maxZ - q.minZ) - (p.maxX - p.minX) * (p.maxZ - p.minZ))[0];
    if (big) big.kind = need;
  }

  // windows on the outer walls, every ~3.5 m, clear of doors and inner wall ends
  const windows: Door[] = [];
  const clearOf = (x: number, z: number) => doors.every((d) => Math.hypot(d.x - x, d.z - z) > d.w / 2 + 1) && walls.every((w) => w.maxX - w.minX > 1 && w.maxZ - w.minZ > 1 || Math.hypot((w.minX + w.maxX) / 2 - x, (w.minZ + w.maxZ) / 2 - z) > 0.9);
  for (const [axis, at, a, e] of [["x", bounds.minZ, bounds.minX, bounds.maxX], ["x", bounds.maxZ, bounds.minX, bounds.maxX], ["z", bounds.minX, bounds.minZ, bounds.maxZ], ["z", bounds.maxX, bounds.minZ, bounds.maxZ]] as const) {
    const n = Math.floor((e - a) / 3.5);
    for (let k = 0; k < n; k++) {
      const u = a + ((k + 0.5) * (e - a)) / n, x = axis === "x" ? u : at, z = axis === "x" ? at : u;
      if (clearOf(x, z) && !walls.some((w) => w !== walls[0] && (axis === "x" ? Math.abs(w.minX - u) < 0.8 || Math.abs(w.maxX - u) < 0.8 : Math.abs(w.minZ - u) < 0.8 || Math.abs(w.maxZ - u) < 0.8) && (axis === "x" ? w.maxZ - w.minZ > 1 : w.maxX - w.minX > 1))) windows.push({ x, z, w: 1.4, axis });
    }
  }

  // door zones: nothing solid within 1.4 m of a doorway, either side
  const zones: Rect[] = doors.map((d) => d.axis === "x"
    ? { minX: d.x - d.w / 2 - 0.35, maxX: d.x + d.w / 2 + 0.35, minZ: d.z - 1.4, maxZ: d.z + 1.4 }
    : { minX: d.x - 1.4, maxX: d.x + 1.4, minZ: d.z - d.w / 2 - 0.35, maxZ: d.z + d.w / 2 + 0.35 });
  const hit = (a: Rect, q: Rect) => a.minX < q.maxX && a.maxX > q.minX && a.minZ < q.maxZ && a.maxZ > q.minZ;
  const furniture: Furniture[] = [], containers: Container[] = [], spawns: Spawn[] = [];
  const foot = (f: Furniture): Rect => ({ minX: f.x - f.w / 2, maxX: f.x + f.w / 2, minZ: f.z - f.d / 2, maxZ: f.z + f.d / 2 });
  const free = (r: Rect) => !zones.some((z) => hit(z, r)) && !furniture.some((f) => f.kind !== "rug" && hit(foot(f), { minX: r.minX - 0.05, maxX: r.maxX + 0.05, minZ: r.minZ - 0.05, maxZ: r.maxZ + 0.05 }));
  const rich = RICH[kind] ?? 1;
  function contain(f: Furniture, ck: ContainerKind, depth: number) {
    const [lo, hi] = LOOT[ck];
    containers.push({ id: `${i}:${containers.length}`, kind: ck, x: f.x + Math.sin(f.ry) * (depth / 2 + 0.35), z: f.z + Math.cos(f.ry) * (depth / 2 + 0.35), loot: Math.round((lo + rnd() * (hi - lo)) * rich) });
  }
  const CONTAINS: Partial<Record<FurnitureKind, ContainerKind>> = { dresser: "drawer", cabinet: "drawer", bigdesk: "drawer", safe: "safe", display: "jewels", locker: "locker", mailbox: "locker" };
  let desks = 0;

  const shopLook = place ? (SHOPS[place.kind] ? place.kind : "convenience") : SIGN_SHOP[b.sign ?? ""] ?? (b.style === "gas" || b.style === "pawn" ? b.style : "convenience");
  const tall = b.h > 6.5 && ["house", "mansion", "apartment", "office", "police", "hospital"].includes(kind);
  for (const room of rooms) {
    const R: Rect = { minX: room.minX + T / 2 + 0.02, maxX: room.maxX - T / 2 - 0.02, minZ: room.minZ + T / 2 + 0.02, maxZ: room.maxZ - T / 2 - 0.02 };
    const recipe = pick(room.kind === "shopfloor" ? SHOPS[shopLook] : RECIPES[room.kind]);
    const extra = room.kind === "hall" || room.kind === "vault" || room.kind === "cells" ? 0 : Math.floor(rnd() * 3);
    // the first piece anchors the room (the bed, the sofa, the till) and goes in first; the rest in any order
    const items: WallItem[] = [recipe.wall[0], ...shuffle([...recipe.wall.slice(1), ...Array.from({ length: extra }, () => pick(HOMEY.has(kind) ? DECOR : WORK_DECOR))])];
    if (room === rooms[0] && tall) items.unshift(["stairs", 3.2, 1.1, 2.6, 3]);
    // big rooms get a second helping of clutter wherever it still fits
    if (2 * (room.maxX - room.minX + room.maxZ - room.minZ) > 34) items.push(...recipe.wall.filter((w) => w[0] !== "counter" && w[0] !== "safe"));
    const band = [0, 0, 0, 0];
    let tillSide = -1; // nothing else along the till's wall: the clerk needs both ends of the space behind it
    const ts = shuffle([0.5, 0.2, 0.8, 0.35, 0.65, 0, 1]);
    const place2 = (it: WallItem, side: number): boolean => {
      const [fk, len, dep, h, , gap = 0] = it, ns = side % 2 === 0;
      if (side === tillSide) return false;
      const inset = fk === "counter" ? 0.8 : 0; // a till keeps both ends of the clerk's lane open
      const a = ns ? R.minX + inset : R.minZ + band[0] + 0.7, e = ns ? R.maxX - inset : R.maxZ - band[2] - 0.7;
      if (e - a < len) return false;
      const reach = gap + dep;
      // keep at least 1.2 m of floor between opposite walls' furniture
      if ((ns ? R.maxZ - R.minZ - band[0] - band[2] : R.maxX - R.minX - band[1] - band[3]) - Math.max(0, reach - band[side]) < 1.2) return false;
      for (const t of ts) {
        const u = a + len / 2 + (e - a - len) * t, o = gap + dep / 2;
        const f: Furniture = side === 0 ? { kind: fk, x: u, z: R.minZ + o, ry: 0, w: len, d: dep, h }
          : side === 2 ? { kind: fk, x: u, z: R.maxZ - o, ry: Math.PI, w: len, d: dep, h }
          : side === 3 ? { kind: fk, x: R.minX + o, z: u, ry: Math.PI / 2, w: dep, d: len, h }
          : { kind: fk, x: R.maxX - o, z: u, ry: -Math.PI / 2, w: dep, d: len, h };
        const reachRect = side === 0 ? { ...foot(f), minZ: R.minZ } : side === 2 ? { ...foot(f), maxZ: R.maxZ } : side === 3 ? { ...foot(f), minX: R.minX } : { ...foot(f), maxX: R.maxX };
        if (!free(reachRect)) continue;
        furniture.push(f);
        band[side] = Math.max(band[side], reach);
        if (fk === "counter") {
          tillSide = side;
          // nothing else at the ends of the clerk's lane or on the customers' side of the till
          const lane = foot({ ...f, x: f.x + Math.sin(f.ry) * 0.6, z: f.z + Math.cos(f.ry) * 0.6, w: f.w + (side % 2 ? 1.2 : 1.8), d: f.d + (side % 2 ? 1.8 : 1.2) });
          zones.push(side === 0 ? { ...lane, minZ: R.minZ } : side === 2 ? { ...lane, maxZ: R.maxZ } : side === 3 ? { ...lane, minX: R.minX } : { ...lane, maxX: R.maxX });
          contain(f, COMMERCIAL.has(kind) ? "register" : "drawer", dep);
          const back = gap / 2 + 0.05;
          spawns.push({ role: COMMERCIAL.has(kind) ? "clerk" : "worker", x: f.x - Math.sin(f.ry) * (dep / 2 + back), z: f.z - Math.cos(f.ry) * (dep / 2 + back), ry: f.ry, when: kind === "bar" || place?.kind === "gas" || place?.kind === "convenience" ? "always" : "day" });
        } else if (CONTAINS[fk]) contain(f, CONTAINS[fk]!, dep);
        if ((fk === "bed") && !spawns.some((s) => s.when === "night")) spawns.push({ role: "resident", x: f.x, z: f.z, ry: f.ry, when: "night" });
        return true;
      }
      return false;
    };
    const later: WallItem[] = [];
    // the till goes in before the booths and shelves can crowd its wall (Dinah's Diner had none)
    for (const it of items) if (it[0] === "counter" && it[4] !== undefined && !furniture.some((f) => f.kind === "counter")) shuffle([3, 1, 0]).some((sd) => place2(it, sd));
    for (const it of items) {
      if (it[0] === "counter" && furniture.some((f) => f.kind === "counter")) continue;
      const only = it[4];
      if (only === 1 || only === 3) later.push(it);
      else if (!(only === undefined ? place2(it, 0) || place2(it, 2) : place2(it, only))) if (only === undefined) later.push(it);
    }
    for (const it of later) { const only = it[4]; if (only !== undefined) place2(it, only); else place2(it, 3) || place2(it, 1); }

    // the middle: an optional rug and a grid with 1 m aisles all round
    const C: Rect = { minX: R.minX + band[3] + 1, maxX: R.maxX - band[1] - 1, minZ: R.minZ + band[0] + 1, maxZ: R.maxZ - band[2] - 1 };
    if (recipe.rug) {
      const rw = Math.min(3.4, C.maxX - C.minX + 1.2), rd = Math.min(2.6, C.maxZ - C.minZ + 1.2);
      if (rw > 1.2 && rd > 1.2) furniture.push({ kind: "rug", x: (C.minX + C.maxX) / 2, z: (C.minZ + C.maxZ) / 2, ry: 0, w: rw, d: rd, h: 0.02 });
    }
    if (recipe.grid) {
      const [gk, gw0, gd0, gh, aisle0, max0] = recipe.grid;
      const turn = gk !== "bench" && gk !== "booth" && rnd() < 0.5, gw = turn ? gd0 : gw0, gd = turn ? gw0 : gd0;
      const aisle = aisle0 + half(rnd() * 0.5), max = max0 - Math.floor(rnd() * max0 * 0.3);
      const nx = Math.floor((C.maxX - C.minX + aisle) / (gw + aisle)), nz = Math.floor((C.maxZ - C.minZ + aisle) / (gd + aisle));
      const ox = (C.minX + C.maxX) / 2 - ((nx - 1) * (gw + aisle)) / 2, oz = (C.minZ + C.maxZ) / 2 - ((nz - 1) * (gd + aisle)) / 2;
      let put = 0;
      for (let k = 0; k < nz && put < max; k++) for (let j = 0; j < nx && put < max; j++) {
        const f: Furniture = { kind: gk, x: ox + j * (gw + aisle), z: oz + k * (gd + aisle), ry: turn ? Math.PI / 2 : 0, w: gw, d: gd, h: gh };
        if (!free(foot(f))) continue;
        furniture.push(f);
        put++;
        if (gk === "desk" && desks++ % 2 === 0) contain(f, "drawer", gd0);
        else if (CONTAINS[gk]) contain(f, CONTAINS[gk]!, gd0);
      }
    }
    // people: a spot on the free ring just inside the aisles
    const ring = { x: C.minX - 0.5, z: (C.minZ + C.maxZ) / 2, ry: Math.PI / 2 };
    if (C.maxZ - C.minZ > -1 && room === rooms[0]) {
      if (kind === "house" || kind === "apartment" || kind === "mansion" || kind === "trailer") spawns.push({ role: "resident", ...ring, when: "day" });
      else if (kind === "bank") spawns.push({ role: "guard", x: C.maxX + 0.5, z: ring.z, ry: -Math.PI / 2, when: "day" });
      else if (!COMMERCIAL.has(kind)) spawns.push({ role: "worker", ...ring, when: kind === "police" || kind === "hospital" ? "always" : "day" });
    }
  }

  const solids: Collider[] = [...walls, ...furniture.filter((f) => f.kind !== "rug").map(foot)].map((r) => ({ kind: "box", ...r }));
  const door = DOORS[i] ?? { x: b.x, z: b.z, ry: 0 };
  const name = place?.name ?? b.sign ?? plan.label;
  return { building: i, kind, sub: kind === "shop" ? place?.kind ?? null : null, name, seed: b.seed, bounds, height: plan.h, rooms, walls, doors, windows, furniture, containers, spawns, exit: { x: ex, z: bounds.maxZ - 1.2 }, door, solids };
}

/** Solid for someone on foot at (x, z): the city's colliders, or inside an interior's slot its walls, furniture and
 *  outer edge (the city's colliders don't reach out there). */
export function blockedAt(x: number, z: number, r: number): boolean {
  const i = slotOf(x, z);
  if (i < 0) return townBlocked(x, z, r);
  const it = interiorFor(i), b = it.bounds;
  if (x - r < b.minX || x + r > b.maxX || z - r < b.minZ || z + r > b.maxZ) return true;
  for (const c of it.solids) if (overlaps(c, x, z, r)) return true;
  return false;
}

/** The segment from (ax, az) along (dx, dz) (t 0..1) crosses rect r (slab test). */
function segHits(ax: number, az: number, dx: number, dz: number, r: Rect): boolean {
  let t0 = 0, t1 = 1;
  if (Math.abs(dx) < 1e-9) { if (ax < r.minX || ax > r.maxX) return false; }
  else {
    const u = (r.minX - ax) / dx, v = (r.maxX - ax) / dx;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  }
  if (Math.abs(dz) < 1e-9) { if (az < r.minZ || az > r.maxZ) return false; }
  else {
    const u = (r.minZ - az) / dz, v = (r.maxZ - az) / dz;
    t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 <= t1;
}

/** No wall of interior it between a and b (walls only: you can see over a sofa). */
export function wallsClear(it: Interior, ax: number, az: number, bx: number, bz: number): boolean {
  for (const w of it.walls) if (segHits(ax, az, bx - ax, bz - az, w)) return false;
  return true;
}

/** Inside doorways: a point SIDE m off the wall on each side of every inner doorway (doors[0] leads out to the street),
 *  and which of them see each other. Built once per interior. */
export const SIDE = 0.5, MAX_NODES = 64;
const navs = new WeakMap<Interior, { x: Float64Array; z: Float64Array; see: Uint8Array }>();
function navOf(it: Interior) {
  let v = navs.get(it);
  if (v) return v;
  const n = Math.min(MAX_NODES, (it.doors.length - 1) * 2), x = new Float64Array(n), z = new Float64Array(n), see = new Uint8Array(n * n);
  for (let k = 0; k < n; k++) {
    const d = it.doors[1 + (k >> 1)], s = k & 1 ? SIDE : -SIDE;
    x[k] = d.axis === "z" ? d.x + s : d.x; z[k] = d.axis === "x" ? d.z + s : d.z;
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) see[i * n + j] = see[j * n + i] = wallsClear(it, x[i], z[i], x[j], z[j]) ? 1 : 0;
  navs.set(it, (v = { x, z, see }));
  return v;
}
const DIST = new Float64Array(MAX_NODES), PREV = new Int16Array(MAX_NODES), DONE = new Uint8Array(MAX_NODES);

/** Where someone in interior it at (x, z) heads next to reach (gx, gz) (GitHub #34: police chasing you indoors): straight
 *  there with no wall in the way, else the next doorway on the shortest way round (Dijkstra over the doorways).
 *  Writes into out. */
export function nextStep(it: Interior, x: number, z: number, gx: number, gz: number, out: { x: number; z: number }) {
  out.x = gx; out.z = gz;
  if (wallsClear(it, x, z, gx, gz)) return out;
  const { x: nx, z: nz, see } = navOf(it), n = nx.length;
  for (let i = 0; i < n; i++) { DIST[i] = wallsClear(it, x, z, nx[i], nz[i]) ? Math.hypot(nx[i] - x, nz[i] - z) : Infinity; PREV[i] = -1; DONE[i] = 0; }
  let best = Infinity, last = -1;
  for (;;) {
    let i = -1;
    for (let k = 0; k < n; k++) if (!DONE[k] && DIST[k] < Infinity && (i < 0 || DIST[k] < DIST[i])) i = k;
    if (i < 0 || DIST[i] >= best) break;
    DONE[i] = 1;
    if (wallsClear(it, nx[i], nz[i], gx, gz)) { const c = DIST[i] + Math.hypot(gx - nx[i], gz - nz[i]); if (c < best) { best = c; last = i; } }
    for (let j = 0; j < n; j++) if (!DONE[j] && see[i * n + j]) { const c = DIST[i] + Math.hypot(nx[j] - nx[i], nz[j] - nz[i]); if (c < DIST[j]) { DIST[j] = c; PREV[j] = i; } }
  }
  if (last < 0) return out; // no way round found: straight at it (steering slides along the wall)
  let k = last, next = -1;
  while (PREV[k] >= 0) { next = k; k = PREV[k]; }
  // already standing on the first point: the one after it
  if (Math.hypot(nx[k] - x, nz[k] - z) < 0.3) { if (next >= 0) { out.x = nx[next]; out.z = nz[next]; } return out; }
  out.x = nx[k]; out.z = nz[k];
  return out;
}

const cache = new Map<number, Interior>();
/** Cached generateInterior (the last 64). */
export function interiorFor(i: number): Interior {
  let it = cache.get(i);
  if (it) return it;
  it = generateInterior(i);
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  cache.set(i, it);
  return it;
}
