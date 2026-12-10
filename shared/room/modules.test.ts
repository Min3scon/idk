import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { RoomApi, RoomModule } from "./module";
import { DEALERSHIP } from "../town";
import { CARS } from "../cars";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "ABCD", name, look, level: 1, key });

function setup(modules: RoomModule[] = []) {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 1;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const room = new Room({ code: "ABCD", now: () => t, rng, send: (to, msg) => sent.push({ to, msg }), modules });
  const players = (room as unknown as { players: Map<string, { x: number; z: number; ry: number }> }).players;
  return { room, sent, players, advance: (ms: number) => { t += ms; room.tick(); } };
}

test("a module can consume a message before the built-in modules see it", () => {
  let api!: RoomApi;
  const shout: RoomModule = {
    name: "shout",
    init: (a) => { api = a; },
    handle: (p, msg) => {
      if (msg.t !== "chat") return false;
      api.send(null, { t: "feed", text: `${p.name}: ${msg.text.toUpperCase()}`, kind: "info" });
      return true;
    },
  };
  const s = setup([shout]);
  const a = s.room.join("s1", join("Ann", "ka"))!;
  s.room.handle(a, { t: "chat", text: "hi" });
  assert.ok(s.sent.some(({ msg }) => msg.t === "feed" && msg.text === "Ann: HI"));
  assert.ok(!s.sent.some(({ msg }) => msg.t === "chat"), "consumed: the chat module never saw it");
  // Not consumed: falls through to the built-ins as before.
  s.room.handle(a, { t: "emote", emoji: "👋" });
  assert.ok(s.sent.some(({ msg }) => msg.t === "emote"));
});

test("host migration: a module's saveRun rides in the room state and RunSnapshot into the next host", async () => {
  const { parseSnapshot, restoreRun, takeSnapshot } = await import("../../src/net/migrate");
  let restored: unknown;
  const notes = (): RoomModule => ({ name: "notes", saveRun: () => ({ n: 7 }), restoreRun: (d) => { restored = d; } });
  const old = setup([notes()]);
  old.room.join("s1", join("Ann", "ka"));
  const st = (old.sent.find(({ msg }) => msg.t === "welcome")!.msg as Extract<ServerMsg, { t: "welcome" }>).state;
  assert.deepEqual(st.saved!.notes, { n: 7 });
  const snap = parseSnapshot(JSON.parse(JSON.stringify(takeSnapshot(st, 0, 1000))), "ABCD", 1000)!;
  restoreRun(setup([notes()]).room, snap);
  assert.deepEqual(restored, { n: 7 });
});

test("snapshots are per player: far players and far cars are left out, positions quantised", () => {
  const s = setup();
  const a = s.room.join("s1", join("Ann", "ka"))!;
  const b = s.room.join("s2", join("Ben", "kb"))!;
  const c = s.room.join("s3", join("Cat", "kc"))!;
  for (const id of [b, c]) s.room.handle(id, { t: "ready", on: true });
  s.room.handle(a, { t: "start" });
  const sr = DEALERSHIP.showroom;
  Object.assign(s.players.get(b)!, { x: (sr.minX + sr.maxX) / 2, z: (sr.minZ + sr.maxZ) / 2 });
  s.room.handle(b, { t: "buy_car", model: CARS[0].model, color: CARS[0].colors[0] });
  const car = [...s.sent].reverse().find(({ msg }) => msg.t === "car")!.msg as Extract<ServerMsg, { t: "car" }>;
  // Ann is far from Ben and the car lot (> 250 m / > 300 m); Cat is within 250 m of both.
  Object.assign(s.players.get(a)!, { x: -200, z: -200 });
  Object.assign(s.players.get(b)!, { x: car.car.x + 2, z: car.car.z });
  Object.assign(s.players.get(c)!, { x: -200, z: 40, ry: 1.23456 });
  s.sent.length = 0;
  s.advance(100);
  const snapFor = (id: string) => s.sent.find(({ to, msg }) => to === id && msg.t === "snap")!.msg as Extract<ServerMsg, { t: "snap" }>;
  assert.equal(s.sent.filter(({ msg }) => msg.t === "snap").length, 3, "one snapshot per connected player");
  assert.deepEqual(snapFor(a).players.map((p) => p.id).sort(), [a, c]);
  assert.deepEqual(snapFor(a).cars ?? [], []);
  assert.deepEqual(snapFor(b).players.map((p) => p.id).sort(), [b, c]);
  assert.deepEqual(snapFor(b).cars!.map((k) => k.id), [car.car.id]);
  assert.equal(snapFor(a).players.find((p) => p.id === c)!.ry, 1.23);
});
