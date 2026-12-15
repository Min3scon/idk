// Character creator slots (ticket A2, DECISIONS 0007). The Look keeps its old fields (colour, hat, outfit,
// accessory) so old saves and old clients still work; the new optional slots win when present.
// Pure: validation for the room join / set_look path, old-look migration and nice random looks.
import { ACCESSORIES, COLORS, HATS, OUTFITS } from "./cosmetics";
import type { Look } from "./protocol";

export const BODIES = ["bean", "tall", "round"] as const;
export const EYES = ["dot", "shiny", "sleepy", "angry", "wide", "star"] as const;
export const MOUTHS = ["smile", "grin", "flat", "open", "smirk", "gap"] as const;
export const HAIRS = ["bald", "buzz", "messy", "quiff", "bob", "ponytail", "afro", "mohawk"] as const;
export const TOPS = ["none", "tee", "hoodie", "shirt", "tank", "puffer", "suit"] as const;
export const BOTTOMS = ["none", "jeans", "shorts", "trackies", "skirt", "suit"] as const;
export const SHOES = ["none", "sneakers", "boots", "flipflops", "dress", "heels"] as const;
export const GLASSES = ["none", "shades", "round", "visor"] as const;
export type BodyId = (typeof BODIES)[number];
export type EyesId = (typeof EYES)[number];
export type MouthId = (typeof MOUTHS)[number];
export type HairId = (typeof HAIRS)[number];
export type TopId = (typeof TOPS)[number];
export type BottomId = (typeof BOTTOMS)[number];
export type ShoesId = (typeof SHOES)[number];
export type GlassesId = (typeof GLASSES)[number];
/** hat: paints the hat this colour (police caps; POL4). shoes: the shoes' main colour (shoe shops); unset = as made. */
export interface LookColors { skin: string; top: string; bottom: string; hair?: string; hat?: string; shoes?: string }

export const SKINS = [...COLORS, "#f1b98a", "#c98a5e", "#8d5a3b", "#ffd8b8"] as const;
export const CLOTH_COLORS = ["#ff6b8b", "#3b7dd8", "#ffd23f", "#2fa79b", "#6b3fa0", "#e0772b", "#4a6a9a", "#26346b", "#f4f4f4", "#3a3742", "#8fe0c0", "#d7263d"] as const;
export const HAIR_COLORS = ["#3b2418", "#1d1a22", "#c9762e", "#f2d27a", "#6b3b22", "#e8e2d0", "#4caf50", "#ff6fb0"] as const;

/** Every slot filled in: what the avatar actually wears. */
export interface Outfit {
  body: BodyId; eyes: EyesId; mouth: MouthId; hair: HairId; hat: Look["hat"]; top: TopId; bottom: BottomId;
  shoes: ShoesId; glasses: GlassesId; skin: string; topColor: string; bottomColor: string; hairColor: string; hatColor: string;
  /** "" = the shoes' own colour. */
  shoeColor: string;
}

const OLD_OUTFITS: Record<Look["outfit"], [TopId, BottomId, string, string]> = {
  tee: ["tee", "jeans", "#f6f6f0", "#4a6a9a"],
  hoodie: ["hoodie", "trackies", "#8a5cf0", "#3a3742"],
  vest: ["shirt", "jeans", "#ffffff", "#4a6a9a"],
  jacket: ["puffer", "jeans", "#5f7a3a", "#3a3742"],
  suit: ["suit", "suit", "#243052", "#243052"],
  tux: ["suit", "suit", "#f2c230", "#151515"],
};
const OLD_GLASSES: Partial<Record<Look["accessory"], GlassesId>> = { shades: "shades", monocle: "round" };

const HEX = /^#[0-9a-f]{6}$/i;
const isHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);
const SLOTS = { body: BODIES, eyes: EYES, mouth: MOUTHS, hair: HAIRS, top: TOPS, bottom: BOTTOMS, shoes: SHOES, glasses: GLASSES } as const;

/** A clean copy of a look from the network or storage, or null if any field is wrong. */
export function normalizeLook(l: unknown): Look | null {
  if (!l || typeof l !== "object") return null;
  const o = l as Record<string, unknown>;
  if (!isHex(o.color) || !oneOf(HATS.map((h) => h.id), o.hat) || !oneOf(OUTFITS.map((h) => h.id), o.outfit)
    || !oneOf(ACCESSORIES.map((h) => h.id), o.accessory)) return null;
  const out: Record<string, unknown> = { color: o.color, hat: o.hat, outfit: o.outfit, accessory: o.accessory };
  for (const [k, list] of Object.entries(SLOTS)) {
    if (o[k] === undefined) continue;
    if (!oneOf(list, o[k])) return null;
    out[k] = o[k];
  }
  if (o.colors !== undefined) {
    const c = o.colors as Record<string, unknown> | null;
    if (!c || typeof c !== "object" || !isHex(c.skin) || !isHex(c.top) || !isHex(c.bottom) || (c.hair !== undefined && !isHex(c.hair)) || (c.hat !== undefined && !isHex(c.hat))
      || (c.shoes !== undefined && !isHex(c.shoes))) return null;
    out.colors = { skin: c.skin, top: c.top, bottom: c.bottom, ...(c.hair !== undefined ? { hair: c.hair } : {}), ...(c.hat !== undefined ? { hat: c.hat } : {}), ...(c.shoes !== undefined ? { shoes: c.shoes } : {}) };
  }
  return out as unknown as Look;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Fill every slot: new fields first, else mapped from the old outfit / accessory / colour. */
export function resolveLook(l: Look): Outfit {
  const [top, bottom, topColor, bottomColor] = OLD_OUTFITS[l.outfit] ?? OLD_OUTFITS.tee;
  return {
    body: l.body ?? "bean", eyes: l.eyes ?? "shiny", mouth: l.mouth ?? "grin", hair: l.hair ?? "messy", hat: l.hat,
    top: l.top ?? top, bottom: l.bottom ?? bottom, shoes: l.shoes ?? "sneakers", glasses: l.glasses ?? OLD_GLASSES[l.accessory] ?? "none",
    skin: l.colors?.skin ?? l.color, topColor: l.colors?.top ?? topColor, bottomColor: l.colors?.bottom ?? bottomColor,
    hairColor: l.colors?.hair ?? HAIR_COLORS[hash(l.color) % 6], hatColor: l.colors?.hat ?? "", shoeColor: l.colors?.shoes ?? "",
  };
}

/** A look with one slot changed (shops, try-on). For shoes, colour = their colourway ("" or none = as made). */
export function withSlot(l: Look, slot: "top" | "bottom" | "shoes" | "glasses" | "hat" | "hair", value: string, colour?: string): Look {
  const out = { ...l, [slot]: value } as Look;
  if (slot !== "shoes") return out;
  const o = resolveLook(l), { shoes: _, ...rest } = l.colors ?? { skin: o.skin, top: o.topColor, bottom: o.bottomColor, hair: o.hairColor };
  out.colors = colour ? { ...rest, shoes: colour } : rest;
  return out;
}

/** What witnesses remember about your clothes (wanted ticket): hat, top, bottom, shoes, glasses and their colours.
 *  Faces and hair don't count. Change any of it out of sight and the police lose you faster. */
export function outfitSignature(l: Look): string {
  const o = resolveLook(l);
  return [o.hat, o.top, o.topColor, o.bottom, o.bottomColor, o.shoes, o.shoeColor, o.glasses].join("|");
}

/** A random, fully dressed look (level-1 hats only) for new players and the creator's Randomise. */
export function randomLook(rand: () => number = Math.random): Look {
  const pick = <T>(list: readonly T[]) => list[Math.floor(rand() * list.length) % list.length];
  const skin = pick(SKINS);
  return {
    color: skin, hat: pick(["none", "none", "cap", "beanie"] as const), outfit: "tee", accessory: "none",
    body: pick(BODIES), eyes: pick(EYES), mouth: pick(MOUTHS), hair: pick(HAIRS),
    top: pick(TOPS.slice(1)), bottom: pick(BOTTOMS.slice(1)), shoes: pick(SHOES.slice(1)),
    glasses: rand() < 0.7 ? "none" : pick(GLASSES.slice(1)),
    colors: { skin, top: pick(CLOTH_COLORS), bottom: pick(CLOTH_COLORS), hair: pick(HAIR_COLORS) },
  };
}
