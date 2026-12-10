import { test } from "node:test";
import assert from "node:assert/strict";
import { COWER_MS, KO_NPC_MS, NPC_HP, hurt, makeNpc, scare, stepNpc, type Npc, type NpcWorld } from "./sim";

const look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" } as const;
function world(o: Partial<NpcWorld> = {}): NpcWorld {
  let seed = 7;
  return { blocked: () => false, road: () => false, pos: () => undefined, rng: () => ((seed = (seed * 16807) % 2147483647) / 2147483647), ...o };
}
function ped(x = 0, z = 0, hx = 1, hz = 0): Npc {
  const n = makeNpc("n:1", "ped", x, z, 0, { ...look }, "Gary", world().rng);
  n.hx = hx; n.hz = hz; n.mood = "walk"; n.until = 1e12; n.brave = false;
  return n;
}
/** Step n for `secs` at 10 Hz; returns every event and the furthest-wrong position check via `each`. */
function run(n: Npc, w: NpcWorld, t0: number, secs: number, each?: (n: Npc) => void) {
  const evs: string[] = [];
  for (let t = t0; t < t0 + secs * 1000; t += 100) { const e = stepNpc(n, w, 0.1, t); if (e) evs.push(e); each?.(n); }
  return evs;
}

test("a scared pedestrian runs away from the danger", () => {
  const n = ped(0, 0), w = world();
  scare(n, -10, 0, 0);
  assert.equal(n.mood, "flee");
  run(n, w, 0, 2);
  assert.ok(n.x > 6, `ran away: x=${n.x}`);
  assert.equal(n.anim, "run");
});

test("walls steer a walker around them, never through", () => {
  const n = ped(0, 0, 1, 0), w = world({ blocked: (x) => x > 3 });
  let moved = 0, lx = n.x, lz = n.z;
  run(n, w, 0, 10, (q) => { assert.ok(q.x <= 3, `inside the wall at x=${q.x}`); moved += Math.hypot(q.x - lx, q.z - lz); lx = q.x; lz = q.z; });
  assert.ok(moved > 8, `kept walking: ${moved}`);
});

test("walkers keep off the road; fleeing people may cross it", () => {
  const n = ped(0, 1, 0, -1), w = world({ road: (_x, z) => z < 0 });
  run(n, w, 0, 10, (q) => assert.ok(q.z >= 0, `on the road at z=${q.z}`));
  assert.ok(Math.abs(n.x) > 5, "walked along the sidewalk instead");
  scare(n, n.x, 8, 20_000);
  run(n, w, 20_000, 2);
  assert.ok(n.z < 0, "ran across the road");
});

test("danger right next to a ped makes them cower, then flee", () => {
  const n = ped(0, 0), w = world();
  scare(n, 2, 0, 0);
  assert.equal(n.mood, "cower");
  run(n, w, 0, (COWER_MS - 200) / 1000);
  assert.equal(n.anim, "handsUp");
  assert.ok(Math.hypot(n.x, n.z) < 0.01, "stays put while cowering");
  run(n, w, COWER_MS, 1);
  assert.equal(n.mood, "flee");
  assert.ok(n.x < -1, "then runs away from the danger");
});

test("a cowering ped who keeps getting hit stays frozen (so a mugging or a beating can finish)", () => {
  const n = ped(0, 0), w = world();
  scare(n, 1, 0, 0, "p1");
  run(n, w, 0, 1);
  scare(n, 1, 0, 1000, "p1");
  assert.equal(n.mood, "cower");
  run(n, w, 1000, (COWER_MS - 200) / 1000);
  assert.equal(n.mood, "cower", "the second scare restarted the cower");
});

test("a brave ped fights back: chases the attacker and swings", () => {
  const n = ped(0, 0), w = world({ pos: (id) => (id === "p1" ? { x: 6, z: 0 } : undefined) });
  n.brave = true;
  scare(n, 6, 0, 0, "p1");
  assert.equal(n.mood, "fight");
  assert.equal(n.target, "p1");
  const evs = run(n, w, 0, 4);
  assert.ok(n.x > 4, "closed in");
  assert.ok(evs.includes("swing"));
});

test("punches knock out, they wake up later; a knocked-out person can't be punched again", () => {
  const n = ped();
  assert.equal(hurt(n, 40, "punch", 0), "hit");
  assert.equal(hurt(n, 40, "punch", 100), "hit");
  assert.equal(hurt(n, 40, "punch", 200), "ko");
  assert.equal(n.mood, "ko");
  assert.equal(hurt(n, 40, "punch", 300), null);
  const evs = run(n, world(), 300, (KO_NPC_MS + 200) / 1000);
  assert.deepEqual(evs.slice(0, 1), ["wake"]);
  assert.notEqual(n.mood, "ko");
  assert.ok(n.hp > 0 && n.hp < NPC_HP);
});

test("bullets kill; a knocked-out person dies to anything but a punch; dead stays dead", () => {
  const a = ped();
  assert.equal(hurt(a, 150, "bullet", 0), "dead");
  assert.equal(a.mood, "dead");
  assert.equal(a.anim, "dead");
  assert.equal(hurt(a, 10, "bullet", 10), null);
  const b = ped();
  hurt(b, NPC_HP, "punch", 0);
  assert.equal(hurt(b, 5, "car", 10), "dead");
});

// N4: "they were running, but on the spot". Someone standing inside a solid (a hedge, a bench, a parked car) found
// every nearby heading blocked, so steer() never moved them while the flee brain kept the run anim.
test("a runner who starts inside a solid gets out instead of running on the spot", () => {
  const box = (x: number, z: number, r: number) => Math.abs(x) - r < 1.2 && Math.abs(z) - r < 1.2; // a 2.4 m bush at the origin
  const n = ped(0.3, 0), w = world({ blocked: box });
  scare(n, -10, 0, 0);
  run(n, w, 0, 3);
  assert.ok(!box(n.x, n.z, 0.35), `out of the bush at (${n.x.toFixed(2)}, ${n.z.toFixed(2)})`);
  assert.ok(Math.hypot(n.x - 0.3, n.z) > 4, "and well away");
});

test("someone truly boxed in cowers instead of running on the spot", () => {
  const n = ped(0, 0), w = world({ blocked: () => true });
  scare(n, -10, 0, 0);
  run(n, w, 0, 2);
  assert.equal(n.mood, "flee");
  assert.notEqual(n.anim, "run");
  assert.deepEqual([n.x, n.z], [0, 0]);
});

test("a runner in a corner pocket goes round it instead of ping-ponging on the spot", () => {
  // A wall ahead (x < -0.5) and the pocket closed at z < -2: the first way round is a dead end.
  const n = ped(0, 0), w = world({ blocked: (x, z, r) => x - r < -0.5 || z - r < -2 });
  scare(n, 10, 0, 0);
  run(n, w, 0, 4);
  assert.ok(n.z > 3, `got out of the pocket (z ${n.z.toFixed(2)})`);
});

test("a runner who flees into a dead end turns round and gets out of it", () => {
  // A 1.8 m wide dead-end alley, open only on the danger's side (x > 1).
  const n = ped(0, 0), w = world({ blocked: (x, z, r) => x - r < -1 || (x < 1 && Math.abs(z) + r > 0.9) });
  scare(n, 10, 0, 0);
  run(n, w, 0, 4);
  assert.ok(Math.abs(n.z) > 2, `out of the alley at (${n.x.toFixed(2)}, ${n.z.toFixed(2)})`);
});
