import { test } from "node:test";
import assert from "node:assert/strict";
import { findRoute, roadGraph } from "./gps";
import { PLACES, RV_SPOT, onRoad, type RoadSeg } from "../../shared/town";

const road = (ax: number, az: number, bx: number, bz: number, width = 12): RoadSeg => ({ ax, az, bx, bz, width, name: "" });
// a "#" with a middle avenue: x = 0, 50, 100 by z = 0, 100
const GRID = roadGraph([road(0, 0, 100, 0), road(0, 100, 100, 100), road(0, 0, 0, 100), road(50, 0, 50, 100), road(100, 0, 100, 100)]);

test("route starts on the road nearest you and follows roads to the target", () => {
  const r = findRoute(GRID, 10, -3, 100, 90)!;
  assert.deepEqual(r.points, [[10, 0], [50, 0], [100, 0], [100, 90]]);
  assert.equal(r.length, 180);
});

test("route takes the shortest way through the junctions", () => {
  const r = findRoute(GRID, 40, 104, 60, 0)!;
  assert.equal(r.length, 120); // across via the middle avenue, not round the outside (200)
  assert.deepEqual(r.points[1], [50, 100]);
});

test("same stretch of road: straight there", () => {
  assert.deepEqual(findRoute(GRID, 60, 1, 90, -1)!.points, [[60, 0], [90, 0]]);
});

test("a side street that stops at the kerb of a main road still joins it", () => {
  const g = roadGraph([road(0, 0, 100, 0, 12), road(30, 6, 30, 80, 8)]);
  const r = findRoute(g, 30, 70, 90, 0)!;
  assert.ok(r, "connected");
  assert.equal(r.length, 70 + 60);
});

test("Fortune Bay: every place can be routed to from the Lucky Rover, on roads", () => {
  const g = roadGraph();
  for (const p of PLACES) {
    const r = findRoute(g, RV_SPOT.x, RV_SPOT.z, p.door.x, p.door.z);
    assert.ok(r, `no route to ${p.name}`);
    for (const [x, z] of r.points) assert.ok(onRoad(x, z), `${p.name}: ${x},${z} off road`);
  }
});
