import { test } from "node:test";
import assert from "node:assert/strict";
import { Room } from "../room";
import type { ClientMsg, Look, ServerMsg } from "../protocol";
import type { Player, RoomModule } from "./module";
import type { HouseModule } from "./house";
import type { TablesModule } from "./tables";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none", top: "hoodie", bottom: "jeans", shoes: "sneakers", colors: { skin: "#5ad1ff", top: "#ff6b8b", bottom: "#3b7dd8" } };
const join = (name: string, key: string): Extract<ClientMsg, { t: "join" }> => ({ t: "join", room: "HOUSE", name, look, level: 1, key });

test("casino race / rocket / wheel news reaches the players on the floor, not the crew across town (Z18)", () => {
  const sent: { to: string | null; msg: ServerMsg }[] = [];
  let seed = 7;
  const room = new Room({ code: "HOUSE", now: () => 1_000_000, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg) => sent.push({ to, msg }) });
  const players = (room as unknown as { players: Map<string, Player> }).players;
  const mod = <T>(name: string) => (room as unknown as { modules: RoomModule[] }).modules.find((m) => m.name === name) as T;
  const a = room.join("s1", join("Ann", "ka"))!, b = room.join("s2", join("Ben", "kb"))!;
  Object.assign(players.get(a)!, { x: 0, z: 0 }); // on the floor
  Object.assign(players.get(b)!, { x: 0, z: 200 }); // out on The Strip
  mod<HouseModule>("house").floorFeed("Rocket Rover flew to x12.00!", "big");
  // the horse table's race lines go the same way
  const host = (mod<TablesModule>("tables") as unknown as { tables: { host: { feed(t: string, k: "info", floor?: boolean): void } }[] }).tables.map((t) => t.host).find(Boolean);
  host?.feed("And they're off!", "info", true);
  host?.feed("Ann won 500 on Hay Fever!", "info");
  const heard = (id: string) => sent.filter((s) => s.msg.t === "feed" && (s.to === null || s.to === id)).map((s) => (s.msg as { text: string }).text);
  assert.deepEqual(heard(a), ["Rocket Rover flew to x12.00!", "And they're off!", "Ann won 500 on Hay Fever!"]);
  assert.deepEqual(heard(b), ["Ann won 500 on Hay Fever!"], "across town: only the crew's own wins");
});
