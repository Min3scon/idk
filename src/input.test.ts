import { test } from "node:test";
import assert from "node:assert/strict";
import { ActionMap, DEFAULT_BINDINGS } from "./input";

test("an action is down while any of its bound keys is held", () => {
  const a = new ActionMap({ ...DEFAULT_BINDINGS, interact: ["KeyE", "KeyQ"] });
  assert.equal(a.down("interact"), false);
  a.keyDown("KeyQ");
  assert.equal(a.down("interact"), true);
  a.keyDown("KeyE");
  a.keyUp("KeyQ");
  assert.equal(a.down("interact"), true, "still held through the other binding");
  a.keyUp("KeyE");
  assert.equal(a.down("interact"), false);
});

test("pressed is true only for the frame after a key goes down; holding does not repeat it", () => {
  const a = new ActionMap();
  a.keyDown("KeyF");
  assert.equal(a.pressed("enterVehicle"), false, "edges land at the next frame");
  a.update();
  assert.equal(a.pressed("enterVehicle"), true);
  assert.equal(a.down("enterVehicle"), true);
  a.update();
  assert.equal(a.pressed("enterVehicle"), false, "still held, but no new press");
  assert.equal(a.down("enterVehicle"), true);
});

test("a tap released before the frame still counts as pressed, through any binding", () => {
  const a = new ActionMap();
  a.keyDown("KeyT");
  a.keyUp("KeyT");
  a.update();
  assert.equal(a.pressed("chat"), true, "T is the second chat binding");
  assert.equal(a.down("chat"), false);
  assert.equal(a.pressed("interact"), false);
});

test("one key can drive two actions (Space = jump on foot, handbrake in a car)", () => {
  const a = new ActionMap();
  a.keyDown("Space");
  a.update();
  assert.equal(a.pressed("jump"), true);
  assert.equal(a.down("handbrake"), true);
});

test("reset drops held keys and pending presses", () => {
  const a = new ActionMap();
  a.keyDown("KeyE");
  a.reset();
  a.update();
  assert.equal(a.pressed("interact"), false);
  assert.equal(a.down("interact"), false);
});

test("axis gives a unit-length move direction from the move keys (W = -y)", () => {
  const a = new ActionMap();
  a.keyDown("KeyW");
  a.keyDown("ArrowRight");
  a.update();
  const [x, y] = a.axis();
  assert.ok(Math.abs(x - Math.SQRT1_2) < 1e-9 && Math.abs(y + Math.SQRT1_2) < 1e-9, `got ${x},${y}`);
});
