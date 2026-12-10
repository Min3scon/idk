// The House (ticket 19): shared room games and floor rules. Play money only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RocketRound, rrCrash, rrMultiplier, RR_BET_MS, RR_DOUBLE_MS, RR_POP_MS } from "./house";

test("Rocket Rover: the multiplier starts at 1x and doubles every RR_DOUBLE_MS", () => {
  assert.equal(rrMultiplier(0), 1);
  assert.equal(rrMultiplier(RR_DOUBLE_MS), 2);
  assert.equal(rrMultiplier(RR_DOUBLE_MS * 2), 4);
  assert.equal(rrMultiplier(RR_DOUBLE_MS / 2), 1.41); // sqrt 2, floored to cents
});

test("Rocket Rover: house edge 4%, P(crash >= m) = 0.96 / m exactly at the boundary", () => {
  for (const m of [1.5, 2, 5, 10, 50]) {
    const edge = 1 - 0.96 / m; // r at or above this crashes at m or later
    assert.ok(rrCrash(edge + 1e-12) >= m, `r just above the edge reaches ${m}`);
    assert.ok(rrCrash(edge - 1e-6) < m, `r just below the edge pops before ${m}`);
  }
  assert.equal(rrCrash(0), 1, "about 4% of rockets pop on the pad");
  assert.equal(rrCrash(0.999999999), 100, "capped at 100x");
});

test("Rocket Rover: bet in the window, cash out mid-flight for stake x multiplier", () => {
  const r = new RocketRound(0);
  assert.equal(r.canBet("a", 5), "Minimum bet is $10");
  assert.equal(r.canBet("a", 100), null);
  r.place("a", "Ann", 100);
  r.place("b", "Bob", 50);
  assert.equal(r.canBet("a", 100), "You're already on this rocket");
  assert.equal(r.tick(RR_BET_MS - 1, () => 0.9), null);
  assert.equal(r.tick(RR_BET_MS, () => 1 - 0.96 / 3), "fly"); // crash at 3.00x
  assert.equal(r.pub().crash, 0, "the crash point stays secret while it flies");
  assert.equal(r.canBet("c", 100), "The rocket already launched");
  assert.equal(r.cash("a", RR_BET_MS + RR_DOUBLE_MS), 200);
  assert.equal(r.cash("a", RR_BET_MS + RR_DOUBLE_MS + 10), 0, "only once");
  assert.equal(r.tick(RR_BET_MS + RR_DOUBLE_MS * 1.6, () => 0), "pop"); // 3.03x >= 3
  assert.equal(r.cash("b", RR_BET_MS + RR_DOUBLE_MS * 1.6), 0, "too late: it popped");
  const pub = r.pub();
  assert.equal(pub.crash, 3);
  assert.deepEqual(pub.bets.map((b) => [b.id, b.cashed]), [["a", 2], ["b", 0]]);
  assert.equal(r.tick(RR_BET_MS + RR_DOUBLE_MS * 1.6 + RR_POP_MS, () => 0), "open");
  assert.equal(r.pub().bets.length, 0);
});

test("Rocket Rover: a cash-out request after the pop moment loses even before the tick sees it", () => {
  const r = new RocketRound(0);
  r.place("a", "Ann", 100);
  r.tick(RR_BET_MS, () => 1 - 0.96 / 2); // crash at 2.00x
  assert.equal(r.cash("a", RR_BET_MS + RR_DOUBLE_MS + 50), 0);
});

test("Rocket Rover: cashing out at a fixed target returns 96% over many rounds", () => {
  let s = 12345;
  const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const target of [1.5, 2, 4]) {
    let back = 0;
    const N = 200_000;
    for (let i = 0; i < N; i++) if (rrCrash(rng()) >= target) back += target;
    assert.ok(Math.abs(back / N - 0.96) < 0.012, `target ${target}: RTP ${back / N}`);
  }
});

import { HIGH_LIMIT_CASH, canEnterHighLimit, inHighLimit, HIGH_LIMIT, JACKPOT_SEED, jackpotSpin, jackpotRestore, pitStrike, pitBanned, PIT_BAN_MS, PIT_WINDOW_MS, type PitRecord } from "./house";

test("progressive jackpot: every slots spin grows the shared pot by 3% of the bet", () => {
  assert.deepEqual(jackpotSpin(25_000, 100, 0.5), { pot: 25_003, win: 0 });
  assert.deepEqual(jackpotSpin(30_000, 1_000, 0.5), { pot: 30_030, win: 0 });
});

test("progressive jackpot: a hit pays the pot (a $100+ spin takes all of it, smaller spins a share) and reseeds", () => {
  assert.deepEqual(jackpotSpin(40_000, 100, 0), { pot: JACKPOT_SEED, win: 40_003 });
  assert.deepEqual(jackpotSpin(100_000, 50, 0), { pot: 50_001.5, win: 50_000 }, "half the pot for a $50 spin; the rest stays");
  assert.deepEqual(jackpotSpin(26_000, 10, 0), { pot: JACKPOT_SEED, win: 2_600 }, "the house tops it back up to the seed");
});

test("progressive jackpot: restored from a save, junk falls back to the seed", () => {
  assert.equal(jackpotRestore({ pot: 123_456 }), 123_456);
  for (const junk of [null, 5, { pot: "lots" }, { pot: -1 }, { pot: Infinity }, { pot: 1e12 }]) assert.equal(jackpotRestore(junk), JACKPOT_SEED);
});

test("high-limit room: the velvet rope opens at $50k cash", () => {
  assert.equal(HIGH_LIMIT_CASH, 50_000);
  assert.equal(canEnterHighLimit(49_999), false);
  assert.equal(canEnterHighLimit(50_000), true);
  const cx = (HIGH_LIMIT.minX + HIGH_LIMIT.maxX) / 2, cz = (HIGH_LIMIT.minZ + HIGH_LIMIT.maxZ) / 2;
  assert.equal(inHighLimit(cx, cz), true);
  assert.equal(inHighLimit(cx, HIGH_LIMIT.maxZ + 1), false);
});

test("pit boss: a fight in the casino gets a warning, a second one inside a minute gets you thrown out", () => {
  const rec: PitRecord = { strikes: [], banUntil: 0 };
  assert.equal(pitStrike(rec, 1_000), "warn");
  assert.equal(pitStrike(rec, 1_000 + PIT_WINDOW_MS + 1), "warn", "the first strike has expired");
  assert.equal(pitStrike(rec, 2_000 + PIT_WINDOW_MS), "eject");
  assert.equal(pitBanned(rec, 2_000 + PIT_WINDOW_MS + PIT_BAN_MS - 1), true);
  assert.equal(pitBanned(rec, 2_000 + PIT_WINDOW_MS + PIT_BAN_MS), false);
  assert.deepEqual(rec.strikes, [], "a clean slate after the ban");
});

import { WheelEvent, WOFB_SEGMENTS, WOFB_PAYS, WOFB_EVERY_MS, WOFB_BET_MS, WOFB_SPIN_MS } from "./house";
import { PUSHER_PRIZES, PUSHER_WEIGHTS, SCRATCH_PAYS, SCRATCH_WEIGHTS, scratchCard, scratchPrize } from "./tables/machines";

test("Wheel of Fortune Bay: 20 segments, every colour returns 95-96%", () => {
  assert.equal(WOFB_SEGMENTS.length, 20);
  const rtp = WOFB_PAYS.map((pay, c) => Math.round((WOFB_SEGMENTS.filter((s) => s === c).length / 20) * pay * 1000) / 1000);
  assert.deepEqual(rtp, [0.95, 0.96, 0.96, 0.95]);
});

test("Wheel of Fortune Bay: opens every 10 minutes, takes bets, spins, pays the colour it lands on", () => {
  const w = new WheelEvent(0);
  assert.equal(w.canBet("a", 0, 100), "The wheel isn't taking bets yet");
  assert.equal(w.tick(WOFB_EVERY_MS - 1, () => 0), null);
  const t0 = WOFB_EVERY_MS;
  assert.equal(w.tick(t0, () => 0), "open");
  assert.equal(w.canBet("a", 4, 100), "Pick a colour");
  assert.equal(w.canBet("a", 0, 100), null);
  w.place("a", "Ann", 0, 100);
  w.place("b", "Bob", 3, 50);
  w.place("a", "Ann", 1, 20);
  assert.equal(w.tick(t0 + WOFB_BET_MS, () => 13 / 20 + 0.01), "spin"); // segment 13: the gold one
  assert.equal(w.pub().seg, 13);
  assert.equal(w.canBet("c", 0, 100), "The wheel is already spinning");
  assert.equal(w.tick(t0 + WOFB_BET_MS + WOFB_SPIN_MS, () => 0), "land");
  assert.deepEqual(w.payouts(), [{ id: "b", name: "Bob", win: 950 }]);
});

test("coin pusher returns about 95% and scratch cards exactly 95%", () => {
  const total = PUSHER_WEIGHTS.reduce((a, b) => a + b, 0);
  const pusher = PUSHER_WEIGHTS.reduce((a, w, i) => a + w * PUSHER_PRIZES[i], 0) / total;
  assert.equal(Math.round(pusher * 10_000) / 10_000, 0.9495);
  const sTotal = SCRATCH_WEIGHTS.reduce((a, b) => a + b, 0);
  const scratch = SCRATCH_WEIGHTS.reduce((a, w, i) => a + w * (i === 0 ? 0 : SCRATCH_PAYS[i - 1]), 0) / sTotal;
  assert.equal(scratch, 0.95);
});

test("scratch cards: the card you see always matches what it pays", () => {
  let s = 99;
  const rng = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i++) {
    const tier = i % SCRATCH_WEIGHTS.length;
    const cells = scratchCard(tier, rng);
    assert.equal(cells.length, 9);
    assert.equal(scratchPrize(cells), tier === 0 ? 0 : SCRATCH_PAYS[tier - 1], `tier ${tier}: ${cells}`);
  }
});
