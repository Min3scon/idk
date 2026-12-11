// The Lucky Rover: the crew's free RV (DECISIONS 0006/0008/0009, tickets R1/R2). Layout in car-local metres measured
// from public/models/rv/rv.glb + rv_interior.glb (x = the van's left, z = forward, floor at RV_FLOOR), the door
// rules both the host and clients use, and the walk-in cabin (RV3): the crew stand inside the real van.
import type { Collider } from "./colliders";

export const RV_ID = "rv";
export const RV_COLOR = "#ffd23f";
/** No walking in, taking or leaving the wheel while it moves faster than this (m/s). Jumping out is always allowed. */
export const RV_ENTER_MAX_SPEED = 2;
/** A wrecked Rover is towed home to the trailer park after this long. */
export const RV_RESPAWN_MS = 60_000;
/** Interior floor height in the van (standing passengers stand on it). */
export const RV_FLOOR = 0.62;
/** The side door is on the van's right (-x), hinged at its front edge. */
export const RV_DOOR = { x: -1.3, z: 1.35 };
const OUTSIDE = { x: -2.2, z: 1.35 }; // under the awning
const DRIVER_DOOR = { x: 2.0, z: 2.75 }; // seat_driver is on the van's left

export interface RvPose { x: number; z: number; ry: number }

export function toWorld(rv: RvPose, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(rv.ry), s = Math.sin(rv.ry);
  return { x: rv.x + lx * c + lz * s, z: rv.z - lx * s + lz * c };
}

export function toLocal(rv: RvPose, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(rv.ry), s = Math.sin(rv.ry), dx = x - rv.x, dz = z - rv.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

/** Lobby line-up beside the Rover, door side, from the door towards the back (slot = join order). */
export function lobbySpot(rv: RvPose, slot: number): { x: number; z: number } {
  const i = ((slot % 8) + 8) % 8;
  return toWorld(rv, -2.7 - (i % 2) * 0.5, 0.5 - i * 0.95);
}

/** Just outside the side door, under the awning (late joiners, stepping out); k > 0: the k-th spot round it, so a
 *  crew stepping out together doesn't land on one point (Q4 #9). */
export const besideDoor = (rv: RvPose, k = 0) => toWorld(rv, OUTSIDE.x - (k > 2 ? 0.9 : 0), OUTSIDE.z + [0, 0.9, -0.9][k % 3]);
/** Where you stand to take the wheel. */
export const driverDoor = (rv: RvPose) => toWorld(rv, DRIVER_DOOR.x, DRIVER_DOOR.z);

/** Reach (m) round the van's shell from which E walks you in: a car's E reach (cars.ts CAR_ENTER_RANGE 3.2) and a bit. */
const BESIDE = 3.4;
/** What E does beside the parked Rover: anywhere within a car's reach of it (a crowd at the door pushes people out of
 *  the doorway), it walks you in at the side door. E never takes the wheel: F does (Z15, Q7 #3). */
export function doorAction(rv: RvPose & { speed: number }, x: number, z: number): "enter" | null {
  if (Math.abs(rv.speed) > RV_ENTER_MAX_SPEED) return null;
  const l = toLocal(rv, x, z);
  if (Math.hypot(l.x - OUTSIDE.x, l.z - OUTSIDE.z) <= 1.4) return "enter";
  return Math.abs(l.x) <= RV_SHELL.maxX + BESIDE && l.z >= RV_SHELL.minZ - BESIDE && l.z <= RV_SHELL.maxZ + BESIDE ? "enter" : null;
}

/** Host rule for getting a seat: only while it is (nearly) stopped. */
export const canBoard = (rv: { speed: number }) => Math.abs(rv.speed) <= RV_ENTER_MAX_SPEED;

// ---- Walk-in Rover (ticket RV3): the crew stand and walk INSIDE the real van while it drives. Their spot is kept in
// car-local metres (Player.aboard), so they ride along with it on every screen; rv_interior.glb is drawn in the van at
// scale 1 (same origin and footprint as rv.glb).

/** Walkable cabin, car-local (the player's centre stays RADIUS inside it): the aisle (rv_interior keeps x -0.7..0.6
 *  clear, booth/sofa/bed start at 0.62) from the telly up to the cab seat backs, plus the doorway. */
export const RV_CABIN = { minX: -1.2, maxX: 0.62, minZ: -3.3, maxZ: 2.4 };
/** The inner shell (host clamp; the client walks the tighter RV_CABIN with the furniture). */
export const RV_SHELL = { minX: -1.22, maxX: 1.22, minZ: -3.92, maxZ: 3.42 };
/** Door side, car-local: kitchen counter, brew station, fridge and cabinet behind the doorway, the shoe cubby in front of
 *  it (rv_interior.py: counters end at x -0.71). */
export const RV_CABIN_SOLIDS: readonly Collider[] = [
  { kind: "box", minX: -1.3, maxX: -0.7, minZ: -3.4, maxZ: 0.88 },
  { kind: "box", minX: -1.3, maxX: -0.86, minZ: 1.85, maxZ: 2.45 },
];
/** Just inside the side door, and the way you face stepping in (towards +x, the far wall). */
export const RV_IN = { x: -0.75, z: 1.35, ry: Math.PI / 2 };
/** Standing up from the driver's seat: in the aisle behind it, facing the back. */
export const RV_BEHIND_WHEEL = { x: 0.1, z: 1.95, ry: Math.PI };
/** Where you stand to use the brew station (rv_interior.py brew_station at x -0.97 on the door-side counter). */
export const RV_BREW = { x: -0.25, z: 0.1 };
export const RV_BREW_R = 1.0;
/** Reach (m) of a home lab's brewing gear (H1/H2). */
export const BREW_R = 1.6;
/** Reach (m) for the cabin's E spots. */
const REACH = 0.9;
const DRIVE_AT = { x: 0.15, z: 1.95 }, SIT_AT = { x: -0.45, z: 1.95 };

/** What E does inside the Rover at car-local (x, z). */
export function cabinAction(x: number, z: number): "exit" | "drive" | "sit" | null {
  const d = (p: { x: number; z: number }) => Math.hypot(x - p.x, z - p.z);
  const door = d(RV_IN), drive = d(DRIVE_AT), sit = d(SIT_AT), best = Math.min(door, drive, sit);
  if (best > REACH) return null;
  return best === door ? "exit" : best === drive ? "drive" : "sit";
}
/** Close enough to the wheel to take it (F works from anywhere at the front). */
export const canReachWheel = (x: number, z: number) => Math.hypot(x - DRIVE_AT.x, z - DRIVE_AT.z) <= REACH + 0.1;
/** Jumping out faster than this (m/s) is a tumble. */
export const RV_TUMBLE_SPEED = 4;
