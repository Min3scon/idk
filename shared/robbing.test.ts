import { test } from "node:test";
import assert from "node:assert/strict";
import { PASS_MS, ZONE_W, caughtReply, muggedReply, pocketsFor, spots, sweep, zoneAt, zonesFor, type Loot } from "./robbing";
import type { Person } from "./npc/life";

const seq = (...v: number[]) => { let i = 0; return () => v[i++ % v.length]; };
const who = (temper: Person["temper"], armed = false): Person => ({ job: "local", temper, armed, cash: 40 });

test("pockets: cash first, then whatever they carry; cops carry a donut", () => {
  const all = pocketsFor(120, false, () => 0.01);
  assert.deepEqual(all.map((l) => l.id), ["cash", "soda", "moon_salt", "stolen_phone", "watch"]);
  assert.equal(all[0].r, 1, "a fat wallet is harder to lift");
  assert.equal(all.find((l) => l.id === "watch")!.r, 2);
  assert.deepEqual(pocketsFor(0, false, () => 0.99), [], "skint and nothing on them: empty pockets");
  assert.deepEqual(pocketsFor(30, true, () => 0.99).map((l) => l.id), ["cash", "donut"]);
});

test("zones: one per item inside its own slice, narrower for rare things, wider with a distraction, tighter on cops", () => {
  const loot: Loot[] = [{ id: "cash", n: 20, r: 0 }, { id: "stolen_phone", n: 1, r: 1 }, { id: "watch", n: 1, r: 2 }];
  for (const r of [0, 0.5, 0.999]) {
    const z = zonesFor(loot, { cop: false, distracted: false }, () => r);
    z.forEach(([c, w], i) => { assert.ok(c - w / 2 >= i / 3 - 1e-9 && c + w / 2 <= (i + 1) / 3 + 1e-9, `zone ${i} stays under its item`); });
    assert.deepEqual(z.map(([, w]) => w), [ZONE_W[0], ZONE_W[1], ZONE_W[2]]);
  }
  const mid = () => 0.5;
  assert.ok(zonesFor(loot, { cop: false, distracted: true }, mid)[0][1] > ZONE_W[0]);
  assert.ok(zonesFor(loot, { cop: true, distracted: false }, mid)[2][1] < ZONE_W[2]);
  const crowded = zonesFor(Array(5).fill({ id: "cash", n: 1, r: 0 }), { cop: false, distracted: true }, mid);
  for (let i = 1; i < crowded.length; i++) assert.ok(crowded[i][0] - crowded[i][1] / 2 > crowded[i - 1][0] + crowded[i - 1][1] / 2, "never overlap");
});

test("the arrow sweeps across and back; a stop hits the zone it is in or red", () => {
  assert.equal(sweep(0), 0);
  assert.equal(sweep(PASS_MS / 2), 0.5);
  assert.equal(sweep(PASS_MS), 1);
  assert.equal(sweep(PASS_MS * 1.5), 0.5, "on its way back");
  assert.equal(sweep(PASS_MS * 2), 0);
  const z: [number, number][] = [[0.2, 0.1], [0.7, 0.08]];
  assert.equal(zoneAt(z, 0.24), 0);
  assert.equal(zoneAt(z, 0.72), 1);
  assert.equal(zoneAt(z, 0.5), -1);
});

test("caught and mugged replies follow temper; the armed draw, nobody unprovoked", () => {
  assert.equal(caughtReply(who("brave"), () => 0.9), "fight");
  assert.equal(caughtReply(who("nervous"), () => 0.9), "glare");
  assert.equal(caughtReply(who("chatty"), () => 0.1), "call");
  assert.deepEqual(["glare", "call", "fight"].map((_, i) => caughtReply(who("chill"), seq([0.1, 0.6, 0.9][i]))), ["glare", "call", "fight"]);
  assert.equal(muggedReply(who("chill", true), () => 0.1), "draw");
  assert.equal(muggedReply(who("brave"), () => 0.1), "fight");
  assert.equal(muggedReply(who("nervous"), () => 0.5), "comply");
  assert.equal(muggedReply(who("chatty"), () => 0.1), "scream");
  assert.equal(muggedReply(who("chill"), () => 0.9), "run");
});

test("who notices a pinch: cops looking your way always, bystanders sometimes, fewer at night", () => {
  assert.equal(spots(true, 10, 0.2, false, () => 0.99), true);
  assert.equal(spots(true, 10, 0.2, true, () => 0.99), false, "too dark at 10 m");
  assert.equal(spots(true, 3, -0.5, false, () => 0), false, "back turned");
  assert.equal(spots(false, 5, 0.8, false, () => 0.1), true);
  assert.equal(spots(false, 5, 0.8, true, () => 0.1), false, "night: only up close");
  assert.equal(spots(false, 5, 0.8, false, () => 0.9), false);
});
