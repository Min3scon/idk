import { test } from "node:test";
import assert from "node:assert/strict";
import { CHAPTERS, CAST, FREE_PLAY, SCENE_LEN, atFortunePark, goalsOf, maxBet, missionAt, needFor, ropeOpen } from "./story";
import { ROADS, isIndoors, onRoad, townBlocked } from "./town";

test("five chapters of 4-6 missions, every mission has a reason and a hint, ids unique per chapter", () => {
  assert.equal(CHAPTERS.length, 5);
  assert.equal(FREE_PLAY, 6);
  for (const c of CHAPTERS) {
    assert.ok(c.missions.length >= 4 && c.missions.length <= 6, c.title);
    assert.equal(new Set(c.missions.map((m) => m.id)).size, c.missions.length);
    for (const m of c.missions) {
      assert.ok(m.title && m.hint && m.from && m.text, m.id);
      assert.ok(!m.ev !== !m.parts, `${m.id}: an event or parts, not both`);
      for (const g of goalsOf(m)) assert.ok(g.title && g.hint && g.ev, m.id);
      if (m.parts) assert.ok(m.parts.length >= 2 && m.parts.every((p) => p.role) && new Set(m.parts.map((p) => p.id)).size === m.parts.length, m.id);
    }
  }
  // every chapter after the first has a crew job (parts different players can do at once)
  for (const c of CHAPTERS.slice(1)) assert.ok(c.missions.some((m) => m.parts), c.title);
  // chapters 2-5 open with a scene that has a length and a spot where it waits for the crew
  for (const c of CHAPTERS.slice(1)) assert.ok(c.scene && SCENE_LEN[c.scene] > 5 && c.meet && Number.isFinite(c.meet.x));
  assert.equal(CHAPTERS[0].scene, undefined); // chapter 1 opens with the intro film
});

test("story characters stand where their mission is, with a name", () => {
  for (const c of CHAPTERS) for (const m of c.missions) for (const w of m.cast ?? []) {
    assert.ok(Number.isFinite(w.x) && Number.isFinite(w.z), m.id);
    assert.ok(CAST[w.who].name);
  }
});

test("count goals scale with the crew: x (0.6 + 0.1 x players), at least 1", () => {
  const sell = missionAt(2, 1)!.parts![0];
  assert.equal(sell.ev, "sell");
  assert.deepEqual([1, 2, 4, 8].map((n) => needFor(sell, n)), [2, 2, 3, 4]);
  assert.equal(needFor(goalsOf(missionAt(1, 0)!)[0], 8), 1); // not scaled
  assert.equal(needFor(goalsOf(missionAt(2, 4)!)[0], 3), 1000); // pay Sal $1,000: an amount, not scaled
  assert.equal(missionAt(9, 0), null);
});

test("table limits grow by chapter and the velvet rope opens in chapter 4 (cash rule) and 5 (VIP pass)", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(maxBet), [25, 50, 250, 1000, Infinity, Infinity]);
  assert.equal(ropeOpen(3, 1e9, 50_000), false);
  assert.equal(ropeOpen(4, 49_999, 50_000), false);
  assert.equal(ropeOpen(4, 50_000, 50_000), true);
  assert.equal(ropeOpen(5, 0, 50_000), true);
});

test("ch1 finale: the Rover counts as parked by Fortune Park on every road round it; every story spot is on open ground (Q4 #7)", () => {
  // Dollar Ave (x 256), Big Wheel Hwy (x 512, z -512), High Roller Blvd (z -256): both lanes, the whole length of the park
  for (let t = -500; t <= -268; t += 8) for (const off of [-6, 0, 6]) {
    for (const [x, z] of [[256 + off, t], [512 + off, t], [-t, -512 + off], [-t, -256 + off]] as const) {
      assert.ok(onRoad(x, z), `${x},${z} is road`);
      assert.ok(atFortunePark(x, z), `${x},${z} counts`);
    }
  }
  assert.ok(!atFortunePark(384, -100) && !atFortunePark(100, -384), "a block away does not");
  assert.ok(ROADS.length > 0);
  for (const c of CHAPTERS) {
    for (const p of [c.meet, ...c.missions.map((m) => (typeof m.at === "object" ? m.at : null))]) {
      if (p && !isIndoors(p.x, p.z) && p.x < 3000) assert.ok(!townBlocked(p.x, p.z, 0.3), `${c.title}: ${p.x},${p.z} is not inside a building`);
    }
  }
});
