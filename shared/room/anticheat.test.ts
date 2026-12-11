// AC1: a cheating joiner in a 3-player room (host + 2 joiners) sends what a hacked client could send. The host refuses
// it all; the host's own debug cheats still work (a P2P host can cheat its own game anyway).
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_SPEED, Room } from "../room";
import { BODY_EMOTES, type ClientMsg, type Look, type ServerMsg } from "../protocol";
import { TABLES } from "../layout";
import { DOORS, interiorFor } from "../interiors";
import { PLACES, TOWN_BUILDINGS } from "../town";
import { carSpec } from "../cars";
import { MOVE_SLACK_S, type Player, type RoomModule } from "./module";
import { COMBAT_DEBUG } from "./combat";
import type { InventoryModule } from "./inventory";
import type { NpcsModule } from "./npcs";
import type { CarsModule } from "./cars";
import type { WantedModule } from "./wanted";
import type { EconomyModule } from "./economy";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const X = -358.5, Z = -100; // an open Old Town sidewalk

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 7;
  const room = new Room({ code: "CHEA", now: () => t, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }) });
  room.nextEventAt = Number.MAX_SAFE_INTEGER;
  const internals = room as unknown as { players: Map<string, Player>; modules: RoomModule[] };
  const mod = <T,>(name: string) => internals.modules.find((m) => m.name === name) as T;
  const join = (name: string, key: string) => room.join("s" + key, { t: "join", room: "CHEA", name, look, level: 1, key, pkey: "p" + key })!;
  const host = join("Host", "h"), b = join("Joe", "b"), c = join("Cat", "c");
  room.handle(b, { t: "ready", on: true });
  room.handle(c, { t: "ready", on: true });
  room.handle(host, { t: "start" });
  assert.equal(room.phase, "playing");
  const pl = (id: string) => internals.players.get(id)!;
  const of = <T extends ServerMsg["t"]>(type: T, to?: string | null) => sent.filter((s) => s.msg.t === type && (to === undefined || s.to === to)).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  return {
    room, host, b, c, pl, mod, of, sent,
    send: (who: string, m: ClientMsg) => room.handle(who, m),
    /** Time passes without ticks (a message stream); tick() runs the room. */
    wait: (ms: number) => { t += ms; },
    tick: (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } },
    now: () => t,
  };
}

test("AC1 money: a joiner can't mint cash with negative, fractional, huge or junk amounts", () => {
  const s = setup(), eco = s.mod<EconomyModule>("economy");
  s.pl(s.b).cash = 100;
  s.pl(s.c).cash = 100;
  const bank = eco.crewBank;
  for (const amount of [-500, 0, 0.5, NaN, Infinity, -Infinity, 1e300, "100" as unknown as number]) {
    s.send(s.b, { t: "bank", action: "deposit", amount });
    s.send(s.b, { t: "atm", action: "withdraw", amount });
    s.send(s.b, { t: "give_cash", to: s.c, amount });
    s.send(s.b, { t: "pay_debt", amount, from: "bank" });
  }
  s.send(s.b, { t: "atm", action: "withdraw", amount: 50 }); // nowhere near an ATM
  assert.equal(s.pl(s.b).cash, 100);
  assert.equal(s.pl(s.c).cash, 100);
  assert.equal(eco.crewBank, bank);
  // the honest path still works: a whole deposit by phone
  s.send(s.b, { t: "bank", action: "deposit", amount: 40 });
  assert.equal(s.pl(s.b).cash, 60);
  assert.equal(eco.crewBank, bank + 40);
});

test("AC1 bets: a joiner's huge, negative or over-the-chapter-limit bet takes nothing", () => {
  const s = setup(), spot = TABLES.find((x) => x.kind === "blackjack" && !x.min)!;
  Object.assign(s.pl(s.b), { x: spot.x + 1, z: spot.z + 1, cash: 10_000 });
  s.send(s.b, { t: "sit", table: spot.id });
  assert.ok(s.pl(s.b).seat, "seated");
  for (const amount of [1e9, 5000, -100, 10.5, NaN]) s.send(s.b, { t: "bj_bet", table: spot.id, amount });
  assert.equal(s.pl(s.b).cash, 10_000, "chapter 1 caps a bet at $25; junk is refused");
  const cCash = s.pl(s.c).cash;
  s.send(s.c, { t: "bj_bet", table: spot.id, amount: 20 }); // not seated there
  assert.equal(s.pl(s.c).cash, cCash);
  s.send(s.b, { t: "bj_bet", table: spot.id, amount: 20 });
  assert.equal(s.pl(s.b).cash, 9_980, "a legal bet goes through");
});

test("AC1 items: selling or giving what you don't have does nothing", () => {
  const s = setup(), inv = s.mod<InventoryModule>("inventory");
  const b = PLACES.filter((q) => q.kind === "pawn").map((p) => TOWN_BUILDINGS.findIndex((k) => k.x === p.x && k.z === p.z)).find((i) => i >= 0 && interiorFor(i).spawns.some((x) => x.role === "clerk"))!;
  const till = interiorFor(b).spawns.find((x) => x.role === "clerk")!;
  Object.assign(s.pl(s.b), { x: DOORS[b]!.x, z: DOORS[b]!.z, cash: 0 });
  s.send(s.b, { t: "enter", building: b });
  Object.assign(s.pl(s.b), { x: till.x + Math.sin(till.ry) * 1.8, z: till.z + Math.cos(till.ry) * 1.8 });
  s.send(s.b, { t: "shop_sell", item: "gold_bar", n: 1 }); // has none
  s.send(s.b, { t: "shop_sell", item: "gold_bar", n: -3 });
  s.send(s.b, { t: "shop_sell", item: "not_an_item" as "gold_bar", n: 1 });
  assert.equal(s.pl(s.b).cash, 0);
  inv.add(s.b, "gold_bar", 1);
  s.send(s.b, { t: "shop_sell", item: "gold_bar", n: 1_000_000 });
  assert.equal(s.pl(s.b).cash, 0, "all or nothing");
  assert.equal(inv.count(s.b, "gold_bar"), 1);
  // give: more than the stack, negative, to yourself
  Object.assign(s.pl(s.c), { x: s.pl(s.b).x + 1, z: s.pl(s.b).z, realm: s.pl(s.b).realm });
  const slot = (inv as unknown as { bags: Map<string, { slots: ({ id: string } | null)[] }> }).bags.get(s.b)!.slots.findIndex((x) => x?.id === "gold_bar");
  for (const n of [5, -1, 0.5]) s.send(s.b, { t: "inv_give", to: s.c, slot, n });
  s.send(s.b, { t: "inv_give", to: s.b, slot });
  assert.equal(inv.count(s.b, "gold_bar"), 1);
  assert.equal(inv.count(s.c, "gold_bar"), 0);
  s.send(s.b, { t: "shop_sell", item: "gold_bar", n: 1 });
  assert.ok(s.pl(s.b).cash > 0, "selling what you have works");
});

test("AC1 moves: no teleports, no speed hack by message spam, no jump banked by standing still; honest walking passes", () => {
  const s = setup(), p = s.pl(s.b);
  Object.assign(p, { x: X, z: Z });
  s.wait(1000);
  const move = (x: number, z: number) => s.send(s.b, { t: "move", x, z, ry: 0, anim: "walk" });
  // honest: 5 m/s for 3 s at 20 Hz, some packets bunched up by the network
  let z = Z;
  for (let i = 0; i < 60; i++) { s.wait(i % 10 === 9 ? 200 : i % 10 === 0 ? 0 : 33); z += 0.25; move(X, z); }
  assert.equal(p.strikes, 0, "honest walking is never flagged");
  assert.equal(p.z, z);
  // teleport
  move(X + 50, z);
  assert.equal(p.x, X, "a 50 m jump is refused");
  assert.equal(p.strikes, 1);
  assert.ok(s.of("player", s.b).some((m) => m.player.id === s.b), "and snapped back");
  // speed hack: 30 messages a second, 1.4 m each (42 m/s; the old per-message slack let every one through)
  const z0 = p.z;
  for (let i = 0; i < 60; i++) { s.wait(33); move(X, p.z + 1.4); }
  assert.ok(p.z - z0 < MAX_SPEED * 2 + MAX_SPEED * MOVE_SLACK_S + 1.5, `2 s of spam covered ${(p.z - z0).toFixed(1)} m`);
  assert.ok(p.strikes > 1);
  // standing still for a minute banks no teleport
  s.wait(60_000);
  const z1 = p.z;
  move(X, z1 + 60);
  assert.equal(p.z, z1, "a 60 m jump after a minute's wait is refused");
});

test("AC1 shots: rapid fire is held to the gun's rate, and NPCs can't be shot from across town", () => {
  const s = setup(), inv = s.mod<InventoryModule>("inventory"), npcs = s.mod<NpcsModule>("npcs");
  Object.assign(s.pl(s.b), { x: X, z: Z - 10 });
  inv.add(s.b, "pistol", 1);
  s.send(s.b, { t: "inv_select", slot: 0 });
  const shoot = (hit?: { kind: "npc" | "player"; id: string }) => s.send(s.b, { t: "shoot", weapon: "pistol", ox: X, oy: 1.4, oz: Z - 10, dx: 0, dy: 0, dz: 1, ...(hit ? { hit } : {}) });
  const shots = () => s.of("shot").filter((m) => m.by === s.b).length;
  for (let i = 0; i < 30; i++) { s.wait(33); shoot(); }
  assert.ok(shots() <= 7, `30 shots in a second: ${shots()} fired (pistol: one per 280 ms after a short burst)`);
  s.wait(5000);
  s.send(s.b, { t: "reload" });
  s.wait(3000);
  // an NPC 150 m down the street (pistol range 60 m), then one 8 m in front
  const far = npcs.spawn("ped", X, Z + 140)!, near = npcs.spawn("ped", X, Z - 2)!;
  const hp = (id: string) => npcs.get(id)!.hp;
  const farHp = hp(far.id), nearHp = hp(near.id);
  shoot({ kind: "npc", id: far.id });
  assert.equal(hp(far.id), farHp, "out of range: no damage");
  s.wait(500);
  shoot({ kind: "npc", id: near.id });
  assert.ok(hp(near.id) < nearHp, "a real hit still lands");
});

test("AC1 cars: a parked car claiming top speed runs nobody over, and a Putt-Putt can't do 30 m/s", () => {
  const s = setup(), cars = s.mod<CarsModule>("cars");
  const car = cars.spawn("putt", "#7ef0c8", X, Z, 0, "crew", null)!;
  Object.assign(s.pl(s.b), { x: X + 1, z: Z });
  s.send(s.b, { t: "car_enter", car: car.id });
  assert.equal(s.pl(s.b).inCar, car.id);
  s.wait(500);
  s.send(s.b, { t: "car_move", x: X, z: Z, ry: 0, speed: 50 }); // not moving, says 50 m/s
  Object.assign(s.pl(s.c), { x: X, z: Z + 3 });
  s.send(s.b, { t: "car_hit", kind: "player", id: s.c });
  s.tick(400);
  assert.equal(s.of("hurt").filter((h) => h.id === s.c).length, 0, "nobody hurt by a parked car");
  // 30 m/s for 10 s, 20 messages a second, towards the middle of town
  const top = carSpec("putt")!.topSpeed * 1.25;
  const ux = -X / Math.hypot(X, Z), uz = -Z / Math.hypot(X, Z);
  for (let i = 1; i <= 200; i++) { s.wait(50); s.send(s.b, { t: "car_move", x: X + ux * 1.5 * i, z: Z + uz * 1.5 * i, ry: 0, speed: 30 }); }
  const went = Math.hypot(cars.get(car.id)!.x - X, cars.get(car.id)!.z - Z);
  assert.ok(went <= top * 10 + top * MOVE_SLACK_S + 2 + 1e-6, `10 s at 30 m/s claimed, ${went.toFixed(0)} m allowed`);
  assert.ok(s.pl(s.b).strikes > 0);
});

test("AC1 debug: with the host page on ?debug=1, only the host gets weapons, stars and chapter jumps", () => {
  const s = setup(), inv = s.mod<InventoryModule>("inventory"), wanted = s.mod<WantedModule>("wanted");
  const story = s.mod<{ ch: number }>("story");
  COMBAT_DEBUG.on = true;
  try {
    s.send(s.b, { t: "debug_give", item: "pistol" });
    s.send(s.b, { t: "debug_stars", n: 5 });
    s.send(s.b, { t: "story_jump", ch: 3, m: 0 });
    assert.equal(inv.count(s.b, "pistol"), 0);
    assert.equal(wanted.stars(s.b), 0);
    assert.equal(story.ch, 1);
    s.send(s.host, { t: "debug_give", item: "pistol" });
    s.send(s.host, { t: "debug_stars", n: 2 });
    s.send(s.host, { t: "story_jump", ch: 3, m: 0 });
    assert.equal(inv.count(s.host, "pistol"), 1, "the host's own cheats still work");
    assert.equal(wanted.stars(s.host), 2);
    assert.equal(story.ch, 3);
  } finally {
    COMBAT_DEBUG.on = false;
  }
  s.send(s.host, { t: "debug_give", item: "rifle" });
  assert.equal(inv.count(s.host, "rifle"), 0, "and nobody's without ?debug=1");
});

test("AC1 text: names and chat carry no markup", () => {
  const s = setup();
  s.send(s.b, { t: "profile", name: "<img src=x>", look, level: 1 });
  assert.ok(!s.pl(s.b).name.includes("<"), s.pl(s.b).name);
  s.wait(1000);
  s.send(s.c, { t: "chat", text: "<b>hi</b> <3" });
  const said = s.of("chat").at(-1)!;
  assert.equal(said.text, "‹b›hi‹/b› ‹3");
});

test("AC1 spam: poses and high fives (sent to everyone) are held to one per 400 ms", () => {
  const s = setup();
  for (let i = 0; i < 30; i++) { s.wait(33); s.send(s.b, { t: "pose", pose: BODY_EMOTES[0].id }); s.send(s.b, { t: "high_five" }); }
  const out = s.sent.filter(({ to, msg }) => to === null && (msg.t === "pose" || msg.t === "high_five") && ((msg as { id?: string; a?: string }).id ?? (msg as { a?: string }).a) === s.b);
  assert.ok(out.length >= 2 && out.length <= 3, `${out.length} broadcasts for 60 presses in a second`);
});
