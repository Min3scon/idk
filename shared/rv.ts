// The Lucky Rover: the crew's free RV (DECISIONS 0006/0008/0009, tickets R1/R2). Layout in car-local metres measured
// from public/models/rv/rv.glb + rv_interior.glb (x = the van's left, z = forward, floor at RV_FLOOR), the door
// rules both the host and clients use, and the Rover's room: its inside is its own realm far from town, built
// from rv_interior scaled up RV_SCALE (bigger on the inside; the crew stays the same size).
import type { Collider } from "./colliders";

export const RV_ID = "rv";
export const RV_COLOR = "#ffd23f";
/** Teleport-safe: no stepping in or out, or boarding, while it moves faster than this (m/s). */
export const RV_ENTER_MAX_SPEED = 2;
/** Passengers standing in the aisle on top of the 4 seats. */
export const RV_STANDING = 2;
/** An empty Rover with no crew member within RV_LOST_RANGE (or in its room) for this long goes home. */
export const RV_RESPAWN_MS = 60_000;
export const RV_LOST_RANGE = 400;
/** Interior floor height in the van (standing passengers stand on it). */
export const RV_FLOOR = 0.62;
/** The side door is on the van's right (-x), hinged at its front edge. */
export const RV_DOOR = { x: -1.3, z: 1.35 };
const OUTSIDE = { x: -2.2, z: 1.35 }; // under the awning
const DRIVER_DOOR = { x: 2.0, z: 2.75 }; // seat_driver is on the van's left
const INSIDE = { x: -0.3, z: 1.35 }; // in the aisle, clear of the counter end: W walks straight down it (QA Q1 bug 1)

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

/** Just outside the side door, under the awning (late joiners, stepping out). */
export const besideDoor = (rv: RvPose) => toWorld(rv, OUTSIDE.x, OUTSIDE.z);
/** Where you stand to take the wheel. */
export const driverDoor = (rv: RvPose) => toWorld(rv, DRIVER_DOOR.x, DRIVER_DOOR.z);

/** What E does beside the parked Rover: go inside at the side door, take the wheel at the driver's door. */
export function doorAction(rv: RvPose & { speed: number }, x: number, z: number): "enter" | "drive" | null {
  if (Math.abs(rv.speed) > RV_ENTER_MAX_SPEED) return null;
  const l = toLocal(rv, x, z);
  if (Math.hypot(l.x - OUTSIDE.x, l.z - OUTSIDE.z) <= 1.4) return "enter";
  return Math.hypot(l.x - DRIVER_DOOR.x, l.z - DRIVER_DOOR.z) <= 1.4 ? "drive" : null;
}

/** Host rule for getting a seat: only while it is (nearly) stopped. */
export const canBoard = (rv: { speed: number }) => Math.abs(rv.speed) <= RV_ENTER_MAX_SPEED;

// ---- The Rover's room (a realm like ticket 15's interiors: far from town, facing +z, floor at y = 0) ----

/** Bigger on the inside: rv_interior is drawn this much larger, the crew at their usual size. */
export const RV_SCALE = 1.35;
const S = RV_SCALE, RX = 3800, RZ = 3800;
const at = (lx: number, lz: number) => ({ x: RX + lx * S, z: RZ + lz * S });
/** Centre of the room (the van's origin), its inside door spot and the way you face coming in. */
export const RV_REALM = { x: RX, z: RZ, door: at(INSIDE.x, INSIDE.z), doorRy: Math.PI / 2 };
/** Walkable: the aisle (rv_interior keeps x -0.7..0.6 clear, booth/sofa/bed start at 0.62) from the telly up to the
 *  cab seat backs, plus the doorway (host clamp). */
export const RV_ROOM = { minX: RX - 1.2 * S, maxX: RX + 0.4 * S, minZ: RZ - 3.3 * S, maxZ: RZ + 2.4 * S };
/** Door side (client collision): kitchen counter, brew station, fridge and cabinet behind the doorway, the shoe
 *  cubby in front of it (rv_interior.py: counters end at x -0.71). */
export const RV_ROOM_SOLIDS: readonly Collider[] = [
  { kind: "box", minX: RX - 1.3 * S, maxX: RX - 0.7 * S, minZ: RZ - 3.4 * S, maxZ: RZ + 0.88 * S },
  { kind: "box", minX: RX - 1.3 * S, maxX: RX - 0.86 * S, minZ: RZ + 1.85 * S, maxZ: RZ + 2.45 * S },
];
/** Where you stand to use the brew station (rv_interior.py brew_station at x -0.97 on the door-side counter). */
export const RV_BREW = at(-0.45, 0.1);
export const BREW_R = 1.6;
export const inRvRoom = (x: number, z: number) => x >= RV_ROOM.minX - 0.5 && x <= RV_ROOM.maxX + 0.5 && z >= RV_ROOM.minZ - 0.5 && z <= RV_ROOM.maxZ + 0.5;
/** Standing at the inside of the side door (E steps out). */
export const realmDoor = (x: number, z: number) => Math.hypot(x - RV_REALM.door.x, z - RV_REALM.door.z) <= 1.2;
