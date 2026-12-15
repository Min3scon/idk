// The Lucky Rover start (ticket R1): the crew's free RV, the lobby inside it, ready/start, late joiners,
// walking in and boarding. Tested through the Room (host rules) and shared/rv.ts (the door rules clients use).
import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { carSpec } from "../cars";
import { RV_SPOT, TOWN_BOUNDS } from "../town";
import type { CombatModule } from "./combat";
import type { NpcsModule } from "./npcs";
import type { WantedModule } from "./wanted";
import type { Player, RoomModule } from "./module";
import { RV_BEHIND_WHEEL, RV_BREW, RV_CABIN, RV_CABIN_SOLIDS, RV_ID, RV_IN, besideDoor, cabinAction, doorAction, lobbySpot, toLocal, toWorld } from "../rv";

/** Clear of the Rover's body (8.4 x 2.6 m), with a little air. */
const clearOfRv = (rv: { x: number; z: number; ry: number }, x: number, z: number) => {
  const l = toLocal(rv, x, z);
  return Math.abs(l.x) > 1.3 + 0.3 || Math.abs(l.z) > 4.2 + 0.3;
};

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "ABCD", name, look, level: 1, key: "k" + name });

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 7;
  const room = new Room({ code: "ABCD", now: () => t, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }) });
  room.nextEventAt = Number.MAX_SAFE_INTEGER;
  const players = (room as unknown as { players: Map<string, { x: number; z: number; aboard: { x: number; z: number; ry: number } | null }> }).players;
  return {
    room, sent,
    advance: (ms: number) => { t += ms; room.tick(); },
    /** Drive the car id is driving to (x, z) at a legal 18 m/s (AC1: the host refuses teleports). */
    drive: (id: string, x: number, z: number, ry = 0) => {
      const c = room.fullState().cars.find((k) => k.driver === id)!, n = Math.ceil(Math.hypot(x - c.x, z - c.z) / 9);
      for (let i = 1; i <= n; i++) { t += 500; room.tick(); room.handle(id, { t: "car_move", x: c.x + ((x - c.x) * i) / n, z: c.z + ((z - c.z) * i) / n, ry, speed: 0 }); }
    },
    rv: () => room.fullState().cars.find((c) => c.id === RV_ID)!,
    me: (id: string) => room.fullState().players.find((p) => p.id === id)!,
    place: (id: string, x: number, z: number) => Object.assign(players.get(id)!, { x, z }),
    aboard: (id: string) => players.get(id)!.aboard,
    told: (id: string) => [...sent].reverse().find((m) => m.msg.t === "rv_door" && (m.msg as { id: string }).id === id)?.msg as { to?: string; in: boolean; x: number; z: number; tumble?: number } | undefined,
    started: (ids: string[]) => { for (const id of ids.slice(1)) room.handle(id, { t: "ready", on: true }); room.handle(ids[0], { t: "start" }); },
    lastError: (to: string) => [...sent].reverse().find((s) => s.to === to && s.msg.t === "error")?.msg as { msg: string } | undefined,
  };
}

test("rv spec: the Lucky Rover is a free, slow, heavy, floaty 4-seater nobody can buy", () => {
  const rv = carSpec("rv")!;
  assert.equal(rv.name, "Lucky Rover");
  assert.equal(rv.price, 0);
  assert.equal(rv.seats, 4);
  assert.ok(rv.topSpeed < carSpec("sedan")!.topSpeed - 4, "much slower than a sedan");
  assert.ok(rv.mass >= 5000, "heavier than the van (2200 kg)");
  assert.ok(rv.grip < 0.95, "floatier than the van");
  assert.ok(rv.length > 8 && rv.width > 2.4, "the GLB is about 8.6 x 2.9 m");
});

test("a new room has the crew's Rover parked at the trailer park", () => {
  const s = setup();
  const rv = s.rv();
  assert.equal(rv.model, "rv");
  assert.deepEqual([rv.x, rv.z, rv.ry], [RV_SPOT.x, RV_SPOT.z, RV_SPOT.ry]);
});

test("lobby: the crew lines up outside beside the Rover, each at their own spot", () => {
  const s = setup();
  const ids = ["Al", "Bo", "Cy"].map((n) => s.room.join("s", join(n))!);
  const spots = ids.map((id) => s.me(id));
  for (const [i, p] of spots.entries()) {
    const want = lobbySpot(s.rv(), i);
    assert.ok(Math.hypot(p.x - want.x, p.z - want.z) < 0.02, `player ${i} at line-up spot ${i}`);
    assert.ok(clearOfRv(s.rv(), p.x, p.z), "outside the Rover");
    assert.ok(Math.hypot(p.x - besideDoor(s.rv()).x, p.z - besideDoor(s.rv()).z) < 8, "near its door");
  }
  for (let i = 1; i < spots.length; i++) assert.ok(Math.hypot(spots[i].x - spots[i - 1].x, spots[i].z - spots[i - 1].z) > 0.8, "nobody overlaps");
});

test("start: everyone is standing outside the Rover, out of every seat, free to walk", () => {
  const s = setup();
  const [a, b] = ["Al", "Bo"].map((n) => s.room.join("s", join(n))!);
  s.room.handle(b, { t: "car_enter", car: RV_ID }); // the lobby hands out no seats (R1: Jack got stuck in one)
  assert.equal(s.me(b).inCar, null);
  s.room.handle(b, { t: "ready", on: true });
  s.room.handle(a, { t: "start" });
  assert.equal(s.room.phase, "playing");
  for (const id of [a, b]) {
    const p = s.me(id);
    assert.equal(p.inCar, null);
    assert.ok(clearOfRv(s.rv(), p.x, p.z));
    s.advance(500);
    s.room.handle(id, { t: "move", x: p.x - 1, z: p.z, ry: 0, anim: "walk" });
    assert.ok(Math.abs(s.me(id).x - (p.x - 1)) < 0.01, "moves are accepted");
  }
});

test("never stuck: the Rover's driver stands up into its cabin and walks out of the door, clear of the van", () => {
  const s = setup();
  const [a, b] = ["A", "B"].map((n) => s.room.join("s", join(n))!);
  s.started([a, b]);
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  assert.equal(s.rv().driver, a);
  s.room.handle(a, { t: "car_exit" });
  assert.equal(s.me(a).inCar, null);
  assert.equal(s.rv().driver, null);
  assert.deepEqual(s.aboard(a), { ...RV_BEHIND_WHEEL }, "standing in the aisle behind the wheel");
  s.advance(1000);
  s.room.handle(a, { t: "rv_move", x: RV_IN.x, z: RV_IN.z, ry: -Math.PI / 2, anim: "walk" });
  s.room.handle(a, { t: "rv_door", in: false });
  const p = s.me(a);
  assert.equal(s.aboard(a), null);
  assert.ok(clearOfRv(s.rv(), p.x, p.z), "stands clear of the van");
  assert.deepEqual(s.rv().passengers, []);
});
test("walk-in Rover: in at the side door, inside the real van (car-local), out beside it; refused when far", () => {
  const s = setup();
  const [a, b] = ["Al", "Bo"].map((n) => s.room.join("s", join(n))!);
  s.room.handle(a, { t: "rv_door", in: true });
  assert.equal(s.aboard(a), null, "not in the lobby");
  s.started([a, b]);
  const door = besideDoor(s.rv());
  s.place(a, door.x, door.z);
  s.place(b, door.x + 20, door.z);
  s.room.handle(b, { t: "rv_door", in: true });
  assert.equal(s.aboard(b), null, "too far from the door");
  s.room.handle(a, { t: "rv_door", in: true });
  assert.deepEqual(s.aboard(a), { ...RV_IN });
  const inside = s.me(a), at = toWorld(s.rv(), RV_IN.x, RV_IN.z);
  assert.ok(Math.hypot(inside.x - at.x, inside.z - at.z) < 0.01, "in the world, inside the van");
  assert.equal(cabinAction(RV_IN.x, RV_IN.z), "exit", "E steps out from where you land");
  const told = s.told(a);
  assert.ok(told?.in === true && told.x === RV_IN.x, "everyone is told (car-local)");
  // Walls: a move through the side wall stays in the van; a teleport is refused.
  s.advance(300);
  s.room.handle(a, { t: "rv_move", x: RV_IN.x - 2, z: RV_IN.z, ry: 0, anim: "walk" });
  assert.ok(s.aboard(a)!.x >= -1.23, "the shell holds you");
  s.advance(300);
  s.room.handle(a, { t: "rv_move", x: 0, z: -3.5, ry: 0, anim: "walk" });
  assert.ok(s.aboard(a)!.z > 0, "no teleporting down the aisle");
  s.room.handle(a, { t: "move", x: door.x + 3, z: door.z, ry: 0, anim: "walk" });
  assert.ok(s.aboard(a), "world moves are ignored inside");
  s.advance(1000);
  s.room.handle(a, { t: "rv_move", x: RV_IN.x, z: RV_IN.z, ry: 0, anim: "idle" });
  s.room.handle(a, { t: "rv_door", in: false });
  const out = s.me(a), by = besideDoor(s.rv());
  assert.equal(s.aboard(a), null);
  assert.ok(Math.hypot(out.x - by.x, out.z - by.z) < 0.05, "out beside the Rover's door, wherever it is");
  assert.ok(clearOfRv(s.rv(), out.x, out.z));
});

test("walk-in Rover: the crew inside ride along as it drives (car-local in snapshots), take the wheel from the front, stand up, jump out", () => {
  const s = setup();
  const [a, b] = ["Al", "Bo"].map((n) => s.room.join("s", join(n))!);
  s.started([a, b]);
  const door = besideDoor(s.rv());
  s.place(b, door.x, door.z);
  s.room.handle(b, { t: "rv_door", in: true });
  s.place(a, door.x, door.z);
  s.room.handle(a, { t: "car_enter", car: RV_ID }); // the wheel is free: a drives
  assert.equal(s.rv().driver, a);
  s.advance(1000);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 10, z: RV_SPOT.z, ry: RV_SPOT.ry + 0.3, speed: 10 });
  s.advance(100);
  const rv = s.rv(), want = toWorld(rv, RV_IN.x, RV_IN.z), pb = s.me(b);
  assert.ok(Math.hypot(pb.x - want.x, pb.z - want.z) < 0.01, "carried along, turned with the van");
  assert.ok(Math.abs(pb.ry - (rv.ry + RV_IN.ry)) < 0.01);
  const snap = [...s.sent].reverse().find((m) => m.to === a && m.msg.t === "snap")!.msg as Extract<ServerMsg, { t: "snap" }>;
  assert.deepEqual(snap.players.find((q) => q.id === b), { id: b, x: RV_IN.x, z: RV_IN.z, ry: Math.round(RV_IN.ry * 100) / 100, anim: "idle", rv: 1 }, "drawn inside the van");
  // b can't take a taken wheel, or reach it from the door
  s.room.handle(b, { t: "car_enter", car: RV_ID });
  assert.equal(s.rv().driver, a);
  // the driver can't stand up at speed
  s.room.handle(a, { t: "car_exit" });
  assert.match(s.lastError(a)?.msg ?? "", /stop/i);
  // jumping out of the moving van: beside the door, with a tumble
  s.room.handle(b, { t: "rv_door", in: false });
  const jumped = s.told(b)!;
  assert.equal(s.aboard(b), null);
  assert.equal(jumped.in, false);
  assert.equal(jumped.tumble, 10);
  // Z23: beside the door is in the van's hit box; its driver doesn't run the jumper over (downed, lying flat)
  const cars = (s.room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === "cars") as unknown as { runOver(p: Player, kind: "player", id: string): boolean };
  const driver = (s.room as unknown as { players: Map<string, Player> }).players.get(a)!;
  assert.equal(cars.runOver(driver, "player", b), false, "spared just after jumping out");
  s.advance(2100);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 10, z: RV_SPOT.z, ry: RV_SPOT.ry + 0.3, speed: 10 });
  const d1 = besideDoor(s.rv());
  s.place(b, d1.x, d1.z);
  assert.equal(cars.runOver(driver, "player", b), true, "fair game again 2 s later");
  // stopped: the driver stands up into the cabin; then b walks back in and takes the wheel from the front
  s.advance(1000);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 10, z: RV_SPOT.z, ry: RV_SPOT.ry + 0.3, speed: 0 });
  s.room.handle(a, { t: "car_exit" });
  assert.equal(s.rv().driver, null);
  assert.deepEqual(s.aboard(a), { ...RV_BEHIND_WHEEL });
  const d2 = besideDoor(s.rv());
  s.place(b, d2.x, d2.z);
  s.room.handle(b, { t: "rv_door", in: true });
  s.room.handle(b, { t: "car_enter", car: RV_ID });
  assert.equal(s.rv().driver, null, "the door is too far from the wheel");
  s.advance(1000);
  s.room.handle(b, { t: "rv_move", x: 0, z: 1.9, ry: 0, anim: "walk" });
  s.room.handle(b, { t: "car_enter", car: RV_ID });
  assert.equal(s.rv().driver, b, "took the wheel from inside");
  assert.equal(s.aboard(b), null);
  assert.equal(s.me(b).inCar, RV_ID);
});

test("walk-in Rover: whoever the host moves elsewhere (wasted, busted) is out of the van; a burning van throws everyone out", () => {
  const s = setup();
  const [a, b] = ["Al", "Bo"].map((n) => s.room.join("s", join(n))!);
  s.started([a, b]);
  const door = besideDoor(s.rv());
  for (const id of [a, b]) { s.place(id, door.x, door.z); s.room.handle(id, { t: "rv_door", in: true }); }
  s.place(a, 100, 100); // e.g. the hospital
  s.room.handle(a, { t: "rv_move", ...s.aboard(a)!, anim: "idle" }); // their next step inside lands before the tick (Q4 #2)
  s.advance(100);
  assert.equal(s.aboard(a), null);
  assert.equal(s.me(a).x, 100, "stays where they were put");
  assert.equal(s.told(a)?.in, false);
  const cars = (s.room as unknown as { modules: { name: string; damage?: (id: string, n: number, by: null) => void }[] }).modules.find((m) => m.name === "cars")!;
  cars.damage!(RV_ID, 1e6, null);
  s.advance(100);
  assert.equal(s.aboard(b), null);
  assert.ok(clearOfRv(s.rv(), s.me(b).x, s.me(b).z), "thrown out beside the door");
});
test("walk-in Rover: riders are inside a vehicle: no run-overs or shots, and the police can't taser or cuff them (Q4 #2, #3)", () => {
  const s = setup();
  const [a] = ["Al"].map((n) => s.room.join("s", join(n))!);
  s.started([a]);
  const door = besideDoor(s.rv());
  s.place(a, door.x, door.z);
  s.room.handle(a, { t: "rv_door", in: true });
  const mods = (s.room as unknown as { modules: RoomModule[] }).modules, mod = <T>(n: string) => mods.find((m) => m.name === n) as T;
  const p = (s.room as unknown as { players: Map<string, Player> }).players.get(a)!;
  mod<CombatModule>("combat").damage(p, 500, null, "fists", "body", 1, 0, true); // a car hitting the van's world spot
  assert.ok(!s.sent.some((m) => m.msg.t === "hurt"), "not hurt");
  mod<WantedModule>("wanted").set(a, 2);
  const cop = mod<NpcsModule>("npcs").spawn("cop", p.x + 0.6, p.z)!;
  cop.until = Infinity;
  for (let i = 0; i < 100; i++) { Object.assign(cop, { x: p.x + 0.6, z: p.z }); s.advance(100); }
  assert.ok(!s.sent.some((m) => (m.msg.t === "punch" && m.msg.target === a) || m.msg.t === "busted"), "no taser, no cuffs");
  assert.ok(s.aboard(a), "still riding");
});

test("crew inside the Rover keep it where it was parked", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  s.room.handle(a, { t: "start" });
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  s.drive(a, RV_SPOT.x + 600, RV_SPOT.z);
  s.room.handle(a, { t: "car_exit" });
  assert.ok(s.aboard(a), "stood up into the cabin");
  s.advance(0);
  s.advance(70_000);
  assert.equal(s.rv().x, RV_SPOT.x + 600, "still where we parked it");
});
test("the Rover stays where it was parked while the crew is far away (wasted, at the hospital)", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  s.room.handle(a, { t: "start" });
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  s.drive(a, RV_SPOT.x + 600, RV_SPOT.z);
  s.room.handle(a, { t: "car_exit" });
  s.place(a, RV_SPOT.x + 2600, RV_SPOT.z);
  s.advance(0);
  s.advance(5 * 60_000);
  assert.equal(s.rv().x, RV_SPOT.x + 600, "still where we parked it");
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

test("late join: after the start you appear in the line-up beside the Rover's door, wherever it is parked, a step apart", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  s.room.handle(a, { t: "start" });
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  s.advance(10_000);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 120, z: RV_SPOT.z + 5, ry: 0.3, speed: 0 });
  s.room.handle(a, { t: "car_exit" });
  const late = s.room.join("s", join("Late"))!;
  const p = s.me(late), want = besideDoor(s.rv());
  assert.ok(Math.hypot(p.x - want.x, p.z - want.z) < 3);
  assert.ok(clearOfRv(s.rv(), p.x, p.z), "outside the van");
  const q = s.me(s.room.join("s", join("Later"))!);
  assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > 0.8, "not on the same spot");
  assert.ok(clearOfRv(s.rv(), q.x, q.z), "outside the van");
});

test("the Rover can't be sold; it has one seat to take (the wheel): everyone else walks in", () => {
  const s = setup();
  const ids = ["A", "B", "C"].map((n) => s.room.join("s", join(n))!);
  s.room.handle(ids[0], { t: "start" }); // nobody else is ready
  s.started(ids);
  s.room.handle(ids[0], { t: "sell_car", car: RV_ID });
  assert.ok(s.rv());
  const door = besideDoor(s.rv());
  for (const id of ids) { s.place(id, door.x, door.z); s.room.handle(id, { t: "car_enter", car: RV_ID }); }
  const rv = s.rv();
  assert.equal(rv.driver, ids[0]);
  assert.deepEqual(rv.passengers, [], "no passenger seats");
  assert.ok(s.aboard(ids[1]) && s.aboard(ids[2]), "F at the door with the wheel taken walks you in");
});
test("boarding: not while it moves faster than 2 m/s", () => {
  const s = setup();
  const [a, b] = ["A", "B"].map((n) => s.room.join("s", join(n))!);
  s.started([a, b]);
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  s.advance(1000);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 3, z: RV_SPOT.z, ry: RV_SPOT.ry, speed: 3 });
  const out = besideDoor(s.rv());
  s.place(b, out.x, out.z);
  s.room.handle(b, { t: "rv_door", in: true });
  assert.equal(s.aboard(b), null);
  s.advance(1000);
  s.room.handle(a, { t: "car_move", x: RV_SPOT.x + 3, z: RV_SPOT.z, ry: RV_SPOT.ry, speed: 0 });
  s.room.handle(b, { t: "rv_door", in: true });
  assert.ok(s.aboard(b));
});
test("door rules: in at the side door, drive at the driver's door, nothing while it moves", () => {
  const rv = { x: 10, z: 20, ry: Math.PI / 2, speed: 0 };
  const out = besideDoor(rv);
  assert.equal(doorAction(rv, out.x, out.z), "enter");
  assert.equal(doorAction({ ...rv, speed: 3 }, out.x, out.z), null);
  assert.equal(doorAction(rv, rv.x + 30, rv.z), null);
  // Z15: E anywhere beside the van walks you in, even at the driver's door or pushed out of the doorway by a crowd; never
  // the wheel (F). The driver's door is on the van's left (+x local): forward = +x world and left = -z world at ry = PI/2.
  assert.equal(doorAction(rv, rv.x + 2.75, rv.z - 2.1), "enter", "at the driver's door");
  const pushed = toWorld(rv, -2.2 - 1.5, 1.35 + 1.2); // 1.5 m out and along from the doorway (Q7: 7 crowding the door)
  assert.equal(doorAction(rv, pushed.x, pushed.z), "enter");
  assert.equal(doorAction(rv, rv.x - 9, rv.z), null, "well behind the van");
  assert.equal(doorAction(rv, rv.x, rv.z + 6), null, "well off its side");
  // Inside: the door spot lets you out, the front of the aisle has the wheel and the passenger seat, the back nothing.
  assert.equal(cabinAction(RV_IN.x, RV_IN.z), "exit");
  assert.equal(cabinAction(0.15, 1.95), "drive");
  assert.equal(cabinAction(-0.45, 2.0), "sit");
  assert.equal(cabinAction(0, -2.5), null);
});

test("inside the Rover you land in the doorway: walking down the aisle to the brew station and up to the wheel hits nothing", () => {
  const R = 0.45; // src/player.ts RADIUS
  const C = RV_CABIN, clear = (x: number, z: number) => x - R >= C.minX - 1e-9 && x + R <= C.maxX + 1e-9 && z - R >= C.minZ - 1e-9 && z + R <= C.maxZ + 1e-9 &&
    RV_CABIN_SOLIDS.every((c) => c.kind !== "box" || Math.hypot(x - Math.min(c.maxX, Math.max(c.minX, x)), z - Math.min(c.maxZ, Math.max(c.minZ, z))) >= R - 1e-9);
  assert.ok(clear(RV_IN.x, RV_IN.z), "the door spot");
  const lane = -0.2; // one line down the middle of the aisle, past the counters
  for (let z = RV_IN.z; z >= RV_BREW.z - 1; z -= 0.05) assert.ok(clear(lane, z), `blocked at z ${z.toFixed(2)}`);
  assert.ok(clear(RV_BREW.x, RV_BREW.z), "the brew spot");
  assert.ok(clear(RV_BEHIND_WHEEL.x, RV_BEHIND_WHEEL.z), "behind the wheel");
  assert.equal(cabinAction(RV_BEHIND_WHEEL.x, RV_BEHIND_WHEEL.z), "drive", "E takes the wheel again from where you stand up");
});
test("reload / host migration: the Rover stays where the crew left it (heading, hp, wreck), bought cars too, and you land beside it", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  s.room.handle(a, { t: "start" });
  s.place(a, 60, 104); // the dealership showroom
  s.room.handle(a, { t: "buy_car", model: "putt", color: "#7ef0c8" });
  const bought = s.room.fullState().cars.find((c) => c.model === "putt")!;
  assert.ok(bought, "bought a car");
  s.place(a, RV_SPOT.x, RV_SPOT.z);
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  const far = { x: RV_SPOT.x + 150, z: RV_SPOT.z + 20, ry: 1.2 };
  s.drive(a, far.x, far.z, far.ry);
  (s.room as unknown as { modules: { name: string; damage?(id: string, n: number, by: null): void }[] }).modules.find((m) => m.name === "cars")!.damage!(RV_ID, carSpec("rv")!.hp - 40, null);
  const before = s.rv();
  assert.ok(before.hp !== undefined && before.hp < 100, "the Rover took a knock");
  const saved = JSON.parse(JSON.stringify(s.room.save())); // still driving it: sessionStorage round trip

  const r = setup();
  r.room.restoreRun(saved);
  const rv = r.rv();
  assert.deepEqual([rv.x, rv.z, rv.ry, rv.hp, !!rv.wreck], [far.x, far.z, far.ry, before.hp, false], "Rover kept its spot, heading and hp");
  assert.equal(rv.driver, null, "nobody is in a car after a restore");
  assert.deepEqual(rv.passengers, []);
  const putt = r.room.fullState().cars.find((c) => c.model === "putt")!;
  assert.deepEqual([putt?.x, putt?.z, putt?.color], [bought.x, bought.z, bought.color], "the bought car came back");
  const me = r.me(r.room.join("s", join("Al"))!);
  assert.equal(me.inCar ?? null, null);
  assert.ok(Math.hypot(me.x - rv.x, me.z - rv.z) < 4, `beside the Rover, not at the camp (${me.x}, ${me.z})`);
  assert.ok(clearOfRv(rv, me.x, me.z), "outside the van");
  r.room.handle(me.id, { t: "car_enter", car: RV_ID });
  assert.equal(r.rv().driver, me.id, "drivable");
});

test("reload: a wrecked Rover stays a wreck where it burned; junk save data is ignored", () => {
  const r = setup();
  r.room.restoreRun({ cars: { rv: { model: "rv", x: RV_SPOT.x + 50, z: RV_SPOT.z, ry: 0, wreck: true } } });
  assert.deepEqual([r.rv().x, !!r.rv().wreck], [RV_SPOT.x + 50, true]);
  const j = setup();
  for (const junk of [null, 5, "x", { rv: { x: NaN, z: 0, ry: 0 } }, { rv: { x: "1", z: 0, ry: 0 }, bought: [{ model: "police", x: 0, z: 0, ry: 0 }, { model: "nope", x: 0, z: 0, ry: 0 }, null, 7] }]) j.room.restoreRun({ cars: junk });
  assert.deepEqual([j.rv().x, j.rv().z, !!j.rv().wreck], [RV_SPOT.x, RV_SPOT.z, false], "Rover stays at the camp");
  assert.equal(j.room.fullState().cars.length, 1, "no police car, no unknown model");
  const b = setup();
  b.room.restoreRun({ cars: { bought: Array.from({ length: 30 }, () => ({ model: "putt", color: "#bad", x: 1e9, z: 0, ry: 0, hp: 1e9 })) } });
  const cars = b.room.fullState().cars.filter((c) => c.id !== RV_ID);
  assert.ok(cars.length < 30 && cars.length > 0, "capped at the lot size");
  assert.ok(cars.every((c) => c.color === carSpec("putt")!.colors[0] && c.x <= TOWN_BOUNDS.maxX && c.hp === undefined), "color, bounds and hp validated");
});

test("a crew stepping out of the Rover together lands side by side, not on one point (Q4 #9)", () => {
  const s = setup();
  const ids = ["A", "B", "C", "D"].map((n) => s.room.join("s" + n, join(n))!);
  s.started(ids);
  const door = besideDoor(s.rv());
  for (const id of ids) { s.place(id, door.x, door.z); s.room.handle(id, { t: "rv_door", in: true }); }
  assert.ok(ids.every((id) => s.aboard(id)), "all aboard");
  s.advance(1000);
  for (const id of ids) { s.room.handle(id, { t: "rv_move", x: RV_IN.x, z: RV_IN.z, ry: -Math.PI / 2, anim: "walk" }); s.room.handle(id, { t: "rv_door", in: false }); }
  const at = ids.map((id) => s.me(id));
  for (const p of at) assert.ok(clearOfRv(s.rv(), p.x, p.z), "clear of the van");
  for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) assert.ok(Math.hypot(at[i].x - at[j].x, at[i].z - at[j].z) >= 0.8, `${i} and ${j} apart`);
});

test("reload: a car a crewmate was driving (stolen, even a cop car) comes back parked where they left it (Z18)", () => {
  const s = setup();
  const a = s.room.join("s", join("Al"))!;
  s.room.handle(a, { t: "start" });
  const cars = (s.room as unknown as { modules: { name: string; spawn?(m: string, c: string, x: number, z: number, ry: number, o: string, d: string | null): unknown }[] }).modules.find((m) => m.name === "cars")!;
  cars.spawn!("police", carSpec("police")!.colors[0], 100, 60, 0.5, "world", a);
  cars.spawn!("sedan", "#ffffff", 120, 60, 0, "world", null); // nobody's: it goes with the traffic
  const r = setup();
  r.room.restoreRun(JSON.parse(JSON.stringify(s.room.save())));
  const back = r.room.fullState().cars.filter((c) => c.id !== RV_ID);
  assert.deepEqual(back.map((c) => [c.model, c.x, c.z, c.driver ?? null, c.owner]), [["police", 100, 60, null, "world"]]);
  const j = setup();
  j.room.restoreRun({ cars: { driven: [{ model: "rv", x: 0, z: 0, ry: 0 }, { model: "nope", x: 0, z: 0, ry: 0 }, ...Array.from({ length: 30 }, () => ({ model: "sedan", x: 1e9, z: 0, ry: 0 }))] } });
  const js = j.room.fullState().cars.filter((c) => c.id !== RV_ID);
  assert.ok(js.length > 0 && js.length < 30 && js.every((c) => c.model === "sedan" && c.x <= TOWN_BOUNDS.maxX), "junk dropped, capped, in bounds");
});

test("GitHub #29: nobody downed crawls into the Rover or takes its wheel", () => {
  const s = setup();
  const [a, b] = ["Al", "Bo"].map((n) => s.room.join("s", join(n))!);
  s.started([a, b]);
  const door = besideDoor(s.rv());
  s.place(a, door.x, door.z);
  const mods = (s.room as unknown as { modules: RoomModule[] }).modules, combat = mods.find((m) => m.name === "combat") as CombatModule;
  const players = (s.room as unknown as { players: Map<string, Player> }).players;
  combat.damage(players.get(a)!, 999, null, "fists");
  s.room.handle(a, { t: "rv_door", in: true });
  assert.equal(s.aboard(a), null, "not in at the door");
  s.room.handle(a, { t: "car_enter", car: RV_ID });
  assert.equal(s.rv().driver, null, "not at the wheel");
  assert.equal(s.me(a).inCar, null);
});
