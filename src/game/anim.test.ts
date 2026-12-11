// Which body animation a player shows, from where they are and how fast they move.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseAnim } from "./anim";

test("on foot: idle when still, walk at walking pace, run when sprinting fast", () => {
  assert.equal(chooseAnim({ speed: 0 }), "idle");
  assert.equal(chooseAnim({ speed: 4.6 }), "walk");
  assert.equal(chooseAnim({ speed: 6 }), "run");
});

test("seated at a table or riding as a passenger: sit; in the driver's seat: drive", () => {
  assert.equal(chooseAnim({ speed: 0, seat: "table" }), "sit");
  assert.equal(chooseAnim({ speed: 9, seat: "passenger" }), "sit");
  assert.equal(chooseAnim({ speed: 9, seat: "driver" }), "drive");
});

test("sneaking on foot: the tiptoe crouch, still or moving; a seat wins", () => {
  assert.equal(chooseAnim({ speed: 0, sneak: true }), "sneak");
  assert.equal(chooseAnim({ speed: 2, sneak: true }), "sneak");
  assert.equal(chooseAnim({ speed: 0, seat: "table", sneak: true }), "sit");
});
