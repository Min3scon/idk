// Weapons: the table and the pure rules (fire rate, ammo, reload, damage, line of fire) shared by the
// host (validation) and the client (prediction, raycasts). No blood anywhere: hits are cartoon puffs.

import { townCollidersNear } from "../town";
import type { Collider } from "../colliders";
import { interiorFor, slotOf } from "../interiors";
import { DEALERSHIP_COLLIDERS } from "../dealership";

export const WEAPON_IDS = ["fists", "bat", "knife", "pistol", "smg", "shotgun", "rifle", "launcher"] as const;
export type WeaponId = (typeof WEAPON_IDS)[number];

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  melee: boolean;
  /** Hold to keep firing. */
  auto: boolean;
  /** Per pellet (shotgun) or per hit. Launcher: at the centre of the blast. */
  damage: number;
  /** ms between shots / swings. */
  interval: number;
  range: number;
  /** Cone half-angle in radians (hip fire doubles it). */
  spread: number;
  mag: number;
  reloadMs: number;
  pellets: number;
  /** Cash per round (gun shops, ticket 14). */
  ammoPrice: number;
  /** Explosion radius (launcher only). */
  blast: number;
}

const w = (id: WeaponId, name: string, o: Partial<WeaponSpec>): WeaponSpec => ({ id, name, melee: false, auto: false, damage: 10, interval: 500, range: 2, spread: 0, mag: 0, reloadMs: 0, pellets: 1, ammoPrice: 0, blast: 0, ...o });

/** Tuned so fights are short: a pistol downs in 4 body shots or 3 to the head. */
export const WEAPON: Record<WeaponId, WeaponSpec> = {
  fists: w("fists", "Fists", { melee: true, damage: 8, interval: 650, range: 1.9 }),
  bat: w("bat", "Bat", { melee: true, damage: 34, interval: 600, range: 2.4 }),
  knife: w("knife", "Knife", { melee: true, damage: 40, interval: 450, range: 2.0 }),
  pistol: w("pistol", "Pistol", { damage: 25, interval: 280, range: 60, spread: 0.012, mag: 12, reloadMs: 1100, ammoPrice: 2 }),
  smg: w("smg", "SMG", { auto: true, damage: 13, interval: 90, range: 40, spread: 0.04, mag: 30, reloadMs: 1500, ammoPrice: 1 }),
  shotgun: w("shotgun", "Shotgun", { damage: 11, pellets: 8, interval: 850, range: 22, spread: 0.085, mag: 6, reloadMs: 2000, ammoPrice: 4 }),
  rifle: w("rifle", "Rifle", { auto: true, damage: 28, interval: 140, range: 90, spread: 0.02, mag: 30, reloadMs: 1800, ammoPrice: 2 }),
  launcher: w("launcher", "Firework Launcher", { damage: 120, interval: 1200, range: 80, mag: 1, reloadMs: 2200, ammoPrice: 150, blast: 6 }),
};

export const isWeapon = (v: unknown): v is WeaponId => typeof v === "string" && (WEAPON_IDS as readonly string[]).includes(v);

export const MAX_HP = 100;
export const MAX_ARMOUR = 100;
export const HEADSHOT = 1.5;
/** A bean's head is its big top part: a ray this high at the target counts as a headshot. */
export const HEAD_Y = 1.15;
export const PLAYER_R = 0.45;
export const PLAYER_H = 1.75;
export const DOWNED_MS = 15_000;
export const REVIVE_MS = 3_000;
export const REVIVE_RANGE = 2.2;
export const REVIVE_HP = 35;
export const CAR_HP = 300;
/** Cars as a circle for hit tests. */
export const CAR_R = 2.2;
/** Spare magazines a new gun comes with. */
export const START_MAGS = 3;

/** One owned weapon: rounds in the magazine, rounds in reserve, reload end and the fire-rate clock. */
export interface Gun { mag: number; ammo: number; reloadUntil: number; clock: number }

export const newGun = (id: WeaponId): Gun => ({ mag: WEAPON[id].mag, ammo: WEAPON[id].mag * START_MAGS, reloadUntil: 0, clock: -Infinity });

export function settle(g: Gun, wp: WeaponSpec, now: number) {
  if (!g.reloadUntil || now < g.reloadUntil) return;
  const take = Math.min(wp.mag - g.mag, g.ammo);
  g.mag += take;
  g.ammo -= take;
  g.reloadUntil = 0;
}

/** Spend one shot if allowed. The rate check is a leaky bucket: a burst of 3 is forgiven (network bunching), a faster sustained rate is not. */
export function tryFire(g: Gun, wp: WeaponSpec, now: number): "ok" | "empty" | "reloading" | "rate" {
  settle(g, wp, now);
  if (g.reloadUntil) return "reloading";
  if (!wp.melee && g.mag <= 0) return "empty";
  const next = Math.max(g.clock, now - 2 * wp.interval) + wp.interval;
  if (next > now + wp.interval) return "rate";
  g.clock = next;
  if (!wp.melee) g.mag--;
  return "ok";
}

export function startReload(g: Gun, wp: WeaponSpec, now: number): boolean {
  settle(g, wp, now);
  if (wp.melee || g.reloadUntil || g.mag >= wp.mag || g.ammo <= 0) return false;
  g.reloadUntil = now + wp.reloadMs;
  return true;
}

/** Damage of one shot that landed: headshots x1.5, shotgun pellets add up, past 60% of range it falls to half. */
export function shotDamage(wp: WeaponSpec, part: "head" | "body", pellets: number, dist: number): number {
  const n = wp.pellets > 1 ? Math.max(1, Math.min(wp.pellets, Math.round(pellets) || 1)) : 1;
  const far = (dist - wp.range * 0.6) / (wp.range * 0.4);
  const falloff = far > 0 ? Math.max(0.5, 1 - 0.5 * far) : 1;
  return wp.damage * n * (part === "head" ? HEADSHOT : 1) * falloff;
}

/** Armour soaks damage first. */
export function applyDamage(hp: number, armour: number, dmg: number): { hp: number; armour: number } {
  const soak = Math.min(armour, dmg);
  return { hp: Math.max(0, hp - (dmg - soak)), armour: armour - soak };
}

// ---------------------------------------------------------------- 2D ray tests (town colliders are infinitely tall)

/** t along (dx, dz) where the ray enters a circle; -1 if it misses or starts inside. */
export function rayCircle(ox: number, oz: number, dx: number, dz: number, cx: number, cz: number, r: number): number {
  const fx = ox - cx, fz = oz - cz;
  const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c;
  if (a < 1e-12 || disc < 0 || c < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 ? t : -1;
}

function rayBox(ox: number, oz: number, dx: number, dz: number, c: Extract<Collider, { kind: "box" }>): number {
  let t0 = -Infinity, t1 = Infinity;
  for (const [o, d, lo, hi] of [[ox, dx, c.minX, c.maxX], [oz, dz, c.minZ, c.maxZ]]) {
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return -1; continue; }
    const a = (lo - o) / d, b = (hi - o) / d;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  // Starting inside (leaning on a wall, standing in a hedge) doesn't block your own shot.
  return t1 >= t0 && t0 >= 0 ? t0 : -1;
}

/** t along (dx, dz) of the first town collider the ray hits, or maxT. */
export function rayWall(ox: number, oz: number, dx: number, dz: number, maxT: number): number {
  const ex = ox + dx * maxT, ez = oz + dz * maxT;
  let best = maxT;
  for (const c of townCollidersNear((ox + ex) / 2, (oz + ez) / 2, Math.hypot(ex - ox, ez - oz) / 2 + 1)) {
    const t = c.kind === "box" ? rayBox(ox, oz, dx, dz, c) : rayCircle(ox, oz, dx, dz, c.x, c.z, c.r);
    if (t >= 0 && t < best) best = t;
  }
  return best;
}

function rayList(list: readonly Collider[], ox: number, oz: number, dx: number, dz: number, best: number): number {
  for (const c of list) {
    const t = c.kind === "box" ? rayBox(ox, oz, dx, dz, c) : rayCircle(ox, oz, dx, dz, c.x, c.z, c.r);
    if (t >= 0 && t < best) best = t;
  }
  return best;
}

/** t along (dx, dz) of the first wall a knocked-down body meets: town colliders and the dealership's walls, or inside
 *  an interior (its slot far off the map) that room's walls and furniture and its outer edge (the front door is a gap);
 *  maxT if none. */
export function bodyRoom(ox: number, oz: number, dx: number, dz: number, maxT: number): number {
  const i = slotOf(ox, oz);
  if (i < 0) return rayList(DEALERSHIP_COLLIDERS, ox, oz, dx, dz, rayWall(ox, oz, dx, dz, maxT));
  const it = interiorFor(i), b = it.bounds;
  const tx = dx > 1e-9 ? (b.maxX - ox) / dx : dx < -1e-9 ? (b.minX - ox) / dx : maxT;
  const tz = dz > 1e-9 ? (b.maxZ - oz) / dz : dz < -1e-9 ? (b.minZ - oz) / dz : maxT;
  return rayList(it.solids, ox, oz, dx, dz, Math.max(0, Math.min(maxT, tx, tz)));
}

/** A body lying along its push reaches about this far past its middle (head first). */
const BODY_LEN = 1;
/** #30: knock-back that stops at walls instead of sliding through them. Returns how far (m) the body's middle may
 *  slide along the push. Pinned against a wall with more room behind, it bounces off instead: imp's x/z are flipped
 *  and halved in place. No horizontal push: Infinity. */
export function wallSafePush(x: number, z: number, imp: { x: number; z: number }): number {
  const h = Math.hypot(imp.x, imp.z);
  if (h < 0.01) return Infinity;
  const ahead = bodyRoom(x, z, imp.x / h, imp.z / h, 12) - BODY_LEN;
  if (ahead >= 0.5) return ahead;
  const back = bodyRoom(x, z, -imp.x / h, -imp.z / h, 12) - BODY_LEN;
  if (back <= ahead) return Math.max(0, ahead);
  imp.x *= -0.5;
  imp.z *= -0.5;
  return back;
}

/** True if a building (any town collider) stands between a and b. The far end is shrunk so a target hugging a wall still counts. */
export function segBlocked(ax: number, az: number, bx: number, bz: number): boolean {
  const L = Math.hypot(bx - ax, bz - az);
  if (L < 0.6) return false;
  const m = L - 0.3;
  return rayWall(ax, az, (bx - ax) / L, (bz - az) / L, m) < m;
}

/** Host aim check: distance along the ray to the point nearest the target, or -1 if the target is behind or further than tol off the line. */
export function alongRay(ox: number, oz: number, dx: number, dz: number, tx: number, tz: number, tol: number): number {
  const h2 = dx * dx + dz * dz;
  if (h2 < 1e-6) return Math.hypot(tx - ox, tz - oz) <= tol ? 0 : -1; // straight up/down: only point blank
  const t = ((tx - ox) * dx + (tz - oz) * dz) / h2;
  const off = Math.hypot(ox + dx * t - tx, oz + dz * t - tz);
  return t > -PLAYER_R && off <= tol ? Math.max(0, t) : -1;
}
