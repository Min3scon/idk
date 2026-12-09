// The Lucky Rover start (ticket R1): the crew's free RV, the lobby inside it, ready/start, late joiners,
// walking in and boarding. Tested through the Room (host rules) and shared/rv.ts (the door rules clients use).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { carSpec } from "../cars";
import { RV_SPOT } from "../town";
import { RV_ID, besideDoor, clampInside, doorAction, insideRv, lobbySpot } from "../rv";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "ABCD", name, look, level: 1, key: "k" + name });

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 7;
  const room = new Room({ code: "ABCD", now: () => t, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }) });
  room.nextEventAt = Number.MAX_SAFE_INTEGER;
  const players = (room as unknown as { players: Map<string, { x: number; z: number }> }).players;
  return {
    room, sent,
    advance: (ms: number) => { t += ms; room.tick(); },
    rv: () => room.fullState().cars.find((c) => c.id === RV_ID)!,
    me: (id: string) => room.fullState().players.find((p) => p.id === id)!,
    place: (id: string, x: number, z: number) => Object.assign(players.get(id)!, { x, z }),
    lastError: (to: string) => [...sent].reverse().find((s) => s.to === to && s.msg.t === "error")?.msg as { msg: string } | undefined,
  };
}

test("rv spec: the Lucky Rover is a free, slow, heavy, floaty 4-seater nobody can buy", () => {
  const rv = carSpec("rv")!;
  assert.equal(rv.name, "Lucky Rover");
  assert.equal(rv.price, 0);
  assert.equal(rv.seats, 4);
  assert.ok(rv.topSpeed <= 14, "slower than a sedan (16 m/s)");
  assert.ok(rv.mass >= 4000, "heavier than the van (2200 kg)");
  assert.ok(rv.grip < 0.95, "floatier than the van");
  assert.ok(rv.length > 8 && rv.width > 2.4, "the GLB is about 8.6 x 2.9 m");
});

test("a new room has the crew's Rover parked at the trailer park", () => {
  const s = setup();
  const rv = s.rv();
  assert.equal(rv.model, "rv");
  assert.deepEqual([rv.x, rv.z, rv.ry], [RV_SPOT.x, RV_SPOT.z, RV_SPOT.ry]);
});

test("lobby: each crew member joins at their own spawn spot inside the Rover", () => {
  const s = setup();
  const ids = ["Al", "Bo", "Cy"].map((n) => s.room.join("s", join(n))!);
  const spots = ids.map((id) => s.me(id));
  for (const [i, p] of spots.entries()) {
    const want = lobbySpot(s.rv(), i);
    assert.ok(Math.hypot(p.x - want.x, p.z - want.z) < 0.02, `player ${i} at spawn_${i + 1}`);
    assert.ok(insideRv(s.rv(), p.x, p.z));
  }
  assert.equal(new Set(spots.map((p) => `${p.x},${p.z}`)).size, 3);
});

test("ready/start: the host starts only when everyone else is ready", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  const b = s.room.join("s", join("Bob"))!;
  s.room.handle(b, { t: "start" });
  assert.equal(s.room.phase, "lobby", "only the host starts");
  s.room.handle(a, { t: "start" });
  assert.equal(s.room.phase, "lobby");
  assert.match(s.lastError(a)!.msg, /Bob/);
  s.room.handle(b, { t: "ready", on: true });
  assert.deepEqual(s.room.fullState().ready, [b]);
  s.room.handle(a, { t: "start" });
  assert.equal(s.room.phase, "playing");
});

test("ready/start: solo starts at once; a leaver stops blocking; ready is lobby-only", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  const b = s.room.join("s", join("Bob"))!;
  s.room.disconnect(b);
  s.room.handle(a, { t: "start" });
  assert.equal(s.room.phase, "playing");
  s.room.handle(a, { t: "ready", on: true });
  assert.deepEqual(s.room.fullState().ready, []);
});

test("late join: after the start you appear beside the Rover's door, wherever it is parked", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  s.room.handle(a, { t: "start" });
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  s.advance(10_000);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 120, z: RV_SPOT.z + 5, ry: 0.3, speed: 0 });
  s.room.handle(a, { t: "car_exit" });
  const late = s.room.join("s", join("Late"))!;
  const p = s.me(late), want = besideDoor(s.rv());
  assert.ok(Math.hypot(p.x - want.x, p.z - want.z) < 0.02);
  assert.ok(!insideRv(s.rv(), p.x, p.z));
});

test("the Rover can't be sold and holds a driver, 3 seated and 2 standing", () => {
  const s = setup();
  const ids = ["A", "B", "C", "D", "E", "F", "G"].map((n) => s.room.join("s", join(n))!);
  s.room.handle(ids[0], { t: "start" }); // nobody else is ready
  for (const id of ids.slice(1)) s.room.handle(id, { t: "ready", on: true });
  s.room.handle(ids[0], { t: "start" });
  s.room.handle(ids[0], { t: "sell_car", car: RV_ID });
  assert.ok(s.rv());
  for (const id of ids) s.room.handle(id, { t: "car_enter", car: RV_ID });
  const rv = s.rv();
  assert.equal(rv.driver, ids[0]);
  assert.deepEqual(rv.passengers, ids.slice(1, 6));
  assert.match(s.lastError(ids[6])!.msg, /full/i);
});

test("boarding: not from outside while it moves faster than 2 m/s; from inside it's fine", () => {
  const s = setup();
  const [a, b, c] = ["A", "B", "C"].map((n) => s.room.join("s", join(n))!);
  for (const id of [b, c]) s.room.handle(id, { t: "ready", on: true });
  s.room.handle(a, { t: "start" });
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  s.advance(1000);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 3, z: RV_SPOT.z, ry: RV_SPOT.ry, speed: 3 });
  const out = besideDoor(s.rv());
  s.place(b, out.x, out.z);
  s.room.handle(b, { t: "car_enter", car: RV_ID });
  assert.equal(s.me(b).inCar, null);
  const inside = lobbySpot(s.rv(), 3);
  s.place(c, inside.x, inside.z);
  s.room.handle(c, { t: "car_enter", car: RV_ID });
  assert.equal(s.me(c).inCar, RV_ID);
});

test("a Rover abandoned far from the whole crew goes home after 60 s", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  s.room.handle(a, { t: "start" });
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  s.advance(20_000);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 600, z: RV_SPOT.z, ry: 0, speed: 0 });
  s.room.handle(a, { t: "car_exit" });
  s.place(a, RV_SPOT.x + 600, RV_SPOT.z - 450); // walked 450 m away
  s.advance(0);
  s.advance(59_000);
  assert.equal(s.rv().x, RV_SPOT.x + 600);
  s.advance(2_000);
  assert.deepEqual([s.rv().x, s.rv().z], [RV_SPOT.x, RV_SPOT.z]);
});

test("door rules: walk in at the door, out from inside, drive from the front, nothing while it moves", () => {
  const rv = { x: 10, z: 20, ry: Math.PI / 2, speed: 0 };
  const out = besideDoor(rv);
  assert.equal(doorAction(rv, out.x, out.z), "enter");
  assert.equal(doorAction({ ...rv, speed: 3 }, out.x, out.z), null);
  assert.equal(doorAction(rv, rv.x + 30, rv.z), null);
  const front = lobbySpot(rv, 0); // spawn_1, right inside the door
  assert.equal(doorAction(rv, front.x, front.z), "exit");
  const back = lobbySpot(rv, 7);
  assert.equal(doorAction(rv, back.x, back.z), null);
  // The cab: 2 m forward of the aisle's front spawns (forward = +x at ry = PI/2).
  assert.equal(doorAction(rv, front.x + 1.1, front.z), "drive");
  // A step through the side wall is pulled back into the aisle.
  const wall = clampInside(rv, back.x, back.z + 3);
  assert.ok(insideRv(rv, wall.x, wall.z) && Math.hypot(wall.x - back.x, wall.z - back.z) < 1.2);
});
