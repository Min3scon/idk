import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { DOORS, interiorFor } from "../interiors";
import { PLACES, TOWN_BUILDINGS } from "../town";
import type { RoomModule } from "./module";
import type { NpcsModule } from "./npcs";
import type { InventoryModule } from "./inventory";
import type { ClockModule } from "./clock";
import { STOCK, stockOf } from "../shops/catalog";

/** mulberry32: a fixed but varied stream (a constant rng loops forever in some spawn searches). */
const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const shop = (kind: string) => PLACES.filter((q) => q.kind === kind).map((p) => TOWN_BUILDINGS.findIndex((b) => b.x === p.x && b.z === p.z)).find((i) => interiorFor(i).spawns.some((s) => s.role === "clerk"))!;

function setup(kind: string, o: { rng?: () => number } = {}) {
  let t = 1_000_000;
  let rng = o.rng ?? seeded(7);
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  const crimes: { kind: string; by: string }[] = [], alarms: { kind: string; by: string }[] = [];
  const wanted = { name: "wanted", crime: (c: { kind: string; by: string }) => void crimes.push(c), alarm: (c: { kind: string; by: string }) => void alarms.push(c) } as RoomModule;
  const room = new Room({ code: "ABCD", now: () => t, rng: () => rng(), send: (to, msg) => sent.push({ to, msg }), modules: [wanted] });
  const mods = (room as unknown as { modules: RoomModule[] }).modules, mod = <T,>(n: string) => mods.find((m) => m.name === n) as T;
  const players = (room as unknown as { players: Map<string, { x: number; z: number; cash: number; look: Look }> }).players;
  const a = room.join("s1", { t: "join", room: "ABCD", name: "Ann", look, level: 1, key: "ka" })!;
  const me = players.get(a)!;
  const b = shop(kind), it = interiorFor(b), till = it.spawns.find((s) => s.role === "clerk")!;
  Object.assign(me, { x: DOORS[b]!.x, z: DOORS[b]!.z, cash: 5000 });
  room.handle(a, { t: "enter", building: b });
  const counter = () => Object.assign(me, { x: till.x + Math.sin(till.ry) * 1.8, z: till.z + Math.cos(till.ry) * 1.8 });
  counter();
  const npcs = mod<NpcsModule>("npcs"), inv = mod<InventoryModule>("inventory");
  return {
    room, me, a, b, it, till, sent, crimes, alarms, inv, counter,
    /** A calm clerk: the next roll (the shotgun chance) comes up high. */
    calm: () => { const r0 = rng; rng = () => { rng = r0; return 0.99; }; },
    send: (m: ClientMsg) => room.handle(a, m),
    clerk: () => [...npcs.all()].find((n) => n.kind === "clerk" && Math.hypot(n.x - till.x, n.z - till.z) < 30)!, // anywhere in the shop (interior slots are 64 m apart): a robbed clerk runs off
    ev: (e: string) => sent.filter(({ msg }) => msg.t === "shop" && msg.ev === e).map(({ msg }) => msg as Record<string, unknown>),
    errors: () => sent.filter(({ msg }) => msg.t === "error").map(({ msg }) => (msg as { msg: string }).msg),
    advance: (ms: number, every = 0, m?: ClientMsg) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); if (m && every && k % every === 0) room.handle(a, m); } },
    nextDay: () => { t += mod<ClockModule>("clock").clock.dayMs; room.tick(); },
  };
}

test("buying a pistol at the gun shop: at the counter, with the cash, it lands in your bag", () => {
  const s = setup("gun");
  assert.ok(s.clerk(), "the gun shop has a clerk by day");
  s.me.x += 6; // too far from the counter
  s.send({ t: "shop_buy", ware: "pistol" });
  assert.equal(s.inv.count(s.a, "pistol"), 0);
  s.counter();
  s.send({ t: "shop_buy", ware: "burger" }); // not sold here
  s.send({ t: "shop_buy", ware: "pistol" });
  assert.equal(s.inv.count(s.a, "pistol"), 1);
  assert.equal(s.me.cash, 5000 - stockOf(s.it).find((w) => w.id === "pistol")!.price);
  assert.equal(s.ev("bought").length, 1);
  s.me.cash = 10;
  s.send({ t: "shop_buy", ware: "ammo_light" });
  assert.equal(s.inv.count(s.a, "ammo_light"), 0, "too broke for ammo");
  assert.equal(s.me.cash, 10);
  assert.equal(s.errors().length, 3);
});

test("robbing a convenience store: hands up, the bag fills faster while you aim, the alarm calls the police, the till stays empty till tomorrow", () => {
  const s = setup("convenience", { rng: seeded(3) });
  s.clerk().brave = false;
  s.inv.add(s.a, "pistol");
  s.send({ t: "shop_rob" });
  assert.equal(s.ev("rob").length, 0, "no weapon in hand yet");
  s.send({ t: "inv_select", slot: 0 });
  s.send({ t: "shop_rob" });
  assert.equal(s.clerk().anim, "handsUp");
  assert.deepEqual(s.crimes.map((c) => c.kind), ["rob"]);
  const cash0 = s.me.cash;
  s.advance(3000, 200, { t: "shop_rob_tick", aim: false }); // threatening only: 1/12 a second
  const slow = Number(s.ev("rob").at(-1)!.k);
  assert.ok(slow > 0.2 && slow < 0.3, `3 s unaimed fills about a quarter (${slow})`);
  assert.equal(s.me.cash, cash0);
  assert.deepEqual(s.alarms.map((c) => c.kind), [], "the alarm company hasn't called yet");
  s.advance(3500, 200, { t: "shop_rob_tick", aim: true });
  assert.equal(s.alarms.length, 1, "police called 6 s in");
  assert.equal(s.ev("robbed").length, 0);
  s.advance(3000, 200, { t: "shop_rob_tick", aim: true });
  assert.equal(s.ev("robbed").length, 1, "aiming finishes the bag at 9.5 s, not 12");
  assert.ok(s.me.cash - cash0 >= 150 && s.me.cash - cash0 <= 400, `till pays $150-400 (${s.me.cash - cash0})`);
  s.advance(4000);
  assert.equal(s.clerk().mood, "flee", "then the clerk runs for it");
  s.counter();
  s.sent.length = 0;
  s.send({ t: "shop_rob" });
  assert.match(s.errors().join(), /empty|Nobody/);
  const saved = s.room.save().shops as { robbed: [number, number][] };
  assert.ok(saved.robbed.some(([b]) => b === s.b), "the emptied till is saved");
  const r = (s.room as unknown as { modules: { name: string; restoreRun?(d: unknown): void }[] }).modules.find((m) => m.name === "shops")!;
  r.restoreRun!({ robbed: [[99999, 1], ["x", 2], [s.b, 3]] }); // junk is dropped
});

test("a robbery stops when you walk off or go quiet, and pays nothing", () => {
  const s = setup("convenience", { rng: seeded(3) });
  s.clerk().brave = false;
  s.inv.add(s.a, "bat");
  s.send({ t: "inv_select", slot: 0 });
  s.send({ t: "shop_rob" });
  const cash0 = s.me.cash;
  s.advance(1000, 200, { t: "shop_rob_tick", aim: true });
  s.advance(2500); // no ticks
  assert.equal(s.ev("rob_stop").length, 1);
  s.send({ t: "shop_rob_tick", aim: true });
  assert.equal(s.me.cash, cash0);
});

test("your first hold-up always works; after that a gun shop clerk may go for the shotgun, with a warning beat", () => {
  let roll = seeded(5);
  const s = setup("gun", { rng: () => roll() });
  s.inv.add(s.a, "knife");
  s.send({ t: "inv_select", slot: 0 });
  s.calm();
  s.send({ t: "shop_rob" });
  assert.equal(s.ev("fight").length, 0, "the first one: hands up");
  assert.equal(s.clerk().mood, "cower");
  s.advance(12_500, 200, { t: "shop_rob_tick", aim: false });
  assert.equal(s.ev("robbed").length, 1, "the bag fills without aiming");
  s.nextDay();
  s.room.handle(s.a, { t: "exit" });
  Object.assign(s.me, { x: DOORS[s.b]!.x, z: DOORS[s.b]!.z });
  s.advance(25_000);
  s.send({ t: "enter", building: s.b });
  s.counter();
  roll = () => 0.1; // under the gun shop's 0.6
  s.send({ t: "shop_rob" });
  assert.equal(s.ev("fight").length, 1);
  const c = s.clerk();
  assert.deepEqual([c.mood, c.gun, c.target], ["fight", "shotgun", s.a]);
  assert.ok(c.lastSwing > 1_037_500, "the warning beat: lastSwing set ahead at the hold-up (was the spawn's 0)");
});

test("the till refills the next in-game day", () => {
  const s = setup("diner", { rng: seeded(5) });
  s.inv.add(s.a, "pistol");
  s.send({ t: "inv_select", slot: 0 });
  s.calm();
  s.send({ t: "shop_rob" });
  s.advance(12_500, 200, { t: "shop_rob_tick", aim: false });
  assert.equal(s.ev("robbed").length, 1, "12 s of threatening fills the bag too");
  // Same day, a fresh clerk: one "empty" answer (the client relabels the till), not an error toast (Q6 R10)
  s.room.handle(s.a, { t: "exit" });
  Object.assign(s.me, { x: DOORS[s.b]!.x, z: DOORS[s.b]!.z });
  s.advance(25_000);
  s.send({ t: "enter", building: s.b });
  s.counter();
  s.sent.length = 0;
  s.send({ t: "shop_rob" });
  assert.deepEqual([s.ev("empty").length, s.errors().length], [1, 0]);
  s.nextDay();
  s.room.handle(s.a, { t: "exit" }); // the clerk ran off: come back in to a fresh one
  Object.assign(s.me, { x: DOORS[s.b]!.x, z: DOORS[s.b]!.z });
  s.advance(25_000);
  s.send({ t: "enter", building: s.b });
  s.counter();
  s.sent.length = 0;
  s.send({ t: "shop_rob" });
  assert.equal(s.ev("empty").length, 0, "a full till again");
});

test("selling a stolen watch at the pawn shop, and only there", () => {
  const s = setup("pawn");
  s.inv.add(s.a, "watch", 2);
  const cash0 = s.me.cash;
  s.send({ t: "shop_sell", item: "watch", n: 3 });
  assert.equal(s.inv.count(s.a, "watch"), 2, "can't sell what you haven't got");
  s.send({ t: "shop_sell", item: "watch", n: 2 });
  assert.equal(s.inv.count(s.a, "watch"), 0);
  assert.equal(s.me.cash - cash0, 2 * 132, "60% of $220 each");
  const j = setup("jeweller");
  j.inv.add(j.a, "watch");
  j.send({ t: "shop_sell", item: "watch" });
  assert.equal(j.inv.count(j.a, "watch"), 1);
});

test("a hoodie from the clothes shop goes straight on you; a Fizzy Grog makes you tipsy", () => {
  const s = setup("clothes");
  s.send({ t: "shop_buy", ware: "top:hoodie" });
  assert.equal(s.me.look.top, "hoodie");
  assert.equal(s.me.cash, 5000 - stockOf(s.it).find((w) => w.id === "top:hoodie")!.price);
  assert.equal((s.ev("bought")[0].look as Look).top, "hoodie");
  const b = setup("bar");
  b.send({ t: "shop_buy", ware: "grog" });
  b.send({ t: "inv_select", slot: 0 });
  b.send({ t: "inv_use", slot: 0 });
  assert.equal(b.ev("tipsy").length, 1);
  assert.equal(b.inv.count(b.a, "grog"), 0);
});

test("a shop sells its own list (I2): its signature ware, not another shop's", () => {
  const s = setup("convenience");
  const own = stockOf(s.it), only = own.find((w) => w.item && !STOCK.convenience.some((x) => x.id === w.id));
  assert.ok(only, `${s.it.name} sells nothing of its own`);
  s.send({ t: "shop_buy", ware: only.id });
  assert.equal(s.inv.count(s.a, only.item!), only.n ?? 1);
  assert.equal(s.me.cash, 5000 - only.price);
  s.send({ t: "shop_buy", ware: "painting" }); // the gallery's, not this shop's
  assert.equal(s.inv.count(s.a, "painting"), 0);
  assert.equal(s.me.cash, 5000 - only.price);
});
