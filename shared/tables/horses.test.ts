import { test } from "node:test";
import assert from "node:assert/strict";
import { TABLES } from "../layout";
import type { HorseTable, Table } from "../protocol";
import type { TableHost } from "./types";
import { createHorses, HorseLogic, horsePositions, HORSE_FINISH, HR_BET_MS, HR_RACE_MS, HR_RESULT_MS, mulberry32, pickOrder, rollHorses } from "./horses";

const spot = TABLES.find((t) => t.kind === "horses")!;

function fakeHost(money = 10_000, seed = 42) {
  let s = seed;
  const h = { t: 1_000_000, money, feeds: [] as string[], last: null as Table | null, host: null as unknown as TableHost };
  h.host = {
    now: () => h.t,
    rng: () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32),
    money: () => h.money,
    take: (_p, a) => (a > h.money ? false : ((h.money -= a), true)),
    give: (_p, a) => {
      h.money += a;
    },
    broadcast: (t) => {
      h.last = structuredClone(t);
    },
    feed: (text) => h.feeds.push(text),
    nameOf: (id) => id.toUpperCase(),
    canBet: () => true,
  };
  return h;
}

test("odds: house edge holds and RTP over 100k races is 85–95%", () => {
  const rng = mulberry32(1234);
  let staked = 0;
  let returned = 0;
  for (let r = 0; r < 100_000; r++) {
    const f = rollHorses(rng);
    assert.equal(f.horses.length, 6);
    assert.equal(new Set(f.horses.map((h) => h.name)).size, 6);
    for (let i = 0; i < 6; i++) assert.ok(f.horses[i].odds >= 1.2 && f.horses[i].odds * f.probs[i] <= 0.92 + 1e-9);
    const order = pickOrder(f.probs, f.strengths, rng);
    assert.equal(new Set(order).size, 6);
    const pick = Math.floor(rng() * 6); // a random punter
    staked += 100;
    if (order[0] === pick) returned += Math.floor(100 * f.horses[pick].odds);
  }
  const rtp = returned / staked;
  console.log(`RTP ${(rtp * 100).toFixed(2)}%`);
  assert.ok(rtp > 0.85 && rtp < 0.95, `RTP ${rtp}`);
});

test("full cycle: bet → race → payout → next race", () => {
  const h = fakeHost();
  const logic = createHorses(spot, h.host) as HorseLogic;
  const st = () => logic.state as HorseTable;
  assert.equal(st().seats.length, spot.seats.length);
  assert.equal(logic.handle("a", { t: "horse_bet", table: spot.id, horse: 0, amount: 50 }), "Take a seat first");
  assert.equal(logic.sit("a"), 0);
  assert.ok(logic.handle("a", { t: "horse_bet", table: spot.id, horse: 0, amount: 5 }));
  assert.ok(logic.handle("a", { t: "horse_bet", table: spot.id, horse: 6, amount: 50 }));
  assert.equal(logic.handle("a", { t: "horse_bet", table: spot.id, horse: 0, amount: 100 }), null);
  assert.equal(logic.handle("a", { t: "horse_bet", table: spot.id, horse: 1, amount: 100 }), "One bet per race");
  assert.equal(h.money, 10_000 - 100);
  h.t += HR_BET_MS;
  logic.tick();
  assert.equal(st().phase, "racing");
  const race = st().race!;
  assert.equal(race.durationMs, HR_RACE_MS);
  assert.equal(logic.handle("a", { t: "horse_bet", table: spot.id, horse: 0, amount: 50 }), "Wait for the next race");
  h.t += HR_RACE_MS;
  logic.tick();
  assert.equal(st().phase, "result");
  const win = race.order[0] === 0 ? Math.floor(100 * st().horses[0].odds) : 0;
  assert.equal(st().payouts.a, win);
  assert.equal(h.money, 10_000 - 100 + win);
  assert.ok(h.feeds.some((f) => f.includes(st().horses[race.order[0]].name)));
  h.t += HR_RESULT_MS;
  logic.tick();
  assert.equal(st().phase, "betting");
  assert.equal(st().bets.length, 0);
  assert.equal(st().race, null);
});

test("leave keeps bets; reset clears", () => {
  const h = fakeHost();
  const logic = createHorses(spot, h.host);
  logic.sit("a");
  logic.handle("a", { t: "horse_bet", table: spot.id, horse: 2, amount: 20 });
  logic.leave("a");
  assert.equal((logic.state as HorseTable).bets.length, 1);
  logic.reset();
  assert.equal((logic.state as HorseTable).bets.length, 0);
});

test("no bets: race is skipped with a fresh field", () => {
  const h = fakeHost();
  const logic = createHorses(spot, h.host);
  const before = JSON.stringify((logic.state as HorseTable).horses);
  h.t += HR_BET_MS;
  logic.tick();
  const st = logic.state as HorseTable;
  assert.equal(st.phase, "betting");
  assert.equal(st.race, null);
  assert.equal(st.deadline, h.t + HR_BET_MS);
  assert.notEqual(JSON.stringify(st.horses), before);
});

test("horsePositions: starts at 0, winner crosses first, order at t=1, monotonic-ish", () => {
  const rng = mulberry32(99);
  for (let k = 0; k < 200; k++) {
    const f = rollHorses(rng);
    const order = pickOrder(f.probs, f.strengths, rng);
    const race = { order, seed: Math.floor(rng() * 2 ** 31) };
    assert.deepEqual(horsePositions(race, 0), [0, 0, 0, 0, 0, 0]);
    const end = horsePositions(race, 1);
    for (let r = 1; r < 6; r++) assert.ok(end[order[r - 1]] > end[order[r]], `order at t=1 (race ${k})`);
    let prev = horsePositions(race, 0);
    let firstCross = -1;
    let leaders = new Set<number>();
    for (let i = 1; i <= 400; i++) {
      const p = horsePositions(race, i / 400);
      for (let h = 0; h < 6; h++) {
        assert.ok(p[h] >= prev[h] - 1e-9, "monotonic");
        if (firstCross < 0 && p[h] >= HORSE_FINISH) firstCross = h;
      }
      if (i > 40 && i < 300) leaders.add(p.indexOf(Math.max(...p)));
      prev = p;
    }
    assert.equal(firstCross, order[0]);
    void leaders;
  }
});
