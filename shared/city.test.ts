// The 2 km city, tested through the public queries of shared/town.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CASINO_DOOR, CASINO_EXIT, CITY_BOUNDS, CITY_SEED, DEALERSHIP, PLACES, ROADS, SEA_Z, SIDEWALKS, SIDEWALK_W, TOWN, TOWN_BOUNDS,
  CHUNK, CHUNKS_X, CHUNKS_Z, TOWN_CHUNKS, chunkIndex, generateTown, placeAt, placesNear, townBlocked,
} from "./town";

test("bounds: a 2 km city with the coast in the south, on an island about 5 km across", () => {
  assert.deepEqual(CITY_BOUNDS, { minX: -1024, maxX: 1024, minZ: -1024, maxZ: 1060 });
  assert.ok(TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX > 4500 && TOWN_BOUNDS.maxX < 3500, "the island, clear of the interiors at x 3800+");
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
  // 50 ms typical; the slack keeps it green on a busy machine while still catching a 10x regression.
  assert.ok(ms < 500, `${ms.toFixed(1)} ms`);
});

// ---------------------------------------------------------------- places
const SHOPS = ["convenience", "gun", "clothes", "shoes", "diner", "bar", "jeweller", "barber", "bank", "spray", "chop", "realestate", "sharkOffice", "gas", "hospital", "police"];

test("place counts per kind are within the planned ranges", () => {
  const want: Record<string, [number, number]> = {
    convenience: [8, 8], gun: [3, 3], clothes: [3, 3], shoes: [2, 2], diner: [4, 4], bar: [3, 3], jeweller: [1, 1], barber: [2, 2],
    bank: [3, 3], atm: [25, 35], gas: [5, 5], spray: [3, 3], chop: [1, 1], hospital: [2, 2], police: [3, 3], realestate: [1, 1],
    house: [35, 45], sharkOffice: [1, 1], casino: [1, 1], dealership: [1, 1], pawn: [1, 1], hardware: [1, 1], garden: [1, 1],
  };
  const got: Record<string, number> = {};
  for (const p of PLACES) got[p.kind] = (got[p.kind] ?? 0) + 1;
  for (const k of Object.keys(got)) assert.ok(k in want, `unknown kind ${k}`);
  for (const [k, [lo, hi]] of Object.entries(want)) assert.ok((got[k] ?? 0) >= lo && (got[k] ?? 0) <= hi, `${k}: ${got[k] ?? 0}`);
  assert.equal(new Set(PLACES.map((p) => p.id)).size, PLACES.length, "ids are unique");
  assert.equal(PLACES.find((p) => p.kind === "sharkOffice")?.district, "oldtown");
});

test("every place's door is on or next to a sidewalk and not inside a collider", () => {
  for (const p of PLACES) {
    assert.ok(!townBlocked(p.door.x, p.door.z, 0.3), `${p.id} ${p.name} door blocked`);
    if (p.kind === "casino") continue; // its doors open onto the forecourt plaza, which meets Lucky Lane
    let best = Infinity;
    for (const s of SIDEWALKS) {
      const dx = s.bx - s.ax, dz = s.bz - s.az, l2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((p.door.x - s.ax) * dx + (p.door.z - s.az) * dz) / l2));
      best = Math.min(best, Math.hypot(p.door.x - s.ax - dx * t, p.door.z - s.az - dz * t) - SIDEWALK_W / 2);
    }
    assert.ok(best <= 8, `${p.id} ${p.name} door ${best.toFixed(1)} m from a sidewalk`);
  }
});

test("shops are signed with their name; houses for sale cost more in nicer districts", () => {
  for (const p of PLACES.filter((q) => SHOPS.includes(q.kind))) {
    assert.ok(TOWN.buildings.some((b) => b.sign?.startsWith(p.name) && Math.abs(b.x - p.x) < 0.01 && Math.abs(b.z - p.z) < 0.01), `${p.id} ${p.name} has no signed building`);
  }
  const avg = (d: string) => { const h = PLACES.filter((p) => p.kind === "house" && p.district === d); return h.reduce((s, p) => s + p.price!, 0) / h.length; };
  for (const p of PLACES) assert.equal(p.price !== undefined, p.kind === "house", p.id);
  assert.ok(avg("outskirts") < avg("suburb") && avg("suburb") < avg("hills"));
});

test("placeAt and placesNear find places", () => {
  for (const p of PLACES) {
    if (p.kind !== "atm") assert.equal(placeAt(p.lot.x, p.lot.z)?.id, p.id, p.id);
    assert.ok(placesNear(p.door.x, p.door.z, 2).includes(p), p.id);
  }
  assert.equal(placeAt(0, 1040 - 30), undefined, "nothing in the sea");
  assert.equal(placeAt(0, 0)?.kind, "casino");
});

// ---------------------------------------------------------------- chunks
test("chunks list every building and prop once, by position, and every area where it overlaps", () => {
  assert.equal(CHUNK, 128);
  assert.equal(TOWN_CHUNKS.length, CHUNKS_X * CHUNKS_Z);
  const seenB = new Uint8Array(TOWN.buildings.length), seenP = new Uint8Array(TOWN.props.length);
  TOWN_CHUNKS.forEach((c, k) => {
    assert.equal(chunkIndex(c.minX + 1, c.minZ + 1), k);
    for (const i of c.buildings) { seenB[i]++; assert.equal(chunkIndex(TOWN.buildings[i].x, TOWN.buildings[i].z), k); }
    for (const i of c.props) { seenP[i]++; assert.equal(chunkIndex(TOWN.props[i].x, TOWN.props[i].z), k); }
    for (const i of c.areas) { const a = TOWN.areas[i]; assert.ok(a.maxX > c.minX && a.minX < c.minX + CHUNK && a.maxZ > c.minZ && a.minZ < c.minZ + CHUNK); }
  });
  assert.ok(seenB.every((n) => n === 1) && seenP.every((n) => n === 1));
  TOWN.areas.forEach((a, i) => assert.ok(TOWN_CHUNKS[chunkIndex((a.minX + a.maxX) / 2, (a.minZ + a.maxZ) / 2)].areas.includes(i)));
});

test("RV_SPOT: new runs start at the desert camp, on flat clear ground, a drive away from town", async () => {
  const { RV_SPOT, TOWN_PLACES, districtOf, isIndoors } = await import("./town");
  const { PAD, groundY } = await import("./terrain");
  assert.equal(districtOf(RV_SPOT.x, RV_SPOT.z), "desert");
  assert.ok(Math.hypot(RV_SPOT.x - PAD.x, RV_SPOT.z - PAD.z) < PAD.r - 60, "in the middle of the flat camp");
  assert.ok(RV_SPOT.x < CITY_BOUNDS.minX - 1000, "well outside the city");
  for (const [dx, dz] of [[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]]) assert.equal(groundY(RV_SPOT.x + dx, RV_SPOT.z + dz), 0);
  for (const [dx, dz] of [[0, 0], [6, 3], [-6, 3], [0, -6]]) assert.equal(townBlocked(RV_SPOT.x + dx, RV_SPOT.z + dz, 4), false, "room for the RV, the camp and the crew");
  assert.equal(isIndoors(RV_SPOT.x, RV_SPOT.z), false);
  assert.ok(Number.isFinite(RV_SPOT.ry));
  assert.ok(TOWN_PLACES.some((p) => p.name === "Shady Acres Trailer Park"), "the trailer park is still in town");
});
