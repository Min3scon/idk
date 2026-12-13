import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { DOORS, SEARCH_MS, interiorFor } from "../interiors";
import { TOWN_BUILDINGS, offLand } from "../town";
import { canUnstuck } from "./interiors";
import type { RoomModule } from "./module";
import type { NpcsModule } from "./npcs";
import { DAY_MINUTES } from "./clock";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const HOUSE = TOWN_BUILDINGS.findIndex((b, i) => b.style === "house" && !!DOORS[i]);
const BANK = TOWN_BUILDINGS.findIndex((b, i) => b.style === "bank" && !!DOORS[i]);

function setup(building = HOUSE) {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  const crimes: string[] = [];
  const wanted = { name: "wanted", crime: (c: { kind: string }) => void crimes.push(c.kind) } as RoomModule;
  const room = new Room({ code: "ABCD", now: () => t, rng: Math.random, send: (to, msg) => sent.push({ to, msg }), modules: [wanted] });
  const players = (room as unknown as { players: Map<string, { x: number; z: number; cash: number }> }).players;
  const a = room.join("s1", { t: "join", room: "ABCD", name: "Ann", look, level: 1, key: "ka" })!;
  const me = players.get(a)!;
  const door = DOORS[building]!;
  Object.assign(me, { x: door.x, z: door.z });
  const ev = (e: string) => sent.filter(({ msg }) => msg.t === "interior" && msg.ev === e).map(({ to, msg }) => ({ to, ...msg }) as Record<string, unknown>);
  const send = (m: ClientMsg) => room.handle(a, m);
  return {
    room, me, a, door, ev, send, crimes, sent, it: interiorFor(building),
    npcs: (room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === "npcs") as NpcsModule,
    advance: (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } },
    jump: (ms: number) => { t += ms; room.tick(); },
  };
}

test("you can only go in from the front door, and then you stand inside its interior", () => {
  const s = setup();
  s.me.x += 6;
  s.send({ t: "enter", building: HOUSE });
  assert.equal(s.ev("enter").length, 0);
  s.me.x -= 6;
  s.send({ t: "enter", building: HOUSE });
  const [e] = s.ev("enter");
  assert.equal(e.to, s.a);
  assert.deepEqual([s.me.x, s.me.z], [s.it.exit.x, s.it.exit.z]);
  s.send({ t: "enter", building: 99999 });
  assert.equal(s.ev("enter").length, 1);
});

test("inside, you can walk about the interior but not out of it", () => {
  const s = setup();
  s.send({ t: "enter", building: HOUSE });
  s.advance(1000);
  s.send({ t: "move", x: s.it.exit.x + 2, z: s.it.exit.z - 1, ry: 0, anim: "walk" });
  assert.deepEqual([s.me.x, s.me.z], [s.it.exit.x + 2, s.it.exit.z - 1]);
  s.advance(60_000);
  s.send({ t: "move", x: s.door.x, z: s.door.z, ry: 0, anim: "walk" }); // straight back to the city: no
  const b = s.it.bounds;
  assert.ok(s.me.x >= b.minX && s.me.x <= b.maxX && s.me.z >= b.minZ && s.me.z <= b.maxZ);
});

test("leaving by the door puts you back outside it", () => {
  const s = setup();
  s.send({ t: "enter", building: HOUSE });
  Object.assign(s.me, { x: s.it.exit.x, z: s.it.bounds.minZ + 1 });
  s.send({ t: "exit" });
  assert.equal(s.ev("exit").length, 0, "too far from the door");
  Object.assign(s.me, { x: s.it.exit.x, z: s.it.exit.z });
  s.send({ t: "exit" });
  assert.equal(s.ev("exit").length, 1);
  assert.deepEqual([s.me.x, s.me.z], [s.door.x, s.door.z]);
});

test("searching takes the container's time, pays its loot as cash, and it refills the next in-game day", () => {
  const s = setup();
  s.send({ t: "enter", building: HOUSE });
  const c = s.it.containers.find((k) => k.kind === "drawer")!;
  Object.assign(s.me, { x: c.x, z: c.z });
  const cash = s.me.cash;
  s.send({ t: "search", container: c.id });
  s.advance(500);
  s.send({ t: "search", container: c.id, done: true });
  assert.equal(s.me.cash, cash, "too quick");
  s.send({ t: "search", container: c.id });
  s.advance(SEARCH_MS.drawer);
  s.send({ t: "search", container: c.id, done: true });
  assert.equal(s.me.cash, cash + c.loot);
  assert.deepEqual(s.crimes, ["burglary"]);
  s.send({ t: "search", container: c.id });
  s.advance(SEARCH_MS.drawer);
  s.send({ t: "search", container: c.id, done: true });
  assert.equal(s.me.cash, cash + c.loot, "already empty");
  s.jump(DAY_MINUTES * 60_000); // a game day
  s.send({ t: "search", container: c.id });
  s.advance(SEARCH_MS.drawer);
  s.send({ t: "search", container: c.id, done: true });
  assert.equal(s.me.cash, cash + 2 * c.loot, "refilled");
});

test("you have to stand at a container to search it", () => {
  const s = setup();
  s.send({ t: "enter", building: HOUSE });
  const c = s.it.containers[0];
  s.send({ t: "search", container: c.id });
  assert.equal(s.ev("search").length, 0);
});

test("a bank safe takes 6 s and makes a noise", () => {
  const s = setup(BANK);
  s.send({ t: "enter", building: BANK });
  const c = s.it.containers.find((k) => k.kind === "safe")!;
  Object.assign(s.me, { x: c.x, z: c.z });
  s.send({ t: "search", container: c.id });
  assert.equal(s.ev("noise").length, 1);
  s.advance(4000);
  s.send({ t: "search", container: c.id, done: true });
  assert.equal(s.ev("looted").length, 0);
  s.send({ t: "search", container: c.id });
  s.advance(6000);
  s.send({ t: "search", container: c.id, done: true });
  assert.equal(s.ev("looted").length, 1);
});

test("people are home: entering spawns the interior's residents once", () => {
  const s = setup();
  s.send({ t: "enter", building: HOUSE });
  const n = s.npcs.count();
  assert.ok(n >= 1);
  s.send({ t: "exit" });
  s.door && Object.assign(s.me, { x: s.door.x, z: s.door.z });
  s.send({ t: "enter", building: HOUSE });
  assert.equal(s.npcs.count(), n);
});

test("every diner has a till and a clerk behind it (Dinah's Diner had none)", async () => {
  const { TOWN_BUILDINGS } = await import("../town");
  const { interiorFor } = await import("../interiors");
  TOWN_BUILDINGS.forEach((b, i) => {
    if ((b as { style?: string }).style !== "diner") return;
    const it = interiorFor(i);
    assert.ok(it.containers.some((c) => c.kind === "register"), it.name + " has a till");
  });
});

test("Z19: off the land for 2 s (the sea, or an interior's spot without being inside): washed up on a street, cash kept", () => {
  const s = setup();
  const feeds = () => s.sent.flatMap(({ msg }) => (msg.t === "feed" ? [msg.text] : []));
  for (const [x, z, door] of [[1300, 900, null], [s.it.exit.x, s.it.exit.z, s.door]] as const) {
    Object.assign(s.me, { x, z, cash: 777 });
    s.advance(1000);
    assert.deepEqual([s.me.x, s.me.z], [x, z], "not before 2 s");
    s.advance(1500);
    assert.ok(!offLand(s.me.x, s.me.z), `washed up on land, at ${s.me.x},${s.me.z}`);
    if (door) assert.deepEqual([s.me.x, s.me.z], [door.x, door.z], "an interior's spot: its own front door");
    assert.equal(s.me.cash, 777);
  }
  assert.ok(feeds().filter((t) => t.startsWith("Washed up at ")).length === 2);
});

test("Z19: Pause's Get unstuck: out of a building or onto the nearest street, once a minute, never as a getaway", () => {
  const s = setup();
  const w = (s.room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === "wanted") as RoomModule & { stars(): number; searching(): boolean };
  let stars = 0, searching = false;
  Object.assign(w, { stars: () => stars, searching: () => searching, searchable: () => 0 });
  s.send({ t: "enter", building: HOUSE });
  s.send({ t: "unstuck" });
  assert.deepEqual([s.me.x, s.me.z], [s.door.x, s.door.z], "inside: out of the front door");
  Object.assign(s.me, { x: s.door.x + 3, z: s.door.z });
  s.send({ t: "unstuck" });
  assert.deepEqual([s.me.x, s.me.z], [s.door.x + 3, s.door.z], "once a minute");
  s.advance(60_000);
  stars = 1;
  s.send({ t: "unstuck" });
  assert.deepEqual([s.me.x, s.me.z], [s.door.x + 3, s.door.z], "not while the cops can see you");
  searching = true;
  s.send({ t: "unstuck" });
  assert.ok(Math.hypot(s.me.x - s.door.x, s.me.z - s.door.z) < 3, "1 star and they lost you: fine");
  assert.ok(!canUnstuck(3, true) && !canUnstuck(2, false) && canUnstuck(2, true) && canUnstuck(0, false));
});
