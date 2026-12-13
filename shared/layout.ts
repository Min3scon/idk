import type { ChallengeKind } from "./protocol";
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
  game?: "slots" | "coinflip" | "wheel" | "highlow" | "dice" | "plinko" | "crash" | "cups" | "pusher" | "scratch";
  /** Zone minimum bet (high-limit tables); the game's own minimum applies otherwise. */
  min?: number;
  /** "high": behind the velvet rope, needs HIGH_LIMIT_CASH on you to sit. */
  zone?: "high";
  x: number;
  z: number;
  /** Collision radius of the table. */
  r: number;
  /** Max distance from the table centre to sit down. */
  reach: number;
  /** Where each seat is (players are placed here and face the table centre). */
  seats: { x: number; z: number }[];
}

/** Z20: the biggest bet a table takes, like a real casino (no story limits): the high-limit room $50,000 a hand,
 *  slots $100 a spin, everything else on the floor $1,000 a hand, spin or race. */
export function tableMax(id: string): number {
  const s = TABLES.find((t) => t.id === id);
  return s?.zone === "high" ? 50_000 : s?.game === "slots" ? 100 : 1_000;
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
  machine("plinko-1", "plinko", -12, -24.4, 1.1),
  machine("plinko-2", "plinko", -16, -24.4, 1.1),
  machine("crash-1", "crash", 11, 13, 1.1),
  machine("crash-2", "crash", -11, 13, 1.1),
  machine("cups-1", "cups", -28, 4, 1.1),
  machine("cups-2", "cups", 28, 10, 1.1),
  // The House (ticket 19): the high-limit room behind the velvet rope, coin pushers, scratch cards at the bar.
  { id: "hl-bj", kind: "blackjack", x: 1, z: -23.4, r: 2, reach: 3.6, seats: arcSeats(1, -23.4, 2.6, 5), min: 1_000, zone: "high" },
  { id: "hl-bj-2", kind: "blackjack", x: 7.3, z: -23.4, r: 2, reach: 3.6, seats: arcSeats(7.3, -23.4, 2.6, 5), min: 1_000, zone: "high" },
  machine("pusher-1", "pusher", 20.5, -7, 1),
  machine("pusher-2", "pusher", 23.6, -7, 1),
  { id: "scratch-1", kind: "machine", game: "scratch", x: 20.4, z: 18.6, r: 0.5, reach: 2.4, seats: [{ x: 20.4, z: 17.3 }] },
];

// ---- The House (ticket 19) zones; rules in shared/house.ts
/** High-limit room (north centre): rope along maxZ with a gate gap, gold rails down minX / maxX. */
export const HIGH_LIMIT = { minX: -2.6, maxX: 11, minZ: -26, maxZ: -20 };
export const ROPE_GATE = { minX: 3.3, maxX: 5.3 };
/** The bar (south-east): counter along z between minX..maxX; the lounge singer's round stage by the east wall. */
export const BAR = { minX: 18, maxX: 28, z: 18.6 };
export const STAGE = { x: 29.6, z: 14.2, r: 1.8 };
/** Cashier cage (south-west): bars along z from the west wall to maxX; the vault door is in the south wall behind it. */
export const CAGE = { minX: FLOOR.minX, maxX: -23.5, z: 17.4 };
/** Locked until the heist ticket opens it. */
export const VAULT = { x: -28, z: FLOOR.maxZ, r: 1.3 };
/** Big shared screens: Rocket Rover hangs over the lobby, the jackpot sign over the slots hall, the big wheel on the east wall. */
export const RR_SCREEN = { x: 0, y: 4.3, z: 3, w: 5.6, h: 3 };
export const JACKPOT_SIGN = { x: 20, y: 3.75, z: FLOOR.minZ + 0.08, w: 7, h: 1.6 };
export const WOFB_WHEEL = { x: FLOOR.maxX - 0.2, y: 2.85, z: -3, r: 2.1 };

/** A single-seat machine; the player stands at +Z (towards the camera). */
function machine(id: string, game: NonNullable<TableSpot["game"]>, x: number, z: number, r = 0.8): TableSpot {
  return { id, kind: "machine", game, x, z, r, reach: r + 1.6, seats: [{ x, z: z + r + 0.7 }] };
}

/** The job board kiosk in the lobby: press E nearby to open the jobs menu. */
export const JOB_BOARD = { x: 0, z: 14, r: 1.0 };
/** Casino staff that players can pick up, throw and punch (cosmetic only; drawn in src/world/props.ts). */
export const NPC_IDS = ["bouncer", "waiter", "cat", "accountant", "chicken"] as const;

/** The Piggy Bank & Trust booth: store team money safely (can't be bet, small fee to take out). */
export const BANK = { x: -12, z: 20, r: 1.3, reach: 2.8 };
/** Withdrawal fee (the raccoon's cut) and interest paid on savings each cleared round. */
export const BANK_FEE = 0.1;
export const BANK_INTEREST = 0.08;

/** @deprecated Walk-in portals were replaced by the JOB_BOARD menu. Kept empty for old imports. */
export const PORTALS: { kind: ChallengeKind; x: number; z: number; r: number }[] = [];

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

export const CHALLENGE_NAMES = { vault: "Vault Run", lasers: "Laser Grid", courier: "Chip Courier", counter: "Count the Shoe" } as const satisfies Record<ChallengeKind, string>;

/** Job board copy: one-line pitch and difficulty (1..3 pips). */
export const CHALLENGE_INFO: Record<ChallengeKind, { pitch: string; difficulty: 1 | 2 | 3 }> = {
  vault: { pitch: "Slip into the back vault and walk out with the cash bags. Stay out of the camera cones.", difficulty: 3 },
  lasers: { pitch: "Thread a corridor of sweeping and blinking beams to reach the safe.", difficulty: 2 },
  courier: { pitch: "Run a chip case to three drop points in order. Mind the service carts.", difficulty: 2 },
  counter: { pitch: "Private table. Keep the Hi-Lo running count and call it when the dealer asks.", difficulty: 1 },
};
