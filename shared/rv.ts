// The Lucky Rover: the crew's free RV (DECISIONS 0006/0008, ticket R1). Layout in car-local metres measured
// from public/models/rv/rv.glb + rv_interior.glb (x = the van's left, z = forward, floor at RV_FLOOR), and the
// door rules both the host (boarding) and clients (walk in / out / take the wheel) use.

export const RV_ID = "rv";
export const RV_COLOR = "#ffd23f";
/** Teleport-safe: no walking in, or boarding from outside, while it moves faster than this (m/s). */
export const RV_ENTER_MAX_SPEED = 2;
/** Passengers standing in the aisle on top of the 4 seats. */
export const RV_STANDING = 2;
/** An empty Rover with no crew member within RV_LOST_RANGE for this long goes home to the trailer park. */
export const RV_RESPAWN_MS = 60_000;
export const RV_LOST_RANGE = 400;
/** Interior floor height (avatars inside stand on it). */
export const RV_FLOOR = 0.62;
/** rv_interior spawn_1..8, front pair first. */
export const RV_SPAWNS: readonly (readonly [number, number])[] = [[-0.3, 1.35], [0.2, 1.35], [-0.3, 0.35], [0.2, 0.35], [-0.3, -0.65], [0.2, -0.65], [-0.3, -1.65], [0.2, -1.65]];
/** The sofa (seat_2): where you sit on the 3D main menu. */
export const RV_SOFA = { x: 0.8, y: 1.08, z: 1.72 };
/** The side door is on the van's right (-x), hinged at its front edge. */
export const RV_DOOR = { x: -1.3, z: 1.35 };
const OUTSIDE = { x: -2.2, z: 1.35 }; // under the awning
const INSIDE = { x: -0.75, z: 1.35 };
/** Walkable inside: the aisle from the back wall up between the front seats, plus the doorway step. */
const AISLE = { minX: -0.6, maxX: 0.5, minZ: -3.3, maxZ: 2.6 };
const DOORWAY = { minX: -1.2, maxX: -0.6, minZ: 1.0, maxZ: 1.7 };
const CAB_Z = 1.9;

export interface RvPose { x: number; z: number; ry: number }

export function toWorld(rv: RvPose, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(rv.ry), s = Math.sin(rv.ry);
  return { x: rv.x + lx * c + lz * s, z: rv.z - lx * s + lz * c };
}

export function toLocal(rv: RvPose, x: number, z: number): { x: number; z: number } {
  const c = Math.cos(rv.ry), s = Math.sin(rv.ry), dx = x - rv.x, dz = z - rv.z;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

const inBox = (b: typeof AISLE, x: number, z: number) => x >= b.minX - 1e-3 && x <= b.maxX + 1e-3 && z >= b.minZ - 1e-3 && z <= b.maxZ + 1e-3;

/** Standing inside the Rover (aisle or doorway step). */
export function insideRv(rv: RvPose, x: number, z: number): boolean {
  const l = toLocal(rv, x, z);
  return inBox(AISLE, l.x, l.z) || inBox(DOORWAY, l.x, l.z);
}

/** Keep someone walking inside within the aisle and the doorway step. */
export function clampInside(rv: RvPose, x: number, z: number): { x: number; z: number } {
  const l = toLocal(rv, x, z);
  const b = l.z >= DOORWAY.minZ && l.z <= DOORWAY.maxZ && l.x < AISLE.minX ? { ...AISLE, minX: DOORWAY.minX } : AISLE;
  return toWorld(rv, Math.min(b.maxX, Math.max(b.minX, l.x)), Math.min(b.maxZ, Math.max(b.minZ, l.z)));
}

/** Lobby: crew member `slot` stands at spawn_(slot+1). */
const LOBBY_ORDER = [0, 3, 4, 7, 1, 2, 5, 6]; // staggered, so neighbours don't overlap
export function lobbySpot(rv: RvPose, slot: number): { x: number; z: number } {
  const [lx, lz] = RV_SPAWNS[LOBBY_ORDER[((slot % 8) + 8) % 8]];
  return toWorld(rv, lx, lz);
}

/** Just outside the side door, under the awning (late joiners, walking out). */
export const besideDoor = (rv: RvPose) => toWorld(rv, OUTSIDE.x, OUTSIDE.z);
/** Just inside the side door (walking in). */
export const insideDoor = (rv: RvPose) => toWorld(rv, INSIDE.x, INSIDE.z);

/** What E does here: walk in at the door, walk out from inside it, take the wheel from the cab. Nothing while it moves. */
export function doorAction(rv: RvPose & { speed: number }, x: number, z: number): "enter" | "exit" | "drive" | null {
  if (Math.abs(rv.speed) > RV_ENTER_MAX_SPEED) return null;
  const l = toLocal(rv, x, z);
  if (insideRv(rv, x, z)) {
    if (Math.hypot(l.x - INSIDE.x, l.z - INSIDE.z) <= 0.9) return "exit";
    return l.z >= CAB_Z ? "drive" : null;
  }
  return Math.hypot(l.x - OUTSIDE.x, l.z - OUTSIDE.z) <= 1.4 ? "enter" : null;
}

/** Host rule for getting a seat: anyone already inside may; from outside only while it is (nearly) stopped. */
export const canBoard = (rv: RvPose & { speed: number }, x: number, z: number) => insideRv(rv, x, z) || Math.abs(rv.speed) <= RV_ENTER_MAX_SPEED;
