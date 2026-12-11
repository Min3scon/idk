// Ticket P1, the potion hustle, through the host module: brew in the Rover, customers text, deal hand to hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { ItemId } from "../items";
import { RV_BREW } from "../rv";
import type { Player, RoomModule } from "./module";
import type { InventoryModule } from "./inventory";
import { DISTRICTS, type PotionsModule } from "./potions";
import { ORDER_TTL, orderGap, type PotionData } from "../potions";
import type { NpcsModule } from "./npcs";
import type { LifeModule } from "./life";
import type { WantedModule } from "./wanted";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "FIZZ", name, look, level: 1, key, pkey: "p" + key });

function setup(save?: unknown) {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 11;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const room = new Room({ code: "FIZZ", now: () => t, rng, send: (to, msg) => sent.push({ to, msg }) });
  if (save) room.restoreRun(save as Record<string, unknown>);
  const internals = room as unknown as { players: Map<string, Player>; modules: RoomModule[] };
  const mod = <T>(name: string) => internals.modules.find((m) => m.name === name) as T;
  const a = room.join("s1", join("Ann", "ka"))!;
  const b = room.join("s2", join("Ben", "kb"))!;
  const pl = (id: string) => internals.players.get(id)!;
  const put = (id: string, x: number, z: number) => Object.assign(pl(id), { x, z, aboard: null }); // out in the world
  // at the Rover's brew station (car-local), the Rover parked in town: city customers don't text the desert (Q4 #14)
  Object.assign(pl(a), { x: 256, z: -384, aboard: { ...RV_BREW, ry: 0 } });
  Object.assign(pl(b), { x: 256, z: -384, aboard: { x: RV_BREW.x + 0.5, z: RV_BREW.z, ry: 0 } });
  const inv = mod<InventoryModule>("inventory"), pots = mod<PotionsModule>("potions");
  const bag = (id: string) => sent.filter((s) => s.to === id && s.msg.t === "inventory").map((s) => s.msg as Extract<ServerMsg, { t: "inventory" }>).pop()!;
  const of = <T extends ServerMsg["t"]>(type: T, to?: string) => sent.filter((s) => s.msg.t === type && (to === undefined || s.to === to)).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  const advance = (ms: number) => { for (let k = 0; k < ms; k += 1000) { t += Math.min(1000, ms - k); room.tick(); } };
  const send = (id: string, m: ClientMsg) => room.handle(id, m);
  const give = (id: string, items: Partial<Record<ItemId, number>>) => { for (const [k, n] of Object.entries(items)) inv.add(id, k as ItemId, n); };
  const potions = (id: string) => bag(id).slots.filter((s) => s?.id === "potion");
  /** Puts the first potion stack (optionally by name) in p's hand. */
  const hold = (id: string, name?: string) => send(id, { t: "inv_select", slot: bag(id).slots.findIndex((s, i) => i < 8 && s?.id === "potion" && (!name || s.data?.name === name)) });
  const orders = () => pots.state().potions!.orders;
  return { mod, room, a, b, sent, inv, pots, pl, put, bag, of, advance, send, give, potions, hold, orders, now: () => t };
}

test("brew: at the Rover's station, pays the base, uses the mix-ins, makes named bottles with effects and a fair price", () => {
  const s = setup();
  s.give(s.a, { glowberry: 1, thunder_tabs: 1 });
  const cash = s.pl(s.a).cash;
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: ["glowberry", "thunder_tabs"], name: "Burpy Zoom", q: 1 });
  assert.equal(s.pl(s.a).cash, cash - 10, "the Fizz base costs $10");
  const [p] = s.potions(s.a);
  // Fizz adds Sparkly Burps; Glowberry adds Glowing; Thunder turns Glowing into Rainbow Hair, then adds Zoomies
  assert.deepEqual(p!.data, { name: "Burpy Zoom", base: "fizz", effects: ["burps", "rainbow", "zoomies"], value: 65, q: 2 }, "$30 x (1 + 0.25 + 0.5 + 0.4); a perfect stir = Good quality");
  assert.equal(p!.n, 7, "5 bottles plus 2 for a perfect stir");
  assert.equal(s.inv.count(s.a, "glowberry") + s.inv.count(s.a, "thunder_tabs"), 0, "mix-ins used up");
  assert.deepEqual(s.pots.state().potions!.recipes, [{ name: "Burpy Zoom", base: "fizz", mix: ["glowberry", "thunder_tabs"], effects: ["burps", "rainbow", "zoomies"], by: "Ann" }], "the crew's recipe book");
});

test("mixing: transforms happen first and never duplicate an effect; a perfect-less stir makes 5", () => {
  const s = setup();
  s.give(s.a, { thunder_tabs: 1, moon_salt: 1 });
  s.send(s.a, { t: "potion_brew", base: "goo", mix: ["thunder_tabs", "moon_salt"], name: "Moon Bounce", q: 0 });
  const [p] = s.potions(s.a);
  // Goo: Bouncy -> Thunder: Bouncy->Moonwalk, +Zoomies -> Moon Salt: Zoomies->Floaty, Moonwalk already there
  assert.deepEqual(p!.data!.effects, ["moonwalk", "floaty"]);
  assert.equal(p!.data!.value, 82, "$40 x (1 + 0.45 + 0.6) = 82");
  assert.equal(p!.n, 5);
});

test("brew refusals: away from the station, missing items, too many mix-ins, a bad base, no cash for the base", () => {
  const s = setup();
  s.give(s.a, { honey: 9 });
  s.put(s.b, 0, -512);
  s.give(s.b, { honey: 1 });
  s.send(s.b, { t: "potion_brew", base: "fizz", mix: ["honey"], name: "x", q: 1 });
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: ["honey", "honey"], name: "x", q: 1 }); // fine: has 9
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: ["glowberry"], name: "x", q: 1 });
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: Array(9).fill("honey"), name: "x", q: 1 });
  s.send(s.a, { t: "potion_brew", base: "lava" as "fizz", mix: [], name: "x", q: 1 });
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: ["watch" as "honey"], name: "x", q: 1 });
  assert.equal(s.potions(s.b).length, 0, "Ben is outside the Rover");
  assert.equal(s.inv.count(s.a, "honey"), 7, "only the good brew used honey");
  assert.equal(s.potions(s.a).length, 1);
  s.pl(s.a).cash = 5;
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: ["honey"], name: "y", q: 1 });
  assert.equal(s.inv.count(s.a, "honey"), 7, "can't pay the base: nothing used");
  assert.ok(s.of("error", s.a).length >= 5);
});

test("potions with different names never merge; drinking one tells you its goofy effects", () => {
  const s = setup();
  s.give(s.a, { honey: 2 });
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: ["honey"], name: "Giggle Pop", q: 0 });
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: ["honey"], name: "Other Pop", q: 0 });
  assert.equal(s.potions(s.a).length, 2);
  s.hold(s.a, "Giggle Pop");
  s.send(s.a, { t: "inv_use", slot: s.bag(s.a).selected });
  assert.match(s.of("feed", s.a).pop()!.text, /Giggle Pop.*Sparkly Burps.*Giggly/);
  assert.equal(s.potions(s.a).find((p) => p!.data!.name === "Giggle Pop")!.n, 4);
  // everyone sees it: the room tells the whole crew who drank what
  const fx = s.sent.filter((m) => m.to === null && m.msg.t === "potion_fx").map((m) => m.msg as { id: string; fx: string[]; ms: number });
  assert.deepEqual(fx.map((f) => [f.id, f.fx]), [[s.a, ["burps", "giggly"]]]);
  assert.ok(fx[0].ms >= 10_000);
});

test("supplies: order ingredients at the brew station for a delivery markup; upgrade the cauldron for bigger batches", () => {
  const s = setup();
  const cash = s.pl(s.a).cash;
  s.send(s.a, { t: "potion_buy", item: "glowberry", n: 2 });
  assert.equal(s.inv.count(s.a, "glowberry"), 2);
  assert.equal(s.pl(s.a).cash, cash - 36, "$12 each + 50% delivery");
  s.send(s.a, { t: "potion_buy", item: "pistol" as "glowberry", n: 1 });
  assert.equal(s.pl(s.a).cash, cash - 36, "only ingredients");
  s.pl(s.a).cash = 1000;
  s.send(s.a, { t: "potion_upgrade" });
  assert.equal(s.pl(s.a).cash, 250, "the Copper Cauldron is $750");
  s.send(s.b, { t: "potion_brew", base: "fizz", mix: [], name: "Plain", q: 0 });
  assert.equal(s.potions(s.b)[0]!.n, 10, "the whole crew's batches are bigger");
});

// ---------------------------------------------------------------- customers, texts and deals

type S = ReturnType<typeof setup>;
const GIGGLE: PotionData = { name: "Giggle Pop", base: "fizz", effects: ["burps", "giggly"], value: 42 };
const plain = (s: S) => s.send(s.a, { t: "potion_brew", base: "fizz", mix: [], name: "Plain Pop", q: 0 });
const cust = (s: S, cid: string) => s.pots.customers.find((c) => c.id === cid)!;
const orderOf = (s: S, cid: string) => s.orders().find((o) => o.cid === cid);
/** Walks Ann to the order, puts the named potion in her hand and offers price. */
function deal(s: S, oid: string, price: number, name = "Giggle Pop") {
  const o = s.orders().find((x) => x.id === oid)!;
  s.put(s.a, o.x, o.z);
  s.hold(s.a, name);
  const before = s.sent.length;
  s.send(s.a, { t: "potion_deal", order: oid, price });
  assert.deepEqual(s.sent.slice(before).filter((x) => x.msg.t === "error").map((x) => x.msg), [], "no refusal");
  return s.of("potion_reply", s.a).pop()!;
}
/** A regular: the first starter after a liked sample, then tuned for clean numbers. */
function regular(s: S, loyalty: number) {
  plain(s);
  s.inv.add(s.a, "potion", 10, GIGGLE);
  s.advance(21_000);
  const o = s.orders()[0], c = cust(s, o.cid);
  c.likes = ["giggly", "floaty"];
  assert.equal(deal(s, o.id, 0).outcome, "sample");
  Object.assign(c, { likes: ["moonwalk", "floaty"], budget: 500, loyalty });
  return c;
}

test("first brew: two starter customers text the brewer asking for a free sample at a place and an hour", () => {
  const s = setup();
  plain(s);
  assert.equal(s.orders().length, 0);
  s.advance(21_000);
  const [o] = s.orders();
  assert.ok(o && o.sample && o.qty === 1);
  const t = s.of("potion_text", s.a).pop()!;
  assert.equal(t.from, o.name);
  assert.match(t.text, /free.*, [0-9]+(am|pm)$/);
  assert.ok(t.text.includes(`meet me at ${o.place}`));
  s.advance(40_000);
  assert.equal(s.orders().length, 2, "the second starter texts a bit later");
  assert.equal(s.of("potion_text", s.b).length, 0, "texts go to the brewer");
});

test("out in the desert, city customers wait: no orders till the contact's back in town (Q4 #14)", () => {
  const s = setup();
  for (const id of [s.a, s.b]) Object.assign(s.pl(id), { x: -2335, z: -395 }); // the camp
  plain(s); // the first brew: two starter customers want a sample
  s.inv.add(s.a, "potion", 5, GIGGLE);
  s.advance(61_000);
  assert.deepEqual(s.orders(), [], "nothing while the Rover's at the camp");
  for (const id of [s.a, s.b]) Object.assign(s.pl(id), { x: 256, z: -384 });
  s.advance(61_000);
  assert.ok(s.orders().length > 0, "back in town: the texts come");
});

test("samples are free; a liked one makes a regular who orders again, a dud gets a 'meh' and a retry later", () => {
  const s = setup();
  plain(s);
  s.inv.add(s.a, "potion", 5, GIGGLE);
  s.advance(61_000);
  const [o1, o2] = s.orders(), c1 = cust(s, o1.cid), c2 = cust(s, o2.cid);
  c1.likes = ["giggly", "floaty"];
  c2.likes = ["moonwalk", "floaty"];
  const cash = s.pl(s.a).cash;
  assert.equal(deal(s, o1.id, 99).outcome, "sample");
  assert.equal(s.pl(s.a).cash, cash, "a sample is free whatever you ask");
  assert.equal(s.potions(s.a).find((p) => p!.data!.name === "Giggle Pop")!.n, 4);
  assert.equal(deal(s, o2.id, 0).outcome, "meh");
  assert.equal(c2.sampled, false);
  s.advance(orderGap(0.2));
  assert.equal(orderOf(s, c1.id)?.sample, false, "the regular orders for real");
  assert.equal(orderOf(s, c2.id)?.sample, true, "the dud asks for another sample");
});

test("deals: too greedy gets one counteroffer, taking it pays the seller's own cash; a silly price walks", () => {
  const s = setup();
  const c = regular(s, 0);
  s.advance(orderGap(0.2));
  const o = orderOf(s, c.id)!;
  assert.equal(o.qty, 1);
  const [ann, ben] = [s.pl(s.a).cash, s.pl(s.b).cash];
  // Giggle Pop is worth $42; at loyalty 0 with no favourite effect they pay up to 10% over: $46.20
  const r = deal(s, o.id, 60);
  assert.deepEqual([r.outcome, r.price], ["counter", 45]);
  assert.equal(deal(s, o.id, 45).outcome, "accept");
  assert.deepEqual([s.pl(s.a).cash, s.pl(s.b).cash], [ann + 45, ben]);
  assert.equal(s.potions(s.a).find((p) => p!.data!.name === "Giggle Pop")!.n, 8, "handed over from the hand");
  assert.equal(c.loyalty, 0.1);
  s.advance(orderGap(0.1));
  assert.equal(deal(s, orderOf(s, c.id)!.id, 1000).outcome, "refuse");
  assert.ok(Math.abs(c.loyalty - 0.05) < 1e-9, "a silly offer costs loyalty");
  assert.equal(orderOf(s, c.id), undefined, "they walked");
});

test("loyalty: a devoted customer takes a 60% markup, orders every 2.4 min, and refers pals district by district", () => {
  const s = setup();
  const c = regular(s, 1);
  s.inv.add(s.a, "potion", 20, GIGGLE);
  for (let k = 0; k < 40 && s.pots.customers.length < 5; k++) {
    s.advance(c.next - s.now() + 1000);
    const o = orderOf(s, c.id)!;
    if ((s.potions(s.a).find((p) => p!.data!.name === "Giggle Pop")?.n ?? 0) < 3) s.inv.add(s.a, "potion", 10, GIGGLE);
    assert.equal(deal(s, o.id, Math.floor(42 * 1.6 * o.qty)).outcome, "accept", "$42 + 60%");
    assert.equal(c.next - s.now(), 144_000);
  }
  assert.deepEqual(s.pots.customers.slice(0, 5).map((x) => x.district), [...Array(4).fill(DISTRICTS[0]), DISTRICTS[1]]);
  assert.ok(s.of("potion_text", s.a).some((t) => t.from === c.name && /told my pal/.test(t.text)));
});

test("the customer waits at the meeting spot as a networked NPC once someone is near; no-shows text goodbye", () => {
  const s = setup();
  plain(s);
  s.advance(21_000);
  const o = s.orders()[0];
  assert.equal(o.npc, undefined, "nobody near yet");
  s.put(s.b, o.x + 30, o.z);
  s.advance(1000);
  const id = s.orders()[0].npc!, n = s.mod<NpcsModule>("npcs").get(id)!;
  assert.equal(n.name, o.name);
  assert.ok(Math.hypot(n.x - o.x, n.z - o.z) < 0.5);
  s.advance(ORDER_TTL);
  assert.ok(!s.orders().some((x) => x.id === o.id));
  assert.ok(s.of("potion_text", s.a).some((t) => /never showed/.test(t.text)));
  assert.ok(s.mod<LifeModule>("life").ambient.has(id), "they wander off into the crowd");
  assert.equal(cust(s, o.cid).loyalty, 0);
});

test("wanted.searchable counts contraband bottles; save/restore keeps customers, recipes and the cauldron (and cleans junk)", () => {
  const s = setup();
  plain(s);
  assert.equal(s.mod<WantedModule>("wanted").searchable(s.a), 5);
  s.advance(21_000);
  const save = JSON.parse(JSON.stringify(s.room.save())) as Record<string, unknown>;
  const t = setup(save);
  assert.deepEqual(t.pots.customers.map((c) => [c.name, c.likes]), s.pots.customers.map((c) => [c.name, c.likes]));
  assert.deepEqual(t.pots.recipes, [{ name: "Plain Pop", base: "fizz", mix: [], effects: ["burps"], by: "Ann" }]);
  const junk = setup({ potions: { customers: [{ id: 1 }, null], recipes: [{ name: "x", base: "lava", mix: [] }], cauldron: 9 } });
  assert.deepEqual([junk.pots.customers.length, junk.pots.recipes.length, junk.pots.cauldron], [0, 0, 1]);
});

test("potion names are school-safe; innocent words that contain rude ones are fine", async () => {
  const { cleanPotionName } = await import("../potions");
  for (const bad of ["Fuuuck Fizz", "sh1t juice", "Weed Pop", "big ASS soda", "C0caine"]) assert.equal(cleanPotionName(bad), undefined, bad);
  for (const ok of ["Grape Fizz", "Nightcap", "Class Act", "Crackle Pop", "Heroine Brew", "As Good As Gold"]) assert.equal(cleanPotionName(ok), ok, ok);
});

// ---------------------------------------------------------------- EMP2 side effects
const BRUTE_POT: PotionData = { name: "Gorilla Grog", base: "glimmer", effects: ["glowing", "zoomies", "floaty"], value: 90, q: 4 };
const MILD_POT: PotionData = { name: "Tickle Pop", base: "fizz", effects: ["burps"], value: 30, q: 0 };

function drinkSetup(pot: PotionData, n = 3) {
  const s = setup();
  s.put(s.a, 10, 10);
  s.put(s.b, 11, 10);
  s.inv.add(s.a, "potion", n, { ...pot });
  s.hold(s.a, pot.name);
  const drink = () => s.send(s.a, { t: "inv_use", slot: s.bag(s.a).selected });
  const fxs = () => s.of("potion_fx").filter((m) => m.id === s.a);
  return { ...s, drink, fxs };
}

test("EMP2: a drink carries its strength to everyone; Legendary makes a Knuckle Dragger who punches twice as hard", () => {
  const s = drinkSetup(BRUTE_POT);
  s.drink();
  const f = s.fxs().pop()!;
  assert.equal(f.s, 5, "Legendary is the top strength");
  assert.ok(f.ms >= 40_000, "and lasts longest");
  assert.match(s.of("feed", s.a).pop()!.text, /Gorilla Grog.*Knuckle Dragger/);
  assert.equal(s.pots.brute(s.a), true);
  // a brute's punch takes two hits off (PUNCH_HP 3: knocked out in two)
  s.send(s.a, { t: "punch", target: s.b } as ClientMsg);
  s.advance(2000);
  s.send(s.a, { t: "punch", target: s.b } as ClientMsg);
  assert.ok(s.pl(s.b).koUntil > s.now(), "knocked out by the second brute punch");
  s.advance(50_000);
  assert.equal(s.pots.brute(s.a), false, "wears off");
});

test("EMP2: weak bottles stay weak and short", () => {
  const s = drinkSetup(MILD_POT);
  s.drink();
  const f = s.fxs().pop()!;
  assert.equal(f.s, 1);
  assert.equal(f.ms, 20_000);
  assert.equal(s.pots.brute(s.a), false);
});

test("EMP2: drinking strong ones back to back stacks, then you pass out (no damage) and wake with a headache", () => {
  const s = drinkSetup(BRUTE_POT);
  const health = () => s.mod<{ f: Map<string, { hp: number }> }>("combat").f.get(s.a)!.hp, hp = health();
  s.drink();
  s.advance(1000);
  s.drink();
  const out = s.fxs().pop()!;
  assert.ok(out.out && out.out > 0, "the second Gorilla Grog knocks you out");
  assert.ok(s.pl(s.a).koUntil > s.now());
  assert.equal(s.pots.brute(s.a), false, "a passed-out brute isn't punching anyone");
  assert.match(s.of("feed").pop()!.text, /Ann.*passed out/);
  s.advance(13_000);
  assert.ok(s.of("wake").some((w) => w.id === s.a), "they come round");
  assert.equal(health(), hp, "no damage");
  s.drink();
  assert.equal(s.fxs().pop()!.out, undefined, "the dose was slept off");
});

test("EMP2: a (re)joined client asks who's under a potion and gets each one replayed with the time left", () => {
  const s = drinkSetup(MILD_POT);
  s.drink();
  s.advance(5000);
  s.send(s.b, { t: "potion_sync" });
  const f = s.of("potion_fx", s.b).filter((m) => m.sync);
  assert.equal(f.length, 1);
  assert.equal(f[0].id, s.a);
  assert.ok(f[0].ms <= 15_000 && f[0].ms > 10_000);
  s.advance(20_000);
  s.send(s.b, { t: "potion_sync" });
  assert.equal(s.of("potion_fx", s.b).filter((m) => m.sync).length, 1, "worn off: nothing more to replay");
});

test("EMP2: the Snack Goblin heals double from food", () => {
  const s = drinkSetup({ name: "Toasty Pop", base: "fizz", effects: ["burps", "toast", "zoomies"], value: 50, q: 2 });
  s.drink();
  assert.equal(s.pots.munchies(s.a), true);
  (s.mod<{ f: Map<string, { hp: number }> }>("combat").f.get(s.a)!).hp = 10; // hurt
  s.give(s.a, { burger: 1 });
  const slot = s.bag(s.a).slots.findIndex((x) => x?.id === "burger");
  s.send(s.a, { t: "inv_use", slot });
  assert.match(s.of("feed", s.a).pop()!.text, /Snack Goblin.*Burger \+\d+ HP/);
});
