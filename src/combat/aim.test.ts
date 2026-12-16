import { test } from "node:test";
import assert from "node:assert/strict";
import { muzzleDepth } from "./aim";

test("the crosshair ray starts level with the muzzle, past anything behind my shoulder (GitHub #40)", () => {
  // camera 2 m behind and 0.7 m right of the muzzle, looking along -z: a post 1 m in front of the camera is skipped
  assert.equal(muzzleDepth(0.7, 1.9, 2, 0, 0, -1, 0, 1.38, 0), 2);
  // looking down 30 degrees: the depth is measured along the tilted ray
  const d = muzzleDepth(0, 2, 0, 0, -0.5, -Math.sqrt(0.75), 0, 1.4, -2);
  assert.ok(Math.abs(d - (0.3 + Math.sqrt(0.75) * 2)) < 1e-9);
  // the muzzle level with or behind the camera: cast from the camera itself, never backwards
  assert.equal(muzzleDepth(0, 1.9, 0, 0, 0, -1, 0, 1.4, 1), 0);
});
