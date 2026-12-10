import { test } from "node:test";
import assert from "node:assert/strict";
import { findRoute, lookAhead, roadGraph, routeLeft } from "./gps";
import { nearestHighway } from "../../shared/terrain";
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

test("Fortune Bay: every place can be routed to from the Lucky Rover in the desert, on roads and highways", () => {
  const g = roadGraph();
  const onAny = (x: number, z: number) => { const h = nearestHighway(x, z); return onRoad(x, z) || h.dist <= h.road.width / 2 + 0.01; };
  for (const p of PLACES) {
    const r = findRoute(g, RV_SPOT.x, RV_SPOT.z, p.door.x, p.door.z);
    assert.ok(r, `no route to ${p.name}`);
    for (const [x, z] of r.points) assert.ok(onAny(x, z), `${p.name}: ${x},${z} off road`);
    assert.ok(Math.hypot(r.points[0][0] - RV_SPOT.x, r.points[0][1] - RV_SPOT.z) < 200, `${p.name}: starts on a desert road`);
  }
});

test("a highway piece at an angle joins the street its end lies on", () => {
  const g = roadGraph([road(0, 0, 0, 100), road(0, 50, -30, 90, 10), road(-30, 90, -60, 100, 10)]);
  const r = findRoute(g, 0, 5, -60, 100)!;
  assert.deepEqual(r.points, [[0, 5], [0, 50], [-30, 90], [-60, 100]]);
});

test("lookAhead: the arrow aims a little way down the route from where you are, not at the end of it", () => {
  const pts: [number, number][] = [[0, 0], [0, 100], [100, 100]];
  // standing near the start: 40 m on along the first leg
  assert.deepEqual(lookAhead(pts, 2, 10, 40).map(Math.round), [0, 50]);
  // round the corner: what's left of leg one, then onto leg two
  assert.deepEqual(lookAhead(pts, 1, 90, 40).map(Math.round), [30, 100]);
  // past the end: the end
  assert.deepEqual(lookAhead(pts, 100, 101, 40).map(Math.round), [100, 100]);
  // remaining distance along the route from the nearest point
  assert.equal(Math.round(routeLeft(pts, 0, 50)), 150);
});
