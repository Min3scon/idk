// Host NPC lives + traffic in a real Room (ticket N2): the crowd and traffic are shared by everyone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { LIFE_R, PEDS_PER_PLAYER, type LifeModule } from "./life";
import { lane, sMax } from "../npc/traffic";
import { TRAFFIC_PER_PLAYER, TRAFFIC_R, type TrafficModule } from "./traffic";
import type { NpcsModule } from "./npcs";
import type { CombatModule } from "./combat";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "ABCD", name, look, level: 1, key });

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 1;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const room = new Room({ code: "ABCD", now: () => t, rng, send: (to, msg) => sent.push({ to, msg }) });
  const mods = (room as unknown as { modules: { name: string }[] }).modules;
  const mod = <T>(n: string) => mods.find((m) => m.name === n) as T;
  const players = (room as unknown as { players: Map<string, { x: number; z: number; inCar: string | null }> }).players;
  const a = room.join("s1", join("Ann", "ka"))!;
  Object.assign(players.get(a)!, { x: 300, z: 300 });
  room.handle(a, { t: "start" }); // the run has started (no car seats in the lobby)
  return {
    room, sent, players, a, npcs: mod<NpcsModule>("npcs"), life: mod<LifeModule>("life"), traffic: mod<TrafficModule>("traffic"),
    advance: (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } },
    now: () => t,
  };
}
const near = (o: { x: number; z: number }, p: { x: number; z: number }, r: number) => Math.hypot(o.x - p.x, o.z - p.z) < r;

test("the host fills the streets around a player with people who have jobs and uniforms, and clears them when you leave", () => {
  const s = setup();
  s.advance(12_000);
  const me = s.players.get(s.a)!, people = [...s.life.ambient].map((id) => s.npcs.get(id)!);
  assert.ok(people.length >= 8 && people.length <= PEDS_PER_PLAYER + 2, `got ${people.length}`); // + a chatting group's extra
  assert.ok(people.every((n) => n.person && n.look.top && near(n, me, LIFE_R + 30)), "everyone is a dressed person near the player");
  assert.ok(new Set(people.map((n) => n.person!.job)).size >= 3, "a mix of jobs");
  Object.assign(me, { x: -600, z: -600 });
  s.advance(3000);
  assert.ok([...s.life.ambient].every((id) => near(s.npcs.get(id)!, me, LIFE_R + 30)), "the old street was cleared");
});

test("two players standing together share one crowd and one lot of traffic", () => {
  const s = setup();
  const b = s.room.join("s2", join("Ben", "kb"))!;
  Object.assign(s.players.get(b)!, { x: 300.5, z: 300 });
  s.advance(15_000);
  assert.ok(s.life.ambient.size <= PEDS_PER_PLAYER + 3, `crowd ${s.life.ambient.size}`);
  assert.ok(s.traffic.count() <= TRAFFIC_PER_PLAYER + 2, `cars ${s.traffic.count()}`);
  const snapA = s.sent.filter((m) => m.to === s.a && m.msg.t === "snap").at(-1)!.msg as Extract<ServerMsg, { t: "snap" }>;
  const snapB = s.sent.filter((m) => m.to === b && m.msg.t === "snap").at(-1)!.msg as Extract<ServerMsg, { t: "snap" }>;
  const ids = (f?: number[]) => (f ?? []).filter((_, i) => i % 6 === 0).sort().join();
  assert.ok(snapA.traffic && snapA.traffic.length >= 6, "traffic in the snapshot, 6 numbers a car");
  assert.equal(ids(snapA.traffic), ids(snapB.traffic), "both see the same cars");
});

test("traffic stays near players, drives the lanes and honks at someone standing in front of it", () => {
  const s = setup();
  s.advance(10_000);
  const me = s.players.get(s.a)!;
  assert.ok(s.traffic.count() > 0);
  for (const c of s.traffic.all()) assert.ok(near(c, me, TRAFFIC_R + 50), "kept within 150 m (checked once a second)");
  // the car with the most road ahead of it (one waiting at a red light rightly doesn't honk)
  const left = (t: { turning: boolean; edge: number; dir: number; s: number }) => (t.turning ? 0 : sMax(s.traffic.g, t.edge, t.dir) - t.s);
  const c = [...s.traffic.all()].sort((p, q) => left(q) - left(p))[0];
  Object.assign(me, { x: c.x + c.fx * 9, z: c.z + c.fz * 9 }); // step into its lane
  s.advance(4000);
  assert.ok(s.sent.some((m) => m.to === s.a && m.msg.t === "traffic" && m.msg.ev === "honk" && m.msg.id === c.id), "honked at me");
});

test("Z15: four players standing still in the lanes for 90 s: cars stop, honk and go round, nobody is run over (Q5 #9)", () => {
  const s = setup();
  const combat = (s.room as unknown as { modules: { name: string }[] }).modules.find((m) => m.name === "combat") as CombatModule;
  const real = combat.damage.bind(combat);
  let hits = 0;
  combat.damage = ((...a: Parameters<CombatModule["damage"]>) => { hits++; return real(...a); }) as CombatModule["damage"];
  const g = s.traffic.g, mid = (e: number) => ({ x: (g.nodes[g.edges[e].a].x + g.nodes[g.edges[e].b].x) / 2, z: (g.nodes[g.edges[e].a].z + g.nodes[g.edges[e].b].z) / 2 });
  const e = g.edges.map((_, i) => i).filter((i) => g.edges[i].len > 60).sort((p, q) => Math.hypot(mid(p).x - 300, mid(p).z - 300) - Math.hypot(mid(q).x - 300, mid(q).z - 300))[0];
  const ids = [s.a, s.room.join("s2", join("Ben", "kb"))!, s.room.join("s3", join("Cat", "kc"))!, s.room.join("s4", join("Dan", "kd"))!];
  const at = [[0, 0.5], [1, 0.5], [0, 0.75], [1, 0.25]] as const; // both lanes, two spots each
  ids.forEach((id, i) => { const L = lane(g, e, at[i][0], g.edges[e].len * at[i][1]); Object.assign(s.players.get(id)!, { x: L.x, z: L.z }); });
  s.advance(90_000);
  assert.equal(hits, 0, "nobody standing still got hit");
  assert.ok(s.sent.some((m) => m.msg.t === "traffic" && m.msg.ev === "honk"), "they honked");
});

test("carjacking a traffic car pulls out its real driver, who reacts and remembers you", () => {
  const s = setup();
  s.advance(10_000);
  const c = [...s.traffic.all()][0], me = s.players.get(s.a)!;
  Object.assign(me, { x: c.x + 1.5, z: c.z });
  s.room.handle(s.a, { t: "car_promote", local: 3, model: "sedan", color: "#000000", x: 0, z: 0, ry: 0, speed: 0, occupied: true, locked: false, tid: c.id });
  assert.equal(s.traffic.get(c.id), undefined, "gone from traffic");
  assert.ok(s.sent.some((m) => m.to === s.a && m.msg.t === "car_promoted"), "it's a networked car now");
  assert.ok(me.inCar, "I'm in it");
  const driver = [...s.npcs.all()].find((n) => n.name === c.driver.name && n.mem?.[s.a] === "jacked");
  assert.ok(driver && driver.person === c.driver.person, "the same person who was driving");
  assert.ok(["fight", "cower", "film"].includes(driver.mood), `reacts: ${driver.mood}`);
});

test("talking to someone: they stop, face you and answer; after you hit them they remember", () => {
  const s = setup();
  s.advance(8000);
  const me = s.players.get(s.a)!, n = s.npcs.get([...s.life.ambient][0])!;
  Object.assign(me, { x: n.x + 1, z: n.z });
  s.room.handle(s.a, { t: "npc_talk", id: n.id });
  const says = () => s.sent.filter((m) => m.msg.t === "npc" && m.msg.ev === "say" && m.msg.id === n.id).map((m) => (m.msg as { text: string }).text);
  assert.equal(says().length, 1);
  assert.equal(n.mem?.[s.a], "talked");
  s.npcs.damage(n.id, 10, s.a, "punch", { x: 1, z: 0 });
  assert.equal(n.mem?.[s.a], "hurt");
});

test("a player's car crashing into host traffic knocks that car (drivers only, nearby only); traffic is saved", () => {
  const s = setup();
  s.advance(12_000);
  const me = s.players.get(s.a)!, c = [...s.traffic.all()][0];
  Object.assign(me, { x: c.x + 3, z: c.z });
  s.room.handle(s.a, { t: "traffic_knock", id: c.id, vx: 50, vz: 0 });
  assert.equal(c.knockUntil, 0, "on foot: ignored");
  me.inCar = "c1";
  s.room.handle(s.a, { t: "traffic_knock", id: c.id, vx: 50, vz: 0 });
  assert.ok(c.knockUntil > 0 && Math.hypot(c.kvx, c.kvz) <= 12 + c.vmax, "knocked, shove capped");
  const saved = s.traffic.saveRun();
  const fresh = setup();
  fresh.traffic.restoreRun(saved);
  fresh.traffic.restoreRun({ cars: [99999, 0, 5, 0, "#fff", 9, 0, 7, 5, 0, "#fff", 9] }); // bad edge / dir dropped
  assert.ok(fresh.traffic.count() >= s.traffic.count(), `restored ${fresh.traffic.count()} of ${s.traffic.count()}`);
});

test("talking while you're downed: they notice; talk again and they don't repeat themselves", async () => {
  const { LINES, fill } = await import("../npc/talk");
  const s = setup();
  s.advance(8000);
  const me = s.players.get(s.a)! as unknown as Parameters<CombatModule["damage"]>[0], n = s.npcs.get([...s.life.ambient][0])!;
  const combat = (s.room as unknown as { modules: { name: string }[] }).modules.find((m) => m.name === "combat") as CombatModule;
  combat.damage(me, 999, null, "fists");
  assert.ok(combat.isDowned(s.a));
  const says = () => s.sent.filter((m) => m.msg.t === "npc" && m.msg.ev === "say").map((m) => (m.msg as { text: string }).text);
  const downed = new Set([...LINES.ctx.downed, ...LINES.ctx.downedRude, ...LINES.ctx.downedMedic].map((t) => fill(t, { hour: 12, name: "Ann" })));
  for (let i = 0; i < 4; i++) {
    Object.assign(me, { x: n.x + 1, z: n.z });
    s.room.handle(s.a, { t: "npc_talk", id: n.id });
    s.advance(1300);
  }
  const heard = says();
  assert.equal(heard.length, 4);
  assert.ok(heard.every((l) => downed.has(l)), heard.join(" | "));
  assert.equal(new Set(heard).size, 4, "no repeats");
});

test("Z24: a hard knock dents a traffic car on the side it was hit; the snapshot flags carry it", async () => {
  const { carFlags } = await import("../npc/traffic");
  const s = setup();
  s.advance(12_000);
  const me = s.players.get(s.a)!, c = [...s.traffic.all()][0];
  Object.assign(me, { x: c.x + 3, z: c.z, inCar: "c1" });
  s.room.handle(s.a, { t: "traffic_knock", id: c.id, vx: c.fx * 1, vz: c.fz * 1 });
  assert.equal(c.dent, 0, "a nudge leaves no mark");
  s.room.handle(s.a, { t: "traffic_knock", id: c.id, vx: c.fx * 10, vz: c.fz * 10 }); // rear-ended: shoved forward
  assert.ok(c.dent > 0.5 && c.dentSide === 1, `tail dent ${c.dent} side ${c.dentSide}`);
  const f = carFlags(c);
  assert.deepEqual([(f >> 3) & 3, (f >> 5) & 3], [Math.round(c.dent * 3), 1]);
});
