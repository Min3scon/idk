import { test } from "node:test";
import assert from "node:assert/strict";
import { ambienceMix, distGain, engineRate, pickVariant, surfaceAt } from "./logic";
import { ROADS, isIndoors } from "../../shared/town";
import { RV_ROOM } from "../../shared/rv";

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
  assert.ok(engineRate(1000, 40, "mil") <= 2 && engineRate(0, 40, "emg") >= 0.7);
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
test("footstep surface from where you stand: sand, road, grass, floors inside, metal in the Rover", () => {
  const r = ROADS[0], mid = [(r.ax + r.bx) / 2, (r.az + r.bz) / 2] as const;
  assert.equal(surfaceAt(mid[0], mid[1], null), "concrete", "a town road");
  assert.equal(surfaceAt(-2000, 200, null), "sand", "the desert");
  assert.equal(surfaceAt(-300, 1000, null), "sand", "the beach");
  assert.equal(surfaceAt(300, -800, null), "grass", "the hills");
  assert.ok(isIndoors(0, -20));
  assert.equal(surfaceAt(0, -20, null), "carpet", "the casino floor");
  assert.equal(surfaceAt((RV_ROOM.minX + RV_ROOM.maxX) / 2, (RV_ROOM.minZ + RV_ROOM.maxZ) / 2, null), "metal", "inside the Rover");
  assert.equal(surfaceAt(4100, 4100, "shop"), "tile");
  assert.equal(surfaceAt(4100, 4100, "hospital"), "tile");
  assert.equal(surfaceAt(4100, 4100, "house"), "wood");
  assert.equal(surfaceAt(4100, 4100, "warehouse"), "concrete");
});
