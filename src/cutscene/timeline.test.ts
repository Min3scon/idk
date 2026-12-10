import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rollSpeed, track } from "./timeline";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

describe("track: eased keyframes", () => {
  const keys: [number, number, ("linear" | "inOut")?][] = [[1, 10], [3, 20, "linear"], [5, 0, "inOut"]];
  it("holds the first value before it and the last after it", () => {
    assert.equal(track(keys, 0), 10);
    assert.equal(track(keys, 9), 0);
  });
  it("hits every key exactly and eases between them by the arriving key's curve", () => {
    assert.equal(track(keys, 3), 20);
    near(track(keys, 2), 15); // linear into the 2nd key
    near(track(keys, 4), 10); // inOut is symmetric: half way at the middle
    assert.ok(track(keys, 3.5) > 17.5); // ...but slow out of the key (still above the linear 17.5)
  });
});

import { camAt, spline, type Shot } from "./timeline";

describe("spline: Catmull-Rom camera paths", () => {
  const pts: [number, number, number][] = [[0, 0, 0], [10, 0, 0], [10, 10, 0]];
  it("passes through every control point, ends included", () => {
    assert.deepEqual(spline(pts, 0), [0, 0, 0]);
    assert.deepEqual(spline(pts, 0.5), [10, 0, 0]);
    assert.deepEqual(spline(pts, 1), [10, 10, 0]);
  });
  it("a two-point path is a straight line", () => {
    const p = spline([[0, 0, 0], [4, 2, 8]], 0.25);
    near(p[0], 1); near(p[1], 0.5); near(p[2], 2);
  });
});

describe("camAt: shots on the playhead", () => {
  const shots: Shot[] = [
    { at: 0, len: 2, name: "a", pos: [[0, 0, 0], [2, 0, 0]], look: [[0, 0, -1]], fov: [40, 40], ease: "linear" },
    { at: 2, len: 2, name: "b", pos: [[100, 0, 0]], look: [[100, 0, -5]], fov: [60, 60], in: "cut" },
    { at: 4, len: 2, name: "c", pos: [[200, 0, 0]], look: [[200, 0, 5]], fov: [30, 30], in: "whip" },
  ];
  it("moves along the shot's path by its ease, and cuts hard to the next shot", () => {
    const a = camAt(shots, 1);
    assert.equal(a.shot, 0); near(a.pos[0], 1); near(a.fov, 40);
    const b = camAt(shots, 2);
    assert.equal(b.shot, 1); assert.deepEqual(b.pos, [100, 0, 0]); near(b.fov, 60);
  });
  it("a whip starts from where the last shot ended and lands on the new framing", () => {
    const start = camAt(shots, 4);
    assert.deepEqual(start.pos, [100, 0, 0]);
    assert.deepEqual(start.look, [100, 0, -5]);
    const landed = camAt(shots, 5);
    assert.deepEqual(landed.pos, [200, 0, 0]);
    assert.deepEqual(landed.look, [200, 0, 5]);
  });
  it("holds the last frame after the film ends", () => {
    assert.equal(camAt(shots, 99).shot, 2);
  });
});

import { createPlayer } from "./timeline";

describe("createPlayer: the playhead, cues and hold-to-skip", () => {
  it("fires each cue once, in order, even when one frame jumps over several", () => {
    const got: string[] = [];
    const p = createPlayer(10, [[1, () => got.push("a")], [1.5, () => got.push("b")], [4, () => got.push("c")]]);
    p.update(0.5, false);
    assert.deepEqual(got, []);
    p.update(2, false); // a long hitch: both a and b are due
    assert.deepEqual(got, ["a", "b"]);
    p.update(0.01, false);
    assert.deepEqual(got, ["a", "b"]);
  });
  it("seeking back re-arms the cues after the new playhead; seeking skips the ones it passes", () => {
    const got: string[] = [];
    const p = createPlayer(10, [[1, () => got.push("a")], [4, () => got.push("c")]]);
    p.seek(5);
    assert.deepEqual(got, []);
    p.seek(0.5);
    p.update(1, false);
    assert.deepEqual(got, ["a"]);
  });
  it("ends when the playhead reaches the length", () => {
    const p = createPlayer(2, []);
    assert.equal(p.update(1.5, false), "playing");
    assert.equal(p.update(0.6, false), "done");
  });
  it("holding skip for 0.8 s skips; letting go resets the hold", () => {
    const p = createPlayer(60, []);
    p.update(0.5, true);
    assert.ok(p.hold > 0.6 && p.hold < 0.65);
    p.update(0.1, false);
    assert.equal(p.hold, 0);
    p.update(0.5, true);
    assert.equal(p.update(0.35, true), "skipped");
  });
});

describe("track: hold keys (scene changes)", () => {
  it("a hold key keeps the previous value right up to its time, then jumps", () => {
    const keys: [number, number, "hold"?][] = [[0, 5], [10, 900, "hold"], [12, 1000]];
    assert.equal(track(keys, 9.99), 5);
    assert.equal(track(keys, 10), 900);
    assert.ok(track(keys, 11) > 900 && track(keys, 11) < 1000);
  });
});

describe("rollSpeed: how fast wheels turn for a moved prop", () => {
  it("is + driving nose first, - towed backwards, along the heading", () => {
    near(rollSpeed({ x: 0, z: 0 }, 0, 2, 0, 0.5), 4); // heading 0 = +z
    near(rollSpeed({ x: 0, z: 0 }, 0, -2, 0, 0.5), -4);
    near(rollSpeed({ x: 5, z: 1 }, 8, 1, Math.PI / 2, 1), 3); // heading PI/2 = +x
  });
  it("is 0 for a sideways slide or a paused frame, and a seek can't send it flying", () => {
    near(rollSpeed({ x: 0, z: 0 }, 3, 0, 0, 1), 0);
    near(rollSpeed({ x: 0, z: 0 }, 0, 2, 0, 0), 0);
    near(rollSpeed({ x: 0, z: 0 }, 0, 900, 0, 1 / 60), 40);
  });
  it("remembers where the prop was for the next frame", () => {
    const p = { x: 0, z: 0 };
    rollSpeed(p, 1, 2, 0, 1);
    assert.deepEqual(p, { x: 1, z: 2 });
  });
});
