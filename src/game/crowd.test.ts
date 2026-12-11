import { test } from "node:test";
import assert from "node:assert/strict";
import { CREW_GAP, crewPush } from "./crowd";

test("crewmates on one spot ease apart, gently, in opposite directions; apart already = no push (Q4 #9)", () => {
  const out = { x: 0, z: 0 };
  let a = { x: 5, z: 5 }, b = { x: 5, z: 5 };
  for (let i = 0; i < 60; i++) { // one second at 60 fps, both clients nudging themselves
    const pa = { ...crewPush(a.x, a.z, b.x, b.z, true, 1 / 60, out) }, pb = { ...crewPush(b.x, b.z, a.x, a.z, false, 1 / 60, out) };
    assert.ok(Math.hypot(pa.x, pa.z) <= 1.2 / 60 + 1e-9, "never more than a slow walk");
    a = { x: a.x + pa.x, z: a.z + pa.z }; b = { x: b.x + pb.x, z: b.z + pb.z };
  }
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= CREW_GAP - 1e-6, "apart within a second");
  assert.deepEqual(crewPush(0, 0, 1, 0, true, 0.1, out), { x: 0, z: 0 });
});
