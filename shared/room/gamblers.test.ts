import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg, Table } from "../protocol";
import type { RoomApi, RoomModule } from "./module";
import { SPAWN, TABLES, tableMax } from "../layout";
import type { StoryModule } from "./story";
import type { TablesModule } from "./tables";
import { WANT } from "./gamblers";
import { seated } from "../tables/gamblers";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };

function setup(players = 1) {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let api!: RoomApi;
  const spy: RoomModule = { name: "spy", init: (a) => { api = a; } };
  let seed = 11;
  const room = new Room({ code: "ABCD", now: () => t, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }), modules: [spy] });
  const ps = (room as unknown as { players: Map<string, { x: number; z: number; cash: number; seat: unknown }> }).players;
  const ids: string[] = [];
  for (let i = 0; i < players; i++) ids.push(room.join(`s${i}`, { t: "join", room: "ABCD", name: `P${i}`, look, level: 1, key: `k${i}`, pkey: `pk${i}` })!);
  for (const id of ids) Object.assign(ps.get(id)!, { x: SPAWN.x, z: SPAWN.z });
  for (const id of ids.slice(1)) room.handle(id, { t: "ready", on: true });
  room.handle(ids[0], { t: "start" });
  room.nextEventAt = Number.MAX_SAFE_INTEGER;
  const tables = () => api.mod<TablesModule>("tables");
  return {
    room, sent, ids, tables,
    p: (id: string) => ps.get(id)!,
    story: () => api.mod<StoryModule>("story"),
    advance: (ms: number) => { for (let k = 0; k < ms; k += 50) { t += 50; room.tick(); } },
    table: (id: string) => room.fullState().tables.find((x) => x.id === id)! as Table,
    npcsAt: (id: string) => tables().gamblers.list().filter((g) => g.sat && g.table === id),
    send: (id: string, m: ClientMsg) => room.handle(id, m),
  };
}

test("the casino fills with NPC gamblers who bet from their own bankroll within the table max", () => {
  const s = setup(1);
  s.advance(2000);
  const all = s.tables().gamblers.list();
  const sat = all.filter((g) => g.sat);
  assert.ok(sat.length >= 10, `seated ${sat.length}`);
  assert.equal(all.filter((g) => g.role === "watcher").length, 3);
  assert.equal(all.filter((g) => g.role === "waiter").length, 2);
  for (const g of sat) assert.equal(s.table(g.table!).npcs?.[g.id], g.name);
  const unique = () => { const names = s.tables().gamblers.list().map((g) => g.name); assert.equal(new Set(names).size, names.length, `one name each (Q4 #17): ${names}`); };
  unique();
  const cash = s.p(s.ids[0]).cash;
  const stakes: [number, string][] = [];
  for (const x of s.sent) if (x.msg.t === "table") for (const b of (x.msg.table as { bets?: { amount: number }[] }).bets ?? []) stakes.push([b.amount, x.msg.table.id]);
  s.advance(60_000);
  for (const x of s.sent) if (x.msg.t === "table") {
    const tb = x.msg.table;
    if (tb.kind === "blackjack") for (const seat of tb.seats) if (seat.bet) stakes.push([seat.doubled ? seat.bet / 2 : seat.bet, tb.id]);
    if (tb.kind === "roulette" || tb.kind === "horses") for (const b of tb.bets) stakes.push([b.amount, tb.id]);
    if (tb.kind === "poker") for (const seat of tb.seats) if (seat.ante) stakes.push([seat.ante, tb.id]);
  }
  assert.ok(stakes.length > 10, `bets ${stakes.length}`);
  unique();
  assert.ok(stakes.every(([a, id]) => a >= 10 && a <= tableMax(id)), `table max: ${stakes.filter(([a, id]) => a > tableMax(id))}`);
  assert.equal(s.p(s.ids[0]).cash, cash, "NPC bets never touch the crew's cash");
  assert.ok(!s.sent.some((x) => x.msg.t === "feed" && s.tables().gamblers.list().some((g) => (x.msg as { text: string }).text.includes(g.name))), "NPC wins stay off the feed");
});

test("NPCs leave a seat free and get up for players: 4 friends at one blackjack table, a slot machine", () => {
  const s = setup(4);
  s.advance(2000);
  const bj = TABLES.find((x) => x.id === "bj-1")!;
  assert.equal(s.npcsAt("bj-1").length, WANT["bj-1"]);
  for (const id of s.ids) Object.assign(s.p(id), { x: bj.x, z: bj.z + 3 });
  s.advance(20_000); // they walk up: the NPCs see them waiting and cash out (a hand in play finishes first)
  for (const id of s.ids) s.send(id, { t: "sit", table: "bj-1" });
  s.advance(500);
  const t = s.table("bj-1");
  for (const id of s.ids) assert.ok(seated(t).includes(id), `${id} seated at ${JSON.stringify(seated(t))}`);
  assert.ok(s.npcsAt("bj-1").length <= 1);
  // a slot machine with an NPC on it: a player walks up and gets it
  const slot = TABLES.find((x) => x.id === "slots-3")!;
  assert.equal(s.npcsAt("slots-3").length, 1);
  s.send(s.ids[0], { t: "stand" });
  Object.assign(s.p(s.ids[0]), { x: slot.seats[0].x, z: slot.seats[0].z });
  s.advance(1000);
  s.send(s.ids[0], { t: "sit", table: "slots-3" });
  assert.deepEqual(seated(s.table("slots-3")), [s.ids[0]]);
});

test("high-limit room: NPCs sit there from chapter 4 and bet at least its minimum", () => {
  const s = setup(1);
  s.story().ch = 5;
  s.advance(2000);
  assert.equal(s.npcsAt("hl-bj").length, 1);
  s.advance(40_000);
  const bets = s.sent.filter((x) => x.msg.t === "table" && x.msg.table.id === "hl-bj").flatMap((x) => (x.msg as { table: Table }).table.kind === "blackjack" ? ((x.msg as { table: { seats: { bet: number }[] } }).table.seats.map((q) => q.bet).filter((b) => b > 0)) : []);
  assert.ok(bets.length > 0 && bets.every((b) => b >= 1000), `hl bets ${[...new Set(bets)]}`);
});

test("the floor empties half a minute after the last player leaves", () => {
  const s = setup(1);
  s.advance(2000);
  assert.ok(s.tables().gamblers.list().length > 10);
  Object.assign(s.p(s.ids[0]), { x: 400, z: -400 });
  s.advance(33_000);
  assert.equal(s.tables().gamblers.list().length, 0);
  for (const id of Object.keys(WANT)) assert.ok(!seated(s.table(id)).length, `${id} still has someone`);
});
