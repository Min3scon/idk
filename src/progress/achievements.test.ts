import { test } from "node:test";
import assert from "node:assert/strict";
import { ACHIEVEMENTS, MACHINE_GAMES, TABLE_KINDS, createAchievements, type StorageLike } from "./achievements";
import { ITEMS, UNLOCKS, isItemAvailable, priceOf, sanitizeLook } from "./unlocks";

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}
const make = (st = fakeStorage()) => ({ st, ach: createAchievements("test-key", st) });
const ids = (list: { id: string }[]) => list.map((a) => a.id);

test("first win unlocks Beginner's Luck once and awards chips", () => {
  const { ach } = make();
  assert.deepEqual(ids(ach.record({ type: "win", game: "roulette", amount: 50 })), ["first_win"]);
  assert.equal(ach.chips(), 5);
  assert.deepEqual(ach.record({ type: "win", game: "roulette", amount: 50 }), []);
  assert.equal(ach.chips(), 5);
});

test("win streaks: a loss resets, a push doesn't", () => {
  const { ach } = make();
  ach.record({ type: "win", game: "slots", amount: 10 });
  ach.record({ type: "loss", game: "slots", amount: 10 });
  ach.record({ type: "win", game: "slots", amount: 10 });
  ach.record({ type: "push", game: "blackjack" });
  ach.record({ type: "win", game: "slots", amount: 10 });
  assert.ok(!ach.list().find((a) => a.id === "hot_hands")!.unlocked);
  assert.deepEqual(ids(ach.record({ type: "win", game: "slots", amount: 10 })), ["hot_hands"]);
});

test("run_over resets the streak and counts bankruptcies", () => {
  const { ach } = make();
  ach.record({ type: "win", game: "slots", amount: 10 });
  ach.record({ type: "win", game: "slots", amount: 10 });
  assert.deepEqual(ids(ach.record({ type: "run_over", reason: "bankrupt", round: 2 })), ["rock_bottom"]);
  assert.deepEqual(ach.record({ type: "win", game: "slots", amount: 10 }), []);
  assert.equal(ach.stats().bankruptcies, 1);
  assert.deepEqual(ids(ach.record({ type: "run_over", reason: "missed_target", round: 1 })), ["no_cigar"]);
});

test("big win unlocks High Roller and its gold chain; whale gives the tux", () => {
  const { ach } = make();
  assert.equal(ach.isUnlocked("chain"), false);
  assert.deepEqual(ids(ach.record({ type: "win", game: "crash", amount: 1500 })), ["first_win", "high_roller"]);
  assert.equal(ach.isUnlocked("chain"), true);
  assert.equal(isItemAvailable("chain", ach), true);
  ach.record({ type: "win", game: "crash", amount: 6000 });
  assert.equal(ach.isUnlocked("tux"), true);
});

test("blackjack unlocks the dealer visor", () => {
  const { ach } = make();
  assert.deepEqual(ids(ach.record({ type: "blackjack" })), ["natural"]);
  assert.equal(ach.isUnlocked("visor"), true);
});

test("rounds: clearing round 5 also gives round 3, with progress shown for round 10", () => {
  const { ach } = make();
  assert.deepEqual(ids(ach.record({ type: "round_cleared", round: 5 })), ["round3", "round5"]);
  const r10 = ach.list().find((a) => a.id === "round10")!;
  assert.equal(r10.unlocked, false);
  assert.equal(r10.progress, 5);
  assert.equal(r10.goal, 10);
  assert.equal(ach.isUnlocked("cowboy"), true);
});

test("jobs: emergency pay, perfect score, punches and KOs", () => {
  const { ach } = make();
  const got = ids(ach.record({ type: "job_done", kind: "vault", reward: 300, emergency: true, score: 1 }));
  assert.deepEqual(got, ["honest_work", "flawless", "clutch"]);
  assert.equal(ach.isUnlocked("monocle"), true);
  assert.deepEqual(ach.record({ type: "job_done", kind: "vault", reward: 0, emergency: true, score: 0 }), []);
  assert.deepEqual(ids(ach.record({ type: "punched", ko: false })), []);
  assert.deepEqual(ids(ach.record({ type: "punched", ko: true })), ["pugilist"]);
  assert.deepEqual(ids(ach.record({ type: "got_punched", ko: false })), []);
  assert.deepEqual(ids(ach.record({ type: "got_punched", ko: true })), ["glass_jaw"]);
});

test("playing every table kind and every machine", () => {
  const { ach } = make();
  for (const k of TABLE_KINDS.filter((k) => k !== "machine")) ach.record({ type: "played", game: k });
  const last = MACHINE_GAMES.map((g) => ids(ach.record({ type: "played", game: g })));
  assert.deepEqual(last[0], ["tourist"]);
  assert.deepEqual(last[last.length - 1], ["button_masher"]);
  assert.equal(ach.isUnlocked("tophat"), true);
});

test("buying cosmetics with chips", () => {
  const { ach } = make();
  assert.equal(ach.unlockItem("party"), false); // can't afford
  ach.record({ type: "round_cleared", round: 3 }); // +10
  ach.record({ type: "win", game: "slots", amount: 1 }); // +5
  ach.record({ type: "blackjack" }); // +10
  assert.equal(ach.chips(), 25);
  assert.equal(ach.unlockItem("cap"), false); // free already
  assert.equal(ach.unlockItem("crown"), false); // achievement only
  assert.equal(ach.unlockItem("party"), true);
  assert.equal(ach.chips(), 25 - priceOf("party")!);
  assert.equal(ach.unlockItem("party"), false); // owned
  assert.equal(ach.spendChips(1000), false);
  assert.equal(ach.spendChips(-1), false);
  assert.equal(ach.spendChips(5), true);
  assert.equal(ach.chips(), 0);
});

test("progress persists across reloads and onChange fires", () => {
  const st = fakeStorage();
  const a = createAchievements("test-key", st);
  let changes = 0;
  a.onChange(() => changes++);
  a.record({ type: "blackjack" });
  assert.ok(changes > 0);
  const b = createAchievements("test-key", st);
  assert.equal(b.chips(), 10);
  assert.equal(b.isUnlocked("visor"), true);
  assert.ok(b.list().find((x) => x.id === "natural")!.unlocked);
  assert.equal(b.stats().blackjacks, 1);
});

test("corrupt or future-version saves start fresh instead of crashing", () => {
  const st = fakeStorage();
  st.data.set("test-key", "{not json");
  assert.equal(createAchievements("test-key", st).chips(), 0);
  st.data.set("test-key", JSON.stringify({ v: 99, chips: 500 }));
  assert.equal(createAchievements("test-key", st).chips(), 0);
});

test("piggy bank and tax man", () => {
  const { ach } = make();
  assert.deepEqual(ach.record({ type: "savings", amount: 900 }), []);
  assert.deepEqual(ids(ach.record({ type: "savings", amount: 1000 })), ["piggy"]);
  assert.deepEqual(ach.record({ type: "casino_event", kind: "happy_hour" }), []);
  assert.deepEqual(ids(ach.record({ type: "casino_event", kind: "tax_man" })), ["taxed"]);
});

test("works with no storage at all", () => {
  const ach = createAchievements("x", null);
  assert.deepEqual(ids(ach.record({ type: "blackjack" })), ["natural"]);
});

test("catalogue sanity", () => {
  assert.ok(ACHIEVEMENTS.length >= 20);
  assert.equal(new Set(ids(ACHIEVEMENTS)).size, ACHIEVEMENTS.length);
  for (const [id, r] of Object.entries(UNLOCKS)) {
    if (r.achievement) assert.ok(ACHIEVEMENTS.some((a) => a.id === r.achievement), `${id} -> missing achievement ${r.achievement}`);
    if (!r.free) assert.ok(r.cost !== undefined || r.achievement, `${id} can never be unlocked`);
  }
  // decent starter set in every slot (accessories also have the free "none")
  const minFree = { hat: 3, outfit: 2, accessory: 1, color: 5 };
  for (const slot of ["hat", "outfit", "accessory", "color"] as const) {
    assert.ok(ITEMS.filter((i) => i.slot === slot && i.rule.free).length >= minFree[slot], slot);
  }
  const empty = createAchievements("x", null);
  const look = sanitizeLook({ color: "#ff4d4d", hat: "crown", outfit: "hoodie", accessory: "chain" }, empty);
  assert.deepEqual(look, { color: "#5ad1ff", hat: "none", outfit: "hoodie", accessory: "none" });
});
