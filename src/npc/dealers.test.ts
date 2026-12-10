import { test } from "node:test";
import assert from "node:assert/strict";
import { TABLES } from "../../shared/layout";
import { DEALERS, dealerKey, dealerLines, dealerReact, type DealerEvent, type ReactCtx } from "./dealers";

const EVENTS: DealerEvent[] = ["sit", "bet", "deal", "win", "bigwin", "lose", "bust", "blackjack", "push", "fold", "jackpot", "broke", "idle", "leave"];
const ctx: ReactCtx = { money: 123456, target: 1500000, round: 12, brokeMode: true, timeLeftS: 599, playerName: "Maximilian", amount: 250000, payout: 9999999, streak: 12 };
const games = ["slots", "wheel", "coinflip", "dice", "highlow", "plinko", "crash", "cups", "pusher", "scratch"];

test("every table has a dealer or machine attendant", () => {
  for (const t of TABLES) assert.ok(dealerKey(t.id, t.game ?? ""), `no dealer for ${t.id}`);
  for (const g of games) assert.ok(DEALERS[`machine:${g}`], `no attendant for ${g}`);
  for (const id of ["plinko-1", "crash-2", "cups-1"]) assert.ok(dealerKey(id, id.split("-")[0]));
});

test("every line fits a speech bubble (<= 90 chars)", () => {
  for (const key of Object.keys(DEALERS)) {
    const id = key.startsWith("machine:") ? key.slice(8) + "-1" : key;
    const game = key.startsWith("machine:") ? key.slice(8) : "";
    for (const e of EVENTS) {
      const n = dealerLines(key)[e]?.length ?? 0;
      if (n) assert.ok(n >= 4, `${key} ${e} has only ${n} lines`);
      for (let i = 0; i < n * 6; i++) {
        const line = dealerReact(id, game, e, ctx);
        assert.ok(line && line.length <= 90, `${key} ${e}: ${line} (${line?.length})`);
        assert.ok(!line.includes("{") && !line.includes("undefined"));
      }
    }
  }
});

test("no immediate repeats, null when not applicable", () => {
  let prev: string | null = null;
  for (let i = 0; i < 200; i++) {
    const line = dealerReact("bj-2", "", "win", ctx);
    assert.notEqual(line, prev);
    prev = line;
  }
  assert.equal(dealerReact("bj-1", "", "jackpot", ctx), null);
  assert.equal(dealerReact("slots-3", "slots", "blackjack", ctx), null);
  assert.equal(dealerReact("nowhere", "", "sit", ctx), null);
});
