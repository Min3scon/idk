import { test } from "node:test";
import assert from "node:assert/strict";
import { COLLIDERS, overlaps } from "./colliders";
import { FLOOR, SPAWN, TABLES } from "./layout";

const RADIUS = 0.45; // player radius (src/player.ts)
const blocked = (x: number, z: number) => COLLIDERS.some((c) => overlaps(c, x, z, RADIUS));

test("spawn and every seat are clear of all colliders", () => {
  assert.ok(!blocked(SPAWN.x, SPAWN.z), "spawn blocked");
  for (const t of TABLES) t.seats.forEach((s, i) => assert.ok(!blocked(s.x, s.z), `${t.id} seat ${i} blocked`));
});

test("every seat and every table's reach radius can be walked to from spawn", () => {
  const step = 0.15;
  const x0 = FLOOR.minX + RADIUS, z0 = FLOOR.minZ + RADIUS;
  const nx = Math.floor((FLOOR.maxX - RADIUS - x0) / step) + 1, nz = Math.floor((FLOOR.maxZ - RADIUS - z0) / step) + 1;
  const free = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) free[j * nx + i] = blocked(x0 + i * step, z0 + j * step) ? 0 : 1;
  const si = Math.round((SPAWN.x - x0) / step), sj = Math.round((SPAWN.z - z0) / step);
  assert.ok(free[sj * nx + si], "spawn cell blocked");
  const q = [sj * nx + si];
  seen[q[0]] = 1;
  while (q.length) {
    const k = q.pop()!, i = k % nx, j = (k - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const n = b * nx + a;
      if (!seen[n] && free[n]) { seen[n] = 1; q.push(n); }
    }
  }
  const reachable = (x: number, z: number, within: number) => {
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++)
      if (seen[j * nx + i] && Math.hypot(x0 + i * step - x, z0 + j * step - z) <= within) return true;
    return false;
  };
  for (const t of TABLES) {
    assert.ok(reachable(t.x, t.z, t.reach), `${t.id} reach radius unreachable`);
    t.seats.forEach((s, i) => assert.ok(reachable(s.x, s.z, 0.2), `${t.id} seat ${i} unreachable`));
  }
});
