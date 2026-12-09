import assert from "node:assert/strict";
import { test } from "node:test";
import { daylightAt } from "./daylight";

const rgb = (hex: number) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

test("noon: high sun, blue sky, lamps and stars off", () => {
  const d = daylightAt(12);
  assert.ok(d.sun[1] > 0.8, "sun high");
  const [r, g, b] = rgb(d.zenith);
  assert.ok(b > g && g > r, "zenith is blue");
  assert.equal(d.lamps, 0);
  assert.equal(d.stars, 0);
});

test("02:00: night, moon up and it is the key light, lamps and stars on", () => {
  const d = daylightAt(2);
  assert.ok(d.sun[1] < 0, "sun below horizon");
  assert.ok(d.moon[1] > 0.2, "moon up");
  assert.deepEqual(d.keyDir, d.moon);
  assert.equal(d.lamps, 1);
  assert.equal(d.stars, 1);
  const [r, g, b] = rgb(d.zenith);
  assert.ok(b > r && r >= g && b < 90, "zenith is dark navy");
});

test("18:30 golden hour: low sun, orange horizon", () => {
  const d = daylightAt(18.5);
  assert.ok(d.sun[1] > 0 && d.sun[1] < 0.35, "sun low");
  const [r, g, b] = rgb(d.horizon);
  assert.ok(r > g && g > b && r > 200, "horizon orange");
});

test("06:00 dawn: pink horizon, sun just up", () => {
  const d = daylightAt(6);
  assert.ok(d.sun[1] > 0 && d.sun[1] < 0.2, "sun just risen");
  const [r, g, b] = rgb(d.horizon);
  assert.ok(r > 220 && b > g, "horizon pink");
});

test("wraps around midnight", () => {
  assert.deepEqual(daylightAt(24), daylightAt(0));
  assert.deepEqual(daylightAt(-1), daylightAt(23));
});

test("smooth: no jumps anywhere in the day, key light fades out at the sun/moon handover", () => {
  let prev = daylightAt(0);
  for (let h = 0.01; h <= 24; h += 0.01) {
    const d = daylightAt(h);
    for (const k of ["zenith", "horizon", "fog", "key", "hemiSky", "hemiGround"] as const) {
      const a = rgb(prev[k]), b = rgb(d[k]);
      for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) <= 6, `${k} jumps at ${h.toFixed(2)}`);
    }
    for (const k of ["keyI", "hemiI", "lamps", "stars"] as const) assert.ok(Math.abs(prev[k] - d[k]) < 0.08, `${k} jumps at ${h.toFixed(2)}`);
    // the key light may only swap between sun and moon while it is (nearly) off
    if (Math.hypot(d.keyDir[0] - prev.keyDir[0], d.keyDir[1] - prev.keyDir[1], d.keyDir[2] - prev.keyDir[2]) > 0.1) assert.ok(d.keyI < 0.05 && prev.keyI < 0.05, `key pops at ${h.toFixed(2)}`);
    prev = d;
  }
});
