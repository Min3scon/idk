import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRoadGraph } from "../roadgraph";
import { knockCar, lightNodes, lightStage, makeCar, placeCar, stepCar, type CarEvent, type Obstacle, type TCar } from "./traffic";
import type { Temper } from "./life";

const look = { color: "#5ad1ff", hat: "cap", outfit: "tee", accessory: "none" } as const;
const car = (temper: Temper = "chill") => makeCar(1, "sedan", "#ffffff", { look, name: "Gary", person: { job: "office", temper, armed: false, cash: 10 } }, 10);
function drive(c: TCar, g: ReturnType<typeof buildRoadGraph>, secs: number, o: { stage?: number; obs?: Obstacle[]; t0?: number } = {}) {
  const lights = lightNodes(g), evs: CarEvent[] = [];
  let seed = 3;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = o.t0 ?? 0; t < (o.t0 ?? 0) + secs * 1000; t += 100) { const e = stepCar(c, g, lights, o.stage ?? 0, [c], o.obs ?? [], 0.1, t, rng); if (e) evs.push(e); }
  return evs;
}
const straight = () => buildRoadGraph([{ ax: 0, az: 0, bx: 0, bz: 400, width: 12 }]);

test("lights run on the room clock: 8 s green, 2 s amber each way", () => {
  assert.deepEqual([0, 7.9, 8, 9.9, 10, 17.9, 18, 19.9, 20].map(lightStage), [0, 0, 1, 1, 2, 2, 3, 3, 0]);
});

test("drivers keep to the right-hand lane and get up to speed", () => {
  const g = straight(), c = car();
  placeCar(c, g, 0, 0, 10);
  drive(c, g, 5);
  assert.ok(c.z > 40 && c.v > 8, `z ${c.z} v ${c.v}`);
  assert.ok(Math.abs(c.x + 3) < 0.01, "right-hand lane, 3 m off the centre line");
});

test("a red light stops the car before the junction; green lets it through", () => {
  const g = buildRoadGraph([{ ax: -100, az: 0, bx: 100, bz: 0, width: 16 }, { ax: 0, az: -100, bx: 0, bz: 100, width: 12 }]);
  const e = g.edges.findIndex((E) => Math.abs(E.dx) < 0.1 && Math.min(g.nodes[E.a].z, g.nodes[E.b].z) < -50);
  const d = g.nodes[g.edges[e].a].z < g.nodes[g.edges[e].b].z ? 0 : 1; // heading +z, towards the junction
  const c = car();
  placeCar(c, g, e, d, 40);
  drive(c, g, 12, { stage: 0 }); // east-west green = north-south red
  assert.ok(c.v < 0.1 && c.z < -6 && c.z > -16, `waits at the line, z ${c.z}`);
  drive(c, g, 6, { stage: 2 });
  assert.ok(c.z > 0, `goes on green, z ${c.z}`);
});

test("the indicator comes on before a turn", () => {
  const g = buildRoadGraph([{ ax: 0, az: -100, bx: 0, bz: 0, width: 12 }, { ax: 0, az: 0, bx: 100, bz: 0, width: 12 }]);
  const c = car();
  placeCar(c, g, 0, g.nodes[g.edges[0].a].z < -50 ? 0 : 1, 30);
  drive(c, g, 3);
  assert.equal(c.ind, 0, "no indicator far from the corner");
  drive(c, g, 4, { t0: 3000 });
  assert.equal(c.ind, -1, "heading south and turning east is a left");
});

test("someone standing in the road: the driver stops, honks, then goes round them", () => {
  const g = straight(), c = car("chill");
  placeCar(c, g, 0, 0, 10);
  const me: Obstacle = { id: "p1", x: -3, z: 40, r: 0.4, person: true, player: true };
  const evs = drive(c, g, 14, { obs: [me] });
  assert.ok(me.player);
  assert.ok(evs.indexOf("honk") >= 0 && evs.indexOf("around") > evs.indexOf("honk"), JSON.stringify(evs));
  assert.ok(c.z > 45, `went past, z ${c.z}`);
  assert.ok(!evs.some((e) => typeof e === "object"), "never hit them");
});

test("an angry driver leans on the horn longer, then goes round: never runs you over", () => {
  const g = straight(), c = car("grumpy");
  placeCar(c, g, 0, 0, 10);
  const evs = drive(c, g, 16, { obs: [{ id: "p1", x: -3, z: 40, r: 0.4, person: true, player: true }] });
  assert.ok(evs.filter((e) => e === "honk").length >= 2 && evs.indexOf("around") > evs.indexOf("honk"), JSON.stringify(evs));
  assert.ok(!evs.some((e) => typeof e === "object"), "never hit them");
  assert.ok(c.z > 45, `went past, z ${c.z}`);
});

test("Z15: a player standing still in the lane is never run over, however fast the car comes (Q5 #9)", () => {
  for (const [vmax, panic] of [[13, false], [13, true], [8, true]] as const) {
    const g = straight(), c = makeCar(1, "sedan", "#fff", { look, name: "Gary", person: { job: "office", temper: "chill", armed: false, cash: 10 } }, vmax);
    placeCar(c, g, 0, 0, 10);
    drive(c, g, 5); // up to speed, well short of them
    if (panic) c.panicUntil = 1e9; // gunfire nearby: flooring it
    const me: Obstacle = { id: "p1", x: -3, z: c.z + 60, r: 0.4, person: true, player: true };
    const evs = drive(c, g, 8, { obs: [me], t0: 5000 });
    assert.ok(!evs.some((e) => typeof e === "object"), `vmax ${vmax} panic ${panic}: no hit ${JSON.stringify(evs)}`);
    assert.ok(c.z < me.z, `stopped short, z ${c.z}`);
  }
});

test("Z15: a player standing just round a corner is not run over by a turning car", () => {
  const g = buildRoadGraph([{ ax: 0, az: -100, bx: 0, bz: 0, width: 12 }, { ax: 0, az: 0, bx: 100, bz: 0, width: 12 }]);
  for (const sx of [3, 5, 7, 9, 12]) for (const sz of [-3, 3]) {
    const c = makeCar(1, "sedan", "#fff", { look, name: "Gary", person: { job: "office", temper: "chill", armed: false, cash: 10 } }, 13);
    placeCar(c, g, 0, g.nodes[g.edges[0].a].z < -50 ? 0 : 1, 30);
    const me: Obstacle = { id: "p1", x: sx, z: sz, r: 0.4, person: true, player: true }; // in a lane just past the corner
    const evs = drive(c, g, 14, { obs: [me] });
    assert.ok(!evs.some((e) => typeof e === "object"), `at ${sx},${sz}: no hit ${JSON.stringify(evs)}`);
  }
});

test("a crash knocks a traffic car off its lane; after the daze it eases back and drives on", () => {
  const g = straight(), c = car();
  placeCar(c, g, 0, 0, 50);
  c.v = 10;
  const x0 = c.x;
  knockCar(c, 6, 0, 0); // shoved sideways
  drive(c, g, 1, { t0: 0 });
  assert.ok(c.x - x0 > 0.8, "slid sideways " + (c.x - x0).toFixed(2));
  assert.equal(c.v, 0);
  drive(c, g, 1.5, { t0: 1000 });
  assert.equal(c.knockUntil, 0);
  assert.ok(Math.abs(c.off) > 0.5, "picks the lane back up from where it stopped");
  drive(c, g, 6, { t0: 2500 });
  assert.ok(Math.abs(c.x - x0) < 0.05 && c.v > 3, "back in lane and moving");
});

test("stuck behind a parked car: the driver pulls out round it instead of ghosting through", () => {
  const g = straight(), c = car();
  placeCar(c, g, 0, 0, 50);
  const evs = drive(c, g, 4, { obs: [{ id: "c9", x: c.x, z: c.z + 6, r: 1.3, person: false }] });
  assert.ok(evs.includes("around"));
  assert.ok(c.offT < 0 && c.ghostUntil === 0);
});

test("V2: stepping out right in front of a moving car gets you run over; standing far ahead makes it stop", () => {
  const g = straight(), c = car();
  placeCar(c, g, 0, 0, 10);
  drive(c, g, 5); // cruising at ~10 m/s up the right lane (x = -3)
  const me: Obstacle = { id: "p1", x: -3, z: c.z + 6, r: 0.4, person: true, player: true, moving: true };
  const evs = drive(c, g, 2, { obs: [me], t0: 5000 });
  assert.ok(evs.some((e) => typeof e === "object" && e?.hit === "p1"), `hit: ${JSON.stringify(evs)}`);
  assert.equal(evs.filter((e) => typeof e === "object").length, 1, "once, not every tick");

  const c2 = car();
  placeCar(c2, g, 0, 0, 10);
  drive(c2, g, 5);
  const far: Obstacle = { id: "p2", x: -3, z: c2.z + 15, r: 0.4, person: true, player: true };
  const evs2 = drive(c2, g, 4, { obs: [far], t0: 5000 });
  assert.ok(!evs2.some((e) => typeof e === "object"), `no hit: ${JSON.stringify(evs2)}`);
  assert.ok(c2.v < 0.3 && c2.z < far.z, `stops short, z ${c2.z} v ${c2.v}`);
});
