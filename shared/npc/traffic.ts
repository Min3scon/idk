// Traffic drivers (ticket N2), pure: the host runs these at 10 Hz (shared/room/traffic.ts) so every player sees
// the same cars. Drivers keep to the right-hand lane, ease off before junctions, stop for red lights on the room
// clock, indicate before they turn, queue behind cars, and when a person stands in front of them: wait, honk, then
// go round through the other lane (an angry driver honks longer first; life.blockedDriver). Nobody drives through a
// person. A player who steps out in front of a moving car is run over: drivers take REACT_MS to see someone moving
// into the road, and a car going RUN_OVER_MIN+ whose front reaches you knocks you down (the host's combat hurts and
// ragdolls you on every screen). Someone standing still is seen at once, far enough ahead to stop for (Z15).

import { carSpec, RUN_OVER_MIN, type CarModel } from "../cars";
import type { Look } from "../protocol";
import type { RoadGraph } from "../roadgraph";
import { blockedDriver, type Person } from "./life";

export const LIGHT_CYCLE = 20;
/** 0 = east-west green, 1 = east-west amber, 2 = north-south green, 3 = north-south amber. T = room clock seconds. */
export const lightStage = (T: number) => { const u = ((T % LIGHT_CYCLE) + LIGHT_CYCLE) % LIGHT_CYCLE; return u < 8 ? 0 : u < 10 ? 1 : u < 18 ? 2 : 3; };
/** Light index per graph node (-1 = none): junctions of 3+ roads where a wide road meets. The client draws the same. */
export function lightNodes(g: RoadGraph): Int16Array {
  const at = new Int16Array(g.nodes.length).fill(-1);
  let k = 0;
  g.nodes.forEach((nd, i) => { if (nd.edges.length >= 3 && nd.edges.some((e) => g.edges[e].width >= 16)) at[i] = k++; });
  return at;
}

export interface Driver { look: Look; name: string; person: Person }
export interface TCar {
  id: number; model: CarModel; color: string; len: number; driver: Driver;
  edge: number; dir: number; s: number; turning: boolean; tu: number; tLen: number; nEdge: number; nDir: number;
  p0x: number; p0z: number; c1x: number; c1z: number; c2x: number; c2z: number; p1x: number; p1z: number;
  x: number; z: number; fx: number; fz: number; v: number; vmax: number;
  /** Shift off the lane centre (negative = towards the other lane, going round someone) and where it's heading. */
  off: number; offT: number; aroundUntil: number;
  /** Next edge picked before the junction; ind = indicator (-1 left, 1 right, 0 off). */
  next: number; ind: number;
  /** The next edge carries straight on (no slowing for the junction). */
  straight: boolean;
  /** When a player first stood in my path (0 = nobody), and when I last ran someone over. */
  sawAt: number; hitAt: number;
  brake: boolean; stuck: number; honkAt: number; panicUntil: number; ghostUntil: number;
  /** Knocked by a crash: slides with (kvx, kvz) m/s until knockUntil, then eases back onto its lane. */
  knockUntil: number; kvx: number; kvz: number;
  /** Z24: how dented (0..1) and on which side (shared/crash.ts Side) from players' knocks. */
  dent: number; dentSide: number;
}
/** Something in the road: a person (player or pedestrian) or a car that isn't traffic. */
export interface Obstacle {
  id: string; x: number; z: number; r: number; person: boolean;
  /** a player (only players get run over); moving = walked or ran in the last moment (stepping out, not standing) */
  player?: boolean; moving?: boolean;
}
export type CarEvent = "honk" | "around" | { hit: string } | null;

/** How long (ms) a driver takes to brake for a player moving into the road: step out closer than that and you're hit. */
export const REACT_MS = 500;
/** Braking (m/s²) drivers plan their stop with (they can brake at 9). */
const PLAN_DECEL = 7;
/** Mid-turn the heading sweeps over the corner's pavement: only people this close (m) ahead count. */
const TURN_LOOK = 7;
const LOOK = 16, lp = { x: 0, z: 0, fx: 0, fz: 0 };
const startNode = (g: RoadGraph, e: number, d: number) => (d === 0 ? g.edges[e].a : g.edges[e].b);
const endNode = (g: RoadGraph, e: number, d: number) => (d === 0 ? g.edges[e].b : g.edges[e].a);
export const sMin = (g: RoadGraph, e: number, d: number) => g.nodes[startNode(g, e, d)].trim;
export const sMax = (g: RoadGraph, e: number, d: number) => g.edges[e].len - g.nodes[endNode(g, e, d)].trim;

/** Point on edge e (direction d) s metres along, shifted `off` from the right-hand lane centre. Shared object. */
export function lane(g: RoadGraph, e: number, d: number, s: number, off = 0) {
  const E = g.edges[e], A = g.nodes[startNode(g, e, d)], sg = d === 0 ? 1 : -1;
  lp.fx = E.dx * sg; lp.fz = E.dz * sg;
  const o = E.width * 0.25 + off;
  lp.x = A.x + lp.fx * s - lp.fz * o; lp.z = A.z + lp.fz * s + lp.fx * o;
  return lp;
}

export function makeCar(id: number, model: CarModel, color: string, driver: Driver, vmax: number): TCar {
  return {
    id, model, color, len: carSpec(model)?.length ?? 4.2, driver, edge: 0, dir: 0, s: 0, turning: false, tu: 0, tLen: 1, nEdge: 0, nDir: 0,
    p0x: 0, p0z: 0, c1x: 0, c1z: 0, c2x: 0, c2z: 0, p1x: 0, p1z: 0, x: 0, z: 0, fx: 0, fz: 1, v: 0, vmax,
    off: 0, offT: 0, aroundUntil: 0, next: -1, ind: 0, straight: false, sawAt: 0, hitAt: 0, brake: false, stuck: 0, honkAt: 0, panicUntil: 0, ghostUntil: 0, knockUntil: 0, kvx: 0, kvz: 0, dent: 0, dentSide: 0,
  };
}

export function placeCar(c: TCar, g: RoadGraph, e: number, d: number, s: number) {
  c.edge = e; c.dir = d; c.s = s; c.turning = false; c.next = -1; c.ind = 0; c.straight = false; c.off = c.offT = 0;
  lane(g, e, d, s); c.x = lp.x; c.z = lp.z; c.fx = lp.fx; c.fz = lp.fz;
}

/** Choose where to go at the end of this lane (straight likelier, no U-turn when there's a choice) and the indicator. */
function chooseNext(c: TCar, g: RoadGraph, rng: () => number) {
  const node = endNode(g, c.edge, c.dir), opts = g.nodes[node].edges;
  let best = c.edge, bestScore = -Infinity;
  for (const e of opts) {
    if (e === c.edge && opts.length > 1) continue;
    const E = g.edges[e], sg = E.a === node ? 1 : -1, straight = E.dx * sg * c.fx + E.dz * sg * c.fz;
    const score = rng() + straight * 0.35;
    if (score > bestScore) { bestScore = score; best = e; }
  }
  c.next = best;
  const E = g.edges[best], sg = E.a === node ? 1 : -1, cross = c.fx * E.dz * sg - c.fz * E.dx * sg;
  c.straight = c.fx * E.dx * sg + c.fz * E.dz * sg > 0.9;
  c.ind = Math.abs(cross) < 0.3 ? 0 : cross > 0 ? 1 : -1;
}

function beginTurn(c: TCar, g: RoadGraph, rng: () => number) {
  if (c.next < 0) chooseNext(c, g, rng);
  const ne = c.next, node = endNode(g, c.edge, c.dir), nd = g.edges[ne].a === node ? 0 : 1;
  lane(g, ne, nd, sMin(g, ne, nd));
  c.p0x = c.x; c.p0z = c.z; c.p1x = lp.x; c.p1z = lp.z;
  const dist = Math.hypot(c.p1x - c.p0x, c.p1z - c.p0z), k = Math.max(1.6, dist * 0.5);
  c.c1x = c.p0x + c.fx * k; c.c1z = c.p0z + c.fz * k; c.c2x = c.p1x - lp.fx * k; c.c2z = c.p1z - lp.fz * k;
  c.tLen = Math.max(0.5, (dist + Math.hypot(c.c1x - c.p0x, c.c1z - c.p0z) + Math.hypot(c.c2x - c.c1x, c.c2z - c.c1z) + Math.hypot(c.p1x - c.c2x, c.p1z - c.c2z)) / 2);
  c.tu = 0; c.turning = true; c.nEdge = ne; c.nDir = nd; c.off = c.offT = 0;
}

/** A player's car hit this one: it leaves its lane carrying its own motion plus the shove (m/s), dazed for 2 s. */
export function knockCar(c: TCar, vx: number, vz: number, now: number) {
  if (now >= c.knockUntil) { c.kvx = c.fx * c.v; c.kvz = c.fz * c.v; }
  c.kvx += vx; c.kvz += vz; c.v = 0; c.knockUntil = now + 2000; c.panicUntil = 0;
}

/** Slide a knocked car; when the daze ends, pick its lane back up where it stopped (the offset eases back in). */
function knocked(c: TCar, g: RoadGraph, dt: number, now: number) {
  c.x += c.kvx * dt; c.z += c.kvz * dt;
  const f = Math.max(0, 1 - 5 * dt);
  c.kvx *= f; c.kvz *= f; c.v = 0; c.brake = true;
  if (now < c.knockUntil) return;
  const x = c.x, z = c.z;
  if (c.turning) placeCar(c, g, c.nEdge, c.nDir, sMin(g, c.nEdge, c.nDir));
  lane(g, c.edge, c.dir, c.s);
  const dx = x - lp.x, dz = z - lp.z;
  c.s = Math.max(sMin(g, c.edge, c.dir), Math.min(sMax(g, c.edge, c.dir), c.s + dx * lp.fx + dz * lp.fz));
  c.off = Math.max(-4, Math.min(4, -dx * lp.fz + dz * lp.fx)); c.offT = 0;
  c.x = x; c.z = z; c.fx = lp.fx; c.fz = lp.fz; c.stuck = 0; c.knockUntil = 0;
}

/** One driver step. stage = lightStage(room clock). Returns what the host should broadcast or apply. */
export function stepCar(c: TCar, g: RoadGraph, lights: Int16Array, stage: number, cars: Iterable<TCar>, obs: readonly Obstacle[], dt: number, now: number, rng: () => number): CarEvent {
  if (c.knockUntil > 0) { knocked(c, g, dt, now); return null; }
  const panicking = now < c.panicUntil;
  const rx = -c.fz, rz = c.fx;
  let free = 1e9, person: Obstacle | null = null, ev: CarEvent = null;
  if (now >= c.ghostUntil) {
    for (const o of cars) {
      if (o === c) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      if (dx > LOOK || dx < -LOOK || dz > LOOK || dz < -LOOK) continue;
      const al = dx * c.fx + dz * c.fz, lat = dx * rx + dz * rz;
      if (al <= 0 || lat > 1.7 || lat < -1.7) continue;
      if (o.fx * c.fx + o.fz * c.fz < -0.5 && (lat > 0.9 || lat < -0.9)) continue; // oncoming, just passing
      const gap = al - (c.len + o.len) * 0.5;
      if (gap < free) { free = gap; person = null; }
    }
  }
  let sawPlayer = false;
  // players are looked for as far ahead as seeing, reacting and stopping takes at this speed
  const far = LOOK + c.v * (REACT_MS / 1000 + c.v / (2 * PLAN_DECEL));
  for (const o of obs) {
    const dx = o.x - c.x, dz = o.z - c.z, L = o.player ? far : LOOK;
    if (dx > L || dx < -L || dz > L || dz < -L) continue;
    const al = dx * c.fx + dz * c.fz, lat = dx * rx + dz * rz, w = 1.1 + o.r;
    if (al <= 0 || lat > w || lat < -w || (c.turning && !c.straight && al > TURN_LOOK)) continue;
    const gap = al - c.len * 0.5 - 0.4 - o.r;
    // my front reached a player: run over (0.3 m slack: the host sees players a little late)
    if (o.player && c.v >= RUN_OVER_MIN && gap < -0.1 && Math.abs(lat) < (carSpec(c.model)?.width ?? 1.9) * 0.5 + o.r && now >= c.hitAt) { ev = { hit: o.id }; c.hitAt = now + 1000; }
    if (o.player && o.moving) { sawPlayer = true; c.sawAt ||= now; if (now - c.sawAt < REACT_MS) continue; } // not seen you step out yet
    if (gap < free) { free = gap; person = o.person ? o : null; }
  }
  if (!sawPlayer) c.sawAt = 0;
  let target = c.turning && !c.straight ? Math.max(3.5, c.vmax * 0.45) : c.vmax, red = false;
  if (!c.turning) {
    const left = sMax(g, c.edge, c.dir) - c.s;
    if (left < 25 && c.next < 0) chooseNext(c, g, rng); // indicator on well before the turn
    if (left < 10 && !c.straight) target = Math.min(target, 4 + left * 0.6);
    if (left < 16 && lights[endNode(g, c.edge, c.dir)] >= 0 && !panicking) {
      const ew = Math.abs(c.fx) > Math.abs(c.fz);
      const go = ew ? stage === 0 || (stage === 1 && left < 4) : stage === 2 || (stage === 3 && left < 4);
      if (!go) { red = true; target = Math.min(target, Math.max(0, (left - 1.5) * 1.1)); }
    }
  }
  if (panicking) target = c.vmax * 1.8;
  if (free < 1e8) target = Math.min(target, Math.max(0, (free - 1.8) * 1.4), Math.sqrt(2 * PLAN_DECEL * Math.max(0, free - 1.8)));
  const prevV = c.v;
  c.v = target > c.v ? Math.min(target, c.v + (panicking ? 7 : 3.2) * dt) : Math.max(target, c.v - 9 * dt);
  c.brake = c.v < prevV - 1e-4 || (c.v < 0.2 && target < 0.2);

  if (c.v < 0.3 && free < 3 && !red) {
    c.stuck += dt;
    if (person) {
      const a = blockedDriver(person.player ? c.driver.person.temper : "chill", c.stuck); // nobody shoves through a pedestrian NPC
      if (a === "honk" && now >= c.honkAt) { c.honkAt = now + 1500 + rng() * 1000; ev = "honk"; }
      else if (a === "around" && !c.turning && c.offT === 0) { c.offT = -g.edges[c.edge].width * 0.5; c.aroundUntil = now + 6000; ev = "around"; }
    } else if (c.stuck > 1.5 && now >= c.honkAt) { c.honkAt = now + 3000 + rng() * 3000; ev = "honk"; }
    // behind a parked or crashed car: pull out round it first; squeezing through is the last resort below
    if (!person && c.stuck > 3 && !c.turning && c.offT === 0) { c.offT = -g.edges[c.edge].width * 0.5; c.aroundUntil = now + 6000; ev ??= "around"; }
    if (c.stuck > 9 && !person) { c.ghostUntil = now + 2500; c.stuck = 0; } // deadlocked in a junction: squeeze past
  } else if (c.v > 1) c.stuck = 0;
  if (c.offT !== 0 && now >= c.aroundUntil) c.offT = 0;
  const ds = Math.sign(c.offT - c.off) * Math.min(Math.abs(c.offT - c.off), 1.6 * dt);
  c.off += ds;

  let step = c.v * dt;
  if (!c.turning) {
    c.s += step;
    const hi = sMax(g, c.edge, c.dir);
    if (c.s >= hi) { step = c.s - hi; c.s = hi; lane(g, c.edge, c.dir, hi, c.off); c.x = lp.x; c.z = lp.z; beginTurn(c, g, rng); }
    else { lane(g, c.edge, c.dir, c.s, c.off); c.x = lp.x; c.z = lp.z; c.fx = lp.fx; c.fz = lp.fz; step = 0; }
  }
  if (c.turning && step > 0) {
    c.tu += step / c.tLen;
    if (c.tu >= 1) placeCar(c, g, c.nEdge, c.nDir, sMin(g, c.nEdge, c.nDir) + (c.tu - 1) * c.tLen);
    else {
      const u = c.tu, a = (1 - u) ** 3, b = 3 * (1 - u) * (1 - u) * u, cc = 3 * (1 - u) * u * u, d = u * u * u;
      const x = a * c.p0x + b * c.c1x + cc * c.c2x + d * c.p1x, z = a * c.p0z + b * c.c1z + cc * c.c2z + d * c.p1z;
      const hx = x - c.x, hz = z - c.z, hl = Math.hypot(hx, hz);
      if (hl > 1e-4) { c.fx = hx / hl; c.fz = hz / hl; }
      c.x = x; c.z = z;
    }
  }
  return ev;
}

/** Snapshot flags: 1 braking, 2 indicating left, 4 indicating right; bits 3-4 dent level 0..3, bits 5-6 its side. */
export const carFlags = (c: TCar) => (c.brake ? 1 : 0) | (c.ind < 0 ? 2 : c.ind > 0 ? 4 : 0) | (Math.round(c.dent * 3) << 3) | ((c.dentSide & 3) << 5);
