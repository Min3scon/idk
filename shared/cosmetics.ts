// Character options and the player level each unlocks at. Levels come from quest XP.

export const HATS = [
  { id: "none", name: "No hat", level: 1 },
  { id: "cap", name: "Cap", level: 1 },
  { id: "beanie", name: "Beanie", level: 1 },
  { id: "party", name: "Party hat", level: 2 },
  { id: "tophat", name: "Top hat", level: 3 },
  { id: "cowboy", name: "Cowboy hat", level: 4 },
  { id: "visor", name: "Dealer visor", level: 5 },
  { id: "crown", name: "Crown", level: 8 },
] as const;

export const OUTFITS = [
  { id: "tee", name: "T-shirt", level: 1 },
  { id: "hoodie", name: "Hoodie", level: 1 },
  { id: "vest", name: "Waistcoat", level: 2 },
  { id: "jacket", name: "Bomber jacket", level: 3 },
  { id: "suit", name: "Suit", level: 5 },
  { id: "tux", name: "Gold tux", level: 10 },
] as const;

export const ACCESSORIES = [
  { id: "none", name: "None", level: 1 },
  { id: "shades", name: "Shades", level: 1 },
  { id: "bowtie", name: "Bow tie", level: 2 },
  { id: "chain", name: "Gold chain", level: 4 },
  { id: "monocle", name: "Monocle", level: 6 },
] as const;

export const COLORS = ["#5ad1ff", "#ff6b8b", "#7dff8a", "#ffc83d", "#b48cff", "#ff9a3d", "#f4f4f4", "#3d4a66", "#2fd6b5", "#ff4d4d"] as const;

export type HatId = (typeof HATS)[number]["id"];
export type OutfitId = (typeof OUTFITS)[number]["id"];
export type AccessoryId = (typeof ACCESSORIES)[number]["id"];

/** XP needed to go from `level` to `level + 1`. */
export const xpForLevel = (level: number) => 100 + (level - 1) * 60;
