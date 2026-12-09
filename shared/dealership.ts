// Uncle Buckle's Definitely-Runs Motors: the car dealership on the DEALERSHIP plot (shared/town.ts).
// One layout, used by both the 3D model (src/world/dealership.ts) and the colliders below, so they never drift.
// Local frame: origin at the showroom centre, the glass front (with the open doorway) faces local +Z,
// and local → world is a rotation by DEALERSHIP.ry (same convention as player ry: front = (sin ry, cos ry)).

import type { Collider } from "./colliders";
import { DEALERSHIP } from "./town";

export interface DealerLayout {
  /** World centre of the showroom and its yaw. */
  cx: number; cz: number; ry: number;
  /** Showroom size along local X (width) and local Z (depth). Walls sit just inside this rectangle. */
  W: number; D: number;
  /** Wall thickness and height. */
  T: number; H: number;
  /** Half width of the open doorway in the middle of the front wall. */
  door: number;
  /** Local positions of the furniture. */
  turntable: { x: number; z: number; r: number };
  desk: { x: number; z: number; w: number; d: number };
  /** Salesperson stands behind the desk (local -Z side of it), facing +Z. */
  sales: { x: number; z: number };
  /** Waving tube guy (outside, by the front), on a blower box. */
  tube: { x: number; z: number };
  /** Bunting pole out front (the bunting runs from the front corners to it). */
  pole: { x: number; z: number };
  /** Coffee machine in a back corner. */
  coffee: { x: number; z: number };
}

const quarter = (ry: number) => Math.abs(Math.sin(ry)) > 0.7071; // turned ~90°: local X runs along world Z

/** Local (x, z) → world (x, z). */
export function dealerToWorld(L: Pick<DealerLayout, "cx" | "cz" | "ry">, lx: number, lz: number): { x: number; z: number } {
  const c = Math.cos(L.ry), s = Math.sin(L.ry);
  return { x: L.cx + lx * c + lz * s, z: L.cz - lx * s + lz * c };
}
/** World (x, z) → local (x, z). */
export function dealerToLocal(L: Pick<DealerLayout, "cx" | "cz" | "ry">, wx: number, wz: number): { x: number; z: number } {
  const c = Math.cos(L.ry), s = Math.sin(L.ry), dx = wx - L.cx, dz = wz - L.cz;
  return { x: dx * c - dz * s, z: dx * s + dz * c };
}

function layout(): DealerLayout {
  const S = DEALERSHIP.showroom;
  const cx = (S.minX + S.maxX) / 2, cz = (S.minZ + S.maxZ) / 2, ry = DEALERSHIP.ry;
  const sx = S.maxX - S.minX, sz = S.maxZ - S.minZ;
  const W = quarter(ry) ? sz : sx, D = quarter(ry) ? sx : sz;
  const T = 0.3, H = 3.4;
  const door = Math.min(1.8, W * 0.16);
  const r = Math.max(1.6, Math.min(3, D * 0.3, W * 0.2));
  const turntable = { x: -W * 0.17, z: -D * 0.04, r };
  const desk = { x: W / 2 - T - 2.1, z: -D / 2 + T + 2.3, w: 2.2, d: 0.9 };
  const sales = { x: desk.x, z: desk.z - 1.0 };
  const coffee = { x: -W / 2 + T + 0.6, z: -D / 2 + T + 0.6 };
  const base = { cx, cz, ry };
  // Tube guy + bunting pole: of a few spots out front, take the ones furthest from the parking slots and the doorway path.
  const cands = [
    { x: W / 2 - 1.0, z: D / 2 + 2.0 }, { x: -W / 2 + 1.0, z: D / 2 + 2.0 },
    { x: W / 2 + 1.6, z: D / 2 - 0.8 }, { x: -W / 2 - 1.6, z: D / 2 - 0.8 },
    { x: W / 2 + 1.6, z: 0 }, { x: -W / 2 - 1.6, z: 0 },
  ];
  const lot = DEALERSHIP.lot.map((p) => dealerToLocal(base, p.x, p.z));
  const score = (c: { x: number; z: number }) => {
    let d = Infinity;
    for (const p of lot) d = Math.min(d, Math.hypot(c.x - p.x, c.z - p.z) - 3.2); // slots are ~6 m long: keep clear
    if (Math.abs(c.x) < door + 1.5 && c.z > D / 2) d = Math.min(d, Math.abs(c.x) - door - 1.5);
    return d;
  };
  const ranked = cands.map((c) => ({ c, s: score(c) })).sort((a, b) => b.s - a.s);
  const tube = ranked[0].c;
  // pole: the best remaining front spot on the other side, so the bunting spans the façade
  const pole = (ranked.find((e) => Math.sign(e.c.x) !== Math.sign(tube.x) && e.c.z > 0) ?? ranked[1]).c;
  return { ...base, W, D, T, H, door, turntable, desk, sales, tube, pole, coffee };
}

export const DEALER: DealerLayout = layout();

const box = (minX: number, maxX: number, minZ: number, maxZ: number): Collider => ({ kind: "box", minX, maxX, minZ, maxZ });

/** A local-space box as world colliders: exact for 90° turns, a chain of circles otherwise. */
function localBox(out: Collider[], x0: number, x1: number, z0: number, z1: number) {
  const q = Math.round(DEALER.ry / (Math.PI / 2));
  if (Math.abs(DEALER.ry - q * (Math.PI / 2)) < 1e-3) {
    const a = dealerToWorld(DEALER, x0, z0), b = dealerToWorld(DEALER, x1, z1);
    out.push(box(Math.min(a.x, b.x), Math.max(a.x, b.x), Math.min(a.z, b.z), Math.max(a.z, b.z)));
    return;
  }
  const along = x1 - x0 >= z1 - z0, len = along ? x1 - x0 : z1 - z0, r = (along ? z1 - z0 : x1 - x0) / 2;
  const n = Math.max(1, Math.ceil(len / Math.max(0.2, r)));
  for (let i = 0; i <= n; i++) {
    const f = i / n, lx = along ? x0 + (x1 - x0) * f : (x0 + x1) / 2, lz = along ? (z0 + z1) / 2 : z0 + (z1 - z0) * f;
    const p = dealerToWorld(DEALER, lx, lz);
    out.push({ kind: "circle", x: p.x, z: p.z, r: Math.max(r, 0.15) });
  }
}
function localCircle(out: Collider[], x: number, z: number, r: number) {
  const p = dealerToWorld(DEALER, x, z);
  out.push({ kind: "circle", x: p.x, z: p.z, r });
}

function build(): Collider[] {
  const out: Collider[] = [];
  const { W, D, T, door, turntable: tt, desk, sales, tube, pole, coffee } = DEALER;
  const hw = W / 2, hd = D / 2;
  // walls (inside the showroom rectangle): back, sides, and the glass front with the doorway gap in the middle
  localBox(out, -hw, hw, -hd, -hd + T);
  localBox(out, -hw, -hw + T, -hd, hd);
  localBox(out, hw - T, hw, -hd, hd);
  localBox(out, -hw, -door, hd - T, hd);
  localBox(out, door, hw, hd - T, hd);
  // turntable (the display car sits on it), desk + salesperson, coffee machine
  localCircle(out, tt.x, tt.z, tt.r + 0.1);
  localBox(out, desk.x - desk.w / 2 - 0.05, desk.x + desk.w / 2 + 0.05, sales.z - 0.45, desk.z + desk.d / 2 + 0.05);
  localBox(out, coffee.x - 0.4, coffee.x + 0.4, coffee.z - 0.4, coffee.z + 0.4);
  // tube guy's blower box and the bunting pole
  localCircle(out, tube.x, tube.z, 0.65);
  localCircle(out, pole.x, pole.z, 0.2);
  return out;
}

/** Everything solid at the dealership, in world units. The parking slots and the doorway stay walkable/drivable. */
export const DEALERSHIP_COLLIDERS: Collider[] = build();
