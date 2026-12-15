import { test } from "node:test";
import assert from "node:assert/strict";
import { CARS, MAX_CAR_SPEED, carSpec } from "../../shared/cars";
import type { Collider } from "../../shared/colliders";
import { createCarSim, type CarInput } from "./physics";

const none: Collider[] = [];
const open = () => none;
const DT = 1 / 60;
const run = (sim: ReturnType<typeof createCarSim>, secs: number, input: CarInput, collide = open) => {
  for (let t = 0; t < secs; t += DT) sim.step(DT, input, collide);
};
const GAS: CarInput = { throttle: 1, steer: 0, brake: false };

test("every car accelerates to about its top speed and never beyond", () => {
  for (const spec of CARS) {
    const sim = createCarSim(spec);
    let max = 0;
    for (let t = 0; t < 30; t += DT) { sim.step(DT, GAS, open); max = Math.max(max, Math.hypot(sim.speed, sim.slip)); }
    assert.ok(sim.speed > spec.topSpeed * 0.95, `${spec.model} only reached ${sim.speed.toFixed(2)} of ${spec.topSpeed}`);
    assert.ok(max <= spec.topSpeed * 1.02 + 1e-9, `${spec.model} hit ${max}`);
    assert.ok(sim.z > 50 && Math.abs(sim.x) < 1e-6, `${spec.model} drove straight down +Z`);
  }
});

test("takes a sensible time to get going (not instant, not forever)", () => {
  const sim = createCarSim(carSpec("sedan")!);
  run(sim, 1, GAS);
  assert.ok(sim.speed > 3 && sim.speed < 8, `sedan after 1 s: ${sim.speed}`);
});

test("reverses, slower than forward", () => {
  const spec = carSpec("sedan")!;
  const sim = createCarSim(spec);
  run(sim, 10, { throttle: -1, steer: 0, brake: false });
  assert.ok(sim.speed < -1, "moving backwards");
  assert.ok(sim.speed >= -spec.topSpeed * 0.45 - 1e-9, `reverse capped: ${sim.speed}`);
  assert.ok(sim.z < -5, "went backwards along -Z");
});

test("pressing reverse while moving forward brakes first", () => {
  const sim = createCarSim(carSpec("sports")!);
  run(sim, 4, GAS);
  const v = sim.speed;
  sim.step(0.1, { throttle: -1, steer: 0, brake: false }, open);
  assert.ok(sim.speed < v && sim.speed > 0, "slowing, not yet reversing");
});

test("handbrake stops the car (and skids while doing it)", () => {
  const sim = createCarSim(carSpec("taxi")!);
  run(sim, 5, GAS);
  assert.ok(sim.speed > 10);
  let skid = false;
  for (let t = 0; t < 4; t += DT) { sim.step(DT, { throttle: 0, steer: 0, brake: true }, open); skid ||= sim.skidding; }
  assert.ok(Math.abs(sim.speed) < 0.01, `stopped: ${sim.speed}`);
  assert.ok(skid, "skidding flag raised");
});

test("coasting slows down on its own", () => {
  const sim = createCarSim(carSpec("sedan")!);
  run(sim, 4, GAS);
  run(sim, 20, { throttle: 0, steer: 0, brake: false });
  assert.ok(Math.abs(sim.speed) < 0.01);
});

test("cannot pass through a box wall, loses speed and reports the hit", () => {
  for (const spec of CARS) {
    const wall: Collider[] = [{ kind: "box", minX: -20, maxX: 20, minZ: 30, maxZ: 30.5 }];
    const sim = createCarSim(spec);
    let impact = 0;
    for (let t = 0; t < 12; t += DT) { sim.step(DT, GAS, () => wall); impact = Math.max(impact, sim.impact); }
    assert.ok(sim.z + spec.length / 2 <= 30 + 0.05, `${spec.model} nose at ${sim.z + spec.length / 2}`);
    assert.ok(impact > 5, `${spec.model} impact ${impact}`);
    // also with one big frame step (lag spike)
    const s2 = createCarSim(spec, { z: 25 });
    s2.reset(0, 30 - spec.length / 2 - 2, 0, spec.topSpeed);
    s2.step(0.25, GAS, () => wall);
    assert.ok(s2.z < 30, `${spec.model} tunnelled on a big step`);
  }
});

test("slides along a wall hit at an angle instead of sticking", () => {
  const wall: Collider[] = [{ kind: "box", minX: 10, maxX: 11, minZ: -100, maxZ: 100 }];
  const sim = createCarSim(carSpec("sedan")!, { ry: Math.PI / 4 });
  run(sim, 6, GAS, () => wall);
  assert.ok(sim.x < 10, "outside the wall");
  assert.ok(sim.z > 18, `kept moving along the wall: z=${sim.z}`);
});

test("circle colliders (posts) block too", () => {
  const post: Collider[] = [{ kind: "circle", x: 0, z: 15, r: 0.3 }];
  const sim = createCarSim(carSpec("putt")!);
  run(sim, 6, GAS, () => post);
  assert.ok(sim.z < 15, `stopped behind the post: z=${sim.z}`);
});

test("turning radius is sane and steer +1 turns right", () => {
  for (const spec of CARS) {
    const sim = createCarSim(spec);
    // get to a cruising 8 m/s (or the car's top speed), then hold full right lock at that speed
    const cruise = Math.min(8, spec.topSpeed * 0.9);
    let minX = 0, maxX = 0;
    for (let t = 0; t < 30; t += DT) {
      sim.step(DT, { throttle: sim.speed < cruise ? 1 : 0, steer: t > 3 ? 1 : 0, brake: false }, open);
      if (t > 3) { minX = Math.min(minX, sim.x); maxX = Math.max(maxX, sim.x); }
    }
    const diameter = maxX - minX;
    assert.ok(minX < -1, `${spec.model} turned right (towards -X as seen from behind)`);
    assert.ok(diameter > 4 && diameter < 45, `${spec.model} turning circle ${diameter.toFixed(1)} m`);
  }
  // the limo turns wider than the putt-putt
  const circle = (m: string) => {
    const sim = createCarSim(carSpec(m)!);
    let minX = 0;
    for (let t = 0; t < 20; t += DT) { sim.step(DT, { throttle: sim.speed < 6 ? 1 : 0, steer: 1, brake: false }, open); minX = Math.min(minX, sim.x); }
    return -minX;
  };
  assert.ok(circle("limo") > circle("putt") * 1.5);
});

test("stays inside the bounds", () => {
  const sim = createCarSim(carSpec("sports")!, { bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 } });
  run(sim, 10, GAS);
  assert.ok(sim.z <= 50 && sim.impact >= 0);
});

test("parked car with no input does not creep", () => {
  const sim = createCarSim(carSpec("monster")!, { x: 3, z: 4, ry: 1 });
  run(sim, 5, { throttle: 0, steer: 1, brake: false });
  assert.equal(sim.x, 3); assert.equal(sim.z, 4); assert.equal(sim.ry, 1);
});

test("every model has full specs; emergency and military rides are not for sale; the server speed cap follows the fastest car", () => {
  const ids = ["putt", "sedan", "taxi", "pickup", "sports", "limo", "monster", "hatchback", "muscle", "van", "police", "swat", "ambulance", "bus", "truck", "armoredVan", "tank", "lowrider", "beachBuggy", "rv"];
  assert.deepEqual(CARS.map((c) => c.model).sort(), [...ids].sort());
  for (const c of CARS) {
    assert.ok(c.mass > 0 && c.grip > 0 && c.hp > 0 && c.length > 0 && c.width > 0 && c.seats > 0, c.model);
    assert.ok(["civilian", "emergency", "military"].includes(c.class), c.model);
  }
  for (const m of ["police", "swat", "ambulance", "armoredVan", "tank"]) assert.equal(carSpec(m)!.price, 0, m);
  assert.equal(carSpec("tank")!.class, "military");
  assert.equal(carSpec("police")!.class, "emergency");
  assert.equal(MAX_CAR_SPEED, 48.75); // VEH3: every car ~30% faster (Zoomer GT 39 m/s)
});

test("wall hits cost damage by impact energy (½mv², kJ / hp); gentle nudges and teleports cost nothing", () => {
  const wall: Collider[] = [{ kind: "box", minX: -20, maxX: 20, minZ: 10, maxZ: 11 }];
  const hit = (m: string, v: number) => {
    const spec = carSpec(m)!, sim = createCarSim(spec);
    sim.reset(0, 10 - spec.length / 2 - 0.5, 0, v);
    let e = 0;
    for (let t = 0; t < 1; t += DT) e += sim.step(DT, { throttle: 0, steer: 0, brake: false }, () => wall);
    return { e, damage: sim.damage, sim };
  };
  const big = hit("sedan", 12); // ½ · 1200 kg · (~11.9 m/s)² ≈ 85 kJ, sedan hp 300
  assert.ok(big.e > 75 && big.e < 90, `energy ${big.e}`);
  assert.ok(big.damage > 0.1 && big.damage < 0.12, `damage ${big.damage}`); // x CRASH_DAMAGE 0.4: a 12 m/s wall hit is a dent, not a fire (Q3 #17)
  assert.ok(hit("sedan", 6).damage < big.damage / 3, "energy goes with speed squared");
  assert.ok(hit("tank", 8).damage < 0.06, "the tank barely notices");
  assert.equal(hit("sedan", 1).damage, 0, "parking bump is free");
  big.sim.reset(0, 0, 0);
  assert.ok(big.sim.damage > 0.1, "teleporting keeps the dents");
  const wreck = createCarSim(carSpec("putt")!);
  for (let i = 0; i < 20; i++) { wreck.reset(0, 8.4, 0, 9); for (let t = 0; t < 0.5; t += DT) wreck.step(DT, { throttle: 0, steer: 0, brake: false }, () => wall); }
  assert.equal(wreck.damage, 1, "damage tops out at 1 (wrecked)");
});

test("a handbrake flick on the gas starts a drift that holds after letting go, and settles when you straighten up", () => {
  const sim = createCarSim(carSpec("sports")!);
  run(sim, 2.5, GAS);
  run(sim, 0.3, { throttle: 1, steer: 1, brake: true });
  run(sim, 0.7, { throttle: 1, steer: 1, brake: false });
  assert.ok(Math.abs(sim.slip) > 4, `still sliding 0.7 s after the handbrake: slip ${sim.slip.toFixed(2)}`);
  assert.ok(sim.speed > 8, `kept its speed through the drift: ${sim.speed.toFixed(1)}`);
  run(sim, 1.5, { throttle: 0.3, steer: 0, brake: false });
  assert.ok(Math.abs(sim.slip) < 1, `grip comes back: slip ${sim.slip.toFixed(2)}`);
});

test("low-grip cars slide more in the same corner", () => {
  const slide = (grip: number) => {
    const sim = createCarSim({ ...carSpec("sedan")!, grip });
    run(sim, 3, GAS);
    let max = 0;
    for (let t = 0; t < 1.5; t += DT) { sim.step(DT, { throttle: 1, steer: 1, brake: false }, open); max = Math.max(max, Math.abs(sim.slip)); }
    return max;
  };
  assert.ok(slide(0.7) > slide(1.3) * 1.5);
});

test("gas + handbrake at a standstill is a burnout: stays put, wheels spin, smokes; steering spins donuts", () => {
  const sim = createCarSim(carSpec("muscle")!, { x: 2, z: 3 });
  let smoking = true;
  for (let t = 0; t < 2; t += DT) { sim.step(DT, { throttle: 1, steer: 0, brake: true }, open); smoking &&= sim.skidding && sim.burnout; }
  assert.ok(Math.hypot(sim.x - 2, sim.z - 3) < 0.05, "did not move");
  assert.ok(smoking, "burnout + skid smoke the whole time");
  assert.ok(sim.wheelSpeed > 5, `wheels spinning: ${sim.wheelSpeed}`);
  run(sim, 1, { throttle: 1, steer: 1, brake: true });
  assert.ok(Math.abs(sim.ry) > 0.5, `donut: ry ${sim.ry}`);
  run(sim, 0.5, { throttle: 0, steer: 0, brake: false });
  assert.equal(sim.burnout, false);
});

test("brake and reverse flags drive the brake and reverse lights", () => {
  const sim = createCarSim(carSpec("sedan")!);
  run(sim, 2, GAS);
  assert.ok(!sim.braking && !sim.reversing, "cruising");
  sim.step(DT, { throttle: -1, steer: 0, brake: false }, open);
  assert.ok(sim.braking && !sim.reversing, "pedal braking");
  run(sim, 6, { throttle: -1, steer: 0, brake: false });
  assert.ok(sim.reversing && !sim.braking, "now reversing");
  assert.ok(sim.wheelSpeed < 0, "wheels roll backwards");
  sim.step(DT, { throttle: 0, steer: 0, brake: true }, open);
  assert.ok(sim.braking, "handbrake lights the brakes too");
});

// ---- car vs car (PH1)
import type { CarBody } from "./physics";
const body = (model: string, x: number, z: number, ry = 0, vx = 0, vz = 0): CarBody => {
  const s = carSpec(model as never)!;
  return { x, z, ry, vx, vz, mass: s.mass, length: s.length, width: s.width, tag: 1 };
};
/** Drive `model` at `v` m/s down +Z into `other` and report what happened. */
function ram(model: string, v: number, other: CarBody, secs = 1) {
  const sim = createCarSim(carSpec(model as never)!);
  sim.reset(0, 0, 0, v);
  let jx = 0, jz = 0, hits = 0, kj = 0;
  for (let t = 0; t < secs; t += DT) {
    kj += sim.step(DT, { throttle: 0, steer: 0, brake: false }, open, [other], 1);
    // the caller's side of the contract: the other car takes the impulse and rolls on
    for (let i = 0; i < sim.nHits; i++) { jx += sim.hits[i].jx; jz += sim.hits[i].jz; hits++; other.vx += sim.hits[i].jx / other.mass; other.vz += sim.hits[i].jz / other.mass; }
    other.x += other.vx * DT; other.z += other.vz * DT;
  }
  return { sim, jx, jz, hits, kj };
}

test("ramming a parked car stops you short, pushes it forward and costs damage", () => {
  const r = ram("sedan", 15, body("sedan", 0, 6));
  assert.ok(r.hits > 0, "it registered a hit");
  assert.ok(r.sim.speed < 8, `bounced off, speed ${r.sim.speed.toFixed(2)}`);
  assert.ok(r.jz > 0 && Math.abs(r.jx) < r.jz * 0.2, `the other car is shoved forward (${r.jx.toFixed(0)}, ${r.jz.toFixed(0)})`);
  assert.ok(r.kj > 0 && r.sim.damage > 0, "the crash hurts");
  // never ends up inside it: centres at least the two half-lengths apart minus the round ends

  assert.ok(r.sim.z < 6, "did not pass through it");
});

test("a heavy truck barely slows hitting a putt; the putt hitting a truck stops dead", () => {
  const big = ram("pickup", 12, body("putt", 0, 6));
  const small = ram("putt", 9, body("pickup", 0, 6));
  const bigLoss = 12 - big.sim.speed, smallLoss = 9 - small.sim.speed;
  assert.ok(bigLoss < smallLoss, `truck lost ${bigLoss.toFixed(2)} m/s, putt lost ${smallLoss.toFixed(2)}`);
  assert.ok(big.sim.damage < small.sim.damage, "the light car takes the worse damage");
});

test("an off-centre hit spins you; a dead-centre one does not", () => {
  const centre = ram("sedan", 14, body("sedan", 0, 6), 0.6);
  const corner = ram("sedan", 14, body("sedan", 1.5, 6), 0.6);
  assert.ok(Math.abs(centre.sim.ry) < 0.02, `centre hit turned ${centre.sim.ry.toFixed(3)}`);
  assert.ok(Math.abs(corner.sim.ry) > 0.08, `corner hit turned only ${corner.sim.ry.toFixed(3)}`);
  assert.ok(corner.sim.ry < 0, "my right front hits its left rear: the nose kicks left");
});

test("a car T-boning me from the side shoves me sideways", () => {
  const sim = createCarSim(carSpec("sedan")!);
  sim.reset(0, 0, 0, 0);
  const other = body("pickup", -2.2, 0, Math.PI / 2, 14, 0); // coming at my left side along +X
  for (let t = 0; t < 0.3; t += DT) sim.step(DT, { throttle: 0, steer: 0, brake: false }, open, [other], 1);
  assert.ok(sim.x > 0.3, `pushed along +X (x ${sim.x.toFixed(2)})`);
  assert.ok(sim.damage > 0, "and hurt");
});

test("Z24: the sim says where a hit landed: a wall dead ahead is the nose, a car T-boning the -X flank is that flank", async () => {
  const { hitSide } = await import("../../shared/crash");
  const spec = carSpec("sedan")!, wall: Collider[] = [{ kind: "box", minX: -20, maxX: 20, minZ: 30, maxZ: 30.5 }];
  const sim = createCarSim(spec);
  let side = -1, best = 0;
  for (let t = 0; t < 12; t += DT) { sim.step(DT, GAS, () => wall); if (sim.impact > best) { best = sim.impact; side = hitSide(sim.ry, sim.hitX, sim.hitZ, spec.length, spec.width); } }
  assert.equal(side, 0, "nose");
  const t2 = createCarSim(spec);
  t2.reset(0, 0, 0, 0);
  const other = body("pickup", -2.2, 0, Math.PI / 2, 14, 0);
  side = -1; best = 0;
  for (let t = 0; t < 0.3; t += DT) { t2.step(DT, { throttle: 0, steer: 0, brake: false }, open, [other], 1); if (t2.impact > best) { best = t2.impact; side = hitSide(t2.ry, t2.hitX, t2.hitZ, spec.length, spec.width); } }
  assert.equal(side, 3, "hit from -X: the -X flank");
});
