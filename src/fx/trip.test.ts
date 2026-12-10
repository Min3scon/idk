import { test } from "node:test";
import assert from "node:assert/strict";
import { SOBER, tripAt } from "./trip";

test("potion trips: each effect is felt on screen, in the controls or in the sound, and fades in and out", () => {
  assert.deepEqual(tripAt([], 1, 5, 10), SOBER, "no effects: nothing");
  assert.deepEqual(tripAt(["zoomies"], 1, 0, 20), SOBER, "just drunk: fades in from nothing");
  assert.deepEqual(tripAt(["zoomies"], 1, 20, 0), SOBER, "worn off");
  const zoom = tripAt(["zoomies"], 1, 10, 10);
  assert.ok(zoom.lines > 0.5 && zoom.fisheye > 0.2, "zoomies: speed lines and a fisheye rush");
  assert.equal(zoom.steer, 0);
  assert.ok(Math.abs(tripAt(["moonwalk"], 1, 10, 10).steer - Math.PI) < 1e-9, "moonwalk: the controls go backwards");
  const ice = [0, 1, 2, 3].map((t) => tripAt(["cold_feet"], t, 10, 10).steer);
  assert.ok(new Set(ice.map((s) => s.toFixed(3))).size > 2 && ice.every((s) => Math.abs(s) < 1), "cold feet: the controls drift");
  const floaty = tripAt(["floaty"], 1, 10, 10);
  assert.ok(floaty.slow < 0.8 && floaty.pitch < 0.9, "floaty: slow motion, low sounds");
  assert.ok(tripAt(["squeaky"], 1, 10, 10).pitch > 1.3, "squeaky: a chipmunk world");
  const hues = [0, 1, 2].map((t) => tripAt(["rainbow"], t, 10, 10).hue);
  assert.ok(hues[0] !== hues[1] && hues[1] !== hues[2], "rainbow: the colours keep shifting");
  assert.ok(tripAt(["sneezy"], 1, 10, 10).double > 0, "sneezy: double vision");
  assert.ok(tripAt(["bouncy"], 1.1, 10, 10).wobble > 0, "bouncy: a jelly screen");
  assert.ok(tripAt(["grumpy"], 1, 10, 10).sat < 0.5, "grumpy: a grey mood");
  const fading = tripAt(["floaty"], 1, 19.5, 0.5);
  assert.ok(fading.slow > floaty.slow && fading.slow < 1, "wears off smoothly");
  const mix = tripAt(["zoomies", "rainbow", "moonwalk"], 1, 10, 10);
  assert.ok(mix.lines > 0.5 && mix.steer !== 0 && mix.sat > 1, "effects stack");
});
