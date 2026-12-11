// Outdoor third-person camera vs town buildings: the camera stops in front of the first wall between the player and
// where the camera wants to be. Buildings are the town collider grid's boxes, given their building's height. Props
// that stick out at lens height (lamp heads, street-sign blades, tree canopies, rocks, umbrellas) are upright
// cylinders over a height band, built once from TOWN_PROPS (RV3, Q3 bug 5).
import { ROADS, TOWN_BUILDINGS, TOWN_COLLIDERS, TOWN_PROPS, townCollidersNear } from "../../shared/town";
import type { Collider } from "../../shared/colliders";
import { FLOOR } from "../../shared/layout";

export interface V3 { x: number; y: number; z: number }

const PAD = 0.45; // keep the near plane (0.3 m, corners ~0.4 m out) off the wall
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

/** Prop obstacles: [x, z, r, y0, y1] per cylinder, bucketed in a 16 m grid (a cylinder sits in every cell it overlaps). */
const OB: number[] = [];
const OB_CELL = 16, obGrid = new Map<number, number[]>();
const obKey = (gx: number, gz: number) => (gx + 4096) * 8192 + gz + 4096;
{
  const add = (x: number, z: number, r: number, y0: number, y1: number) => {
    const i = OB.length;
    OB.push(x, z, r, y0, y1);
    for (let gx = Math.floor((x - r) / OB_CELL); gx <= Math.floor((x + r) / OB_CELL); gx++)
      for (let gz = Math.floor((z - r) / OB_CELL); gz <= Math.floor((z + r) / OB_CELL); gz++) {
        const k = obKey(gx, gz);
        let l = obGrid.get(k);
        if (!l) obGrid.set(k, (l = []));
        l.push(i);
      }
  };
  for (const p of TOWN_PROPS) {
    const { x, z, s } = p;
    switch (p.kind) {
      case "lamp": { // the head hangs 1.5 m out towards the nearest road (src/world/town.ts)
        let sx = 0, sz = 0, best = Infinity;
        for (const r of ROADS) {
          const dx = r.bx - r.ax, dz = r.bz - r.az, l2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / l2));
          const px = r.ax + dx * t - x, pz = r.az + dz * t - z, dd = Math.hypot(px, pz);
          if (dd < best) { best = dd; sx = px / dd; sz = pz / dd; }
        }
        add(x, z, 0.12, 0, 5.3);
        add(x + sx * 0.8, z + sz * 0.8, 0.75, 4.95, 5.35);
        add(x + sx * 1.5, z + sz * 1.5, 0.4, 4.7, 5.35);
        break;
      }
      case "sign": add(x, z, 0.75, 2.2, 3.4); break; // street-name blades on a pole
      case "tree": add(x + 0.2 * s, z + 0.1 * s, 1.9 * s, 1.8 * s, 5 * s); break;
      case "pine": add(x, z, 1.5 * s, 1.3 * s, 5 * s); break;
      case "palm": add(x + Math.sin(p.ry) * s, z + Math.cos(p.ry) * s, 2.2 * s, 4.4 * s, 5.9 * s); break;
      case "rock": add(x, z, 1.2 * s, 0, 1.4 * s); break;
      case "umbrella": add(x, z, 1.4, 2.1, 2.7); break;
      default: break;
    }
  }
  // The House's neon arch over the red carpet (house-floor.ts: a half ring of radius ~4 round x 0, in the x-y plane
  // at z FLOOR.maxZ + 9), as 12 pieces: the lens stops in front of it after a respawn at the door (ST1 q-21)
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI, a1 = ((i + 1) / 12) * Math.PI, R = 3.95;
    const x0 = Math.cos(a0) * R, x1 = Math.cos(a1) * R, y0 = Math.sin(a0) * R, y1 = Math.sin(a1) * R;
    add((x0 + x1) / 2, FLOOR.maxZ + 9, Math.abs(x1 - x0) / 2 + 0.2, Math.min(y0, y1) - 0.2, Math.max(y0, y1) + 0.2);
  }
}

/** Segment entry time into an upright cylinder (centre cx, cz, radius r, y0..y1): its side or a cap. Infinity if missed
 *  or `from` is inside it. */
function enterCyl(fx: number, fy: number, fz: number, dx: number, dy: number, dz: number, cx: number, cz: number, r: number, y0: number, y1: number): number {
  const ox = fx - cx, oz = fz - cz, a = dx * dx + dz * dz, b = ox * dx + oz * dz, cc = ox * ox + oz * oz - r * r;
  if (cc <= 0 && fy >= y0 && fy <= y1) return Infinity;
  let t = Infinity;
  if (cc > 0 && b < 0 && a > 1e-9) {
    const disc = b * b - a * cc;
    if (disc >= 0) { const h = (-b - Math.sqrt(disc)) / a, y = fy + dy * h; if (h <= 1 && y >= y0 && y <= y1) t = h; }
  }
  if (Math.abs(dy) > 1e-9) {
    let h = (y0 - fy) / dy, px = ox + dx * h, pz = oz + dz * h;
    if (h > 0 && h < t && h <= 1 && px * px + pz * pz <= r * r) t = h;
    h = (y1 - fy) / dy; px = ox + dx * h; pz = oz + dz * h;
    if (h > 0 && h < t && h <= 1 && px * px + pz * pz <= r * r) t = h;
  }
  return t;
}

/** Entry into a box; a head already inside the padded box (hugging the wall) still gets the bare wall, never sees through it. */
function enterBox(fx: number, fy: number, fz: number, dx: number, dy: number, dz: number, x0: number, x1: number, top: number, z0: number, z1: number, pad = PAD): number {
  const h = enter(fx, fy, fz, dx, dy, dz, x0 - pad, x1 + pad, top + pad, z0 - pad, z1 + pad);
  if (h !== Infinity || fx < x0 - pad || fx > x1 + pad || fz < z0 - pad || fz > z1 + pad || fy > top + pad) return h;
  return enter(fx, fy, fz, dx, dy, dz, x0, x1, top, z0, z1);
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
    const h = enterBox(fx, fy, fz, dx, dy, dz, c.minX, c.maxX, heights.get(c) ?? 2.5, c.minZ, c.maxZ);
    if (h < t) t = h;
  }
  const mx = fx + dx / 2, mz = fz + dz / 2, rr = Math.hypot(dx, dz) / 2 + 2.5;
  for (let gx = Math.floor((mx - rr) / OB_CELL); gx <= Math.floor((mx + rr) / OB_CELL); gx++)
    for (let gz = Math.floor((mz - rr) / OB_CELL); gz <= Math.floor((mz + rr) / OB_CELL); gz++) {
      const l = obGrid.get(obKey(gx, gz));
      if (l) for (let k = 0; k < l.length; k++) {
        const i = l[k], h = enterCyl(fx, fy, fz, dx, dy, dz, OB[i], OB[i + 1], OB[i + 2] + PAD, OB[i + 3] - 0.15, OB[i + 4] + PAD); // a short pad below: heads under a canopy
        if (h < t) t = h;
      }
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

/** Same as cameraCollide against a fixed list of boxes `top` high (a building interior's walls). No allocation.
 *  pad: how far the lens stays off them (smaller in the Rover's tight aisle). */
export function collideBoxes(fromTarget: V3, desiredPos: V3, out: V3, boxes: readonly { minX: number; maxX: number; minZ: number; maxZ: number }[], top: number, pad = PAD): number {
  const fx = fromTarget.x, fy = fromTarget.y, fz = fromTarget.z;
  const dx = desiredPos.x - fx, dy = desiredPos.y - fy, dz = desiredPos.z - fz;
  let t = 1;
  for (let i = 0; i < boxes.length; i++) {
    const c = boxes[i];
    const h = enterBox(fx, fy, fz, dx, dy, dz, c.minX, c.maxX, top - pad, c.minZ, c.maxZ, pad);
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
