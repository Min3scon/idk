// N2 perf check (not a test; run with: node node_modules/tsx/dist/cli.mjs shared/room/life.perf.ts):
// host tick cost of the street crowd + traffic and snapshot bytes per player, 1 / 4 / 8 players spread over town.
import { Room } from "../room";
import type { Look, ServerMsg } from "../protocol";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
for (const nPlayers of [1, 4, 8]) {
  let t = 1_000_000, seed = 9;
  const bytes = new Map<string, number>();
  const room = new Room({ code: "PERF", now: () => t, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), send: (to, msg: ServerMsg) => { if (to && msg.t === "snap") bytes.set(to, (bytes.get(to) ?? 0) + JSON.stringify(msg).length); } });
  const players = (room as unknown as { players: Map<string, { x: number; z: number }> }).players;
  const ids: string[] = [];
  for (let i = 0; i < nPlayers; i++) { const id = room.join(`s${i}`, { t: "join", room: "PERF", name: `P${i}`, look, level: 1, key: `k${i}` })!; ids.push(id); Object.assign(players.get(id)!, { x: 300 + (i % 4) * 160 - 240, z: 300 + Math.floor(i / 4) * 200 - 100 }); }
  room.handle(ids[0], { t: "start" });
  for (let k = 0; k < 300; k++) { t += 50; room.tick(); } // 15 s warm-up: crowds and traffic filled in
  bytes.clear();
  const t0 = performance.now();
  for (let k = 0; k < 200; k++) { t += 50; room.tick(); } // 10 s at 20 Hz
  const ms = (performance.now() - t0) / 200;
  const mods = (room as unknown as { modules: { name: string; count?: () => number }[] }).modules;
  const per = [...bytes.values()].reduce((a, b) => a + b, 0) / nPlayers / 10;
  console.log(`${nPlayers} players: npcs ${mods.find((m) => m.name === "npcs")!.count!()}, traffic ${mods.find((m) => m.name === "traffic")!.count!()}, room tick ${ms.toFixed(3)} ms avg, snapshots ${(per / 1024).toFixed(1)} KB/s per player`);
}
