// Action anim timelines: eased blends (no snapping), anim events (onImpact hooks for sound and FX), looping holds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTS } from "../../shared/acts";
import { ACT_TRACKS, actEvents, actWeight, type ActEv, type ActTrack } from "./actions";

const STEP = 1 / 60;
/** Every event fired while playing tr from 0 to `until` at 60 fps. */
function play(tr: ActTrack, until: number) {
  const evs: ActEv[] = [];
  const on = (e: ActEv) => { evs.push(e); };
  for (let t = 0; t < until; t += STEP) actEvents(tr, t, t + STEP, on);
  return evs;
}
/** Largest frame-to-frame jump in the blend weight. */
function maxJump(tr: ActTrack, until: number, stopAt = -1) {
  let prev = actWeight(tr, 0, stopAt), worst = 0;
  for (let t = STEP; t <= until; t += STEP) { const w = actWeight(tr, t, stopAt); worst = Math.max(worst, Math.abs(w - prev)); prev = w; }
  return worst;
}

test("every action has an anim; one-shots last 0.4-3 s", () => {
  for (const k of ACTS) {
    if (k === "stop") continue;
    const tr = ACT_TRACKS[k];
    assert.ok(tr, k);
    if (!tr.loop) assert.ok(tr.len >= 0.4 && tr.len <= 3, `${k} lasts ${tr.len}`);
  }
});

test("a one-shot eases in from nothing, holds full, eases out to nothing, never jumping a frame", () => {
  const tr = ACT_TRACKS.smash;
  assert.equal(actWeight(tr, 0, -1), 0);
  assert.equal(actWeight(tr, 1, -1), 1);
  assert.equal(actWeight(tr, tr.len, -1), 0);
  assert.ok(maxJump(tr, tr.len) < 0.2);
});

test("a looping act holds until stopped, then eases out within half a second", () => {
  const tr = ACT_TRACKS.safeCrack;
  assert.ok(tr.loop);
  assert.equal(actWeight(tr, 30, -1), 1);
  const w = actWeight(tr, 5.1, 5);
  assert.ok(w > 0 && w < 1);
  assert.equal(actWeight(tr, 5.5, 5), 0);
  assert.ok(maxJump(tr, 6, 5) < 0.2);
});

test("smashing a window: two elbow impacts, the second bursts the glass; each fires once", () => {
  const evs = play(ACT_TRACKS.smash, ACT_TRACKS.smash.len + 0.5);
  assert.equal(evs.filter((e) => e === "impact").length, 2);
  assert.equal(evs.filter((e) => e === "glass").length, 1);
  assert.ok(evs.indexOf("glass") > evs.indexOf("impact"));
});

test("looping events repeat every cycle: the safe dial keeps clicking, the intro doesn't replay", () => {
  const tr = ACT_TRACKS.safeCrack, cyc = tr.len - tr.from;
  const perCycle = play(tr, tr.from + cyc - 0.01).filter((e) => e === "click").length;
  assert.ok(perCycle >= 3);
  assert.equal(play(tr, tr.from + 3 * cyc - 0.01).filter((e) => e === "click").length, 3 * perCycle);
});

test("far-side car doors play the driver-side act mirrored", async () => {
  const { mirrorPose, MIRROR_TRACKS } = await import("./actions");
  assert.deepEqual(mirrorPose({ BodyX: 0.8, BodyZ: 0.2, BodyRY: 1.3, ArmLX: -2.4, ArmLZ: 0.3, LegL: -0.7, HeadRX: 0.3 }),
    { BodyX: -0.8, BodyZ: 0.2, BodyRY: -1.3, ArmRX: -2.4, ArmRZ: -0.3, LegR: -0.7, HeadRX: 0.3 });
  assert.ok(MIRROR_TRACKS.enterCar && MIRROR_TRACKS.exitCar);
});
