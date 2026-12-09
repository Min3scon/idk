// The player's own profile, kept in this browser: name, look, level and XP (quests give XP, levels unlock cosmetics).

import { ACCESSORIES, COLORS, HATS, OUTFITS, xpForLevel } from "../shared/cosmetics";
import type { Look } from "../shared/protocol";

const KEY = "lucky-lobby-profile-v1";

export interface Profile {
  name: string;
  look: Look;
  level: number;
  /** XP towards the next level. */
  xp: number;
  bestNight: number;
}

const randomOf = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

function fresh(): Profile {
  return {
    name: "",
    look: { color: randomOf(COLORS), hat: randomOf(HATS.filter((h) => h.level === 1)).id, outfit: "tee", accessory: "none" },
    level: 1,
    xp: 0,
    bestNight: 0,
  };
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...fresh(), ...JSON.parse(raw) };
  } catch {
    // corrupted or blocked storage: start fresh
  }
  return fresh();
}

export function saveProfile(p: Profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // storage blocked (private mode): progress just won't persist
  }
}

/** Adds XP; returns the names of cosmetics unlocked by any level-ups. */
export function addXp(p: Profile, xp: number): { levels: number; unlocked: string[] } {
  p.xp += xp;
  let levels = 0;
  const unlocked: string[] = [];
  while (p.xp >= xpForLevel(p.level)) {
    p.xp -= xpForLevel(p.level);
    p.level++;
    levels++;
    for (const item of [...HATS, ...OUTFITS, ...ACCESSORIES]) if (item.level === p.level) unlocked.push(item.name);
  }
  saveProfile(p);
  return { levels, unlocked };
}
