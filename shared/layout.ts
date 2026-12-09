// Casino floor plan, in three.js units (1 unit ≈ 1 m). X right, Z towards the camera, Y up.
// World builder places meshes exactly here; client and server use it for seats, collisions and prompts.

// A big floor split into themed wings: entrance lobby (south), blackjack pit (west), roulette
// terrace (east), poker room and wheel stage (north), slots hall (north-east), track lounge (north-west).
export const FLOOR = { minX: -32, maxX: 32, minZ: -26, maxZ: 22 };
export const SPAWN = { x: 0, z: 19 };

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
  // West wing: the blackjack pit, three tables in a crescent.
  { id: "bj-1", kind: "blackjack", x: -14, z: 6, r: 2, reach: 3.6, seats: arcSeats(-14, 6, 2.6, 5) },
  { id: "bj-2", kind: "blackjack", x: -23, z: 9, r: 2, reach: 3.6, seats: arcSeats(-23, 9, 2.6, 5) },
  { id: "bj-3", kind: "blackjack", x: -22, z: -1, r: 2, reach: 3.6, seats: arcSeats(-22, -1, 2.6, 5) },
  // East wing: the roulette terrace.
  { id: "roulette-1", kind: "roulette", x: 14, z: 6, r: 2.6, reach: 4.2, seats: arcSeats(14, 6, 3.3, 8) },
  { id: "roulette-2", kind: "roulette", x: 24, z: 1, r: 2.6, reach: 4.2, seats: arcSeats(24, 1, 3.3, 8) },
  // North: the poker room.
  { id: "poker-1", kind: "poker", x: -6, z: -14, r: 2, reach: 3.6, seats: arcSeats(-6, -14, 2.6, 5) },
  // North-west: the track lounge, a betting counter facing the horse track along the west wall.
  { id: "horses-1", kind: "horses", x: -24, z: -16, r: 1.4, reach: 3.4, seats: arcSeats(-24, -16, 2.2, 6) },
  // North-east: the slots hall, a row along the back wall and an island row facing it.
  ...[14, 16.4, 18.8, 21.2, 23.6, 26].map((x, i) => machine(`slots-${i + 1}`, "slots", x, -24.4)),
  ...[15.2, 17.6, 20, 22.4, 24.8].map((x, i) => machine(`slots-${i + 7}`, "slots", x, -15.5)),
  // Centre stage: the big prize wheel, flanked by quick games.
  machine("wheel-1", "wheel", 4, -16, 1.4),
  machine("coinflip-1", "coinflip", -5, -1, 0.8),
  machine("coinflip-2", "coinflip", 5, -1, 0.8),
  machine("highlow-1", "highlow", -28, -8, 1.1),
  machine("highlow-2", "highlow", 28, -8, 1.1),
  machine("dice-1", "dice", 9, -6, 1.1),
  machine("dice-2", "dice", -11, -6, 1.1),
];

/** A single-seat machine; the player stands at +Z (towards the camera). */
function machine(id: string, game: NonNullable<TableSpot["game"]>, x: number, z: number, r = 0.8): TableSpot {
  return { id, kind: "machine", game, x, z, r, reach: r + 1.6, seats: [{ x, z: z + r + 0.7 }] };
}

/** Challenge portals on the casino floor: walk in to start. The arena itself is off the main floor. */
export const PORTALS = [
  { kind: "chicken" as const, x: -27, z: 17, r: 1.2 },
  { kind: "meatball" as const, x: 27, z: 17, r: 1.2 },
  { kind: "ducks" as const, x: 0, z: -22, r: 1.2 },
];

/** Challenge arena: a separate walled area east of the casino. Players are teleported here. */
export const ARENA = { minX: 40, maxX: 70, minZ: -15, maxZ: 15, spawn: { x: 42, z: 0 } };

/** Solid decor besides tables (circles). */
export const OBSTACLES: { x: number; z: number; r: number }[] = [
  // pillars that hold up the ceiling and frame each wing
  { x: -9, z: 13, r: 0.6 },
  { x: 9, z: 13, r: 0.6 },
  { x: -9, z: -9, r: 0.6 },
  { x: 9, z: -9, r: 0.6 },
  { x: -17, z: -9, r: 0.6 },
  { x: 17, z: -9, r: 0.6 },
  // the central fountain, a giant golden chip, in the middle of the lobby
  { x: 0, z: 8, r: 1.8 },
];

export const CHALLENGE_NAMES = { chicken: "Outrun the Angry Chicken", meatball: "Escape the Giant Meatball", ducks: "Duck Room Cash Grab" } as const;
