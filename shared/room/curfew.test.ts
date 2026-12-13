// Ticket H2: curfew 22:00-05:00. Patrols stop anyone they see outside: questions, a search, then a warning, a fine
// or (potions / a weapon) a star; running from a stop is worse. Indoors is safe. Lots of potions in public near a cop
// draws light heat at any hour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { curfew } from "../curfew";
import { RV_SPOT } from "../town";
import type { ServerMsg } from "../protocol";
import { setup } from "./lab.fixture";
import type { ClockModule } from "./clock";
import type { CurfewModule } from "./curfew";
import type { NpcsModule } from "./npcs";
import type { WantedModule } from "./wanted";
import type { CarsModule } from "./cars";
import { AMBIENT_MODELS } from "../cars";

test("curfew hours: a warning from 21:30, on from 22:00 until 05:00", () => {
  assert.equal(curfew(12), "off");
  assert.equal(curfew(21.49), "off");
  assert.equal(curfew(21.5), "soon");
  assert.equal(curfew(22), "on");
  assert.equal(curfew(23.9), "on");
  assert.equal(curfew(0), "on");
  assert.equal(curfew(4.99), "on");
  assert.equal(curfew(5), "off");
});

/** Ben out at the camp at `hour` (Ann is at home); the curfew messages Ben gets. */
function night(hour: number) {
  const s = setup(), clock = s.mod<ClockModule>("clock"), wanted = s.mod<WantedModule>("wanted");
  wanted.dispatch = false; // the star rules only: no units come
  let t0 = 0;
  s.advance(100);
  t0 = s.sent.length;
  clock.clock = { epoch: Math.round(1_000_100 - (hour / 24) * clock.clock.dayMs), dayMs: clock.clock.dayMs };
  Object.assign(s.ben.p, { x: RV_SPOT.x + 3, z: RV_SPOT.z + 3, cash: 200 });
  const msgs = () => s.sent.slice(t0).filter((m) => m.to === s.ben.id && m.msg.t === "curfew").map((m) => m.msg as Extract<ServerMsg, { t: "curfew" }>);
  return { ...s, wanted, msgs, curfew: s.mod<CurfewModule>("curfew") };
}

test("at 23:00 a patrol stops you outside: questions, a pat-down, then a warning; the next stop costs a fine", () => {
  const s = night(23);
  s.advance(25_000);
  assert.deepEqual(s.msgs().map((m) => m.ev), ["stop", "search", "done"]);
  assert.match(s.msgs()[2].text, /warning/i);
  assert.equal(s.ben.p.cash, 200);
  assert.equal(s.wanted.stars(s.ben.id), 0);
  s.advance(90_000);
  assert.deepEqual(s.msgs().map((m) => m.ev), ["stop", "search", "done", "stop", "search", "done"]);
  assert.match(s.msgs()[5].text, /fine/i);
  assert.equal(s.ben.p.cash, 150);
});

test("potions found in a curfew search: a choice, not an arrest: stay put = fine + they keep them, E = bribe, run = stars (Q4 #8)", () => {
  const potion = { name: "Burp", base: "fizz", effects: [], value: 30 } as const;
  const s = night(1);
  s.inv.add(s.ben.id, "potion", 2, { ...potion, effects: [] });
  s.advance(20_000);
  assert.equal(s.msgs().at(-1)?.ev, "deal");
  assert.match(s.msgs().at(-1)!.text, /\$90 fine.*\$130/);
  assert.equal(s.wanted.stars(s.ben.id), 0, "no instant star");
  s.advance(8000);
  assert.equal(s.msgs().at(-1)?.ev, "done");
  assert.deepEqual([s.ben.p.cash, s.inv.count(s.ben.id, "potion"), s.wanted.stars(s.ben.id)], [110, 0, 0], "fined $90, potions kept by the cop");
  const b = night(1);
  b.inv.add(b.ben.id, "potion", 2, { ...potion, effects: [] });
  b.advance(20_000);
  b.room.handle(b.ben.id, { t: "curfew_bribe" });
  assert.deepEqual([b.ben.p.cash, b.inv.count(b.ben.id, "potion"), b.wanted.stars(b.ben.id)], [70, 2, 0], "bribed: keeps them");
  assert.equal(b.msgs().at(-1)?.ev, "done");
  const r = night(1);
  r.inv.add(r.ben.id, "potion", 2, { ...potion, effects: [] });
  r.advance(20_000);
  r.ben.p.x += 15;
  r.advance(1000);
  assert.equal(r.wanted.stars(r.ben.id), 2, "ran from the deal");
});

test("a weapon found in a curfew search = a star", () => {
  const w = night(1);
  w.inv.add(w.ben.id, "bat", 1);
  w.advance(25_000);
  assert.equal(w.wanted.stars(w.ben.id), 1);
});

test("running from a curfew stop = two stars", () => {
  const s = night(23);
  for (let i = 0; i < 300 && !s.msgs().length; i++) s.advance(100);
  assert.equal(s.msgs()[0]?.ev, "stop");
  s.ben.p.x += 15;
  s.advance(1000);
  assert.equal(s.msgs().at(-1)?.ev, "run");
  assert.equal(s.wanted.stars(s.ben.id), 2);
});

test("cars: nobody's stopped in a car; stopped on foot, then driving off gets a pull-over warning first (Q4 #8)", () => {
  const c = night(23);
  c.ben.p.inCar = "c1";
  c.advance(25_000);
  assert.deepEqual(c.msgs(), [], "driving at night is fine");
  const s = night(23);
  for (let i = 0; i < 300 && !s.msgs().length; i++) s.advance(100);
  s.ben.p.inCar = "c1";
  for (let i = 0; i < 10; i++) { s.ben.p.x += 3; s.advance(200); }
  assert.match(s.msgs().at(-1)!.text, /stop the car/);
  assert.equal(s.wanted.stars(s.ben.id), 0, "a warning, not stars");
  s.advance(1000); // stopped in time
  assert.match(s.msgs().at(-1)!.text, /pulled over/);
  s.advance(15_000);
  assert.equal(s.wanted.stars(s.ben.id), 0);
  const r = night(23);
  for (let i = 0; i < 300 && !r.msgs().length; i++) r.advance(100);
  r.ben.p.inCar = "c1";
  for (let i = 0; i < 40; i++) { r.ben.p.x += 3; r.advance(200); }
  assert.equal(r.msgs().at(-1)?.ev, "run");
  assert.equal(r.wanted.stars(r.ben.id), 2, "drove off anyway");
});

test("Z15: pulled over, the cop walks up beside the car, not in front of it; you can still run him over if you mean to", () => {
  const s = night(23), cars = s.mod<CarsModule>("cars"), npcs = s.mod<NpcsModule>("npcs");
  for (let i = 0; i < 300 && !s.msgs().length; i++) s.advance(100);
  const car = cars.spawn(AMBIENT_MODELS[0], "#fff", s.ben.p.x, s.ben.p.z, Math.PI / 2, "world", s.ben.id)!; // faces +x
  s.ben.p.inCar = car.id;
  for (let i = 0; i < 10; i++) { s.ben.p.x += 3; car.x = s.ben.p.x; s.advance(200); }
  s.advance(1000);
  assert.match(s.msgs().at(-1)!.text, /pulled over/);
  const cop = [...npcs.all()].find((n) => s.curfew.stopping(s.ben.id, n.id))!;
  for (let i = 0; i < 200 && s.curfew.status(s.ben.id).stop === "spot"; i++) s.advance(100);
  assert.equal(s.curfew.status(s.ben.id).stop, "ask");
  const ahead = cop.x - car.x, beside = Math.abs(cop.z - car.z);
  assert.ok(ahead < 0.5 && beside > 1.8, `beside the cab, not at the bonnet (ahead ${ahead.toFixed(1)}, beside ${beside.toFixed(1)})`);
  Object.assign(car, { speed: 12, seen: 12, lastMoveAt: (cars as unknown as { api: { now(): number } }).api.now() });
  Object.assign(cop, { x: car.x + 3, z: car.z }); // he steps out in front as you pull away
  assert.equal(cars.runOver(s.ben.p, "npc", cop.id), true, "cars can run anyone over (Jack, 2026-12-11)");
});

test("indoors (your home or any building) and in the daytime, nobody stops you", () => {
  const s = night(23);
  s.advance(25_000);
  assert.equal(s.mod<CurfewModule>("curfew").status(s.ann.id).curfew, "on");
  assert.ok(!s.sent.some((m) => m.to === s.ann.id && m.msg.t === "curfew"), "Ann is at home");
  const d = night(12);
  d.advance(25_000);
  assert.deepEqual(d.msgs(), []);
  assert.equal(d.curfew.status(d.ben.id).stop, null);
});

test("Z22: The House counts as indoors: nobody at a casino table is stopped or fined at night", () => {
  const s = night(23);
  Object.assign(s.ben.p, { x: -13, z: 9 }); // the blackjack tables on the casino floor
  s.advance(200_000);
  assert.deepEqual(s.msgs(), []);
  assert.equal(s.ben.p.cash, 200);
});

test("lots of potions in public near a cop: a stop and a pat-down first (never an instant star), at any hour; a few don't", () => {
  const s = night(12), npcs = s.mod<NpcsModule>("npcs");
  npcs.spawn("cop", s.ben.p.x + 3, s.ben.p.z);
  s.inv.add(s.ben.id, "potion", 4, { name: "Burp", base: "fizz", effects: [], value: 30 });
  s.advance(2000);
  assert.equal(s.wanted.stars(s.ben.id), 0);
  s.inv.add(s.ben.id, "potion", 8, { name: "Burp", base: "fizz", effects: [], value: 30 });
  s.advance(2000);
  assert.equal(s.wanted.stars(s.ben.id), 0, "stopped first, not starred");
  assert.equal(s.curfew.status(s.ben.id).stop, "ask");
  s.advance(6000);
  assert.equal(s.curfew.status(s.ben.id).stop, "deal", "the pat-down finds them: fine, bribe or run (Q4 #8)");
});

test("let out of the precinct at night: no curfew stop on the station steps for a while (Q5 #8)", () => {
  const s = night(23), npcs = s.mod<NpcsModule>("npcs");
  s.wanted.set(s.ben.id, 1);
  const cop = npcs.spawn("cop", s.ben.p.x + 1, s.ben.p.z)!; cop.until = Infinity;
  for (let i = 0; i < 100 && !s.sent.some((m) => m.msg.t === "busted"); i++) s.advance(100);
  assert.ok(s.sent.some((m) => m.msg.t === "busted"), "busted");
  s.advance(60_000);
  assert.deepEqual(s.msgs().filter((m) => m.ev === "stop"), [], "free to walk home");
});
