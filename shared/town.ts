// The open town around the casino: roads, blocks, buildings, props and their colliders. Pure data, no DOM/three.
// Same units as layout.ts (1 unit ≈ 1 m, X right/east, Z towards the camera/south, Y up). The ground is flat (y = 0).
// Everything is generated deterministically from a fixed seed, so client and server agree on every collider.
//
// Rough map (north is up = -Z). Casino interior (FLOOR) stays where it was; its doors face south onto the Strip.
//
//   z=-480 +------------------------------------------------------------------+
//          | INDUSTRIAL (warehouses, | OLD TOWN (small shops)  | DOWNTOWN      |
//          |  container yard)        |                         | (tall towers) |
//   z=-240 |------------+------------+-------------------------+               |
//          | INDUSTRIAL |   PARK     | THE STRIP (neon hotels) |               |
//   z= -70 |            |  (pond)    |  [Flamingo][CASINO][Qst]|               |
//          |------------+------------+--------=====STRIP BLVD z=46=====--------|
//          | SUBURB (houses, lawns)  | motel | chapel  DEALER | gas  MIDTOWN   |
//   z= 140 |                         | MIDTOWN (shops, apartments)  \ diagonal |
//          |                         |                               \         |
//   z= 440 |========================= Seaside Drive (ring) ===================|
//          |  BEACH (sand, palms, snack shacks)                                 |
//   z= 500 +---------------------------- water ----------------------------------+
//        x=-500                         x=0                                   x=500

import { overlaps, type Collider } from "./colliders";
import { ARENA, FLOOR } from "./layout";

export interface Rect { minX: number; maxX: number; minZ: number; maxZ: number }
export interface RoadSeg { ax: number; az: number; bx: number; bz: number; width: number; name: string }
export interface SidewalkSeg { ax: number; az: number; bx: number; bz: number; width: number }

export type District = "casino" | "strip" | "plaza" | "downtown" | "oldtown" | "midtown" | "suburb" | "park" | "industrial" | "beach" | "edge";
export type BuildingStyle =
  | "tower" | "office" | "shop" | "apartment" | "house" | "warehouse" | "hotel" | "motel" | "diner" | "chapel"
  | "gas" | "pawn" | "shack" | "stadium";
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
  | "lifeguard" | "pump" | "canopyPost" | "rock" | "billboard" | "fountain" | "bandstand" | "valet" | "pylon" | "column";
export interface TownProp { kind: PropKind; x: number; z: number; ry: number; s: number; color?: number }

export type AreaKind = "lawn" | "park" | "path" | "sand" | "lot" | "parking" | "plaza" | "yard" | "pond" | "carpet" | "dirt";
export interface TownArea extends Rect { kind: AreaKind }

/** The whole walkable/drivable world. Water starts at maxZ (outside), so it needs no colliders. */
export const TOWN_BOUNDS: Rect = { minX: -500, maxX: 500, minZ: -480, maxZ: 500 };
export const SEA_Z = TOWN_BOUNDS.maxZ;

// ---------------------------------------------------------------- casino building
/** The casino building shell (interior FLOOR plus walls), outer faces. The south face holds the entrance. */
export const CASINO_SHELL: Rect = { minX: FLOOR.minX - 1.5, maxX: FLOOR.maxX + 1.5, minZ: FLOOR.minZ - 1.5, maxZ: FLOOR.maxZ + 3.4 };
/** Entrance gap (matches casino.ts: south wall at FLOOR.maxZ + 2.4, door gap ±2.6 around SPAWN.x = 0). */
export const CASINO_DOOR = { x: 0, halfWidth: 2.6, z: FLOOR.maxZ + 2.4 };
/** Interior (for atmosphere switching): the floor plus the entrance hall up to the doors. */
const INDOOR: Rect = { minX: FLOOR.minX - 0.5, maxX: FLOOR.maxX + 0.5, minZ: FLOOR.minZ - 0.5, maxZ: CASINO_DOOR.z + 0.25 };
export function isIndoors(x: number, z: number): boolean {
  return x > INDOOR.minX && x < INDOOR.maxX && z > INDOOR.minZ && z < INDOOR.maxZ;
}
/** Just outside the entrance, facing away from the casino (ry 0 = facing +Z). */
export const CASINO_EXIT = { x: 0, z: 30, ry: 0 };

// ---------------------------------------------------------------- dealership plot
/** Car dealership plot across the Strip from the casino. Left EMPTY here: the dealership module adds its own building
 *  and colliders. The showroom is at the back of the plot, the 8 parking slots face the Strip (ry π = facing -Z). */
export const DEALERSHIP = {
  x: 51, z: 91, ry: Math.PI,
  plot: { minX: 24, maxX: 78, minZ: 60, maxZ: 122 } as Rect,
  showroom: { minX: 32, maxX: 70, minZ: 96, maxZ: 118 } as Rect,
  lot: Array.from({ length: 8 }, (_, i) => ({ x: 30 + i * 6, z: 74, ry: Math.PI })),
};

// ---------------------------------------------------------------- roads
const XS = [-440, -340, -240, -160, -90, 90, 160, 240, 340, 440];
const ZS = [-440, -340, -240, -150, -70, 46, 140, 240, 340, 440];
const STRIP_Z = 46;
const roadW = (axis: "x" | "z", v: number) => {
  if (axis === "z" && v === STRIP_Z) return 18;
  if (Math.abs(v) === 440) return 14;
  if ((axis === "x" && Math.abs(v) === 240) || (axis === "z" && v === -150)) return 14;
  return 11;
};
const ROAD_NAMES_X: Record<number, string> = { [-440]: "West Loop", [-340]: "Rusty Ave", [-240]: "Pigeon Parkway", [-160]: "Mild Salsa St", [-90]: "Jackpot Way", 90: "Bluff Blvd", 160: "Hustle St", 240: "Mega Ave", 340: "Spreadsheet Ave", 440: "East Loop" };
const ROAD_NAMES_Z: Record<number, string> = { [-440]: "North Loop", [-340]: "Forklift Rd", [-240]: "Grumble St", [-150]: "Old Town Rd", [-70]: "Back Alley Ave", 46: "The Strip", 140: "Coupon Ct", 240: "Lawn Chair Ln", 340: "Snooze St", 440: "Seaside Drive" };

function buildRoads(): RoadSeg[] {
  const out: RoadSeg[] = [];
  const x0 = XS[0], x1 = XS[XS.length - 1], z0 = ZS[0], z1 = ZS[ZS.length - 1];
  for (const x of XS) out.push({ ax: x, az: z0, bx: x, bz: z1, width: roadW("x", x), name: ROAD_NAMES_X[x] });
  for (const z of ZS) out.push({ ax: x0, az: z, bx: x1, bz: z, width: roadW("z", z), name: ROAD_NAMES_Z[z] });
  // irregular avenues: a diagonal through midtown and one cutting through the industrial zone
  out.push({ ax: 240, az: 140, bx: 440, bz: 340, width: 12, name: "Wonky Diagonal" });
  out.push({ ax: -240, az: -240, bx: -440, bz: -440, width: 12, name: "Rail Spur Rd" });
  return out;
}
export const ROADS: RoadSeg[] = buildRoads();

/** Sidewalk centre-lines: one each side of every road, 3.5 m wide (pedestrians walk along these). */
export const SIDEWALK_W = 4;
export const SIDEWALKS: SidewalkSeg[] = ROADS.flatMap((r) => {
  const len = Math.hypot(r.bx - r.ax, r.bz - r.az), nx = -(r.bz - r.az) / len, nz = (r.bx - r.ax) / len, o = r.width / 2 + SIDEWALK_W / 2;
  return [1, -1].map((s) => ({ ax: r.ax + nx * o * s, az: r.az + nz * o * s, bx: r.bx + nx * o * s, bz: r.bz + nz * o * s, width: SIDEWALK_W - 0.5 }));
});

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
function segsCross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
  const d1 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d2 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  const d3 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d4 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
/** Shortest distance between a segment and an axis-aligned rect (0 if they touch). */
function segRectDist(r: RoadSeg, q: Rect) {
  const inside = (x: number, z: number) => x >= q.minX && x <= q.maxX && z >= q.minZ && z <= q.maxZ;
  if (inside(r.ax, r.az) || inside(r.bx, r.bz)) return 0;
  const c: [number, number][] = [[q.minX, q.minZ], [q.maxX, q.minZ], [q.maxX, q.maxZ], [q.minX, q.maxZ]];
  for (let i = 0; i < 4; i++) { const [p, n] = [c[i], c[(i + 1) % 4]]; if (segsCross(r.ax, r.az, r.bx, r.bz, p[0], p[1], n[0], n[1])) return 0; }
  let d = Infinity;
  for (const [x, z] of c) d = Math.min(d, pointSegDist(x, z, r.ax, r.az, r.bx, r.bz));
  for (const [x, z] of [[r.ax, r.az], [r.bx, r.bz]]) {
    const cx = Math.max(q.minX, Math.min(q.maxX, x)), cz = Math.max(q.minZ, Math.min(q.maxZ, z));
    d = Math.min(d, Math.hypot(x - cx, z - cz));
  }
  return d;
}
/** True if a rect stays clear of every road and its sidewalks (plus margin). */
function clearOfRoads(q: Rect, margin = 0.5) {
  for (const r of ROADS) if (segRectDist(r, q) < r.width / 2 + SIDEWALK_W + margin) return false;
  return true;
}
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

// ---------------------------------------------------------------- names (all original and silly)
const SHOP_NAMES = [
  "Bob's Discount Lawyers", "Donut Disturb", "Pizza Pizzazz", "Llama Laundromat", "Bank of Mattress", "Taco 'Bout It",
  "Wok This Way", "Hairway to Heaven", "Nacho Average Store", "Brew-ha-ha Coffee", "Socks & Regret", "Waffle Shuffle",
  "Tax Advice (Probably)", "Gym & Tonic", "Mattress Mountain", "Shoe-nami", "Insurance Maybe", "Hot Dog Hotline",
  "Bubble Tea Trouble", "Copy Shop Copy Shop", "Loans Loans Loans", "Big Hat Emporium", "Moustache Museum",
  "Juice Is Loose", "Nail It Salon", "Fried Everything", "Rent-a-Goat", "Open 24/7 Sometimes", "Psychic (Closed)",
  "Discount Dentist", "Cheap Wigs", "Clown College",
];
const STRIP_NAMES = ["Golden Goose Inn", "Cash Cactus", "Neon Noodle Hotel", "The Lucky Sock", "Slot Canyon", "Buffet Royale", "Dice Dice Baby", "Club Maybe"];
const TOWER_NAMES = ["MEGACORP-ISH", "SYNERGY PLAZA", "VERY TALL BLDG", "BIGBANK TOWER", "INSURANCE INC", "SHINY THINGS LTD", "PAPERCLIP HQ", "MEETINGS 4 EVER"];
const WAREHOUSE_NAMES = ["Crate Expectations", "Boxes & More Boxes", "Rust Bros Scrap", "Forklift Paradise", "Industrial Feelings Co"];
const BEACH_NAMES = ["Crabby Shack", "Surf & Smirk", "Sandy Snacks", "Ice Cream Dream"];

const PALETTES: Record<string, number[]> = {
  tower: [0x3a4f7a, 0x2f6d7a, 0x6a5a8a, 0x4a4f5a, 0x7a6a5a, 0x2f3f5f, 0x5a7a9a],
  strip: [0xff4fa3, 0x7a3fbf, 0x1fb5a8, 0xffb13d, 0xd7263d, 0x3f6fff, 0xb83fff],
  shop: [0xe8b27a, 0xd97a5a, 0x9ab87a, 0x7ab8c8, 0xe8d07a, 0xc88ab8, 0xb8b8a8, 0xe89a9a],
  house: [0xf5e0b0, 0xb8e0f0, 0xf0b8c8, 0xc8f0b8, 0xf0d8a0, 0xd8c8f0, 0xffffff, 0xf5c08a],
  warehouse: [0x8a8f96, 0x7a6a5a, 0x5a6a7a, 0x9a8a6a, 0x6a7a6a],
  roof: [0x8a3a2a, 0x3a3a4a, 0x5a2a1a, 0x2a4a5a, 0x6a2a3a],
};

// ---------------------------------------------------------------- districts
function districtOf(cx: number, cz: number): District {
  if (cz > 440 || cz < -440 || cx > 440 || cx < -440) return "edge";
  if (cx > -90 && cx < 90 && cz > -70 && cz < 46) return "casino";
  if (cx > -90 && cx < 90 && cz > 46 && cz < 140) return "plaza";
  if (cx > -160 && cx < 160 && cz > -150 && cz < 140) return "strip";
  if (cx > 160 && cz < 46) return "downtown";
  if (cx > -340 && cx < -160 && cz > -240 && cz < -70) return "park";
  if ((cx < -160 && cz < -240) || (cx < -340 && cz < -70)) return "industrial";
  if (cx < -160) return "suburb";
  if (cz < -150) return "oldtown";
  return "midtown";
}

// ---------------------------------------------------------------- generation
export interface TownData {
  buildings: TownBuilding[];
  props: TownProp[];
  areas: TownArea[];
  colliders: Collider[];
  places: { name: string; x: number; z: number }[];
  blocks: (Rect & { district: District })[];
}

function generate(): TownData {
  const rng = mulberry32(0x10cb1);
  const R = (a: number, b: number) => a + (b - a) * rng();
  const pick = <T>(a: T[]) => a[Math.floor(rng() * a.length)];
  const buildings: TownBuilding[] = [];
  const props: TownProp[] = [];
  const areas: TownArea[] = [];
  const colliders: Collider[] = [];
  const places: { name: string; x: number; z: number }[] = [];
  const blocks: (Rect & { district: District })[] = [];
  const taken: Rect[] = [];
  const box = (minX: number, maxX: number, minZ: number, maxZ: number): Collider => ({ kind: "box", minX, maxX, minZ, maxZ });
  const circle = (x: number, z: number, r: number): Collider => ({ kind: "circle", x, z, r });

  const fp = (b: { x: number; z: number; w: number; d: number }): Rect => ({ minX: b.x - b.w / 2, maxX: b.x + b.w / 2, minZ: b.z - b.d / 2, maxZ: b.z + b.d / 2 });
  const free = (q: Rect, m = 1) => clearOfRoads(q) && !taken.some((t) => rectOverlap(t, q, m));
  function addBuilding(b: Omit<TownBuilding, "seed" | "trim"> & { trim?: number }, collide = true) {
    const full: TownBuilding = { trim: 0xf5f0e6, ...b, seed: Math.floor(rng() * 1e6) };
    buildings.push(full);
    const q = fp(full);
    taken.push(q);
    if (collide) colliders.push(box(q.minX, q.maxX, q.minZ, q.maxZ));
    return full;
  }
  function addProp(kind: PropKind, x: number, z: number, ry = 0, s = 1, color?: number) {
    props.push({ kind, x, z, ry, s, color });
    switch (kind) {
      case "tree": case "pine": case "palm": colliders.push(circle(x, z, 0.4 * s)); break;
      case "lamp": colliders.push(circle(x, z, 0.18)); break;
      case "hydrant": colliders.push(circle(x, z, 0.25)); break;
      case "umbrella": colliders.push(circle(x, z, 0.12)); break;
      case "canopyPost": colliders.push(circle(x, z, 0.35)); break;
      case "pylon": case "column": colliders.push(circle(x, z, 0.9 * s)); break;
      case "rock": colliders.push(circle(x, z, 1.1 * s)); break;
      case "fountain": colliders.push(circle(x, z, 4.2 * s)); break;
      case "bandstand": colliders.push(circle(x, z, 5 * s)); break;
      case "bench": {
        const hx = Math.abs(Math.cos(ry)) > 0.5 ? 0.9 : 0.35, hz = Math.abs(Math.cos(ry)) > 0.5 ? 0.35 : 0.9;
        colliders.push(box(x - hx, x + hx, z - hz, z + hz)); break;
      }
      case "container": {
        const along = Math.abs(Math.cos(ry)) > 0.5; // ry 0: long side along X
        colliders.push(along ? box(x - 6.1 * s, x + 6.1 * s, z - 1.25, z + 1.25) : box(x - 1.25, x + 1.25, z - 6.1 * s, z + 6.1 * s)); break;
      }
      case "dumpster": colliders.push(box(x - 1, x + 1, z - 0.6, z + 0.6)); break;
      case "pump": colliders.push(box(x - 0.45, x + 0.45, z - 0.3, z + 0.3)); break;
      case "lifeguard": colliders.push(box(x - 1.2, x + 1.2, z - 1.2, z + 1.2)); break;
      case "valet": colliders.push(box(x - 0.5, x + 0.5, z - 0.4, z + 0.4)); break;
      case "billboard": colliders.push(circle(x - 4 * Math.cos(ry), z + 4 * Math.sin(ry), 0.4), circle(x + 4 * Math.cos(ry), z - 4 * Math.sin(ry), 0.4)); break;
      default: break;
    }
  }
  const facingFor = (x: number, z: number, blk: Rect): Facing => {
    const d = [blk.maxZ - z, blk.maxX - x, z - blk.minZ, x - blk.minX];
    let k = 0; for (let i = 1; i < 4; i++) if (d[i] < d[k]) k = i;
    return k as Facing;
  };

  // ---- casino building and its forecourt (rendered by src/world/town-casino.ts)
  {
    const S = CASINO_SHELL, D = CASINO_DOOR;
    const wallIn = D.z; // inner face of the south wall
    taken.push({ minX: S.minX - 1, maxX: S.maxX + 1, minZ: S.minZ - 1, maxZ: 34 });
    colliders.push(
      box(S.minX, S.maxX, S.minZ, FLOOR.minZ),                       // north
      box(S.minX, FLOOR.minX, S.minZ, S.maxZ),                       // west
      box(FLOOR.maxX, S.maxX, S.minZ, S.maxZ),                       // east
      box(S.minX, D.x - D.halfWidth, wallIn, S.maxZ),                // south, west of the doors
      box(D.x + D.halfWidth, S.maxX, wallIn, S.maxZ),                // south, east of the doors
      // the glass doors stand swung open against the facade, either side of the opening
      box(D.x - D.halfWidth - 0.2, D.x - D.halfWidth, S.maxZ, S.maxZ + 2.5),
      box(D.x + D.halfWidth, D.x + D.halfWidth + 0.2, S.maxZ, S.maxZ + 2.5),
    );
    // facade columns, valet stand, sign pylon, porte-cochère posts
    for (const x of [-26, -18, -10, 10, 18, 26]) addProp("column", x, S.maxZ + 0.9, 0, 0.8);
    for (const x of [-7, 7]) addProp("canopyPost", x, 31.5);
    addProp("valet", 5, 29.5, 0);
    addProp("pylon", -24, 31, 0, 1.2);
    areas.push({ kind: "plaza", minX: -40, maxX: 40, minZ: S.maxZ, maxZ: 33 });
    areas.push({ kind: "carpet", minX: -1.6, maxX: 1.6, minZ: S.maxZ, maxZ: 33 });
    for (const x of [-37, 37]) addProp("palm", x, 29, 0, 1.1);
    // parking lot west, loading dock north
    areas.push({ kind: "parking", minX: -79, maxX: -40, minZ: -20, maxZ: 22 });
    taken.push({ minX: -79, maxX: -40, minZ: -20, maxZ: 22 });
    areas.push({ kind: "lot", minX: -30, maxX: 30, minZ: -60, maxZ: S.minZ });
    for (const x of [-20, -16, 14]) addProp("dumpster", x, -33, 0);
    places.push({ name: "Lucky Lobby Casino", x: 0, z: 0 });
  }
  // the challenge arena (layout.ts ARENA, a teleport-only space east of the casino) gets a stadium shell outside
  {
    const A = ARENA, m = 4;
    const sh = { minX: A.minX - m, maxX: A.maxX + m, minZ: A.minZ - m, maxZ: A.maxZ + m };
    taken.push({ minX: sh.minX - 1, maxX: sh.maxX + 1, minZ: sh.minZ - 1, maxZ: sh.maxZ + 1 });
    colliders.push(
      box(sh.minX, A.minX, sh.minZ, sh.maxZ), box(A.maxX, sh.maxX, sh.minZ, sh.maxZ),
      box(A.minX, A.maxX, sh.minZ, A.minZ), box(A.minX, A.maxX, A.maxZ, sh.maxZ),
    );
    buildings.push({ x: (sh.minX + sh.maxX) / 2, z: (sh.minZ + sh.maxZ) / 2, w: sh.maxX - sh.minX, d: sh.maxZ - sh.minZ, h: 9, style: "stadium", district: "casino", color: 0x5b2a86, trim: 0xf2c230, front: 0, sign: "CHALLENGE DOME", signColor: "#ff3fbf", neon: true, seed: 7 });
    places.push({ name: "Challenge Dome", x: (A.minX + A.maxX) / 2, z: 0 });
  }

  // ---- the dealership plot stays empty (another module builds it)
  taken.push(DEALERSHIP.plot);
  areas.push({ kind: "lot", ...DEALERSHIP.plot });
  places.push({ name: "Dealership", x: DEALERSHIP.x, z: DEALERSHIP.z });

  // ---- hand-placed landmarks on the Strip
  const L = (name: string, b: Omit<TownBuilding, "seed" | "trim" | "district"> & { district?: District; trim?: number }) => {
    const out = addBuilding({ district: "strip", ...b });
    places.push({ name, x: b.x, z: b.z });
    return out;
  };
  L("The Wobbly Flamingo", { x: -125, z: -15, w: 42, d: 46, h: 52, style: "hotel", color: 0xff6fb0, front: 0, sign: "The Wobbly Flamingo", signColor: "#ff3fbf", neon: true });
  L("Hotel Questionable", { x: 125, z: -20, w: 40, d: 46, h: 68, style: "hotel", color: 0x3a5fbf, front: 0, sign: "Hotel Questionable", signColor: "#3ff6ff", neon: true });
  addProp("pylon", -104, 25, 0, 1); addProp("pylon", 104, 25, 0, 1);
  // motel (an L of rooms around its parking) and the diner
  L("Totally Legit Motel", { x: -126, z: 106, w: 44, d: 12, h: 7, style: "motel", color: 0xf0c27a, trim: 0x2a8a8a, front: 2, sign: "Totally Legit Motel", signColor: "#7dff5c", neon: true });
  addBuilding({ x: -142, z: 84, w: 12, d: 32, h: 7, style: "motel", district: "strip", color: 0xf0c27a, trim: 0x2a8a8a, front: 1 });
  areas.push({ kind: "parking", minX: -134, maxX: -104, minZ: 64, maxZ: 98 });
  taken.push({ minX: -134, maxX: -104, minZ: 64, maxZ: 98 });
  L("Dinah's Diner", { x: -116, z: 122, w: 20, d: 12, h: 6, style: "diner", district: "strip", color: 0xd7e8f0, trim: 0xd7263d, front: 2, sign: "Dinah's Diner: Pie Is Life", signColor: "#ff3f5f", neon: true });
  // plaza block: wedding chapel, pawn shop, fountain, karaoke bar
  L("Chapel of Questionable Vows", { x: -66, z: 80, w: 16, d: 22, h: 9, style: "chapel", district: "plaza", color: 0xfff4f8, trim: 0xff8fb8, front: 2, sign: "Chapel of Questionable Vows", signColor: "#ff8fd8", neon: true });
  L("Pawn Again", { x: -40, z: 72, w: 16, d: 14, h: 7, style: "pawn", district: "plaza", color: 0xc8a050, trim: 0x2a2a2a, front: 2, sign: "Pawn Again Pawn Shop", signColor: "#fff35c", neon: true });
  L("Karaoke Regrets", { x: -30, z: 115, w: 30, d: 20, h: 10, style: "shop", district: "plaza", color: 0x7a3fbf, front: 2, sign: "Karaoke Regrets", signColor: "#3ff6ff", neon: true });
  addProp("fountain", -2, 82, 0, 1.4);
  areas.push({ kind: "plaza", minX: -18, maxX: 14, minZ: 62, maxZ: 100 });
  taken.push({ minX: -18, maxX: 14, minZ: 62, maxZ: 100 });
  for (const [x, z] of [[-14, 66], [10, 66], [-14, 96], [10, 96]]) addProp("palm", x, z, 0, 1);
  // gas station: canopy over two islands of pumps, shop at the back
  {
    const cx = 122, cz = 80;
    places.push({ name: "Gas-o-Rama", x: cx, z: cz });
    areas.push({ kind: "lot", minX: 100, maxX: 150, minZ: 60, maxZ: 122 });
    taken.push({ minX: 100, maxX: 150, minZ: 60, maxZ: 100 });
    for (const [x, z] of [[cx - 10, cz - 6], [cx + 10, cz - 6], [cx - 10, cz + 6], [cx + 10, cz + 6]]) addProp("canopyPost", x, z);
    for (const x of [cx - 5, cx + 5]) for (const z of [cz - 3, cz + 3]) addProp("pump", x, z);
    addBuilding({ x: 125, z: 112, w: 28, d: 14, h: 6, style: "gas", district: "strip", color: 0xf5f0e6, trim: 0xff6b00, front: 2, sign: "Gas-o-Rama", signColor: "#ff8c1a", neon: true });
  }

  // ---- blocks: fill each with buildings by district
  for (let i = 0; i < XS.length - 1; i++) for (let j = 0; j < ZS.length - 1; j++) {
    const x0 = XS[i], x1 = XS[i + 1], z0 = ZS[j], z1 = ZS[j + 1];
    const blk: Rect = {
      minX: x0 + roadW("x", x0) / 2 + SIDEWALK_W + 0.5, maxX: x1 - roadW("x", x1) / 2 - SIDEWALK_W - 0.5,
      minZ: z0 + roadW("z", z0) / 2 + SIDEWALK_W + 0.5, maxZ: z1 - roadW("z", z1) / 2 - SIDEWALK_W - 0.5,
    };
    const dist = districtOf((x0 + x1) / 2, (z0 + z1) / 2);
    blocks.push({ ...blk, district: dist });
    fillBlock(blk, dist);
  }
  // the outer rim beyond the loop roads: a beach to the south, scrubby woods elsewhere
  {
    const sand: Rect = { minX: TOWN_BOUNDS.minX, maxX: TOWN_BOUNDS.maxX, minZ: 440 + 7 + SIDEWALK_W + 0.5, maxZ: TOWN_BOUNDS.maxZ };
    areas.push({ kind: "sand", ...sand });
    blocks.push({ ...sand, district: "beach" });
    for (let x = -480; x <= 480; x += 22) {
      if (rng() < 0.75) addProp("palm", x + R(-4, 4), R(458, 470), R(0, 6), R(0.9, 1.3));
      if (rng() < 0.35) { const ux = x + R(-6, 6), uz = R(476, 492); addProp("umbrella", ux, uz, 0, 1, pick([0xff4fa3, 0x3ff6ff, 0xffd23f, 0x7dff5c])); }
    }
    for (const x of [-360, -150, 60, 280, 420]) addProp("lifeguard", x, 488, Math.PI);
    BEACH_NAMES.forEach((name, k) => {
      const x = -300 + k * 190, z = 462;
      const q = { minX: x - 6, maxX: x + 6, minZ: z - 4, maxZ: z + 4 };
      if (!free(q, 1)) return;
      addBuilding({ x, z, w: 12, d: 8, h: 4.5, style: "shack", district: "beach", color: pick(PALETTES.house), trim: 0x1fb5a8, front: 2, sign: name, signColor: "#ffd23f", neon: true });
      places.push({ name, x, z });
    });
    // woods around the other edges
    const rim = (minX: number, maxX: number, minZ: number, maxZ: number, n: number) => {
      for (let k = 0; k < n; k++) {
        const x = R(minX, maxX), z = R(minZ, maxZ);
        const q = { minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1 };
        if (!free(q, 0.5)) continue;
        if (rng() < 0.12) addProp("rock", x, z, R(0, 6), R(0.8, 1.6)); else addProp(rng() < 0.6 ? "pine" : "tree", x, z, R(0, 6), R(0.9, 1.5));
      }
    };
    rim(-500, -452, -480, 440, 160); rim(452, 500, -480, 440, 160); rim(-452, 452, -480, -452, 140);
  }

  // ---- street furniture along every road: lamps, hydrants, street trees, the odd bench
  for (const r of ROADS) {
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az), ux = (r.bx - r.ax) / len, uz = (r.bz - r.az) / len, nx = -uz, nz = ux;
    const off = r.width / 2 + SIDEWALK_W - 0.6;
    const ry = Math.atan2(ux, uz);
    for (const side of [1, -1]) for (let s = 14; s < len - 6; s += 32) {
      const place = (kind: PropKind, along: number, extra = 0) => {
        const x = r.ax + ux * along + nx * (off + extra) * side, z = r.az + uz * along + nz * (off + extra) * side;
        if (x < TOWN_BOUNDS.minX + 2 || x > TOWN_BOUNDS.maxX - 2 || z < TOWN_BOUNDS.minZ + 2 || z > TOWN_BOUNDS.maxZ - 2) return;
        // keep clear of crossing roads (intersections), driveways in front of the casino doors, and anything already there
        for (const o of ROADS) if (o !== r && pointSegDist(x, z, o.ax, o.az, o.bx, o.bz) < o.width / 2 + SIDEWALK_W + 2) return;
        if (Math.abs(x) < 10 && z > 25 && z < 40) return;
        const q = { minX: x - 0.6, maxX: x + 0.6, minZ: z - 0.6, maxZ: z + 0.6 };
        if (taken.some((t) => rectOverlap(t, q, 0.2))) return;
        const dist = districtOf(x, z);
        if (kind === "tree" && (dist === "downtown" || dist === "industrial" || dist === "casino")) return;
        addProp(kind === "tree" && (dist === "strip" || dist === "plaza" || z > 400) ? "palm" : kind, x, z, kind === "bench" ? ry + (side > 0 ? Math.PI : 0) : ry, 1);
      };
      place("lamp", s);
      if ((s / 32) % 3 === 1) place("hydrant", s + 4);
      place("tree", s + 16);
      if ((s / 32) % 4 === 2) place("bench", s + 9);
    }
  }

  // ---------------- block fillers
  function grid(blk: Rect, lot: number, gap: number, fn: (cx: number, cz: number, lw: number, ld: number) => void) {
    const bw = blk.maxX - blk.minX, bd = blk.maxZ - blk.minZ;
    const nx = Math.max(1, Math.floor((bw + gap) / (lot + gap))), nz = Math.max(1, Math.floor((bd + gap) / (lot + gap)));
    const lw = (bw - gap * (nx - 1)) / nx, ld = (bd - gap * (nz - 1)) / nz;
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) fn(blk.minX + a * (lw + gap) + lw / 2, blk.minZ + b * (ld + gap) + ld / 2, lw, ld);
  }
  function fillBlock(blk: Rect, dist: District) {
    switch (dist) {
      case "casino": case "plaza": case "edge": return;
      case "downtown": {
        const blkTall = 1 - Math.min(1, Math.hypot((blk.minX + blk.maxX) / 2 - 300, (blk.minZ + blk.maxZ) / 2 + 200) / 320);
        grid(blk, 26, 6, (cx, cz, lw, ld) => {
          if (rng() < 0.1) { areas.push({ kind: "plaza", minX: cx - lw / 2, maxX: cx + lw / 2, minZ: cz - ld / 2, maxZ: cz + ld / 2 }); addProp("tree", cx - 4, cz, 0, 1.2); addProp("tree", cx + 4, cz, 0, 1.2); return; }
          const w = lw - R(0, 6), d = ld - R(0, 6), q = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 };
          if (!free(q)) return;
          const h = Math.round(R(24, 50) + blkTall * R(20, 70));
          const tall = h > 60;
          addBuilding({ x: cx, z: cz, w, d, h, style: tall ? "tower" : "office", district: dist, color: pick(PALETTES.tower), front: facingFor(cx, cz, blk), sign: tall && rng() < 0.6 ? pick(TOWER_NAMES) : undefined, signColor: pick(["#3ff6ff", "#ff3fbf", "#fff35c", "#ffffff"]), neon: true });
        });
        break;
      }
      case "strip": {
        areas.push({ kind: "lot", ...blk });
        grid(blk, 32, 8, (cx, cz, lw, ld) => {
          const w = lw - R(2, 6), d = ld - R(2, 6), q = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 };
          if (!free(q, 2)) return;
          const big = rng() < 0.4;
          addBuilding({ x: cx, z: cz, w, d, h: Math.round(big ? R(28, 48) : R(10, 20)), style: big ? "hotel" : "shop", district: dist, color: pick(PALETTES.strip), trim: 0xf2c230, front: facingFor(cx, cz, blk), sign: pick(big ? STRIP_NAMES : SHOP_NAMES), signColor: pick(["#ff3fbf", "#3ff6ff", "#fff35c", "#7dff5c", "#ff8c1a"]), neon: true });
        });
        break;
      }
      case "oldtown": case "midtown": {
        const lot = dist === "oldtown" ? 19 : 23;
        grid(blk, lot, 3, (cx, cz, lw, ld) => {
          if (rng() < 0.12) { areas.push({ kind: "parking", minX: cx - lw / 2, maxX: cx + lw / 2, minZ: cz - ld / 2, maxZ: cz + ld / 2 }); return; }
          const w = lw - R(0, 3), d = ld - R(0, 3), q = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 };
          if (!free(q, 0.5)) return;
          const front = facingFor(cx, cz, blk);
          // only buildings on the block edge get shop signs (interior ones are apartments)
          const edge = Math.min(blk.maxZ - cz, blk.maxX - cx, cz - blk.minZ, cx - blk.minX) < lot;
          const apt = !edge || rng() < 0.3;
          addBuilding({ x: cx, z: cz, w, d, h: Math.round(apt ? R(10, dist === "oldtown" ? 18 : 26) : R(6, 12)), style: apt ? "apartment" : "shop", district: dist, color: pick(PALETTES.shop), front, sign: apt ? undefined : pick(SHOP_NAMES), signColor: pick(["#ff3fbf", "#3ff6ff", "#fff35c", "#7dff5c", "#ffffff", "#ff8c1a"]), neon: rng() < 0.6 });
        });
        break;
      }
      case "suburb": {
        areas.push({ kind: "lawn", ...blk });
        grid(blk, 24, 2, (cx, cz) => {
          const front = facingFor(cx, cz, blk);
          const alongX = front === 0 || front === 2;
          const w = alongX ? R(9, 12) : R(8, 10), d = alongX ? R(8, 10) : R(9, 12);
          // set the house back from the street so it has a front lawn
          const back = 4;
          const hx = front === 1 ? cx - back : front === 3 ? cx + back : cx, hz = front === 0 ? cz - back : front === 2 ? cz + back : cz;
          const q = { minX: hx - w / 2, maxX: hx + w / 2, minZ: hz - d / 2, maxZ: hz + d / 2 };
          if (!free(q, 1.5)) return;
          addBuilding({ x: hx, z: hz, w, d, h: R(3.2, 4.2), style: "house", district: dist, color: pick(PALETTES.house), trim: pick(PALETTES.roof), front });
          if (rng() < 0.7) { const tx = cx + R(-9, 9), tz = cz + R(-9, 9); if (free({ minX: tx - 1, maxX: tx + 1, minZ: tz - 1, maxZ: tz + 1 }, 0.5)) addProp("tree", tx, tz, R(0, 6), R(0.8, 1.2)); }
          for (let k = 0; k < 2; k++) { const bx = hx + R(-w / 2, w / 2), bz = hz + (front === 0 ? d / 2 + 1 : front === 2 ? -d / 2 - 1 : R(-d / 2, d / 2)); props.push({ kind: "bush", x: bx, z: bz, ry: R(0, 6), s: R(0.7, 1.1) }); }
        });
        break;
      }
      case "park": {
        areas.push({ kind: "park", ...blk });
        const cx = (blk.minX + blk.maxX) / 2, cz = (blk.minZ + blk.maxZ) / 2;
        areas.push({ kind: "path", minX: cx - 2, maxX: cx + 2, minZ: blk.minZ, maxZ: blk.maxZ });
        areas.push({ kind: "path", minX: blk.minX, maxX: blk.maxX, minZ: cz - 2, maxZ: cz + 2 });
        if (blk.minX < -300 && blk.minZ < -200) {
          // the pond, off to one side of the crossing paths
          const px = cx - 22, pz = cz - 20, pr = 15;
          areas.push({ kind: "pond", minX: px - pr, maxX: px + pr, minZ: pz - pr, maxZ: pz + pr });
          colliders.push(circle(px, pz, pr - 0.5));
          taken.push({ minX: px - pr, maxX: px + pr, minZ: pz - pr, maxZ: pz + pr });
          places.push({ name: "Duck Pond", x: px, z: pz });
        } else if (blk.maxX > -180 && blk.minZ < -200) {
          addProp("bandstand", cx + 18, cz + 18, 0, 1);
          taken.push({ minX: cx + 12, maxX: cx + 24, minZ: cz + 12, maxZ: cz + 24 });
          places.push({ name: "Bandstand", x: cx + 18, z: cz + 18 });
        }
        for (const [bx, bz, r] of [[cx + 4, cz - 12, Math.PI / 2], [cx - 4, cz + 12, -Math.PI / 2], [cx - 12, cz + 4, 0], [cx + 12, cz - 4, Math.PI]] as const) addProp("bench", bx, bz, r);
        for (let k = 0; k < 55; k++) {
          const x = R(blk.minX + 2, blk.maxX - 2), z = R(blk.minZ + 2, blk.maxZ - 2);
          if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4) continue;
          const q = { minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1 };
          if (taken.some((t) => rectOverlap(t, q, 0.5))) continue;
          if (rng() < 0.25) props.push({ kind: "bush", x, z, ry: R(0, 6), s: R(0.8, 1.4) });
          else { addProp(rng() < 0.3 ? "pine" : "tree", x, z, R(0, 6), R(0.9, 1.5)); taken.push(q); }
        }
        break;
      }
      case "industrial": {
        areas.push({ kind: "yard", ...blk });
        const isYard = blk.minX < -400 && blk.minZ > -300;
        if (isYard) {
          places.push({ name: "Container Yard", x: (blk.minX + blk.maxX) / 2, z: (blk.minZ + blk.maxZ) / 2 });
          const cols = [0xd7263d, 0x1f6fbf, 0x2fa56a, 0xff8c1a, 0x8a8f96, 0xffd23f];
          for (let z = blk.minZ + 6; z < blk.maxZ - 4; z += 9) for (let x = blk.minX + 8; x < blk.maxX - 7; x += 15) {
            if (rng() < 0.2) continue;
            const q = { minX: x - 6.2, maxX: x + 6.2, minZ: z - 1.3, maxZ: z + 1.3 };
            if (!free(q, 0.5)) continue;
            addProp("container", x, z, 0, 1, pick(cols));
            taken.push(q);
            const stack = rng() < 0.5 ? 1 + Math.floor(rng() * 2) : 0;
            for (let k = 0; k < stack; k++) props.push({ kind: "container", x, z, ry: 0, s: 1, color: pick(cols) + (k + 1) * 0x1000000 }); // high byte = stack level
          }
          return;
        }
        grid(blk, 38, 8, (cx, cz, lw, ld) => {
          const w = lw - R(2, 8), d = ld - R(4, 12), q = { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 };
          if (!free(q, 1)) return;
          const front = facingFor(cx, cz, blk);
          addBuilding({ x: cx, z: cz, w, d, h: Math.round(R(8, 13)), style: "warehouse", district: dist, color: pick(PALETTES.warehouse), trim: 0xffd23f, front, sign: rng() < 0.35 ? pick(WAREHOUSE_NAMES) : undefined, signColor: "#ffd23f", neon: false });
          if (rng() < 0.5) { const dx = cx + R(-w / 2, w / 2); const dz = front === 0 ? cz + d / 2 + 2 : cz - d / 2 - 2; if (free({ minX: dx - 1.2, maxX: dx + 1.2, minZ: dz - 1, maxZ: dz + 1 }, 0.3)) addProp("dumpster", dx, dz, 0); }
        });
        break;
      }
      default: return;
    }
  }

  // a few big goofy billboards facing the main roads
  const BB: [number, number, number][] = [[-200, 36, 0], [200, 56, Math.PI], [0, -82, 0], [-300, 152, Math.PI], [300, -160, 0], [-60, 430, 0]];
  for (const [x, z, ry] of BB) { const q = { minX: x - 5, maxX: x + 5, minZ: z - 1, maxZ: z + 1 }; if (!taken.some((t) => rectOverlap(t, q, 0.5))) { addProp("billboard", x, z, ry); taken.push(q); } }

  places.push({ name: "Downtown", x: 300, z: -200 }, { name: "Old Town", x: 0, z: -300 }, { name: "Suburbs", x: -300, z: 250 }, { name: "Midtown", x: 200, z: 300 }, { name: "Beach", x: 0, z: 475 }, { name: "Industrial Zone", x: -380, z: -380 }, { name: "Park", x: -250, z: -150 });
  return { buildings, props, areas, colliders, places, blocks };
}

export const TOWN: TownData = generate();
export const TOWN_BUILDINGS = TOWN.buildings;
export const TOWN_PROPS = TOWN.props;
export const TOWN_AREAS = TOWN.areas;
export const TOWN_PLACES = TOWN.places;
export const TOWN_COLLIDERS: Collider[] = TOWN.colliders;

// ---------------------------------------------------------------- broad phase
export const TOWN_CELL = 16;
const GX0 = Math.floor(TOWN_BOUNDS.minX / TOWN_CELL) - 1, GZ0 = Math.floor(TOWN_BOUNDS.minZ / TOWN_CELL) - 1;
const GW = Math.ceil((TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX) / TOWN_CELL) + 3, GH = Math.ceil((TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ) / TOWN_CELL) + 3;
const cells: number[][] = Array.from({ length: GW * GH }, () => []);
const cellIx = (gx: number, gz: number) => Math.max(0, Math.min(GW - 1, gx - GX0)) + Math.max(0, Math.min(GH - 1, gz - GZ0)) * GW;
TOWN_COLLIDERS.forEach((c, i) => {
  const [minX, maxX, minZ, maxZ] = c.kind === "box" ? [c.minX, c.maxX, c.minZ, c.maxZ] : [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r];
  for (let gx = Math.floor(minX / TOWN_CELL); gx <= Math.floor(maxX / TOWN_CELL); gx++)
    for (let gz = Math.floor(minZ / TOWN_CELL); gz <= Math.floor(maxZ / TOWN_CELL); gz++) cells[cellIx(gx, gz)].push(i);
});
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
    for (const i of cells[cellIx(gx, gz)]) if (stamp[i] !== stampGen) { stamp[i] = stampGen; nearOut.push(TOWN_COLLIDERS[i]); }
  }
  return nearOut;
}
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
