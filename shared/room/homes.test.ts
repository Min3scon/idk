import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { AGENCY_BUILDING, LISTINGS, type Listing } from "../homes";
import { DOORS } from "../interiors";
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
