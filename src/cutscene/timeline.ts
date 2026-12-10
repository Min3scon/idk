// The opening film's player (ticket C1): eased keyframe tracks, Catmull-Rom camera paths, shots, once-only cues and
// hold-to-skip. Pure (no three.js) and deterministic: everything visual is a function of the playhead, so every
// client that starts together sees the same frame, and a debug seek lands on exactly what playback would show.

export type EaseName = "linear" | "in" | "out" | "inOut" | "snap" | "hold";
export const EASE: Record<EaseName, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u * u,
  out: (u) => 1 - (1 - u) ** 3,
  inOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  snap: (u) => 1 - (1 - u) ** 6, // fast out, long settle: whips and slams
  hold: () => 0, // stay put until the key, then jump: cuts between places
};
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Keys are [time, value, ease into this key (default inOut)], sorted by time. Held before the first and after the last. */
export type Keys = readonly (readonly [number, number, EaseName?])[];
export function track(keys: Keys, t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1, e] = keys[i];
    if (t < t1) {
      const [t0, v0] = keys[i - 1];
      return v0 + (v1 - v0) * EASE[e ?? "inOut"]((t - t0) / (t1 - t0));
    }
  }
  return keys[keys.length - 1][1];
}

export type V3 = [number, number, number];
/** Uniform Catmull-Rom through pts at u in 0..1; the control points (ends included) are hit exactly. */
export function spline(pts: readonly V3[], u: number): V3 {
  const n = pts.length - 1;
  if (n <= 0) return [pts[0][0], pts[0][1], pts[0][2]];
  const f = clamp01(u) * n, i = Math.min(n - 1, Math.floor(f)), s = f - i, s2 = s * s, s3 = s2 * s;
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n, i + 2)];
  if (s === 0) return [p1[0], p1[1], p1[2]];
  if (n === 1) return [p1[0] + (p2[0] - p1[0]) * s, p1[1] + (p2[1] - p1[1]) * s, p1[2] + (p2[2] - p1[2]) * s]; // the shot's ease shapes it
  const out: V3 = [0, 0, 0];
  for (let k = 0; k < 3; k++) out[k] = 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * s + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * s2 + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * s3);
  return out;
}

/** One camera set-up: a path for the eye and one for the point it looks at, eased over the shot's length. */
export interface Shot {
  at: number; len: number; name: string;
  pos: V3[]; look: V3[]; fov: [number, number];
  ease?: EaseName;
  /** How it begins: a hard cut (default) or a whip pan out of the previous shot. */
  in?: "cut" | "whip";
  /** Camera shake (m of look-point jitter) and handheld sway, both deterministic in time. */
  shake?: number; sway?: number;
}
export interface Cam { shot: number; u: number; pos: V3; look: V3; fov: number; blur: number }

const WHIP = 0.36, WHIP_YAW = 1.1;
function pose(s: Shot, t: number): Cam {
  const u = clamp01((t - s.at) / s.len), e = EASE[s.ease ?? "inOut"](u);
  const look = spline(s.look, e);
  const j = (s.shake ?? 0) * 1, w = (s.sway ?? 0);
  if (j || w) {
    look[0] += j * (Math.sin(t * 31.7) * 0.6 + Math.sin(t * 57.1 + 1) * 0.4) + w * Math.sin(t * 0.83);
    look[1] += j * (Math.sin(t * 43.3 + 2) * 0.6 + Math.sin(t * 23.9) * 0.4) + w * 0.6 * Math.sin(t * 1.21 + 1);
    look[2] += w * Math.sin(t * 0.67 + 2);
  }
  return { shot: 0, u, pos: spline(s.pos, e), look, fov: s.fov[0] + (s.fov[1] - s.fov[0]) * e, blur: 0 };
}
/** Swing the look point round the eye (yaw, radians) for a whip pan. */
function yawAround(c: Cam, a: number) {
  const dx = c.look[0] - c.pos[0], dz = c.look[2] - c.pos[2], co = Math.cos(a), si = Math.sin(a);
  c.look[0] = c.pos[0] + dx * co + dz * si;
  c.look[2] = c.pos[2] - dx * si + dz * co;
}

/** The camera at film time t: the shot under the playhead (the last one is held after the end). */
export function camAt(shots: readonly Shot[], t: number): Cam {
  let i = 0;
  while (i + 1 < shots.length && shots[i + 1].at <= t) i++;
  const s = shots[i], local = t - s.at;
  let c: Cam;
  if (s.in === "whip" && i > 0 && local < WHIP) {
    // Swing hard out of the last framing, cut in the blur, swing in to the new one and settle.
    const k = local / WHIP, prev = shots[i - 1];
    if (k < 0.5) { c = pose(prev, prev.at + prev.len); yawAround(c, WHIP_YAW * EASE.in(k * 2)); }
    else { c = pose(s, t); yawAround(c, -WHIP_YAW * (1 - EASE.out((k - 0.5) * 2))); }
    c.blur = Math.sin(Math.PI * k);
  } else c = pose(s, t);
  c.shot = i;
  return c;
}

/** Seconds of holding the skip key (Space) before the film skips. */
export const SKIP_HOLD = 0.8;
export type Cue = readonly [number, () => void];
/** The playhead: advances by dt, fires each cue once as it passes, and skips after SKIP_HOLD of holding. */
export function createPlayer(len: number, cues: readonly Cue[]) {
  const sorted = [...cues].sort((a, b) => a[0] - b[0]);
  let next = 0;
  const p = {
    t: 0, hold: 0,
    update(dt: number, skipDown: boolean): "playing" | "done" | "skipped" {
      p.hold = skipDown ? p.hold + dt / SKIP_HOLD : 0;
      if (p.hold >= 1) return "skipped";
      p.t += dt;
      while (next < sorted.length && sorted[next][0] <= p.t) sorted[next++][1]();
      return p.t >= len ? "done" : "playing";
    },
    /** Debug: jump the playhead; the cues it passes stay silent, the ones after it fire again. */
    seek(t: number) {
      p.t = t;
      next = sorted.findIndex((c) => c[0] > t);
      if (next < 0) next = sorted.length;
    },
  };
  return p;
}

/** Signed ground speed (m/s) of a prop moved from prev to (x, z) this frame along heading ry (+ = nose first), for
 *  spinning its wheels; prev is updated. Clamped so a debug seek's jump can't spin them wild; 0 on a paused frame. */
export function rollSpeed(prev: { x: number; z: number }, x: number, z: number, ry: number, dt: number): number {
  const v = dt > 0 ? ((x - prev.x) * Math.sin(ry) + (z - prev.z) * Math.cos(ry)) / dt : 0;
  prev.x = x; prev.z = z;
  return Math.max(-40, Math.min(40, v));
}
