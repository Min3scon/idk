// Arcade car controller: pure maths, no three.js, no allocations per step (testable under node).
// Bicycle-ish model: the car keeps a world velocity; each step the part of it that points sideways
// (relative to the nose) is bled off by tyre grip. Turning rotates the nose faster than the velocity
// follows, so cars slide a little in fast corners; the handbrake drops rear grip for a proper skid.
// Facing: ry = 0 looks down +Z; forward = (sin ry, cos ry). steer +1 turns right (as seen from behind).

import { CRASH_DAMAGE, type CarSpec } from "../../shared/cars";
import type { Collider } from "../../shared/colliders";

export interface CarInput {
  /** -1..1: forward throttle (> 0), brake then reverse (< 0). */
  throttle: number;
  /** -1..1: +1 = right. */
  steer: number;
  /** Handbrake: hard stop with a rear-end skid. */
  brake: boolean;
}

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number }

/** Returns static colliders near (x, z) within radius r. May return a shared array (it is only read). */
export type CollideFn = (x: number, z: number, r: number) => readonly Collider[];

/** Another car this sim can hit (networked car, traffic, parked). Kinematic from this sim's side: the impulse it
 *  should take comes back in sim.hits, and the caller applies it (traffic.knock, or nothing for a parked car). */
export interface CarBody { x: number; z: number; ry: number; vx: number; vz: number; mass: number; length: number; width: number; tag: number }
/** One car-car contact this step: the impulse (kg·m/s) the OTHER car takes, where, and the closing speed (m/s). */
export interface CarHit { tag: number; jx: number; jz: number; px: number; pz: number; speed: number }

export interface CarSim {
  x: number;
  z: number;
  ry: number;
  /** Signed forward speed (m/s); negative when reversing. */
  speed: number;
  /** Sideways slip (m/s), + = sliding to the car's left. */
  slip: number;
  /** Current front-wheel angle (rad), + = right. */
  steerAngle: number;
  /** Yaw rate of the last step (rad/s). */
  yawRate: number;
  /** Strongest wall hit this step (m/s of speed lost into the wall), 0 if none. */
  impact: number;
  /** Where that hit landed: world offset (m) from the car's centre (shared/crash.ts hitSide turns it into a side). */
  hitX: number;
  hitZ: number;
  /** Its flip speed (m/s): the impact, but never more than the closing speed (a parked bus is a wall, not a launch ramp). */
  hitV: number;
  /** Wreckage 0..1 from hits (impact energy / spec.hp). Survives reset(); assign it to sync from the server. */
  damage: number;
  /** True while the tyres are sliding (handbrake or big slip): spawn skid puffs. */
  skidding: boolean;
  /** Gas + handbrake at a standstill: wheels spin in place (smoke!), steering spins donuts. */
  burnout: boolean;
  /** Brake lights: pedal braking or the handbrake. */
  braking: boolean;
  /** Reverse lights: backing up. */
  reversing: boolean;
  /** Wheel surface speed (m/s) for spinning the wheels: road speed, or fast during a burnout. */
  wheelSpeed: number;
  readonly spec: CarSpec;
  /** Collision circles: count, radius and offsets (m) along the car's length. */
  readonly circles: { n: number; r: number; offsets: Float64Array };
  /** Extra yaw rate (rad/s) from crashes; tyres bleed it off. */
  spinV: number;
  /** Car-car contacts of the last step (pooled: read sim.hits[0 .. nHits)). */
  readonly hits: readonly CarHit[];
  nHits: number;
  /** Advance the sim against static colliders and (optionally) others[0 .. nOthers). Returns impact energy (kJ), 0 if none. */
  step(dt: number, input: CarInput, collide: CollideFn, others?: readonly CarBody[], nOthers?: number): number;
  /** Teleport (e.g. getting in a parked car, or a server correction). */
  reset(x: number, z: number, ry: number, speed?: number): void;
}

const SUBSTEP = 1 / 60;
const RESOLVE_ITERS = 3;
const GRIP = 9; // 1/s: how fast sideways velocity is bled off
const HANDBRAKE_GRIP = 1.6;
const DRAG = 1.2; // m/s² rolling resistance when coasting
const HANDBRAKE_DECEL = 9;
const POWERSLIDE_DECEL = 2.5; // handbrake while on the gas: slide, don't stop
const DRIFT_HOLD = 0.35; // 1/s: drift fades this slowly while you stay on the gas and keep sliding
const DRIFT_RECOVER = 2.5; // 1/s: grip comes back this fast otherwise
const BURNOUT_YAW = 1.4; // rad/s: donut spin at full lock
const REVERSE_SHARE = 0.45; // reverse top speed as a share of topSpeed
const STEER_RATE = 3.2; // rad/s the front wheels turn
const MAX_STEER = 0.6; // rad at walking pace
const WALL_BOUNCE = 0.15;
const WALL_ALIGN = 2.2; // rad/s the nose swings along a wall it is pushing into
const WALL_SCRUB = 0.85; // keep this share of speed along the wall after a hit
const MIN_DAMAGE_HIT = 1.5; // m/s: softer bumps and wall scrapes cost nothing
const CAR_BOUNCE = 0.3; // restitution between two cars: crunchy, not rubbery
const SPIN_DAMP = 2.2; // 1/s: tyres kill crash spin this fast
const MAX_HITS = 8;

export function createCarSim(spec: CarSpec, opts: { bounds?: Bounds; x?: number; z?: number; ry?: number } = {}): CarSim {
  const bounds = opts.bounds;
  const r = spec.width / 2;
  const span = Math.max(0, spec.length / 2 - r);
  const n = spec.length < 3 ? 2 : spec.length < 6 ? 3 : 4;
  const offsets = new Float64Array(n);
  for (let i = 0; i < n; i++) offsets[i] = -span + (2 * span * i) / (n - 1);
  const wheelbase = spec.length * 0.6;
  const reach = spec.length / 2 + 1;
  const top = spec.topSpeed, accel = spec.accel;
  const brakeDecel = Math.max(14, accel * 2.2); // arcade brakes: even the bus stops on a dime-ish
  const grip0 = GRIP * spec.grip;
  const steerRate = STEER_RATE * Math.min(1.3, Math.max(0.45, Math.sqrt(1200 / spec.mass))); // heavy = lazy wheel

  // world velocity (kept between steps so slides carry over)
  let vx = 0, vz = 0;
  // last wall normal this substep
  let hitN = false, wnx = 0, wnz = 0;
  // 0..1: how loose the rear end is (1 while the handbrake is held, lingers through a drift)
  let drift = 0;
  const inertia = (spec.mass * (spec.length * spec.length + spec.width * spec.width)) / 12;
  const hits: CarHit[] = Array.from({ length: MAX_HITS }, () => ({ tag: 0, jx: 0, jz: 0, px: 0, pz: 0, speed: 0 }));

  const sim: CarSim = {
    x: opts.x ?? 0, z: opts.z ?? 0, ry: opts.ry ?? 0, speed: 0, slip: 0, steerAngle: 0, yawRate: 0, impact: 0, hitX: 0, hitZ: 0, hitV: 0, skidding: false, damage: 0, burnout: false, braking: false, reversing: false, wheelSpeed: 0,
    spec, circles: { n, r, offsets }, spinV: 0, hits, nHits: 0,
    reset(x, z, ry, speed = 0) {
      sim.x = x; sim.z = z; sim.ry = ry; sim.speed = speed; sim.slip = 0; sim.steerAngle = 0; sim.yawRate = 0; sim.spinV = 0; drift = 0;
      vx = Math.sin(ry) * speed; vz = Math.cos(ry) * speed;
    },
    step(dt, input, collide, others, nOthers = others?.length ?? 0) {
      sim.impact = 0;
      sim.skidding = false;
      sim.nHits = 0;
      if (!(dt > 0)) return 0;
      dt = Math.min(dt, 0.25);
      const steps = Math.ceil(dt / SUBSTEP);
      const h = dt / steps;
      for (let s = 0; s < steps; s++) { sub(h, input, collide); for (let k = 0; k < nOthers; k++) hitCar(others![k], h); }
      if (sim.impact < MIN_DAMAGE_HIT) return 0;
      const kj = (0.5 * spec.mass * sim.impact * sim.impact) / 1000;
      sim.damage = Math.min(1, sim.damage + (kj * CRASH_DAMAGE) / spec.hp);
      return kj;
    },
  };

  function sub(h: number, input: CarInput, collide: CollideFn) {
    const throttle = Math.max(-1, Math.min(1, input.throttle || 0));
    const steerIn = Math.max(-1, Math.min(1, input.steer || 0));
    let fx = Math.sin(sim.ry), fz = Math.cos(sim.ry);
    // side axis = car's left (+X when facing +Z is the car's left as seen from behind: see header)
    let vF = vx * fx + vz * fz;
    let vS = vx * fz - vz * fx;
    const burn = input.brake && throttle > 0.3 && Math.abs(vF) < 2;
    sim.burnout = burn;
    sim.braking = input.brake || (throttle > 0.01 && vF < -0.2) || (throttle < -0.01 && vF > 0.2);
    sim.reversing = !input.brake && throttle < -0.01 && vF <= 0.2;

    // --- steering: less lock at speed so fast cars don't spin out on a tap
    const maxSteer = MAX_STEER / (1 + Math.abs(vF) / 11);
    const want = steerIn * maxSteer;
    const ds = want - sim.steerAngle, maxDs = steerRate * h;
    sim.steerAngle += Math.max(-maxDs, Math.min(maxDs, ds));

    // --- longitudinal
    if (input.brake) {
      vF = towards(vF, 0, (throttle > 0.3 ? POWERSLIDE_DECEL : HANDBRAKE_DECEL) * h);
    } else if (throttle > 0.01) {
      if (vF < -0.2) vF = towards(vF, 0, brakeDecel * throttle * h);
      else {
        const t = Math.max(0, vF) / top;
        const a = accel * throttle * Math.max(0.15, 1 - t * t);
        vF = Math.min(vF + a * h, Math.max(vF, top));
      }
    } else if (throttle < -0.01) {
      if (vF > 0.2) vF = towards(vF, 0, brakeDecel * -throttle * h);
      else {
        const rtop = top * REVERSE_SHARE;
        const t = Math.max(0, -vF) / rtop;
        const a = accel * -throttle * Math.max(0.15, 1 - t * t); // quick reverse
        vF = Math.max(vF - a * h, Math.min(vF, -rtop));
      }
    } else {
      vF = towards(vF, 0, (DRAG + Math.abs(vF) * 0.04) * h);
    }

    // --- lateral grip (handbrake = loose rear end)
    if (input.brake) drift = 1;
    else drift = towards(drift, 0, (throttle > 0.3 && Math.abs(vS) > 1.5 ? DRIFT_HOLD : DRIFT_RECOVER) * h);
    const grip = grip0 + (HANDBRAKE_GRIP - grip0) * drift;
    vS *= Math.exp(-grip * h);

    // --- yaw (bicycle model). Handbrake adds a bit of extra rotation so skid turns feel snappy.
    let yaw = -(vF / wheelbase) * Math.tan(sim.steerAngle);
    if (drift > 0 && Math.abs(vF) > 2) yaw *= 1 + 0.5 * drift;
    if (burn) yaw = -steerIn * BURNOUT_YAW;
    sim.spinV *= Math.exp(-SPIN_DAMP * (1 + 2 * (1 - drift)) * h);
    yaw += sim.spinV;
    sim.yawRate = yaw;

    // velocity is built from the OLD heading, then the nose turns: next step sees the difference as slip
    vx = fx * vF + fz * vS;
    vz = fz * vF - fx * vS;
    sim.ry = wrap(sim.ry + yaw * h);
    sim.x += vx * h;
    sim.z += vz * h;

    // --- collisions: push the whole car out of anything its circles overlap, then kill the velocity into it
    fx = Math.sin(sim.ry); fz = Math.cos(sim.ry);
    const list = collide(sim.x, sim.z, reach);
    for (let it = 0; it < RESOLVE_ITERS; it++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        const cx = sim.x + fx * offsets[i], cz = sim.z + fz * offsets[i];
        for (let j = 0; j < list.length; j++) {
          const c = list[j];
          let nx: number, nz: number, pen: number;
          if (c.kind === "circle") {
            const dx = cx - c.x, dz = cz - c.z, d = Math.hypot(dx, dz);
            pen = c.r + r - d;
            if (pen <= 0) continue;
            if (d > 1e-6) { nx = dx / d; nz = dz / d; } else { nx = -fx; nz = -fz; }
          } else {
            const px = Math.min(c.maxX, Math.max(c.minX, cx)), pz = Math.min(c.maxZ, Math.max(c.minZ, cz));
            const dx = cx - px, dz = cz - pz, d = Math.hypot(dx, dz);
            if (d > 1e-6) {
              pen = r - d;
              if (pen <= 0) continue;
              nx = dx / d; nz = dz / d;
            } else {
              // centre inside the box: leave by the nearest face
              const l = cx - c.minX, rr = c.maxX - cx, b = cz - c.minZ, t = c.maxZ - cz;
              const m = Math.min(l, rr, b, t);
              if (m === l) { nx = -1; nz = 0; } else if (m === rr) { nx = 1; nz = 0; } else if (m === b) { nx = 0; nz = -1; } else { nx = 0; nz = 1; }
              pen = m + r;
            }
          }
          sim.x += nx * pen; sim.z += nz * pen;
          hitWall(nx, nz, fx * offsets[i] - nx * r, fz * offsets[i] - nz * r);
          moved = true;
        }
      }
      if (!moved) break;
    }
    // nosed into a wall: swing the nose along it so the car scrapes along instead of sticking
    if (hitN && Math.abs(vF) > 0.5) {
      const into = fx * wnx + fz * wnz;
      if (into < -0.05) {
        const sn = fz * wnx - fx * wnz;
        sim.ry = wrap(sim.ry + Math.sign(sn || 1) * WALL_ALIGN * -into * h);
        fx = Math.sin(sim.ry); fz = Math.cos(sim.ry);
      }
    }
    hitN = false;
    if (bounds) {
      const m = spec.length / 2;
      if (sim.x < bounds.minX + m) { sim.x = bounds.minX + m; hitWall(1, 0, -m, 0); }
      if (sim.x > bounds.maxX - m) { sim.x = bounds.maxX - m; hitWall(-1, 0, m, 0); }
      if (sim.z < bounds.minZ + m) { sim.z = bounds.minZ + m; hitWall(0, 1, 0, -m); }
      if (sim.z > bounds.maxZ - m) { sim.z = bounds.maxZ - m; hitWall(0, -1, 0, m); }
    }

    // never faster than the spec (slides included)
    const sp = Math.hypot(vx, vz), cap = top * 1.02;
    if (sp > cap) { vx *= cap / sp; vz *= cap / sp; }
    sim.speed = vx * fx + vz * fz;
    sim.slip = vx * fz - vz * fx;
    if (input.brake && Math.abs(sim.speed) > 2) sim.skidding = true;
    if (Math.abs(sim.slip) > 2.2) sim.skidding = true;
    if (burn) sim.skidding = true;
    sim.wheelSpeed = burn ? top * 0.7 : sim.speed;
  }

  /** Deepest circle-circle contact with car b: push me out, swap momentum along the normal (by mass), spin both. */
  function hitCar(b: CarBody, h: number) {
    const reachB = (spec.length + b.length) / 2 + 0.5;
    if (Math.abs(b.x - sim.x) > reachB || Math.abs(b.z - sim.z) > reachB) return;
    const rb = b.width / 2, spanB = Math.max(0, b.length / 2 - rb), nb = b.length < 3 ? 2 : b.length < 6 ? 3 : 4;
    const fx = Math.sin(sim.ry), fz = Math.cos(sim.ry), bfx = Math.sin(b.ry), bfz = Math.cos(b.ry);
    let pen = 0, nx = 0, nz = 0, cx = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      const ax = sim.x + fx * offsets[i], az = sim.z + fz * offsets[i];
      for (let k = 0; k < nb; k++) {
        const o = -spanB + (2 * spanB * k) / (nb - 1), bx = b.x + bfx * o, bz = b.z + bfz * o;
        const dx = ax - bx, dz = az - bz, d = Math.hypot(dx, dz), p = r + rb - d;
        if (p <= pen) continue;
        pen = p; cx = bx + (d > 1e-6 ? dx / d : -fx) * rb; cz = bz + (d > 1e-6 ? dz / d : -fz) * rb;
        if (d > 1e-6) { nx = dx / d; nz = dz / d; } else { nx = -fx; nz = -fz; }
      }
    }
    if (pen <= 0) return;
    sim.x += nx * pen; sim.z += nz * pen;
    const vn = (vx - b.vx) * nx + (vz - b.vz) * nz;
    if (vn >= 0) return;
    const j = (-(1 + CAR_BOUNCE) * vn) / (1 / spec.mass + 1 / b.mass);
    vx += (j / spec.mass) * nx; vz += (j / spec.mass) * nz;
    // torque about my centre from the contact point: yaw + turns +Z towards +X, so tau = rz*Jx - rx*Jz
    const rx = cx - sim.x, rz = cz - sim.z;
    sim.spinV += ((rz * j * nx - rx * j * nz) / inertia) * Math.min(1, h * 60);
    const imp = -vn * (b.mass / (spec.mass + b.mass)) * 2;
    if (imp > sim.impact) { sim.impact = imp; sim.hitX = cx - sim.x; sim.hitZ = cz - sim.z; sim.hitV = Math.min(imp, -vn); }
    if (sim.nHits < MAX_HITS) {
      const o = hits[sim.nHits++];
      o.tag = b.tag; o.jx = -j * nx; o.jz = -j * nz; o.px = cx; o.pz = cz; o.speed = -vn;
    }
    sim.speed = vx * fx + vz * fz;
    sim.slip = vx * fz - vz * fx;
  }

  /** (dx, dz): where the car touched, as an offset from its centre. */
  function hitWall(nx: number, nz: number, dx: number, dz: number) {
    hitN = true; wnx = nx; wnz = nz;
    const vn = vx * nx + vz * nz;
    if (vn >= 0) return;
    if (-vn > sim.impact) { sim.impact = sim.hitV = -vn; sim.hitX = dx; sim.hitZ = dz; }
    // remove the velocity into the wall (plus a little bounce), scrub some of the rest
    vx -= nx * vn * (1 + WALL_BOUNCE);
    vz -= nz * vn * (1 + WALL_BOUNCE);
    if (-vn > 1) { vx *= WALL_SCRUB; vz *= WALL_SCRUB; }
  }

  return sim;
}

function towards(v: number, target: number, d: number): number {
  return v > target ? Math.max(target, v - d) : Math.min(target, v + d);
}
function wrap(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
