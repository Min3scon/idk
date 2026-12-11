import { test } from "node:test";
import assert from "node:assert/strict";
import { PlayerController } from "./player";
import { SPAWN, TABLES } from "../shared/layout";
import { COLLIDERS, overlaps } from "../shared/colliders";
import { offLand } from "../shared/town";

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
    p.update(0.05, -1, 0);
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

test("can't walk into a slot machine cabinet", () => {
  const t = TABLES.find((s) => s.id === "slots-7")!;
  const p = new PlayerController(t.seats[0].x, t.seats[0].z);
  p.sprint = true;
  for (let i = 0; i < 100; i++) {
    p.update(0.05, -1, 0);
    assert.ok(!COLLIDERS.some((c) => overlaps(c, p.x, p.z, 0.45 - 1e-6)), `inside a collider at ${p.x},${p.z}`);
  }
  assert.ok(p.z >= t.z + 0.85 + 0.45 - 1e-6, `entered cabinet: z=${p.z}`);
});

test("slides along a box edge instead of sticking", () => {
  const t = TABLES.find((s) => s.id === "dice-1")!; // box x ±1.0, z -0.78..0.7
  const p = new PlayerController(t.x - 0.5, t.z + 1.5);
  for (let i = 0; i < 6; i++) p.update(0.05, 0.5, -1); // into the front face at an angle
  assert.ok(Math.abs(p.z - (t.z + 0.7 + 0.45)) < 1e-6, `resting on the face: z=${p.z}`);
  const x = p.x;
  for (let i = 0; i < 6; i++) p.update(0.05, 0.5, -1);
  assert.ok(p.x > x + 0.5, "slid along the edge");
  assert.ok(Math.abs(p.z - (t.z + 0.7 + 0.45)) < 1e-6, "no jitter off the face");
});

test("corner between two colliders doesn't jitter or tunnel", () => {
  const p = new PlayerController(31.3 - 1.5, 4); // below the broken slot row, east wall
  p.sprint = true;
  const xs: number[] = [];
  for (let i = 0; i < 60; i++) {
    p.update(1 / 60, 1, 1);
    xs.push(p.x);
    assert.ok(!COLLIDERS.some((c) => overlaps(c, p.x, p.z, 0.45 - 1e-6)), `inside a collider at ${p.x},${p.z}`);
  }
  const tail = xs.slice(-10);
  assert.ok(Math.max(...tail) - Math.min(...tail) < 1e-6, "settled in the corner without jitter");
});

test("spawn and every seat are rest positions (not pushed out)", () => {
  for (const s of [SPAWN, ...TABLES.flatMap((t) => t.seats)]) {
    const p = new PlayerController(s.x, s.z);
    p.update(0.05, 0, 0);
    assert.ok(Math.abs(p.x - s.x) < 1e-9 && Math.abs(p.z - s.z) < 1e-9, `pushed from ${s.x},${s.z}`);
  }
});

// ---- vaulting (Z4): low town colliders carry a height; a jump that clears it carries you over, a building never
import { PLACES, TOWN_BUILDINGS, TOWN_COLLIDERS, TOWN_PROPS } from "../shared/town";

function runAt(p: PlayerController, dx: number, dz: number, jumpAt: number, secs: number) {
  p.sprint = true;
  for (let i = 0; i < secs * 60; i++) {
    if (i === Math.round(jumpAt * 60)) p.jump();
    p.update(1 / 60, dx, dz);
  }
}

test("a fence panel blocks a walk but a jump vaults it", () => {
  const f = TOWN_PROPS.find((k) => k.kind === "fence")!;
  const c = TOWN_COLLIDERS.find((k) => k.kind === "box" && f.x > k.minX && f.x < k.maxX && f.z > k.minZ && f.z < k.maxZ)!;
  assert.ok(c.h && c.h < 1.25, `fence height ${c.h}`);
  const alongX = c.kind === "box" && c.maxX - c.minX > c.maxZ - c.minZ;
  const [ax, az] = alongX ? [0, 1] : [1, 0]; // across the panel
  const walk = new PlayerController(f.x - ax * 1.5, f.z - az * 1.5);
  runAt(walk, ax, az, 99, 1.5);
  assert.ok((walk.x - f.x) * ax + (walk.z - f.z) * az < 0, "walked through the fence");
  const hop = new PlayerController(f.x - ax * 1.5, f.z - az * 1.5);
  runAt(hop, ax, az, 0.05, 1.5);
  assert.ok((hop.x - f.x) * ax + (hop.z - f.z) * az > 0.6, "vaulted to the far side");
  assert.ok(hop.takeVault(), "the vault is reported once");
  assert.ok(!hop.takeVault());
});

test("a jump never carries you through a building wall", () => {
  const door = PLACES.find((p) => p.kind === "convenience")!;
  const b = TOWN_BUILDINGS.find((k) => Math.abs(k.x - door.x) < 0.01 && Math.abs(k.z - door.z) < 0.01)!;
  const dx = b.x - door.door.x, dz = b.z - door.door.z, d = Math.hypot(dx, dz);
  const p = new PlayerController(door.door.x, door.door.z);
  for (let i = 0; i < 4; i++) runAt(p, dx / d, dz / d, 0.02, 0.8);
  assert.ok(Math.abs(p.x - b.x) > b.w / 2 || Math.abs(p.z - b.z) > b.d / 2, "inside the building");
  assert.ok(!p.takeVault());
});

test("Z19: the sea walls keep you on land but never keep you out of it", () => {
  const p = new PlayerController(1300, 900); // out in the sea east of the docks, behind the island's water wall
  assert.ok(offLand(p.x, p.z));
  for (let i = 0; i < 400 && offLand(p.x, p.z); i++) p.update(0.05, -1, 0);
  assert.ok(!offLand(p.x, p.z), `walked back onto land, at ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  const q = new PlayerController(1220, 900);
  for (let i = 0; i < 400; i++) q.update(0.05, 1, 0);
  assert.ok(q.x < 1270, `the wall (x ~1265) stops you walking out to sea: at ${q.x.toFixed(1)}`);
});
