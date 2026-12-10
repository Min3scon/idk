import { test } from "node:test";
import assert from "node:assert/strict";
import { cameraCollide, camPullSmoother, collideCircles } from "./camera-collide";
import { TOWN_BUILDINGS } from "../../shared/town";

// a tall building, and the outward normal of its front wall
const b = TOWN_BUILDINGS.find((q) => q.h > 10 && q.style !== "stadium")!;
const fx = [0, 1, 0, -1][b.front], fz = [1, 0, -1, 0][b.front];
const half = b.front % 2 === 0 ? b.d / 2 : b.w / 2;
const wall = { x: b.x + fx * half, z: b.z + fz * half };

test("camera behind a wall is pulled in front of it", () => {
  const target = { x: wall.x + fx * 3, y: 2, z: wall.z + fz * 3 };
  const desired = { x: wall.x - fx * 4, y: 3, z: wall.z - fz * 4 }; // 4 m inside the building
  const out = { x: 0, y: 0, z: 0 };
  const kept = cameraCollide(target, desired, out);
  assert.ok(kept > 0 && kept < 0.45, `kept ${kept}`);
  const outside = (out.x - wall.x) * fx + (out.z - wall.z) * fz; // signed distance from the wall plane
  assert.ok(outside > 0.05 && outside < 0.6, `camera ${outside.toFixed(2)} m in front of the wall`);
});

test("camera over the roof is not pulled in", () => {
  const target = { x: wall.x + fx * 3, y: b.h + 2, z: wall.z + fz * 3 };
  const desired = { x: wall.x - fx * 4, y: b.h + 4, z: wall.z - fz * 4 };
  const out = { x: 0, y: 0, z: 0 };
  assert.equal(cameraCollide(target, desired, out), 1);
  assert.deepEqual(out, desired);
});

test("camera in open air keeps the desired spot", () => {
  const out = { x: 0, y: 0, z: 0 };
  const target = { x: wall.x + fx * 10, y: 2, z: wall.z + fz * 10 }, desired = { x: wall.x + fx * 5, y: 3, z: wall.z + fz * 5 };
  assert.equal(cameraCollide(target, desired, out), 1);
});

test("pull-in is fast, easing back out is slow", () => {
  const s = camPullSmoother();
  assert.equal(s(1, 1 / 60), 1);
  const inn = s(0.3, 1 / 60);
  assert.ok(inn < 0.5, `pulls in within one frame: ${inn}`);
  let v = s(0.3, 0.5); // settled in
  assert.ok(Math.abs(v - 0.3) < 0.01);
  v = s(1, 1 / 60);
  assert.ok(v > 0.3 && v < 0.4, `eases out: ${v}`);
});

test("collideCircles: a pillar between you and the camera pulls it in front; one you stand in or the boom passes over doesn't", () => {
  const out = { x: 0, y: 0, z: 0 };
  const k = collideCircles({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 1.5, z: 10 }, out, [{ x: 0, z: 5, r: 1 }], 6);
  assert.ok(Math.abs(out.z - (5 - 1 - 0.3)) < 1e-6 && Math.abs(k - 0.37) < 1e-6);
  assert.equal(collideCircles({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 1.5, z: 10 }, out, [{ x: 0, z: 0, r: 1 }], 6), 1);
  assert.equal(collideCircles({ x: 0, y: 4, z: 0 }, { x: 0, y: 4, z: 10 }, out, [{ x: 0, z: 5, r: 1 }], 3), 1);
  assert.equal(collideCircles({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 1.5, z: 10 }, out, [{ x: 0, z: 5, r: 1 }], 6, 0), 1);
});
