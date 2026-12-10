// Ticket P1, the potion hustle, through the host module: brew in the Rover, customers text, deal hand to hand.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { ItemId } from "../items";
import { RV_BREW } from "../rv";
import type { Player, RoomModule } from "./module";
import type { InventoryModule } from "./inventory";
import type { PotionsModule } from "./potions";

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
  const put = (id: string, x: number, z: number) => Object.assign(pl(id), { x, z });
  put(a, RV_BREW.x, RV_BREW.z);
  put(b, RV_BREW.x + 0.5, RV_BREW.z);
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
  return { room, a, b, sent, inv, pots, pl, put, bag, of, advance, send, give, potions, hold, orders, now: () => t };
}

test("brew: at the Rover's station, pays the base, uses the mix-ins, makes named bottles with effects and a fair price", () => {
  const s = setup();
  s.give(s.a, { glowberry: 1, thunder_tabs: 1 });
  const cash = s.pl(s.a).cash;
  s.send(s.a, { t: "potion_brew", base: "fizz", mix: ["glowberry", "thunder_tabs"], name: "Burpy Zoom", q: 1 });
  assert.equal(s.pl(s.a).cash, cash - 10, "the Fizz base costs $10");
  const [p] = s.potions(s.a);
  // Fizz adds Sparkly Burps; Glowberry adds Glowing; Thunder turns Glowing into Rainbow Hair, then adds Zoomies
  assert.deepEqual(p!.data, { name: "Burpy Zoom", base: "fizz", effects: ["burps", "rainbow", "zoomies"], value: 65 }, "$30 x (1 + 0.25 + 0.5 + 0.4)");
  assert.equal(p!.n, 7, "5 bottles plus 2 for a perfect stir");
  assert.equal(s.inv.count(s.a, "glowberry") + s.inv.count(s.a, "thunder_tabs"), 0, "mix-ins used up");
  assert.deepEqual(s.pots.state().potions!.recipes, [{ name: "Burpy Zoom", base: "fizz", mix: ["glowberry", "thunder_tabs"] }], "the crew's recipe book");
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
