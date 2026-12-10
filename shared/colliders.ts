// Static collision footprints for everything solid on the casino floor, in floor-plan units (X right, Z towards camera).
// Built from the same constants the world modules use, so moving a table in layout.ts moves its collider too.
// Values the world code hardcodes are copied here with a comment naming the source. Walkable decor (rugs, stains,
// signs and lamps overhead, the 0.12-high wheel-stage dais, the knocked-over rope post lying flat) is left out on purpose.

import { BANK, BAR, CAGE, FLOOR, HIGH_LIMIT, JOB_BOARD, OBSTACLES, ROPE_GATE, SPAWN, STAGE, TABLES, type TableSpot } from "./layout";

/** h: the top in metres of something low you can vault (fence, bench, bush); missing = too tall (walls, buildings). */
export type Collider =
  | { kind: "circle"; x: number; z: number; r: number; h?: number }
  | { kind: "box"; minX: number; maxX: number; minZ: number; maxZ: number; h?: number };

const circle = (x: number, z: number, r: number): Collider => ({ kind: "circle", x, z, r });
const box = (minX: number, maxX: number, minZ: number, maxZ: number): Collider => ({ kind: "box", minX, maxX, minZ, maxZ });
/** Box centred on (x, z) with local extents. */
const boxAt = (x: number, z: number, x0: number, x1: number, z0: number, z1: number) => box(x + x0, x + x1, z + z0, z + z1);

/** Machine footprints in the machine's local space (machines3d.ts never rotates the group; front faces +Z). */
function machineColliders(t: TableSpot): Collider[] {
  const { x, z } = t;
  switch (t.game) {
    // machines3d.ts "slots": base 1.3x1.0, cabinet 1.4x0.95, top trim 1.5 wide, lever to x≈0.84, button ledge to z 0.85
    case "slots": return [boxAt(x, z, -0.8, 0.8, -0.55, 0.85)];
    // machines3d.ts "wheel": base 2.6x1.2, label at z 0.62±0.1, wheel R=1.7(+0.08 rim) standing at z 0.05
    case "wheel": return [boxAt(x, z, -1.3, 1.3, -0.6, 0.72), boxAt(x, z, -1.8, 1.8, -0.1, 0.2)];
    // machines3d.ts "plinko": W = 0.22*9+0.2, base (W+0.3) x 1.0
    case "plinko": { const hw = (0.22 * 9 + 0.2 + 0.3) / 2; return [boxAt(x, z, -hw, hw, -0.5, 0.5)]; }
    // machines3d.ts "dice": box 2.0x1.4, label at z -0.72±0.06
    case "dice": return [boxAt(x, z, -1.0, 1.0, -0.78, 0.7)];
    // machines3d.ts "crash": base cylinder r 1.05, "BLAST OFF" label 1.9 wide at z 1.0±0.06
    case "crash": return [circle(x, z, 1.05), boxAt(x, z, -0.95, 0.95, 0.9, 1.06)];
    // machines3d.ts "coinflip": base cylinder bottom r 0.95
    case "coinflip": return [circle(x, z, 0.95)];
    // machines3d.ts "highlow": felt top r 0.9 (sign post / card sit inside it)
    case "highlow": return [circle(x, z, 0.9)];
    // machines3d.ts "cups": felt r 0.95 + rim torus tube 0.06
    case "cups": return [circle(x, z, 1.01)];
    default: return [circle(x, z, t.r)];
  }
}

function build(): Collider[] {
  const out: Collider[] = [];
  const W = FLOOR;

  // --- tables and machines (layout.ts TABLES)
  for (const t of TABLES) {
    if (t.kind === "machine") { out.push(...machineColliders(t)); continue; }
    if (t.kind === "horses") {
      // horses3d.ts betting counter: half cylinder r+0.1 with a gold top r+0.15
      out.push(circle(t.x, t.z, t.r + 0.15));
      continue;
    }
    // poker3d.ts rim reaches r 2.16, but seats sit at 2.6, so keep the layout radius (seat + player radius must fit)
    out.push(circle(t.x, t.z, t.r));
    // dealers: casino.ts buildDealer at z - r - 0.45 (blackjack/roulette); poker3d.ts dealer at local z -2.55, body r 0.6
    if (t.kind === "poker") out.push(circle(t.x, t.z - 2.55, 0.5));
    else out.push(circle(t.x, t.z - t.r - 0.45, 0.4));
  }

  // --- horse track platform (horses3d.ts X0=-17.5, X1=-15.5, Z_START=-3.4, Z_END=-13.2; box (X1-X0+0.5) x (len+0.3))
  {
    const X0 = -17.5, X1 = -15.5, ZS = -3.4, ZE = -13.2;
    const midZ = (ZS + ZE) / 2, len = Math.abs(ZE - ZS) + 0.6, hd = (len + 0.3) / 2;
    out.push(box(X0 - 0.25, X1 + 0.25, midZ - hd, midZ + hd));
  }

  // --- pillars (OBSTACLES 0-5): casino.ts plinth is a 2.1r square turned 45°, corners at ~1.05r*√2
  OBSTACLES.slice(0, 6).forEach((o) => out.push(circle(o.x, o.z, o.r * 1.05 * Math.SQRT2)));
  // fountain (OBSTACLES 6): casino.ts basin r R with a gold torus lip (tube 0.08 scaled by R)
  { const o = OBSTACLES[6]; out.push(circle(o.x, o.z, o.r * 1.08)); }

  // --- job board kiosk (casino.ts: counter 2.2x0.5, backboard 2.4 wide x 0.12)
  out.push(boxAt(JOB_BOARD.x, JOB_BOARD.z, -1.2, 1.2, -0.3, 0.3));
  // Piggy Bank booth (src/world/bank.ts): counter 2.4 x 1.0, piggy behind it
  out.push(boxAt(BANK.x, BANK.z, -1.25, 2.7, -0.55, 0.9));

  // --- entrance: casino.ts front rail at W.maxZ+0.2 (0.4 deep) with a gap of ±2.5 at SPAWN.x, arch posts at ±2.6 r 0.25
  out.push(box(W.minX - 1, SPAWN.x - 2.5, W.maxZ, W.maxZ + 0.4), box(SPAWN.x + 2.5, W.maxX + 1, W.maxZ, W.maxZ + 0.4));
  for (const sx of [-2.6, 2.6]) out.push(circle(SPAWN.x + sx, W.maxZ + 0.2, 0.25));
  // casino.ts velvet ropes near entrance: posts at x=±4, z=SPAWN.z-3 and SPAWN.z-1, rope between
  for (const sx of [-4, 4]) out.push(box(sx - 0.1, sx + 0.1, SPAWN.z - 3.1, SPAWN.z - 0.9));
  // props.ts velvet rope posts along the entrance corridor (base r 0.25), roped together along each side
  out.push(box(-2.6 - 0.25, -2.6 + 0.25, 14.6 - 0.25, 18 + 0.25));
  out.push(box(2.6 - 0.25, 2.6 + 0.25, 14.6 - 0.25, 16.3 + 0.25));
  // casino.ts bins by the entrance at (±6, SPAWN.z+1.6), r 0.32
  for (const x of [-6, 6]) out.push(circle(x, SPAWN.z + 1.6, 0.32));
  // casino.ts potted cactus at (-9, 17): pot r 0.5, arms out to ~0.6
  out.push(circle(-9, 17, 0.6));
  // casino.ts roof leak at (7, 15): bucket r 0.26 (+lip); wet-floor sign at leak + (-0.9, 0.5)
  out.push(circle(7, 15, 0.3), circle(7 - 0.9, 15 + 0.5, 0.3));

  // --- casino.ts potted plants: pot r 0.4, leaves to ~0.6
  for (const [x, z] of [[W.minX + 1, W.maxZ - 1.5], [W.maxX - 1, W.maxZ - 1.5], [-10, W.minZ + 0.8], [10.5, W.minZ + 0.8]]) out.push(circle(x, z, 0.6));
  // casino.ts broken slot row along the east wall: x = W.maxX-0.7, z = 5.5+1.6i (i<4), 0.9 deep x 1.0 wide
  out.push(box(W.maxX - 0.7 - 0.45, W.maxX, 5.5 - 0.5, 5.5 + 1.6 * 3 + 0.5));
  // casino.ts "refunds" booth against the west wall at (W.minX+1.1, 0.5), turned 90°: 3.1 long (z) x 1.3 deep (x)
  out.push(box(W.minX + 1.1 - 0.65, W.minX + 1.1 + 0.65, 0.5 - 1.55, 0.5 + 1.55));
  // casino.ts chairs along the west wall: x = W.minX+0.6 (0.8 square, back at -0.35), z = 5 + 1.6i (i<3)
  out.push(box(W.minX, W.minX + 1.0, 5 - 0.4, 5 + 1.6 * 2 + 0.4));
  // casino.ts wall pilasters (0.3 x 0.5) on the side walls at z = W.maxZ-3
  for (const wx of [W.minX + 0.15, W.maxX - 0.15]) out.push(box(wx - 0.15, wx + 0.15, W.maxZ - 3 - 0.25, W.maxZ - 3 + 0.25));
  // casino.ts SNAX vending machine at (-14.5, W.minZ+0.45), 1.1 x 0.8 (+front panel); bin at +1.05, +0.1, r 0.28
  { const vx = -14.5, vz = W.minZ + 0.45; out.push(box(vx - 0.55, vx + 0.55, W.minZ, vz + 0.43), circle(vx + 1.05, vz + 0.1, 0.28)); }
  // casino.ts ATM at (8.6, W.minZ+0.35), 0.9 x 0.6 with the keypad ledge out to az+0.42
  { const ax = 8.6, az = W.minZ + 0.35; out.push(box(ax - 0.45, ax + 0.45, W.minZ, az + 0.42)); }

  // --- props.ts: chip piles (stacks up to ~1.0 out + chip r 0.42, fallen chip at +1.1,+0.6)
  for (const [x, z] of [[30, 20], [-30, -24]]) out.push(circle(x, z, 1.45));
  // props.ts inflatable chicken at (-29.5, 13): base r 1.0, body r ~1.2
  out.push(circle(-29.5, 13, 1.2));
  // props.ts cat stool at (-30.5, 4): cushion r 0.42
  out.push(circle(-30.5, 4, 0.42));

  // --- extras.ts (values copied from there). Secret room in the NE corner: SECRET_ROOM x 28..32, z -20.5..-12, walls 0.25
  // thick; the doorway x 29.2..30.6 in the front wall is always open (the bookshelf door only slides visually).
  {
    const T = 0.125, x0 = 28, x1 = W.maxX, z0 = -20.5, z1 = -12, d0 = 29.2, d1 = 30.6;
    out.push(box(x0 - T, x0 + T, z0 - T, z1 + T), box(x0, x1, z0 - T, z0 + T));
    out.push(box(x0, d0, z1 - T, z1 + T), box(d1, x1, z1 - T, z1 + T));
    out.push(circle(30.1, z0 + 1.0, 0.6));              // golden duck shrine pedestal (r 0.55)
    out.push(box(28.15, 29.35, -16.45, -14.85));        // sleeping guard, chair and desk
  }
  // extras.ts back-wall jokes: Regret-o-Matic (-23.8) 1.1x0.8, claw machine (-4) 1.2x1.1 at minZ+0.6, suggestion box (-6.6)
  out.push(box(-23.8 - 0.55, -23.8 + 0.55, W.minZ, W.minZ + 0.88));
  out.push(box(-4 - 0.62, -4 + 0.62, W.minZ, W.minZ + 1.17));
  out.push(circle(-6.6, W.minZ + 0.35, 0.3));
  // extras.ts confetti cannon (base r 0.45 + wheels) and the janitor next to his spill (bucket at -0.55, -0.35)
  out.push(circle(7.2, -19.2, 0.55));
  out.push(circle(-21.6, -21.7, 0.4), circle(-22.15, -22.05, 0.27));
  // The House (ticket 19, src/world/house-floor.ts): velvet rope (gate gap left open; the client shuts it under $50k),
  // gold rails, the bar counter, the singer's stage, the cashier cage.
  const HL = HIGH_LIMIT, rz = HL.maxZ;
  out.push(box(HL.minX, ROPE_GATE.minX, rz - 0.12, rz + 0.12), box(ROPE_GATE.maxX, HL.maxX, rz - 0.12, rz + 0.12));
  out.push(box(HL.minX - 0.12, HL.minX + 0.12, HL.minZ, rz), box(HL.maxX - 0.12, HL.maxX + 0.12, HL.minZ, rz));
  out.push(box(BAR.minX, BAR.maxX, BAR.z - 0.5, BAR.z + 0.5), circle(STAGE.x, STAGE.z, STAGE.r));
  out.push(box(CAGE.minX, CAGE.maxX, CAGE.z - 0.2, CAGE.z + 0.2), box(CAGE.maxX - 0.2, CAGE.maxX + 0.2, CAGE.z, FLOOR.maxZ));

  return out;
}

export const COLLIDERS: Collider[] = build();

/** Distance-based overlap: true if a circle of radius `r` at (x, z) penetrates `c`. */
export function overlaps(c: Collider, x: number, z: number, r: number): boolean {
  if (c.kind === "circle") return Math.hypot(x - c.x, z - c.z) < c.r + r - 1e-9;
  const cx = Math.min(c.maxX, Math.max(c.minX, x)), cz = Math.min(c.maxZ, Math.max(c.minZ, z));
  return Math.hypot(x - cx, z - cz) < r - 1e-9;
}
