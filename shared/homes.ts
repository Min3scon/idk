// Homes (ticket H1): every property the estate agent sells, and the pure rules for owning one. Listings are data:
// each keeps its building index (the interior link, interiorFor(building)), its front door (DOORS[building]) and
// its footprint (the lot), so a new building kit (A5) can swap the exteriors without touching ownership or saves.

import { DOORS, WALL_T, interiorFor, type Furniture, type FurnitureKind, type Interior } from "./interiors";
import { LAB, LAB_KINDS } from "./lab";
import { PLACES, TOWN_BUILDINGS, townBlocked, type District, type Rect } from "./town";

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

/** Z20: who the owner lets in at the door, GTA Online style. Crew is the default. */
export const HOME_LOCKS = ["me", "crew", "all"] as const;
export type HomeLock = (typeof HOME_LOCKS)[number];
export const LOCK_NAMES: Record<HomeLock, string> = { me: "Just me", crew: "Crew", all: "Everyone" };
/** The owner always gets in; "me" keeps everyone else out. One room is one crew (GLOSSARY), so Crew and Everyone
 *  let the same players in today. shortcut: no strangers in a room yet; split crew from all if rooms ever get them. */
export const homeLets = (lock: HomeLock | undefined, owner: boolean): boolean => owner || lock !== "me";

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
  // Reception, just inside the door and facing it: the desks further in belong to the office crowd (interiorCrowd).
  const it = interiorFor(AGENCY_BUILDING);
  for (const dx of [2, -2, 3, -3, 1.2, -1.2]) {
    const x = it.exit.x + dx, z = it.exit.z - 0.6;
    if (!it.furniture.some((f) => f.kind !== "rug" && within(foot(f), { x, z }))) return { x, z, ry: 0 };
  }
  return { x: it.exit.x + 2, z: it.exit.z - 0.6, ry: 0 };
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
/** Sizes of everything placeable: the catalogue plus the lab gear (placed from the bag, shared/lab.ts). */
export const CATALOGUE_BY = new Map([...CATALOGUE, ...LAB_KINDS.map((kind) => ({ kind, ...LAB[kind] }))].map((c) => [c.kind, c]));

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

const RYQ = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const foot = (f: Furniture): Rect => ({ minX: f.x - f.w / 2, maxX: f.x + f.w / 2, minZ: f.z - f.d / 2, maxZ: f.z + f.d / 2 });
const overlap = (a: Rect, b: Rect) => a.minX < b.maxX - 1e-6 && a.maxX > b.minX + 1e-6 && a.minZ < b.maxZ - 1e-6 && a.maxZ > b.minZ + 1e-6;
const within = (r: Rect, p: { x: number; z: number }) => p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ;
const onGrid = (v: number) => Number.isFinite(v) && Math.abs(v / GRID - Math.round(v / GRID)) < 1e-6;

/** Inside the walls, out of every doorway, and (rugs aside) clear of all the other furniture. */
function fits(it: Interior, f: Furniture, others: Furniture[]): boolean {
  const r = foot(f), b = it.bounds, m = WALL_T / 2;
  if (r.minX < b.minX + m || r.maxX > b.maxX - m || r.minZ < b.minZ + m || r.maxZ > b.maxZ - m) return false;
  if (it.walls.some((w) => overlap(w, r))) return false;
  for (const d of it.doors) {
    const along = d.w / 2, deep = 1.3;
    if (overlap(r, d.axis === "x" ? { minX: d.x - along, maxX: d.x + along, minZ: d.z - deep, maxZ: d.z + deep } : { minX: d.x - deep, maxX: d.x + deep, minZ: d.z - along, maxZ: d.z + along })) return false;
  }
  return f.kind === "rug" || !others.some((o) => o.kind !== "rug" && overlap(foot(o), r));
}

export type SpotKind = "bed" | "wardrobe" | "stash" | "tv" | "brew";
export interface Spot { f: Furniture; /** Where you stand to use it. */ at: { x: number; z: number }; /** Not in the original layout. */ added: boolean }
/** What each home needs, the furniture kinds that already do the job, and the piece added when there's none. */
const NEEDS: [SpotKind, FurnitureKind[], FurnitureKind, number, number, number][] = [
  ["bed", ["bed", "hbed"], "bed", 1.6, 2.1, 0.6],
  ["wardrobe", ["wardrobe"], "wardrobe", 1.2, 0.6, 2],
  ["tv", ["tv"], "tv", 1.4, 0.5, 1.1],
  ["stash", ["safe"], "safe", 0.8, 0.7, 0.9],
  ["brew", [], "cabinet", 1.2, 0.6, 1],
];
const spotCache = new Map<number, Record<SpotKind, Spot>>();

/** The bed, wardrobe, stash, telly and brewing corner of a home: the layout's own when it has one, otherwise a new
 *  piece against the nearest outer wall wherever it fits. Deterministic (host and clients agree). */
export function homeSpots(it: Interior): Record<SpotKind, Spot> {
  const hit = spotCache.get(it.building);
  if (hit) return hit;
  const out = {} as Record<SpotKind, Spot>, others = [...it.furniture];
  for (const [k, kinds, kind, w, d, h] of NEEDS) {
    // I2 layouts can put the wardrobe right by the bed: each spot needs its own place to stand
    const taken = (o: Furniture) => Object.values(out).some((s) => Math.hypot(frontOf(o).x - s.at.x, frontOf(o).z - s.at.z) <= 0.3);
    const f = it.furniture.find((o) => kinds.includes(o.kind) && !taken(o));
    if (f) { out[k] = { f, at: frontOf(f), added: false }; continue; }
    const b = it.bounds;
    let best: Spot | null = null, bd = Infinity;
    for (let x = snap(b.minX); x <= b.maxX; x += GRID) for (let z = snap(b.minZ); z <= b.maxZ; z += GRID) {
      const dl = x - b.minX, dr = b.maxX - x, db = z - b.minZ, df = b.maxZ - z, near = Math.min(dl, dr, db, df);
      if (near >= bd) continue;
      const q = near === db ? 0 : near === dl ? 1 : near === df ? 2 : 3, odd = q % 2 === 1;
      const p: Furniture = { kind, x, z, ry: RYQ[q], w: odd ? d : w, d: odd ? w : d, h }, at = frontOf(p);
      if (!fits(it, p, others) || others.some((o) => o.kind !== "rug" && within(foot(o), at)) || it.walls.some((r) => within(r, at)) || taken(p)) continue;
      best = { f: p, at, added: true };
      bd = near;
    }
    // shortcut: a room too full for the piece gets it at the entrance; none of the generated homes are (homes.test.ts)
    out[k] = best ?? { f: { kind, x: it.exit.x, z: it.exit.z - 1.5, ry: 0, w, d, h }, at: it.exit, added: true };
    others.push(out[k].f);
  }
  spotCache.set(it.building, out);
  return out;
}

const added = (it: Interior) => Object.values(homeSpots(it)).filter((s) => s.added).map((s) => s.f);

/** Can p go in this home (with `placed` already there)? Snapped to the grid, a quarter turn, inside, no overlap. */
export function canPlace(it: Interior, placed: Placed[], p: Placed): boolean {
  if (!p || !Number.isInteger(p.q) || p.q < 0 || p.q > 3 || !onGrid(p.x) || !onGrid(p.z)) return false;
  const f = pieceOf(p);
  if (!f) return false;
  // keep where you stand to use the bed, stash, brewing corner... clear (H2: a lab piece hid the stash)
  if (Object.values(homeSpots(it)).some((s) => within(foot(f), s.at))) return false;
  return fits(it, f, [...it.furniture, ...added(it), ...placed.map(pieceOf).filter((o): o is Furniture => !!o)]);
}

/** The home as you see it: its layout plus the home pieces and the crew's furniture (drawn and walked into). */
export function decorate(it: Interior, placed: Placed[]): Interior {
  const extra = [...added(it), ...placed.map(pieceOf).filter((o): o is Furniture => !!o)];
  return { ...it, furniture: [...it.furniture, ...extra], solids: [...it.solids, ...extra.filter((f) => f.kind !== "rug").map((f) => ({ kind: "box" as const, ...foot(f) }))] };
}

export function pieceOf(p: Placed): Furniture | null {
  const c = CATALOGUE_BY.get(p.kind);
  if (!c) return null;
  const odd = p.q % 2 === 1;
  return { kind: p.kind, x: p.x, z: p.z, ry: RYQ[p.q], w: odd ? c.d : c.w, d: odd ? c.w : c.d, h: c.h };
}
