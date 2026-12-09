// Casino floor plan, in three.js units (1 unit ≈ 1 metre). X is right, Z is towards the camera.
// The world builder places meshes here; the client uses the same data for collisions and "press E to play".

import type { GameId } from "./protocol";

export const FLOOR = { minX: -18, maxX: 18, minZ: -14, maxZ: 14 };
export const SPAWN = { x: 0, z: 10 };

export interface Station {
  id: string;
  game: GameId;
  x: number;
  z: number;
  /** Rotation around Y; the player stands in front of the station's +Z side after rotation. */
  ry: number;
  /** Collision radius of the furniture. */
  r: number;
  /** How close (from the centre) a player must be to use it. */
  reach: number;
}

export const STATIONS: Station[] = [
  // Slot machines along the back wall, facing the room.
  { id: "slots-1", game: "slots", x: -9, z: -12.5, ry: 0, r: 0.8, reach: 2.2 },
  { id: "slots-2", game: "slots", x: -6, z: -12.5, ry: 0, r: 0.8, reach: 2.2 },
  { id: "slots-3", game: "slots", x: 6, z: -12.5, ry: 0, r: 0.8, reach: 2.2 },
  { id: "slots-4", game: "slots", x: 9, z: -12.5, ry: 0, r: 0.8, reach: 2.2 },
  // Big roulette table in the middle.
  { id: "roulette-1", game: "roulette", x: 0, z: -3, ry: 0, r: 2.4, reach: 3.6 },
  // Crash screen on the left wall.
  { id: "crash-1", game: "crash", x: -16.5, z: -2, ry: Math.PI / 2, r: 1.2, reach: 3 },
  // Card tables (high or low) on the right.
  { id: "highlow-1", game: "highlow", x: 11, z: 0, ry: -Math.PI / 2, r: 1.5, reach: 2.8 },
  { id: "highlow-2", game: "highlow", x: 11, z: 6, ry: -Math.PI / 2, r: 1.5, reach: 2.8 },
  // Dice tables on the left.
  { id: "dice-1", game: "dice", x: -10, z: 4, ry: Math.PI / 2, r: 1.5, reach: 2.8 },
  { id: "dice-2", game: "dice", x: -10, z: 9, ry: Math.PI / 2, r: 1.5, reach: 2.8 },
];

/** Solid things players can't walk through, besides stations (circles). */
export const OBSTACLES: { x: number; z: number; r: number }[] = [
  { x: -4, z: 2, r: 0.6 }, // pillars
  { x: 4, z: 2, r: 0.6 },
  { x: -4, z: -8, r: 0.6 },
  { x: 4, z: -8, r: 0.6 },
];

/** Cashier / quest board near the entrance. */
export const QUEST_BOARD = { x: 5, z: 12.5, ry: Math.PI, reach: 2.5 };

export const GAME_NAMES: Record<GameId, string> = {
  slots: "Slots",
  roulette: "Roulette",
  crash: "Rocket",
  highlow: "High or Low",
  dice: "Dice",
};
