import { test } from "node:test";
import assert from "node:assert/strict";
import { ambienceMix, distGain, engineRate, pickVariant, surfaceFor } from "./logic";

test("pickVariant never repeats the last one and stays in range", () => {
  for (let n = 2; n <= 5; n++) for (let last = -1; last < n; last++) for (let r = 0; r < 1; r += 0.05) {
    const i = pickVariant(n, last, r);
    assert.ok(i >= 0 && i < n); assert.notEqual(i, last);
  }
  assert.equal(pickVariant(1, 0, 0.9), 0);
});
test("distGain falls with distance", () => {
  assert.equal(distGain(0), 1); assert.ok(distGain(30) < distGain(10)); assert.equal(distGain(14), 0.5);
});
test("engine pitch rises within a gear, dips at a shift, stays bounded", () => {
  assert.ok(engineRate(5, 40, "civ") < engineRate(9, 40, "civ"));
  assert.ok(engineRate(9.9, 40, "civ") > engineRate(10.5, 40, "civ")); // shift dip
  assert.ok(engineRate(1000, 40, "mil") <= 2.2 && engineRate(0, 40, "emg") >= 0.5);
  assert.ok(engineRate(-20, 40, "civ") === engineRate(20, 40, "civ")); // reverse sounds the same
});
test("ambience follows district and time of day", () => {
  assert.ok(ambienceMix("beach", 0, false).waves > 0);
  assert.equal(ambienceMix("strip", 0, false).waves, 0);
  assert.ok(ambienceMix("suburb", 0, false).birds > 0.5 && ambienceMix("suburb", 1, false).birds === 0);
  assert.ok(ambienceMix("suburb", 1, false).crickets > 0.5 && ambienceMix("suburb", 0, false).crickets === 0);
  assert.equal(ambienceMix("hills", 0, true).birds, 0);
  assert.ok(ambienceMix("casino", 0, true).crowd > 0);
});
test("footstep surface", () => {
  assert.equal(surfaceFor("casino", false), "carpet");
  assert.equal(surfaceFor("downtown", true), "wood");
  assert.equal(surfaceFor("hills", false), "grass");
  assert.equal(surfaceFor("strip", false), "concrete");
});
