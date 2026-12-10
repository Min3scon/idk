import test from "node:test";
import assert from "node:assert/strict";
import {
  EVENT_DEFS,
  EVENT_KINDS,
  EVENT_MONEY_FLOOR,
  challengeRewardMultiplier,
  isEventActive,
  nextEventDelayMs,
  payoutMultiplier,
  pickEvent,
  walletEffect,
  type CasinoEvent,
  type EventContext,
} from "./events";
import { TABLES } from "./layout";

/** Small seeded PRNG (mulberry32) so tests are repeatable. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CTX: EventContext = { round: 2, money: 3000, target: 3200, brokeMode: false };

function many(n: number, seed: number, ctx: EventContext = CTX): CasinoEvent[] {
  const rng = seeded(seed);
  return Array.from({ length: n }, (_, i) => pickEvent(rng, i * 100_000, ctx));
}

test("pickEvent is deterministic for the same rng sequence", () => {
  assert.deepEqual(many(200, 42), many(200, 42));
  assert.notDeepEqual(many(200, 42), many(200, 43));
});

test("every kind can fire and has copy", () => {
  const seen = new Set(many(3000, 7).map((e) => e.kind));
  for (const k of EVENT_KINDS) {
    assert.ok(seen.has(k), `${k} never picked`);
    assert.ok(EVENT_DEFS[k].name.length > 0 && EVENT_DEFS[k].blurb.length > 0);
  }
  assert.ok(EVENT_KINDS.length >= 6 && EVENT_KINDS.length <= 10);
});

test("durations are in range, and payout boosts last 15-30 s", () => {
  for (const ev of many(3000, 1)) {
    const d = ev.endsAt - ev.startsAt;
    const [lo, hi] = EVENT_DEFS[ev.kind].ms;
    assert.ok(d >= lo && d <= hi, `${ev.kind} lasted ${d}`);
    const boosts = TABLES.some((t) => payoutMultiplier(ev, t.kind, t.game, t.id) > 1);
    if (boosts) assert.ok(d >= 15_000 && d <= 30_000, `${ev.kind} boost lasted ${d}`);
  }
});

test("isEventActive follows startsAt/endsAt", () => {
  const ev = pickEvent(seeded(3), 1000, CTX);
  assert.equal(isEventActive(ev, 999), false);
  assert.equal(isEventActive(ev, 1000), true);
  assert.equal(isEventActive(ev, ev.endsAt), false);
  assert.equal(isEventActive(null, 1000), false);
});

test("nextEventDelayMs is roughly 45-90 s and shorter in later rounds", () => {
  const avg = (round: number) => {
    const rng = seeded(round);
    let s = 0;
    for (let i = 0; i < 2000; i++) {
      const d = nextEventDelayMs(rng, round);
      assert.ok(d >= 45_000 && d <= 90_000, `delay ${d}`);
      s += d;
    }
    return s / 2000;
  };
  assert.ok(avg(1) > avg(3));
  assert.ok(avg(3) > avg(6));
  assert.equal(nextEventDelayMs(() => 0.5, 99), nextEventDelayMs(() => 0.5, 5));
});

test("multipliers are never negative and stay within 0.5..2", () => {
  for (const ev of [null, ...many(2000, 9)]) {
    for (const t of TABLES) {
      const m = payoutMultiplier(ev, t.kind, t.game, t.id);
      assert.ok(m >= 0.5 && m <= 2, `${ev?.kind} ${t.id} ${m}`);
    }
    const c = challengeRewardMultiplier(ev);
    assert.ok(c >= 1 && c <= 2);
  }
});

test("specific multipliers", () => {
  const at = (kind: CasinoEvent["kind"], data?: CasinoEvent["data"]): CasinoEvent => ({ kind, name: "", blurb: "", startsAt: 0, endsAt: 1, data });
  assert.equal(payoutMultiplier(at("happy_hour"), "machine", "slots"), 1.5);
  assert.equal(payoutMultiplier(at("happy_hour"), "machine", "dice"), 1);
  assert.equal(payoutMultiplier(at("cold_deck"), "blackjack"), 0.8);
  assert.equal(payoutMultiplier(at("hot_table", { table: "roulette-2" }), "roulette", undefined, "roulette-2"), 2);
  assert.equal(payoutMultiplier(at("hot_table", { table: "roulette-2" }), "roulette", undefined, "roulette-1"), 1);
  assert.equal(payoutMultiplier(at("hot_table", { table: "roulette-2" }), "roulette"), 1);
  assert.equal(challengeRewardMultiplier(at("overtime")), 2);
  assert.equal(challengeRewardMultiplier(at("happy_hour")), 1);
});

test("hot_table always names a real non-machine table", () => {
  const ids = new Set(TABLES.filter((t) => t.kind !== "machine").map((t) => t.id));
  for (const ev of many(3000, 11)) if (ev.kind === "hot_table") assert.ok(ids.has(String(ev.data?.table)));
});

test("walletEffect never drops money below the floor and stays small", () => {
  for (const money of [0, 5, 100, EVENT_MONEY_FLOOR, EVENT_MONEY_FLOOR + 1, 400, 1000, 5000, 1e6]) {
    for (const target of [2000, 3200, 20_000, 1e6]) {
      for (const ev of many(500, money + target, { round: 3, money, target, brokeMode: false })) {
        const d = walletEffect(ev, money);
        assert.ok(Number.isInteger(d));
        if (d < 0) {
          assert.ok(money + d >= EVENT_MONEY_FLOOR, `${ev.kind} took ${d} from ${money}`);
          assert.ok(-d <= money * 0.1 + 1e-9 && -d <= target * 0.05 + 1);
        }
        assert.ok(Math.abs(d) <= target * 0.05 + 30, `${ev.kind} moved ${d} vs target ${target}`);
      }
    }
  }
  assert.equal(walletEffect(null, 1000), 0);
  assert.equal(walletEffect({ kind: "tax_man", name: "", blurb: "", startsAt: 0, endsAt: 1, data: { cap: 500 } }, NaN), 0);
});

test("no Tax Man when the team is broke, and no repeats", () => {
  const broke = many(3000, 5, { round: 2, money: 300, target: 3200, brokeMode: true });
  assert.ok(broke.every((e) => e.kind !== "tax_man"));
  const rng = seeded(8);
  for (let i = 0; i < 500; i++) assert.notEqual(pickEvent(rng, 0, { ...CTX, last: "happy_hour" }).kind, "happy_hour");
});

test("average effect over many picks is modest", () => {
  // Time-weighted extra payout per table over a long run: sum over events of (mult - 1) * duration,
  // divided by total time (events plus the gaps between them), averaged over every table.
  const rng = seeded(2026);
  let time = 0;
  let extra = 0;
  let wallet = 0;
  const N = 5000;
  for (let i = 0; i < N; i++) {
    time += nextEventDelayMs(rng, 3);
    const ev = pickEvent(rng, time, CTX);
    const d = ev.endsAt - ev.startsAt;
    for (const t of TABLES) extra += (payoutMultiplier(ev, t.kind, t.game, t.id) - 1) * d;
    wallet += walletEffect(ev, CTX.money);
  }
  const avgBoost = extra / (time * TABLES.length);
  assert.ok(Math.abs(avgBoost) < 0.05, `average payout boost ${avgBoost}`);
  // Per event, the wallet moves by well under 2% of the target on average.
  assert.ok(Math.abs(wallet / N) < CTX.target * 0.02, `average wallet effect ${wallet / N}`);
});

test("Lucky Penny and Slot Jam are small finds ($20-80), not paydays, however big the debt", () => {
  for (const r of [0, 0.5, 0.999]) for (const kind of ["lucky_penny", "slot_jam"] as const) {
    const i = EVENT_KINDS.indexOf(kind);
    // rng: first pick lands on `kind` (weights in EVENT_KINDS order are all > 0 here), then r for duration and amount
    const before = EVENT_KINDS.slice(0, i).reduce((s, k) => s + EVENT_DEFS[k].weight, 0), total = EVENT_KINDS.reduce((s, k) => s + EVENT_DEFS[k].weight, 0);
    const seq = [(before + 0.5) / total, r, r];
    const ev = pickEvent(() => seq.shift() ?? r, 0, { round: 1, money: 5000, target: 25_000, brokeMode: false });
    assert.equal(ev.kind, kind);
    const amount = walletEffect(ev, 5000);
    assert.ok(amount >= 20 && amount <= 80, `${kind} paid ${amount}`);
  }
});
