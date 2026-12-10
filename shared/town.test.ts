import { test } from "node:test";
import assert from "node:assert/strict";
import { COLLIDERS, overlaps, type Collider } from "./colliders";
import { SPAWN } from "./layout";
import { CASINO_EXIT, DEALERSHIP, ROADS, TOWN_BOUNDS, TOWN_BUILDINGS, TOWN_COLLIDERS, isIndoors, randomSidewalkPoint, townCollidersNear } from "./town";

const R = 0.35;
const TB = TOWN_BOUNDS;
// flood fill window: the old 400 m town around the casino (the rest of the city is checked in city.test.ts)
const B = { minX: -260, maxX: 260, minZ: -270, maxZ: 330 };
const W = B.maxX - B.minX + 1, H = B.maxZ - B.minZ + 1;
const blockedAt = (x: number, z: number) => {
  if (x - R < TB.minX || x + R > TB.maxX || z - R < TB.minZ || z + R > TB.maxZ) return true;
  for (const c of townCollidersNear(x, z, R)) if (overlaps(c, x, z, R)) return true;
  if (isIndoors(x, z) || Math.abs(x) < 40 && z < 30) for (const c of COLLIDERS) if (overlaps(c, x, z, R)) return true;
  return false;
};

// flood fill over a 1 m grid from the casino spawn
const reach = new Uint8Array(W * H);
{
  const ix = (x: number, z: number) => (x - B.minX) + (z - B.minZ) * W;
  const q: number[] = [Math.round(SPAWN.x), Math.round(SPAWN.z)];
  reach[ix(q[0], q[1])] = 1;
  for (let h = 0; h < q.length; h += 2) {
    const x = q[h], z = q[h + 1];
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < B.minX || nx > B.maxX || nz < B.minZ || nz > B.maxZ) continue;
      const k = ix(nx, nz);
      if (reach[k]) continue;
      if (blockedAt(nx, nz)) { reach[k] = 2; continue; }
      reach[k] = 1; q.push(nx, nz);
    }
  }
}
const reachable = (x: number, z: number) => {
  // nearest grid cell that is reachable within 1 m
  for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const gx = Math.round(x) + dx, gz = Math.round(z) + dz;
    if (reach[(gx - B.minX) + (gz - B.minZ) * W] === 1) return true;
  }
  return false;
};

test("casino exit and every dealership slot are reachable on foot from the casino spawn", () => {
  assert.ok(reachable(CASINO_EXIT.x, CASINO_EXIT.z), "casino exit");
  for (const s of DEALERSHIP.lot) assert.ok(reachable(s.x, s.z), `lot slot ${s.x},${s.z}`);
  const sr = DEALERSHIP.showroom;
  assert.ok(reachable((sr.minX + sr.maxX) / 2, sr.maxZ + 2), "in front of the showroom");
});

test("roads are not blocked by colliders", () => {
  for (const r of ROADS) {
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az), ux = (r.bx - r.ax) / len, uz = (r.bz - r.az) / len;
    for (let s = 0; s <= len; s += 2) for (let w = -r.width / 2 + 0.5; w <= r.width / 2 - 0.5; w += 1) {
      const x = r.ax + ux * s - uz * w, z = r.az + uz * s + ux * w;
      const hit = townCollidersNear(x, z, R).find((c) => overlaps(c, x, z, R));
      assert.equal(hit, undefined, `${r.name} blocked at ${x.toFixed(1)},${z.toFixed(1)}`);
      if (x > B.minX + 2 && x < B.maxX - 2 && z > B.minZ + 2 && z < B.maxZ - 2) assert.ok(reachable(x, z), `${r.name} unreachable at ${x.toFixed(1)},${z.toFixed(1)}`);
    }
  }
});

test("dealership plot has no town colliders on it", () => {
  const p = DEALERSHIP.plot;
  const inPlot = (c: Collider) => c.kind === "box"
    ? c.minX < p.maxX && c.maxX > p.minX && c.minZ < p.maxZ && c.maxZ > p.minZ
    : c.x + c.r > p.minX && c.x - c.r < p.maxX && c.z + c.r > p.minZ && c.z - c.r < p.maxZ;
  assert.deepEqual(TOWN_COLLIDERS.filter(inPlot), []);
  for (const s of DEALERSHIP.lot) assert.ok(s.x > p.minX && s.x < p.maxX && s.z > p.minZ && s.z < p.maxZ);
});

test("bounds contain everything", () => {
  const inB = (x: number, z: number) => x >= TB.minX && x <= TB.maxX && z >= TB.minZ && z <= TB.maxZ;
  for (const c of TOWN_COLLIDERS) {
    if (c.kind === "box") assert.ok(inB(c.minX, c.minZ) && inB(c.maxX, c.maxZ), JSON.stringify(c));
    else assert.ok(inB(c.x - c.r, c.z - c.r) && inB(c.x + c.r, c.z + c.r), JSON.stringify(c));
  }
  for (const r of ROADS) assert.ok(inB(r.ax, r.az) && inB(r.bx, r.bz), r.name);
  for (const b of TOWN_BUILDINGS) assert.ok(inB(b.x - b.w / 2, b.z - b.d / 2) && inB(b.x + b.w / 2, b.z + b.d / 2));
  assert.ok(inB(CASINO_EXIT.x, CASINO_EXIT.z));
});

test("indoors / outdoors and the broad phase agree with a brute-force check", () => {
  assert.ok(isIndoors(SPAWN.x, SPAWN.z));
  assert.ok(!isIndoors(CASINO_EXIT.x, CASINO_EXIT.z));
  for (let i = 0; i < 3000; i++) {
    const x = TB.minX + Math.random() * (TB.maxX - TB.minX), z = TB.minZ + Math.random() * (TB.maxZ - TB.minZ);
    const brute = TOWN_COLLIDERS.some((c) => overlaps(c, x, z, R));
    const fast = townCollidersNear(x, z, R).some((c) => overlaps(c, x, z, R));
    assert.equal(fast, brute, `${x},${z}`);
  }
  for (let i = 0; i < 200; i++) { const p = randomSidewalkPoint(); assert.ok(!townCollidersNear(p.x, p.z, R).some((c) => overlaps(c, p.x, p.z, R))); }
});
