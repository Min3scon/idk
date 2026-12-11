// Street robbing (ticket ROB1, research docs/research/robbing-police-empire.md section 1). Pure rules shared by the
// host (shared/room/robbing.ts) and the pickpocket minigame (src/game/systems/robbing.ts).
// Schedule 1's pickpocketing: sneak up behind someone, an arrow sweeps a bar, one green zone per thing in their
// pockets (rarer = narrower), stop on green to take it, red and they notice. GTA's mugging: aim a weapon at someone
// and most put their hands up and hand over their cash; some run, fight back or scream for the police.

import type { ItemId } from "./items";
import type { Person } from "./npc/life";

/** Reach for a pinch, and how far round their back you must be: outside a 120 degree view cone. */
export const PINCH_R = 1.6, BEHIND_DOT = 0.5;
/** One sweep of the arrow across the bar; a round with no stop ends after ROUND_MS (they walk on). */
export const PASS_MS = 1200, ROUND_MS = 7000;
/** The host takes a stop up to this many ms behind its own clock (the round trip). */
export const LAG_MS = 600;
/** Aim a weapon at someone this close to mug them; hands up this long before they hand it over. */
export const MUG_R = 8, HAND_MS = 1200;
/** Knocked-out passers-by sleep this long (stars and snores): time to go through their pockets. */
export const STREET_KO_MS = 20_000;
/** A victim remembers you this long and phones the police if they see you within GRUDGE_R; a call takes CALL_MS. */
export const GRUDGE_MS = 240_000, GRUDGE_R = 14, CALL_MS = 3000;

/** One thing in someone's pockets. r: 0 common, 1 uncommon, 2 rare (narrower green zone). */
export interface Loot { id: ItemId | "cash"; n: number; r: 0 | 1 | 2 }
export const ZONE_W = [0.14, 0.11, 0.08] as const;

const FOOD: ItemId[] = ["soda", "crisps", "donut", "hotdog", "coffee", "peanuts"];
const HERBS: ItemId[] = ["herb", "honey", "bubblegum", "pickle_brine"];
const RARE_HERBS: ItemId[] = ["moon_salt", "cosmic_dust", "ghost_pepper"];
const pick = <T>(a: readonly T[], r: number) => a[Math.min(a.length - 1, Math.floor(r * a.length))];

/** What someone carries (rolled once per person): their cash, maybe a snack, a potion ingredient (sometimes a rare
 *  one), a phone to pawn, rarely a gold watch. Cops carry a donut and spare rounds. */
export function pocketsFor(cash: number, cop: boolean, rng: () => number): Loot[] {
  const out: Loot[] = [];
  if (cash > 0) out.push({ id: "cash", n: Math.round(cash), r: cash >= 80 ? 1 : 0 });
  if (cop) {
    out.push({ id: "donut", n: 1, r: 0 });
    if (rng() < 0.6) out.push({ id: "ammo_light", n: 12, r: 1 });
    return out;
  }
  if (rng() < 0.4) out.push({ id: pick(FOOD, rng()), n: 1, r: 0 });
  const h = rng();
  if (h < 0.08) out.push({ id: pick(RARE_HERBS, rng()), n: 1, r: 2 });
  else if (h < 0.35) out.push({ id: pick(HERBS, rng()), n: 1 + Math.floor(rng() * 2), r: 0 });
  if (rng() < 0.22) out.push({ id: "stolen_phone", n: 1, r: 1 });
  if (rng() < 0.05) out.push({ id: "watch", n: 1, r: 2 });
  return out;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
/** One green zone per item, [centre, width] on a 0..1 bar, each inside its own slice (under its item). Cops are 2%
 *  harder; a crewmate chatting to the target makes every zone 5% wider. */
export function zonesFor(loot: readonly Loot[], o: { cop: boolean; distracted: boolean }, rng: () => number): [number, number][] {
  const slot = 1 / Math.max(1, loot.length);
  return loot.map((l, i) => {
    const w = Math.min(slot * 0.95, Math.max(0.04, ZONE_W[l.r] - (o.cop ? 0.02 : 0) + (o.distracted ? 0.05 : 0)));
    return [r3((i + 0.5) * slot + (rng() - 0.5) * (slot - w) * 0.8), r3(w)];
  });
}

/** Where the arrow is (0..1) ms into a round: across and back, PASS_MS each way. */
export function sweep(ms: number): number {
  const t = (Math.max(0, ms) / PASS_MS) % 2;
  return t < 1 ? t : 2 - t;
}

/** The zone the arrow stopped in, or -1 (red). */
export const zoneAt = (zones: readonly (readonly [number, number])[], pos: number) => zones.findIndex(([c, w]) => Math.abs(pos - c) <= w / 2);

export type Caught = "glare" | "call" | "fight";
/** They felt your hand: a glare and off they stomp, a phone call to the police (facing you), or a slap fight. */
export function caughtReply(p: Person | undefined, rng: () => number): Caught {
  const r = rng(), t = p?.temper;
  if (t === "brave" || (t === "grumpy" && r < 0.5)) return "fight";
  if (t === "nervous") return r < 0.4 ? "call" : "glare";
  if (t === "chatty") return r < 0.6 ? "call" : "glare";
  return r < 0.5 ? "glare" : r < 0.8 ? "call" : "fight";
}

export type Mugged = "comply" | "run" | "fight" | "draw" | "scream";
/** A weapon pointed at them: most put their hands up and pay; the armed draw, the brave fight, some run or scream. */
export function muggedReply(p: Person | undefined, rng: () => number): Mugged {
  if (!p) return rng() < 0.7 ? "comply" : "run";
  if (p.armed) return "draw";
  const r = rng();
  switch (p.temper) {
    case "brave": return "fight";
    case "shady": return r < 0.5 ? "fight" : "run";
    case "grumpy": return r < 0.5 ? "run" : "comply";
    case "chatty": return r < 0.5 ? "scream" : "comply";
    case "nervous": return r < 0.15 ? "scream" : "comply";
    default: return r < 0.75 ? "comply" : "run";
  }
}

/** Night (21:00-05:00): fewer eyes, and the ones about see less. */
export const isNight = (hour: number) => hour >= 21 || hour < 5;
/** Does someone dist m from a pinch notice it? facing = how much they face the thief (-1..1). Cops always do when
 *  close and looking; a bystander sometimes, closer at night. */
export function spots(cop: boolean, dist: number, facing: number, night: boolean, rng: () => number): boolean {
  if (cop) return facing > 0 && dist < (night ? 8 : 12);
  return facing > 0.3 && dist < (night ? 4 : 7) && rng() < 0.35;
}

export const LINES = {
  glare: ["Hey! Hands OFF!", "Excuse me?! Those are MY pockets!", "Did you just... unbelievable.", "Not today, sticky fingers!"],
  call: ["Police! Someone's in my pockets!", "Hello, police? A pickpocket! Right here!", "I'm calling the cops on you!"],
  fight: ["Oh, you picked the WRONG pocket.", "Put 'em up, thief!", "Right. Slap fight. Now."],
  spotted: ["Pickpocket! PICKPOCKET!", "I saw that! Police!", "Oi! That's not your wallet!"],
  copSaw: ["Oi! I saw that!", "Hands where I can see them, sticky fingers!"],
  comply: ["Okay okay! Don't hurt me!", "Take it! Just take it!", "Not the face! Here!"],
  paid: ["That's all I've got! I swear!", "Here! My lunch money!", "Take it and go!"],
  run: ["Nope! Nope nope nope!", "Not today!", "Byeee!"],
  scream: ["HEEELP! POLICE!", "MUGGER! MUGGER!", "SOMEBODY CALL THE COPS!"],
  again: ["I already gave you everything!", "My pockets are EMPTY!", "Leave me alone!"],
  wake: ["Ugh... my head... YOU!", "Wha-? You! I'll remember your face!", "Ow... hey! Come back here!"],
  grudge: ["It's YOU! Police! That's the thief!", "Hey! You robbed me! Police!", "That's them! The pickpocket!"],
} as const;
