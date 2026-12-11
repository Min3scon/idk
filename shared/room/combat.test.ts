import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { COMBAT_DEBUG, hitBy, type CombatModule } from "./combat";
import { DOWNED_MS, REVIVE_HP, REVIVE_MS, WEAPON } from "../combat/weapons";
import { PLACES } from "../town";
import type { NpcsModule } from "./npcs";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "GUNS", name, look, level: 1, key });
type Shoot = Extract<ClientMsg, { t: "shoot" }>;

/** Two players on Big Wheel Hwy (open street): Ann at x=0, Ben 10 m east. */
function setup() {
  COMBAT_DEBUG.on = true;
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 1;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const room = new Room({ code: "GUNS", now: () => t, rng, send: (to, msg) => sent.push({ to, msg }) });
  const players = (room as unknown as { players: Map<string, { x: number; z: number; cash: number }> }).players;
  const a = room.join("s1", join("Ann", "ka"))!;
  const b = room.join("s2", join("Ben", "kb"))!;
  const put = (id: string, x: number, z: number) => Object.assign(players.get(id)!, { x, z });
  put(a, 0, -512);
  put(b, 10, -512);
  const of = <T extends ServerMsg["t"]>(type: T) => sent.filter(({ msg }) => msg.t === type).map(({ msg }) => msg as Extract<ServerMsg, { t: T }>);
  const advance = (ms: number) => { t += ms; room.tick(); };
  /** Ann fires `weapon` east along the street at Ben (override any field). */
  const shoot = (o: Partial<Shoot> = {}, by = a) => room.handle(by, { t: "shoot", weapon: "pistol", ox: players.get(by)!.x, oy: 1.3, oz: players.get(by)!.z, dx: 1, dy: 0, dz: 0, hit: { kind: "player", id: b, part: "body" }, ...o });
  return { room, a, b, sent, of, advance, shoot, put, players };
}

test("a pistol shot at a player in front lands: shot broadcast, hurt with 25 off, ammo spent", () => {
  const s = setup();
  s.room.handle(s.a, { t: "debug_give", item: "pistol" });
  s.shoot();
  assert.equal(s.of("shot").length, 1);
  const hurt = s.of("hurt");
  assert.equal(hurt.length, 1);
  assert.equal(hurt[0].id, s.b);
  assert.equal(hurt[0].hp, 100 - WEAPON.pistol.damage);
  const ars = s.of("arsenal").filter((m) => m.guns.some((g) => g.id === "pistol")).pop()!;
  assert.equal(ars.guns.find((g) => g.id === "pistol")!.mag, WEAPON.pistol.mag - 1);
});

test("the host rejects impossible shots", () => {
  const s = setup();
  s.shoot();
  assert.equal(s.of("shot").length, 0, "weapon not owned");
  s.room.handle(s.a, { t: "debug_give", item: "pistol" });
  let t = 0;
  const later = () => s.advance(t += 1000);
  later(); s.shoot({ ox: 60 });
  assert.equal(s.of("shot").length, 0, "origin far from the shooter");
  later(); s.shoot({ dx: 0, dz: 1 });
  assert.equal(s.of("hurt").length, 0, "target nowhere near the line of fire");
  later(); s.put(s.b, 70, -512); s.shoot();
  assert.equal(s.of("hurt").length, 0, "out of pistol range");
  // Through Saint Jinx General Hospital with a rifle (range is fine, the building isn't).
  s.room.handle(s.a, { t: "debug_give", item: "rifle" });
  later(); s.put(s.a, 381.5, -110); s.put(s.b, 381.5, -35); s.shoot({ weapon: "rifle", dx: 0, dz: 1 });
  assert.equal(s.of("hurt").length, 0, "through a building");
  s.put(s.a, 0, -512); s.put(s.b, 10, -512);
  s.room.handle(s.a, { t: "inv_select", slot: 0 }); // back to the pistol
  later(); for (let i = 0; i < 6; i++) s.shoot();
  assert.equal(s.of("hurt").length, 3, "fire rate: a burst of 3 is forgiven, the rest are dropped");
});

test("friendly fire off: crew bullets don't hurt", () => {
  const s = setup();
  s.room.handle(s.a, { t: "room_settings", settings: { friendlyFire: false } });
  s.room.handle(s.a, { t: "debug_give", item: "pistol" });
  s.shoot();
  assert.equal(s.of("shot").length, 1, "the shot still flies (tracer on every screen)");
  assert.equal(s.of("hurt").length, 0);
});

/** Ann empties a rifle into Ben until he's downed. */
function down(s: ReturnType<typeof setup>) {
  s.room.handle(s.a, { t: "debug_give", item: "rifle" });
  for (let i = 0; i < 6 && !s.of("hurt").some((h) => h.downedUntil > 0); i++) { s.advance(300); s.shoot({ weapon: "rifle" }); }
  assert.ok(s.of("hurt").some((h) => h.downedUntil > 0), "Ben is downed");
}

test("downed -> a crewmate holds revive next to you -> back up", () => {
  const s = setup();
  down(s);
  s.advance(300); s.shoot({ weapon: "rifle" });
  assert.equal(s.of("hurt").filter((h) => h.id === s.b).length, s.of("hurt").length, "only Ben hurt");
  const n = s.of("hurt").length;
  assert.equal(s.of("hurt").length, n, "no more damage once downed");
  s.put(s.a, 11, -512);
  s.room.handle(s.a, { t: "revive", target: s.b });
  s.advance(REVIVE_MS - 100);
  assert.equal(s.of("revived").length, 0, "not instant");
  s.advance(200);
  const r = s.of("revived");
  assert.equal(r.length, 1);
  assert.equal(r[0].id, s.b);
  assert.equal(r[0].hp, REVIVE_HP);
  s.advance(DOWNED_MS);
  assert.equal(s.of("wasted").length, 0, "revived players don't time out");
});

test("letting go of revive or walking away cancels it", () => {
  const s = setup();
  down(s);
  s.put(s.a, 11, -512);
  s.room.handle(s.a, { t: "revive", target: s.b });
  s.advance(1000);
  s.room.handle(s.a, { t: "revive" });
  s.advance(REVIVE_MS);
  assert.equal(s.of("revived").length, 0);
});

test("downed -> nobody comes -> wasted at the nearest hospital, cash dropped via the economy", () => {
  const s = setup();
  const cash = s.players.get(s.b)!.cash;
  down(s);
  s.advance(DOWNED_MS + 100);
  const w = s.of("wasted");
  assert.equal(w.length, 1);
  assert.equal(w[0].id, s.b);
  const hospitals = PLACES.filter((p) => p.kind === "hospital");
  const nearest = hospitals.reduce((m, p) => (Math.hypot(p.door.x - 10, p.door.z + 512) < Math.hypot(m.door.x - 10, m.door.z + 512) ? p : m));
  assert.deepEqual([w[0].x, w[0].z], [nearest.door.x, nearest.door.z]);
  assert.ok(s.players.get(s.b)!.cash < cash, "lost some cash");
  // Q5 #9: always say why, on the card, the feed and the wallet line
  assert.equal(w[0].why, "Ann's rifle");
  assert.ok(s.of("feed").some((m) => m.text === "Ben got WASTED by Ann's rifle (mostly just embarrassed)"));
  assert.ok(s.sent.some(({ to, msg }) => to === s.b && msg.t === "wallet" && /Wasted by Ann's rifle/.test(msg.reason)));
  assert.deepEqual([hitBy("", "fists", true), hitBy("Dan", "fists", true), hitBy("", "fists", false), hitBy("", "launcher", true)], ["a passing car", "Dan's car", "a punch", "an explosion"]);
  s.put(s.b, 10, -512); s.advance(300); s.shoot({ weapon: "rifle" });
  assert.equal(s.of("hurt").at(-1)!.downedUntil, 0, "full health again: one hit doesn't down");
});

test("a firework launcher blast knocks over everyone nearby", () => {
  const s = setup();
  s.room.handle(s.a, { t: "debug_give", item: "launcher" });
  s.shoot({ weapon: "launcher", hit: undefined, dx: 0.99, dy: -0.13, dz: 0 }); // at the road by Ben's feet
  assert.equal(s.of("boom").length, 1);
  const h = s.of("hurt").find((m) => m.id === s.b)!;
  assert.ok(h && h.blast && h.hp < 100);
});

test("a launcher blast hurts networked NPCs in reach", () => {
  const s = setup();
  const npcs = (s.room as unknown as { modules: { name: string }[] }).modules.find((m) => m.name === "npcs") as unknown as NpcsModule;
  const n = npcs.spawn("ped", 12, -512)!;
  s.room.handle(s.a, { t: "debug_give", item: "launcher" });
  s.shoot({ weapon: "launcher" });
  assert.ok(s.of("npc").some((m) => m.ev === "hit" && m.id === n.id && m.kind === "explosion"));
});

test("nobody hurts a player sitting in a car: NPC swings and other hits go through damage()", () => {
  const s = setup();
  const combat = (s.room as unknown as { modules: { name: string }[] }).modules.find((m) => m.name === "combat") as unknown as CombatModule;
  const ben = s.players.get(s.b)! as unknown as Parameters<CombatModule["damage"]>[0];
  ben.inCar = "c1";
  combat.damage(ben, 20, null, "fists");
  assert.equal(s.of("hurt").length, 0);
});

test("a potion (any non-weapon item) in hand is broadcast for everyone's avatar, and in the welcome for late joiners", () => {
  const s = setup();
  s.room.handle(s.a, { t: "debug_give", item: "potion", n: 2 });
  s.room.handle(s.a, { t: "inv_select", slot: 0 });
  assert.deepEqual(s.of("held").at(-1), { t: "held", id: s.a, weapon: "fists", item: "potion" });
  const c = s.room.join("s3", join("Cat", "kc"))!;
  const w = s.sent.filter(({ to, msg }) => to === c && msg.t === "welcome").map(({ msg }) => msg as Extract<ServerMsg, { t: "welcome" }>)[0];
  assert.equal(w.state.combat?.items?.[s.a], "potion");
  s.room.handle(s.a, { t: "inv_select", slot: -1 });
  assert.deepEqual(s.of("held").at(-1), { t: "held", id: s.a, weapon: "fists" });
});
