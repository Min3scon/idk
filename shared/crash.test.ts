import { test } from "node:test";
import assert from "node:assert/strict";
import { carSpec } from "./cars";
import { FLIP_BOUNCE, FLIP_END, FLIP_G, FLIP_REST_MS, FLIP_RIGHT_MS, addDent, flipAir, flipAngle, flipDone, flipHitV, flipMs, flipPose, flipSpeed, flipTouches, hitSide, rollFlip, type FlipPose } from "./crash";

const spec = (m: string) => carSpec(m)!;
const pose = (): FlipPose => ({ angle: 0, hop: 0, busy: false, resting: false });

test("hitSide: nose, tail and flanks in the car's own frame, whatever way it faces", () => {
  assert.equal(hitSide(0, 0, 2.1, 4.2, 1.9), 0);
  assert.equal(hitSide(0, 0, -2.1, 4.2, 1.9), 1);
  assert.equal(hitSide(0, 0.95, 0.5, 4.2, 1.9), 2);
  assert.equal(hitSide(0, -0.95, -0.5, 4.2, 1.9), 3);
  // facing +X (ry = pi/2): a hit at +X is the nose, at -Z is the +X flank (car-local +X turns to world -Z)
  assert.equal(hitSide(Math.PI / 2, 2.1, 0, 4.2, 1.9), 0);
  assert.equal(hitSide(Math.PI / 2, 0, -0.95, 4.2, 1.9), 2);
});

test("dents build up per side, capped at 1; small bumps barely show", () => {
  let d = addDent(undefined, 0, 0.14);
  assert.deepEqual(d, [0.42, 0, 0, 0]);
  d = addDent(d, 2, 0.01);
  assert.deepEqual(d, [0.42, 0, 0.03, 0]);
  d = addDent(d, 0, 0.3);
  assert.equal(d[0], 1);
});

test("flip thresholds: light cars flip easier than heavy ones, end over end needs more than a roll, the Rover never", () => {
  assert.ok(flipSpeed(spec("putt")) < flipSpeed(spec("sedan")));
  assert.ok(flipSpeed(spec("sedan")) < flipSpeed(spec("bus")));
  assert.ok(Math.abs(flipSpeed(spec("sedan")) - 12.5) < 1e-9);
  assert.equal(flipSpeed(spec("rv")), Infinity);
  const r = () => 0.1;
  assert.equal(rollFlip(spec("sedan"), 12, 2, 0, r), null, "under the roll speed: stays on its wheels");
  assert.ok(rollFlip(spec("sedan"), 13, 2, 0, r), "a T-bone at 13 m/s rolls a sedan");
  assert.equal(rollFlip(spec("sedan"), 13, 0, 0, r), null, "the same speed head-on doesn't");
  assert.ok(rollFlip(spec("sedan"), 12.5 * FLIP_END + 0.1, 0, 0, r));
  assert.ok(rollFlip(spec("putt"), 9, 3, 0, r), "a Putt-Putt goes over at 9 m/s");
  assert.equal(rollFlip(spec("bus"), 20, 2, 0, r), null);
  assert.equal(rollFlip(spec("rv"), 999, 2, 0, r), null, "the Rover never flips");
  assert.equal(rollFlip(spec("sedan"), NaN, 2, 0, r), null);
});

test("flip direction and landing: away from the hit; end over end never rests on the nose", () => {
  const f = rollFlip(spec("sedan"), 14, 2, 1000, () => 0.9)!;
  assert.deepEqual([f.ax, f.dir, f.turns, f.land], [0, 1, 0, 2]);
  assert.equal(rollFlip(spec("sedan"), 14, 3, 0, () => 0.9)!.dir, -1);
  for (const r of [0, 0.3, 0.6, 0.99]) {
    const e = rollFlip(spec("sedan"), 40, 0, 0, () => r)!;
    assert.equal(e.ax, 1);
    assert.ok(e.land === 0 || e.land === 2);
    const s = rollFlip(spec("sedan"), 13, 2, 0, () => r)!;
    assert.ok(s.land > 0, "a roll with no whole turn ends on the side or roof");
  }
  assert.equal(f.up, 1000 + flipMs(f) + FLIP_REST_MS);
});

test("flipPose: tumbles, lies still, rolls back upright; every screen gets the same pose for the same time", () => {
  const f = rollFlip(spec("sedan"), 14, 2, 1000, () => 0.9)!; // onto the roof
  const p = pose();
  flipPose(f, 999, p);
  assert.deepEqual(p, { angle: 0, hop: 0, busy: false, resting: false });
  flipPose(f, 1000 + flipMs(f) / 2, p);
  assert.ok(p.busy && p.hop > 0 && p.angle > 0 && p.angle < Math.PI);
  flipPose(f, 1000 + flipMs(f) + 100, p);
  assert.ok(p.resting && p.busy && Math.abs(p.angle - Math.PI) < 1e-9 && p.hop === 0, "on its roof");
  flipPose(f, f.up + FLIP_RIGHT_MS / 2, p);
  assert.ok(p.busy && !p.resting && p.angle > Math.PI);
  flipPose(f, f.up + FLIP_RIGHT_MS, p);
  assert.ok(!p.busy && Math.abs(Math.cos(p.angle) - 1) < 1e-9 && p.hop === 0, "back on its wheels");
  assert.ok(flipDone(f, f.up + FLIP_RIGHT_MS) && !flipDone(f, f.up));
  const a = pose(), b = pose();
  assert.deepEqual(flipPose(f, 1500, a), flipPose(f, 1500, b));
});

test("a flip that lands on its wheels needs no rest and no righting", () => {
  const f = rollFlip(spec("sports"), 40, 2, 0, () => 0.1)!;
  assert.deepEqual([f.turns, f.land], [1, 0]);
  const p = flipPose(f, flipMs(f) + 1, pose());
  assert.ok(!p.busy && !p.resting && p.hop === 0 && Math.abs(Math.cos(p.angle) - 1) < 1e-9);
  assert.ok(flipDone(f, flipMs(f) + FLIP_RIGHT_MS));
});

test("pushing it over early: moving up forward starts the roll back at once", () => {
  const f = rollFlip(spec("sedan"), 13, 3, 0, () => 0.1)!; // on its side
  assert.equal(f.land, 1);
  const p = pose();
  const t = flipMs(f) + 500;
  assert.ok(flipPose(f, t, p).resting);
  f.up = t;
  flipPose(f, t + FLIP_RIGHT_MS, p);
  assert.ok(!p.busy && Math.abs(Math.cos(p.angle) - 1) < 1e-9);
});

test("GitHub #31: a flip flies under gravity, spins slower and slower, and bounces lower each time", () => {
  const f = rollFlip(spec("sedan"), 40, 2, 0, () => 0.9)!; // a whole turn onto the roof
  const t1 = flipAir(f) * 1000, p = pose();
  // the first hop is a parabola: back on the road at t1, highest halfway, as high as gravity allows for that air time
  assert.ok(flipPose(f, t1 / 2, p).hop > 0);
  const peak = p.hop;
  assert.ok(Math.abs(peak - (FLIP_G * (t1 / 1000) ** 2) / 8) < 1e-6);
  assert.ok(peak > 2 && peak < 3.5, "a whole-turn flip goes a couple of metres up");
  assert.ok(flipPose(f, t1, p).hop < 1e-6, "touchdown");
  // the bounce flies FLIP_BOUNCE as long and FLIP_BOUNCE^2 as high
  const b = t1 * FLIP_BOUNCE;
  assert.ok(Math.abs(flipPose(f, t1 + b / 2, p).hop - peak * FLIP_BOUNCE ** 2) < 1e-6);
  assert.ok(flipPose(f, t1 + b * 1.001, p).hop < peak * FLIP_BOUNCE ** 4 * 1.01);
  // the spin only ever goes one way and slows down
  let last = 0, lastRate = Infinity;
  for (let t = 50; t < flipMs(f); t += 50) {
    const a = flipPose(f, t, p).angle;
    assert.ok(a > last);
    assert.ok(a - last < lastRate + 1e-9, "slowing");
    lastRate = a - last; last = a;
  }
  assert.ok(flipPose(f, t1, p).angle > 0.8 * flipAngle(f), "most of the turn is done in the air");
  // touchdowns: none in the air, the landing, then the two bounces; the bounces hit softer
  assert.deepEqual([flipTouches(f, t1 - 1), flipTouches(f, t1 + 1), flipTouches(f, t1 + b + 1), flipTouches(f, flipMs(f) + 1)], [0, 1, 2, 3]);
  assert.ok(flipHitV(f, 1) > flipHitV(f, 2) && flipHitV(f, 2) > flipHitV(f, 3));
  assert.equal(flipHitV(f, 0), flipHitV(f, 1));
  // a small roll onto the side hops much lower than a whole-turn flip
  const s = rollFlip(spec("sedan"), 13, 2, 0, () => 0.1)!;
  assert.ok(flipPose(s, (flipAir(s) * 1000) / 2, p).hop < 1 && flipHitV(s, 1) < flipHitV(f, 1));
});
