import { test } from "node:test";
import assert from "node:assert/strict";
import { PlayerController } from "./player";
import { TABLES } from "../shared/layout";

test("max speed never exceeds 6.2 with sprint at dt=0.05", () => {
  const p = new PlayerController(-15, 12);
  p.sprint = true;
  for (let i = 0; i < 200; i++) {
    const ox = p.x, oz = p.z;
    const a = i * 0.3;
    p.update(0.05, Math.cos(a) * 1.5, Math.sin(a) * 1.5); // over-length input too
    assert.ok(p.speed <= 6.2, `speed ${p.speed}`);
    assert.ok(Math.hypot(p.x - ox, p.z - oz) / 0.05 <= 6.2 + 1e-9, "displacement speed");
  }
});

test("reaches walk/sprint speeds and stops quickly", () => {
  const p = new PlayerController(0, 10);
  for (let i = 0; i < 10; i++) p.update(0.05, 1, 0);
  assert.ok(Math.abs(p.speed - 4.6) < 1e-6, `walk ${p.speed}`);
  p.sprint = true;
  for (let i = 0; i < 10; i++) p.update(0.05, 1, 0);
  assert.ok(Math.abs(p.speed - 6.0) < 1e-6, `sprint ${p.speed}`);
  for (let i = 0; i < 3; i++) p.update(0.05, 0, 0);
  assert.equal(p.speed, 0);
  const x = p.x;
  p.update(0.05, 0, 0);
  assert.equal(p.x, x);
});

test("jump lands back at y=0 and cannot double jump", () => {
  const p = new PlayerController(0, 10);
  assert.ok(p.grounded);
  p.jump();
  p.update(0.016, 0, 0);
  assert.ok(p.y > 0 && !p.grounded);
  let peak = 0;
  for (let i = 0; i < 10; i++) { p.update(0.016, 0, 0); peak = Math.max(peak, p.y); }
  const vyBefore = p.vy;
  p.jump(); // mid-air: ignored
  p.update(0.016, 0, 0);
  assert.ok(p.vy < vyBefore, "no double jump");
  for (let i = 0; i < 100; i++) { p.update(0.05, 0, 0); peak = Math.max(peak, p.y); }
  assert.equal(p.y, 0);
  assert.ok(p.grounded);
  assert.ok(peak > 1 && peak < 1.5, `peak ${peak}`);
});

test("can't pass through a table", () => {
  const t = TABLES.find((s) => s.id === "poker-1")!;
  const p = new PlayerController(t.x, t.z + t.r + 3);
  p.sprint = true;
  for (let i = 0; i < 200; i++) {
    p.update(0.05, 0, -1);
    assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= t.r + 0.45 - 1e-6, "inside table");
  }
  assert.ok(p.z > t.z, "stayed on near side");
});

test("lean and stepPhase stay in range", () => {
  const p = new PlayerController(0, 10);
  p.sprint = true;
  for (let i = 0; i < 300; i++) {
    const a = i * 0.7;
    p.update(0.05, Math.cos(a), Math.sin(a));
    assert.ok(Math.abs(p.lean) <= 0.25);
    assert.ok(p.stepPhase >= 0 && p.stepPhase < 1);
  }
});
