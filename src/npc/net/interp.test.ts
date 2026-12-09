import { test } from "node:test";
import assert from "node:assert/strict";
import { createTrack, pushSample, sampleAt } from "./interp";

test("a track is drawn between the two samples around the render time", () => {
  const tr = createTrack(), out = { x: 0, z: 0, ry: 0 };
  pushSample(tr, 1000, 0, 0, 0);
  pushSample(tr, 1100, 10, -4, 0);
  sampleAt(tr, 1025, out);
  assert.equal(out.x, 2.5);
  assert.equal(out.z, -1);
});

test("turning across ±π takes the short way round", () => {
  const tr = createTrack(), out = { x: 0, z: 0, ry: 0 };
  pushSample(tr, 0, 0, 0, 3.0);
  pushSample(tr, 100, 0, 0, -3.0);
  sampleAt(tr, 50, out);
  assert.ok(Math.abs(Math.abs(out.ry) - Math.PI) < 0.2, `ry=${out.ry}`);
});

test("only recent samples are kept; outside them the newest one is shown", () => {
  const tr = createTrack(), out = { x: 0, z: 0, ry: 0 };
  for (let i = 0; i < 20; i++) pushSample(tr, i * 100, i, 0, 0);
  sampleAt(tr, 1850, out);
  assert.equal(out.x, 18.5);
  sampleAt(tr, 100, out);
  assert.equal(out.x, 19, "older samples were dropped");
  sampleAt(tr, 5000, out);
  assert.equal(out.x, 19);
});
