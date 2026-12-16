import { test } from "node:test";
import assert from "node:assert/strict";
import { B, DESKS, SPOTS, blockers, clear, findPath, free, studioInterior } from "./room";

test("every spot is stood at (or hopped into from) open floor, apart from the others", () => {
  for (const s of SPOTS) {
    assert.ok(free(s.ax, s.az), `${s.id} approach (${s.ax.toFixed(2)}, ${s.az.toFixed(2)}) is inside furniture`);
    assert.ok(s.x > B.minX && s.x < B.maxX && s.z > B.minZ && s.z < B.maxZ, s.id);
    for (const o of SPOTS) if (o !== s) assert.ok(Math.hypot(o.ax - s.ax, o.az - s.az) > 0.45, `${s.id} and ${o.id} share a spot`);
  }
});

test("a seat is never on open floor: you hop in from beside it (no walking through chairs)", () => {
  for (const s of SPOTS.filter((s) => s.seat)) {
    assert.ok(!free(s.x, s.z), `${s.id} seat should be in its furniture`);
    assert.ok(Math.hypot(s.ax - s.x, s.az - s.z) < 0.95, `${s.id} hop is short`);
  }
});

test("everyone can walk between any two spots without touching furniture, walls or glass", () => {
  let n = 0;
  for (const a of SPOTS) for (const b of SPOTS) {
    if (a === b) continue;
    const p = findPath(a.ax, a.az, b.ax, b.az);
    assert.deepEqual(p.slice(-2), [b.ax, b.az], `${a.id} -> ${b.id} ends at the spot`);
    let x = a.ax, z = a.az;
    for (let i = 0; i < p.length; i += 2) {
      assert.ok(clear(x, z, p[i], p[i + 1]), `${a.id} -> ${b.id} leg ${i / 2} cuts through something`);
      x = p[i]; z = p[i + 1];
    }
    n++;
  }
  assert.equal(n, SPOTS.length * (SPOTS.length - 1));
});

test("the room is the game's apartment: ten desks, the front door, the window side open for the glass", () => {
  const it = studioInterior();
  assert.equal(it.kind, "apartment");
  assert.equal(DESKS.length, 10);
  assert.equal(it.doors.length, 1);
  assert.ok(!it.walls.some((w) => w.maxZ < B.minZ + 0.5 && w.maxX - w.minX > 0.5), "no wall on the window side, just corner posts");
  assert.ok(blockers.some((w) => w.maxZ < B.minZ + 0.5), "but nobody walks through the glass");
});
