import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import { NPC_CAP, OUCH, PROMOTE_RANGE, type NpcsModule } from "./npcs";
import { townBlocked } from "../town";
import { interiorFor } from "../interiors";
import { STREET_KO_MS } from "../robbing";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "ABCD", name, look, level: 1, key });

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 1;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const room = new Room({ code: "ABCD", now: () => t, rng, send: (to, msg) => sent.push({ to, msg }) });
  const players = (room as unknown as { players: Map<string, { x: number; z: number; ry: number }> }).players;
  const npcs = (room as unknown as { modules: { name: string }[] }).modules.find((m) => m.name === "npcs") as NpcsModule;
  const a = room.join("s1", join("Ann", "ka"))!;
  // Out on an open street, away from the casino walls.
  Object.assign(players.get(a)!, { x: 300, z: 300 });
  const ev = (e: string) => sent.filter(({ msg }) => msg.t === "npc" && msg.ev === e).map(({ to, msg }) => ({ to, ...msg }) as Record<string, unknown>);
  return { room, sent, players, npcs, a, ev, advance: (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } } };
}
const promote = (x: number, z: number, reason: "punch" | "talk" = "talk"): ClientMsg => ({ t: "npc_promote", local: 17, x, z, ry: 0, look, seed: 5, reason });

test("promoting a pedestrian near you makes a networked NPC and tells you its id", () => {
  const s = setup();
  s.room.handle(s.a, promote(301, 300));
  const [p] = s.ev("promoted");
  assert.equal(p.to, s.a);
  assert.equal(p.local, 17);
  const n = s.npcs.get(p.id as string)!;
  assert.equal(n.kind, "ped");
  assert.equal(n.x, 301);
  assert.deepEqual(n.look, look);
});

test("promoting someone far away from you is refused", () => {
  const s = setup();
  s.room.handle(s.a, promote(300 + PROMOTE_RANGE + 5, 300));
  assert.equal(s.ev("promoted").length, 0);
  assert.equal(s.npcs.count(), 0);
});

test("punching a pedestrian promotes them, then the punch lands", () => {
  const s = setup();
  s.room.handle(s.a, promote(301, 300, "punch"));
  const [p] = s.ev("promoted");
  const [hit] = s.ev("hit");
  assert.equal(hit.id, p.id);
  assert.equal(hit.by, s.a);
  assert.ok((hit.hp as number) < 100);
  assert.ok(s.sent.some(({ msg }) => msg.t === "panic"), "the crowd panics");
});

test("punches through the scuffle module knock a networked NPC out, and they get up again", () => {
  const s = setup();
  const n = s.npcs.spawn("ped", 301, 300)!;
  for (let i = 0; i < 4; i++) { Object.assign(s.players.get(s.a)!, { x: n.x - 1, z: n.z }); s.room.handle(s.a, { t: "punch", target: n.id }); s.advance(700); }
  assert.equal(s.ev("ko").length, 1);
  assert.equal(n.mood === "ko" || s.ev("wake").length === 1, true);
  s.advance(STREET_KO_MS + 500); // a passer-by sleeps longer since ROB1 (time to go through their pockets)
  assert.equal(s.ev("wake").length, 1);
  assert.notEqual(n.mood, "ko");
});

test("damage kills with bullets; the body is cleared away later", () => {
  const s = setup();
  const n = s.npcs.spawn("ped", 301, 300)!;
  assert.equal(s.npcs.damage(n.id, 500, s.a, "bullet", { x: 1, z: 0 }), "dead");
  assert.equal(s.ev("die").length, 1);
  s.advance(12_000);
  assert.deepEqual(s.ev("gone").map((g) => g.id), [n.id]);
  assert.equal(s.npcs.get(n.id), undefined);
});

test("NPCs nobody is near despawn after 20 s", () => {
  const s = setup();
  const near = s.npcs.spawn("ped", 310, 300)!;
  const far = s.npcs.spawn("ped", -500, -500)!;
  s.advance(19_000);
  assert.ok(s.npcs.get(far.id), "not yet");
  s.advance(2_000);
  assert.equal(s.npcs.get(far.id), undefined);
  assert.ok(s.npcs.get(near.id));
});

test("at most NPC_CAP networked NPCs", () => {
  const s = setup();
  for (let i = 0; i < NPC_CAP; i++) assert.ok(s.npcs.spawn("ped", 300 + (i % 8), 300 + Math.floor(i / 8)));
  assert.equal(s.npcs.spawn("ped", 300, 310), null);
  s.room.handle(s.a, promote(301, 300));
  assert.equal(s.ev("promoted").length, 0);
});

test("snapshots carry only NPCs near you; full details the first time you see one", () => {
  const s = setup();
  const b = s.room.join("s2", join("Bob", "kb"))!;
  Object.assign(s.players.get(b)!, { x: -600, z: -600 });
  const n = s.npcs.spawn("ped", 305, 300)!;
  s.advance(300);
  const snaps = (to: string) => s.sent.filter((m) => m.to === to && m.msg.t === "snap").map((m) => (m.msg as Extract<ServerMsg, { t: "snap" }>).npcs ?? []);
  const mine = snaps(s.a).filter((l) => l.length);
  assert.ok(mine.length >= 2);
  assert.equal(mine[0][0].id, n.id);
  assert.equal(mine[0][0].full?.name, n.name);
  assert.equal(mine[1][0].full, undefined, "details only once");
  assert.ok(snaps(b).every((l) => !l.some((e) => e.id === n.id)), "too far away to see it"); // Bob may have street life of his own
});

test("hit lines fit what happened: a blast never gets a lunch or punch line", () => {
  const s = setup();
  const n = s.npcs.spawn("ped", 302, 300)!;
  for (let i = 0; i < 20; i++) s.npcs.damage(n.id, 0.1, s.a, "explosion", { x: 1, z: 0 });
  const says = s.ev("say").map((m) => m.text as string);
  assert.ok(says.length > 0, "said something");
  for (const t of says) assert.ok(OUCH.explosion.includes(t), t);
});

// ---- shoves (Z4): the host resolves a shove at an NPC id; they stumble and yelp, run off or shove back by temper
const shoveAt = (target: string): ClientMsg => ({ t: "act", kind: "shove", target });
function shoveSetup(temper: string) {
  const s = setup();
  const n = s.npcs.spawn("ped", 301, 300)!;
  (n as { person?: unknown }).person = { job: "local", temper, armed: false, cash: 20 };
  return { ...s, n };
}

test("a shoved NPC stumbles a step away from the shover", () => {
  const s = shoveSetup("chill");
  s.room.handle(s.a, shoveAt(s.n.id));
  assert.ok(s.n.x > 301.4, `stumbled to ${s.n.x}`);
});

test("shoving an NPC from across the street does nothing", () => {
  const s = shoveSetup("chill");
  s.n.x = 306;
  s.room.handle(s.a, shoveAt(s.n.id));
  assert.equal(s.n.x, 306);
});

test("a brave NPC shoves you back a beat later; a nervous one runs off", () => {
  const b = shoveSetup("brave");
  b.room.handle(b.a, shoveAt(b.n.id));
  b.advance(800);
  const back = b.sent.filter(({ msg }) => msg.t === "act" && msg.id === b.n.id).map(({ msg }) => msg as Record<string, unknown>);
  assert.deepEqual(back.map((m) => [m.kind, m.target]), [["shove", b.a]]);
  const f = shoveSetup("nervous");
  f.room.handle(f.a, shoveAt(f.n.id));
  assert.ok(f.n.mood === "flee" || f.n.mood === "cower", f.n.mood);
  assert.equal(f.sent.filter(({ msg }) => msg.t === "act" && msg.id === f.n.id).length, 0);
});

test("shoving an ambient pedestrian promotes them and the shove lands", () => {
  const s = setup();
  s.room.handle(s.a, { t: "npc_promote", local: 3, x: 301, z: 300, ry: 0, look, seed: 5, reason: "shove" });
  const [p] = s.ev("promoted");
  assert.ok(s.npcs.get(p.id as string)!.x > 301.4);
});

test("N4: a punched pedestrian who was standing in a solid runs off once you step back (no running on the spot)", () => {
  const s = setup();
  assert.ok(townBlocked(61, 300, 0.35), "the spot is inside a collider");
  Object.assign(s.players.get(s.a)!, { x: 60, z: 300 });
  s.room.handle(s.a, promote(61, 300, "punch"));
  const n = s.npcs.get(s.ev("promoted")[0].id as string)!;
  Object.assign(s.players.get(s.a)!, { x: 52 });
  s.advance(5000);
  assert.ok(Math.hypot(n.x - 61, n.z - 300) > 6, `moved to (${n.x.toFixed(1)}, ${n.z.toFixed(1)}) as ${n.mood}/${n.anim}`);
});

test("N4: someone punched inside a building runs about the room, not on the spot", () => {
  const s = setup();
  const it = interiorFor(3), n = s.npcs.spawn("ped", it.exit.x, it.exit.z - 3)!;
  Object.assign(s.players.get(s.a)!, { x: it.exit.x, z: it.exit.z - 2 });
  s.npcs.damage(n.id, 10, s.a, "punch", { x: 0, z: -1 });
  Object.assign(s.players.get(s.a)!, { x: 300, z: 300 }); // gone out of the door
  const b = it.bounds, inside = () => n.x > b.minX && n.x < b.maxX && n.z > b.minZ && n.z < b.maxZ;
  let far = 0;
  for (let i = 0; i < 40; i++) { s.advance(100); far = Math.max(far, Math.hypot(n.x - it.exit.x, n.z - it.exit.z + 3)); assert.ok(inside(), "stays inside the walls"); }
  assert.ok(far > 2, `moved ${far.toFixed(1)} m as ${n.mood}/${n.anim}`);
});

test("N4: people standing in the same spot push apart, but a cop holds his ground", () => {
  const s = setup();
  const a = s.npcs.spawn("ped", 300, 302)!, b = s.npcs.spawn("ped", 300.05, 302)!, cop = s.npcs.spawn("cop", 303, 302)!, c = s.npcs.spawn("ped", 303.2, 302)!;
  for (const n of [a, b, cop, c]) { n.mood = "busy"; n.anim = "phone"; n.until = 1e15; }
  s.advance(1000);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 0.69, `a-b ${Math.hypot(a.x - b.x, a.z - b.z).toFixed(2)} m`);
  assert.deepEqual([cop.x, cop.z], [303, 302]);
  assert.ok(Math.hypot(c.x - cop.x, c.z - cop.z) >= 0.69, "pushed off the cop");
});

test("strangers near each other never share a name; far apart they may; story cast keep theirs (Q6 R7)", () => {
  const s = setup();
  const names = Array.from({ length: 40 }, (_, i) => s.npcs.spawn("ped", 300 + (i % 8) * 3, 300 + Math.floor(i / 8) * 3, { name: "Shirley Bloop" })!.name);
  assert.equal(new Set(names).size, names.length, names.join(", "));
  assert.equal(s.npcs.spawn("ped", 900, 900, { name: "Shirley Bloop" })!.name, "Shirley Bloop", "500+ m away");
  for (let i = 0; i < 3; i++) assert.equal(s.npcs.spawn("ped", 310, 300, { name: "Momentum Coach" })!.name, "Momentum Coach");
});
