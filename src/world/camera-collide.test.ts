import { test } from "node:test";
import assert from "node:assert/strict";
import { addOverhead, cameraCollide, camPullSmoother, collideCircles, overheadDip } from "./camera-collide";
import { TOWN_BUILDINGS, TOWN_PROPS } from "../../shared/town";

// a tall building, and the outward normal of its front wall
const b = TOWN_BUILDINGS.find((q) => q.h > 10 && q.style !== "stadium")!;
const fx = [0, 1, 0, -1][b.front], fz = [1, 0, -1, 0][b.front];
const half = b.front % 2 === 0 ? b.d / 2 : b.w / 2;
const wall = { x: b.x + fx * half, z: b.z + fz * half };

test("camera behind a wall is pulled in front of it", () => {
  const target = { x: wall.x + fx * 3, y: 2, z: wall.z + fz * 3 };
  const desired = { x: wall.x - fx * 4, y: 3, z: wall.z - fz * 4 }; // 4 m inside the building
  const out = { x: 0, y: 0, z: 0 };
  const kept = cameraCollide(target, desired, out);
  assert.ok(kept > 0 && kept < 0.45, `kept ${kept}`);
  const outside = (out.x - wall.x) * fx + (out.z - wall.z) * fz; // signed distance from the wall plane
  assert.ok(outside > 0.05 && outside < 0.6, `camera ${outside.toFixed(2)} m in front of the wall`);
});

test("camera over the roof is not pulled in", () => {
  const target = { x: wall.x + fx * 3, y: b.h + 2, z: wall.z + fz * 3 };
  const desired = { x: wall.x - fx * 4, y: b.h + 4, z: wall.z - fz * 4 };
  const out = { x: 0, y: 0, z: 0 };
  assert.equal(cameraCollide(target, desired, out), 1);
  assert.deepEqual(out, desired);
});

test("camera in open air keeps the desired spot", () => {
  const out = { x: 0, y: 0, z: 0 };
  const target = { x: wall.x + fx * 10, y: 2, z: wall.z + fz * 10 }, desired = { x: wall.x + fx * 5, y: 3, z: wall.z + fz * 5 };
  assert.equal(cameraCollide(target, desired, out), 1);
});

test("pull-in is fast, easing back out is slow", () => {
  const s = camPullSmoother();
  assert.equal(s(1, 1 / 60), 1);
  const inn = s(0.3, 1 / 60);
  assert.ok(inn < 0.5, `pulls in within one frame: ${inn}`);
  let v = s(0.3, 0.5); // settled in
  assert.ok(Math.abs(v - 0.3) < 0.01);
  v = s(1, 1 / 60);
  assert.ok(v > 0.3 && v < 0.4, `eases out: ${v}`);
});

test("collideCircles: a pillar between you and the camera pulls it in front; one you stand in or the boom passes over doesn't", () => {
  const out = { x: 0, y: 0, z: 0 };
  const k = collideCircles({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 1.5, z: 10 }, out, [{ x: 0, z: 5, r: 1 }], 6);
  assert.ok(Math.abs(out.z - (5 - 1 - 0.45)) < 1e-6 && Math.abs(k - 0.355) < 1e-6);
  assert.equal(collideCircles({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 1.5, z: 10 }, out, [{ x: 0, z: 0, r: 1 }], 6), 1);
  assert.equal(collideCircles({ x: 0, y: 4, z: 0 }, { x: 0, y: 4, z: 10 }, out, [{ x: 0, z: 5, r: 1 }], 3), 1);
  assert.equal(collideCircles({ x: 0, y: 1.5, z: 0 }, { x: 0, y: 1.5, z: 10 }, out, [{ x: 0, z: 5, r: 1 }], 6, 0), 1);
});

test("hugging a wall (inside its padding) the camera still stops at the wall, never behind it", () => {
  const target = { x: wall.x + fx * 0.3, y: 2, z: wall.z + fz * 0.3 };
  const desired = { x: wall.x - fx * 4, y: 3, z: wall.z - fz * 4 };
  const out = { x: 0, y: 0, z: 0 };
  assert.ok(cameraCollide(target, desired, out) < 0.1);
  assert.ok((out.x - wall.x) * fx + (out.z - wall.z) * fz >= -1e-6, "not inside the building");
});

test("props: a boom through a lamp head or a tree canopy is pulled in front of it; under a canopy the boom stops below it", async () => {
  const { TOWN_PROPS } = await import("../../shared/town");
  const out = { x: 0, y: 0, z: 0 };
  const lamp = TOWN_PROPS.find((p) => p.kind === "lamp")!;
  // a boom at head height that sweeps round the pole at 5 m: one of the eight directions passes through the head
  let hit = 0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2, from = { x: lamp.x + Math.sin(a) * 4, y: 5.1, z: lamp.z + Math.cos(a) * 4 };
    if (cameraCollide(from, { x: lamp.x - Math.sin(a) * 4, y: 5.1, z: lamp.z - Math.cos(a) * 4 }, out) < 0.6) hit++;
  }
  assert.ok(hit >= 1, `lamp hits ${hit}`);
  const tree = TOWN_PROPS.find((p) => p.kind === "tree")!;
  const k = cameraCollide({ x: tree.x, y: 1.5, z: tree.z + 0.6 }, { x: tree.x, y: 6.5 * tree.s, z: tree.z + 0.6 }, out);
  assert.ok(k < 0.3 && out.y < 1.8 * tree.s, `under the canopy: kept ${k.toFixed(2)}, y ${out.y.toFixed(2)}`);
});

test("The House's neon arch: a boom through its leg stops in front of it, one under it passes", () => {
  const out = { x: 0, y: 0, z: 0 };
  assert.ok(cameraCollide({ x: 3.95, y: 1.6, z: 29 }, { x: 3.95, y: 2.5, z: 34 }, out) < 0.4); // through the leg
  assert.equal(cameraCollide({ x: 0, y: 1.6, z: 29 }, { x: 0, y: 2.5, z: 34 }, out), 1); // under the top of the arch
});

test("overhead slab maths: hit from below, above and the side; missed under or beside it; a head inside sees the bare box", () => {
  // a 10 x 10 slab 4..5 m up, far out of town
  addOverhead(5000, 5000, 0, -5, 5, 4, 5, -5, 5);
  const out = { x: 0, y: 0, z: 0 };
  // from below: stops SLAB_PAD (0.35) under it
  assert.ok(Math.abs(cameraCollide({ x: 5000, y: 1.5, z: 5000 }, { x: 5000, y: 9.5, z: 5000 }, out) - (4 - 0.35 - 1.5) / 8) < 1e-6);
  // from above
  assert.ok(Math.abs(cameraCollide({ x: 5000, y: 9, z: 5000 }, { x: 5000, y: 1, z: 5000 }, out) - (9 - 5.35) / 8) < 1e-6);
  // from the side at its height
  assert.ok(Math.abs(cameraCollide({ x: 4990, y: 4.5, z: 5000 }, { x: 5000, y: 4.5, z: 5000 }, out) - (10 - 5 - 0.35) / 10) < 1e-6);
  // a boom under it or beside it
  assert.equal(cameraCollide({ x: 5000, y: 1.5, z: 5000 }, { x: 4990, y: 3.4, z: 5000 }, out), 1);
  assert.equal(cameraCollide({ x: 4990, y: 1.5, z: 5000 }, { x: 4990, y: 9, z: 5000 }, out), 1);
  // a head inside the padding (just under it) still stops at the bare box, never above it
  const k = cameraCollide({ x: 5000, y: 3.9, z: 5000 }, { x: 5000, y: 7.9, z: 5000 }, out);
  assert.ok(Math.abs(out.y - 4) < 1e-6 && k < 0.05, `k ${k}`);
});

test("overheadDip: under an overhead the boom keeps only the rise that passes under it, smoothly as it leaves the edge", () => {
  addOverhead(6000, 6000, 0, -5, 5, 4, 5, -5, 5);
  const cap = 4 - 0.35 - 0.05;
  const head = { x: 6000, y: 1.5, z: 6000 };
  // boom ends under it: the camera may rise only to the cap
  const f = overheadDip(head, { x: 6003, y: 7.5, z: 6000 });
  assert.ok(Math.abs(1.5 + 6 * f - cap) < 1e-6, `f ${f}`);
  // boom leaves the footprint (padded edge at 5.35 m) half way: its height there is held to the cap
  const g = overheadDip(head, { x: 6010.7, y: 7.5, z: 6000 });
  assert.ok(Math.abs(1.5 + 6 * g * 0.5 - cap) < 1e-6, `g ${g}`);
  // further out the dip shrinks: continuous, no snap
  assert.ok(overheadDip(head, { x: 6020, y: 7.5, z: 6000 }) > g);
  // the dipped boom clears the slab
  const out = { x: 0, y: 0, z: 0 };
  assert.equal(cameraCollide(head, { x: 6010.7, y: 1.5 + 6 * g, z: 6000 }, out), 1);
  // not under it, and the boom meets it from the side or goes over: no dip (cameraCollide's job)
  assert.equal(overheadDip({ x: 5990, y: 1.5, z: 6000 }, { x: 5980, y: 7.5, z: 6000 }), 1);
  assert.equal(overheadDip({ x: 5990, y: 4.5, z: 6000 }, { x: 6000, y: 6, z: 6000 }), 1);
  // a boom heading down never dips
  assert.equal(overheadDip({ x: 6000, y: 3, z: 6000 }, { x: 6003, y: 2, z: 6000 }), 1);
});

test("the petrol station canopy: on foot and from a car's chase camera the camera dips under it, never through it", () => {
  const posts = TOWN_PROPS.filter((p) => p.kind === "canopyPost");
  assert.ok(posts.length >= 4);
  // one canopy: the four posts round the first one
  const p0 = posts[0], four = posts.filter((p) => Math.abs(p.x - p0.x) <= 20 && Math.abs(p.z - p0.z) <= 12).slice(0, 4);
  const cx = four.reduce((a, p) => a + p.x, 0) / 4, cz = four.reduce((a, p) => a + p.z, 0) / 4;
  const out = { x: 0, y: 0, z: 0 };
  for (const [back, high] of [[6, 4.5], [8, 6.5], [12.5, 5.6]]) { // on foot, pitched up, the RV's chase camera
    const head = { x: cx, y: 1.55, z: cz }, want = { x: cx + back, y: 1.55 + high, z: cz };
    assert.ok(cameraCollide(head, want, out) < 1, `without the dip the boom hits the canopy (${back}, ${high})`);
    const f = overheadDip(head, want);
    const dipped = { x: want.x, y: 1.55 + high * f, z: want.z };
    assert.ok(dipped.y < want.y - 0.3, `dipped to ${dipped.y.toFixed(2)}`);
    assert.equal(cameraCollide(head, dipped, out), 1, "the dipped boom is clear");
  }
});

test("pitched roofs, porch roofs and shop awnings are overheads too", () => {
  const out = { x: 0, y: 0, z: 0 };
  const house = TOWN_BUILDINGS.find((q) => q.style === "house")!;
  // a boom across the house just above its eaves hits the roof
  assert.ok(cameraCollide({ x: house.x - house.w, y: house.h + 0.6, z: house.z }, { x: house.x + house.w, y: house.h + 0.6, z: house.z }, out) < 1);
  // standing at the front door, the porch roof is over the head: the boom dips
  const hx = [0, 1, 0, -1][house.front], hz = [1, 0, -1, 0][house.front], hh = house.front % 2 === 0 ? house.d / 2 : house.w / 2;
  const door = { x: house.x + hx * (hh + 0.9), y: 1.55 + 0, z: house.z + hz * (hh + 0.9) };
  assert.ok(overheadDip(door, { x: door.x + hx * 6, y: door.y + 4, z: door.z + hz * 6 }) < 1);
  const shop = TOWN_BUILDINGS.find((q) => q.style === "shop")!;
  const sx = [0, 1, 0, -1][shop.front], sz = [1, 0, -1, 0][shop.front], sh = shop.front % 2 === 0 ? shop.d / 2 : shop.w / 2;
  const under = { x: shop.x + sx * (sh + 0.7), y: 1.55, z: shop.z + sz * (sh + 0.7) };
  assert.ok(overheadDip(under, { x: under.x + sx * 4, y: under.y + 4.5, z: under.z + sz * 4 }) < 1, "under a shop awning, a steep boom");
  assert.equal(overheadDip(under, { x: under.x + sx * 6, y: under.y + 3, z: under.z + sz * 6 }), 1, "a flat boom passes under its edge");
});
