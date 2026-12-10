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
import { FANCY_COST, RANKS, streetReply, type PotionData } from "../potions";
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
  assert.equal(streetReply({ temper: "chatty", cash: 100 }, o, true, false, yes).kind, "refuse");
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

test("rank: rep opens ranks with a crew-wide feed line and a story event", () => {
  const s = setup();
  s.pots.addRep(RANKS[1].rep);
  assert.ok(s.of("feed", null).some((m) => m.text.includes(RANKS[1].name)));
  assert.ok(s.events.some((e) => e.ev === "rank" && e.rank === 1));
});

test("mixing: a new recipe is a crew discovery with an auto name; fancy bottles cost a little and sell for more", () => {
  const s = setup();
  Object.assign(s.pl(s.a), { x: RV_BREW.x, z: RV_BREW.z });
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
