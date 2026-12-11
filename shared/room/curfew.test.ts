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

test("potions or a weapon found in a curfew search = a star", () => {
  const s = night(1);
  s.inv.add(s.ben.id, "potion", 2, { name: "Burp", base: "fizz", effects: [], value: 30 });
  s.advance(25_000);
  assert.equal(s.msgs().at(-1)?.ev, "done");
  assert.equal(s.wanted.stars(s.ben.id), 1);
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
  assert.equal(s.wanted.stars(s.ben.id), 1, "the pat-down finds them");
});
