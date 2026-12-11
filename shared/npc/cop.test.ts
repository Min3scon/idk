import { test } from "node:test";
import assert from "node:assert/strict";
import { COP_SPACE, CUFF_R, cuffSpot, driveStep, onto, roadNet } from "./cop";
import { ROADS } from "../town";

test("cuffSpot: slot 0 is in front of the player at CUFF_R; a cop behind walks round, never through them", () => {
  // player at the origin facing +z
  const s = cuffSpot(0, 10, 0, 0, 0, 0);
  assert.ok(Math.abs(s.x) < 1e-9 && Math.abs(s.z - CUFF_R) < 1e-9, "slot 0 dead ahead");
  const side = cuffSpot(0, 10, 0, 0, 0, 1);
  assert.ok(Math.abs(Math.hypot(side.x, side.z) - CUFF_R) < 1e-9 && side.x > 0.5, "slot 1 fans out to the side");
  // a cop 1.5 m behind steps round in short chords, every step and the path between stay outside COP_SPACE
  let x = 0.05, z = -1.5;
  for (let i = 0; i < 40; i++) {
    const g = cuffSpot(x, z, 0, 0, 0, 0), d = Math.hypot(g.x - x, g.z - z), step = Math.min(0.24, d);
    for (let f = 0; f <= 1; f += 0.1) assert.ok(Math.hypot(x + ((g.x - x) * step * f) / (d || 1), z + ((g.z - z) * step * f) / (d || 1)) >= COP_SPACE, `step ${i} cuts through the player`);
    if (d < 1e-6) break;
    x += ((g.x - x) / d) * step; z += ((g.z - z) / d) * step;
  }
  assert.ok(z > 1.2 && Math.abs(x) < 0.3, `ended in front (${x.toFixed(2)}, ${z.toFixed(2)})`);
});

test("driveStep: a cruiser on a crossing with the target off both roads drives on, never flips between them (Z18)", () => {
  // The Strip (x 0, along z) x Lucky Lane (z 60, along x): the cruisers parked on that corner for good when the
  // robber was diagonal from it (-20, 104), turning onto the other road every tick.
  const net = roadNet(ROADS);
  for (const seg of [ROADS.findIndex((s) => s.name === "Lucky Lane" && Math.min(s.ax, s.bx) <= 0 && Math.max(s.ax, s.bx) >= 0), ROADS.findIndex((s) => s.name === "The Strip")]) {
    const d = onto(net, 0, 60);
    d.seg = seg; d.u = net.segs[seg].az === net.segs[seg].bz ? 0 : 60; d.speed = 7;
    const start = driveStep(net, d, -20, 104, 34, 1 / 20);
    for (let i = 0; i < 100; i++) driveStep(net, d, -20, 104, 34, 1 / 20);
    const left = Math.hypot(-20 - d.x, 104 - d.z);
    assert.ok(left < start - 20, `seg ${seg}: still ${left.toFixed(1)} m away after 5 s (was ${start.toFixed(1)}) at (${d.x.toFixed(1)}, ${d.z.toFixed(1)})`);
  }
});

test("driveStep: a target far down the other road still gets a U-turn back to the crossing (Z18)", () => {
  const net = roadNet(ROADS), strip = ROADS.findIndex((s) => s.name === "The Strip");
  const d = onto(net, 0, 61); d.seg = strip; d.u = 61; d.speed = 7;
  for (let i = 0; i < 200; i++) driveStep(net, d, -200, 104, 34, 1 / 20);
  assert.ok(d.x < -60, `went west along Lucky Lane, at (${d.x.toFixed(1)}, ${d.z.toFixed(1)})`);
});
