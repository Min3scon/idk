// CO1: crew pings, poses, high-fives, the crew bonus / lookout cut, helping a friend up, late joiners by the crew.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { Player, RoomApi, RoomModule } from "./module";
import type { EconomyModule } from "./economy";
import type { PotionsModule } from "./potions";
import { CREW_R, HIGH_FIVE_MS, crewCut } from "./crew";
import { DOORS, interiorFor } from "../interiors";
import { offLand } from "../town";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let api!: RoomApi;
  const spy: RoomModule = { name: "spy", init: (a) => { api = a; } };
  let seed = 7; // a fixed rng (0.5 forever hangs rejection loops elsewhere in the room)
  const room = new Room({ code: "CREW", now: () => t, rng: () => (seed = (seed * 16807) % 2147483647) / 2147483647, send: (to, msg) => sent.push({ to, msg }), modules: [spy] });
  const internals = room as unknown as { players: Map<string, Player>; modules: RoomModule[] };
  const mod = <T>(name: string) => internals.modules.find((m) => m.name === name) as T;
  const join = (name: string) => room.join("s" + name, { t: "join", room: "CREW", name, look, level: 1, key: name, pkey: "p" + name })!;
  const pl = (id: string) => internals.players.get(id)!;
  const of = <T extends ServerMsg["t"]>(type: T, to?: string | null) => sent.filter((s) => s.msg.t === type && (to === undefined || s.to === to)).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  const advance = (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } };
  const send = (who: string, m: ClientMsg) => room.handle(who, m);
  return { room, api: () => api, mod, join, pl, of, advance, send, sent, now: () => t };
}

test("crewCut: nothing alone, 10% bonus and a 10% lookout cut with a crewmate, at least $1", () => {
  assert.deepEqual(crewCut(100, 0), { bonus: 0, cut: 0 });
  assert.deepEqual(crewCut(100, 2), { bonus: 10, cut: 10 });
  assert.deepEqual(crewCut(4, 1), { bonus: 1, cut: 1 });
});

test("robbing a till with a crewmate close by pays a crew bonus and a lookout cut; one far away gets nothing", () => {
  const s = setup();
  const a = s.join("Ann"), b = s.join("Ben"), c = s.join("Cal");
  Object.assign(s.pl(a), { x: 0, z: 100 });
  Object.assign(s.pl(b), { x: 5, z: 100 });
  Object.assign(s.pl(c), { x: CREW_R + 20, z: 100 });
  const cash = (id: string) => s.pl(id).cash;
  const [a0, b0, c0] = [cash(a), cash(b), cash(c)];
  s.api().send(null, { t: "shop", ev: "robbed", building: 1, by: a, clerk: "n1", cash: 300 });
  assert.equal(cash(a) - a0, 30);
  assert.equal(cash(b) - b0, 30);
  assert.equal(cash(c), c0);
  assert.deepEqual(s.of("crew_bonus", a).map((m) => [m.role, m.cash, m.with]), [["crew", 30, "Ben"]]);
  assert.deepEqual(s.of("crew_bonus", b).map((m) => [m.role, m.cash, m.with]), [["lookout", 30, "Ann"]]);
});

test("a street potion sale near the crew goes through the potions hook (ST1's chain still runs)", () => {
  const s = setup();
  const a = s.join("Ann"), b = s.join("Ben");
  Object.assign(s.pl(a), { x: 0, z: 100 });
  Object.assign(s.pl(b), { x: 2, z: 100 });
  const potions = s.mod<PotionsModule>("potions");
  let seen = 0;
  const prev = potions.hooks.onEvent;
  potions.hooks.onEvent = (e) => { prev(e); seen++; };
  const b0 = s.pl(b).cash;
  potions.emit({ ev: "sale", by: a, cash: 60, street: true, first: false });
  potions.emit({ ev: "sale", by: a, cash: 60, street: false, first: false }); // a dealer's sale: no crew bonus
  assert.equal(seen, 2);
  assert.equal(s.pl(b).cash - b0, 6);
});

test("pings are relayed with a label, rate limited, and refused far away or with a made-up kind", () => {
  const s = setup();
  const a = s.join("Ann");
  Object.assign(s.pl(a), { x: 0, z: 100 });
  s.send(a, { t: "mark", x: 10, z: 110, kind: "cop", label: "Cop!", target: "n12" });
  s.send(a, { t: "mark", x: 11, z: 110, kind: "here" }); // too soon
  s.advance(500);
  s.send(a, { t: "mark", x: 900, z: 900, kind: "here" }); // too far
  s.send(a, { t: "mark", x: 1, z: 101, kind: "nuke" as never });
  const marks = s.of("mark");
  assert.equal(marks.length, 1);
  assert.deepEqual(marks[0], { t: "mark", id: a, x: 10, z: 110, kind: "cop", label: "Cop!", target: "n12" });
});

test("high five: both press within the window and close together; alone it's just a raised hand", () => {
  const s = setup();
  const a = s.join("Ann"), b = s.join("Ben");
  Object.assign(s.pl(a), { x: 0, z: 100 });
  Object.assign(s.pl(b), { x: 1.5, z: 100 });
  s.send(a, { t: "high_five" });
  assert.deepEqual(s.of("high_five").at(-1), { t: "high_five", a });
  s.advance(HIGH_FIVE_MS + 200); // too late: the hand went down
  s.send(b, { t: "high_five" });
  assert.equal(s.of("high_five").at(-1)!.b, undefined);
  s.advance(300);
  s.send(a, { t: "high_five" });
  assert.deepEqual(s.of("high_five").at(-1), { t: "high_five", a: b, b: a });
  assert.ok(s.of("feed").some((f) => /Ben and Ann high-five/.test(f.text)));
});

test("poses are relayed for real body emotes only", () => {
  const s = setup();
  const a = s.join("Ann");
  s.send(a, { t: "pose", pose: "dance1" });
  s.send(a, { t: "pose", pose: "moonwalk" as never });
  assert.deepEqual(s.of("pose"), [{ t: "pose", id: a, pose: "dance1" }]);
});

test("helping up a knocked-out crewmate wakes them on the next tick; too far or not down does nothing", () => {
  const s = setup();
  const a = s.join("Ann"), b = s.join("Ben");
  Object.assign(s.pl(a), { x: 0, z: 100 });
  Object.assign(s.pl(b), { x: 5, z: 100, koUntil: s.now() + 5000 });
  s.send(a, { t: "help_up", target: b });
  s.advance(100);
  assert.ok(s.pl(b).koUntil > s.now(), "5 m away: still down");
  s.pl(b).x = 1.5;
  s.send(a, { t: "help_up", target: b });
  s.advance(100);
  assert.equal(s.pl(b).koUntil, 0);
  assert.ok(s.of("wake").some((m) => m.id === b));
  assert.ok(s.of("helped_up").some((m) => m.by === a && m.id === b));
});

test("a late joiner lands next to the crew when they're far from the Rover, at the Rover when someone is there", () => {
  const s = setup();
  const a = s.join("Ann");
  s.mod<EconomyModule>("economy").phase = "playing";
  Object.assign(s.pl(a), { x: 40, z: -500, ry: 0 });
  const b = s.join("Ben");
  assert.ok(Math.hypot(s.pl(b).x - 40, s.pl(b).z + 500) < 2, `Ben at ${s.pl(b).x},${s.pl(b).z}`);
  Object.assign(s.pl(a), { x: s.pl(b).x + 900, z: 0 }); // Ann wanders off, Ben goes back to the van
  const rv = (s.mod<{ rv(): { x: number; z: number } }>("cars")).rv();
  Object.assign(s.pl(b), { x: rv.x + 2, z: rv.z });
  const c = s.join("Cal");
  assert.ok(Math.hypot(s.pl(c).x - rv.x, s.pl(c).z - rv.z) < 12, "someone's at the Rover: the line-up there");
});

test("with someone at the Rover's wheel, a late joiner and a reconnecting rider are put inside it", () => {
  const s = setup();
  const a = s.join("Ann"), b = s.join("Ben");
  s.mod<EconomyModule>("economy").phase = "playing";
  const rv = s.mod<{ rv(): { driver: string | null } }>("cars").rv();
  rv.driver = a;
  const c = s.join("Cal");
  s.advance(100);
  assert.ok(s.pl(c).aboard, "Cal joined into the rolling van");
  assert.ok(s.of("rv_door").some((m) => m.id === c && m.in), "everyone is told");
  const lobby = s.mod<{ board(p: Player, at: { x: number; z: number; ry: number }): void }>("lobby");
  const d = s.join("Dee");
  s.advance(100);
  Object.assign(s.pl(d), { aboard: null, x: s.pl(d).x + 40 }); // Dee stepped out and stays behind
  lobby.board(s.pl(b), { x: -0.75, z: 1.35, ry: 0 });
  s.advance(100);
  s.room.disconnect(b);
  s.room.disconnect(d);
  s.advance(200); // the van drops the gone rider
  assert.equal(s.pl(b).aboard, null);
  s.join("Ben"); // same key: a reconnect
  s.join("Dee");
  s.advance(100);
  assert.ok(s.pl(b).aboard, "Ben was riding: back inside");
  assert.equal(s.pl(d).aboard, null, "Dee wasn't: she reappears where she was");
});

test("Z15: after a host move everyone is back on their own spot: on the street stays out, a rider is back in the cabin", () => {
  const s = setup();
  const [a, b, c, d] = ["Ann", "Ben", "Cat", "Dan"].map((n) => s.join(n));
  s.mod<EconomyModule>("economy").phase = "playing";
  const rv = s.mod<{ rv(): { x: number; z: number; driver: string | null } }>("cars").rv();
  Object.assign(s.pl(b), { x: rv.x + 3, z: rv.z + 4 }); // Ben drove earlier, then stepped out onto the street by the van
  Object.assign(s.pl(d), { x: rv.x - 200, z: rv.z + 40 });
  s.mod<{ board(p: Player, at: { x: number; z: number; ry: number }): void }>("lobby").board(s.pl(c), { x: -0.45, z: 1.95, ry: 0 });
  const saved = s.room.save(), at = { [a]: [rv.x + 1, rv.z - 6, 0], [b]: [rv.x + 3, rv.z + 4, 0], [c]: [-0.45, 1.95, 1], [d]: [rv.x - 200, rv.z + 40, 0] };
  for (const [fresh, label] of [[true, "fresh"], [false, "a days-old save"]] as const) {
    const n = setup();
    n.room.restoreRun({ ...saved, crew: { at, t: fresh ? n.now() : n.now() - 3 * 86_400_000 } });
    const ids = ["Cat", "Ben", "Dan"].map((nm) => n.join(nm)); // Cat's browser hosts now; Ann (the old host) is gone
    n.advance(200);
    assert.deepEqual(ids, [c, b, d], "same ids");
    const nrv = n.mod<{ rv(): { x: number; z: number } }>("cars").rv();
    if (fresh) {
      assert.ok(n.pl(c).aboard && Math.hypot(n.pl(c).aboard!.x + 0.45, n.pl(c).aboard!.z - 1.95) < 0.01, `Cat back in her cabin spot ${JSON.stringify(n.pl(c).aboard)}`);
      assert.equal(n.pl(b).aboard, null, "Ben was on the street: not put in the van");
      assert.ok(Math.hypot(n.pl(b).x - (rv.x + 3), n.pl(b).z - (rv.z + 4)) < 0.01, `Ben on his spot ${n.pl(b).x},${n.pl(b).z}`);
      assert.ok(Math.hypot(n.pl(d).x - (rv.x - 200), n.pl(d).z - (rv.z + 40)) < 0.01, "Dan on his spot across town");
    } else assert.ok(!n.pl(c).aboard && Math.hypot(n.pl(b).x - nrv.x, n.pl(b).z - nrv.z) < 15, `${label}: the usual line-up`);
  }
});

test("Z19: inside a building at a host move: back at its front door, not out at sea", () => {
  const s = setup();
  const [a, b] = ["Ann", "Ben"].map((n) => s.join(n));
  s.mod<EconomyModule>("economy").phase = "playing";
  const i = DOORS.findIndex((d) => d), it = interiorFor(i);
  const n = setup();
  n.room.restoreRun({ ...s.room.save(), crew: { at: { [b]: [it.exit.x, it.exit.z, 0] }, t: n.now() } });
  assert.equal(n.join("Ben"), b);
  n.advance(200);
  const p = n.pl(b);
  assert.ok(Math.hypot(p.x - DOORS[i]!.x, p.z - DOORS[i]!.z) < 0.01, `at the door, not ${p.x},${p.z}`);
  assert.ok(!offLand(p.x, p.z) && !p.realm);
  void a;
});

test("the only rider in the Rover drops: out of the van, not left frozen aboard", () => {
  const s = setup();
  const a = s.join("Ann"), b = s.join("Ben");
  s.mod<EconomyModule>("economy").phase = "playing";
  const lobby = s.mod<{ board(p: Player, at: { x: number; z: number; ry: number }): void }>("lobby");
  lobby.board(s.pl(b), { x: -0.75, z: 1.35, ry: 0 });
  s.advance(100);
  s.room.disconnect(b);
  s.advance(200);
  assert.equal(s.pl(b).aboard, null, "not left 'aboard' at a frozen spot");
  assert.ok(s.of("rv_door").some((m) => m.id === b && !m.in), "everyone is told he's out");
  void a;
});

test("a late joiner lands beside a crewmate on foot, never in the car the host is driving (Z18)", () => {
  const s = setup();
  const a = s.join("Ann");
  s.mod<EconomyModule>("economy").phase = "playing";
  Object.assign(s.pl(a), { x: 85, z: 63.5, ry: Math.PI / 2, inCar: "c2" }); // Ann in a stolen car on Lucky Lane
  const b = s.join("Ben");
  assert.ok(Math.hypot(s.pl(b).x - 85, s.pl(b).z - 63.5) >= 3, `Ben clear of Ann's car: ${s.pl(b).x.toFixed(1)},${s.pl(b).z.toFixed(1)}`);
  Object.assign(s.pl(b), { x: 120, z: 75, ry: 0 }); // Ben walks off down the pavement
  const c = s.join("Cal");
  assert.ok(Math.hypot(s.pl(c).x - 120, s.pl(c).z - 75) < 2, `Cal next to Ben on foot: ${s.pl(c).x.toFixed(1)},${s.pl(c).z.toFixed(1)}`);
});
