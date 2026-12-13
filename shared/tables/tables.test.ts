import { test } from "node:test";
import assert from "node:assert/strict";
import { TABLES } from "../layout";
import type { BlackjackTable, RouletteTable, Table } from "../protocol";
import type { TableHost } from "./types";
import type { TableSpot } from "../layout";
import type { TableLogic } from "./types";
import { BlackjackLogic, BJ_TURN_MS, createBlackjack } from "./blackjack";
import { createRoulette, RL_BET_MS, RL_RESULT_MS, RL_SPIN_MS, roulettePayout } from "./roulette";

// index.ts also needs ./machines (another module); test the two creators directly.
const createTable = (spot: TableSpot, host: TableHost): TableLogic => (spot.kind === "blackjack" ? createBlackjack(spot, host) : createRoulette(spot, host));

function fakeHost(money = 10_000, seed = 42) {
  let s = seed;
  const h = {
    t: 1_000_000,
    money,
    broadcasts: 0,
    feeds: [] as string[],
    paid: [] as [string | null, number][],
    last: null as Table | null,
    host: null as unknown as TableHost,
  };
  h.host = {
    now: () => h.t,
    rng: () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 2 ** 32;
    },
    take: (_p, a) => {
      if (a > h.money) return false;
      h.money -= a;
      return true;
    },
    give: (p, a) => {
      h.paid.push([p, a]);
      h.money += a;
    },
    broadcast: (t) => {
      h.broadcasts++;
      h.last = structuredClone(t);
    },
    feed: (text) => h.feeds.push(text),
    nameOf: (id) => id.toUpperCase(),
    canBet: () => true,
  };
  return h;
}

// Cards: rank = c % 13 (0 = A, 9 = 10, 12 = K), suit 0 (spades).
const A = 0, C2 = 1, C3 = 2, C5 = 4, C6 = 5, C7 = 6, C8 = 7, C9 = 8, T = 9, K = 12, Q = 11;
const bjSpot = TABLES.find((t) => t.kind === "blackjack")!;
const rlSpot = TABLES.find((t) => t.kind === "roulette")!;

function runUntil(h: ReturnType<typeof fakeHost>, logic: { tick(): void; state: Table }, phase: string, max = 200) {
  const phaseOf = () => (logic.state.kind === "blackjack" || logic.state.kind === "roulette" ? logic.state.phase : "");
  for (let i = 0; i < max && phaseOf() !== phase; i++) {
    h.t += 100;
    logic.tick();
  }
  assert.equal(phaseOf(), phase);
}

test("blackjack: two players, hit/stand/double, dealer draws, payouts incl. win", () => {
  const h = fakeHost();
  const bj = createTable(bjSpot, h.host) as BlackjackLogic;
  const st = () => bj.state as BlackjackTable;
  assert.equal(bj.sit("a"), 0);
  assert.equal(bj.sit("b"), 1);
  assert.equal(st().seats[0].status, "waiting");
  assert.match(bj.handle("a", { t: "bj_bet", table: st().id, amount: 5 }) ?? "", /Minimum/);
  // deal order: a1 b1 a2 b2 dealerUp hole, then hits
  // a: 10+6 = 16 -> hit 5 = 21? use hit 2 -> 18, stand. b: 5+6=11 -> double gets K = 21. dealer: 10 + 6 = 16 -> draws 8 = 24 bust
  bj.rig([T, C5, C6, C6, K, C6, C2, K, C8]);
  assert.equal(bj.handle("a", { t: "bj_bet", table: st().id, amount: 100 }), null);
  assert.equal(st().phase, "betting");
  assert.ok(st().deadline > h.t);
  assert.equal(bj.handle("b", { t: "bj_bet", table: st().id, amount: 50 }), null);
  assert.equal(h.money, 10_000 - 150);
  // everyone bet -> dealt early
  assert.equal(st().phase, "playing");
  assert.deepEqual(st().dealer, [K, -1]);
  assert.equal(st().turn, 0);
  assert.match(bj.handle("b", { t: "bj_action", table: st().id, action: "hit" }) ?? "", /turn/);
  assert.equal(bj.handle("a", { t: "bj_action", table: st().id, action: "hit" }), null);
  assert.equal(st().seats[0].cards.length, 3);
  assert.match(bj.handle("a", { t: "bj_action", table: st().id, action: "double" }) ?? "", /first two/);
  assert.equal(bj.handle("a", { t: "bj_action", table: st().id, action: "stand" }), null);
  assert.equal(st().turn, 1);
  assert.equal(bj.handle("b", { t: "bj_action", table: st().id, action: "double" }), null);
  assert.equal(h.money, 10_000 - 200);
  assert.equal(st().seats[1].bet, 100);
  assert.equal(st().seats[1].status, "stood");
  assert.equal(st().phase, "dealer");
  assert.deepEqual(st().dealer, [K, C6]);
  runUntil(h, bj, "payout");
  assert.deepEqual(st().dealer, [K, C6, C8]);
  assert.equal(st().seats[0].payout, 200);
  assert.equal(st().seats[1].payout, 200);
  assert.equal(h.money, 10_000 - 200 + 400);
  runUntil(h, bj, "betting");
  assert.equal(st().seats[0].cards.length, 0);
  assert.equal(st().seats[0].status, "waiting");
  assert.equal(st().deadline, 0);
});

test("blackjack: natural pays 3:2, push, and loss", () => {
  const h = fakeHost();
  const bj = createTable(bjSpot, h.host) as BlackjackLogic;
  const st = () => bj.state as BlackjackTable;
  bj.sit("a");
  bj.sit("b");
  bj.sit("c");
  // a: A K = blackjack. b: 10 8 = 18 stand. c: 10 7 = 17 stand. dealer: 10 8 = 18 stands.
  bj.rig([A, T, T, K, C8, C7, T, C8]);
  for (const p of ["a", "b", "c"]) bj.handle(p, { t: "bj_bet", table: st().id, amount: 100 });
  assert.equal(st().seats[0].status, "blackjack");
  assert.equal(st().turn, 1);
  bj.handle("b", { t: "bj_action", table: st().id, action: "stand" });
  bj.handle("c", { t: "bj_action", table: st().id, action: "stand" });
  runUntil(h, bj, "payout");
  assert.deepEqual(st().dealer, [T, C8]);
  assert.equal(st().seats[0].payout, 250);
  assert.equal(st().seats[1].payout, 100);
  assert.equal(st().seats[2].payout, 0);
  assert.equal(h.money, 10_000 - 300 + 350);
});

test("blackjack: dealer blackjack settles immediately", () => {
  const h = fakeHost();
  const bj = createTable(bjSpot, h.host) as BlackjackLogic;
  const st = () => bj.state as BlackjackTable;
  bj.sit("a");
  bj.rig([T, C9, A, K]);
  bj.handle("a", { t: "bj_bet", table: st().id, amount: 100 });
  assert.equal(st().phase, "payout");
  assert.deepEqual(st().dealer, [A, K]);
  assert.equal(st().seats[0].payout, 0);
});

test("blackjack: betting countdown, turn timeout auto-stands, late sitter waits", () => {
  const h = fakeHost();
  const bj = createTable(bjSpot, h.host) as BlackjackLogic;
  const st = () => bj.state as BlackjackTable;
  bj.sit("a");
  bj.sit("b");
  bj.rig([T, C7, C9, Q, C5]);
  bj.handle("a", { t: "bj_bet", table: st().id, amount: 20 });
  assert.equal(st().phase, "betting");
  runUntil(h, bj, "playing"); // b never bet
  assert.equal(st().seats[1].status, "waiting");
  assert.equal(st().seats[1].cards.length, 0);
  assert.equal(bj.sit("c"), 2);
  assert.equal(st().seats[2].status, "waiting");
  h.t += BJ_TURN_MS + 1;
  bj.tick();
  assert.equal(st().seats[0].status, "stood");
  assert.notEqual(st().phase, "playing");
});

test("blackjack: leaving mid-hand auto-stands and still settles", () => {
  const h = fakeHost();
  const bj = createTable(bjSpot, h.host) as BlackjackLogic;
  const st = () => bj.state as BlackjackTable;
  bj.sit("a");
  bj.sit("b");
  bj.rig([T, T, C9, C7, T, C7, T]);
  bj.handle("a", { t: "bj_bet", table: st().id, amount: 100 });
  bj.handle("b", { t: "bj_bet", table: st().id, amount: 100 });
  assert.equal(st().turn, 0);
  bj.leave("a");
  assert.equal(st().seats[0].playerId, null);
  assert.equal(st().seats[0].status, "stood");
  assert.equal(st().turn, 1);
  bj.handle("b", { t: "bj_action", table: st().id, action: "stand" });
  runUntil(h, bj, "payout"); // dealer 10+7 = 17 stands; a 19 wins, b 17 push
  assert.equal(st().seats[0].payout, 200);
  assert.equal(st().seats[1].payout, 100);
  assert.deepEqual(h.paid, [["a", 200], ["b", 100]], "Z22: the win goes to the player who got up, not to no one");
  runUntil(h, bj, "betting");
  assert.equal(st().seats[0].status, "empty");
  assert.equal(bj.sit("c"), 0);
});

test("roulette: bet, spin, payouts for colour and number", () => {
  const h = fakeHost();
  const rl = createTable(rlSpot, h.host);
  const st = () => rl.state as RouletteTable;
  assert.match(rl.handle("a", { t: "rl_bet", table: st().id, bet: { kind: "red" }, amount: 10 }) ?? "", /Sit/);
  rl.sit("a");
  rl.sit("b");
  // Find the result the seeded rng will produce, then bet on it.
  const probe = fakeHost();
  const n = Math.floor(probe.host.rng() * 37);
  const red = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36].includes(n);
  assert.equal(rl.handle("a", { t: "rl_bet", table: st().id, bet: { kind: "number", n }, amount: 10 }), null);
  assert.equal(rl.handle("a", { t: "rl_bet", table: st().id, bet: { kind: red ? "red" : "black" }, amount: 50 }), null);
  assert.equal(rl.handle("b", { t: "rl_bet", table: st().id, bet: { kind: red ? "black" : "red" }, amount: 100 }), null);
  assert.equal(h.money, 10_000 - 160);
  h.t += RL_BET_MS;
  rl.tick();
  assert.equal(st().phase, "spinning");
  assert.equal(st().result, n);
  assert.match(rl.handle("a", { t: "rl_bet", table: st().id, bet: { kind: "odd" }, amount: 10 }) ?? "", /No more bets/);
  h.t += RL_SPIN_MS;
  rl.tick();
  assert.equal(st().phase, "result");
  const expectA = 360 + (n === 0 ? 0 : 100);
  assert.equal(st().payouts.a, expectA);
  assert.equal(st().payouts.b, 0);
  assert.equal(h.money, 10_000 - 160 + expectA);
  h.t += RL_RESULT_MS;
  rl.tick();
  assert.equal(st().phase, "betting");
  assert.equal(st().bets.length, 0);
});

test("roulette: payout table", () => {
  assert.equal(roulettePayout({ kind: "red" }, 10, 1), 20);
  assert.equal(roulettePayout({ kind: "black" }, 10, 1), 0);
  assert.equal(roulettePayout({ kind: "black" }, 10, 2), 20);
  assert.equal(roulettePayout({ kind: "even" }, 10, 0), 0);
  assert.equal(roulettePayout({ kind: "odd" }, 10, 0), 0);
  assert.equal(roulettePayout({ kind: "low" }, 10, 18), 20);
  assert.equal(roulettePayout({ kind: "high" }, 10, 18), 0);
  assert.equal(roulettePayout({ kind: "number", n: 0 }, 10, 0), 360);
});

test("roulette: no bets keeps looping betting without spinning", () => {
  const h = fakeHost();
  const rl = createTable(rlSpot, h.host);
  const st = () => rl.state as RouletteTable;
  rl.sit("a");
  for (let i = 0; i < 3; i++) {
    const d = st().deadline;
    h.t = d;
    rl.tick();
    assert.equal(st().phase, "betting");
    assert.equal(st().deadline, d + RL_BET_MS);
  }
  assert.equal(st().result, null);
});
