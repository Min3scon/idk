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

import type { Collider } from "../colliders";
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
  | "cabinet" | "stairs" | "barberchair" | "water" | "longtable" | "piano" | "locker" | "gunrack" | "guncase" | "toolwall";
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

interface Plan { main: RoomKind; back: RoomKind[]; front: number; rows: boolean; h: number; label: string }
const PLANS: Record<InteriorKind, Plan> = {
  house: { main: "living", back: ["kitchen", "bedroom", "bath", "bedroom"], front: 0.5, rows: true, h: 3, label: "House" },
  apartment: { main: "hall", back: ["living", "bedroom", "kitchen", "bedroom", "bath", "living"], front: 0.4, rows: true, h: 3, label: "Apartments" },
  mansion: { main: "living", back: ["diningroom", "kitchen", "study", "bedroom", "bedroom", "bath"], front: 0.45, rows: true, h: 3.6, label: "Mansion" },
  trailer: { main: "living", back: ["bedroom", "bath"], front: 0.6, rows: false, h: 2.6, label: "Trailer" },
  office: { main: "open", back: ["boss", "breakroom", "open"], front: 0.55, rows: true, h: 3.4, label: "Offices" },
  shop: { main: "shopfloor", back: ["stock"], front: 0.7, rows: false, h: 3.6, label: "Shop" },
  warehouse: { main: "storage", back: ["boss", "stock", "breakroom"], front: 0.72, rows: false, h: 6, label: "Warehouse" },
  diner: { main: "dining", back: ["kitchen", "stock"], front: 0.68, rows: false, h: 3.4, label: "Diner" },
  bar: { main: "barroom", back: ["stock", "bath"], front: 0.68, rows: false, h: 3.4, label: "Bar" },
  bank: { main: "lobby", back: ["vault", "boss"], front: 0.6, rows: false, h: 4, label: "Bank" },
  police: { main: "lobby", back: ["open", "cells", "boss", "cells"], front: 0.5, rows: true, h: 3.4, label: "Police Station" },
  hospital: { main: "lobby", back: ["ward", "ward", "open", "ward"], front: 0.45, rows: true, h: 3.4, label: "Hospital" },
  chapel: { main: "nave", back: ["boss"], front: 0.8, rows: false, h: 5, label: "Chapel" },
};

// [kind, along the wall, depth, height, only this side (0 N, 1 E, 2 S, 3 W), gap to the wall]
type WallItem = [FurnitureKind, number, number, number, number?, number?];
// [kind, w, d, h, aisle, at most]
type Grid = [FurnitureKind, number, number, number, number, number];
interface Recipe { wall: WallItem[]; grid?: Grid; rug?: boolean }
const PLANT: WallItem = ["plant", 0.6, 0.6, 1.3];
const LAMP: WallItem = ["lamp", 0.5, 0.5, 1.6];
const TILL: WallItem = ["counter", 4, 0.8, 1.05, 3, 1.2];
const RECIPES: Record<RoomKind, Recipe> = {
  living: { wall: [["sofa", 2.2, 0.9, 0.85], ["tv", 1.5, 0.5, 1.2], ["bookshelf", 1.2, 0.4, 1.9], PLANT, LAMP, ["dresser", 1.2, 0.5, 0.9], ["armchair", 0.9, 0.9, 0.85]], grid: ["coffee", 1.1, 0.6, 0.42, 1, 1], rug: true },
  kitchen: { wall: [["kitchen", 2.4, 0.7, 0.95], ["fridge", 0.9, 0.75, 1.9], ["stove", 0.8, 0.7, 0.95], ["cabinet", 1.2, 0.5, 0.95], PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1, 1] },
  bedroom: { wall: [["bed", 1.6, 2.1, 0.6, 0], ["dresser", 1.2, 0.5, 1], ["wardrobe", 1.4, 0.65, 2.1], ["lamp", 0.45, 0.45, 1.3], PLANT], rug: true },
  bath: { wall: [["tub", 1.7, 0.8, 0.6], ["toilet", 0.5, 0.7, 0.8], ["sink", 0.6, 0.5, 0.9], ["cabinet", 0.6, 0.35, 0.8]] },
  hall: { wall: [["mailbox", 2, 0.4, 1.6], ["bench", 1.6, 0.5, 0.5], ["plant", 0.7, 0.7, 1.4], ["plant", 0.7, 0.7, 1.4], LAMP], rug: true },
  open: { wall: [["water", 0.5, 0.5, 1.3], ["cabinet", 1, 0.5, 1.3], ["plant", 0.7, 0.7, 1.4], ["bookshelf", 1.2, 0.4, 1.9], ["cabinet", 1, 0.5, 1.3], PLANT], grid: ["desk", 1.5, 1.5, 0.75, 1.1, 12] },
  boss: { wall: [["safe", 0.8, 0.8, 1], ["bookshelf", 1.4, 0.4, 2], ["plant", 0.7, 0.7, 1.4], ["sofa", 2, 0.9, 0.85]], grid: ["bigdesk", 2, 1.7, 0.8, 1, 1], rug: true },
  breakroom: { wall: [["kitchen", 2, 0.7, 0.95], ["fridge", 0.9, 0.75, 1.9], ["water", 0.5, 0.5, 1.3], PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1, 2] },
  shopfloor: { wall: [TILL, ["fridge", 1.8, 0.8, 2], ["fridge", 1.8, 0.8, 2], ["shelf", 2.4, 0.6, 1.9], ["shelf", 2.4, 0.6, 1.9], PLANT], grid: ["gondola", 3, 0.9, 1.5, 1.3, 8] },
  stock: { wall: [["safe", 0.8, 0.8, 1], ["shelf", 2, 0.6, 2], ["shelf", 2, 0.6, 2], ["crate", 1, 1, 0.9], ["crate", 1, 1, 0.9], ["cabinet", 1, 0.5, 1.3]] },
  storage: { wall: [["crate", 1.2, 1.2, 1.1], ["crate", 1.2, 1.2, 1.1], ["shelf", 3, 0.8, 2.6], ["shelf", 3, 0.8, 2.6], ["crate", 1.2, 1.2, 1.1], ["locker", 1.6, 0.5, 1.9]], grid: ["pallet", 4, 1.3, 3.2, 2, 24] },
  dining: { wall: [TILL, ["booth", 1.4, 1.9, 1], ["booth", 1.4, 1.9, 1], ["booth", 1.4, 1.9, 1], ["jukebox", 0.9, 0.6, 1.6], PLANT], grid: ["dinette", 1.9, 1.7, 0.75, 1.1, 6] },
  barroom: { wall: [["counter", 4.5, 0.8, 1.1, 3, 1.3], ["jukebox", 0.9, 0.6, 1.6], ["booth", 1.4, 1.9, 1], ["booth", 1.4, 1.9, 1], ["shelf", 2, 0.5, 1.9], PLANT], grid: ["pool", 2.4, 1.4, 0.85, 1.6, 1] },
  lobby: { wall: [["counter", 5, 0.8, 1.1, 3, 1.3], ["bench", 1.8, 0.5, 0.5], ["plant", 0.8, 0.8, 1.6], ["plant", 0.8, 0.8, 1.6], ["water", 0.5, 0.5, 1.3]], rug: true },
  vault: { wall: [["safe", 1, 0.9, 1.4], ["safe", 1, 0.9, 1.4], ["locker", 2, 0.5, 2], ["locker", 2, 0.5, 2], ["safe", 1, 0.9, 1.4]] },
  cells: { wall: [["cell", 2.6, 2, 2.4, 0], ["bench", 1.6, 0.5, 0.5], ["locker", 1.6, 0.5, 1.9]] },
  nave: { wall: [["longtable", 3, 0.9, 1, 0], ["piano", 1.6, 0.7, 1.2], ["plant", 0.8, 0.8, 1.6], ["plant", 0.8, 0.8, 1.6], LAMP, LAMP], grid: ["bench", 3, 0.6, 0.5, 0.9, 12] },
  ward: { wall: [["hbed", 1, 2.1, 0.75, 0], ["hbed", 1, 2.1, 0.75, 0], ["hbed", 1, 2.1, 0.75, 0], ["cabinet", 0.9, 0.5, 1.4], PLANT] },
  study: { wall: [["bookshelf", 1.6, 0.45, 2.2], ["bookshelf", 1.6, 0.45, 2.2], ["safe", 0.8, 0.8, 1], ["armchair", 0.9, 0.9, 0.85], ["plant", 0.7, 0.7, 1.4]], grid: ["bigdesk", 2, 1.7, 0.8, 1, 1], rug: true },
  diningroom: { wall: [["cabinet", 1.6, 0.5, 1], ["plant", 0.8, 0.8, 1.5], ["piano", 1.6, 0.7, 1.1], LAMP], grid: ["longtable", 3.2, 1.9, 0.78, 1, 1], rug: true },
};
/** Shop floors per place kind. */
const SHOPS: Partial<Record<PlaceKind, Recipe>> = {
  jeweller: { wall: [TILL, ["display", 1.6, 0.6, 1], ["display", 1.6, 0.6, 1], PLANT, LAMP], grid: ["display", 1.6, 0.7, 1, 1.2, 6], rug: true },
  // toy blasters on wall racks and in glass cases (school-safe: chunky, bright, orange tips); nothing to grab but the till
  gun: { wall: [TILL, ["gunrack", 2.4, 0.35, 2.2], ["gunrack", 2.4, 0.35, 2.2], ["gunrack", 2.4, 0.35, 2.2], PLANT], grid: ["guncase", 1.8, 0.8, 1, 1.3, 4] },
  clothes: { wall: [TILL, ["shelf", 2.4, 0.5, 1.9], ["shelf", 2.4, 0.5, 1.9], LAMP, PLANT], grid: ["rack", 1.8, 0.6, 1.5, 1.2, 8], rug: true },
  barber: { wall: [TILL, ["barberchair", 0.9, 1.1, 1], ["barberchair", 0.9, 1.1, 1], ["barberchair", 0.9, 1.1, 1], ["bench", 1.8, 0.5, 0.5], PLANT] },
};
SHOPS.shoes = { ...SHOPS.clothes!, grid: ["bench", 1.6, 0.5, 0.5, 1.2, 6] }; // shelves of shoes, benches to try them on
SHOPS.pawn = { wall: [TILL, ["display", 1.6, 0.6, 1], ["tv", 1.5, 0.5, 1.2], ["shelf", 2.4, 0.6, 1.9], ["shelf", 2.4, 0.6, 1.9], PLANT], grid: ["display", 1.6, 0.7, 1, 1.2, 3] };
SHOPS.hardware = { wall: [TILL, ["toolwall", 2.4, 0.35, 2.2], ["toolwall", 2.4, 0.35, 2.2], ["shelf", 2.4, 0.6, 1.9], ["crate", 1, 1, 0.9], PLANT], grid: ["gondola", 3, 0.9, 1.5, 1.3, 6] };
SHOPS.garden = { wall: [TILL, ["plant", 0.9, 0.9, 1.6], ["shelf", 2.4, 0.6, 1.9], ["plant", 0.9, 0.9, 1.6], ["crate", 1, 1, 0.9], ["plant", 0.9, 0.9, 1.6]], grid: ["plant", 0.9, 0.9, 1.3, 1, 12] };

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
  wall("x", bounds.maxZ, bounds.minX - T / 2, bounds.maxX + T / 2, [c.x], 1.8); // entrance: doors[0]
  wall("x", bounds.minZ, bounds.minX - T / 2, bounds.maxX + T / 2, [], 0);
  wall("z", bounds.minX, bounds.minZ, bounds.maxZ, [], 0);
  wall("z", bounds.maxX, bounds.minZ, bounds.maxZ, [], 0);

  // the main room across the front; columns of back rooms behind it
  let fd = Math.max(4, Math.round(D * plan.front * 2) / 2);
  if (D - fd < 3.5) fd = D;
  const zs = bounds.maxZ - fd;
  rooms.push({ kind: plan.main, minX: bounds.minX, maxX: bounds.maxX, minZ: zs, maxZ: bounds.maxZ });
  if (fd < D) {
    const rows = plan.rows && zs - bounds.minZ >= 7.2 ? 2 : 1;
    const n = Math.max(1, Math.min(Math.ceil(plan.back.length / rows), Math.floor(W / 3.6)));
    const xs = Array.from({ length: n + 1 }, (_, k) => bounds.minX + (W * k) / n);
    const mids = xs.slice(0, n).map((x, k) => (x + xs[k + 1]) / 2);
    wall("x", zs, bounds.minX, bounds.maxX, mids, 1.2);
    for (let k = 1; k < n; k++) wall("z", xs[k], bounds.minZ, zs, [], 0);
    const zr = rows === 2 ? Math.round((bounds.minZ + zs) / 2) : bounds.minZ;
    for (let k = 0; k < n; k++) {
      rooms.push({ kind: plan.back[k % plan.back.length], minX: xs[k], maxX: xs[k + 1], minZ: zr, maxZ: zs });
      if (rows === 2) {
        wall("x", zr, xs[k], xs[k + 1], [mids[k]], 1.1);
        rooms.push({ kind: plan.back[(n + k) % plan.back.length], minX: xs[k], maxX: xs[k + 1], minZ: bounds.minZ, maxZ: zr });
      }
    }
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

  const tall = b.h > 6.5 && ["house", "mansion", "apartment", "office", "police", "hospital"].includes(kind);
  for (const room of rooms) {
    const R: Rect = { minX: room.minX + T / 2 + 0.02, maxX: room.maxX - T / 2 - 0.02, minZ: room.minZ + T / 2 + 0.02, maxZ: room.maxZ - T / 2 - 0.02 };
    const recipe = room.kind === "shopfloor" ? SHOPS[place?.kind ?? "convenience"] ?? RECIPES.shopfloor : RECIPES[room.kind];
    const items: WallItem[] = room === rooms[0] && tall ? [["stairs", 3.2, 1.1, 2.6, 3], ...recipe.wall] : [...recipe.wall];
    // big rooms get a second helping of clutter wherever it still fits
    if (2 * (room.maxX - room.minX + room.maxZ - room.minZ) > 34) items.push(...recipe.wall.filter((w) => w[0] !== "counter" && w[0] !== "safe"));
    const band = [0, 0, 0, 0];
    let tillSide = -1; // nothing else along the till's wall: the clerk needs both ends of the space behind it
    const place2 = (it: WallItem, side: number): boolean => {
      const [fk, len, dep, h, , gap = 0] = it, ns = side % 2 === 0;
      if (side === tillSide) return false;
      if (side === 2 && room === rooms[0] && h > 1.3) return false; // the camera looks in over the front wall: nothing tall against it
      const a = ns ? R.minX : R.minZ + band[0] + 0.7, e = ns ? R.maxX : R.maxZ - band[2] - 0.7;
      if (e - a < len) return false;
      const reach = gap + dep;
      // keep at least 1.2 m of floor between opposite walls' furniture
      if ((ns ? R.maxZ - R.minZ - band[0] - band[2] : R.maxX - R.minX - band[1] - band[3]) - Math.max(0, reach - band[side]) < 1.2) return false;
      for (const t of [0.5, 0.2, 0.8, 0.35, 0.65, 0, 1]) {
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
    for (const it of items) if (it[0] === "counter" && it[4] !== undefined && !furniture.some((f) => f.kind === "counter")) place2(it, it[4]);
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
      const [gk, gw, gd, gh, aisle, max] = recipe.grid;
      const nx = Math.floor((C.maxX - C.minX + aisle) / (gw + aisle)), nz = Math.floor((C.maxZ - C.minZ + aisle) / (gd + aisle));
      const ox = (C.minX + C.maxX) / 2 - ((nx - 1) * (gw + aisle)) / 2, oz = (C.minZ + C.maxZ) / 2 - ((nz - 1) * (gd + aisle)) / 2;
      let put = 0;
      for (let k = 0; k < nz && put < max; k++) for (let j = 0; j < nx && put < max; j++) {
        const f: Furniture = { kind: gk, x: ox + j * (gw + aisle), z: oz + k * (gd + aisle), ry: 0, w: gw, d: gd, h: gh };
        if (!free(foot(f))) continue;
        furniture.push(f);
        put++;
        if (gk === "desk" && desks++ % 2 === 0) contain(f, "drawer", gd);
        else if (CONTAINS[gk]) contain(f, CONTAINS[gk]!, gd);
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
  return { building: i, kind, sub: kind === "shop" ? place?.kind ?? null : null, name, seed: b.seed, bounds, height: plan.h, rooms, walls, doors, windows, furniture, containers, spawns, exit: { x: c.x, z: bounds.maxZ - 1.2 }, door, solids };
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
