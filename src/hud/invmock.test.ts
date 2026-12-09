import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLocal } from "./invmock";

const inv = () => ({ selected: 0, slots: [{ id: "potion" as const, n: 3 }, null, { id: "potion" as const, n: 9 }, { id: "pistol" as const, n: 1 }] });

test("fake inventory: moving onto an empty slot moves, a split moves only n", () => {
  assert.deepEqual(applyLocal(inv(), { t: "inv_move", from: 0, to: 1 }).slots.slice(0, 2), [null, { id: "potion", n: 3 }]);
  assert.deepEqual(applyLocal(inv(), { t: "inv_move", from: 0, to: 1, n: 1 }).slots.slice(0, 2), [{ id: "potion", n: 2 }, { id: "potion", n: 1 }]);
});

test("fake inventory: same items merge up to the stack size, different items swap", () => {
  assert.deepEqual(applyLocal(inv(), { t: "inv_move", from: 0, to: 2 }).slots.slice(0, 3), [{ id: "potion", n: 2 }, null, { id: "potion", n: 10 }]);
  assert.deepEqual(applyLocal(inv(), { t: "inv_move", from: 0, to: 3 }).slots.slice(0, 4), [{ id: "pistol", n: 1 }, null, { id: "potion", n: 9 }, { id: "potion", n: 3 }]);
});

test("fake inventory: use eats one, drop empties the slot, select moves the highlight", () => {
  assert.deepEqual(applyLocal(inv(), { t: "inv_use", slot: 0 }).slots[0], { id: "potion", n: 2 });
  assert.equal(applyLocal(inv(), { t: "inv_drop", slot: 3 }).slots[3], null);
  assert.equal(applyLocal(inv(), { t: "inv_select", slot: 2 }).selected, 2);
});
