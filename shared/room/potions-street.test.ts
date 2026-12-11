// EMP1: selling potions to strangers on the street. They react by temperament, buyers drink it on the spot (everyone
// gets the effect), happy ones become regulars, cops nearby make the jumpy ones threaten to call them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { Player, RoomModule } from "./module";
import type { InventoryModule } from "./inventory";
import type { NpcsModule } from "./npcs";
import type { LifeModule } from "./life";
import type { WantedModule } from "./wanted";
import { NEW_RECIPE_REP, SIP_MS, type PotionEvent, type PotionsModule } from "./potions";
import { DEALER, FANCY_COST, HELPER, RANKS, dealerPick, dealerSale, helperCost, streetReply, type PotionData } from "../potions";
import { RV_BREW } from "../rv";
import type { Temper } from "../npc/life";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const POT: PotionData = { name: "Zoom Juice", base: "fizz", effects: ["burps", "zoomies"], value: 50 };
// a spot in Old Town, the first district regulars open in
const X = -358.5, Z = -100;

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 5;
  const ctl = { forced: null as number | null };
  const room = new Room({ code: "STRT", now: () => t, rng: () => ctl.forced ?? ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }) });
  const internals = room as unknown as { players: Map<string, Player>; modules: RoomModule[] };
  const mod = <T>(name: string) => internals.modules.find((m) => m.name === name) as T;
  const join = (name: string, key: string) => room.join("s" + key, { t: "join", room: "STRT", name, look, level: 1, key, pkey: "p" + key })!;
  const a = join("Ann", "a"), b = join("Ben", "b");
  const pl = (id: string) => internals.players.get(id)!;
  Object.assign(pl(a), { x: X, z: Z });
  Object.assign(pl(b), { x: X + 20, z: Z });
  const inv = mod<InventoryModule>("inventory"), pots = mod<PotionsModule>("potions"), npcs = mod<NpcsModule>("npcs");
  inv.add(a, "potion", 5, { ...POT });
  room.handle(a, { t: "inv_select", slot: 0 });
  const stranger = (temper: Temper, cash = 100, dx = 1.5) => {
    const n = mod<LifeModule>("life").person(X + dx, Z, 0)!;
    n.person = { job: "local", temper, armed: false, cash };
    n.mood = "idle";
    return n;
  };
  const of = <T extends ServerMsg["t"]>(type: T, to?: string | null) => sent.filter((s) => s.msg.t === type && (to === undefined || s.to === to)).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  const advance = (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } };
  const offer = (npc: string, price: number, sample = false) => { t += 1000; room.handle(a, { t: "potion_offer", npc, price, sample } as ClientMsg); return of("potion_street", a).pop()!; };
  const events: PotionEvent[] = [];
  const prev = pots.hooks.onEvent;
  pots.hooks.onEvent = (e) => { prev(e); events.push(e); };
  return { room, a, b, pl, inv, pots, npcs, ctl, stranger, of, advance, offer, events, sent };
}

test("streetReply: tempers, samples, haggling once, broke strangers and cops", () => {
  const yes = () => 0, no = () => 0.99;
  const o = { price: 50, value: 50, sample: false, effects: 2 };
  assert.equal(streetReply({ temper: "chill", cash: 100 }, o, false, false, yes).kind, "buy");
  assert.equal(streetReply({ temper: "chill", cash: 100 }, o, false, false, no).kind, "refuse", "not keen");
  assert.equal(streetReply({ temper: "grumpy", cash: 100 }, o, false, false, () => 0.5).kind, "weird", "the grumpy ones call you weird");
  assert.equal(streetReply({ temper: "chill", cash: 100 }, { ...o, sample: true, price: 0 }, false, false, () => 0.9).kind, "sample", "a freebie is easier");
  const h = streetReply({ temper: "chill", cash: 100 }, { ...o, price: 60 }, false, false, yes);
  assert.deepEqual(h, { kind: "haggle", price: 50 }, "a bit over fair: they haggle down to what they'd pay");
  assert.equal(streetReply({ temper: "chill", cash: 100 }, { ...o, price: 60 }, false, true, yes).kind, "refuse", "only one haggle");
  assert.equal(streetReply({ temper: "shady", cash: 100 }, { ...o, price: 62 }, false, false, yes).kind, "buy", "shady types pay over fair");
  assert.equal(streetReply({ temper: "chill", cash: 100 }, { ...o, price: 200 }, false, false, yes).kind, "refuse", "way over walks");
  assert.equal(streetReply({ temper: "chill", cash: 0 }, { ...o, value: 120, price: 120 }, false, false, yes).kind, "broke");
  assert.equal(streetReply({ temper: "nervous", cash: 100 }, o, true, false, yes).kind, "cops", "cops near: the jumpy ones threaten to call them");
  assert.deepEqual(streetReply({ temper: "chatty", cash: 100 }, o, true, false, yes), { kind: "refuse", cop: true }, "the rest say no because of the cop (Q6 R1)");
});

test("selling on the street: they drink it on the spot, everyone sees the effect, the seller gets the cash and rep", () => {
  const s = setup();
  const n = s.stranger("chill");
  const cash = s.pl(s.a).cash;
  s.ctl.forced = 0;
  const r = s.offer(n.id, 50);
  assert.equal(r.outcome, "buy");
  assert.equal(s.pl(s.a).cash, cash + 50, "the seller's own cash");
  assert.equal(s.inv.count(s.a, "potion"), 4, "one bottle handed over");
  assert.ok(s.of("act", null).some((m) => m.id === n.id && m.kind === "drink"), "everyone sees them drink");
  assert.ok(s.of("npc", null).some((m) => m.ev === "say" && m.id === n.id), "the reply is said out loud");
  assert.equal(n.mood, "busy", "they stop to drink");
  assert.equal(s.of("potion_fx").length, 0, "the effect waits for the sip");
  s.advance(SIP_MS + 200);
  const fx = s.of("potion_fx", null).pop()!;
  assert.deepEqual([fx.id, fx.fx], [n.id, ["burps", "zoomies"]], "the effect shows on the stranger for everyone");
  assert.equal(n.anim, "cheer");
  assert.equal(s.pots.rep, 5, "rep: a point per $10");
  assert.ok(s.events.some((e) => e.ev === "sale" && e.street && e.first && e.cash === 50), "story hook: first sale");
  const c = s.pots.customers.find((x) => x.name === n.name);
  assert.ok(c, "a happy buyer becomes a regular");
  assert.deepEqual(c!.look, n.look, "they keep their look when they come to meet you");
  assert.ok(s.of("potion_text", s.a).some((m) => m.from === n.name), "and texts you");
  assert.ok(s.events.some((e) => e.ev === "customer"));
});

test("street refusals: haggle once then walk, no second chances, too far, no potion, a free sample", () => {
  const s = setup();
  const n = s.stranger("chill");
  s.ctl.forced = 0;
  const h = s.offer(n.id, 60);
  assert.deepEqual([h.outcome, h.price], ["haggle", 50]);
  assert.equal(s.offer(n.id, 60).outcome, "refuse", "the same greedy price again: they walk");
  assert.match(s.offer(n.id, 10).text, /already/, "a stranger who said no won't hear another offer");
  const far = s.stranger("chill", 100, 8);
  s.offer(far.id, 40);
  assert.ok(s.of("error", s.a).pop()!.msg.includes("closer"));
  const m = s.stranger("chill", 100, -1.5);
  const before = s.pl(s.a).cash;
  assert.equal(s.offer(m.id, 0, true).outcome, "sample");
  assert.equal(s.pl(s.a).cash, before, "samples are free");
  assert.ok(s.events.some((e) => e.ev === "sample" && e.first));
  s.room.handle(s.a, { t: "inv_select", slot: -1 });
  const q = s.stranger("chill", 100, 1);
  s.offer(q.id, 40);
  assert.match(s.of("error", s.a).pop()!.msg, /Hold the potion/);
});

test("cops nearby: a nervous stranger threatens to call them and the seller gets light heat", () => {
  const s = setup();
  const n = s.stranger("nervous");
  s.npcs.spawn("cop", X + 10, Z);
  const w = (s.room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === "wanted") as WantedModule;
  const alarms: string[] = [];
  w.alarm = (c) => void alarms.push(c.kind + ":" + c.by);
  s.ctl.forced = 0;
  assert.equal(s.offer(n.id, 40).outcome, "cops");
  assert.deepEqual(alarms, ["fizz:" + s.a], "light heat on the seller");
  assert.equal(n.anim, "phone");
  assert.equal(s.inv.count(s.a, "potion"), 5, "no sale");
  assert.equal(s.pots.rep, 0);
  assert.ok(s.of("npc", null).some((m) => m.ev === "say" && m.id === n.id));
});

test("cops nearby: a calm stranger says no and names the cop, so it isn't bad luck (Q6 R1)", () => {
  const s = setup();
  const n = s.stranger("chill");
  const cop = s.npcs.spawn("cop", X + 10, Z)!;
  s.ctl.forced = 0;
  const r = s.offer(n.id, 40);
  assert.equal(r.outcome, "refuse");
  assert.ok(cop.name && r.text.includes(cop.name), `${cop.name}: ${r.text}`);
  assert.equal(s.inv.count(s.a, "potion"), 5, "no sale");
});

test("rank: rep opens ranks with a crew-wide feed line and a story event", () => {
  const s = setup();
  s.pots.addRep(RANKS[1].rep);
  assert.ok(s.of("feed", null).some((m) => m.text.includes(RANKS[1].name)));
  assert.ok(s.events.some((e) => e.ev === "rank" && e.rank === 1));
});

test("mixing: a new recipe is a crew discovery with an auto name; fancy bottles cost a little and sell for more", () => {
  const s = setup();
  Object.assign(s.pl(s.a), { aboard: { ...RV_BREW, ry: 0 } }); // at the Rover's brewing corner (car-local)
  s.inv.add(s.a, "glowberry", 2);
  s.inv.add(s.a, "thunder_tabs", 2);
  s.room.handle(s.a, { t: "potion_brew", base: "fizz", mix: ["glowberry", "thunder_tabs"], name: "", q: 1, color: "#ff4f8b" });
  assert.ok(s.of("feed", null).some((m) => m.text.includes("discovered a new recipe: Zoomy Thunder Fizz")), "everyone hears about it");
  assert.equal(s.pots.rep, NEW_RECIPE_REP);
  assert.ok(s.events.some((e) => e.ev === "recipe") && s.events.some((e) => e.ev === "brew" && e.first && e.firstMix));
  const plain = (s.inv as unknown as { bags: Map<string, { slots: ({ data?: Record<string, unknown> } | null)[] }> }).bags.get(s.a)!.slots.find((x) => x?.data?.name === "Zoomy Thunder Fizz")!.data as PotionData;
  assert.equal(plain.color, "#ff4f8b");
  const cash = s.pl(s.a).cash;
  s.room.handle(s.a, { t: "potion_brew", base: "fizz", mix: ["glowberry", "thunder_tabs"], name: "", q: 1, fancy: true });
  assert.equal(s.pots.rep, NEW_RECIPE_REP, "the same recipe again: no new discovery");
  assert.equal(s.pots.recipes.filter((r) => r.name === "Zoomy Thunder Fizz").length, 1, "one page per recipe");
  const fancy = (s.inv as unknown as { bags: Map<string, { slots: ({ data?: Record<string, unknown> } | null)[] }> }).bags.get(s.a)!.slots.filter((x) => x?.data?.name === "Zoomy Thunder Fizz").map((x) => x!.data as PotionData).find((d) => d.fancy)!;
  assert.equal(s.pl(s.a).cash, cash - 10 - FANCY_COST * 7, "the base plus $3 a bottle");
  assert.equal(fancy.value, Math.round(plain.value * 1.15));
});

test("dealers: pick the stack a regular likes best; sell 1-3 bottles at 90% of the in-person price", () => {
  const c = { likes: ["zoomies", "toast"] as ("zoomies" | "toast")[], budget: 100, loyalty: 1, std: 0 };
  const stock = [{ data: { ...POT, effects: ["burps" as const], value: 90 }, n: 5 }, { data: POT, n: 2 }];
  assert.equal(dealerPick(c, stock), 1, "favourite effect beats the dearer bottle");
  assert.equal(dealerPick(c, []), -1);
  assert.deepEqual(dealerSale(c, stock[1]), { qty: 2, price: 2 * Math.floor(50 * 1.7 * 0.9) }, "a devoted regular takes 3 if there are 3; here 2");
});

test("dealers: hire by rank, auto-assign the district's regulars, stock them in person, they sell on a timer, collect the takings", () => {
  const s = setup();
  s.room.handle(s.a, { t: "potion_dealer", action: "hire" });
  assert.match(s.of("error", s.a).pop()!.msg, /Corner Brewer/, "no dealers for a Fizz Kid");
  s.pots.addRep(RANKS[1].rep);
  // a regular in Old Town (met on the street)
  s.ctl.forced = 0;
  const n = s.stranger("chill");
  s.offer(n.id, 50);
  const c = s.pots.customers.find((x) => x.name === n.name)!;
  s.pl(s.a).cash = 1000;
  s.room.handle(s.a, { t: "potion_dealer", action: "hire" });
  const d = s.pots.dealers[0];
  assert.ok(d, "hired");
  assert.equal(s.pl(s.a).cash, 1000 - DEALER.hire[0]);
  assert.equal(c.dealer, d.id, "the district's regulars go to the new dealer");
  s.room.handle(s.a, { t: "potion_dealer", action: "hire" });
  assert.equal(s.pots.dealers.length, 1, "one slot at Corner Brewer");
  s.room.handle(s.a, { t: "potion_dealer", action: "stock", dealer: d.id });
  assert.match(s.of("error", s.a).pop()!.msg, /Meet/, "hand-overs are in person");
  Object.assign(s.pl(s.a), { x: d.x, z: d.z });
  s.room.handle(s.a, { t: "potion_dealer", action: "stock", dealer: d.id });
  assert.equal(s.inv.count(s.a, "potion"), 0, "the whole stack in hand");
  assert.equal(s.pots.state().potions!.dealers[0].stock, 4);
  c.next = 0;
  s.ctl.forced = null; // a constant rng can spin other modules' random picks forever
  const risk = [DEALER.risk, DEALER.nightRisk];
  DEALER.risk = DEALER.nightRisk = 0; // no arrest
  s.advance(DEALER.everyMs + 1500);
  [DEALER.risk, DEALER.nightRisk] = risk;
  const pub = s.pots.state().potions!.dealers[0];
  assert.ok(pub.sold >= 1 && pub.cash > 0, "sold to their regular, takings after the cut");
  assert.ok(!s.of("potion_text", s.a).some((m) => m.from === c.name && /meet me/.test(m.text)), "a dealer's regular doesn't text you");
  const before = s.pl(s.a).cash;
  s.room.handle(s.a, { t: "potion_dealer", action: "collect", dealer: d.id });
  assert.equal(s.pl(s.a).cash, before + pub.cash);
});

test("dealers get arrested sometimes: stock gone, half the takings, out of jail later", () => {
  const s = setup();
  s.pots.addRep(RANKS[1].rep);
  s.ctl.forced = 0;
  s.offer(s.stranger("chill").id, 50);
  s.pl(s.a).cash = 1000;
  s.room.handle(s.a, { t: "potion_dealer", action: "hire" });
  const d = s.pots.dealers[0];
  Object.assign(s.pl(s.a), { x: d.x, z: d.z });
  s.room.handle(s.a, { t: "potion_dealer", action: "stock", dealer: d.id });
  for (const c of s.pots.customers) c.next = 0;
  s.ctl.forced = null;
  const risk = [DEALER.risk, DEALER.nightRisk];
  DEALER.risk = DEALER.nightRisk = 1; // the arrest roll hits
  s.advance(DEALER.everyMs + 1500);
  [DEALER.risk, DEALER.nightRisk] = risk;
  assert.ok(d.jail > 0 && d.stock.length === 0, "busted");
  assert.ok(s.of("feed", null).some((m) => m.text.includes("arrested")));
});

test("lab helper: hire at Potion Peddler, fund them, they brew the chosen recipe onto the shelf, take it at a brew station", () => {
  const s = setup();
  Object.assign(s.pl(s.a), { aboard: { ...RV_BREW, ry: 0 } }); // at the Rover's brewing corner (car-local)
  s.inv.add(s.a, "honey", 1);
  s.room.handle(s.a, { t: "potion_brew", base: "fizz", mix: ["honey"], name: "", q: 0 });
  s.pl(s.a).cash = 5000;
  s.room.handle(s.a, { t: "potion_helper", action: "hire" });
  assert.equal(s.pots.helper, null, "needs the rank");
  s.pots.addRep(RANKS[2].rep);
  s.room.handle(s.a, { t: "potion_helper", action: "hire" });
  const h = s.pots.state().potions!.helper!;
  assert.equal(h.recipe, s.pots.recipes[0].name, "brews the newest recipe");
  assert.equal(h.cost, helperCost("fizz", ["honey"]));
  s.advance(HELPER.everyMs + 1000);
  assert.ok(s.of("potion_text", null).some((m) => /supply money/.test(m.text)), "asks for supply money");
  s.room.handle(s.a, { t: "potion_helper", action: "fund", amount: 500 });
  s.advance(HELPER.everyMs + 1000);
  assert.equal(s.pots.state().potions!.helper!.shelf, 5);
  assert.equal(s.pots.state().potions!.helper!.float, 500 - h.cost);
  const had = s.inv.count(s.a, "potion");
  s.room.handle(s.a, { t: "potion_helper", action: "take" });
  assert.equal(s.inv.count(s.a, "potion"), had + 5);
  const save = s.pots.saveRun!();
  assert.match(JSON.stringify(save), /"float":/, "the helper is saved");
});

test("EMP2 streetReply: very strong bottles scare the timid, fans of strong brews pay more", () => {
  const o = { price: 50, value: 50, sample: false, effects: 2 };
  const r = streetReply({ temper: "chill", cash: 100 }, { ...o, strength: 5 }, false, false, () => 0.5);
  assert.deepEqual(r, { kind: "refuse", strong: true }, "a chill stranger balks at a Gorilla Grog");
  assert.equal(streetReply({ temper: "chill", cash: 100 }, { ...o, strength: 3 }, false, false, () => 0).kind, "buy", "3 is fine");
  assert.equal(streetReply({ temper: "shady", cash: 200 }, { ...o, price: 80, strength: 5 }, false, false, () => 0).kind, "buy", "a shady fan pays 50 x 1.25 x 1.36 for the top tier");
  assert.equal(streetReply({ temper: "shady", cash: 200 }, { ...o, price: 80, strength: 1 }, false, false, () => 0).kind, "haggle", "not for a weak one");
});
