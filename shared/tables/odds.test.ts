// Z20: every casino game's return-to-player, simulated through the real host logic (1,000,000 rounds each) with a
// sensible player strategy. On average the house wins every game. Run alone: npx tsx --test shared/tables/odds.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { TABLES, type TableSpot } from "../layout";
import type { ClientMsg, Table } from "../protocol";
import { handValue } from "../protocol";
import { createTable } from "./index";
import type { TableHost, TableLogic } from "./types";
import { mulberry32 } from "./horses";
import { evaluate } from "./poker-eval";
import { jackpotSpin, JACKPOT_SEED, RocketRound, RR_BET_MS, RR_DOUBLE_MS, RR_POP_MS, WheelEvent, WOFB_BET_MS, WOFB_EVERY_MS, WOFB_SHOW_MS, WOFB_SPIN_MS } from "../house";

const N = 1_000_000;
const BET = 100;
const results: string[] = [];

/** Drive one table for `rounds` rounds; `round` places bets and advances time. Returns returned / staked. */
function sim(spot: TableSpot, seed: number, round: (h: Harness) => void, rounds = N): number {
  const h = new Harness(spot, seed);
  for (let i = 0; i < rounds; i++) round(h);
  const rtp = h.back / h.staked;
  results.push(`${spot.kind}${spot.game ? `/${spot.game}` : ""}: ${(rtp * 100).toFixed(2)}%`);
  return rtp;
}

class Harness {
  now = 1;
  staked = 0;
  back = 0;
  readonly rng: () => number;
  readonly host: TableHost;
  readonly t: TableLogic;
  /** Slots only: the progressive jackpot each spin feeds (shared/room/house.ts stake()). */
  pot = JACKPOT_SEED;
  constructor(readonly spot: TableSpot, seed: number) {
    this.rng = mulberry32(seed);
    this.host = {
      now: () => this.now, rng: this.rng,
      take: (_p, a) => {
        this.staked += a;
        if (spot.game === "slots") { const r = jackpotSpin(this.pot, a, this.rng()); this.pot = r.pot; this.back += r.win; }
        return true;
      },
      give: (_p, a) => { this.back += a; },
      broadcast() {}, feed() {}, nameOf: () => "P", canBet: () => true,
    };
    this.t = createTable(spot, this.host);
    assert.ok(this.t.sit("p") >= 0);
  }
  get state(): Table { return this.t.state; }
  send(msg: Record<string, unknown>) {
    const e = this.t.handle("p", { table: this.spot.id, ...msg } as unknown as ClientMsg);
    assert.equal(e, null);
  }
  /** Tick until `done` (time jumps a second a tick). */
  until(done: () => boolean) { for (let i = 0; !done(); i++) { assert.ok(i < 1000, "stuck"); this.now += 1000; this.t.tick(); } }
}

const spot = (pred: (s: TableSpot) => boolean) => TABLES.find(pred)!;

// ---------------------------------------------------------------- blackjack: basic strategy without splits
/** Basic strategy for 6 decks, dealer stands on soft 17 (no splits in this game). */
function bjMove(cards: number[], up: number, canDouble: boolean): "hit" | "stand" | "double" {
  let total = 0, aces = 0;
  for (const c of cards) { const r = c % 13; if (r === 0) aces++; total += r === 0 ? 11 : r >= 9 ? 10 : r + 1; }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  const soft = aces > 0, u = up % 13 === 0 ? 11 : Math.min(10, (up % 13) + 1);
  const dbl = (ok: boolean, otherwise: "hit" | "stand") => (ok && canDouble ? "double" : otherwise);
  if (soft) {
    if (total >= 19) return "stand";
    if (total === 18) return u >= 3 && u <= 6 ? dbl(true, "stand") : u <= 8 ? "stand" : "hit";
    if (total === 17) return dbl(u >= 3 && u <= 6, "hit");
    if (total >= 15) return dbl(u >= 4 && u <= 6, "hit");
    if (total >= 13) return dbl(u >= 5 && u <= 6, "hit");
    return "hit";
  }
  if (total >= 17) return "stand";
  if (total >= 13) return u <= 6 ? "stand" : "hit";
  if (total === 12) return u >= 4 && u <= 6 ? "stand" : "hit";
  if (total === 11) return dbl(u <= 10, "hit");
  if (total === 10) return dbl(u <= 9, "hit");
  if (total === 9) return dbl(u >= 3 && u <= 6, "hit");
  return "hit";
}

test("blackjack RTP: 3:2, dealer stands on soft 17, 6 decks, basic strategy (no splits)", () => {
  const rtp = sim(spot((s) => s.id === "bj-1"), 1, (h) => {
    h.send({ t: "bj_bet", amount: BET });
    const st = h.state as Extract<Table, { kind: "blackjack" }>;
    while (st.phase === "playing" && st.turn === 0) {
      const seat = st.seats[0];
      h.send({ t: "bj_action", action: bjMove(seat.cards, st.dealer[0], seat.cards.length === 2) });
    }
    h.until(() => st.phase === "betting");
  });
  assert.ok(rtp > 0.97 && rtp < 1, `blackjack ${rtp}`);
  assert.equal(handValue([0, 5]), 17); // soft 17 counts 17: the dealer stands
});

// ---------------------------------------------------------------- roulette
test("roulette RTP: single zero, 35:1 straight, 1:1 even money (36/37 = 97.30%)", () => {
  let k = 0;
  const rtp = sim(spot((s) => s.kind === "roulette"), 2, (h) => {
    const st = h.state as Extract<Table, { kind: "roulette" }>;
    h.send({ t: "rl_bet", bet: k++ % 2 ? { kind: "red" } : { kind: "number", n: k % 37 }, amount: BET });
    h.until(() => st.phase === "result");
    h.until(() => st.phase === "betting");
  });
  assert.ok(rtp > 0.955 && rtp < 0.99, `roulette ${rtp}`);
});

// ---------------------------------------------------------------- horses
test("horses RTP: the track takes ~15%", () => {
  let k = 0;
  const rtp = sim(spot((s) => s.kind === "horses"), 3, (h) => {
    const st = h.state as Extract<Table, { kind: "horses" }>;
    h.until(() => st.phase === "betting" && st.horses.length > 0);
    h.send({ t: "horse_bet", horse: k++ % st.horses.length, amount: BET });
    h.until(() => st.phase === "result");
  });
  assert.ok(rtp > 0.82 && rtp < 0.88, `horses ${rtp}`);
});

// ---------------------------------------------------------------- Casino Hold'em: call with a pair+, a draw or a high card
function pokerCalls(hole: number[], flop: number[]): boolean {
  const cards = [...hole, ...flop];
  if (evaluate(cards).rank >= 1) return true;
  const suits = [0, 0, 0, 0];
  for (const c of cards) suits[Math.floor(c / 13)]++;
  if (Math.max(...suits) >= 4) return true;
  return hole.some((c) => c % 13 === 0 || c % 13 >= 9);
}

test("Casino Hold'em RTP (ante + call) with a simple calling strategy", () => {
  const rtp = sim(spot((s) => s.kind === "poker"), 4, (h) => {
    const st = h.state as Extract<Table, { kind: "poker" }>;
    h.send({ t: "pk_ante", amount: BET });
    const seat = st.seats[0];
    h.send({ t: "pk_action", action: pokerCalls(seat.cards, st.board.slice(0, 3)) ? "call" : "fold" });
    h.until(() => st.phase === "ante");
  });
  assert.ok(rtp > 0.96 && rtp < 1, `poker ${rtp}`);
});

// ---------------------------------------------------------------- machines
const CHOICES: Record<string, (i: number, card: number) => string | number | undefined> = {
  slots: () => undefined,
  coinflip: (i) => (i % 2 ? "heads" : "tails"),
  wheel: () => undefined,
  highlow: (_i, card) => (card <= 7 ? "higher" : "lower"),
  dice: (i) => 2 + (i % 10),
  plinko: () => undefined,
  crash: (i) => [1.2, 2, 5, 10][i % 4],
  cups: (i) => i % 3,
  pusher: () => undefined,
  scratch: () => undefined,
};
const MACHINE_RANGE: Record<string, [number, number]> = { slots: [0.91, 0.95] };

for (const game of Object.keys(CHOICES)) {
  test(`machine ${game} RTP`, () => {
    let i = 0;
    const rtp = sim(spot((s) => s.game === game), 10 + i, (h) => {
      const st = h.state as Extract<Table, { kind: "machine" }>;
      h.now += 10_000;
      h.send({ t: "play", amount: BET, choice: CHOICES[game](i++, st.card) });
    });
    const [lo, hi] = MACHINE_RANGE[game] ?? [0.93, 0.98];
    assert.ok(rtp > lo && rtp < hi, `${game} ${rtp}`);
  });
}

// ---------------------------------------------------------------- room games: Rocket Rover and the big wheel
test("Rocket Rover RTP (cash out at 1.5x / 2x / 5x / 20x)", () => {
  const rng = mulberry32(20), rr = new RocketRound(0);
  let staked = 0, back = 0, now = 0;
  for (let i = 0; i < N; i++) {
    rr.place("p", "P", BET); staked += BET;
    now = rr.at + RR_BET_MS; assert.equal(rr.tick(now, rng), "fly");
    const target = [1.5, 2, 5, 20][i % 4];
    back += rr.cash("p", rr.at + Math.ceil(RR_DOUBLE_MS * Math.log2(target)));
    now += 60_000; assert.equal(rr.tick(now, rng), "pop");
    now += RR_POP_MS; assert.equal(rr.tick(now, rng), "open");
  }
  const rtp = back / staked;
  results.push(`Rocket Rover: ${(rtp * 100).toFixed(2)}%`);
  assert.ok(rtp > 0.93 && rtp < 0.98, `rr ${rtp}`);
});

test("Wheel of Fortune Bay RTP (every colour in turn)", () => {
  const rng = mulberry32(21), w = new WheelEvent(0);
  let staked = 0, back = 0, now = 0;
  for (let i = 0; i < N; i++) {
    now = w.next; assert.equal(w.tick(now, rng), "open");
    w.place("p", "P", i % 4, BET); staked += BET;
    now += WOFB_BET_MS; w.tick(now, rng);
    now += WOFB_SPIN_MS; w.tick(now, rng);
    for (const x of w.payouts()) back += x.win;
    now += WOFB_SHOW_MS; w.tick(now, rng);
  }
  assert.equal(WOFB_EVERY_MS > 0, true);
  const rtp = back / staked;
  results.push(`Wheel of Fortune Bay: ${(rtp * 100).toFixed(2)}%`);
  assert.ok(rtp > 0.93 && rtp < 0.98, `wofb ${rtp}`);
});

test("RTP table", () => console.log(`\nRTP over ${N.toLocaleString("en-US")} rounds, $${BET} bets:\n  ${results.join("\n  ")}`));
