import { test } from "node:test";
import assert from "node:assert/strict";
import { COP_SPACE, CUFF_R, cuffSpot } from "./cop";

test("cuffSpot: slot 0 is in front of the player at CUFF_R; a cop behind walks round, never through them", () => {
  // player at the origin facing +z
  const s = cuffSpot(0, 10, 0, 0, 0, 0);
  assert.ok(Math.abs(s.x) < 1e-9 && Math.abs(s.z - CUFF_R) < 1e-9, "slot 0 dead ahead");
  const side = cuffSpot(0, 10, 0, 0, 0, 1);
  assert.ok(Math.abs(Math.hypot(side.x, side.z) - CUFF_R) < 1e-9 && side.x > 0.5, "slot 1 fans out to the side");
  // a cop 1.5 m behind steps round in short chords, every step and the path between stay outside COP_SPACE
  let x = 0.05, z = -1.5;
  for (let i = 0; i < 40; i++) {
    const g = cuffSpot(x, z, 0, 0, 0, 0), d = Math.hypot(g.x - x, g.z - z), step = Math.min(0.24, d);
    for (let f = 0; f <= 1; f += 0.1) assert.ok(Math.hypot(x + ((g.x - x) * step * f) / (d || 1), z + ((g.z - z) * step * f) / (d || 1)) >= COP_SPACE, `step ${i} cuts through the player`);
    if (d < 1e-6) break;
    x += ((g.x - x) / d) * step; z += ((g.z - z) / d) * step;
  }
  assert.ok(z > 1.2 && Math.abs(x) < 0.3, `ended in front (${x.toFixed(2)}, ${z.toFixed(2)})`);
});
