// The home potion lab (ticket H2): gear bought at the hardware store (an item in your bag) and placed in a home you
// own, like furniture (shared/homes.ts canPlace). Each piece adds to a brew in that home, once per kind, on top of
// the brewing corner and the crew's Copper Cauldron (shared/potions.ts). Pure data and rules.

export const LAB_KINDS = ["lab_cauldron", "lab_bottler", "lab_mixer", "lab_rack", "lab_fridge"] as const;
export type LabKind = (typeof LAB_KINDS)[number];

export interface LabPiece { name: string; price: number; w: number; d: number; h: number; adds: string; bottles?: number; value?: number; stirs?: number }
export const LAB: Record<LabKind, LabPiece> = {
  lab_cauldron: { name: "Bubbling Cauldron", price: 600, w: 1, d: 1, h: 1, adds: "+3 bottles a batch", bottles: 3 },
  lab_bottler: { name: "Bottling Table", price: 450, w: 1.6, d: 0.8, h: 0.9, adds: "+2 bottles a batch", bottles: 2 },
  lab_mixer: { name: "Mixing Station", price: 400, w: 1.4, d: 0.7, h: 1, adds: "2 stirs instead of 3, and never a flat batch", stirs: 1 },
  lab_rack: { name: "Drying Rack", price: 300, w: 1.2, d: 0.5, h: 1.8, adds: "+15% bottle value (dried mix-ins)", value: 0.15 },
  lab_fridge: { name: "Potion Fridge", price: 350, w: 0.8, d: 0.7, h: 1.9, adds: "+10% bottle value (served chilled)", value: 0.1 },
};
/** The Rover's brew station: the chance a brew there draws light heat (home never does). */
export const ROVER_HEAT = 0.25;
export const isLab = (k: unknown): k is LabKind => typeof k === "string" && k in LAB;

/** What a home's lab adds to a brew there. Each kind counts once. */
export function labPower(kinds: readonly string[]): { bottles: number; value: number; stirs: number; minQ: number } {
  const have = new Set(kinds.filter(isLab));
  let bottles = 0, value = 0, stirs = 3;
  for (const k of have) { bottles += LAB[k].bottles ?? 0; value += LAB[k].value ?? 0; stirs -= LAB[k].stirs ?? 0; }
  return { bottles, value: Math.round(value * 100) / 100, stirs, minQ: have.has("lab_mixer") ? 0.5 : 0 };
}
