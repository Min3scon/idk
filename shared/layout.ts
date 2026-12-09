// Casino floor plan, in three.js units (1 unit ≈ 1 m). X right, Z towards the camera, Y up.
// World builder places meshes exactly here; client and server use it for seats, collisions and prompts.

export const FLOOR = { minX: -18, maxX: 18, minZ: -14, maxZ: 14 };
export const SPAWN = { x: 0, z: 11 };

export interface TableSpot {
  id: string;
  kind: "blackjack" | "roulette" | "machine" | "horses" | "poker";
  /** For kind "machine": which game. */
  game?: "slots" | "coinflip" | "wheel" | "highlow" | "dice";
  x: number;
  z: number;
  /** Collision radius of the table. */
  r: number;
  /** Max distance from the table centre to sit down. */
  reach: number;
  /** Where each seat is (players are placed here and face the table centre). */
  seats: { x: number; z: number }[];
}

/** Seats on an arc around the table's +Z side (the side facing the camera), dealer at -Z. */
function arcSeats(cx: number, cz: number, radius: number, n: number) {
  return Array.from({ length: n }, (_, i) => {
    const a = Math.PI * (0.15 + (0.7 * i) / Math.max(1, n - 1));
    return { x: cx + Math.cos(a) * radius, z: cz + Math.sin(a) * radius };
  });
}

export const TABLES: TableSpot[] = [
  { id: "bj-1", kind: "blackjack", x: -8, z: -2, r: 2, reach: 3.6, seats: arcSeats(-8, -2, 2.6, 5) },
  { id: "bj-2", kind: "blackjack", x: -8, z: -10, r: 2, reach: 3.6, seats: arcSeats(-8, -10, 2.6, 5) },
  { id: "roulette-1", kind: "roulette", x: 7, z: -4, r: 2.6, reach: 4.2, seats: arcSeats(7, -4, 3.3, 8) },
  { id: "poker-1", kind: "poker", x: 0, z: -5.5, r: 2, reach: 3.6, seats: arcSeats(0, -5.5, 2.6, 5) },
  // Horse racing: a betting counter in the back-left corner facing a big track model along the left wall.
  { id: "horses-1", kind: "horses", x: -14.5, z: -11.5, r: 1.4, reach: 3.4, seats: arcSeats(-14.5, -11.5, 2.2, 6) },
  // Quick machine games: one player at a time, everyone else can watch.
  ...[10, 12, 14, 16].map((x, i) => machine(`slots-${i + 1}`, "slots", x, -12.6)),
  machine("wheel-1", "wheel", 0, -12.4, 1.4),
  machine("coinflip-1", "coinflip", 15, 3),
  machine("highlow-1", "highlow", -15, -5, 1.1),
  machine("dice-1", "dice", 15, -4, 1.1),
];

/** A single-seat machine; the player stands at +Z (towards the camera). */
function machine(id: string, game: NonNullable<TableSpot["game"]>, x: number, z: number, r = 0.8): TableSpot {
  return { id, kind: "machine", game, x, z, r, reach: r + 1.6, seats: [{ x, z: z + r + 0.7 }] };
}

/** Challenge portals on the casino floor: walk in to start. The arena itself is off the main floor. */
export const PORTALS = [
  { kind: "chicken" as const, x: -12, z: 8, r: 1.2 },
  { kind: "meatball" as const, x: 0, z: 4, r: 1.2 },
  { kind: "ducks" as const, x: 12, z: 8, r: 1.2 },
];

/** Challenge arena: a separate walled area east of the casino. Players are teleported here. */
export const ARENA = { minX: 40, maxX: 70, minZ: -15, maxZ: 15, spawn: { x: 42, z: 0 } };

/** Solid decor besides tables (circles). */
export const OBSTACLES: { x: number; z: number; r: number }[] = [
  { x: -3, z: -6, r: 0.6 },
  { x: 3, z: -11, r: 0.6 },
  { x: -3, z: 6, r: 0.6 },
  { x: 3, z: 0, r: 0.6 },
];

export const CHALLENGE_NAMES = { chicken: "Outrun the Angry Chicken", meatball: "Escape the Giant Meatball", ducks: "Duck Room Cash Grab" } as const;
