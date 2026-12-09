// Player stats, in-run upgrades (picked on level-up) and permanent upgrades (bought with coins).
// Charlie: add and balance upgrades here.

import type { Save } from "./save";

export interface Stats {
  maxHp: number;
  speed: number;
  fireDelayMs: number;
  damage: number;
  bulletSpeed: number;
  projectiles: number;
  pickupRadius: number;
  coinMult: number;
}

const base: Stats = {
  maxHp: 5,
  speed: 190,
  fireDelayMs: 450,
  damage: 1,
  bulletSpeed: 460,
  projectiles: 1,
  pickupRadius: 130,
  coinMult: 1,
};

export interface Upgrade {
  name: string;
  description: string;
  apply: (s: Stats) => void;
}

/** Offered three at a time on level-up during a run. */
export const runUpgrades: Upgrade[] = [
  { name: "Rapid fire", description: "Shoot 20% faster", apply: (s) => (s.fireDelayMs *= 0.8) },
  { name: "Heavy shot", description: "+50% damage", apply: (s) => (s.damage *= 1.5) },
  { name: "Split shot", description: "+1 projectile", apply: (s) => (s.projectiles += 1) },
  { name: "Quick feet", description: "Move 15% faster", apply: (s) => (s.speed *= 1.15) },
  { name: "Magnet", description: "Pull XP from further away", apply: (s) => (s.pickupRadius += 50) },
  { name: "Tough", description: "+2 max HP and heal", apply: (s) => (s.maxHp += 2) },
  { name: "Velocity", description: "Bullets fly 25% faster", apply: (s) => (s.bulletSpeed *= 1.25) },
];

export interface PermUpgrade {
  id: string;
  name: string;
  description: string;
  baseCost: number;
  max: number;
  apply: (s: Stats, level: number) => void;
}

/** Bought in the menu with coins; they last forever. This is the main reason to play "one more run". */
export const permUpgrades: PermUpgrade[] = [
  { id: "vitality", name: "Vitality", description: "+1 max HP", baseCost: 20, max: 5, apply: (s, l) => (s.maxHp += l) },
  { id: "power", name: "Power", description: "+15% damage", baseCost: 25, max: 10, apply: (s, l) => (s.damage *= 1 + 0.15 * l) },
  { id: "haste", name: "Haste", description: "+6% fire rate", baseCost: 30, max: 8, apply: (s, l) => (s.fireDelayMs *= Math.pow(0.94, l)) },
  { id: "greed", name: "Greed", description: "+20% coins", baseCost: 40, max: 5, apply: (s, l) => (s.coinMult += 0.2 * l) },
  { id: "reach", name: "Reach", description: "+20 pickup range", baseCost: 15, max: 5, apply: (s, l) => (s.pickupRadius += 20 * l) },
];

export const permCost = (u: PermUpgrade, level: number) => Math.round(u.baseCost * Math.pow(1.6, level));

export function startingStats(save: Save): Stats {
  const s = { ...base };
  for (const u of permUpgrades) {
    const level = save.perm[u.id] ?? 0;
    if (level > 0) u.apply(s, level);
  }
  return s;
}
