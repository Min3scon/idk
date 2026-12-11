// Outdoor third-person camera vs town buildings: the camera stops in front of the first wall between the player and
// where the camera wants to be. Buildings are the town collider grid's boxes, given their building's height. Props
// that stick out at lens height (lamp heads, street-sign blades, tree canopies, rocks, umbrellas) are upright
// cylinders over a height band, built once from TOWN_PROPS (RV3, Q3 bug 5). Overheads (the petrol station canopy,
// awnings, porch and pitched roofs, balconies, the casino canopy...) are boxes hit from below, the side or above, and
// the boom dips under one you stand under instead of rising through it (overheadDip, Z16).
import { ROADS, TOWN_BUILDINGS, TOWN_COLLIDERS, TOWN_PROPS, townCollidersNear } from "../../shared/town";
import type { Collider } from "../../shared/colliders";
import { FLOOR } from "../../shared/layout";
import { DEALER } from "../../shared/dealership";
import { kitBuilding, type KitPiece, type KitPut } from "./town-kit";

export interface V3 { x: number; y: number; z: number }

const PAD = 0.45; // keep the near plane (0.3 m, corners ~0.4 m out) off the wall
const heights = new WeakMap<Collider, number>();
{
  const byFoot = new Map<string, number>();
  // flat kit roofs have a 1.07 m parapet round them (town-kit.ts); pitched roofs are overheads below
  for (const b of TOWN_BUILDINGS) byFoot.set(`${b.x - b.w / 2}|${b.x + b.w / 2}|${b.z - b.d / 2}|${b.z + b.d / 2}`, b.h + (/^(house|mansion|shack|chapel|trailer|stadium)$/.test(b.style) ? 0 : 1.07));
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
function bucket(grid: Map<number, number[]>, i: number, x0: number, x1: number, z0: number, z1: number) {
  for (let gx = Math.floor(x0 / OB_CELL); gx <= Math.floor(x1 / OB_CELL); gx++)
    for (let gz = Math.floor(z0 / OB_CELL); gz <= Math.floor(z1 / OB_CELL); gz++) {
      const k = obKey(gx, gz);
      let l = grid.get(k);
      if (!l) grid.set(k, (l = []));
      l.push(i);
    }
}
function addCyl(x: number, z: number, r: number, y0: number, y1: number) {
  bucket(obGrid, OB.length, x - r, x + r, z - r, z + r);
  OB.push(x, z, r, y0, y1);
}

/** Overheads: boxes [x0, x1, y0, y1, z0, z1], bucketed like OB (padded by SLAB_PAD). */
const SL: number[] = [], slGrid = new Map<number, number[]>();
const SLAB_PAD = 0.35; // under a canopy the lens looks ahead, not up: less than PAD keeps the near plane clear
/** Register an overhead: the local box (x lx0..lx1, y y0..y1, z lz0..lz1) turned ry about Y and moved to (x, z). */
export function addOverhead(x: number, z: number, ry: number, lx0: number, lx1: number, y0: number, y1: number, lz0: number, lz1: number) {
  const c = Math.cos(ry), s = Math.sin(ry);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let k = 0; k < 4; k++) {
    const lx = k & 1 ? lx1 : lx0, lz = k & 2 ? lz1 : lz0, wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
    x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
  }
  bucket(slGrid, SL.length, x0 - SLAB_PAD, x1 + SLAB_PAD, z0 - SLAB_PAD, z1 + SLAB_PAD);
  SL.push(x0, x1, y0, y1, z0, z1);
}
// Piece-local overhead boxes [x0, x1, y0, y1, z0, z1] (+z out of the wall), from assets-src/building/kit.py
const KIT_OVER: Partial<Record<KitPiece, readonly number[]>> = {
  canopy: [-11.6, 11.6, 4.97, 5.8, -7.6, 7.6],
  awning: [-1.5, 1.5, 2.22, 2.98, 0, 1.35],
  porch: [-1.8, 1.8, 2.5, 3, 0, 1.85],
  balcony: [-1.2, 1.2, 0, 1.03, 0, 0.97],
  fire_escape: [-1.3, 1.3, 0, 1.03, 0, 1.04],
  portico: [-0.51, 0.51, 0, 1.3, -0.02, 1.02],
  // pitched roofs (ridge along x) as two steps: the whole span to half height, the middle half to the ridge
  gable: [-0.57, 0.57, -0.12, 0.5, -0.57, 0.57, -0.57, 0.57, 0.5, 1.03, -0.28, 0.28],
  hip: [-0.57, 0.57, -0.1, 0.5, -0.57, 0.57, -0.4, 0.4, 0.5, 1.03, -0.28, 0.28],
  steeple: [-1.65, 1.65, 0, 8.05, -1.65, 1.65, -1.15, 1.15, 8, 13.7, -1.15, 1.15],
  chimney: [-0.48, 0.48, 0, 3.4, -0.48, 0.48],
};
{
  // every town building's kit, recorded instead of drawn (the same calls src/world/town.ts makes)
  const rec: KitPut = (p, _t, x, y, z, ry, sx, sy, sz) => {
    const o = KIT_OVER[p];
    if (o) for (let i = 0; i < o.length; i += 6) addOverhead(x, z, ry, o[i] * sx, o[i + 1] * sx, y + o[i + 2] * sy, y + o[i + 3] * sy, o[i + 4] * sz, o[i + 5] * sz);
    else if (p === "column") addCyl(x, z, 0.38 * sx, 0, 5.2 * sy);
  };
  const none = { add() {}, boxMM() {}, quad() {} } as unknown as Parameters<typeof kitBuilding>[1];
  for (const b of TOWN_BUILDINGS) kitBuilding(rec, none, none, none, b, 0);
  // The House's canopy over its doors (town-exterior.ts) and the dealership's door awning (dealership.ts)
  addOverhead(0, 0, 0, -7.7, 7.7, 4.65, 5.35, FLOOR.maxZ + 3.4, 33.12);
  addOverhead(DEALER.cx, DEALER.cz, DEALER.ry, -DEALER.door - 0.2, DEALER.door + 0.2, DEALER.H - 0.85, DEALER.H - 0.25, DEALER.D / 2 - 0.05, DEALER.D / 2 + 1.15);
}
{
  const add = addCyl;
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
      case "canopyPost": add(x, z, 0.3, 0, 5); break;
      case "column": add(x, z, 0.9 * s, 0, 9); break;
      case "pylon": add(x, z, 1.1 * s, 0, 12 * s); break;
      case "bandstand": add(x, z, 5.6, 3.9, 5.7); break; // the roof
      case "watertower": add(x, z, 5.3 * s, 14 * s, 22 * s); break;
      case "billboard": { // posts and the board (5..9.4 m) as a row of cylinders: any turn
        const c = Math.cos(p.ry), sn = Math.sin(p.ry);
        for (const o of [-4, 4]) add(x + o * c, z - o * sn, 0.15, 0, 5);
        for (const o of [-4, -2, 0, 2, 4]) add(x + o * c, z - o * sn, 1.1, 5, 9.4);
        break;
      }
      case "crane": // four legs, the boom out over the water
        for (const a of [-4, 4]) for (const b of [-5, 5]) add(x + a, z + b, 0.45, 0, 18);
        addOverhead(x, z, 0, -4.5, 4.5, 17.55, 19.8, -7, 23);
        break;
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

/** Segment entry time into an AABB (every face); Infinity if missed or `from` is inside. */
function enterAabb(fx: number, fy: number, fz: number, dx: number, dy: number, dz: number,
  x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): number {
  let tin = -Infinity, tout = Infinity;
  for (let ax = 0; ax < 3; ax++) {
    const f = ax === 0 ? fx : ax === 1 ? fy : fz, d = ax === 0 ? dx : ax === 1 ? dy : dz;
    const lo = ax === 0 ? x0 : ax === 1 ? y0 : z0, hi = ax === 0 ? x1 : ax === 1 ? y1 : z1;
    if (Math.abs(d) < 1e-9) { if (f < lo || f > hi) return Infinity; continue; }
    let a = (lo - f) / d, b = (hi - f) / d;
    if (a > b) { const t = a; a = b; b = t; }
    if (a > tin) tin = a;
    if (b < tout) tout = b;
  }
  return tin < 0 || tin > tout || tin > 1 ? Infinity : tin;
}

/** Entry into overhead SL[i..]; a head inside the padded box (jumping under an awning) still gets the bare box. */
function enterSlab(fx: number, fy: number, fz: number, dx: number, dy: number, dz: number, i: number): number {
  const x0 = SL[i], x1 = SL[i + 1], y0 = SL[i + 2], y1 = SL[i + 3], z0 = SL[i + 4], z1 = SL[i + 5], p = SLAB_PAD;
  const h = enterAabb(fx, fy, fz, dx, dy, dz, x0 - p, x1 + p, y0 - p, y1 + p, z0 - p, z1 + p);
  if (h !== Infinity || fx < x0 - p || fx > x1 + p || fy < y0 - p || fy > y1 + p || fz < z0 - p || fz > z1 + p) return h;
  return enterAabb(fx, fy, fz, dx, dy, dz, x0, x1, y0, y1, z0, z1);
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
      const s = slGrid.get(obKey(gx, gz));
      if (s) for (let k = 0; k < s.length; k++) {
        const h = enterSlab(fx, fy, fz, dx, dy, dz, s[k]);
        if (h < t) t = h;
      }
    }
  out.x = fx + dx * t; out.y = fy + dy * t; out.z = fz + dz * t;
  return t;
}

/**
 * How much of the boom's rise (desiredPos.y - fromTarget.y) to keep so it passes UNDER every overhead it goes in under
 * (a canopy, awning or balcony you stand under, or one the boom reaches under): 1 = all of it. The camera dips under
 * the petrol station canopy, GTA style, instead of rising through it; smooth as you walk or drive in and out, since
 * the cap follows where the boom leaves the overhead. Overheads met at their side or top are cameraCollide's. No allocation.
 */
export function overheadDip(fromTarget: V3, desiredPos: V3): number {
  const fx = fromTarget.x, fy = fromTarget.y, fz = fromTarget.z;
  const dx = desiredPos.x - fx, rise = desiredPos.y - fy, dz = desiredPos.z - fz;
  if (rise < 1e-3) return 1;
  let f = 1;
  const mx = fx + dx / 2, mz = fz + dz / 2, rr = Math.hypot(dx, dz) / 2;
  for (let gx = Math.floor((mx - rr) / OB_CELL); gx <= Math.floor((mx + rr) / OB_CELL); gx++)
    for (let gz = Math.floor((mz - rr) / OB_CELL); gz <= Math.floor((mz + rr) / OB_CELL); gz++) {
      const l = slGrid.get(obKey(gx, gz));
      if (l) for (let k = 0; k < l.length; k++) {
        const i = l[k], cap = SL[i + 2] - SLAB_PAD - 0.05;
        if (fy >= cap) continue; // the head is level with it or above it
        let tin = 0, tout = 1; // where the boom is over the padded footprint
        for (let ax = 0; ax < 2; ax++) {
          const o = ax ? fz : fx, d = ax ? dz : dx, lo = SL[i + ax * 4] - SLAB_PAD, hi = SL[i + ax * 4 + 1] + SLAB_PAD;
          if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) tin = 2; continue; }
          let a = (lo - o) / d, b = (hi - o) / d;
          if (a > b) { const t = a; a = b; b = t; }
          if (a > tin) tin = a;
          if (b < tout) tout = b;
        }
        if (tin > tout || fy + rise * f * tin > cap) continue; // misses it, or meets its side / goes over it
        f = Math.min(f, (cap - fy) / (rise * tout));
      }
    }
  return f;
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
