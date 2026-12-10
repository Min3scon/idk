// Homes (ticket H1): every property the estate agent sells, and the pure rules for owning one. Listings are data:
// each keeps its building index (the interior link, interiorFor(building)), its front door (DOORS[building]) and
// its footprint (the lot), so a new building kit (A5) can swap the exteriors without touching ownership or saves.

import { DOORS, WALL_T, interiorFor, type Furniture, type FurnitureKind, type Interior } from "./interiors";
import { PLACES, TOWN_BUILDINGS, townBlocked, type District } from "./town";

export type HomeKind = "house" | "mansion" | "trailer" | "apartment" | "flat";
export interface Listing {
  id: string;
  /** TOWN_BUILDINGS index: the interior is interiorFor(building). */
  building: number;
  kind: HomeKind;
  name: string;
  district: District;
  price: number;
  door: { x: number; z: number; ry: number };
  lot: { x: number; z: number; w: number; d: number };
  /** Where garaged cars come out (in the street in front). */
  garage: { x: number; z: number; ry: number };
}

/** Buy / view a for-sale home from this close to its door (the FOR SALE sign). */
export const SIGN_RANGE = 4;
export const GARAGE_MAX = 2;
/** A car this close to the garage spot can be put away; you stand within GARAGE_REACH of it. */
export const GARAGE_R = 7;
export const GARAGE_REACH = 10;
export const STASH_ITEMS = 12;
export const FURN_MAX = 30;
export const VIEW_MS = 5 * 60_000;
/** Votes to sleep lapse this long after the first one. */
export const SLEEP_VOTE_MS = 90_000;
export const MORNING_HOUR = 7;

const AT = new Map(TOWN_BUILDINGS.map((b, i) => [`${b.x},${b.z}`, i]));
const frac = (n: number) => ((Math.imul(n | 0, 2654435761) >>> 0) % 10007) / 10007;
const priced = (seed: number, lo: number, hi: number) => Math.round((lo + (hi - lo) * frac(seed)) / 500) * 500;

function garageSpot(door: { x: number; z: number; ry: number }) {
  const fx = Math.sin(door.ry), fz = Math.cos(door.ry);
  for (const out of [6, 8, 4.5, 10]) for (const side of [3.5, -3.5, 0, 6, -6]) {
    const x = door.x + fx * out + fz * side, z = door.z + fz * out - fx * side;
    if (!townBlocked(x, z, 1.6)) return { x, z, ry: door.ry + Math.PI / 2 };
  }
  return { x: door.x + fx * 6, z: door.z + fz * 6, ry: door.ry + Math.PI / 2 };
}

function makeListings(): Listing[] {
  const out: Listing[] = [];
  const add = (id: string, building: number, kind: HomeKind, name: string, price: number, lot?: Listing["lot"]) => {
    const b = TOWN_BUILDINGS[building], door = DOORS[building]!;
    out.push({ id, building, kind, name, district: b.district, price, door, lot: lot ?? { x: b.x, z: b.z, w: b.w, d: b.d }, garage: garageSpot(door) });
  };
  // the 40 houses with FOR SALE signs (town.ts prices them by district)
  for (const p of PLACES) {
    if (p.kind !== "house" || !p.price) continue;
    const i = AT.get(`${p.x},${p.z}`);
    if (i === undefined || !DOORS[i]) continue;
    const s = TOWN_BUILDINGS[i].style;
    add(p.id, i, s === "mansion" || s === "trailer" ? s : "house", p.name, p.price, p.lot);
  }
  // flats in old town walk-ups and apartments in the Strip's towers: every nth building, so the pick is stable
  const pick = (style: string, district: District, n: number) => {
    const c = TOWN_BUILDINGS.flatMap((b, i) => (b.style === style && b.district === district && DOORS[i] ? [i] : []));
    const step = Math.max(1, Math.floor(c.length / n));
    return c.filter((_, k) => k % step === 0).slice(0, n);
  };
  const FLAT = ["Walk-up", "Terrace", "Court", "Mews", "Yard", "Row", "Buildings", "Chambers", "House", "Place"];
  pick("apartment", "oldtown", 10).forEach((i, k) => add(`flat-${k + 1}`, i, "flat", `Flat ${k + 2}B, Old Town ${FLAT[k]}`, priced(TOWN_BUILDINGS[i].seed, 6000, 10000)));
  pick("hotel", "strip", 6).forEach((i, k) => add(`apt-${k + 1}`, i, "apartment", `Penthouse-ish Apt ${(k + 1) * 100 + 7}, The Strip`, priced(TOWN_BUILDINGS[i].seed, 25000, 45000)));
  return out;
}

export const LISTINGS: Listing[] = makeListings();
export const LISTING_BY = new Map(LISTINGS.map((l) => [l.id, l]));
export const LISTING_AT = new Map(LISTINGS.map((l) => [l.building, l]));

/** The estate agent's office (Home Sweet Loan Realty) and where the agent stands: behind the first desk. */
const agencyPlace = PLACES.find((p) => p.kind === "realestate")!;
export const AGENCY_BUILDING = AT.get(`${agencyPlace.x},${agencyPlace.z}`) ?? -1;
export const AGENCY_NAME = agencyPlace.name;
export const AGENT_NAME = "Penny Lane";
export function agentSpot(): { x: number; z: number; ry: number } {
  const it = interiorFor(AGENCY_BUILDING);
  const f = it.furniture.find((k) => k.kind === "desk" || k.kind === "bigdesk" || k.kind === "counter");
  if (!f) return { x: it.exit.x, z: it.exit.z - 3, ry: 0 };
  const back = depth(f) / 2 + 0.45;
  return { x: f.x - Math.sin(f.ry) * back, z: f.z - Math.cos(f.ry) * back, ry: f.ry };
}

/** Who pays what: crewmates' pledges first (each up to what they still have), the buyer covers the rest.
 *  null = not enough between you (nobody pays anything). */
export function buyShares(price: number, buyer: { id: string; cash: number }, pledges: { id: string; cash: number; amount: number }[]): [string, number][] | null {
  let left = price;
  const out: [string, number][] = [];
  for (const q of pledges) {
    const a = Math.max(0, Math.min(q.amount, q.cash, left));
    if (a > 0) { out.push([q.id, a]); left -= a; }
  }
  if (buyer.cash < left) return null;
  if (left > 0) out.push([buyer.id, left]);
  return out;
}

// ---------------------------------------------------------------- furniture

/** The furniture catalogue: 20 pieces from the interiors kit (w along X, d along Z, facing +Z unturned). */
export const CATALOGUE: { kind: FurnitureKind; name: string; w: number; d: number; h: number; price: number }[] = [
  { kind: "rug", name: "Rug", w: 2.4, d: 1.6, h: 0.02, price: 80 },
  { kind: "sofa", name: "Sofa", w: 2.2, d: 0.9, h: 0.8, price: 400 },
  { kind: "armchair", name: "Armchair", w: 0.9, d: 0.9, h: 0.9, price: 180 },
  { kind: "tv", name: "Telly", w: 1.4, d: 0.5, h: 1.1, price: 600 },
  { kind: "shelf", name: "Shelf", w: 1.2, d: 0.4, h: 1.8, price: 120 },
  { kind: "bookshelf", name: "Bookshelf", w: 1.2, d: 0.4, h: 2, price: 200 },
  { kind: "plant", name: "Plant", w: 0.6, d: 0.6, h: 1.2, price: 40 },
  { kind: "lamp", name: "Lamp", w: 0.5, d: 0.5, h: 1.6, price: 60 },
  { kind: "dresser", name: "Dresser", w: 1.2, d: 0.5, h: 0.9, price: 150 },
  { kind: "coffee", name: "Coffee table", w: 1, d: 0.6, h: 0.4, price: 90 },
  { kind: "fridge", name: "Fridge", w: 0.8, d: 0.7, h: 1.9, price: 500 },
  { kind: "dinette", name: "Dining set", w: 1.6, d: 1, h: 0.8, price: 250 },
  { kind: "bed", name: "Bed", w: 1.6, d: 2.1, h: 0.6, price: 450 },
  { kind: "wardrobe", name: "Wardrobe", w: 1.2, d: 0.6, h: 2, price: 300 },
  { kind: "tub", name: "Bathtub", w: 1.7, d: 0.8, h: 0.6, price: 350 },
  { kind: "piano", name: "Piano", w: 1.6, d: 0.7, h: 1.1, price: 2500 },
  { kind: "jukebox", name: "Jukebox", w: 0.8, d: 0.6, h: 1.6, price: 1200 },
  { kind: "pool", name: "Pool table", w: 2.4, d: 1.3, h: 0.85, price: 1800 },
  { kind: "desk", name: "Desk", w: 1.4, d: 0.7, h: 0.75, price: 220 },
  { kind: "bench", name: "Bench", w: 1.6, d: 0.5, h: 0.5, price: 70 },
];
export const CATALOGUE_BY = new Map(CATALOGUE.map((c) => [c.kind, c]));

/** A placed piece: grid-snapped (0.5 m) centre and q quarter turns. */
export interface Placed { kind: FurnitureKind; x: number; z: number; q: number }
export const GRID = 0.5;
export const snap = (v: number) => Math.round(v / GRID) * GRID;

function depth(f: Furniture) {
  return Math.abs(Math.sin(f.ry)) > 0.5 ? f.w : f.d;
}
/** Where you stand to use a piece: just in front of it. */
export function frontOf(f: Furniture, gap = 0.6) {
  const o = depth(f) / 2 + gap;
  return { x: f.x + Math.sin(f.ry) * o, z: f.z + Math.cos(f.ry) * o };
}

export function pieceOf(p: Placed): Furniture | null {
  const c = CATALOGUE_BY.get(p.kind);
  if (!c) return null;
  const odd = p.q % 2 === 1;
  return { kind: p.kind, x: p.x, z: p.z, ry: [0, Math.PI / 2, Math.PI, -Math.PI / 2][p.q], w: odd ? c.d : c.w, d: odd ? c.w : c.d, h: c.h };
}
