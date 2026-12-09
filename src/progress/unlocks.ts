// Which cosmetics are free from the start and how the rest are unlocked for good: spend lucky chips
// (earned only from achievements, never bought with money) or earn a specific achievement.
// Pure data + helpers: no DOM, no storage. Ownership itself lives in the achievements store.

import { ACCESSORIES, COLORS, HATS, OUTFITS } from "../../shared/cosmetics";

export type ItemSlot = "hat" | "outfit" | "accessory" | "color";

export interface UnlockRule {
  /** Free for everyone from the start. */
  free?: boolean;
  /** Price in lucky chips. Leave out for achievement-only items. */
  cost?: number;
  /** Earning this achievement unlocks the item for free (in addition to buying it, if it has a cost). */
  achievement?: string;
}

/** Every cosmetic id (colours use their hex string) and how it's unlocked. */
export const UNLOCKS: Record<string, UnlockRule> = {
  // hats
  none: { free: true }, // also the "no accessory" id
  cap: { free: true },
  beanie: { free: true },
  party: { cost: 20 },
  tophat: { cost: 60, achievement: "tourist" },
  cowboy: { cost: 60, achievement: "round5" },
  visor: { cost: 40, achievement: "natural" },
  crown: { achievement: "round10" },
  // outfits
  tee: { free: true },
  hoodie: { free: true },
  vest: { cost: 20 },
  jacket: { cost: 40 },
  suit: { cost: 80, achievement: "regular" },
  tux: { achievement: "whale" },
  // accessories
  shades: { free: true },
  bowtie: { cost: 30, achievement: "pugilist" },
  chain: { cost: 70, achievement: "high_roller" },
  monocle: { cost: 50, achievement: "clutch" },
  // colours: the first seven are free, the last three cost a few chips
  ...Object.fromEntries(COLORS.map((c, i) => [c, i < 7 ? { free: true } : { cost: 15 }])),
};

export interface ItemInfo {
  id: string;
  name: string;
  slot: ItemSlot;
  rule: UnlockRule;
}

const COLOR_NAMES: Record<string, string> = {
  "#5ad1ff": "Sky blue", "#ff6b8b": "Flamingo", "#7dff8a": "Lime", "#ffc83d": "Mustard", "#b48cff": "Lavender",
  "#ff9a3d": "Tangerine", "#f4f4f4": "Chalk", "#3d4a66": "Midnight", "#2fd6b5": "Mint", "#ff4d4d": "Fire engine",
};

/** All cosmetics in display order, with their slot and unlock rule. */
export const ITEMS: ItemInfo[] = [
  ...HATS.map((h) => ({ id: h.id as string, name: h.name as string, slot: "hat" as const })),
  ...OUTFITS.map((o) => ({ id: o.id as string, name: o.name as string, slot: "outfit" as const })),
  ...ACCESSORIES.filter((a) => a.id !== "none").map((a) => ({ id: a.id as string, name: a.name as string, slot: "accessory" as const })),
  ...COLORS.map((c) => ({ id: c as string, name: COLOR_NAMES[c] ?? c, slot: "color" as const })),
].map((it) => ({ ...it, rule: UNLOCKS[it.id] ?? { free: true } }));

export const itemInfo = (id: string): ItemInfo | undefined => ITEMS.find((i) => i.id === id);

/** Unknown ids are treated as free so a new cosmetic never gets stuck locked by accident. */
export const isFree = (id: string) => UNLOCKS[id]?.free ?? !(id in UNLOCKS);

/** Chip price, or undefined if the item can't be bought (free or achievement-only). */
export const priceOf = (id: string): number | undefined => (isFree(id) ? undefined : UNLOCKS[id]?.cost);

/** Items an achievement unlocks directly. */
export const itemsForAchievement = (achievementId: string) => ITEMS.filter((i) => i.rule.achievement === achievementId);

/** Anything that knows which items are owned (the achievements store does). */
export interface Owned {
  isUnlocked(itemId: string): boolean;
}

/** Can the player wear this item right now? */
export const isItemAvailable = (id: string, owned: Owned) => isFree(id) || owned.isUnlocked(id);

/** Short "how do I get it" text for a locked item, e.g. "40 chips or: Natural Twenty-One". */
export function unlockHint(id: string, achievementName?: (achId: string) => string | undefined): string {
  const r = UNLOCKS[id];
  if (!r || r.free) return "Free";
  const parts: string[] = [];
  if (r.cost !== undefined) parts.push(`${r.cost} chips`);
  if (r.achievement) parts.push(`achievement: ${achievementName?.(r.achievement) ?? r.achievement}`);
  return parts.join(" or ");
}

/** The look with any not-owned item swapped for a free default (e.g. after loading an old profile). */
export function sanitizeLook<L extends { color: string; hat: string; outfit: string; accessory: string }>(look: L, owned: Owned): L {
  return {
    ...look,
    color: isItemAvailable(look.color, owned) ? look.color : COLORS[0],
    hat: isItemAvailable(look.hat, owned) ? look.hat : "none",
    outfit: isItemAvailable(look.outfit, owned) ? look.outfit : "tee",
    accessory: isItemAvailable(look.accessory, owned) ? look.accessory : "none",
  };
}
