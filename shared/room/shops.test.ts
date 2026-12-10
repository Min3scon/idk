import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { DOORS, interiorFor } from "../interiors";
import { PLACES, TOWN_BUILDINGS } from "../town";
import type { RoomModule } from "./module";
import type { NpcsModule } from "./npcs";
import type { InventoryModule } from "./inventory";
import type { ClockModule } from "./clock";

/** mulberry32: a fixed but varied stream (a constant rng loops forever in some spawn searches). */
const seeded = (a: number) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const shop = (kind: string) => { const p = PLACES.find((q) => q.kind === kind)!; return TOWN_BUILDINGS.findIndex((b) => b.x === p.x && b.z === p.z); };

function setup(kind: string, o: { rng?: () => number } = {}) {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  const crimes: { kind: string; by: string }[] = [], alarms: { kind: string; by: string }[] = [];
  const wanted = { name: "wanted", crime: (c: { kind: string; by: string }) => void crimes.push(c), alarm: (c: { kind: string; by: string }) => void alarms.push(c) } as RoomModule;
  const room = new Room({ code: "ABCD", now: () => t, rng: o.rng ?? seeded(7), send: (to, msg) => sent.push({ to, msg }), modules: [wanted] });
  const mods = (room as unknown as { modules: RoomModule[] }).modules, mod = <T,>(n: string) => mods.find((m) => m.name === n) as T;
  const players = (room as unknown as { players: Map<string, { x: number; z: number; cash: number; look: Look }> }).players;
  const a = room.join("s1", { t: "join", room: "ABCD", name: "Ann", look, level: 1, key: "ka" })!;
  const me = players.get(a)!;
  const b = shop(kind), it = interiorFor(b), till = it.spawns.find((s) => s.role === "clerk")!;
  Object.assign(me, { x: DOORS[b]!.x, z: DOORS[b]!.z, cash: 5000 });
  room.handle(a, { t: "enter", building: b });
  const counter = () => Object.assign(me, { x: till.x + Math.sin(till.ry) * 1.8, z: till.z + Math.cos(till.ry) * 1.8 });
  counter();
  const npcs = mod<NpcsModule>("npcs"), inv = mod<InventoryModule>("inventory");
  return {
    room, me, a, b, it, till, sent, crimes, alarms, inv, counter,
    send: (m: ClientMsg) => room.handle(a, m),
    clerk: () => [...npcs.all()].find((n) => n.kind === "clerk" && Math.hypot(n.x - till.x, n.z - till.z) < 2)!,
    ev: (e: string) => sent.filter(({ msg }) => msg.t === "shop" && msg.ev === e).map(({ msg }) => msg as Record<string, unknown>),
    errors: () => sent.filter(({ msg }) => msg.t === "error").map(({ msg }) => (msg as { msg: string }).msg),
    advance: (ms: number, every = 0, m?: ClientMsg) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); if (m && every && k % every === 0) room.handle(a, m); } },
    nextDay: () => { t += mod<ClockModule>("clock").clock.dayMs; room.tick(); },
  };
}

test("buying a pistol at the gun shop: at the counter, with the cash, it lands in your bag", () => {
  const s = setup("gun");
  assert.ok(s.clerk(), "the gun shop has a clerk by day");
  s.me.x += 6; // too far from the counter
  s.send({ t: "shop_buy", ware: "pistol" });
  assert.equal(s.inv.count(s.a, "pistol"), 0);
  s.counter();
  s.send({ t: "shop_buy", ware: "burger" }); // not sold here
  s.send({ t: "shop_buy", ware: "pistol" });
  assert.equal(s.inv.count(s.a, "pistol"), 1);
  assert.equal(s.me.cash, 5000 - 400);
  assert.equal(s.ev("bought").length, 1);
  s.me.cash = 10;
  s.send({ t: "shop_buy", ware: "ammo_light" });
  assert.equal(s.inv.count(s.a, "ammo_light"), 0, "too broke for ammo");
  assert.equal(s.me.cash, 10);
  assert.equal(s.errors().length, 3);
});
