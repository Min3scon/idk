import { test } from "node:test";
import assert from "node:assert/strict";
import { SAFE, clampShift } from "./screen-clamp";

test("a bubble in the middle of the screen stays put", () => {
  assert.deepEqual(clampShift(640, 400, 300, 100, 0.5, 0, 1280, 720), [0, 0]);
});

test("a bubble off the left edge slides right to the margin", () => {
  const [dx] = clampShift(20, 400, 300, 100, 0.5, 0, 1280, 720);
  assert.equal(20 - 150 + dx, SAFE.side);
});

test("a bubble off the right edge slides left to the margin", () => {
  const [dx] = clampShift(1270, 400, 300, 100, 0.5, 0, 1280, 720);
  assert.equal(1270 + 150 + dx, 1280 - SAFE.side);
});

test("a bubble over the top HUD strip drops below it (anchored at its bottom)", () => {
  const [, dy] = clampShift(1100, 150, 300, 100, 0.5, 0, 1280, 720);
  assert.equal(150 - 100 + dy, SAFE.top);
});

test("a centred tag under the bottom edge rises above it", () => {
  const [, dy] = clampShift(640, 715, 100, 30, 0.5, 0.5, 1280, 720);
  assert.equal(715 + 15 + dy, 720 - SAFE.bottom);
});
