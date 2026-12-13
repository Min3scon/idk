import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { AGENCY_BUILDING, LISTINGS, homeSpots, type Listing } from "../homes";
import { DOORS, interiorFor } from "../interiors";
import { canPlace } from "../homes";
import { RV_SPOT } from "../town";
import type { RoomModule } from "./module";
import type { HomesModule } from "./homes";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const cheapest = (k: Listing["kind"]) => LISTINGS.filter((l) => l.kind === k).sort((a, b) => a.price - b.price)[0];
type P = { id: string; x: number; z: number; cash: number; hp?: number };

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  const hidden: string[] = [];
  const crimes: string[] = [];
  const wanted = { name: "wanted", crime: (c: { kind: string }) => void crimes.push(c.kind), hide: (pid: string) => void hidden.push(pid) } as RoomModule;
  const room = new Room({ code: "ABCD", now: () => t, rng: Math.random, send: (to, msg) => sent.push({ to, msg }), modules: [wanted] });
  const players = (room as unknown as { players: Map<string, P> }).players;
  const join = (name: string, key: string) => {
    const id = room.join(`s-${key}`, { t: "join", room: "ABCD", name, look, level: 1, key, pkey: `pk-${key}` })!;
    return { id, p: players.get(id)!, send: (m: ClientMsg) => room.handle(id, m) };
  };
  const mod = <T,>(n: string) => (room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === n) as T;
  const homes = mod<HomesModule>("homes");
  const errors = (to: string) => sent.filter((s) => s.to === to && s.msg.t === "error").map((s) => (s.msg as { msg: string }).msg);
  return {
    room, sent, hidden, crimes, join, mod, homes, errors,
    at: (who: { p: P }, x: number, z: number) => Object.assign(who.p, { x, z }),
    advance: (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } },
    now: () => t,
  };
}

test("every listing links a real front door, a footprint and an interior; the agency is a real building", () => {
  assert.ok(LISTINGS.length >= 50);
  for (const k of ["house", "mansion", "trailer", "apartment", "flat"] as const) assert.ok(LISTINGS.some((l) => l.kind === k), k);
  assert.equal(new Set(LISTINGS.map((l) => l.id)).size, LISTINGS.length);
  for (const l of LISTINGS) {
    assert.deepEqual(l.door, DOORS[l.building]);
    assert.ok(l.price >= 1000 && l.lot.w > 0 && l.lot.d > 0, l.id);
  }
  assert.ok(DOORS[AGENCY_BUILDING]);
  assert.ok(cheapest("trailer").price < cheapest("flat").price && cheapest("flat").price < cheapest("mansion").price);
});

test("buying: you need the cash and to be at the door (or the agency); it's yours, and nobody can buy it again", () => {
  const s = setup(), ann = s.join("Ann", "a"), ben = s.join("Ben", "b");
  const l = cheapest("trailer");
  s.at(ann, l.door.x, l.door.z);
  ann.p.cash = l.price - 1;
  ann.send({ t: "home_buy", listing: l.id });
  assert.equal(s.homes.home(l.id), undefined);
  assert.equal(ann.p.cash, l.price - 1);
  ann.p.cash = l.price + 50;
  s.at(ann, l.door.x + 30, l.door.z);
  ann.send({ t: "home_buy", listing: l.id });
  assert.equal(s.homes.home(l.id), undefined, "too far from the door");
  s.at(ann, l.door.x, l.door.z);
  ann.send({ t: "home_buy", listing: l.id });
  assert.equal(s.homes.home(l.id)?.name, "Ann");
  assert.equal(ann.p.cash, 50);
  ben.p.cash = 1e6;
  s.at(ben, l.door.x, l.door.z);
  ben.send({ t: "home_buy", listing: l.id });
  assert.equal(s.homes.home(l.id)?.name, "Ann");
  assert.equal(ben.p.cash, 1e6);
  assert.ok(s.errors(ben.id).some((e) => /already/i.test(e)));
  // a second home (a mansion) for Ann, bought at the agency
  const m = cheapest("mansion");
  ann.p.cash = m.price;
  ann.send({ t: "home_buy", listing: m.id });
  assert.equal(s.homes.home(m.id), undefined, "not at the agency yet");
  const d = DOORS[AGENCY_BUILDING]!;
  s.at(ann, d.x, d.z);
  ann.send({ t: "enter", building: AGENCY_BUILDING });
  ann.send({ t: "home_buy", listing: m.id });
  assert.equal(s.homes.home(m.id)?.name, "Ann");
  assert.equal(ann.p.cash, 0);
});

test("chip-in: crewmates pledge, the pledges pay first and the buyer covers the rest, all or nothing", () => {
  const s = setup(), ann = s.join("Ann", "a"), ben = s.join("Ben", "b"), cat = s.join("Cat", "c");
  const l = cheapest("flat");
  ben.p.cash = 1000; cat.p.cash = 400;
  ben.send({ t: "home_chip", listing: l.id, amount: 1000 });
  cat.send({ t: "home_chip", listing: l.id, amount: 400 });
  cat.p.cash = 100; // spent most of it since
  s.at(ann, l.door.x, l.door.z);
  ann.p.cash = l.price - 1100 - 1; // one short
  ann.send({ t: "home_buy", listing: l.id });
  assert.equal(s.homes.home(l.id), undefined);
  assert.deepEqual([ann.p.cash, ben.p.cash, cat.p.cash], [l.price - 1101, 1000, 100]);
  ann.p.cash = l.price - 1100;
  ann.send({ t: "home_buy", listing: l.id });
  assert.equal(s.homes.home(l.id)?.name, "Ann");
  assert.deepEqual([ann.p.cash, ben.p.cash, cat.p.cash], [0, 0, 0]);
  // pledges are used up: Ben's pledge doesn't hang about for the next house
  ben.p.cash = 500;
  assert.equal(s.homes.pledged(l.id), 0);
});

/** Ann owns the cheapest house and is standing inside it. */
function owner() {
  const s = setup(), ann = s.join("Ann", "a"), ben = s.join("Ben", "b");
  const l = cheapest("house");
  s.at(ann, l.door.x, l.door.z);
  ann.p.cash = l.price;
  ann.send({ t: "home_buy", listing: l.id });
  ann.send({ t: "enter", building: l.building });
  return { ...s, ann, ben, l };
}

test("an owned home is the crew's safe spot: walking in hides you from the police, and nobody's robbed or trespassing", () => {
  const s = owner();
  assert.deepEqual(s.hidden, [s.ann.id]);
  s.at(s.ben, s.l.door.x, s.l.door.z);
  s.advance(12 * 60_000); // night
  s.ben.send({ t: "enter", building: s.l.building });
  assert.deepEqual(s.hidden, [s.ann.id, s.ben.id]);
  assert.deepEqual(s.crimes, []);
});

test("stash: anyone in the crew puts cash and items in, only the owner takes them out, and dying doesn't touch it", () => {
  const s = owner();
  const inv = s.mod<{ add(pid: string, id: string, n: number): number; count(pid: string, id: string): number }>("inventory");
  s.ann.p.cash = 500;
  s.ann.send({ t: "home_stash", listing: s.l.id, cash: 400 });
  assert.equal(s.homes.home(s.l.id)?.stash, 400);
  assert.equal(s.ann.p.cash, 100);
  s.ann.send({ t: "home_stash", listing: s.l.id, cash: 1000 }); // more than she has
  assert.equal(s.homes.home(s.l.id)?.stash, 400);
  s.mod<{ wasted(pid: string): void }>("economy").wasted(s.ann.id);
  assert.equal(s.homes.home(s.l.id)?.stash, 400);
  // Ben, outside: can't reach the stash; inside: can add, can't take
  s.ben.p.cash = 50;
  s.ben.send({ t: "home_stash", listing: s.l.id, cash: 50 });
  assert.equal(s.homes.home(s.l.id)?.stash, 400);
  s.at(s.ben, s.l.door.x, s.l.door.z);
  s.ben.send({ t: "enter", building: s.l.building });
  s.ben.send({ t: "home_stash", listing: s.l.id, cash: 50 });
  s.ben.send({ t: "home_stash", listing: s.l.id, cash: -450 });
  assert.equal(s.homes.home(s.l.id)?.stash, 450);
  assert.equal(s.ben.p.cash, 0);
  const before = s.ann.p.cash;
  s.ann.send({ t: "home_stash", listing: s.l.id, cash: -450 });
  assert.equal(s.homes.home(s.l.id)?.stash, 0);
  assert.equal(s.ann.p.cash, before + 450);
  // items: the stack in your hands goes in; taking it back puts it in your pockets
  inv.add(s.ann.id, "burger", 3);
  s.ann.send({ t: "inv_select", slot: 0 });
  s.ann.send({ t: "home_stash", listing: s.l.id, put: true });
  assert.equal(inv.count(s.ann.id, "burger"), 0);
  assert.deepEqual(s.homes.home(s.l.id)?.items.map((i) => [i.id, i.n]), [["burger", 3]]);
  s.ben.send({ t: "home_stash", listing: s.l.id, take: 0 });
  assert.equal(s.homes.home(s.l.id)?.items.length, 1);
  s.ann.send({ t: "home_stash", listing: s.l.id, take: 0 });
  assert.equal(inv.count(s.ann.id, "burger"), 3);
  assert.equal(s.homes.home(s.l.id)?.items.length, 0);
});

test("house locks (Z20, GTA Online): the owner sets Just me / Crew / Everyone; the host refuses others at the door; saved with the run", () => {
  const s = owner(), cal = s.join("Cal", "c");
  for (const w of [s.ben, cal]) s.at(w, s.l.door.x, s.l.door.z);
  const inside = (w: { id: string }) => (s.mod<{ buildingOf(id: string): number }>("interiors")).buildingOf(w.id) === s.l.building;
  assert.equal(s.homes.home(s.l.id)?.lock, undefined, "Crew by default");
  s.ben.send({ t: "home_lock", listing: s.l.id, lock: "me" });
  assert.match(s.errors(s.ben.id).at(-1)!, /Only Ann/);
  s.ann.send({ t: "home_lock", listing: s.l.id, lock: "nobody" as "me" });
  assert.equal(s.homes.home(s.l.id)?.lock, undefined, "junk lock ignored");
  s.ann.send({ t: "home_lock", listing: s.l.id, lock: "me" });
  assert.equal(s.homes.home(s.l.id)?.lock, "me");
  for (const w of [s.ben, cal]) {
    w.send({ t: "enter", building: s.l.building });
    assert.match(s.errors(w.id).at(-1)!, /Locked\. Ann keeps .* to themselves/);
    assert.equal(inside(w), false);
  }
  const saved = JSON.parse(JSON.stringify(s.homes.saveRun()));
  const t = setup();
  t.homes.restoreRun(saved);
  assert.equal(t.homes.home(s.l.id)?.lock, "me", "saved with the run");
  t.homes.restoreRun({ owned: { [s.l.id]: { ...saved.owned[s.l.id], lock: "open sesame" } } });
  assert.equal(t.homes.home(s.l.id)?.lock, undefined, "junk lock in a save falls back to Crew");
  for (const lock of ["crew", "all"] as const) {
    s.ann.send({ t: "home_lock", listing: s.l.id, lock });
    for (const w of [s.ben, cal]) {
      s.at(w, s.l.door.x, s.l.door.z);
      w.send({ t: "enter", building: s.l.building });
      assert.equal(inside(w), true, `${lock}: crewmates walk in`);
      w.send({ t: "exit" });
    }
  }
});

test("ownership is saved and restored (junk in the save is ignored), and the owner is known again by their player key", () => {
  const s = owner();
  s.ann.p.cash = 300;
  s.ann.send({ t: "home_stash", listing: s.l.id, cash: 300 });
  const saved = JSON.parse(JSON.stringify(s.homes.saveRun()));
  const t = setup();
  t.homes.restoreRun({ owned: { nope: { owner: "x", name: "Z" }, [cheapest("flat").id]: { owner: 5 }, ...saved.owned } });
  assert.equal(t.homes.home(cheapest("flat").id), undefined);
  assert.equal(t.homes.home(s.l.id)?.name, "Ann");
  assert.equal(t.homes.home(s.l.id)?.stash, 300);
  const junk = setup();
  junk.homes.restoreRun({ owned: { [s.l.id]: { owner: "k", name: "Q", stash: -5, items: [{ id: "nope", n: 1 }, { id: "burger", n: 2.5 }], garage: [{ model: "tank9" }], furn: "x" } } });
  assert.deepEqual(junk.homes.home(s.l.id), { owner: "k", name: "Q", stash: 0, items: [], garage: [], furn: [] });
  const ann = t.join("Ann", "a");
  t.at(ann, s.l.door.x, s.l.door.z);
  ann.send({ t: "enter", building: s.l.building });
  ann.send({ t: "home_stash", listing: s.l.id, cash: -300 });
  assert.equal(ann.p.cash >= 300, true);
  assert.equal(t.homes.home(s.l.id)?.stash, 0);
});

type Cars = { spawn(m: string, c: string, x: number, z: number, ry: number, o: string, d: string | null): { id: string } | null; get(id: string): { id: string; x: number; z: number } | undefined; despawn(id: string): void };

test("garage: two cars go in from the street outside, come out there, and a lost one is back in the garage", () => {
  const s = owner(), g = s.l.garage, cars = s.mod<Cars>("cars");
  s.ann.send({ t: "exit" });
  s.at(s.ann, g.x + 2, g.z);
  const park = (m: string) => cars.spawn(m, "#ffffff", g.x, g.z, g.ry, "world", null)!;
  const store = (id: string) => s.ann.send({ t: "home_garage", listing: s.l.id, store: id });
  const slots = () => s.homes.home(s.l.id)!.garage.map((k) => [k.model, k.out !== null]);
  const a = park("sedan"), b = park("taxi"), c = park("van");
  s.at(s.ann, g.x + 40, g.z);
  store(a.id);
  assert.deepEqual(slots(), [], "too far away");
  s.at(s.ann, g.x + 2, g.z);
  store(a.id); store(b.id); store(c.id);
  assert.deepEqual(slots(), [["sedan", false], ["taxi", false]]);
  assert.equal(cars.get(a.id), undefined);
  assert.ok(cars.get(c.id), "a third car stays out: the garage holds two");
  cars.despawn(c.id);
  store("rv");
  assert.equal(slots().length, 2);
  s.ann.send({ t: "home_garage", listing: s.l.id, take: 0 });
  const out = s.homes.home(s.l.id)!.garage[0].out!;
  const car = cars.get(out)!;
  assert.ok(Math.hypot(car.x - g.x, car.z - g.z) < 3);
  s.ann.send({ t: "home_garage", listing: s.l.id, take: 0 });
  assert.equal([...s.homes.home(s.l.id)!.garage].filter((k) => k.out).length, 1, "already out");
  // written off: it's back in the garage (it respawns there)
  cars.despawn(out);
  s.advance(1500);
  assert.deepEqual(slots(), [["sedan", false], ["taxi", false]]);
  // parking it back in fills its own slot again
  s.ann.send({ t: "home_garage", listing: s.l.id, take: 1 });
  store(s.homes.home(s.l.id)!.garage[1].out!);
  assert.deepEqual(slots(), [["sedan", false], ["taxi", false]]);
});

test("sleep: someone in bed at a crew home asks, everyone agrees, and it's 07:00 with everyone patched up", () => {
  const s = owner();
  const clock = s.mod<{ clock: { epoch: number; dayMs: number } }>("clock");
  const hour = () => { const t = (s.now() - clock.clock.epoch) / clock.clock.dayMs; return Math.floor((t - Math.floor(t)) * 24); };
  const combat = s.mod<{ f: Map<string, { hp: number }> }>("combat");
  combat.f.get(s.ben.id)!.hp = 40;
  s.advance(clock.clock.dayMs / 4); // 14:00
  s.ben.send({ t: "home_sleep", on: true });
  assert.deepEqual(s.room.fullState().homes?.sleep, [], "nobody's in bed");
  s.ann.send({ t: "home_sleep", on: true });
  assert.deepEqual(s.room.fullState().homes?.sleep, ["Ann"]);
  assert.equal(hour(), 14);
  s.advance(91_000);
  assert.deepEqual(s.room.fullState().homes?.sleep, [], "the vote lapsed");
  s.ann.send({ t: "home_sleep", on: true });
  s.ben.send({ t: "home_sleep", on: true });
  assert.equal(hour(), 7);
  assert.deepEqual(s.room.fullState().homes?.sleep, []);
  assert.equal(combat.f.get(s.ben.id)!.hp, 100);
  assert.ok(s.sent.some(({ msg }) => msg.t === "home" && msg.ev === "morning"));
});

test("furniture: the owner buys pieces from the catalogue and places them where they fit; a removed piece refunds half", () => {
  const s = owner(), it = interiorFor(s.l.building), b = it.bounds;
  let spot: { x: number; z: number } | null = null;
  for (let x = Math.ceil(b.minX) + 1; x < b.maxX - 1 && !spot; x += 0.5) for (let z = Math.ceil(b.minZ) + 1; z < b.maxZ - 1 && !spot; z += 0.5) if (canPlace(it, [], { kind: "armchair", x, z, q: 2 })) spot = { x, z };
  const put = (who: { send(m: ClientMsg): void }, x = spot!.x, z = spot!.z) => who.send({ t: "home_furn", listing: s.l.id, kind: "armchair", x, z, q: 2 });
  s.ann.p.cash = 100;
  put(s.ann);
  assert.equal(s.homes.home(s.l.id)!.furn.length, 0, "can't afford it");
  s.ann.p.cash = 1000;
  put(s.ann);
  assert.deepEqual(s.homes.home(s.l.id)!.furn, [{ kind: "armchair", ...spot!, q: 2 }]);
  assert.equal(s.ann.p.cash, 820);
  put(s.ann);
  put(s.ann, b.maxX + 5);
  assert.equal(s.homes.home(s.l.id)!.furn.length, 1, "no overlap, nothing outside");
  s.at(s.ben, s.l.door.x, s.l.door.z);
  s.ben.send({ t: "enter", building: s.l.building });
  s.ben.p.cash = 1000;
  s.ben.send({ t: "home_furn", listing: s.l.id, remove: 0 });
  assert.equal(s.homes.home(s.l.id)!.furn.length, 1, "only the owner rearranges");
  s.ann.send({ t: "home_furn", listing: s.l.id, remove: 0 });
  assert.equal(s.homes.home(s.l.id)!.furn.length, 0);
  assert.equal(s.ann.p.cash, 910);
  // saved furniture that no longer fits (a new layout) is dropped on restore
  put(s.ann);
  const saved = JSON.parse(JSON.stringify(s.homes.saveRun()));
  saved.owned[s.l.id].furn.push({ kind: "armchair", ...spot!, q: 2 }, { kind: "throne", x: 0, z: 0, q: 0 });
  const t = setup();
  t.homes.restoreRun(saved);
  assert.equal(t.homes.home(s.l.id)!.furn.length, 1);
});

test("the brewing corner of an owned home brews like the Rover; every home spot is the nearest one to where you stand", async () => {
  const s = owner(), it = interiorFor(s.l.building), sp = homeSpots(it);
  s.at(s.ann, sp.brew.at.x, sp.brew.at.z);
  s.ann.send({ t: "potion_brew", base: "fizz", mix: [], name: "Test", q: 0 } as ClientMsg);
  assert.ok(!s.errors(s.ann.id).some((e) => /brew station/.test(e)), s.errors(s.ann.id).join());
  for (const l of LISTINGS) {
    const h = homeSpots(interiorFor(l.building));
    for (const [k, v] of Object.entries(h)) for (const [k2, v2] of Object.entries(h)) if (k !== k2) assert.ok(Math.hypot(v.at.x - v2.at.x, v.at.z - v2.at.z) > 0.3, `${l.id} ${k}/${k2} stand on the same spot`);
  }
});

test("the agency's staff is the agent: no second worker stands at the desk and steals 'Talk to'", () => {
  const s = setup(), ann = s.join("Ann", "a");
  const it = interiorFor(AGENCY_BUILDING), door = DOORS[AGENCY_BUILDING]!;
  s.at(ann, door.x, door.z);
  ann.send({ t: "enter", building: AGENCY_BUILDING } as ClientMsg);
  s.advance(1000);
  const npcs = s.mod<{ npcs: Map<string, { name: string; x: number; z: number }> }>("npcs").npcs;
  for (const w of it.spawns.filter((sp) => sp.role === "worker")) {
    const there = [...npcs.values()].filter((n) => Math.hypot(n.x - w.x, n.z - w.z) < 0.5);
    assert.deepEqual(there.map((n) => n.name), [], "the desk spawn is left to the estate agent");
  }
  assert.ok([...npcs.values()].some((n) => n.name === "Penny Lane"), "the agent is in");
});

test("a reload or a new host puts you outside your home, else where you last stood outdoors, else at the camp", () => {
  const s = owner(); // Ann owns s.l and is inside it
  s.at(s.ben, RV_SPOT.x + 60, RV_SPOT.z + 20);
  const saved = JSON.parse(JSON.stringify(s.room.save()));
  const t = setup();
  t.room.restoreRun({ ...saved, economy: { ...saved.economy, phase: "playing" } });
  const ann = t.join("Ann", "a"), ben = t.join("Ben", "b"), cat = t.join("Cat", "c");
  assert.ok(Math.hypot(ann.p.x - s.l.door.x, ann.p.z - s.l.door.z) < 4, "Ann at her front door");
  assert.deepEqual([ben.p.x, ben.p.z], [RV_SPOT.x + 60, RV_SPOT.z + 20]);
  // CO1: Cat has no saved spot and nobody is at the camp (Ben is 63 m off it): she lands beside the host instead
  assert.ok(Math.hypot(cat.p.x - ann.p.x, cat.p.z - ann.p.z) < 3, "Cat with the crew");
  // junk in the save is ignored
  const j = setup();
  j.room.restoreRun({ economy: { phase: "playing" }, homes: { where: { x: ["a", 1], y: [1e9, 0] } } });
  assert.ok(Math.hypot(j.join("Dan", "d").p.x - RV_SPOT.x, 0) < 30);
});

test("walking far sends a fresh state now and then, so the crew's copy of the run knows where you are", () => {
  const s = setup();
  s.room.restoreRun({ economy: { phase: "playing" } });
  const ann = s.join("Ann", "a");
  s.advance(16_000);
  s.at(ann, RV_SPOT.x + 200, RV_SPOT.z);
  s.sent.length = 0;
  s.advance(16_000);
  const st = s.sent.filter((m) => m.msg.t === "state").map((m) => (m.msg as { state: { saved?: { homes?: { where: Record<string, number[]> } } } }).state.saved?.homes?.where);
  assert.ok(st.some((w) => w && Object.values(w).some((v) => v[0] === RV_SPOT.x + 200)));
});

test("AC1 stash: the potion stack in your hand goes in, not a junk stack of the same item from the back of the bag", () => {
  const s = owner();
  const inv = s.mod<{ add(pid: string, id: string, n: number, data?: Record<string, unknown>): number; count(pid: string, id: string): number }>("inventory");
  const bag = (inv as unknown as { bags: Map<string, { slots: ({ id: string; n: number; data?: { name?: string } } | null)[] }> }).bags.get(s.ann.id)!;
  inv.add(s.ann.id, "potion", 2, { name: "Junk", value: 5 });
  inv.add(s.ann.id, "potion", 2, { name: "Gold", value: 200 });
  s.ann.send({ t: "inv_move", from: bag.slots.findIndex((x) => x?.data?.name === "Gold"), to: 0 });
  s.ann.send({ t: "inv_select", slot: 0 });
  s.ann.send({ t: "home_stash", listing: s.l.id, put: true });
  assert.deepEqual(s.homes.home(s.l.id)?.items.map((i) => [i.data?.name, i.n]), [["Gold", 2]]);
  assert.deepEqual(bag.slots.filter((x) => x?.id === "potion").map((x) => [x!.data?.name, x!.n]), [["Junk", 2]], "the junk stays in the bag");
});
