// ROB1: street robbing on the host. Pickpocket rounds (hit = item, miss = they notice), mugging at weapon point (hands
// up, wallet on the ground), knocked-out people's pockets, victims who remember you, and the story hook.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { Player, RoomModule } from "./module";
import type { InventoryModule } from "./inventory";
import type { NpcsModule } from "./npcs";
import type { LifeModule } from "./life";
import type { WantedModule } from "./wanted";
import type { PotionsModule } from "./potions";
import type { RobEvent, RobbingModule } from "./robbing";
import { CALL_MS, HAND_MS, PASS_MS, STREET_KO_MS, sweep } from "../robbing";
import { LAG_JITTER_MS } from "./robbing";
import { DOORS, interiorFor } from "../interiors";
import { shopKindOf } from "../shops/catalog";
import type { Temper } from "../npc/life";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const X = -358.5, Z = -100; // Old Town sidewalk

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 7;
  const ctl = { forced: null as number | null };
  const room = new Room({ code: "ROBB", now: () => t, rng: () => ctl.forced ?? ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }) });
  const internals = room as unknown as { players: Map<string, Player>; modules: RoomModule[] };
  const mod = <T>(name: string) => internals.modules.find((m) => m.name === name) as T;
  const join = (name: string, key: string) => room.join("s" + key, { t: "join", room: "ROBB", name, look, level: 1, key, pkey: "p" + key })!;
  const a = join("Ann", "a"), b = join("Ben", "b");
  const pl = (id: string) => internals.players.get(id)!;
  Object.assign(pl(a), { x: X, z: Z - 1, anim: "sneak" }); // right behind someone standing at (X, Z) facing +z
  Object.assign(pl(b), { x: X + 30, z: Z });
  mod<WantedModule>("wanted").dispatch = false;
  const npcs = mod<NpcsModule>("npcs"), rob = mod<RobbingModule>("robbing"), inv = mod<InventoryModule>("inventory");
  const stranger = (temper: Temper, cash = 50, armed = false) => {
    const n = mod<LifeModule>("life").person(X, Z, 0)!;
    n.person = { job: "local", temper, armed, cash };
    n.mood = "idle"; n.until = t + 60_000; n.ry = 0;
    return n;
  };
  const of = <T extends ServerMsg["t"]>(type: T, to?: string | null) => sent.filter((s) => s.msg.t === type && (to === undefined || s.to === to)).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  const rob$ = (ev: string) => of("rob").filter((m) => m.ev === ev);
  const advance = (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } };
  const send = (m: ClientMsg, who = a) => room.handle(who, m);
  const events: RobEvent[] = [];
  const prev = rob.hooks.onEvent;
  rob.hooks.onEvent = (e) => { prev(e); events.push(e); };
  const cashPickups = () => [...(mod<object>("economy") as unknown as { pickups: Map<string, { amount: number }> }).pickups.values()];
  /** Stop the arrow on zone i of the last round (waits until the arrow is there on its first pass). */
  const grab = (i: number, miss = false) => {
    const r = rob$("round").at(-1) as Extract<ServerMsg, { t: "rob"; ev: "round" }>;
    const [c, w] = r.zones[i], pos = miss ? (c + w / 2 + 0.02 < 1 ? c + w / 2 + 0.02 : c - w / 2 - 0.02) : c;
    const ms = Math.round(pos * PASS_MS);
    t += ms;
    send({ t: "rob_grab", ms });
  };
  return { room, a, b, pl, npcs, rob, inv, mod, ctl, stranger, of, rob$, advance, send, events, cashPickups, grab, now: () => t };
}

test("pickpocket: sneak up behind, a hit takes the thing under that zone and the next round starts", () => {
  const s = setup(), n = s.stranger("chill", 50);
  Object.assign(s.pl(s.a), { anim: "walk" });
  s.send({ t: "rob_pinch", npc: n.id });
  assert.equal(s.rob$("round").length, 0, "walking up isn't sneaking");
  Object.assign(s.pl(s.a), { anim: "sneak", x: X, z: Z + 1 });
  s.send({ t: "rob_pinch", npc: n.id });
  assert.equal(s.rob$("round").length, 0, "from the front they see you");
  Object.assign(s.pl(s.a), { z: Z - 1 });
  s.send({ t: "rob_pinch", npc: n.id });
  const r = s.rob$("round")[0] as Extract<ServerMsg, { t: "rob"; ev: "round" }>;
  assert.ok(r && r.loot[0].id === "cash" && r.loot[0].n === 50 && r.zones.length === r.loot.length);
  assert.equal(n.anim, "phone", "they stop to check their phone, oblivious");
  const cash = s.pl(s.a).cash;
  s.grab(0);
  assert.equal(s.pl(s.a).cash, cash + 50, "the wallet");
  assert.equal(n.person!.cash, 0);
  assert.equal(s.rob$("pinched").length, 1);
  assert.equal(s.of("rob", null).filter((m) => m.ev === "pinched").length, 1, "everyone sees the result");
  assert.deepEqual(s.events.map((e) => e.ev), ["pinch"]);
  assert.equal((s.events[0] as { first: boolean }).first, true);
  if (r.loot.length > 1) assert.equal(s.rob$("round").length, 2, "another round over what's left");
  else assert.equal(s.rob$("end").length, 1);
  assert.equal(n.mem?.[s.a], undefined, "a clean pinch: they never knew");
});

test("pickpocket miss: they notice, remember you, won't buy potions; a caller phones the police facing you", () => {
  const s = setup(), n = s.stranger("chatty", 30);
  s.send({ t: "rob_pinch", npc: n.id });
  s.ctl.forced = 0.1; // chatty and r < 0.6: a call
  s.grab(0, true);
  s.ctl.forced = null;
  const c = s.rob$("caught")[0] as Extract<ServerMsg, { t: "rob"; ev: "caught" }>;
  assert.equal(c?.outcome, "call", "red: caught");
  assert.equal(n.mem?.[s.a], "robbed");
  assert.equal(s.rob$("round").length, 1, "no next round");
  assert.equal(n.anim, "phone");
  assert.ok(Math.abs(n.ry - Math.atan2(0, -1)) < 0.01, "turned round to face you");
  assert.equal(s.mod<WantedModule>("wanted").stars(s.a), 0, "the call takes a moment");
  s.advance(CALL_MS + 200);
  assert.ok(s.mod<WantedModule>("wanted").stars(s.a) >= 1, "reported");
  // memory: no potion deals for you
  s.inv.add(s.a, "potion", 1, { name: "Zoom", base: "fizz", effects: ["burps"], value: 50 });
  s.send({ t: "inv_select", slot: 0 });
  Object.assign(n, { mood: "idle", until: s.now() + 60_000 });
  Object.assign(s.pl(s.a), { x: X, z: Z + 1.5 });
  s.send({ t: "potion_offer", npc: n.id, price: 40, sample: false } as ClientMsg);
  assert.equal(s.of("potion_street", s.a).at(-1)?.outcome, "refuse");
  assert.ok(s.mod<PotionsModule>("potions"));
});

test("a nervous caller who gets knocked out mid-call never gets through", () => {
  const s = setup(), n = s.stranger("nervous", 30);
  const rob = s.rob as unknown as { phone(n: unknown, p: Player, k: string): void };
  rob.phone(n, s.pl(s.a), "pickpocket");
  s.npcs.damage(n.id, 200, s.b, "punch", { x: 0, z: 1 });
  s.advance(CALL_MS + 500);
  // the KO itself was witnessed by nobody else; the cancelled call adds nothing for Ann
  assert.equal(s.mod<WantedModule>("wanted").stars(s.a), 0);
});

test("mugging: hands up, the wallet hits the ground for everyone, then they remember you", () => {
  const s = setup(), n = s.stranger("nervous", 64);
  Object.assign(s.pl(s.a), { x: X, z: Z + 3, anim: "aimPistol" });
  s.send({ t: "rob_mug", npc: n.id });
  assert.equal(s.rob$("mug").length, 0, "no weapon in hand: nothing");
  s.inv.add(s.a, "pistol", 1);
  s.send({ t: "inv_select", slot: 0 });
  s.send({ t: "rob_mug", npc: n.id });
  const m = s.rob$("mug")[0] as Extract<ServerMsg, { t: "rob"; ev: "mug" }>;
  assert.equal(m.reply, "comply");
  assert.equal(n.anim, "handsUp");
  s.advance(HAND_MS + 200);
  const paid = s.rob$("mugged")[0] as Extract<ServerMsg, { t: "rob"; ev: "mugged" }>;
  assert.equal(paid.cash, 64);
  assert.deepEqual(s.cashPickups().map((k) => k.amount), [64], "cash on the ground, anyone can grab it");
  assert.equal(n.mem?.[s.a], "robbed");
  assert.deepEqual(s.events.map((e) => e.ev), ["mug"]);
  s.send({ t: "rob_mug", npc: n.id });
  assert.equal(s.rob$("mugged").length, 1, "only once");
});

test("no mugging inside a shop: a drawn gun there is for the till, not the customers (Q7)", () => {
  const s = setup(), n = s.stranger("nervous", 64);
  Object.assign(s.pl(s.a), { x: X, z: Z + 3, anim: "aimPistol" });
  s.inv.add(s.a, "pistol", 1);
  s.send({ t: "inv_select", slot: 0 });
  const shop = DOORS.findIndex((d, i) => !!d && !!shopKindOf(interiorFor(i)));
  (s.mod("interiors") as unknown as { inside: Map<string, number> }).inside.set(s.a, shop);
  s.send({ t: "rob_mug", npc: n.id });
  assert.equal(s.rob$("mug").length, 0);
  assert.equal(n.mood, "idle");
  (s.mod("interiors") as unknown as { inside: Map<string, number> }).inside.delete(s.a);
  s.send({ t: "rob_mug", npc: n.id });
  assert.equal(s.rob$("mug").length, 1, "the same hold-up on the street works");
});

test("mugging an armed person: they draw on you", () => {
  const s = setup(), n = s.stranger("chill", 20, true);
  Object.assign(s.pl(s.a), { x: X, z: Z + 3 });
  s.inv.add(s.a, "bat", 1);
  s.send({ t: "inv_select", slot: 0 });
  s.send({ t: "rob_mug", npc: n.id });
  assert.equal((s.rob$("mug")[0] as { reply: string }).reply, "draw");
  assert.equal(n.mood, "fight");
  assert.equal(n.target, s.a);
});

test("knock-out: a passer-by sleeps 20 s, their pockets spill out for everyone, they wake up angry", () => {
  const s = setup(), n = s.stranger("nervous", 40);
  Object.assign(s.pl(s.a), { x: X, z: Z + 1.2, anim: "idle" });
  s.npcs.damage(n.id, 200, s.a, "punch", { x: 0, z: -1 });
  assert.equal(n.mood, "ko");
  assert.ok(n.until >= s.now() + STREET_KO_MS - 1, "a long nap");
  s.send({ t: "rob_search", npc: n.id });
  const r = s.rob$("searched")[0] as Extract<ServerMsg, { t: "rob"; ev: "searched" }>;
  assert.equal(r.cash, 40);
  assert.ok(s.cashPickups().some((k) => k.amount === 40));
  s.send({ t: "rob_search", npc: n.id });
  assert.equal(s.rob$("searched").length, 1, "empty now");
  s.advance(STREET_KO_MS + 300);
  assert.notEqual(n.mood, "ko");
  assert.equal(n.anim, "phone", "nervous: on the phone to the police, glaring at you");
  s.advance(CALL_MS + 300);
  assert.ok(s.mod<WantedModule>("wanted").stars(s.a) >= 1);
});

test("a victim who spots you again phones the police; the story hook says which was first", () => {
  const s = setup(), n = s.stranger("chill", 10);
  const rob = s.rob as unknown as { remember(n: unknown, pid: string): void };
  rob.remember(n, s.a);
  Object.assign(n, { mood: "walk", until: s.now() + 60_000 });
  s.advance(21_000); // they cool off a moment first
  Object.assign(n, { x: X, z: Z, ry: 0, mood: "idle", until: s.now() + 60_000 });
  Object.assign(s.pl(s.a), { x: X, z: Z + 6 });
  s.advance(600);
  assert.equal(n.anim, "phone");
  s.advance(CALL_MS + 300);
  assert.ok(s.mod<WantedModule>("wanted").stars(s.a) >= 1);
  const saved = s.rob.saveRun();
  assert.deepEqual(saved, { stats: { pinches: 0, mugs: 0, searches: 0 } });
  s.rob.restoreRun({ stats: { pinches: 3, mugs: "x", searches: -1 } });
  assert.deepEqual(s.rob.stats, { pinches: 3, mugs: 0, searches: 0 });
});

test("two thieves, one mark: one pair of hands in the pockets, one mugger, one search", () => {
  const s = setup(), n = s.stranger("nervous", 50);
  Object.assign(s.pl(s.b), { x: X + 0.6, z: Z - 1, anim: "sneak" });
  s.send({ t: "rob_pinch", npc: n.id });
  s.send({ t: "rob_pinch", npc: n.id }, s.b);
  assert.equal(s.rob$("round").length, 1, "Ben waits his turn");
  assert.ok(s.of("error", s.b).some((e) => /already in their pockets/.test(e.msg)));
  // Ben pulls a bat while Ann's hand is in there: the mark puts their hands up, Ann's round is over
  s.inv.add(s.b, "bat", 1);
  s.send({ t: "inv_select", slot: 0 }, s.b);
  s.send({ t: "rob_mug", npc: n.id }, s.b);
  s.inv.add(s.a, "pistol", 1);
  s.send({ t: "inv_select", slot: 0 });
  s.send({ t: "rob_mug", npc: n.id });
  assert.equal(s.rob$("mug").length, 1, "one mugger at a time");
  s.grab(0);
  assert.equal(s.rob$("pinched").length, 0, "hands up: no more pinching");
  s.advance(HAND_MS + 200);
  assert.equal(s.rob$("mugged").length, 1);
  assert.equal((s.rob$("mugged")[0] as { by: string }).by, s.b);
  // knocked out: the first to search gets the spill, the second finds nothing
  s.npcs.damage(n.id, 200, s.b, "punch", { x: 0, z: 1 });
  Object.assign(s.pl(s.a), { x: X, z: Z - 1 });
  s.send({ t: "rob_search", npc: n.id });
  s.send({ t: "rob_search", npc: n.id }, s.b);
  assert.ok(s.rob$("searched").length <= 1);
});

test("AC1 pickpocket: a stop claiming a far bigger lag than the player's usual lands where the host's clock says", () => {
  const s = setup(), n = s.stranger("chill", 50);
  s.send({ t: "rob_pinch", npc: n.id });
  s.grab(0); // honest: no lag at all
  s.send({ t: "rob_quit" });
  const n2 = s.stranger("chill", 50);
  s.send({ t: "rob_pinch", npc: n2.id });
  const t0 = s.now(), r = s.rob$("round").at(-1) as Extract<ServerMsg, { t: "rob"; ev: "round" }>;
  const ms = Math.round(r.zones[0][0] * PASS_MS); // the moment the arrow sat on zone 0...
  s.advance(ms + 400); // ...claimed 400 ms after it went past (the old rule took any stop in the last 600 ms)
  s.send({ t: "rob_grab", ms });
  const res = s.of("rob").filter((m) => (m.ev === "pinched" || m.ev === "caught") && m.by === s.a).at(-1) as { pos: number };
  assert.ok(Math.abs(res.pos - sweep(s.now() - t0 - LAG_JITTER_MS)) < 1e-9, `stopped at ${res.pos}, not the claimed ${sweep(ms)}`);
});
