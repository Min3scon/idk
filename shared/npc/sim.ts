// Networked NPC brains, pure (no DOM / three): the host runs these at 10 Hz in shared/room/npcs.ts.
// Moods: idle, walk (keeps to the sidewalk), flee, cower, fight, ko, dead. Steering tries headings fanned
// out from the one it wants and takes the first whose next stretch is clear (colliders; road for walkers).

import type { Anim, Look } from "../protocol";
import type { District } from "../town";
import { jacked, nextAct, planAt, provoked, witness, type Memory, type Person } from "./life";
import type { CrimeKind } from "../room/npcs";

export const NPC_KINDS = ["ped", "cop", "goon", "clerk", "customer", "army"] as const;
export type NpcKind = (typeof NPC_KINDS)[number];
/** busy = doing something in place (phone, sitting, praying, chatting, asleep...); film = watching something happen
 *  (phone up, or gawping when gawk is set). */
export type NpcMood = "idle" | "walk" | "flee" | "cower" | "fight" | "ko" | "dead" | "busy" | "film";
export type DamageKind = "punch" | "bullet" | "car" | "explosion";

/** What clients know about an NPC (sent once per player in a snapshot, then kept up to date by "npc" events). */
export interface NpcState { id: string; kind: NpcKind; x: number; z: number; ry: number; anim: Anim; hp: number; look: Look; mood: NpcMood; name: string; target?: string; /** Seat / bed height. */ y?: number; /** Carried in hand (CAS2: casino waiters). */ held?: "drink" }

/** Host-side NPC: the state plus its brain's memory. */
export interface Npc extends NpcState {
  /** Server ms when the current mood ends. */
  until: number;
  /** Where the danger was (flee / cower). */
  fromX: number;
  fromZ: number;
  /** Walking heading (unit vector). */
  hx: number;
  hz: number;
  /** Fights back when hurt instead of running. */
  brave: boolean;
  lastSwing: number;
  /** Who they are (ambient people and drivers; older spawns have none and use the plain brave/timid brain). */
  person?: Person;
  /** Pulled their weapon (armed and provoked): fights at gun range. */
  drawn?: boolean;
  /** What they draw (default a pistol; shop clerks keep a shotgun under the counter). */
  gun?: "pistol" | "shotgun";
  /** Walks over to look (film mood without the phone). */
  gawk?: boolean;
  /** Per player: times they hurt / robbed me, and what I remember of them. */
  prov?: Record<string, number>;
  mem?: Record<string, Exclude<Memory, null>>;
}

/** What the brains need from the world (the host wires the city; tests pass fakes). */
export interface NpcWorld {
  /** Solid for a body of radius r at (x, z). */
  blocked(x: number, z: number, r: number): boolean;
  /** On a road surface (walkers keep to the sidewalk). */
  road(x: number, z: number): boolean;
  /** Where a fight target (player or NPC) is now, or undefined when gone. */
  pos(id: string): { x: number; z: number } | undefined;
  rng(): number;
  /** Room clock hour (routines) and the district at a spot; missing = no routines. */
  hour?(): number;
  district?(x: number, z: number): District;
}

export const NPC_HP = 100;
export const KO_NPC_MS = 6000;
export const COWER_MS = 2500;
export const FLEE_MS = 8000;
export const FIGHT_MS = 12000;
/** Danger closer than this makes a timid ped freeze with hands up first. */
export const COWER_DIST = 5;
export const SWING_RANGE = 1.6;
export const SWING_MS = 1100;
/** Armed and provoked: they shoot from this far, this often. */
export const GUN_RANGE = 14;
export const SHOT_MS = 1300;
export const FILM_MS = 9000;
const WALK = 1.4, RUN = 4.6, CHASE = 3.4, BODY = 0.35;

const FIRST = ["Gary", "Doris", "Big Mike", "Linda", "Kevin", "Brenda", "Tiny Tim", "Marge", "Steve", "Pam", "Duncan", "Shirley", "Chad", "Bev", "Norm", "Trish"];
const LAST = ["Bloop", "McWaffle", "Noodleman", "Puddles", "Jingles", "Crumb", "Sprocket", "Biscuits"];
export const npcName = (rng: () => number) => `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`;

export function makeNpc(id: string, kind: NpcKind, x: number, z: number, ry: number, look: Look, name: string, rng: () => number): Npc {
  return { id, kind, x, z, ry, anim: "idle", hp: NPC_HP, look, mood: "idle", name, until: 0, fromX: x, fromZ: z, hx: Math.sin(ry), hz: Math.cos(ry), brave: rng() < 0.3, lastSwing: 0 };
}

const set = (n: Npc, mood: NpcMood, anim: Anim, until: number) => { n.mood = mood; n.anim = anim; n.until = until; };
const down = (n: Npc) => n.mood === "ko" || n.mood === "dead";

/** Something scary happened at (x, z); by = who did it (a player id), if it's someone to fight. */
export function scare(n: Npc, x: number, z: number, now: number, by?: string) {
  if (down(n)) return;
  n.fromX = x; n.fromZ = z;
  if (by && n.brave && n.mood !== "flee") { n.target = by; set(n, "fight", "aimMelee", now + FIGHT_MS); return; }
  n.target = undefined;
  // Cowering people hit again keep cowering (a mugging or a beating can finish); runners keep running.
  if (n.mood !== "flee" && Math.hypot(n.x - x, n.z - z) < COWER_DIST) set(n, "cower", "handsUp", now + COWER_MS);
  else set(n, "flee", "run", now + FLEE_MS);
}

export type Reaction = "flee" | "cower" | "film" | "gawk" | "ignore" | "fight" | "draw" | "chase" | "call";

/** Someone saw crime `kind` at (x, z) by player `by` (the victim gets provoke() instead). */
export function react(n: Npc, kind: CrimeKind, x: number, z: number, now: number, rng: () => number, by?: string): Reaction | null {
  if (down(n) || n.mood === "fight") return null;
  if (!n.person) { scare(n, x, z, now, by); return (n.mood as NpcMood) === "fight" ? "fight" : "flee"; }
  if (n.mood === "flee" || n.mood === "cower" || n.mood === "film") return null; // already running / watching (or on the phone to the police)
  const r = witness(n.person, kind, Math.hypot(n.x - x, n.z - z), rng);
  n.fromX = x; n.fromZ = z;
  if (r === "cower") set(n, "cower", "handsUp", now + COWER_MS);
  else if (r === "flee") set(n, "flee", "run", now + FLEE_MS);
  else if (r === "film" || r === "gawk") { n.gawk = r === "gawk"; set(n, "film", r === "film" ? "phone" : "idle", now + FILM_MS + rng() * 6000); }
  return r;
}

/** Player `by` hurt or robbed me (kind) from (x, z). Armed people draw only when properly provoked (life.provoked). */
export function provoke(n: Npc, by: string, kind: CrimeKind, x: number, z: number, now: number, rng: () => number): Reaction | null {
  if (down(n)) return null;
  const prov = (n.prov ??= {}), mem = (n.mem ??= {});
  const count = (prov[by] = (prov[by] ?? 0) + 1);
  mem[by] = kind === "rob" ? "robbed" : mem[by] === "jacked" ? "jacked" : "hurt";
  if (!n.person) { scare(n, x, z, now, by); return n.mood === "fight" ? "fight" : "flee"; }
  const r = provoked(n.person, kind, count, rng);
  n.fromX = x; n.fromZ = z;
  if (r === "fight" || r === "draw") { n.target = by; n.drawn = r === "draw" || n.drawn; set(n, "fight", n.drawn ? "aimPistol" : "aimMelee", now + FIGHT_MS); }
  else if (r === "cower" || Math.hypot(n.x - x, n.z - z) < COWER_DIST) set(n, "cower", "handsUp", now + COWER_MS);
  else set(n, "flee", "run", now + FLEE_MS);
  return r;
}

/** Pulled out of their own car by player `by` standing at (x, z). */
export function carjacked(n: Npc, by: string, x: number, z: number, now: number, rng: () => number): Reaction {
  (n.mem ??= {})[by] = "jacked";
  (n.prov ??= {})[by] = (n.prov[by] ?? 0) + 1;
  const r = n.person ? jacked(n.person, rng) : n.brave ? "chase" : "cower";
  n.fromX = x; n.fromZ = z;
  if (r === "chase" || r === "fight") { n.target = by; n.drawn = r === "fight"; set(n, "fight", n.drawn ? "aimPistol" : "run", now + FIGHT_MS); }
  else if (r === "cower") set(n, "cower", "handsUp", now + COWER_MS * 2);
  else set(n, "film", "phone", now + FILM_MS); // on the phone to the police, glaring at you
  return r;
}

/** Take a hit. Punches knock out (no knock-out loops: a knocked-out person can't be punched); anything else at 0 hp kills. */
export function hurt(n: Npc, amount: number, kind: DamageKind, now: number): "hit" | "ko" | "dead" | null {
  if (n.mood === "dead" || (n.mood === "ko" && kind === "punch")) return null;
  n.hp -= amount;
  if (n.hp > 0) return "hit";
  n.target = undefined;
  if (kind === "punch") { n.hp = 0; set(n, "ko", "downed", now + KO_NPC_MS); return "ko"; }
  n.hp = 0;
  set(n, "dead", "dead", 0);
  return "dead";
}

// Headings to try, fanned out from the wanted one: ahead, ±45°, ±90°, ±135°, back.
const FAN = [0, 0.785, -0.785, 1.571, -1.571, 2.356, -2.356, Math.PI];
const FC = FAN.map(Math.cos), FS = FAN.map(Math.sin);

/** Move toward (dx, dz) (unit) at speed; false when boxed in. Walkers that are on the sidewalk stay off the road. */
export function steer(n: Npc, w: NpcWorld, dx: number, dz: number, speed: number, dt: number, sidewalk: boolean): boolean {
  const step = speed * dt, look = Math.max(step, 0.6);
  // Already inside a solid (promoted in a hedge, sat on a bench, out of a car door): every probe close by is solid
  // too, so look further out for the way out instead of standing still (N4: "running on the spot").
  const stuck = w.blocked(n.x, n.z, BODY);
  const offRoad = sidewalk && !stuck && !w.road(n.x, n.z);
  const ok = (cx: number, cz: number, reach: number) => {
    const ax = n.x + cx * reach, az = n.z + cz * reach;
    return !w.blocked(ax, az, BODY) && !(offRoad && w.road(ax, az));
  };
  const go = (cx: number, cz: number) => {
    n.x += cx * step; n.z += cz * step; n.ry = Math.atan2(cx, cz);
    n.hx = cx; n.hz = cz; n.y = 0; // up off a seat or bed
    return true;
  };
  for (const reach of stuck ? ESCAPE : [look]) {
    if (ok(dx, dz, reach)) return go(dx, dz);
    // Ahead is blocked: keep going round the way we already were, or a corner pocket ping-pongs us on the spot.
    if (!stuck && n.hx * dx + n.hz * dz > -0.1 && ok(n.hx, n.hz, reach)) return go(n.hx, n.hz);
    for (let i = 1; i < FAN.length; i++) {
      const cx = dx * FC[i] - dz * FS[i], cz = dx * FS[i] + dz * FC[i];
      if (ok(cx, cz, reach)) return go(cx, cz);
    }
  }
  return false;
}
/** How far a stuck body looks for open ground. */
const ESCAPE = [0.6, 1.5, 3, 5];

/** One brain step. Returns a one-off event for the host to broadcast. */
export function stepNpc(n: Npc, w: NpcWorld, dt: number, now: number): "wake" | "swing" | "shoot" | null {
  switch (n.mood) {
    case "dead": return null;
    case "ko":
      if (now < n.until) return null;
      n.hp = NPC_HP / 2;
      set(n, "flee", "run", now + FLEE_MS);
      return "wake";
    case "cower":
      n.ry = Math.atan2(n.fromX - n.x, n.fromZ - n.z);
      if (now >= n.until) set(n, "flee", "run", now + FLEE_MS);
      return null;
    case "flee": {
      if (now >= n.until) { set(n, "walk", "walk", now + 8000 + w.rng() * 12000); return null; }
      let dx = n.x - n.fromX, dz = n.z - n.fromZ;
      const d = Math.hypot(dx, dz) || 1;
      if (d < 0.01) { dx = n.hx; dz = n.hz; } else { dx /= d; dz /= d; }
      if (!steer(n, w, dx, dz, RUN, dt, false)) { n.anim = "handsUp"; return null; } // boxed in: hands up, not running on the spot
      n.anim = "run";
      // Cornered (had to turn back): run that way for real, or the next step goes straight back into the dead end.
      if (n.hx * dx + n.hz * dz < -0.1) { n.fromX = n.x - n.hx * 20; n.fromZ = n.z - n.hz * 20; }
      return null;
    }
    case "fight": {
      const t = n.target ? w.pos(n.target) : undefined;
      if (!t || now >= n.until) { n.target = undefined; set(n, "walk", "walk", now + 8000); return null; }
      const dx = t.x - n.x, dz = t.z - n.z, d = Math.hypot(dx, dz);
      if (d > (n.drawn ? GUN_RANGE : SWING_RANGE)) { n.anim = steer(n, w, dx / d, dz / d, CHASE, dt, false) ? "run" : n.drawn ? "aimPistol" : "aimMelee"; return null; }
      n.anim = n.drawn ? "aimPistol" : "aimMelee";
      n.ry = Math.atan2(dx, dz);
      if (now - n.lastSwing < (n.drawn ? SHOT_MS : SWING_MS)) return null;
      n.lastSwing = now;
      return n.drawn ? "shoot" : "swing";
    }
    case "idle": case "busy":
      if (now >= n.until) set(n, "walk", "walk", now + 8000 + w.rng() * 12000);
      return null;
    case "film": {
      if (now >= n.until) { n.gawk = false; set(n, "walk", "walk", now + 6000 + w.rng() * 8000); return null; }
      const dx = n.fromX - n.x, dz = n.fromZ - n.z, d = Math.hypot(dx, dz) || 1;
      if (n.gawk && d > 5 && steer(n, w, dx / d, dz / d, WALK, dt, false)) { n.anim = "walk"; return null; }
      n.anim = n.gawk ? "idle" : "phone";
      n.ry = Math.atan2(dx, dz);
      return null;
    }
    case "walk":
      if (now >= n.until) {
        // Pause a moment, then carry on, sometimes round a corner (roads are axis-aligned).
        if (w.rng() < 0.5) { const s = w.rng() < 0.5 ? 1 : -1, hx = n.hx; n.hx = -n.hz * s; n.hz = hx * s; }
        // People with a life stop to do something that fits the hour and the place (life.nextAct).
        const act = n.person && w.hour && w.district ? nextAct(n.person, planAt(n.person.job, w.hour()), w.district(n.x, n.z), w.rng) : null;
        if (act) set(n, "busy", act.anim, now + act.ms);
        else set(n, "idle", "idle", now + 1500 + w.rng() * 3000);
        return null;
      }
      if (!steer(n, w, n.hx, n.hz, WALK, dt, true)) set(n, "idle", "idle", now + 1000);
      return null;
  }
}
