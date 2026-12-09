// The 2 km city, tested through the public queries of shared/town.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CASINO_DOOR, CASINO_EXIT, CITY_SEED, DEALERSHIP, ROADS, SEA_Z, SIDEWALK_W, TOWN, TOWN_BOUNDS, generateTown,
} from "./town";

test("bounds: about 2 km across with the coast in the south", () => {
  assert.deepEqual(TOWN_BOUNDS, { minX: -1024, maxX: 1024, minZ: -1024, maxZ: 1060 });
  assert.equal(SEA_Z, 980);
});

test("the casino, Lucky Lane, the Strip and the dealership did not move", () => {
  assert.deepEqual(CASINO_DOOR, { x: 0, halfWidth: 3, z: 24.4 });
  assert.deepEqual(CASINO_EXIT, { x: 0, z: 30, ry: 0 });
  assert.deepEqual(DEALERSHIP.plot, { minX: 34, maxX: 86, minZ: 72, maxZ: 118 });
  assert.equal(DEALERSHIP.lot[0].x, 39);
  const lane = ROADS.find((r) => r.name === "Lucky Lane" && r.az === 60 && r.bz === 60 && Math.min(r.ax, r.bx) <= -185 && Math.max(r.ax, r.bx) >= 185);
  assert.ok(lane, "Lucky Lane covers the casino frontage");
  assert.equal(lane.width, 14);
  const strip = ROADS.find((r) => r.name === "The Strip" && r.ax === 0 && r.bx === 0 && Math.min(r.az, r.bz) === 60);
  assert.ok(strip && strip.width === 16, "The Strip starts at Lucky Lane");
  assert.ok(Math.max(strip.az, strip.bz) >= 800, "The Strip runs down to the sea");
});

test("roads are axis aligned, inside the bounds and sized by class", () => {
  for (const r of ROADS) {
    assert.ok(r.ax === r.bx || r.az === r.bz, r.name);
    for (const [x, z] of [[r.ax, r.az], [r.bx, r.bz]]) assert.ok(x > TOWN_BOUNDS.minX && x < TOWN_BOUNDS.maxX && z > TOWN_BOUNDS.minZ && z < SEA_Z, r.name);
    assert.ok(r.width >= 10 && r.width <= 24, `${r.name} ${r.width}`);
  }
  assert.ok(ROADS.some((r) => r.width === 24), "ring highway");
  assert.ok(ROADS.length > 60, `${ROADS.length} roads`);
});

test("every road joins one connected network", () => {
  const parent = ROADS.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const touch = (a: (typeof ROADS)[number], b: (typeof ROADS)[number]) =>
    Math.min(a.ax, a.bx) <= Math.max(b.ax, b.bx) + 0.01 && Math.min(b.ax, b.bx) <= Math.max(a.ax, a.bx) + 0.01 &&
    Math.min(a.az, a.bz) <= Math.max(b.az, b.bz) + 0.01 && Math.min(b.az, b.bz) <= Math.max(a.az, a.bz) + 0.01;
  for (let i = 0; i < ROADS.length; i++) for (let j = i + 1; j < ROADS.length; j++) if (touch(ROADS[i], ROADS[j])) parent[find(i)] = find(j);
  const roots = new Set(ROADS.map((_, i) => find(i)));
  assert.equal(roots.size, 1);
});

test("no building sits on a road or its sidewalks", () => {
  for (const b of TOWN.buildings) {
    for (const r of ROADS) {
      const m = r.width / 2 + SIDEWALK_W;
      const hit = b.x + b.w / 2 > Math.min(r.ax, r.bx) - m && b.x - b.w / 2 < Math.max(r.ax, r.bx) + m &&
        b.z + b.d / 2 > Math.min(r.az, r.bz) - m && b.z - b.d / 2 < Math.max(r.az, r.bz) + m;
      // the casino's own stadium shell and hand-placed strip landmarks follow the same rule
      assert.ok(!hit, `${b.style} at ${b.x.toFixed(1)},${b.z.toFixed(1)} on ${r.name}`);
    }
  }
});

test("generation is deterministic from the seed and fast", () => {
  const t0 = performance.now();
  const again = generateTown(CITY_SEED);
  const ms = performance.now() - t0;
  assert.deepEqual(again, TOWN);
  assert.ok(ms < 150, `${ms.toFixed(1)} ms`);
});
