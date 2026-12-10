// EMP1 pure potion rules: quality tiers, the shared auto name, standards and the rank ladder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { QUALITY, RANKS, autoName, brewEffects, brewQuality, limitPer, qualityK, rankOf, recipeKey, repFor } from "./potions";

test("quality: the stir gives up to two tiers, lab gear and a premium mix-in add one each, capped at Legendary", () => {
  assert.equal(brewQuality(0, 0, []), 0, "a botched stir in the Rover: Flat");
  assert.equal(brewQuality(1, 0, ["honey"]), 2, "a perfect stir: Good");
  assert.equal(brewQuality(1, 2, ["honey"]), 3, "two lab pieces: Great");
  assert.equal(brewQuality(1, 5, ["cosmic_dust"]), QUALITY.length - 1, "full lab + cosmic dust: Legendary (capped)");
  assert.equal(brewQuality(0.5, 0, ["moon_salt"]), 2, "moon salt is premium");
});

test("auto names: the same recipe gets the same funny name on every screen; order matters", () => {
  const fx = brewEffects("fizz", ["glowberry", "thunder_tabs"]);
  assert.equal(autoName("fizz", ["glowberry", "thunder_tabs"], fx), "Zoomy Thunder Fizz");
  assert.equal(autoName("goo", [], brewEffects("goo", [])), "Boingy Goo");
  assert.notEqual(recipeKey("fizz", ["honey", "herb"]), recipeKey("fizz", ["herb", "honey"]));
});

test("standards: below a regular's standard they pay 60%, every tier above it +15%; no quality = old rule", () => {
  const c = { likes: ["glowing", "toast"] as const, budget: 100, loyalty: 0, std: 1 };
  const base = limitPer({ ...c, likes: [...c.likes] }, 50, ["burps"]);
  assert.equal(limitPer({ ...c, likes: [...c.likes] }, 50, ["burps"], 1), base);
  assert.equal(limitPer({ ...c, likes: [...c.likes] }, 50, ["burps"], 0), base * 0.6);
  assert.equal(limitPer({ ...c, likes: [...c.likes] }, 50, ["burps"], 3), base * 1.3);
  assert.equal(qualityK(0, undefined), 1);
});

test("rank: rep thresholds climb, a sale is a point per $10", () => {
  assert.equal(rankOf(0), 0);
  assert.equal(rankOf(RANKS[2].rep), 2);
  assert.equal(rankOf(1e9), RANKS.length - 1);
  assert.deepEqual([repFor(3), repFor(65), repFor(400)], [1, 7, 40]);
  for (let i = 1; i < RANKS.length; i++) assert.ok(RANKS[i].rep > RANKS[i - 1].rep && RANKS[i].districts >= RANKS[i - 1].districts);
});
