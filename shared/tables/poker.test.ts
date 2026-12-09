import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, evaluate } from "./poker-eval";
import { createPoker } from "./poker";
import type { TableHost } from "./types";
import type { PokerTable, Table } from "../protocol";
import { TABLES } from "../layout";

/** "Ah" → card number. Ranks A23456789TJQK, suits s h d c. */
const c = (s: string) => "shdc".indexOf(s[1]) * 13 + "A23456789TJQK".indexOf(s[0]);
const cs = (s: string) => s.split(" ").map(c);
const ev = (s: string) => evaluate(cs(s));

test("evaluator names every category", () => {
  assert.equal(ev("As Kd 9h 7c 4s 3d 2h").name, "High Card");
  assert.equal(ev("As Ad 9h 7c 4s 3d 2h").name, "Pair");
  assert.equal(ev("As Ad 9h 9c 4s 3d Jh").name, "Two Pair");
  assert.equal(ev("As Ad Ah 9c 4s 3d Jh").name, "Three of a Kind");
  assert.equal(ev("5s 6d 7h 8c 9s Kd Kh").name, "Straight");
  assert.equal(ev("As 2d 3h 4c 5s Kd Qh").name, "Straight");
  assert.deepEqual(ev("As 2d 3h 4c 5s Kd Qh").score, [4, 5]); // wheel tops at 5
  assert.equal(ev("2h 7h 9h Jh Kh As Ad").name, "Flush");
  assert.equal(ev("2h 2d 2s Jh Jc As Kd").name, "Full House");
  assert.equal(ev("2h 2d 2s 2c Jc As Kd").name, "Four of a Kind");
  assert.equal(ev("5h 6h 7h 8h 9h As Ad").name, "Straight Flush");
  assert.equal(ev("Ah 2h 3h 4h 5h Ks Kd").name, "Straight Flush");
  assert.equal(ev("Th Jh Qh Kh Ah 2s 2d").name, "Royal Flush");
  // Ranks are ordered.
  assert.equal(ev("Th Jh Qh Kh Ah 2s 2d").rank, 9);
  assert.equal(ev("As Kd 9h 7c 4s 3d 2h").rank, 0);
});

test("evaluator kickers and tie-breaks", () => {
  // Same pair, better kicker wins.
  assert.ok(compare(ev("As Ad Kh 7c 4s 3d 2h"), ev("Ac Ah Qh 7d 4c 3s 2d")) > 0);
  // Higher two pair wins; same two pair falls to the kicker.
  assert.ok(compare(ev("Ks Kd 9h 9c 4s 3d 2h"), ev("Qs Qd Jh Jc 4c 3s 2d")) > 0);
  assert.ok(compare(ev("Ks Kd 9h 9c As 3d 2h"), ev("Kc Kh 9s 9d Qc 3s 2d")) > 0);
  // Wheel loses to a 6-high straight.
  assert.ok(compare(ev("As 2d 3h 4c 5s Kd Qh"), ev("2s 3d 4h 5c 6s Kd Qh")) < 0);
  // Board plays: exact tie.
  assert.equal(compare(ev("2s 3d Ah Kh Qh Jh Th"), ev("4c 5c Ah Kh Qh Jh Th")), 0);
  // Two trips → best full house.
  assert.deepEqual(ev("5s 5d 5h Kc Ks Kd Qh").score, [6, 13, 5]);
  // Kicker beyond 5 cards doesn't matter.
  assert.equal(compare(ev("As Ad Kh Qc Js 3d 2h"), ev("Ac Ah Kd Qd Jc 4s 2d")), 0);
});

function setup(deck: number[]) {
  let now = 1000;
  let money = 10_000;
  const log: string[] = [];
  let last: Table | null = null;
  const host: TableHost = {
    now: () => now,
    rng: () => 0.5,
    money: () => money,
    take: (_p, a) => { if (a > money) return false; money -= a; return true; },
    give: (_p, a, r) => { money += a; log.push(r); },
    broadcast: (t) => { last = t; },
    feed: () => {},
    nameOf: (id) => id,
    canBet: () => true,
  };
  const spot = TABLES.find((t) => t.id === "poker-1")!;
  const logic = createPoker(spot, host, { deck: () => [...deck] });
  const t = logic.state as PokerTable;
  return { logic, t, money: () => money, advance: (ms: number) => { now += ms; logic.tick(); }, log, last: () => last };
}

/** Deck order: p1 hole, p2 hole, board(5), dealer(2), then filler. */
function round(p1: string, p2: string, boardS: string, dealerS: string) {
  const deck = cs(`${p1} ${p2} ${boardS} ${dealerS}`);
  const r = setup(deck);
  r.logic.sit("a");
  r.logic.sit("b");
  assert.equal(r.logic.handle("a", { t: "pk_ante", table: "poker-1", amount: 5 }), "Minimum ante is $10");
  assert.equal(r.logic.handle("a", { t: "pk_ante", table: "poker-1", amount: 100 }), null);
  assert.equal(r.t.phase, "ante");
  assert.ok(r.t.deadline > 0);
  assert.equal(r.logic.handle("b", { t: "pk_ante", table: "poker-1", amount: 50 }), null);
  assert.equal(r.t.phase, "deciding"); // everyone anted → dealt early
  assert.deepEqual(r.t.board.slice(3), [-1, -1]);
  assert.deepEqual(r.t.dealer, [-1, -1]);
  assert.equal(r.logic.handle("a", { t: "pk_action", table: "poker-1", action: "call" }), null);
  assert.equal(r.money(), 10_000 - 100 - 50 - 200);
  // b times out → fold.
  r.advance(20_001);
  assert.equal(r.t.phase, "showdown");
  assert.equal(r.t.seats[1].status, "folded");
  assert.equal(r.t.seats[1].payout, 0);
  assert.ok(r.t.board.every((x) => x >= 0));
  return r;
}

test("dealer doesn't qualify: ante pays 1:1, call pushes", () => {
  const r = round("As Kd", "2c 3c", "9h 7c 4s Jd 2h", "8d 6c");
  assert.equal(r.t.dealerQualifies, false);
  assert.equal(r.t.seats[0].payout, 200 + 200);
  assert.equal(r.money(), 10_000 - 50 + 100);
});

test("player beats a qualifying dealer: flush ante pays 3:1, call 1:1", () => {
  const r = round("Ah 3h", "2c 3c", "9h 7h 4h Jd 4c", "Kd Ks");
  assert.equal(r.t.dealerQualifies, true);
  assert.equal(r.t.dealerHand, "Two Pair");
  assert.equal(r.t.seats[0].hand, "Flush");
  assert.equal(r.t.seats[0].payout, 100 * 4 + 200 * 2);
  r.advance(6_001);
  assert.equal(r.t.phase, "ante");
  assert.equal(r.t.seats[0].status, "waiting");
  assert.equal(r.t.seats[0].payout, null);
});

test("tie pushes both bets", () => {
  const r = round("2s 3d", "2c 3c", "Ah Kh Qh Jh Th", "4s 5d");
  assert.equal(r.t.dealerHand, "Royal Flush");
  assert.equal(r.t.seats[0].payout, 300);
  assert.equal(r.money(), 10_000 - 50);
});

test("dealer wins: lose both", () => {
  const r = round("2s 3d", "2c 3c", "9h 7c 4s Jd Kh", "Ks Kd");
  assert.equal(r.t.dealerQualifies, true);
  assert.equal(r.t.seats[0].payout, 0);
  assert.equal(r.money(), 10_000 - 350);
});

test("pair of 4s qualifies, pair of 3s doesn't", async () => {
  const { dealerQualifies } = await import("./poker");
  assert.equal(dealerQualifies(cs("4s 4d 9h 7c 2s Jd Kh")), true);
  assert.equal(dealerQualifies(cs("3s 3d 9h 7c 2s Jd Kh")), false);
});

test("leaving while deciding folds; call can't exceed wallet", () => {
  const r = setup(cs("As Kd 2c 3c 9h 7c 4s Jd 2h 8d 6c"));
  r.logic.sit("a");
  r.logic.sit("b");
  r.logic.handle("a", { t: "pk_ante", table: "poker-1", amount: 4000 });
  r.logic.handle("b", { t: "pk_ante", table: "poker-1", amount: 10 });
  assert.equal(r.logic.handle("a", { t: "pk_action", table: "poker-1", action: "call" }), "Not enough money to call");
  r.logic.leave("a");
  assert.equal(r.t.seats[0].status, "folded");
  r.logic.handle("b", { t: "pk_action", table: "poker-1", action: "fold" });
  assert.equal(r.t.phase, "showdown");
  r.advance(6_001);
  assert.equal(r.t.seats[0].playerId, null);
  r.logic.reset();
  assert.equal(r.t.phase, "ante");
});
