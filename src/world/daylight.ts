// The day/night curve: sky, fog and light colours plus sun and moon directions for any hour (wraps at 24).
// Pure (no three.js) so it is unit-tested; src/world/sky.ts applies it. Colours are 0xRRGGBB, directions point
// from the ground towards the sun/moon (+x east, +z the sea side, y up).

export type Vec3 = [number, number, number];
export interface Daylight {
  /** Sky gradient: straight up, at the horizon; fog matches the horizon haze. */
  zenith: number; horizon: number; fog: number;
  /** The one directional light: the sun by day, the moon at night (faded out at the handover). */
  key: number; keyI: number; keyDir: Vec3;
  hemiSky: number; hemiGround: number; hemiI: number;
  /** 0 by day .. 1 at night: lit windows, lamp pools, headlights. */
  lamps: number;
  stars: number;
  sun: Vec3; moon: Vec3;
}

type Key = Omit<Daylight, "keyDir" | "sun" | "moon"> & { h: number };
const NIGHT = { zenith: 0x0b0b30, horizon: 0x3c2170, fog: 0x2a1c46, key: 0xc0d0ff, keyI: 1.6, hemiSky: 0x9aa4ff, hemiGround: 0x4a3a5a, hemiI: 2.6, lamps: 1, stars: 1 };
const KEYS: Key[] = [
  { h: 0, ...NIGHT },
  { h: 4.5, ...NIGHT },
  { h: 5.4, zenith: 0x221a58, horizon: 0x9a4c8e, fog: 0x5a3a70, key: 0xd0b8ff, keyI: 1.2, hemiSky: 0xa898e8, hemiGround: 0x5a4058, hemiI: 2.3, lamps: 0.8, stars: 0.4 },
  { h: 6.25, zenith: 0x5a7ad0, horizon: 0xffa4bc, fog: 0xe6a2b8, key: 0xffb8a0, keyI: 2.0, hemiSky: 0xe0c4f0, hemiGround: 0x7a5a5e, hemiI: 2.2, lamps: 0.15, stars: 0 },
  { h: 8, zenith: 0x3d98f2, horizon: 0xbfe6ff, fog: 0xbfe2f6, key: 0xfff0d8, keyI: 2.7, hemiSky: 0xd4eaff, hemiGround: 0x8a7a5a, hemiI: 2.0, lamps: 0, stars: 0 },
  { h: 12, zenith: 0x2c8cf2, horizon: 0xaadcff, fog: 0xb4dcf6, key: 0xfff6e6, keyI: 3.0, hemiSky: 0xd4eaff, hemiGround: 0x9a8462, hemiI: 2.0, lamps: 0, stars: 0 },
  { h: 16.5, zenith: 0x3688ea, horizon: 0xcfe2f4, fog: 0xc8dcee, key: 0xffe6bc, keyI: 2.8, hemiSky: 0xe0e4f8, hemiGround: 0x9a7c5a, hemiI: 2.0, lamps: 0, stars: 0 },
  { h: 18.5, zenith: 0x4a62bc, horizon: 0xffac5a, fog: 0xf0a070, key: 0xffa04a, keyI: 2.6, hemiSky: 0xffc8a8, hemiGround: 0x7a5048, hemiI: 2.0, lamps: 0.45, stars: 0 },
  { h: 19.6, zenith: 0x2a2272, horizon: 0xc84c9c, fog: 0x6c3a7e, key: 0xff8c90, keyI: 1.2, hemiSky: 0xb492e4, hemiGround: 0x5a3a5c, hemiI: 2.3, lamps: 0.9, stars: 0.25 },
  { h: 20.75, ...NIGHT },
  { h: 24, ...NIGHT },
];
const COLOURS = ["zenith", "horizon", "fog", "key", "hemiSky", "hemiGround"] as const;
const NUMBERS = ["keyI", "hemiI", "lamps", "stars"] as const;

const SUNRISE = 5.5, SUNSET = 19.5;
const SUN_TILT = (62 * Math.PI) / 180, MOON_TILT = (35 * Math.PI) / 180; // highest point above the sea-side horizon

const smooth = (x: number) => x * x * (3 - 2 * x);
const lerpHex = (a: number, b: number, f: number) => {
  let out = 0;
  for (let s = 16; s >= 0; s -= 8) out |= Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * f) << s;
  return out;
};
/** A point on a tilted circle: angle 0 = east horizon, PI/2 = highest, PI = west horizon, beyond = below. */
const arc = (a: number, tilt: number): Vec3 => [Math.cos(a), Math.sin(a) * Math.sin(tilt), Math.sin(a) * Math.cos(tilt)];

export function daylightAt(hour: number): Daylight {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (KEYS[i + 1].h <= h) i++;
  const a = KEYS[i], b = KEYS[i + 1], f = smooth((h - a.h) / (b.h - a.h));
  const out = {} as Daylight;
  for (const k of COLOURS) out[k] = lerpHex(a[k], b[k], f);
  for (const k of NUMBERS) out[k] = a[k] + (b[k] - a[k]) * f;
  // sun angle: 0..PI over the day, PI..2PI under the night; the moon is half a turn behind on a lower arc
  const ang = h >= SUNRISE && h < SUNSET ? (Math.PI * (h - SUNRISE)) / (SUNSET - SUNRISE) : Math.PI + (Math.PI * ((h - SUNSET + 24) % 24)) / (24 - SUNSET + SUNRISE);
  out.sun = arc(ang, SUN_TILT);
  out.moon = arc(ang - Math.PI, MOON_TILT);
  out.keyDir = out.sun[1] > 0 ? out.sun : out.moon;
  const y = out.keyDir[1] / 0.1;
  out.keyI *= y >= 1 ? 1 : y <= 0 ? 0 : smooth(y); // fade to nothing at the horizon so the sun/moon swap never pops
  return out;
}
