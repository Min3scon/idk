import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { Look, ServerMsg } from "../protocol";
import type { RoomApi, RoomModule } from "./module";
import { GOALS, currentGoal, type ObjectivesModule } from "./objectives";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };

function setup() {
  let t = 1_000_000;
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let api!: RoomApi; // a stand-in module that sends like the real ones do
  const spy: RoomModule = { name: "spy", init: (a) => { api = a; } };
  const room = new Room({ code: "ABCD", now: () => t, rng: Math.random, send: (to, msg) => sent.push({ to, msg }), modules: [spy] });
  const players = (room as unknown as { players: Map<string, { x: number; z: number; realm: unknown }> }).players;
  const join = (key: string) => {
    const id = room.join(`s-${key}`, { t: "join", room: "ABCD", name: key, look, level: 1, key, pkey: `pk-${key}` })!;
    return { id, p: players.get(id)! };
  };
  const goal = (id: string) => {
    const last = sent.filter((s) => s.to === id && s.msg.t === "objective").at(-1)?.msg as { done: number } | undefined;
    return last ? currentGoal(last.done) : undefined;
  };
  const advance = (ms: number) => { for (let k = 0; k < ms; k += 100) { t += 100; room.tick(); } };
  return { room, api: () => api, join, goal, advance, mod: () => (room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === "objectives") as ObjectivesModule };
}

test("a new player starts on 'drive the Rover to Fortune Bay' and gets it within a second", () => {
  const s = setup();
  const a = s.join("a");
  s.advance(1100);
  assert.equal(s.goal(a.id), "drive");
});

test("reaching the city ticks off the drive; stealing a car moves on to robbing a shop", () => {
  const s = setup();
  const a = s.join("a");
  Object.assign(a.p, { x: 0, z: 100 });
  s.advance(1100);
  assert.equal(s.goal(a.id), "steal");
  s.api().send(a.id, { t: "car_promoted", local: 3, id: "c9" });
  s.advance(1100);
  assert.equal(s.goal(a.id), "rob");
});

test("goals count in any order and per player: a crewmate's robbery isn't mine", () => {
  const s = setup();
  const a = s.join("a"), b = s.join("b");
  s.api().send(null, { t: "shop", ev: "robbed", building: 1, by: b.id, clerk: "n1", cash: 50 });
  s.api().send(a.id, { t: "potion_reply", order: "o1", outcome: "accept", price: 40, text: "" });
  s.advance(1100);
  assert.equal(s.goal(a.id), "drive");
  assert.equal(s.goal(b.id), "drive");
  Object.assign(a.p, { x: 0, z: 100 });
  s.api().send(a.id, { t: "car_promoted", local: 1, id: "c1" });
  s.advance(1100);
  assert.equal(s.goal(a.id), "rob"); // sell is done already, rob isn't
});

test("progress is saved by player key and comes back after a restore; junk in the save is ignored", () => {
  const s = setup();
  const a = s.join("a");
  s.api().send(a.id, { t: "car_promoted", local: 1, id: "c1" });
  const data = s.mod().saveRun();
  const s2 = setup();
  s2.mod().restoreRun({ ...data, junk: "x", bad: -4 });
  const a2 = s2.join("a");
  s2.advance(1100);
  assert.equal(s2.mod().bits(a2.p as never) & (1 << GOALS.indexOf("steal")), 1 << GOALS.indexOf("steal"));
  s2.mod().restoreRun(null); // no throw
});

test("currentGoal walks the list and ends at null", () => {
  assert.equal(currentGoal(0), "drive");
  assert.equal(currentGoal(0b111111), null);
  assert.equal(currentGoal(0b011111), "sal");
});
