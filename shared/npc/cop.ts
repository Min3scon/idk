// Police brains, pure (no DOM / three): cop cars follow the roads (axis-aligned segments, shared/town.ts ROADS),
// turning at the crossing that heads the target's way; plus the look of the force. The wanted module
// (shared/room/wanted.ts) runs them on the host.

import type { Look } from "../protocol";
import type { RoadSeg } from "../town";

/** Roads plus, for each, the perpendicular roads that cross it (and where along it). */
export interface RoadNet { segs: RoadSeg[]; cross: { seg: number; u: number }[][] }
/** A car on the road net: on segment seg at u along its axis. */
export interface Drive { seg: number; u: number; speed: number; x: number; z: number; ry: number }

const alongX = (s: RoadSeg) => Math.abs(s.bx - s.ax) >= Math.abs(s.bz - s.az);
const span = (s: RoadSeg, x: boolean): [number, number] => (x ? [Math.min(s.ax, s.bx), Math.max(s.ax, s.bx)] : [Math.min(s.az, s.bz), Math.max(s.az, s.bz)]);
const fixed = (s: RoadSeg) => (alongX(s) ? s.az : s.ax);

export function roadNet(segs: RoadSeg[]): RoadNet {
  const cross = segs.map(() => [] as { seg: number; u: number }[]);
  segs.forEach((a, i) => segs.forEach((b, j) => {
    if (alongX(a) === alongX(b)) return;
    const [a0, a1] = span(a, alongX(a)), [b0, b1] = span(b, alongX(b)), u = fixed(b), v = fixed(a);
    if (u >= a0 - 1 && u <= a1 + 1 && v >= b0 - 1 && v <= b1 + 1) cross[i].push({ seg: j, u });
  }));
  return { segs, cross };
}

function place(net: RoadNet, d: Drive) {
  const s = net.segs[d.seg];
  if (alongX(s)) { d.x = d.u; d.z = s.az; } else { d.x = s.ax; d.z = d.u; }
}

/** A car put on the nearest road to (x, z). */
export function onto(net: RoadNet, x: number, z: number, ry = 0): Drive {
  const d: Drive = { seg: 0, u: 0, speed: 0, x, z, ry };
  let bd = Infinity;
  net.segs.forEach((s, i) => {
    const ax = alongX(s), [lo, hi] = span(s, ax), u = Math.max(lo, Math.min(hi, ax ? x : z));
    const dist = ax ? Math.hypot(u - x, s.az - z) : Math.hypot(s.ax - x, u - z);
    if (dist < bd) { bd = dist; d.seg = i; d.u = u; }
  });
  place(net, d);
  return d;
}

/** One driving step toward (tx, tz): along this road, turning at the crossing that best heads the target's way.
 *  Slows for turns and to stop at the target. Returns the straight-line distance left. */
export function driveStep(net: RoadNet, d: Drive, tx: number, tz: number, top: number, dt: number): number {
  const s = net.segs[d.seg], ax = alongX(s), v = fixed(s), [lo, hi] = span(s, ax);
  const tu = ax ? tx : tz, tv = ax ? tz : tx;
  let goal = Math.max(lo, Math.min(hi, tu)), turn = -1;
  if (Math.abs(tv - v) > 12) {
    let best = Infinity;
    // This road reaches level with the target: turning back (or on the spot) is only worth it onto a road that is then
    // the longer way there. Turning there from both roads of a crossing made the car flip every tick and park (Z18).
    const reach = Math.abs(goal - tu) < 1, dir = Math.sign(goal - d.u), atGoal = Math.abs(goal - d.u) < 2;
    for (const c of net.cross[d.seg]) {
      const [k0, k1] = span(net.segs[c.seg], !ax);
      if ((tv > v ? k1 - v : v - k0) < 10) continue; // that road doesn't lead the target's way
      if (reach && (atGoal || (c.u - d.u) * dir < 0.6) && Math.abs(tv - v) <= Math.abs(tu - c.u)) continue;
      const cost = Math.abs(c.u - tu) + Math.abs(c.u - d.u) * 0.3;
      if (cost < best) { best = cost; goal = c.u; turn = c.seg; }
    }
  }
  const du = goal - d.u, dist = Math.abs(du);
  const want = Math.min(top, turn >= 0 ? 7 + dist * 0.5 : dist * 0.8);
  d.speed = Math.max(0, d.speed + Math.max(-16 * dt, Math.min(9 * dt, want - d.speed)));
  if (dist > 0.05) {
    d.u += Math.sign(du) * Math.min(dist, d.speed * dt);
    const face = ax ? (du > 0 ? Math.PI / 2 : -Math.PI / 2) : (du > 0 ? 0 : Math.PI);
    const turnBy = ((face - d.ry + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    d.ry += Math.max(-6 * dt, Math.min(6 * dt, turnBy));
  }
  if (turn >= 0 && Math.abs(goal - d.u) < 0.6) { d.seg = turn; d.u = v; }
  place(net, d);
  return Math.hypot(tx - d.x, tz - d.z);
}

/** Off-road chase driving (boxing in, ramming): turn toward (tx, tz) at up to 3 rad/s, floor it unless the target is
 *  behind, stop dead against anything solid. d's road position (seg, u) goes stale: onto() it again to rejoin a road. */
export function chaseStep(d: Drive, tx: number, tz: number, top: number, dt: number, blocked: (x: number, z: number) => boolean) {
  const turnBy = ((Math.atan2(tx - d.x, tz - d.z) - d.ry + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  d.ry += Math.max(-3 * dt, Math.min(3 * dt, turnBy));
  d.speed = Math.max(0, d.speed + Math.max(-16 * dt, Math.min(9 * dt, (Math.abs(turnBy) > 1.6 ? 6 : top) - d.speed)));
  const nx = d.x + Math.sin(d.ry) * d.speed * dt, nz = d.z + Math.cos(d.ry) * d.speed * dt;
  if (blocked(nx, nz)) d.speed = 0;
  else { d.x = nx; d.z = nz; }
}

/** The spot `dist` m ahead along the road at (x, z) for heading (hx, hz), and whether that road runs along X.
 *  null: not on a road, not heading along it, or the road ends first. */
export function roadAhead(net: RoadNet, x: number, z: number, hx: number, hz: number, dist: number): { x: number; z: number; alongX: boolean } | null {
  const d = onto(net, x, z), s = net.segs[d.seg], ax = alongX(s), h = ax ? hx : hz;
  if (Math.abs(h) < 0.7 || Math.hypot(d.x - x, d.z - z) > s.width) return null;
  const [lo, hi] = span(s, ax), u = d.u + Math.sign(h) * dist;
  if (u < lo + 10 || u > hi - 10) return null;
  return ax ? { x: u, z: s.az, alongX: true } : { x: s.ax, z: u, alongX: false };
}

/** Cops on foot never come closer to a player's centre than this (m): arm's length, never standing in you. */
export const COP_SPACE = 1.1;
/** Where a cop stops to cuff you: this far off, fanned out in front of you (slot 0 dead ahead). */
export const CUFF_R = 1.4;
/** Cops on foot (m/s): searching, the last few metres, chasing (SWAT a touch quicker). The chase speeds stay under a
 *  player's 4.6 m/s walk (src/player.ts WALK_SPEED), so walking keeps your lead and a sprint (6.0) loses them (GitHub #32). */
export const COP_SEARCH = 3.2, COP_CLOSE = 2.4, COP_RUN = 4.2, SWAT_RUN = 4.4;
/** At most CLOSE_MAX cops come to arm's length round one player; the rest wait HANG_R m back, past taser range (GitHub #32). */
export const CLOSE_MAX = 3, HANG_R = 6;
/** How near a cop must be to (x, z) to be one of the CLOSE_MAX nearest (Infinity when there are fewer; an exact tie lets a 4th in). */
export function closeLimit(x: number, z: number, cops: readonly { x: number; z: number }[]): number {
  let a = Infinity, b = Infinity, c = Infinity; // CLOSE_MAX = 3 nearest, no allocation
  for (let i = 0; i < cops.length; i++) {
    const d = Math.hypot(cops[i].x - x, cops[i].z - z);
    if (d < a) { c = b; b = a; a = d; } else if (d < b) { c = b; b = d; } else if (d < c) c = d;
  }
  return c;
}
/** Where a cop at (nx, nz) waits HANG_R from a player at (px, pz): on its own side, else the nearest bit of the ring off
 *  the road (traffic stops for anyone standing in it, so a cop there jams the street); in the road only if all of it is. */
export function hangSpot(nx: number, nz: number, px: number, pz: number, road: (x: number, z: number) => boolean, out = { x: 0, z: 0 }) {
  const a = Math.atan2(nx - px, nz - pz);
  for (let i = 0; i <= SLOTS.length; i++) {
    const t = a + (i < SLOTS.length ? SLOTS[i] : 0);
    out.x = px + Math.sin(t) * HANG_R; out.z = pz + Math.cos(t) * HANG_R;
    if (i === SLOTS.length || !road(out.x, out.z)) return out;
  }
  return out;
}
const SLOTS = [0, 0.9, -0.9, 1.8, -1.8, 2.7, -2.7];
const wrap = (a: number) => ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
/** Where cop (nx, nz) heads to take slot k in front of a player at (px, pz) facing pry. Within 4 m and on the wrong
 *  side it walks round the player (a short chord of the circle, which stays clear of COP_SPACE), never through them. */
export function cuffSpot(nx: number, nz: number, px: number, pz: number, pry: number, k: number, out = { x: 0, z: 0 }) {
  const want = pry + SLOTS[k % SLOTS.length], d = Math.hypot(nx - px, nz - pz), at = Math.atan2(nx - px, nz - pz), diff = wrap(want - at);
  let a = want, r = CUFF_R;
  if (d < 4 && Math.abs(diff) > 0.7) { a = at + Math.sign(diff) * 0.7; r = Math.max(CUFF_R, Math.min(d, 2)); }
  out.x = px + Math.sin(a) * r; out.z = pz + Math.cos(a) * r;
  return out;
}

const SKINS =["#f1b98a", "#c98a5e", "#8d5a3b", "#ffd8b8"];
/** Navy cops in caps and shades, SWAT in black with visors, the army in green beanies. */
export function copLook(kind: "police" | "swat" | "army", rng: () => number): Look {
  const skin = SKINS[Math.floor(rng() * SKINS.length) % SKINS.length];
  const [top, bottom] = kind === "army" ? ["#5f7a3a", "#4a5a2a"] : kind === "swat" ? ["#1d1a22", "#1d1a22"] : ["#26346b", "#1d1a22"];
  return {
    color: skin, hat: kind === "police" ? "cap" : kind === "army" ? "beanie" : "none", outfit: "suit", accessory: "none",
    top: kind === "police" ? "shirt" : "puffer", bottom: kind === "police" ? "suit" : "trackies", shoes: "boots",
    glasses: kind === "swat" ? "visor" : kind === "police" ? "shades" : "none", colors: { skin, top, bottom, ...(kind === "police" ? { hat: "#1d2a5c" } : {}) },
  };
}
