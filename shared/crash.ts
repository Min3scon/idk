// Z24 (issue #28): crashes you can see. Which side of a car took a hit, dents that build up per side, and flips (rolled
// over the side or end over end; thrown up under gravity and bouncing since #31) that every screen draws the same from
// one record the host picks.
// Pure maths: the host (room/cars.ts) decides, clients (vehicles/manager.ts) only draw.
import type { CarSpec } from "./cars";

/** Sides in the car's own frame (it faces +Z): 0 nose, 1 tail, 2 the +X flank, 3 the -X flank. */
export type Side = 0 | 1 | 2 | 3;
export const isSide = (s: unknown): s is Side => s === 0 || s === 1 || s === 2 || s === 3;

/** Which side of a car (facing ry, length x width) a hit at world offset (dx, dz) from its centre lands on. */
export function hitSide(ry: number, dx: number, dz: number, length: number, width: number): Side {
  const lz = dx * Math.sin(ry) + dz * Math.cos(ry), lx = dx * Math.cos(ry) - dz * Math.sin(ry);
  if (Math.abs(lz) / length >= Math.abs(lx) / width) return lz >= 0 ? 0 : 1;
  return lx >= 0 ? 2 : 3;
}

/** Dent (0..1) a side gains per share of the health bar a crash took: a 13 m/s wall hit (~14%) shows, ~30% crumples it. */
export const DENT_PER_HP = 3;
/** Dents [nose, tail, +X, -X] after a crash that took `share` (0..1) of the bar on `side`. Same array back (or a new one). */
export function addDent(d: number[] | undefined, side: Side, share: number): number[] {
  const out = d ?? [0, 0, 0, 0];
  out[side] = Math.min(1, Math.round((out[side] + Math.max(0, share) * DENT_PER_HP) * 100) / 100);
  return out;
}

/** An arcade flip: rolled about the nose (ax 0) or end over end (ax 1), `turns` whole turns then onto its wheels (land 0),
 *  side (1) or roof (2). Room times: `at` it starts, `up` it starts rolling back onto its wheels. */
export interface Flip { at: number; ax: 0 | 1; dir: 1 | -1; turns: 0 | 1; land: 0 | 1 | 2; up: number }

/** Impact speed (m/s) that rolls a car of this mass over its side; end over end takes FLIP_END times that. The Rover never
 *  flips (the crew walks about inside it). A 1.2 t sedan rolls at 12.5 m/s, a 400 kg Putt-Putt at ~8.7, a bus at ~24. */
export function flipSpeed(spec: Pick<CarSpec, "model" | "mass">): number {
  return spec.model === "rv" ? Infinity : 12.5 * Math.cbrt(spec.mass / 1200);
}
export const FLIP_END = 1.35;
/** Lying on its side or roof this long before it rolls back (or a push / Space does it sooner). */
export const FLIP_REST_MS = 4000;
export const FLIP_RIGHT_MS = 700;

/** Total turn (rad) of the tumble. */
export const flipAngle = (f: Pick<Flip, "turns" | "land">) => f.turns * Math.PI * 2 + f.land * (Math.PI / 2);
/** GitHub #31: a flip flies under gravity (m/s², a bit over real g so it reads snappy) and bounces: each touchdown keeps
 *  FLIP_BOUNCE of the speed it hit the road with, so a bounce flies that share as long and its square as high. */
export const FLIP_G = 12;
export const FLIP_BOUNCE = 0.45;
/** How fast the spin dies away over the tumble (higher = more of the turn early); it slows to exactly 0 at the end. */
const FLIP_SPIN = 2.5, SPIN_END = Math.exp(-FLIP_SPIN), SPIN_NORM = 1 / (1 - SPIN_END * (1 + FLIP_SPIN));
/** Air time (s) of the first hop: a bigger tumble came from a harder hit (rollFlip), so it flies longer and higher:
 *  ~0.7 s and 0.7 m onto its side, ~1.4 s and 2.9 m for a whole turn onto the roof. */
export const flipAir = (f: Pick<Flip, "turns" | "land">) => 0.55 + 0.09 * flipAngle(f);
/** How long the tumble takes (ms): the hop and its two bounces. */
export const flipMs = (f: Pick<Flip, "turns" | "land">) => 1000 * flipAir(f) * (1 + FLIP_BOUNCE + FLIP_BOUNCE * FLIP_BOUNCE);
/** Room time of touchdown n: 1 it lands, 2 and 3 after each bounce (3 = at + flipMs). */
export const flipTouchAt = (f: Flip, n: 1 | 2 | 3) => f.at + 1000 * flipAir(f) * (n === 1 ? 1 : n === 2 ? 1 + FLIP_BOUNCE : 1 + FLIP_BOUNCE + FLIP_BOUNCE * FLIP_BOUNCE);
/** Touchdowns passed by room time t: 0 still in the first hop, 1 landed, 2 and 3 after each bounce. */
export const flipTouches = (f: Flip, t: number) => (t >= flipTouchAt(f, 3) ? 3 : t >= flipTouchAt(f, 2) ? 2 : t >= flipTouchAt(f, 1) ? 1 : 0);
/** How hard (m/s straight down) touchdown k (1..3) hits the road; k 0 = how hard the crash threw it up. */
export const flipHitV = (f: Pick<Flip, "turns" | "land">, k: number) => ((FLIP_G * flipAir(f)) / 2) * FLIP_BOUNCE ** Math.max(0, k - 1);

/** Does an impact of `v` m/s on `side` flip this car? rng picks how it lands. null = it stays on its wheels. */
export function rollFlip(spec: Pick<CarSpec, "model" | "mass">, v: number, side: Side, at: number, rng: () => number): Flip | null {
  const end = side < 2, need = flipSpeed(spec) * (end ? FLIP_END : 1);
  if (!(v >= need)) return null;
  const turns: 0 | 1 = v >= need * 1.5 ? 1 : 0, r = rng();
  // end over end can't come to rest on the nose; a roll with no whole turn has to end on the side or the roof
  const land: 0 | 1 | 2 = end ? (turns && r < 0.5 ? 0 : 2) : turns ? (r < 0.4 ? 0 : r < 0.7 ? 1 : 2) : r < 0.55 ? 1 : 2;
  // rolls away from the hit: a nose hit tips it forward (+pitch), a hit on the +X flank rolls it towards -X (+roll)
  const f: Flip = { at, ax: end ? 1 : 0, dir: side === 0 || side === 2 ? 1 : -1, turns, land, up: 0 };
  f.up = at + flipMs(f) + (land ? FLIP_REST_MS : 0);
  return f;
}

export interface FlipPose { /** rad about the flip axis (times dir to apply) */ angle: number; /** m off the ground */ hop: number; /** no driving */ busy: boolean; /** lying still on its side or roof */ resting: boolean }

/** The flip at room time t into `out` (no allocation). After it, angle is a whole number of turns and busy is false. */
export function flipPose(f: Flip, t: number, out: FlipPose): FlipPose {
  const A = flipAngle(f), T = flipMs(f), u = t - f.at;
  out.angle = 0; out.hop = 0; out.busy = false; out.resting = false;
  if (u < 0) return out;
  if (u < T) {
    const x = u / T; // spins hardest as it's thrown, slowing to a stop: the turn rate falls as e^-kx - e^-k
    out.angle = A * (1 - Math.exp(-FLIP_SPIN * x) - FLIP_SPIN * x * SPIN_END) * SPIN_NORM;
    // a parabola under FLIP_G per hop: the first flies flipAir, each bounce FLIP_BOUNCE times as long
    let s = u / 1000, d = flipAir(f);
    for (let k = 0; k < 2 && s > d; k++) { s -= d; d *= FLIP_BOUNCE; }
    out.hop = Math.max(0, (FLIP_G * s * (d - s)) / 2);
    out.busy = true;
    return out;
  }
  if (!f.land || t < f.up) { out.angle = A; out.busy = out.resting = f.land > 0; return out; }
  const back = f.land === 1 ? A - Math.PI / 2 : A + Math.PI; // off the side: back the way it came; off the roof: on over
  const x = Math.min(1, (t - f.up) / FLIP_RIGHT_MS);
  if (x >= 1) { out.angle = back; return out; }
  out.angle = A + (back - A) * (x * x * (3 - 2 * x));
  out.hop = 0.45 * Math.sin(Math.PI * x);
  out.busy = true;
  return out;
}

/** The host may forget a flip once this is true. */
export const flipDone = (f: Flip, t: number) => t >= Math.max(f.up, f.at + flipMs(f)) + FLIP_RIGHT_MS;
