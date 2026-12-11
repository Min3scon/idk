// EMP1 pure potion rules: quality tiers, the shared auto name, standards and the rank ladder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { QUALITY, RANKS, autoName, brewEffects, brewQuality, limitPer, qualityK, rankOf, recipeKey, repFor, streetBuyer } from "./potions";
import { CAST } from "./story";
import { DOORS } from "./interiors/index";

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

test("EMP2 strength: quality + effects and kicks, capped at quality + 2; Legendary is always the top", async () => {
  const { potionStrength, fizzLabel } = await import("./potions");
  assert.equal(potionStrength(0, ["burps"]), 1, "a Flat plain Fizz barely tickles");
  assert.equal(potionStrength(0, ["burps", "glowing", "zoomies", "floaty", "dragon", "rainbow"]), 2, "Flat caps at 2 however wild");
  assert.equal(potionStrength(1, ["burps", "zoomies"]), 2);
  assert.equal(potionStrength(2, ["burps", "glowing", "zoomies", "giggly"]), 4);
  assert.equal(potionStrength(3, ["burps", "glowing", "zoomies", "floaty", "dragon"]), 5, "a wild Great brew reaches the top");
  assert.equal(potionStrength(4, ["burps"]), 5, "Legendary always");
  assert.equal(potionStrength(undefined, ["burps"]), 1, "old bottles count as Fine");
  assert.equal(fizzLabel(3), "●●●○○ Wonky");
});

test("EMP2 side effects: picked by the potion's effects, unlocked by strength, the top tier is always the brute", async () => {
  const { sideEffects } = await import("./potions");
  assert.deepEqual(sideEffects(1, ["burps"]), ["cherry", "giggles"], "tier 1: red eyes and the giggles from burps");
  assert.ok(!sideEffects(1, ["zoomies"]).includes("jitters"), "jitters need strength 3");
  assert.ok(sideEffects(3, ["zoomies"]).includes("jitters"));
  assert.ok(sideEffects(3, ["toast"]).includes("munchies"));
  for (let s = 1; s < 5; s++) assert.ok(sideEffects(s + 1, ["glowing"]).length >= sideEffects(s, ["glowing"]).length, "stronger never has fewer");
  for (const fx of [["burps"], ["floaty", "moonwalk"], ["toast", "grumpy"]] as const) {
    const top = sideEffects(5, fx);
    assert.ok(top.includes("brute"), "Legendary / top strength always gives the Knuckle Dragger");
    assert.ok(!top.includes("noodle"), "brutes don't have noodle legs");
  }
  assert.ok(!sideEffects(4, ["floaty"]).includes("brute"));
  assert.ok(sideEffects(4, ["burps", "glowing", "zoomies", "giggly"]).length <= 6, "capped, the strongest kept");
});

test("EMP2 dose: stacking lifts the next bottle, past the limit you pass out; it fades over time", async () => {
  const { stackDose, doseLeft, DOSE } = await import("./potions");
  assert.deepEqual(stackDose(0, 3), { dose: 3, s: 3, out: false });
  assert.deepEqual(stackDose(4, 4), { dose: 8, s: 5, out: false }, "two Bonkers back to back make a brute");
  assert.equal(stackDose(8, 4).out, true, "a third one knocks you out");
  assert.equal(stackDose(5, 5).out, true, "two Legendaries too");
  assert.equal(doseLeft({ n: 5, at: 0 }, DOSE.fadeMs * 2), 3);
  assert.equal(doseLeft({ n: 1, at: 0 }, DOSE.fadeMs * 5), 0);
  assert.equal(doseLeft(undefined, 0), 0);
});

test("EMP2 word soup scrambles words but keeps their first and last letters", async () => {
  const { jumble } = await import("./potions");
  let seed = 7;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out = jumble("Officer this bottle is totally fine", rng).split(" ");
  assert.ok(out.length >= 6);
  for (const w of out.slice(0, 6)) assert.ok(/^[A-Za-z]+[a-z?]*$/.test(w));
  assert.notEqual(out.join(" "), "Officer this bottle is totally fine");
});

test("E offers a potion only to ordinary street people: story cast, seated gamblers, The House and doors keep E (Q4 #4)", () => {
  const ped = { kind: "ped", name: "Marge Sprocket", x: -30, z: 62, seated: false }, me = { x: -30, z: 61 };
  assert.ok(streetBuyer(ped, me), "a stranger on Lucky Lane");
  assert.ok(streetBuyer({ ...ped, kind: "customer" }, me), "a regular");
  assert.ok(!streetBuyer({ ...ped, name: CAST.twinA.name }, me), "a Gravel twin: the story sale (talk)");
  assert.ok(!streetBuyer({ ...ped, name: CAST.knuckles.name }, me), "Knuckles: pay him");
  assert.ok(!streetBuyer({ ...ped, kind: "cop" }, me), "no cops");
  assert.ok(!streetBuyer({ ...ped, seated: true }, me), "seated (a gambler, a diner)");
  assert.ok(!streetBuyer({ ...ped, x: 0, z: 0 }, { x: 0, z: 1 }), "inside The House");
  const d = DOORS.find((x) => x)!;
  assert.ok(!streetBuyer({ ...ped, x: d.x + 1, z: d.z }, { x: d.x, z: d.z + 0.5 }), "at a building door: Enter wins");
});
