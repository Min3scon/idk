import { test } from "node:test";
import assert from "node:assert/strict";
import { CLOSE_MAX, COP_RUN, COP_SPACE, CUFF_R, HANG_R, SWAT_RUN, closeLimit, cuffSpot, hangSpot, driveStep, onto, roadNet } from "./cop";
import { TASER_R } from "../room/wanted";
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

test("cops on foot are slower than a walking player, and the hang-back ring is out of taser range (GitHub #32)", () => {
  const WALK = 4.6; // src/player.ts WALK_SPEED
  assert.ok(COP_RUN < WALK && SWAT_RUN < WALK, `cops ${COP_RUN}, SWAT ${SWAT_RUN} vs walk ${WALK}`);
  assert.ok(HANG_R > TASER_R, "hanging-back cops can't tase");
  assert.equal(CLOSE_MAX, 3);
});

test("closeLimit: only the 3 nearest cops are inside it; fewer than 3 means everyone closes in (GitHub #32)", () => {
  const cops = [9, 2, 7, 4, 3, 12].map((x) => ({ x, z: 0 }));
  const lim = closeLimit(0, 0, cops);
  assert.equal(lim, 4);
  assert.equal(cops.filter((c) => Math.hypot(c.x, c.z) <= lim).length, 3);
  assert.equal(closeLimit(0, 0, [{ x: 1, z: 1 }, { x: 5, z: 0 }]), Infinity);
  assert.equal(closeLimit(0, 0, []), Infinity);
});

test("hangSpot: waits HANG_R out on its own side, moves round the ring off a road, and stays put if it's all road (GitHub #32)", () => {
  const own = hangSpot(0, 10, 0, 0, () => false);
  assert.ok(Math.abs(own.x) < 1e-9 && Math.abs(own.z - HANG_R) < 1e-9, JSON.stringify(own));
  const road = (_x: number, z: number) => z < -1; // the street is south of the player on the pavement
  const off = hangSpot(0.5, -8, 0, 0, road);
  assert.ok(!road(off.x, off.z) && Math.abs(Math.hypot(off.x, off.z) - HANG_R) < 1e-9, JSON.stringify(off));
  const o = { x: 0, z: 0 };
  assert.equal(hangSpot(0, 10, 0, 0, () => false, o), o, "writes into the out object (no allocation per tick)");
  const all = hangSpot(0, -8, 0, 0, () => true);
  assert.ok(Math.abs(all.x) < 1e-9 && Math.abs(all.z + HANG_R) < 1e-9, JSON.stringify(all));
});
