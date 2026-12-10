import { test } from "node:test";
import assert from "node:assert/strict";
import { findOverlaps, healthShown, weaponShown } from "./layout";

const box = (name: string, left: number, top: number, w: number, h: number) => ({ name, left, top, right: left + w, bottom: top + h });

test("overlaps: reports each intersecting pair once, by name", () => {
  const stars = box("stars", 20, 20, 150, 30);
  const cash = box("cash", 1700, 20, 200, 60);
  const minimap = box("minimap", 20, 860, 200, 200);
  const feed = box("feed", 20, 700, 340, 180); // dips into the minimap
  assert.deepEqual(findOverlaps([stars, cash, minimap, feed]), [["minimap", "feed"]]);
});

test("overlaps: touching edges and empty boxes are not overlaps", () => {
  const a = box("a", 0, 0, 100, 100);
  const b = box("b", 100, 0, 100, 100); // shares the edge x = 100
  const hidden = box("hidden", 50, 50, 0, 0);
  assert.deepEqual(findOverlaps([a, b, hidden]), []);
});

test("health: hidden at full health, shown for 5 s after a hit, always when low or the backpack is open", () => {
  assert.equal(healthShown({ hp: 100, hurtAt: -1e9, now: 0, open: false, always: false }), false);
  assert.equal(healthShown({ hp: 72, hurtAt: 1000, now: 5500, open: false, always: false }), true);
  assert.equal(healthShown({ hp: 72, hurtAt: 1000, now: 6500, open: false, always: false }), false);
  assert.equal(healthShown({ hp: 25, hurtAt: -1e9, now: 9e9, open: false, always: false }), true);
  assert.equal(healthShown({ hp: 100, hurtAt: -1e9, now: 0, open: true, always: false }), true);
  assert.equal(healthShown({ hp: 100, hurtAt: -1e9, now: 0, open: false, always: true }), true);
});

test("weapon: never for empty hands, 3 s after the last aim or shot", () => {
  assert.equal(weaponShown({ armed: false, activeAt: 0, now: 0 }), false);
  assert.equal(weaponShown({ armed: true, activeAt: 1000, now: 3900 }), true);
  assert.equal(weaponShown({ armed: true, activeAt: 1000, now: 4100 }), false);
});
