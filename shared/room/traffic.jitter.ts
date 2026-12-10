// V2 traffic smoothness check (not a test; run with: node node_modules/tsx/dist/cli.mjs shared/room/traffic.jitter.ts):
// a real host Room on a jittery 50 ms timer, snapshots over a jittery network, a client drawing host traffic at 60 fps
// exactly as townlife-traffic.ts does. Prints the per-frame position jitter (distance of each frame's position from the
// midpoint of its neighbours) and stalls (a moving car that barely moved this frame), for the host's own view and a
// client 40-100 ms away.
import { Room } from "../room";
import type { Look, ServerMsg } from "../protocol";
import { createTrack, pushSample, sampleAt } from "../../src/npc/net/interp";
import { TRAFFIC_DELAY, TRAFFIC_AHEAD } from "./traffic";
import { smoothClock } from "../../src/npc/net/interp";

const look: Look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" };
for (const [label, lat0, latJ] of [["host", 0, 0], ["client", 40, 60]] as const) {
  let t = 1_000_000, seed = 9, nseed = 3;
  const rnd = () => ((nseed = (nseed * 16807) % 2147483647) / 2147483647);
  const inbox: { at: number; m: Extract<ServerMsg, { t: "snap" }> }[] = [];
  let lastArrive = 0;
  const room = new Room({
    code: "JIT", now: () => t, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647),
    send: (to, msg: ServerMsg) => {
      if (!to || msg.t !== "snap") return;
      lastArrive = Math.max(lastArrive, t + lat0 + rnd() * latJ); // ordered channel: never overtakes the previous one
      inbox.push({ at: lastArrive, m: JSON.parse(JSON.stringify(msg)) });
    },
  });
  const players = (room as unknown as { players: Map<string, { x: number; z: number }> }).players;
  const id = room.join("s0", { t: "join", room: "JIT", name: "P0", look, level: 1, key: "k0" })!;
  Object.assign(players.get(id)!, { x: 300, z: 300 });
  room.handle(id, { t: "start" });
  // the host's setInterval(50) fires late now and then (busy main thread on a weak PC)
  const tickJitter = () => 50 + rnd() * 6 + (rnd() < 0.08 ? 20 + rnd() * 40 : 0);
  for (let k = 0; k < 300; k++) { t += tickJitter(); room.tick(); }
  inbox.length = 0;
  const tracks = new Map<number, Float64Array>(), prev = new Map<number, number[]>();
  let offset = 0, haveOffset = false, nextTick = t + tickJitter(), frame = t, clock = 0;
  const errs: number[] = [];
  let stalls = 0, moving = 0;
  const out = { x: 0, z: 0, ry: 0 };
  for (let f = 0; f < 60 * 20; f++) {
    frame += 1000 / 60;
    while (nextTick <= frame) { t = nextTick; room.tick(); nextTick += tickJitter(); }
    t = frame;
    while (inbox.length && inbox[0].at <= frame) {
      const { m } = inbox.shift()!;
      offset = haveOffset ? offset * 0.9 + (m.serverTime - frame) * 0.1 : m.serverTime - frame; haveOffset = true; // p2p.ts
      const fl = m.traffic ?? [], stamp = m.ttime ?? m.serverTime;
      for (let k = 0; k + 5 < fl.length; k += 6) {
        let tr = tracks.get(fl[k]);
        if (!tr) tracks.set(fl[k], (tr = createTrack()));
        const n = tr[tr.length - 1];
        if (n && tr[(n - 1) * 4] >= stamp) continue; // same sim state as last time: not a new sample
        pushSample(tr, stamp, fl[k + 1], fl[k + 2], fl[k + 3]);
      }
    }
    const target = frame + (label === "host" ? 0 : offset) - TRAFFIC_DELAY;
    clock = smoothClock(clock, target, 1000 / 60);
    const renderAt = clock;
    for (const [cid, tr] of tracks) {
      sampleAt(tr, renderAt, out, TRAFFIC_AHEAD);
      const h = prev.get(cid) ?? [];
      h.push(out.x, out.z);
      if (h.length > 6) h.splice(0, 2);
      prev.set(cid, h);
      if (h.length < 6) continue;
      const [ax, az, bx, bz, cx, cz] = h, step = Math.hypot(cx - bx, cz - bz), last = Math.hypot(bx - ax, bz - az);
      if (Math.hypot(cx - 300, cz - 300) > 100 || last < 0.02) continue; // drawn and moving
      moving++;
      errs.push(Math.hypot(bx - (ax + cx) / 2, bz - (az + cz) / 2));
      if (step < last * 0.25) stalls++;
    }
  }
  errs.sort((a, b) => a - b);
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length, p99 = errs[Math.floor(errs.length * 0.99)];
  console.log(`${label}: jitter mean ${(mean * 1000).toFixed(1)} mm, p99 ${(p99 * 1000).toFixed(1)} mm, max ${(errs[errs.length - 1] * 1000).toFixed(0)} mm; stalls ${(stalls / moving * 100).toFixed(1)}% of ${moving} car-frames`);
}
