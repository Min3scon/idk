import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { CAR_CAP } from "../cars";
import type { Player, RoomModule } from "./module";
import { ALARM_MS, BURN_MS, KEEP_MS, WRECK_MS, type CarsModule } from "./cars";
import { CAR_HP, DOWNED_MS } from "../combat/weapons";
import { PLACES } from "../town";
import type { CombatModule } from "./combat";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "CARS", name, look, level: 1, key });
type Promote = Extract<ClientMsg, { t: "car_promote" }>;

/** Ann and Ben on Big Wheel Hwy (open street). `roll` is every rng() draw (alarm odds etc.). */
function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  const crimes: { kind: string; by: string }[] = [];
  const rig: { roll: number | null } = { roll: null };
  let seed = 1;
  const wanted = { name: "wanted", crime: (c: { kind: string; by: string }) => crimes.push(c), alarm: (c: { kind: string; by: string }) => crimes.push(c), clear: () => {} } as RoomModule & { crime(c: unknown): void };
  const room = new Room({ code: "CARS", now: () => t, rng: () => rig.roll ?? ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }), modules: [wanted] });
  const players = (room as unknown as { players: Map<string, { x: number; z: number; inCar: string | null }> }).players;
  const a = room.join("s1", join("Ann", "ka"))!;
  const b = room.join("s2", join("Ben", "kb"))!;
  room.handle(b, { t: "ready", on: true });
  room.handle(a, { t: "start" }); // cars are handed out once the run starts
  const put = (id: string, x: number, z: number) => Object.assign(players.get(id)!, { x, z });
  put(a, 0, -512);
  put(b, 10, -512);
  const of = <T extends ServerMsg["t"]>(type: T) => sent.filter(({ msg }) => msg.t === type).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  const advance = (ms: number) => { const end = t + ms; while (t < end) { t = Math.min(end, t + 1000); room.tick(); } };
  /** Ann tries to take the ambient car `local` next to her (override any field). */
  const promote = (o: Partial<Promote> = {}, by = a) => room.handle(by, { t: "car_promote", local: 7, model: "sedan", color: "#e8dcc0", x: players.get(by)!.x + 2, z: players.get(by)!.z, ry: 0, speed: 0, occupied: false, locked: false, ...o });
  const cars = () => (room as unknown as { state(full: boolean): { cars?: import("../protocol").CarState[] } }).state(false).cars?.filter((c) => c.id !== "rv") ?? []; // world cars (the crew's Rover is always there)
  const mod = <T>(name: string) => (room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === name) as T;
  return { room, a, b, sent, of, advance, promote, put, players, cars, crimes, rig, mod, now: () => t };
}

test("taking an ambient car makes a networked world car and seats the thief; the host checks it", () => {
  const s = setup();
  s.promote({ x: 40 });
  s.promote({ model: "tank" as Promote["model"] });
  s.promote({ x: NaN });
  assert.equal(s.cars().length, 0, "too far, not a traffic model, bad number");
  s.promote({ local: 3 });
  const [car] = s.cars();
  assert.ok(car, "promoted");
  assert.equal(car.owner, "world");
  assert.equal(car.driver, s.a, "the thief is driving");
  assert.equal(s.players.get(s.a)!.inCar, car.id);
  const ack = s.of("car_promoted").pop()!;
  assert.deepEqual([ack.local, ack.id], [3, car.id]);
  assert.equal(s.sent.find((m) => m.msg.t === "car_promoted")!.to, s.a, "only the promoter hears which local car it was");
  assert.ok(s.crimes.some((c) => c.kind === "car_theft" && c.by === s.a), "theft is a crime");
});

test("carjacking an occupied car pulls a driver NPC out on everyone's screen", () => {
  const s = setup();
  s.promote({ occupied: true, speed: 4, driverLook: look });
  assert.equal(s.cars().length, 1);
  assert.ok(s.of("car_fx").some((m) => m.fx === "jack"), "door yank");
  assert.ok(s.of("npc").some((m) => m.ev === "hit"), "the driver tumbles out (a promoted NPC)");
  assert.ok(s.crimes.some((c) => c.kind === "carjack"));
});

test("two thieves grabbing the same parked car share one networked car", () => {
  const s = setup();
  s.promote();
  s.put(s.b, 0, -510);
  s.promote({ x: 2.3, z: -512 }, s.b);
  assert.equal(s.cars().length, 1);
  assert.deepEqual(s.cars()[0].passengers, [s.b]);
});

test("at the cap, a new theft clears the oldest empty world car", () => {
  const s = setup();
  for (let i = 0; i < CAR_CAP; i++) {
    s.put(s.a, i * 8, -512);
    s.advance(1100);
    s.promote({ local: i });
    s.room.handle(s.a, { t: "car_exit" });
  }
  assert.equal(s.cars().length, CAR_CAP);
  const first = s.cars()[0].id;
  s.put(s.a, CAR_CAP * 8, -512);
  s.advance(1100);
  s.promote({ local: 99 });
  assert.equal(s.cars().length, CAR_CAP);
  assert.ok(s.of("car").some((m) => m.gone && m.car.id === first), "oldest one removed");
});

test("a world car nobody is near for 2 minutes is cleared; one with a player 150 m off stays", () => {
  const s = setup();
  s.promote();
  s.room.handle(s.a, { t: "car_exit" });
  const id = s.cars()[0].id;
  s.put(s.a, 150, -512);
  s.put(s.b, 150, -512);
  s.advance(KEEP_MS + 5000);
  assert.equal(s.cars().length, 1, "someone within 200 m");
  s.put(s.a, 400, -512);
  s.put(s.b, 400, -512);
  s.advance(KEEP_MS - 5000);
  assert.equal(s.cars().length, 1, "not yet");
  s.advance(6000);
  assert.ok(s.of("car").some((m) => m.gone && m.car.id === id), "despawned");
});

test("a car shot to 0 hp burns, explodes (occupants out and hurt, boom), and the wreck clears after a minute", () => {
  const s = setup();
  s.promote();
  const id = s.cars()[0].id;
  const cars = s.mod<CarsModule>("cars");
  assert.equal(cars.damage(id, CAR_HP / 2, s.b), CAR_HP / 2);
  assert.equal(s.cars()[0].hp, CAR_HP / 2, "health synced to everyone");
  cars.damage(id, CAR_HP, s.b);
  assert.equal(s.cars()[0].hp, 0, "on fire");
  assert.equal(s.of("boom").length, 0, "not yet");
  s.advance(BURN_MS + 1000);
  assert.equal(s.of("boom").length, 1, "explodes");
  assert.equal(s.of("boom")[0].by, s.b, "blamed on the shooter");
  assert.equal(s.players.get(s.a)!.inCar, null, "driver thrown out");
  assert.ok(s.of("hurt").some((m) => m.kind === "player" && m.id === s.a && m.blast), "driver hurt by the blast");
  assert.equal(s.cars()[0].wreck, true);
  s.room.handle(s.a, { t: "car_enter", car: id });
  assert.equal(s.players.get(s.a)!.inCar, null, "a wreck can't be driven");
  s.advance(WRECK_MS + 1000);
  assert.equal(s.cars().length, 0, "wreck cleared");
});

test("a crash report damages the driver's car, clamped per report", () => {
  const s = setup();
  s.promote();
  s.room.handle(s.a, { t: "car_crash", kj: 1e9 });
  assert.equal(s.cars()[0].hp, Math.ceil(CAR_HP * 0.7), "one report takes at most 30%");
  s.room.handle(s.a, { t: "car_crash", kj: 1e9 });
  assert.equal(s.cars()[0].hp, Math.ceil(CAR_HP * 0.7), "too soon after the last one");
});

test("smashing into a locked car may set off the alarm, which is a crime and stops by itself", () => {
  const s = setup();
  s.rig.roll = 0.01;
  s.promote({ locked: true });
  s.rig.roll = null;
  assert.ok(s.of("car_fx").some((m) => m.fx === "smash"));
  assert.ok(s.cars()[0].smashed && s.cars()[0].alarm! > 0, "alarm wailing");
  assert.ok(s.crimes.some((c) => c.kind === "car_alarm"));
  s.advance(ALARM_MS + 1000);
  assert.ok(!s.cars()[0].alarm, "alarm stops");
});

test("a carjacked driver shouts about their car (not a random line like 'Ow! My lunch!')", () => {
  const s = setup();
  s.promote({ occupied: true });
  const said = s.of("npc").filter((m) => m.ev === "say").map((m) => (m as { text: string }).text);
  assert.ok(said.length > 0);
  assert.match(said.at(-1)!, /car|ride|wheels|mine/i); // "Oi! That's MINE!" is a chase line too
});

test("snapshots stamp a driven car with when the driver's car was there, not when its packet came in (VEH3)", () => {
  const s = setup();
  s.promote();
  const [car] = s.cars();
  const cars = s.mod<CarsModule>("cars");
  // the driver's clock runs 5,000 s behind the room's; each packet takes 10..90 ms
  const move = (lag: number) => s.room.handle(s.a, { t: "car_move", x: car.x, z: car.z, ry: 0, speed: 1, at: s.now() - 5_000_000 - lag });
  const at = () => { const out = {} as { cars?: { id: string; at?: number }[] }; cars.snapshot({ x: car.x, z: car.z } as never, out as never); return out.cars!.find((c) => c.id === car.id)!.at!; };
  s.advance(1000); move(40);
  assert.equal(at(), s.now(), "first packet: its lag is the best guess");
  s.advance(100); move(10);
  assert.equal(at(), s.now(), "a faster packet lowers the lag estimate");
  s.advance(100); move(90);
  assert.ok(Math.abs(at() - (s.now() - 80)) < 1, `a slow packet reads as 80 ms old (${s.now() - at()})`);
});

test("taking a police car: its cop is pulled out once it has stopped; a stolen world car, a crime, and H runs the siren (VEH3)", () => {
  const s = setup();
  const cars = s.mod<CarsModule>("cars"), me = s.players.get(s.a)!;
  const c = cars.spawn("police", "#1b0f2e", me.x + 2, me.z, 0, "police", "n:7")!;
  cars.place(c.id, c.x, c.z, 0, 10);
  s.room.handle(s.a, { t: "car_enter", car: c.id });
  assert.equal(c.driver, "n:7", "not while it's doing 10 m/s");
  cars.place(c.id, c.x, c.z, 0, 0);
  s.room.handle(s.a, { t: "car_enter", car: c.id });
  assert.equal(c.driver, s.a, "the player drives, not rides along");
  assert.equal(c.owner, "world", "the police unit lets go of it");
  assert.ok(s.crimes.some((k) => k.kind === "carjack" && k.by === s.a), "the police see it");
  s.room.handle(s.a, { t: "car_siren", on: true });
  assert.equal(s.of("car").at(-1)!.car.siren, true, "siren on for everyone");
  s.room.handle(s.a, { t: "car_exit" });
  assert.equal(s.of("car").at(-1)!.car.siren, undefined, "off when the driver gets out");
});

test("the Lucky Rover runs people over too, but never the crew riding inside it", () => {
  const s = setup(), rv = s.mod<CarsModule>("cars").rv();
  s.put(s.a, rv.x + 2, rv.z);
  s.room.handle(s.a, { t: "car_enter", car: rv.id });
  assert.equal(rv.driver, s.a);
  const move = (z: number, speed: number) => s.room.handle(s.a, { t: "car_move", x: rv.x, z, ry: 0, speed });
  s.advance(1000); move(rv.z - 0.4, 14); s.advance(100); move(rv.z + 1, 14);
  s.put(s.b, rv.x, rv.z + 5);
  s.room.handle(s.a, { t: "car_hit", kind: "player", id: s.b });
  s.advance(300);
  assert.equal(s.of("hurt").filter((h) => h.id === s.b).length, 1, "Ben on foot in front of it gets hit");
  (s.players.get(s.b) as { aboard?: boolean }).aboard = true;
  s.advance(1000);
  s.room.handle(s.a, { t: "car_hit", kind: "player", id: s.b });
  s.advance(300);
  assert.equal(s.of("hurt").filter((h) => h.id === s.b).length, 1, "riding inside: no hit");
});

test("run-overs: the host checks the driver, speed and reach, then hurts and flings the person a beat later", () => {
  const s = setup();
  s.promote({ local: 3 });
  const [car] = s.cars();
  const move = (z: number, speed: number) => s.room.handle(s.a, { t: "car_move", x: car.x, z, ry: 0, speed });
  s.advance(1000); move(car.z, 2);
  s.put(s.b, car.x, car.z + 2.5);
  s.room.handle(s.a, { t: "car_hit", kind: "player", id: s.b });
  s.advance(300);
  assert.equal(s.of("hurt").filter((h) => h.id === s.b).length, 0, "walking pace only nudges");
  s.advance(1000); move(car.z - 0.4, 14); s.advance(100); move(car.z + 1, 14); // 1.4 m in 0.1 s: really doing 14 m/s (AC1: the host measures it)
  s.put(s.b, car.x, car.z + 3.5);
  s.room.handle(s.a, { t: "car_hit", kind: "player", id: s.b });
  s.room.handle(s.a, { t: "car_hit", kind: "player", id: s.b });
  s.room.handle(s.b, { t: "car_hit", kind: "player", id: s.a });
  assert.equal(s.of("hurt").filter((h) => h.id === s.b).length, 0, "lands a beat later, not at once");
  s.advance(300);
  const hits = s.of("hurt").filter((h) => h.id === s.b);
  assert.equal(hits.length, 1, "one hit per 0.8 s; a walker can't run anyone over");
  assert.ok(hits[0].blast && hits[0].hp < 100 && hits[0].dz > 1, `ragdolled forward and hurt (hp ${hits[0].hp}, dz ${hits[0].dz})`);
  s.advance(1000); move(car.z + 2, 14);
  s.put(s.b, car.x + 30, car.z);
  s.room.handle(s.a, { t: "car_hit", kind: "player", id: s.b });
  s.advance(300);
  assert.equal(s.of("hurt").filter((h) => h.id === s.b).length, 1, "nobody gets hit from 30 m away");
  assert.ok(s.mod<CarsModule>("cars").blocks(car.x, car.z + 2, 0.4), "walkers can't stand in a car");
});

test("GitHub #32: bumping a police car doesn't run over the cops sitting in it (no cop-hurting stars)", () => {
  const s = setup();
  s.promote({ local: 3 });
  const [car] = s.cars();
  const move = (z: number, speed: number) => s.room.handle(s.a, { t: "car_move", x: car.x, z, ry: 0, speed });
  const npcs = s.mod<RoomModule & { spawn(kind: string, x: number, z: number): { id: string; hp: number; anim: string } }>("npcs");
  s.advance(1000); move(car.z - 0.4, 14); s.advance(100); move(car.z + 1, 14);
  const driver = npcs.spawn("cop", car.x, car.z + 3.5);
  driver.anim = "drive"; // at the wheel of a cruiser right in front
  const hp = driver.hp;
  s.room.handle(s.a, { t: "car_hit", kind: "npc", id: driver.id });
  s.advance(300);
  assert.equal(driver.hp, hp, "the cop in the car isn't hurt (so no cop-hurting crime)");
  s.advance(1000); move(car.z + 2.4, 14);
  const walker = npcs.spawn("cop", car.x, car.z + 3.5);
  walker.anim = "idle";
  s.room.handle(s.a, { t: "car_hit", kind: "npc", id: walker.id });
  s.advance(300);
  assert.ok(walker.hp < hp, "a cop on foot still gets run over");
});

// ---- Z24: crashes dent the side they hit, big hits flip the car, all on the host
const wallHit = (mass: number, v: number) => (0.5 * mass * v * v) / 1000; // kJ the client sim reports

test("Z24: a crash dents the side it hit, for everyone; a bump barely shows; a bad side still damages", () => {
  const s = setup();
  s.promote();
  const id = s.cars()[0].id;
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 13), side: 0 });
  const c = s.of("car").at(-1)!.car;
  assert.equal(c.id, id);
  assert.deepEqual(c.dents, [0.41, 0, 0, 0], "a 13 m/s nose hit dents the nose");
  assert.equal(c.hp, 260);
  assert.equal(c.flip, undefined, "13 m/s head-on doesn't flip a sedan");
  s.advance(1000);
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 3), side: 3 });
  assert.deepEqual(s.of("car").at(-1)!.car.dents, [0.41, 0, 0, 0.02], "a 3 m/s scrape: a scratch");
  s.advance(1000);
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 13), side: 7 as never });
  assert.deepEqual(s.of("car").at(-1)!.car.dents, [0.41, 0, 0, 0.02], "no such side: no dent");
  assert.ok(s.of("car").at(-1)!.car.hp! < 240, "but it still hurt the car");
});

test("Z24: a T-bone rolls a sedan onto its side; no getting in till it's pushed back; it rights itself for everyone", () => {
  const s = setup();
  s.promote();
  const id = s.cars()[0].id;
  s.rig.roll = 0.1; // lands on its side
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 13), side: 2 });
  const f = s.of("car").at(-1)!.car.flip!;
  assert.ok(f, "flipped");
  assert.deepEqual([f.ax, f.dir, f.land, f.at], [0, 1, 1, s.now()]);
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 20), side: 3 });
  s.rig.roll = null;
  s.room.handle(s.a, { t: "car_exit" });
  s.advance(2000); // landed, lying on its side
  s.room.handle(s.b, { t: "car_enter", car: id });
  assert.equal(s.players.get(s.b)!.inCar, null, "can't get into a car lying on its side");
  s.put(s.b, 300, -512);
  s.room.handle(s.b, { t: "car_right", car: id });
  assert.ok(s.cars()[0].flip!.up > s.now(), "not from across the street");
  s.put(s.b, s.cars()[0].x + 2, s.cars()[0].z);
  s.room.handle(s.b, { t: "car_right", car: id });
  assert.equal(s.of("car").at(-1)!.car.flip!.up, s.now(), "pushed back over, on every screen");
  s.advance(2000);
  assert.equal(s.cars()[0].flip, undefined, "upright again: the host forgets the flip");
  s.room.handle(s.b, { t: "car_enter", car: id });
  assert.equal(s.players.get(s.b)!.inCar, id);
});

test("Z24: left alone, a car on its roof rolls back over by itself after a few seconds", () => {
  const s = setup();
  s.promote();
  s.rig.roll = 0.9; // roof
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 14), side: 3 });
  s.rig.roll = null;
  assert.equal(s.cars()[0].flip!.land, 2);
  s.advance(4000);
  assert.ok(s.cars()[0].flip, "still on its roof");
  s.advance(4000);
  assert.equal(s.cars()[0].flip, undefined, "back on its wheels");
});

test("Z24: the Lucky Rover gets dents but never flips; a respawned Rover is clean", () => {
  const s = setup();
  const cars = s.mod<CarsModule>("cars"), rv = cars.rv();
  s.put(s.a, rv.x + 3, rv.z);
  s.room.handle(s.a, { t: "car_enter", car: rv.id });
  assert.equal(rv.driver, s.a);
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(6000, 30), side: 2 });
  assert.ok(rv.dents![2] > 0, "dented");
  assert.equal(rv.flip, undefined, "never flips");
  cars.damage(rv.id, 1e9, null);
  s.advance(BURN_MS + 1000);
  assert.equal(rv.wreck, true);
  s.advance(5 * 60_000);
  assert.equal(rv.wreck, false, "respawned");
  assert.equal(rv.dents, undefined, "clean");
});

test("Z24: ramming a cop's car or a parked one dents it (the rammer reports it); not a player's car, not from afar", () => {
  const s = setup();
  s.promote();
  const cars = s.mod<CarsModule>("cars"), me = s.players.get(s.a)!;
  const cop = cars.spawn("police", "#1b0f2e", me.x + 4, me.z, 0, "police", "n:7")!;
  s.room.handle(s.a, { t: "car_ram", car: cop.id, kj: wallHit(1700, 15), side: 2 });
  assert.ok(cop.dents![2] > 0.3, "the cop car's flank caved in");
  assert.ok(cop.flip, "a 15 m/s T-bone rolls a cruiser");
  const far = cars.spawn("taxi", "#ffc83d", me.x + 40, me.z, 0, "world", null)!;
  s.room.handle(s.a, { t: "car_ram", car: far.id, kj: 100, side: 0 });
  assert.equal(far.dents, undefined, "40 m away: no");
  const bens = cars.spawn("taxi", "#ffc83d", me.x + 3, me.z, 0, "world", s.b)!;
  s.room.handle(s.a, { t: "car_ram", car: bens.id, kj: 100, side: 0 });
  assert.equal(bens.dents, undefined, "Ben's own sim reports his crashes");
  s.advance(1000);
  s.room.handle(s.b, { t: "car_ram", car: cop.id, kj: 100, side: 0 });
  assert.equal(cop.dents![0], 0, "Ben is on foot: he can't report rams");
});

test("Z24: dents and a car lying on its roof survive a reload; the mechanic delivers it fixed", () => {
  const s = setup();
  s.promote();
  s.rig.roll = 0.9;
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 14), side: 3 });
  s.rig.roll = null;
  const before = s.cars()[0];
  assert.equal(before.flip!.land, 2);
  const r = setup();
  r.room.restoreRun(JSON.parse(JSON.stringify(s.room.save())));
  const back = r.cars()[0];
  assert.deepEqual(back.dents, before.dents, "dents came back");
  assert.deepEqual([back.flip!.ax, back.flip!.dir, back.flip!.land], [before.flip!.ax, before.flip!.dir, 2], "on its roof again");
  assert.ok(back.flip!.at < r.now() && back.flip!.up > r.now(), "already landed, resting, will roll back");
  r.advance(15000);
  assert.ok(r.cars()[0].flip, "still on its roof 15 s after the reload, while the crew reconnects");
  const j = setup();
  j.room.restoreRun({ cars: { driven: [{ model: "sedan", x: 0, z: -512, ry: 0, dents: [9, "x", 0], flip: { ax: 5 } }, { model: "taxi", x: 9, z: -512, ry: 0, dents: [9, 0.5, -1, 0] }] } });
  assert.deepEqual(j.cars().map((c) => [c.model, c.dents, c.flip]), [["sedan", undefined, undefined], ["taxi", [1, 0.5, 0, 0], undefined]], "junk is dropped, numbers clamped");
  // the phone mechanic brings a crew car fixed up
  const m = setup();
  m.put(m.a, 60, 104);
  m.room.handle(m.a, { t: "buy_car", model: "putt", color: "#7ef0c8" });
  const bought = m.cars()[0];
  m.put(m.a, bought.x + 2, bought.z);
  m.room.handle(m.a, { t: "car_enter", car: bought.id });
  m.room.handle(m.a, { t: "car_crash", kj: wallHit(400, 8), side: 0 });
  m.room.handle(m.a, { t: "car_exit" });
  assert.ok(m.cars()[0].dents);
  m.put(m.a, 0, -512);
  m.mod<{ give(id: string, n: number, why: string): void }>("economy").give(m.a, 100, "test"); // the putt took her last dollar
  m.room.handle(m.a, { t: "car_deliver" });
  const fixed = m.cars()[0];
  assert.deepEqual([fixed.dents, fixed.hp, fixed.flip], [undefined, undefined, undefined], "delivered fixed up");
});

test("Z24: the flip speed is capped by the driver's closing speed: nosing a parked bus at 9 m/s doesn't launch you", () => {
  const s = setup();
  s.promote();
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 18), side: 2, v: 9 });
  assert.equal(s.cars()[0].flip, undefined);
  assert.ok(s.cars()[0].dents![2] > 0.3, "still a big dent");
  s.advance(1000);
  s.room.handle(s.a, { t: "car_crash", kj: wallHit(1200, 18), side: 2, v: 18 });
  assert.ok(s.cars()[0].flip, "18 m/s into its flank rolls it");
});

test("GitHub #29: a downed player can't get into or steal a car, and wasted takes them out of one to the hospital", () => {
  const s = setup();
  s.promote();
  const [car] = s.cars();
  s.room.handle(s.a, { t: "car_exit" });
  const combat = s.mod<CombatModule>("combat"), ann = s.players.get(s.a)! as unknown as Player;
  combat.damage(ann, 999, null, "fists");
  assert.ok(combat.isDowned(s.a), "Ann is down");
  s.room.handle(s.a, { t: "car_enter", car: car.id });
  assert.equal(s.players.get(s.a)!.inCar, null, "no getting in while down");
  s.promote({ local: 9, x: ann.x + 2, z: ann.z + 4 });
  assert.equal(s.players.get(s.a)!.inCar, null, "no stealing a traffic car while down");
  assert.equal(s.cars().length, 1);
  // Already at the wheel when it happened (an older build let you in): the timer runs out, they wake at the hospital on foot.
  const c = s.mod<CarsModule>("cars").get(car.id)!;
  c.driver = s.a;
  s.players.get(s.a)!.inCar = car.id;
  s.advance(DOWNED_MS + 1000);
  const w = s.of("wasted").pop()!;
  assert.equal(w.id, s.a);
  assert.equal(s.players.get(s.a)!.inCar, null, "out of the car");
  assert.equal(s.cars()[0].driver, null, "the seat is empty on every screen");
  assert.ok(PLACES.some((p) => p.kind === "hospital" && p.door.x === w.x && p.door.z === w.z), "at a hospital door");
  assert.deepEqual([ann.x, ann.z], [w.x, w.z], "and really there, not beside the car");
  assert.ok(s.of("player").some((m) => m.player.id === s.a && m.player.inCar === null), "everyone is told they're on foot");
});

test("a tank's driver fires the main gun: turret and shell for everyone, a blast where it lands, then a reload", () => {
  const s = setup();
  const cars = s.mod<CarsModule>("cars"), me = s.players.get(s.a)!;
  s.room.handle(s.a, { t: "tank_fire", yaw: Math.PI / 2 });
  assert.equal(s.of("tank").length, 0, "on foot there's no gun");
  const tank = cars.spawn("tank", "#6b7a3a", me.x + 2, me.z, 0, "world", null)!;
  s.room.handle(s.a, { t: "car_enter", car: tank.id });
  assert.equal(tank.driver, s.a);
  s.room.handle(s.a, { t: "tank_aim", yaw: 1 });
  assert.deepEqual(s.of("tank").at(-1), { t: "tank", car: tank.id, yaw: 1 }, "the turret turns on every screen");
  s.room.handle(s.a, { t: "tank_fire", yaw: Math.PI / 2 }); // east, at Ben 8 m away on foot
  const shot = s.of("tank").at(-1)!;
  assert.ok(shot.fire, "the gun went off");
  assert.ok(Math.abs(shot.fire!.x - 10) < 1.5 && Math.abs(shot.fire!.z - me.z) < 0.5, `stops at Ben: ${shot.fire!.x}, ${shot.fire!.z}`);
  s.room.handle(s.a, { t: "tank_fire", yaw: Math.PI / 2 });
  assert.equal(s.of("tank").filter((m) => m.fire).length, 1, "still reloading");
  assert.equal(s.of("boom").length, 0, "the shell is still in the air");
  s.advance(1000);
  assert.equal(s.of("boom").length, 1, "and lands");
  assert.ok(s.of("hurt").some((h) => h.kind === "player" && h.id === s.b && h.blast), "Ben takes the blast");
  assert.ok(!s.of("hurt").some((h) => h.kind === "player" && h.id === s.a), "the crew inside the tank is safe");
  s.advance(1000);
  s.room.handle(s.a, { t: "tank_fire", yaw: 0 });
  assert.equal(s.of("tank").filter((m) => m.fire).length, 2, "loaded again");
});
