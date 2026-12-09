// Networked NPC brains, pure (no DOM / three): the host runs these at 10 Hz in shared/room/npcs.ts.
// Moods: idle, walk (keeps to the sidewalk), flee, cower, fight, ko, dead. Steering tries headings fanned
// out from the one it wants and takes the first whose next stretch is clear (colliders; road for walkers).

import type { Anim, Look } from "../protocol";

export const NPC_KINDS = ["ped", "cop", "goon", "clerk", "customer", "army"] as const;
export type NpcKind = (typeof NPC_KINDS)[number];
export type NpcMood = "idle" | "walk" | "flee" | "cower" | "fight" | "ko" | "dead";
export type DamageKind = "punch" | "bullet" | "car" | "explosion";

/** What clients know about an NPC (sent once per player in a snapshot, then kept up to date by "npc" events). */
export interface NpcState { id: string; kind: NpcKind; x: number; z: number; ry: number; anim: Anim; hp: number; look: Look; mood: NpcMood; name: string; target?: string }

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
  const offRoad = sidewalk && !w.road(n.x, n.z);
  for (let i = 0; i < FAN.length; i++) {
    const cx = dx * FC[i] - dz * FS[i], cz = dx * FS[i] + dz * FC[i];
    const ax = n.x + cx * look, az = n.z + cz * look;
    if (w.blocked(ax, az, BODY) || (offRoad && w.road(ax, az))) continue;
    n.x += cx * step; n.z += cz * step; n.ry = Math.atan2(cx, cz);
    n.hx = cx; n.hz = cz;
    return true;
  }
  return false;
}

/** One brain step. Returns a one-off event for the host to broadcast. */
export function stepNpc(n: Npc, w: NpcWorld, dt: number, now: number): "wake" | "swing" | null {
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
      steer(n, w, dx, dz, RUN, dt, false);
      return null;
    }
    case "fight": {
      const t = n.target ? w.pos(n.target) : undefined;
      if (!t || now >= n.until) { n.target = undefined; set(n, "walk", "walk", now + 8000); return null; }
      const dx = t.x - n.x, dz = t.z - n.z, d = Math.hypot(dx, dz);
      if (d > SWING_RANGE) { n.anim = "run"; steer(n, w, dx / d, dz / d, CHASE, dt, false); return null; }
      n.anim = "aimMelee";
      n.ry = Math.atan2(dx, dz);
      if (now - n.lastSwing < SWING_MS) return null;
      n.lastSwing = now;
      return "swing";
    }
    case "idle":
      if (now >= n.until) set(n, "walk", "walk", now + 8000 + w.rng() * 12000);
      return null;
    case "walk":
      if (now >= n.until) {
        // Pause a moment, then carry on, sometimes round a corner (roads are axis-aligned).
        if (w.rng() < 0.5) { const s = w.rng() < 0.5 ? 1 : -1, hx = n.hx; n.hx = -n.hz * s; n.hz = hx * s; }
        set(n, "idle", "idle", now + 1500 + w.rng() * 3000);
        return null;
      }
      if (!steer(n, w, n.hx, n.hz, WALK, dt, true)) set(n, "idle", "idle", now + 1000);
      return null;
  }
}
