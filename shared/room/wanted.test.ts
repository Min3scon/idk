import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { Player, RoomModule } from "./module";
import type { NpcsModule } from "./npcs";
import type { WantedModule } from "./wanted";
import { outfitSignature } from "../look";
import { PLACES } from "../town";
import { onto, driveStep, roadNet } from "../npc/cop";
import type { CarsModule } from "./cars";
import type { CombatModule } from "./combat";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none", top: "hoodie", bottom: "jeans", shoes: "sneakers", colors: { skin: "#5ad1ff", top: "#ff6b8b", bottom: "#3b7dd8" } };
const stripped: Look = { ...look, hat: "none", top: "none", bottom: "none", shoes: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "COPS", name, look, level: 1, key });

/** Ann and Ben on Big Wheel Hwy (open street, z = -512), far apart. */
export function setup() {
  let t = 1_000_000, seed = 7;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  const room = new Room({ code: "COPS", now: () => t, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }) });
  const players = (room as unknown as { players: Map<string, Player> }).players;
  const a = room.join("s1", join("Ann", "ka"))!, b = room.join("s2", join("Ben", "kb"))!;
  const put = (id: string, x: number, z: number) => Object.assign(players.get(id)!, { x, z });
  put(a, 0, -512);
  put(b, 400, -512);
  const mod = <T>(name: string) => (room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === name) as T;
  const wanted = mod<WantedModule>("wanted"), npcs = mod<NpcsModule>("npcs");
  wanted.dispatch = false; // star rules alone; the unit tests switch the police back on
  const advance = (ms: number) => { const end = t + ms; while (t < end) { t = Math.min(end, t + 100); room.tick(); } };
  /** A cop / pedestrian standing still (no wandering off mid-test). */
  const npc = (kind: "cop" | "ped", x: number, z: number) => { const n = npcs.spawn(kind, x, z)!; n.until = Infinity; n.brave = false; return n; };
  const of = <T extends ServerMsg["t"]>(type: T) => sent.filter(({ msg }) => msg.t === type).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  return { room, a, b, put, players, mod, wanted, npcs, advance, npc, of, sent, now: () => t };
}

test("a car theft in front of a cop is 2 stars at once; a pedestrian calls it in after 3-6 s; nobody around, nothing", () => {
  const s = setup();
  s.wanted.crime({ kind: "car_theft", x: 0, z: -512, by: s.a });
  s.advance(8000);
  assert.equal(s.wanted.stars(s.a), 0, "no witnesses");

  const p = s.npc("ped", 10, -512);
  s.wanted.crime({ kind: "car_theft", x: 0, z: -512, by: s.a });
  s.put(s.a, 0, -560); // walk off: nobody is holding the witness up
  s.advance(2500);
  assert.equal(s.wanted.stars(s.a), 0, "still dialling");
  s.advance(4000);
  assert.equal(s.wanted.stars(s.a), 1, "the pedestrian called it in");
  assert.ok(p.mood === "flee" || p.mood === "walk", "they ran to call");

  s.npc("cop", 10, -400);
  s.wanted.crime({ kind: "car_theft", x: 400, z: -512, by: s.b });
  assert.equal(s.wanted.stars(s.b), 0, "the cop is 112 m away");
  s.npc("cop", 410, -512);
  s.wanted.crime({ kind: "car_theft", x: 400, z: -512, by: s.b });
  assert.equal(s.wanted.stars(s.b), 2, "a cop saw it: 2 stars at once");
});

test("a witness held up at close range or knocked out never calls", () => {
  const s = setup();
  const p = s.npc("ped", 3, -512);
  s.wanted.crime({ kind: "car_theft", x: 0, z: -512, by: s.a });
  s.advance(10_000);
  assert.equal(s.wanted.stars(s.a), 0, "hands up while Ann stands over them");
  assert.equal(p.anim, "handsUp");
  s.npcs.damage(p.id, 200, s.a, "punch", { x: 1, z: 0 });
  s.advance(5000);
  assert.equal(p.mood, "ko");
  s.put(s.a, 0, -600);
  s.advance(800);
  assert.equal(s.wanted.stars(s.a), 0, "knocked out before they could call");
});

test("killing a cop is 4 stars even unseen; punches seen by a cop stop at 2", () => {
  const s = setup();
  const c = s.npc("cop", 400, -470);
  s.npcs.damage(c.id, 300, s.b, "bullet", { x: 0, z: 1 });
  assert.equal(s.wanted.stars(s.b), 4);
  s.npc("cop", 6, -512);
  for (let i = 0; i < 10; i++) s.wanted.crime({ kind: "punch", x: 0, z: -512, by: s.a });
  assert.equal(s.wanted.stars(s.a), 2);
});

test("stars are shared by crew within 8 m or in the same car while police are looking", () => {
  const s = setup();
  s.npc("cop", 12, -512);
  s.put(s.b, 0, -532);
  s.wanted.crime({ kind: "car_theft", x: 0, z: -512, by: s.a });
  s.advance(500);
  assert.equal(s.wanted.stars(s.b), 0, "20 m away: not with her");
  s.put(s.b, 4, -512);
  s.advance(500);
  assert.equal(s.wanted.stars(s.b), 2, "standing next to her");

  const t = setup();
  t.npc("cop", 12, -512);
  t.wanted.crime({ kind: "car_theft", x: 0, z: -512, by: t.a });
  t.put(t.b, 30, -512);
  t.players.get(t.a)!.inCar = t.players.get(t.b)!.inCar = "c99";
  t.advance(500);
  assert.equal(t.wanted.stars(t.b), 2, "riding in her car");
});

test("out of sight the stars flash, then clear after 15 s at 1 star and 60 s at 6; being seen refreshes", () => {
  const s = setup();
  s.wanted.set(s.a, 1);
  s.put(s.a, 200, -100);
  s.advance(14_000);
  assert.equal(s.wanted.stars(s.a), 1);
  assert.equal(s.wanted.searching(s.a), true);
  assert.ok(s.of("wanted").some((m) => m.id === s.a && m.stars === 1 && m.searching), "clients hear about the search");
  s.advance(1500);
  assert.equal(s.wanted.stars(s.a), 0);

  s.wanted.set(s.b, 6);
  s.put(s.b, -400, -100);
  s.advance(59_000);
  assert.equal(s.wanted.stars(s.b), 6);
  s.advance(1500);
  assert.equal(s.wanted.stars(s.b), 0);

  const t = setup();
  t.wanted.set(t.a, 1);
  t.npc("cop", 15, -512);
  t.advance(30_000);
  assert.equal(t.wanted.stars(t.a), 1);
  assert.equal(t.wanted.searching(t.a), false);
});

test("changed clothes: cops only re-acquire within 10 m (not 40), and the search halves", () => {
  assert.notEqual(outfitSignature(look), outfitSignature(stripped));
  assert.equal(outfitSignature(look), outfitSignature({ ...look, eyes: "star", mouth: "gap" }), "faces aren't clothes");
  const s = setup();
  s.wanted.set(s.a, 2);
  s.wanted.set(s.b, 2);
  s.advance(200);
  s.room.handle(s.a, { t: "profile", name: "Ann", look: stripped, level: 1 });
  s.room.handle(s.b, { t: "profile", name: "Ben", look: stripped, level: 1 });
  s.put(s.a, 200, -512);
  s.npc("cop", 225, -512);
  s.npc("cop", 408, -512);
  s.advance(3000);
  assert.equal(s.wanted.searching(s.a), true, "a cop 25 m off doesn't recognise her in her boxers");
  assert.equal(s.wanted.searching(s.b), false, "a cop 8 m off still spots Ben");
  s.advance(9500);
  assert.equal(s.wanted.stars(s.a), 0, "the 24 s search at 2 stars halved to 12 s");
  assert.equal(s.wanted.stars(s.b), 2);
});

test("busted at 1-2 stars: a cop at arm's length for 1.5 s cuffs you (30% of cash, station steps); wasted clears stars too", () => {
  const s = setup();
  s.players.get(s.a)!.cash = 1000;
  s.wanted.set(s.a, 1);
  s.npc("cop", -1, -512).anim = "drive";
  s.advance(2000);
  assert.equal(s.wanted.stars(s.a), 1, "a cop still in the car can't cuff you");
  s.npc("cop", 1, -512);
  s.advance(1000);
  assert.equal(s.wanted.stars(s.a), 1, "not yet");
  s.advance(800);
  const ann = s.players.get(s.a)!, station = PLACES.find((p) => p.kind === "police" && p.door.x === ann.x && p.door.z === ann.z);
  assert.equal(s.wanted.stars(s.a), 0);
  assert.equal(ann.cash, 700);
  assert.ok(station, "on the steps of a police station");
  assert.ok(s.of("busted").some((m) => m.id === s.a));

  s.wanted.set(s.b, 3);
  s.mod<CombatModule>("combat").damage(s.players.get(s.b)!, 500, null, "pistol");
  s.advance(16_000);
  assert.equal(s.wanted.stars(s.b), 0, "wasted: the slate is wiped");
  assert.ok(s.of("wasted").some((m) => m.id === s.b));
});

test("respray: drive in at <= 3 stars with no cop watching, pay $200: stars and car description gone", () => {
  const s = setup();
  const shop = PLACES.find((p) => p.kind === "spray")!, cars = s.mod<CarsModule>("cars");
  const ann = s.players.get(s.a)!, ben = s.players.get(s.b)!;
  const car = cars.spawn("sedan", "#e8dcc0", shop.door.x, shop.door.z, 0, "world", s.a)!;
  car.passengers.push(s.b);
  Object.assign(ann, { x: shop.door.x, z: shop.door.z, inCar: car.id, cash: 1000 });
  Object.assign(ben, { x: shop.door.x, z: shop.door.z, inCar: car.id });
  s.wanted.set(s.a, 2);
  s.wanted.set(s.b, 2);
  const cop = s.npc("cop", shop.door.x + 6, shop.door.z);
  s.advance(1000);
  assert.equal(s.wanted.stars(s.a), 2, "a cop watched them drive in");
  s.npcs.remove(cop.id);
  s.advance(500);
  assert.deepEqual([s.wanted.stars(s.a), s.wanted.stars(s.b), ann.cash], [0, 0, 800]);
  assert.notEqual(cars.get(car.id)!.color, "#e8dcc0");

  s.wanted.set(s.a, 4);
  s.advance(500);
  assert.deepEqual([s.wanted.stars(s.a), ann.cash], [4, 800], "4 stars is beyond a paint job");
});

test("1 star sends a cop car that drives the roads to you; the cops get out and come for you", () => {
  const s = setup();
  s.wanted.dispatch = true;
  s.npc("cop", 30, -512); // keeps Ann in sight
  s.wanted.set(s.a, 1);
  s.advance(300);
  const car = [...s.mod<CarsModule>("cars").list()].find((c) => c.owner === "police")!;
  assert.ok(car && car.model === "police" && car.driver?.startsWith("n:"), "a cruiser with a cop at the wheel");
  const start = Math.hypot(car.x - 0, car.z + 512);
  assert.ok(start > 60, `spawned out of sight (${start.toFixed(0)} m)`);
  let closest = Infinity;
  for (let i = 0; i < 300 && s.wanted.stars(s.a); i++) {
    s.advance(100);
    for (const n of s.npcs.all()) if (n.kind === "cop" && n.until === Infinity && n.x !== 30) closest = Math.min(closest, Math.hypot(n.x, n.z + 512));
  }
  assert.ok(closest < 3, `a cop reached Ann (${closest.toFixed(1)} m)`);
  assert.equal(s.wanted.stars(s.a), 0, "and busted her");
});

test("6 stars: an army truck, a cartoon tank and a helicopter spotlight", () => {
  const s = setup();
  s.wanted.dispatch = true;
  s.wanted.set(s.a, 6);
  s.advance(8000);
  const models = [...s.mod<CarsModule>("cars").list()].filter((c) => c.owner === "police").map((c) => c.model).sort();
  assert.deepEqual(models, ["police", "swat", "tank", "truck"]);
  assert.ok(s.of("snap").some((m) => m.heli?.length), "the helicopter shows up in snapshots");
});

test("cop cars follow the roads round a corner to the target", () => {
  const roads = [{ ax: 0, az: 0, bx: 200, bz: 0, width: 12, name: "A" }, { ax: 150, az: -100, bx: 150, bz: 100, width: 12, name: "B" }];
  const net = roadNet(roads), d = onto(net, 10, 3);
  assert.deepEqual([d.x, d.z], [10, 0]);
  let left = Infinity;
  for (let i = 0; i < 400 && left > 2; i++) {
    left = driveStep(net, d, 150, 80, 20, 0.1);
    assert.ok(d.z === 0 || d.x === 150, `stays on the road (${d.x.toFixed(1)}, ${d.z.toFixed(1)})`);
  }
  assert.ok(left <= 2, "arrived");
});

test("a crime inside an interior puts the police at that building's front door", async () => {
  const { street } = await import("./wanted");
  const { DOORS, interiorFor } = await import("../interiors");
  const b = DOORS.findIndex((d) => !!d), it = interiorFor(b);
  assert.deepEqual(street(it.exit.x, it.exit.z), { x: DOORS[b]!.x, z: DOORS[b]!.z });
  assert.deepEqual(street(12, -40), { x: 12, z: -40 });
});
