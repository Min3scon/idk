// Outdoor third-person camera vs town buildings: the camera stops in front of the first wall between the player and
// where the camera wants to be. Buildings are the town collider grid's boxes, given their building's height.
import { TOWN_BUILDINGS, TOWN_COLLIDERS, townCollidersNear } from "../../shared/town";
import type { Collider } from "../../shared/colliders";

export interface V3 { x: number; y: number; z: number }

const PAD = 0.3; // keep the near plane off the wall
const heights = new WeakMap<Collider, number>();
{
  const byFoot = new Map<string, number>();
  for (const b of TOWN_BUILDINGS) byFoot.set(`${b.x - b.w / 2}|${b.x + b.w / 2}|${b.z - b.d / 2}|${b.z + b.d / 2}`, b.h);
  for (const c of TOWN_COLLIDERS) if (c.kind === "box") {
    const h = byFoot.get(`${c.minX}|${c.maxX}|${c.minZ}|${c.maxZ}`);
    // shortcut: boxes that are not buildings (casino/arena walls, containers, dumpsters) get a guessed height by size
    heights.set(c, h ?? c.h ?? (Math.max(c.maxX - c.minX, c.maxZ - c.minZ) > 8 ? 12 : 2.5));
  }
}

/** Segment (from + t*d, t in 0..1) entry time into an AABB with y in [-inf, top]; Infinity if missed or `from` is inside. */
function enter(fx: number, fy: number, fz: number, dx: number, dy: number, dz: number,
  x0: number, x1: number, top: number, z0: number, z1: number): number {
  let tin = 0, tout = 1, inside = true;
  // x slab
  if (Math.abs(dx) < 1e-9) { if (fx < x0 || fx > x1) return Infinity; }
  else { let a = (x0 - fx) / dx, b = (x1 - fx) / dx; if (a > b) { const t = a; a = b; b = t; } if (a > 0) inside = false; tin = Math.max(tin, a); tout = Math.min(tout, b); }
  if (Math.abs(dz) < 1e-9) { if (fz < z0 || fz > z1) return Infinity; }
  else { let a = (z0 - fz) / dz, b = (z1 - fz) / dz; if (a > b) { const t = a; a = b; b = t; } if (a > 0) inside = false; tin = Math.max(tin, a); tout = Math.min(tout, b); }
  // y: only a top
  if (Math.abs(dy) < 1e-9) { if (fy > top) return Infinity; }
  else { const a = (top - fy) / dy; if (dy > 0) tout = Math.min(tout, a); else { if (a > 0) inside = false; tin = Math.max(tin, a); } }
  if (inside || tin > tout) return Infinity;
  return tin;
}

/**
 * Pull the camera in front of the first building between `fromTarget` (the player's head) and `desiredPos`.
 * Writes the result into `out` and returns the fraction of the boom kept (1 = nothing in the way). No allocation.
 */
export function cameraCollide(fromTarget: V3, desiredPos: V3, out: V3): number {
  const fx = fromTarget.x, fy = fromTarget.y, fz = fromTarget.z;
  const dx = desiredPos.x - fx, dy = desiredPos.y - fy, dz = desiredPos.z - fz;
  let t = 1;
  const near = townCollidersNear(fx + dx / 2, fz + dz / 2, Math.hypot(dx, dz) / 2 + PAD);
  for (let i = 0; i < near.length; i++) {
    const c = near[i];
    if (c.kind !== "box") continue;
    const h = enter(fx, fy, fz, dx, dy, dz, c.minX - PAD, c.maxX + PAD, (heights.get(c) ?? 2.5) + PAD, c.minZ - PAD, c.maxZ + PAD);
    if (h < t) t = h;
  }
  out.x = fx + dx * t; out.y = fy + dy * t; out.z = fz + dz * t;
  return t;
}

/** Smooths the kept fraction over frames: pulls in fast (no seeing through walls), eases back out slowly. */
export function camPullSmoother(inRate = 90, outRate = 4) {
  let cur = 1;
  return (want: number, dt: number) => {
    cur = want + (cur - want) * Math.exp(-(want < cur ? inRate : outRate) * dt);
    return cur;
  };
}

/** Same as cameraCollide against a fixed list of boxes `top` high (a building interior's walls). No allocation. */
export function collideBoxes(fromTarget: V3, desiredPos: V3, out: V3, boxes: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[], top: number): number {
  const fx = fromTarget.x, fy = fromTarget.y, fz = fromTarget.z;
  const dx = desiredPos.x - fx, dy = desiredPos.y - fy, dz = desiredPos.z - fz;
  let t = 1;
  for (let i = 0; i < boxes.length; i++) {
    const c = boxes[i];
    const h = enter(fx, fy, fz, dx, dy, dz, c.minX - PAD, c.maxX + PAD, top, c.minZ - PAD, c.maxZ + PAD);
    if (h < t) t = h;
  }
  out.x = fx + dx * t; out.y = fy + dy * t; out.z = fz + dz * t;
  return t;
}

/** Same against upright cylinders `top` high (casino pillars, the Rover's body): the first one the boom enters. Ones the
 *  player stands in, or that the boom only passes over, don't count. Uses circles[0..n). No allocation. */
export function collideCircles(fromTarget: V3, desiredPos: V3, out: V3, circles: readonly { x: number; z: number; r: number }[], top: number, n = circles.length): number {
  const fx = fromTarget.x, fy = fromTarget.y, fz = fromTarget.z;
  const dx = desiredPos.x - fx, dy = desiredPos.y - fy, dz = desiredPos.z - fz, a = dx * dx + dz * dz;
  let t = 1;
  if (a > 1e-9) for (let i = 0; i < n; i++) {
    const c = circles[i], r = c.r + PAD, ox = fx - c.x, oz = fz - c.z, cc = ox * ox + oz * oz - r * r, b = ox * dx + oz * dz;
    if (cc <= 0 || b >= 0) continue; // inside it, or heading away
    const disc = b * b - a * cc;
    if (disc < 0) continue;
    const h = (-b - Math.sqrt(disc)) / a;
    if (h < t && fy + dy * h < top) t = h;
  }
  out.x = fx + dx * t; out.y = fy + dy * t; out.z = fz + dz * t;
  return t;
}
