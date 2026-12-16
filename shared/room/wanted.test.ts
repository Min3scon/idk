import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { Player, RoomModule } from "./module";
import type { NpcsModule } from "./npcs";
import { chaseTop, type WantedModule } from "./wanted";
import { carSpec } from "../cars";
import { outfitSignature } from "../look";
import { PLACES } from "../town";
import { onto, driveStep, roadNet } from "../npc/cop";
import type { CarsModule } from "./cars";
import type { CombatModule } from "./combat";
import type { InventoryModule } from "./inventory";
import { COP_SPACE } from "../npc/cop";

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

test("stars are shared by crew riding in the same car while police are looking, never just for standing nearby (Q3 #3)", () => {
  const s = setup();
  s.npc("cop", 12, -512);
  s.put(s.b, 3, -512);
  s.wanted.crime({ kind: "car_theft", x: 0, z: -512, by: s.a });
  s.advance(1000);
  assert.equal(s.wanted.stars(s.a), 2);
  assert.equal(s.wanted.stars(s.b), 0, "standing next to her is not a crime");

  const t = setup();
  t.npc("cop", 12, -512);
  t.wanted.crime({ kind: "car_theft", x: 0, z: -512, by: t.a });
  t.put(t.b, 30, -512);
  t.players.get(t.a)!.inCar = t.players.get(t.b)!.inCar = "c99";
  t.advance(500);
  assert.equal(t.wanted.stars(t.b), 2, "riding in her car");
  assert.ok(t.of("feed").some((m) => /riding with Ann/.test(m.text)), "and Ben is told why");
});

test("out of sight the stars flash, then clear after 15 s at 1 star and 60 s at 6; being seen refreshes", () => {
  const s = setup();
  s.wanted.set(s.a, 1);
  s.put(s.a, 20, -512); // still inside the 35 m search circle
  s.advance(14_000);
  assert.equal(s.wanted.stars(s.a), 1);
  assert.equal(s.wanted.searching(s.a), true);
  assert.ok(s.of("wanted").some((m) => m.id === s.a && m.stars === 1 && m.searching && m.cx === 0 && m.cz === -512 && m.r === 35), "clients hear about the search and its circle");
  s.advance(1500);
  assert.equal(s.wanted.stars(s.a), 0);

  s.wanted.set(s.b, 6);
  s.put(s.b, 450, -512);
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

test("busted at 1-2 stars: a cop at arm's length shouts, then cuffs you after 2.5 s (10% of cash a star, potions taken, side by side on the station steps); wasted clears stars too", () => {
  const s = setup();
  s.players.get(s.a)!.cash = 1000;
  s.wanted.set(s.a, 1);
  s.npc("cop", -1, -512).anim = "drive";
  s.advance(2000);
  assert.equal(s.wanted.stars(s.a), 1, "a cop still in the car can't cuff you");
  const inv = s.mod<InventoryModule>("inventory");
  inv.add(s.a, "potion", 3); inv.add(s.a, "pistol");
  const cop = s.npc("cop", 0.3, -512);
  s.advance(2000);
  assert.ok(Math.hypot(cop.x, cop.z + 512) >= COP_SPACE - 1e-6, "pushed out of her, never standing in her");
  assert.ok(s.of("npc").some((m) => m.ev === "say" && m.id === cop.id && /Freeze|Stop|Don't move/.test(m.text)), "the cop shouts first");
  assert.ok(s.of("wanted").some((m) => m.id === s.a && m.cuff), "and she's told she's being cuffed");
  assert.equal(s.wanted.stars(s.a), 1, "not yet");
  s.advance(800);
  const ann = s.players.get(s.a)!, station = PLACES.find((p) => p.kind === "police" && Math.hypot(p.door.x - ann.x, p.door.z - ann.z) < 12);
  assert.equal(s.wanted.stars(s.a), 0);
  assert.equal(ann.cash, 900, "1 star: a 10% fine (Q4 8)");
  assert.ok(station, "on the steps of a police station");
  const b = s.of("busted").find((m) => m.id === s.a)!;
  assert.ok(b && b.fine === 100 && b.took === "3 potions", `fine and contraband on the card (${b?.fine}, ${b?.took})`);
  assert.equal(inv.count(s.a, "potion"), 0); assert.ok(inv.has(s.a, "pistol"), "weapons stay");
  // a second busted player stands next to her, not in her
  s.wanted.set(s.b, 1); s.put(s.b, 0, -512);
  const cop2 = s.npc("cop", 1.2, -512);
  s.advance(2600);
  const ben = s.players.get(s.b)!;
  assert.equal(s.wanted.stars(s.b), 0);
  assert.ok(Math.hypot(ben.x - ann.x, ben.z - ann.z) > 1, "side by side, not stacked");
  void cop2;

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
  s.advance(14_000); // one unit every 4 s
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

test("4 stars: the police helicopter joins the chase", () => {
  const s = setup();
  s.wanted.dispatch = true;
  s.wanted.set(s.a, 3);
  s.advance(2000);
  assert.ok(!s.of("snap").some((m) => m.heli?.length), "no helicopter at 3 stars");
  s.wanted.set(s.a, 4);
  s.advance(2000);
  assert.ok(s.of("snap").some((m) => m.heli?.length), "the helicopter shows up at 4 stars");
});

test("lose the cops: stars flash with a countdown, then ESCAPED! with a getaway bonus from 2 stars", () => {
  const s = setup();
  const ann = s.players.get(s.a)!, cash = ann.cash;
  s.wanted.set(s.a, 2);
  s.advance(1500);
  const flash = s.of("wanted").filter((m) => m.id === s.a && m.searching).at(-1);
  assert.ok(flash && flash.ms! > 20_000 && flash.ms! <= 23_000, `searching with ~23 s to go (${flash?.ms})`);
  s.advance(23_000);
  assert.equal(s.wanted.stars(s.a), 0);
  assert.deepEqual(s.of("escaped").map((m) => [m.id, m.stars, m.bonus]), [[s.a, 2, 100]]);
  assert.equal(ann.cash, cash + 100);

  s.wanted.set(s.b, 1);
  s.advance(16_000);
  assert.deepEqual(s.of("escaped").map((m) => [m.id, m.bonus]), [[s.a, 100], [s.b, 0]], "1 star: the moment, no money");
});

test("Z15: losing stars set by the debug cheat pays no getaway bonus; story stars (the vault) still do", () => {
  const s = setup();
  const ann = s.players.get(s.a)!, cash = ann.cash;
  s.wanted.set(s.a, 2, true); // the debug_stars message
  s.advance(26_000);
  assert.equal(s.wanted.stars(s.a), 0);
  assert.deepEqual(s.of("escaped").map((m) => [m.id, m.stars, m.bonus]), [[s.a, 2, 0]]);
  assert.equal(ann.cash, cash, "no money for cheat stars");
  s.wanted.set(s.a, 2); // later, for real
  s.advance(26_000);
  assert.deepEqual(s.of("escaped").map((m) => m.bonus), [0, 100], "the cheat mark doesn't stick after they're gone");
});

test("hiding spots: in an alley the police only spot you up close, and the search runs twice as fast", async () => {
  const { hideSpot } = await import("./wanted");
  const { ROADS } = await import("../town");
  const { RV_ID } = await import("../rv");
  const s = setup();
  const alleys = ROADS.filter((r) => /Alley$/.test(r.name));
  assert.ok(alleys.length >= 3, `alleys to hide in (${alleys.length})`);
  const r = alleys.find((q) => Math.hypot(q.bx - q.ax, q.bz - q.az) > 60)!, len = Math.hypot(r.bx - r.ax, r.bz - r.az);
  const mx = (r.ax + r.bx) / 2, mz = (r.az + r.bz) / 2;
  assert.equal(hideSpot(mx, mz, null), "an alley");
  assert.equal(hideSpot(400, -512, null), "", "Big Wheel Hwy is no hiding spot");
  assert.equal(hideSpot(0, 0, RV_ID), "the Rover", "walking around inside the Rover (aboard)");
  const gas = PLACES.find((p) => p.kind === "gas")!;
  assert.equal(hideSpot(gas.lot.x, gas.lot.z, null), "the car wash");

  s.put(s.a, mx, mz);
  s.npc("cop", mx + ((r.bx - r.ax) / len) * 20, mz + ((r.bz - r.az) / len) * 20);
  s.wanted.set(s.a, 2);
  s.advance(1500);
  const m = s.of("wanted").filter((w) => w.id === s.a).at(-1)!;
  assert.ok(m.searching && m.hide === "an alley", "a cop 20 m up the alley can't make her out");
  assert.ok(m.ms! > 10_000 && m.ms! < 12_000, `half the search time (${m.ms})`);
  s.advance(11_000);
  assert.equal(s.wanted.stars(s.a), 0, "lost them");

  s.npc("cop", 420, -512);
  s.wanted.set(s.b, 2);
  s.advance(3000);
  assert.deepEqual([s.wanted.stars(s.b), s.wanted.searching(s.b)], [2, false], "out in the open the same cop keeps Ben in sight");
});

/** Ann drives east along Big Wheel Hwy at 20 m/s; step(fn) runs fn after each 100 ms. */
function drive(s: ReturnType<typeof setup>, x0: number, ms: number, step: (x: number) => boolean | void, z = -512, v = 20) {
  const cars = s.mod<CarsModule>("cars"), ann = s.players.get(s.a)!;
  const car = cars.get(ann.inCar ?? "") ?? cars.spawn("sedan", "#e8dcc0", x0, z, Math.PI / 2, "world", s.a)!;
  ann.inCar = car.id;
  let x = x0;
  for (let t = 0; t < ms; t += 100) {
    x += v / 10;
    cars.place(car.id, x, z, Math.PI / 2, v);
    Object.assign(ann, { x, z });
    s.advance(100);
    if (step(x)) break;
  }
  return car;
}

test("3 stars at the wheel: a roadblock of cruisers parked across the road ahead, which clears once you're past", () => {
  const s = setup();
  s.wanted.dispatch = true;
  const cars = s.mod<CarsModule>("cars");
  const ahead = (x: number) => [...cars.list()].filter((c) => c.owner === "police" && !c.driver && c.x > x + 30 && Math.abs(c.z + 512) < 12);
  s.wanted.set(s.a, 2);
  drive(s, -300, 6000, () => assert.equal(ahead(-1e9).length, 0, "no roadblocks at 2 stars"));
  s.wanted.set(s.a, 3);
  let block: ReturnType<typeof ahead> = [];
  const car = drive(s, -180, 6000, (x) => (block = ahead(x)).length >= 2);
  assert.equal(block.length, 2, "two parked cruisers ahead");
  for (const c of block) assert.ok(Math.abs(Math.sin(c.ry)) < 0.2, "parked across the road");
  const cops = [...s.npcs.all()].filter((n) => n.kind === "cop" && n.anim !== "drive" && Math.hypot(n.x - block[0].x, n.z - block[0].z) < 10);
  assert.ok(cops.length >= 2, "cops standing at the roadblock");
  const bx = block[0].x;
  drive(s, cars.get(car.id)!.x, 30_000, (x) => x > bx + 200 && ![...cars.list()].some((c) => c.id === block[0].id));
  assert.ok(![...cars.list()].some((c) => c.id === block[0].id), "the roadblock packs up once she's well past");
});

test("GitHub #32: at 1-2 stars a cruiser chases a bit slower than a starter sedan; 3+ stars flat out", () => {
  const sedan = carSpec("sedan")!.topSpeed;
  for (const stars of [1, 2]) {
    const v = chaseTop("police", stars, true);
    assert.ok(v >= 0.9 * sedan - 1e-9 && v <= 0.95 * sedan, `${stars} stars: ${v} m/s is 90-95% of the sedan's ${sedan}`);
  }
  assert.equal(chaseTop("police", 3, true), carSpec("police")!.topSpeed, "3 stars: flat out");
  assert.equal(chaseTop("swat", 4, true), carSpec("swat")!.topSpeed, "4 stars: flat out");
  assert.ok(chaseTop("police", 2, false) <= chaseTop("police", 2, true), "searching is no faster than chasing");
  // a sedan driven flat out pulls away from a 2-star cruiser on a long straight
  const s = setup();
  s.wanted.dispatch = true;
  const cars = s.mod<CarsModule>("cars");
  s.put(s.a, -300, -512);
  drive(s, -301, 100, () => {}, -512, sedan);
  s.wanted.set(s.a, 2);
  let fastest = 0;
  const last = new Map<string, [number, number]>();
  const spotter = s.npc("cop", -290, -506);
  drive(s, -300, 20_000, (x) => { spotter.x = x + 10; spotter.z = -506; spotter.ry = Math.atan2(-10, -6); for (const c of cars.list()) if (c.owner === "police" && c.driver) { const q = last.get(c.id); if (q) fastest = Math.max(fastest, Math.hypot(c.x - q[0], c.z - q[1]) / 0.1); last.set(c.id, [c.x, c.z]); } }, -512, sedan);
  assert.ok(fastest > 10 && fastest < sedan, `the cruiser chased at ${fastest.toFixed(1)} m/s, under the sedan's ${sedan}`);
});

test("2 stars at the wheel: cruisers leave the centre line to box you in and ram (PIT)", () => {
  const s = setup();
  s.wanted.dispatch = true;
  const cars = s.mod<CarsModule>("cars");
  s.put(s.a, -200, -506);
  drive(s, -201, 100, () => {}, -506, 10); // at the wheel before the police clock her car
  s.wanted.set(s.a, 2);
  let closest = Infinity, offLine = false;
  const spotter = s.npc("cop", -200, -500);
  drive(s, -200, 30_000, (x) => {
    spotter.x = x + 10; spotter.z = -500; spotter.ry = Math.atan2(-10, -6); // facing her
    for (const c of cars.list()) {
      if (c.owner !== "police" || !c.driver) continue;
      if (Math.abs(c.z + 512) > 1.5) offLine = true;
      closest = Math.min(closest, Math.hypot(c.x - x, c.z + 506));
    }
    return closest < 3;
  }, -506, 10);
  assert.ok(offLine, "a cruiser left the centre line");
  assert.ok(closest < 3, `a cruiser rammed Ann's car in the right lane (${closest.toFixed(1)} m)`);
});

test("stealing a parked car with people about: a witness calls it in (1 star)", async () => {
  const s = setup();
  s.room.handle(s.b, { t: "ready", on: true });
  s.room.handle(s.a, { t: "start" });
  const life = s.mod<import("./life").LifeModule>("life");
  s.put(s.a, 0, 68); // Lucky Lane
  const w = life.person(9, 68, 0)!;
  w.until = Infinity;
  s.room.handle(s.a, { t: "car_promote", local: 7, model: "sedan", color: "#e8dcc0", x: 2, z: 68, ry: 0, speed: 0, occupied: false, locked: true });
  const ann = s.players.get(s.a)!;
  assert.ok(ann.inCar, "she's in the car");
  s.advance(300);
  s.put(s.a, 0, 160); // and away
  s.advance(7000);
  assert.equal(s.wanted.stars(s.a), 1, `the witness (${w.mood}) called it in`);
  assert.ok(s.of("npc").some((m) => m.ev === "say" && /not your car|thief|nicking|yoinked/i.test(m.text)), "a witness shouts \"Hey, that's not your car!\"");
  assert.ok(s.mod<CarsModule>("cars").get(ann.inCar!)!.alarm, "the alarm wails");
});

test("police radio barks: dispatch when the stars go up, lost visual, and giving up", () => {
  const s = setup();
  s.wanted.set(s.a, 2);
  s.advance(25_000);
  const lines = s.of("radio").filter((m) => m.id === s.a).map((m) => m.ev);
  assert.deepEqual(lines, ["dispatch", "lost", "escaped"]);
  assert.ok(s.of("radio").every((m) => m.text.length > 8));
});

test("police arrest rather than kill: a 4-star robber is tased and cuffed (BUSTED), with no shots", () => {
  const s = setup();
  const cop = s.npc("cop", 3, -512), ann = s.players.get(s.a)!;
  for (let i = 0; i < 2; i++) s.wanted.alarm({ kind: "rob", x: 0, z: -512, by: s.a });
  assert.equal(s.wanted.stars(s.a), 4);
  s.advance(1000);
  assert.ok(s.of("npc").some((m) => m.ev === "say" && m.id === cop.id && /Taser/.test(m.text)), "the cop shouts Taser! first");
  assert.ok(ann.koUntil <= s.now() && !s.of("busted").length, "and aims a moment: time to run");
  s.advance(400);
  assert.ok(ann.koUntil > s.now(), "zapped: stunned");
  cop.x = 1.4; // walks up
  s.advance(1200);
  assert.ok(s.of("busted").some((m) => m.id === s.a), "busted");
  assert.equal(s.of("shot").length, 0, "nobody fired");
  // Q4 #1: cuffed while tased, every client is told the stun is over (a "wake" at the station), or the KO screen sticks.
  const at = s.sent.findIndex(({ msg }) => msg.t === "busted"), b = s.sent[at].msg as Extract<ServerMsg, { t: "busted" }>;
  const wake = s.sent.findIndex(({ msg }) => msg.t === "wake" && msg.id === s.a);
  assert.ok(wake >= 0 && wake < at, "a wake goes out with the arrest");
  const w = s.sent[wake].msg as Extract<ServerMsg, { t: "wake" }>;
  assert.deepEqual([w.x, w.z, ann.koUntil], [b.x, b.z, 0], "awake on the station steps");
});

test("two cops at once: tased by one, cuffed with the other beside her: busted once, awake at the station, and stays awake (Q5 #1)", () => {
  const s = setup();
  const c1 = s.npc("cop", 3, -512), c2 = s.npc("cop", -3, -512), ann = s.players.get(s.a)!;
  for (let i = 0; i < 2; i++) s.wanted.alarm({ kind: "rob", x: 0, z: -512, by: s.a });
  s.advance(1400);
  assert.ok(ann.koUntil > s.now(), "tased");
  c1.x = 1.2; c2.x = -1.2; // both walk up to cuff
  s.advance(1200);
  assert.equal(s.of("busted").filter((m) => m.id === s.a).length, 1, "busted once");
  const at = s.sent.findIndex(({ msg }) => msg.t === "busted"), wake = s.sent.findIndex(({ msg }) => msg.t === "wake" && msg.id === s.a);
  assert.ok(wake >= 0 && wake < at, "woken with the arrest");
  s.advance(10_000);
  assert.equal(ann.koUntil, 0, "nobody tases her again at the station");
  assert.equal(s.of("busted").filter((m) => m.id === s.a).length, 1, "no second arrest");
});

test("serious crime: the police shoot, but never at a downed player: they walk up and cuff them", () => {
  const s = setup();
  s.wanted.dispatch = true;
  s.wanted.set(s.a, 4); // 4+ stars from violence: lethal
  const combat = s.mod<CombatModule>("combat"), ann = s.players.get(s.a)!;
  combat.damage(ann, 150, null, "pistol"); // down, not out
  assert.ok(combat.isDowned(s.a));
  const shots = s.of("shot").length;
  for (let i = 0; i < 600 && !s.of("busted").length; i++) s.advance(100);
  assert.equal(s.of("shot").length, shots, "no shots at a downed player");
  assert.ok(s.of("busted").some((m) => m.id === s.a), "cuffed where she lay: BUSTED, not wasted");
  assert.ok(!combat.isDowned(s.a) && !s.of("wasted").length);
});

test("two wanted players far apart: the police split up and chase both, not only the most wanted (Q5 #3)", () => {
  const s = setup();
  s.wanted.dispatch = true;
  s.wanted.set(s.a, 4);
  s.wanted.set(s.b, 3); // Ben 400 m away
  s.npc("cop", 30, -512); s.npc("cop", 430, -512); // both kept in sight
  const W = s.wanted as unknown as { units: { for?: string; car: string | null; cops: string[]; post?: unknown }[] };
  const cars = s.mod<CarsModule>("cars"), ben = s.players.get(s.b)!;
  let most = 0, closest = Infinity;
  for (let i = 0; i < 100 && s.wanted.stars(s.b); i++) {
    s.advance(200);
    const units = W.units.filter((u) => !u.post);
    assert.ok(units.length <= 8, "at most 8 in all");
    most = Math.max(most, units.filter((u) => u.for === s.b).length);
    for (const u of units) if (u.for === s.b) for (const id of u.cops) { const n = s.npcs.get(id), c = u.car ? cars.get(u.car) : undefined, at = n && n.anim !== "drive" ? n : c; if (at) closest = Math.min(closest, Math.hypot(at.x - ben.x, at.z - ben.z)); }
  }
  assert.ok(most >= 2, `Ben's own units: ${most}`);
  assert.ok(closest < 5, `Ben's units reached him (${closest.toFixed(1)} m)`);
});

test("muggings are a star each, two at most; a till robbery is two at once (Q6 R8)", () => {
  const s = setup();
  for (let i = 0; i < 4; i++) s.wanted.alarm({ kind: "rob", x: 0, z: -512, by: s.a, victim: "ped" });
  assert.equal(s.wanted.stars(s.a), 2, "four hold-ups in a row: 2 stars, not 4");
  s.wanted.alarm({ kind: "rob", x: 400, z: -512, by: s.b, victim: "ped" });
  assert.equal(s.wanted.stars(s.b), 1, "one hold-up: 1 star");
  s.wanted.alarm({ kind: "rob", x: 400, z: -512, by: s.b, victim: "clerk" });
  assert.equal(s.wanted.stars(s.b), 3, "a till on top: +2");
});

test("a cruiser that can only get 12-25 m from a robber standing still parks and the cops walk the rest (Z18)", () => {
  const s = setup();
  s.wanted.dispatch = true;
  s.put(s.a, -20, 104); // by the shops next to The House: The Strip passes 20 m away, no road nearer
  s.npc("cop", -20, 118); // keeps Ann in sight
  s.wanted.set(s.a, 2);
  let closest = Infinity;
  for (let i = 0; i < 600 && s.wanted.stars(s.a); i++) {
    s.advance(100);
    for (const n of s.npcs.all()) if (n.kind === "cop" && n.until === Infinity && n.z !== 118) closest = Math.min(closest, Math.hypot(n.x + 20, n.z - 104));
  }
  assert.ok(closest < 3, `a cop reached Ann (${closest.toFixed(1)} m)`);
});

/** GitHub #34: Ann (2 stars) seen by a cop at the door of the first house, walks in; police on. */
async function goneIn() {
  const { DOORS, interiorFor } = await import("../interiors");
  const { TOWN_BUILDINGS } = await import("../town");
  const B = TOWN_BUILDINGS.findIndex((b, i) => b.style === "house" && !!DOORS[i]), d = DOORS[B]!, it = interiorFor(B);
  const s = setup();
  s.wanted.dispatch = true;
  s.put(s.a, d.x, d.z);
  const watcher = s.npc("cop", d.x + Math.sin(d.ry) * 7, d.z + Math.cos(d.ry) * 7);
  s.wanted.set(s.a, 2);
  s.advance(300);
  s.room.handle(s.a, { t: "enter", building: B });
  const r = it.bounds, inside = () => [...s.npcs.all()].filter((n) => n.kind === "cop" && n.x >= r.minX && n.x <= r.maxX && n.z >= r.minZ && n.z <= r.maxZ).length;
  const atDoor = () => [...s.npcs.all()].filter((n) => n.kind === "cop" && n !== watcher && n.anim !== "drive" && Math.hypot(n.x - d.x, n.z - d.z) < 3.5).length;
  return { s, B, d, it, inside, atDoor };
}

test("GitHub #34: seen going indoors, the police come in after you (two at most, one waits at the door) and cuff you there; waiting it out never clears the stars", async () => {
  const { s, inside, atDoor } = await goneIn();
  assert.ok(s.of("radio").some((m) => m.ev === "inside"), "the radio says they saw you go in");
  let most = 0, door = 0, held = 0;
  for (let t = 0; t < 120_000 && s.wanted.stars(s.a); t += 200) {
    s.advance(200);
    most = Math.max(most, inside());
    if (inside()) door = Math.max(door, atDoor());
    else if (!most) held = s.of("wanted").filter((m) => m.id === s.a && m.searching).length; // nobody in yet
  }
  assert.ok(s.of("wanted").some((m) => m.id === s.a && m.door), "the HUD is told they saw you go in");
  assert.equal(held, 0, "no search (so no clearing) while the police were on their way in");
  assert.equal(s.of("escaped").length, 0, "no escape by waiting indoors");
  assert.equal(s.of("busted").length, 1, "a cop came in and cuffed her");
  assert.ok(most >= 1 && most <= 2, `${most} cops came in (1-2)`);
  assert.ok(door >= 1, "and at least one waited at the door");
});

test("GitHub #34: seen going in, then hidden out of sight (a cupboard, the fridge...): they search room by room, give up, walk out, and only then are you clear", async () => {
  const { s, it, inside } = await goneIn();
  const { blockedAt } = await import("../interiors");
  const { hideSpot } = await import("./wanted");
  // the hiding spot furthest from every room's middle and doorway (where a searching cop walks)
  let spot = { x: 0, z: 0 }, far = 0;
  for (const f of it.furniture) for (const [ux, uz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    const x = f.x + ux * (Math.max(f.w, f.d) / 2 + 0.4), z = f.z + uz * (Math.max(f.w, f.d) / 2 + 0.4);
    if (blockedAt(x, z, 0.35) || !hideSpot(x, z, it.bounds)) continue;
    let m = Infinity;
    for (const r of it.rooms) m = Math.min(m, Math.hypot((r.minX + r.maxX) / 2 - x, (r.minZ + r.maxZ) / 2 - z));
    for (const o of it.doors) m = Math.min(m, Math.hypot(o.x - x, o.z - z));
    if (m > far) { far = m; spot = { x, z }; }
  }
  assert.ok(far > 1, "a hiding spot out of the way");
  s.advance(200);
  s.put(s.a, spot.x, spot.z); // slipped off before any cop got in
  let cameIn = false, clearedWithCopsIn = false;
  for (let t = 0; t < 150_000 && s.wanted.stars(s.a); t += 200) {
    s.advance(200);
    if (inside()) cameIn = true;
    if (!s.wanted.stars(s.a) && inside()) clearedWithCopsIn = true;
  }
  assert.ok(cameIn, "the police came in looking");
  assert.equal(s.of("escaped").length, 1, "lost them");
  assert.equal(s.of("busted").length, 0);
  assert.ok(!clearedWithCopsIn, "the stars cleared only once every cop had walked back out");
  const ev = s.of("radio").map((m) => m.ev);
  assert.ok(ev.indexOf("gaveup") >= 0 && ev.indexOf("gaveup") < ev.indexOf("escaped"), `they gave up first (${ev.join(", ")})`);
});

test("GitHub #34: nobody saw you go in: no cop comes in and the search runs out as before", async () => {
  const { DOORS, interiorFor } = await import("../interiors");
  const { TOWN_BUILDINGS } = await import("../town");
  const B = TOWN_BUILDINGS.findIndex((b, i) => b.style === "house" && !!DOORS[i]), d = DOORS[B]!, r = interiorFor(B).bounds;
  const s = setup();
  s.wanted.dispatch = true;
  s.put(s.a, d.x, d.z);
  s.wanted.set(s.a, 2);
  s.advance(1500);
  s.room.handle(s.a, { t: "enter", building: B });
  let cameIn = false, t = 0;
  for (; t < 60_000 && s.wanted.stars(s.a); t += 200) { s.advance(200); for (const n of s.npcs.all()) if (n.kind === "cop" && n.x >= r.minX && n.x <= r.maxX && n.z >= r.minZ && n.z <= r.maxZ) cameIn = true; }
  assert.ok(!cameIn, "nobody followed her in");
  assert.equal(s.of("escaped").length, 1, "the search ran out");
  assert.ok(t <= 26_000, `in the usual 24 s (${t / 1000} s)`);
  assert.ok(!s.of("wanted").some((m) => m.id === s.a && m.door));
});

test("GitHub #34: indoors the police see you only within the same building, round no wall, and tucked in a hiding spot only up close", async () => {
  const { DOORS, interiorFor } = await import("../interiors");
  const { clearLine, hideSpot } = await import("./wanted");
  const B = DOORS.findIndex((d) => !!d), it = interiorFor(B), d = DOORS[B]!;
  assert.ok(clearLine(it.exit.x, it.exit.z, it.exit.x + 1, it.exit.z - 2), "same room");
  assert.ok(!clearLine(d.x, d.z, it.exit.x, it.exit.z), "the street can't see indoors");
  assert.ok(!clearLine(it.exit.x, it.exit.z, it.bounds.minX - 1, it.exit.z), "nor past the outer wall");
  const f = it.furniture.find((k) => k.kind === "wardrobe" || k.kind === "fridge" || k.kind === "cabinet")!;
  assert.ok(hideSpot(f.x, f.z, it.bounds), "next to a cupboard is a hiding spot");
  assert.equal(hideSpot(f.x, f.z, null), "", "only indoors");
});

test("GitHub #34 review: a unit sent to the door and then handed to another wanted player doesn't break the police (host kept ticking)", async () => {
  const { WANTED_CAPS } = await import("./wanted");
  const { s } = await goneIn();
  const units = () => (s.wanted as unknown as { units: { for?: string }[] }).units;
  for (let k = 0; k < 40 && units().filter((u) => u.for === s.a).length < 2; k++) s.advance(500);
  assert.ok(units().filter((u) => u.for === s.a).length >= 2, "both of Ann's units are on the way");
  WANTED_CAPS.low = true; // fewer units in all: one of Ann's is handed to Ben
  try {
    s.wanted.set(s.b, 3);
    s.advance(5000);
  } finally { WANTED_CAPS.low = false; }
  assert.ok(s.wanted.stars(s.b) === 3 && units().some((u) => u.for === s.b), "Ben has police after him");
});
