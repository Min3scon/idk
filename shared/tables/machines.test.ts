import { test } from "node:test";
import assert from "node:assert/strict";
import { TABLES } from "../layout";
import type { TableSpot } from "../layout";
import type { MachineTable } from "../protocol";
import { WHEEL_SEGMENTS } from "../protocol";
import type { TableHost } from "./types";
import { ANIM_MS, COINFLIP_MULT, createMachine, diceMultiplier, diceWinChance, highLowMultiplier, highLowWinChance, SLOT_WEIGHTS, slotsPayout, WHEEL_WEIGHTS } from "./machines";

function fakeHost(rolls: number[] = [], money = 10_000) {
  let s = 7;
  const h = {
    t: 1_000_000, money, gives: [] as number[], takes: [] as number[], feeds: [] as string[], canBet: true,
    host: null as unknown as TableHost,
  };
  h.host = {
    now: () => h.t,
    rng: () => (rolls.length ? rolls.shift()! : ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)),
    money: () => h.money,
    take: (_p, a) => { if (a > h.money) return false; h.money -= a; h.takes.push(a); return true; },
    give: (_p, a) => { h.money += a; h.gives.push(a); },
    broadcast: () => {},
    feed: (t, k) => { h.feeds.push(`${k}:${t}`); },
    nameOf: (id) => id,
    canBet: () => h.canBet,
  };
  return h;
}
const spot = (game: NonNullable<TableSpot["game"]>) => TABLES.find((t) => t.kind === "machine" && t.game === game)!;

test("slots RTP by exact enumeration is 92-97%", () => {
  const T = SLOT_WEIGHTS.reduce((a, b) => a + b, 0);
  let ev = 0;
  for (let a = 0; a < 7; a++) for (let b = 0; b < 7; b++) for (let c = 0; c < 7; c++) ev += SLOT_WEIGHTS[a] * SLOT_WEIGHTS[b] * SLOT_WEIGHTS[c] * slotsPayout([a, b, c]);
  const rtp = ev / T ** 3;
  console.log("slots RTP", rtp);
  assert.ok(rtp > 0.92 && rtp < 0.97, String(rtp));
  assert.equal(slotsPayout([6, 6, 6]), 50);
  assert.equal(slotsPayout([0, 0, 3]), 2);
  assert.equal(slotsPayout([2, 0, 3]), 0.5);
  assert.equal(slotsPayout([1, 2, 3]), 0);
});

test("coinflip RTP 97.5%", () => assert.equal(0.5 * COINFLIP_MULT, 0.975));

test("wheel RTP ~95%", () => {
  const T = WHEEL_WEIGHTS.reduce((a, b) => a + b, 0);
  const rtp = WHEEL_SEGMENTS.reduce<number>((s, m, i) => s + (m * WHEEL_WEIGHTS[i]) / T, 0);
  console.log("wheel RTP", rtp, "uniform would be", WHEEL_SEGMENTS.reduce<number>((a, b) => a + b, 0) / 12);
  assert.ok(rtp > 0.93 && rtp < 0.97, String(rtp));
});

test("highlow RTP <= 96% for every card and guess, impossible guesses are 0", () => {
  let tot = 0, n = 0;
  for (let c = 1; c <= 13; c++) for (const g of ["higher", "lower"] as const) {
    const m = highLowMultiplier(c, g);
    if (m === 0) { assert.ok((c === 13 && g === "higher") || (c === 1 && g === "lower")); continue; }
    const rtp = m * highLowWinChance(c, g);
    assert.ok(rtp <= 0.96 + 1e-9 && rtp > 0.9, `${c} ${g} ${rtp}`);
    tot += rtp; n++;
  }
  console.log("highlow mean RTP", tot / n);
});

test("dice RTP <= 96% for over 2..11", () => {
  for (let o = 2; o <= 11; o++) {
    const rtp = diceMultiplier(o) * diceWinChance(o);
    assert.ok(rtp <= 0.96 + 1e-9 && rtp > 0.93, `${o} ${rtp}`);
  }
  assert.equal(diceWinChance(7), 15 / 36);
});

test("seat logic: single seat, leave frees it", () => {
  const h = fakeHost();
  const m = createMachine(spot("slots"), h.host);
  assert.equal(m.sit("a"), 0);
  assert.equal(m.sit("a"), 0);
  assert.equal(m.sit("b"), -1);
  m.leave("a");
  assert.equal(m.sit("b"), 0);
});

test("play: must be seated, min bet, busy refusal, payout reaches give", () => {
  const h = fakeHost([0.1]); // coin -> heads
  const m = createMachine(spot("coinflip"), h.host);
  assert.equal(m.handle("a", { t: "play", table: m.state.id, amount: 100, choice: "heads" }), "Sit at the machine first");
  m.sit("a");
  assert.match(m.handle("a", { t: "play", table: m.state.id, amount: 5, choice: "heads" })!, /Minimum/);
  assert.match(m.handle("a", { t: "play", table: m.state.id, amount: 100, choice: "edge" })!, /heads or tails/);
  assert.equal(h.takes.length, 0);
  assert.equal(m.handle("a", { t: "play", table: m.state.id, amount: 100, choice: "heads" }), null);
  assert.deepEqual(h.gives, [195]);
  assert.equal(h.money, 10_095);
  const st = m.state as MachineTable;
  assert.equal(st.last?.payout, 195);
  assert.equal(st.busyUntil, h.t + ANIM_MS.coinflip);
  assert.equal(m.handle("a", { t: "play", table: m.state.id, amount: 100, choice: "heads" }), "Wait for the machine");
  h.t += ANIM_MS.coinflip;
  assert.equal(m.handle("a", { t: "play", table: m.state.id, amount: 100, choice: "heads" }), null);
  h.canBet = false;
  h.t += 10_000;
  assert.match(m.handle("a", { t: "play", table: m.state.id, amount: 100, choice: "heads" })!, /closed/);
  m.reset();
  assert.equal(st.last, null);
  assert.equal(st.busyUntil, 0);
});

test("slots jackpot feeds big win", () => {
  const h = fakeHost([0.5, 0.999, 0.999, 0.999]); // first roll: initial high-low card
  const m = createMachine(spot("slots"), h.host);
  m.sit("a");
  m.handle("a", { t: "play", table: m.state.id, amount: 10, choice: undefined });
  const st = m.state as MachineTable;
  assert.deepEqual(st.last?.detail, { game: "slots", reels: [6, 6, 6] });
  assert.deepEqual(h.gives, [500]);
  assert.equal(h.feeds.length, 1);
});

test("highlow: card advances, impossible guess refused", () => {
  const h = fakeHost([12.5 / 13]); // initial card 13
  const m = createMachine(spot("highlow"), h.host);
  const st = m.state as MachineTable;
  assert.equal(st.card, 13);
  m.sit("a");
  assert.match(m.handle("a", { t: "play", table: st.id, amount: 10, choice: "higher" })!, /King/);
  assert.equal(h.takes.length, 0);
  h.host.rng = () => 4.5 / 13; // next card 5
  assert.equal(m.handle("a", { t: "play", table: st.id, amount: 100, choice: "lower" }), null);
  assert.equal(st.card, 5);
  assert.deepEqual(st.last?.detail, { game: "highlow", from: 13, to: 5, guess: "lower" });
  assert.equal(st.last?.payout, Math.round(100 * highLowMultiplier(13, "lower")));
});

test("dice: string choice accepted, bad over refused", () => {
  const h = fakeHost();
  const m = createMachine(spot("dice"), h.host);
  m.sit("a");
  assert.match(m.handle("a", { t: "play", table: m.state.id, amount: 10, choice: 12 })!, /2 to 11/);
  assert.equal(m.handle("a", { t: "play", table: m.state.id, amount: 10, choice: "7" }), null);
  const d = (m.state as MachineTable).last!.detail;
  assert.equal(d.game, "dice");
});
