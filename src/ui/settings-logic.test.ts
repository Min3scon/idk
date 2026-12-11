import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_BINDINGS } from "../input";
import { PRESETS, conflicts, rebind, resetBindings, keyLabel, keyOf } from "./settings-logic";
import { DEFAULT_SETTINGS, parseSettings } from "./settings";

test("rebinding sets one slot and leaves the other alone", () => {
  const b = rebind(DEFAULT_BINDINGS, "sprint", 0, "KeyQ");
  assert.deepEqual(b.sprint, ["KeyQ", "ShiftRight"]);
  assert.deepEqual(DEFAULT_BINDINGS.sprint, ["ShiftLeft", "ShiftRight"], "input not mutated");
});

test("a second slot can be added to an action with one key", () => {
  const b = rebind(DEFAULT_BINDINGS, "jump", 1, "KeyV");
  assert.deepEqual(b.jump, ["Space", "KeyV"]);
});

test("conflicts name the other actions already on that key", () => {
  assert.deepEqual(conflicts(DEFAULT_BINDINGS, "sprint", "KeyE"), ["interact"]);
  assert.deepEqual(conflicts(DEFAULT_BINDINGS, "sprint", "KeyN"), []); // Z is ping (CO1)
  assert.deepEqual(conflicts(DEFAULT_BINDINGS, "sprint", "ShiftLeft"), [], "own key is no conflict");
});

test("reset gives the defaults back as a fresh copy", () => {
  const b = resetBindings();
  assert.deepEqual(b, DEFAULT_BINDINGS);
  b.jump.push("X");
  assert.deepEqual(DEFAULT_BINDINGS.jump, ["Space"]);
});

test("key labels are readable", () => {
  assert.equal(keyLabel("KeyQ"), "Q");
  assert.equal(keyLabel("ShiftLeft"), "Left Shift");
  assert.equal(keyLabel("Mouse2"), "Right Mouse");
  assert.equal(keyLabel(undefined), "Unbound");
});

test("presets map to concrete values; low is safe for a weak PC", () => {
  assert.deepEqual(PRESETS.low, { renderScale: 0.7, drawDistance: 250, shadows: "off", crowdDensity: 0.5, trafficDensity: 0.5 });
  assert.equal(PRESETS.medium.drawDistance, 400);
  assert.equal(PRESETS.high.drawDistance, 600);
  assert.equal(PRESETS.high.shadows, "high");
});

test("saved settings: v1 values carry over, bindings fall back per action, junk is clamped", () => {
  const s = parseSettings({ masterVolume: 0.3, fov: 500, bindings: { sprint: ["KeyQ"], jump: "oops" } });
  assert.equal(s.masterVolume, 0.3);
  assert.equal(s.fov, 100);
  assert.deepEqual(s.bindings.sprint, ["KeyQ"]);
  assert.deepEqual(s.bindings.jump, DEFAULT_BINDINGS.jump);
  assert.deepEqual(s.bindings.map, DEFAULT_BINDINGS.map, "new actions get defaults");
  assert.equal(parseSettings({ drawDistance: 123 }).drawDistance, DEFAULT_SETTINGS.drawDistance);
  assert.equal(parseSettings({ quality: "high" }).quality, "high");
  assert.equal(parseSettings(null).quality, "auto");
});

test("keyOf: prompts name the bound key, and a rebind (a new bindings object) is picked up", () => {
  assert.equal(keyOf(DEFAULT_BINDINGS, "interact"), "E");
  assert.equal(keyOf(DEFAULT_BINDINGS, "enterVehicle"), "F");
  const b = rebind(DEFAULT_BINDINGS, "interact", 0, "KeyQ");
  assert.equal(keyOf(b, "interact"), "Q");
  assert.equal(keyOf(DEFAULT_BINDINGS, "interact"), "E");
});
