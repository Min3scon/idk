// Shops (ticket 14): what every kind of shop sells, at what price, and the numbers behind robbing its till.
// Pure data + tiny pure rules; the host module (shared/room/shops.ts) enforces them. Play money only.

import { HATS } from "../cosmetics";
import type { Interior } from "../interiors";
import { ITEMS, type ItemId, type ItemKind } from "../items";
import { LAB, LAB_KINDS } from "../lab";
import { BOTTOMS, GLASSES, HAIRS, SHOES, TOPS } from "../look";

export type ShopKind = "convenience" | "gun" | "clothes" | "shoes" | "diner" | "bar" | "jeweller" | "barber" | "pawn" | "garden" | "hardware";
export type LookSlot = "top" | "bottom" | "shoes" | "glasses" | "hat" | "hair";
/** One thing on sale: an item (n per purchase), a piece of clothing / hairstyle (put on at once), or armour. */
export interface Ware { id: string; name: string; price: number; item?: ItemId; n?: number; look?: [LookSlot, string]; armour?: true }

const item = (id: ItemId, price: number, n = 1): Ware => ({ id, name: n > 1 ? `${ITEMS[id].name} x${n}` : ITEMS[id].name, price, item: id, n });
const NAMES: Record<string, string> = { "top:suit": "Suit jacket", "bottom:suit": "Suit trousers", "glasses:visor": "Sun visor", ...Object.fromEntries(HATS.map((h) => [`hat:${h.id}`, h.name])) };
const nice = (v: string) => v[0].toUpperCase() + v.slice(1);
const looks = (slot: LookSlot, ids: readonly string[], price: number): Ware[] =>
  ids.filter((v) => v !== "none").map((v) => ({ id: `${slot}:${v}`, name: NAMES[`${slot}:${v}`] ?? nice(v), price, look: [slot, v] }));

export const STOCK: Record<ShopKind, Ware[]> = {
  convenience: [item("soda", 3), item("crisps", 4), item("burger", 6), item("ammo_light", 40, 24), item("pickle_brine", 6), item("bubblegum", 8), item("honey", 10)],
  gun: [item("pistol", 400), item("smg", 900), item("shotgun", 800), item("rifle", 1400), item("launcher", 3000),
    item("ammo_light", 30, 24), item("ammo_shell", 36, 12), item("ammo_rifle", 90, 60), item("rocket", 120), { id: "armour", name: "Body armour", price: 250, armour: true }],
  clothes: [...looks("top", TOPS, 45), ...looks("bottom", BOTTOMS, 40), ...looks("hat", HATS.map((h) => h.id), 25), ...looks("glasses", GLASSES, 20)],
  shoes: looks("shoes", SHOES, 35),
  barber: looks("hair", HAIRS, 30),
  diner: [item("burger", 8), item("pie", 12), item("soda", 3)],
  bar: [item("grog", 5), item("soda", 3), item("crisps", 4)],
  jeweller: [item("watch", 440), item("jewel", 700)],
  pawn: [item("bat", 50), item("knife", 70), item("crowbar", 35), item("watch", 300)],
  garden: [item("herb", 10), item("shroom", 15), item("glowberry", 12), item("thunder_tabs", 15), item("moon_salt", 18), item("cosmic_dust", 30), item("ghost_pepper", 20), item("honey", 10)], // potion mix-ins (P1)
  hardware: [item("crowbar", 40), item("bat", 60), item("phone", 120), item("duffel", 60), ...LAB_KINDS.map((k) => item(k, LAB[k].price))], // + home lab gear (H2)
};

const KINDS = new Set(Object.keys(STOCK));
/** The shop an interior is, or null. Gas stations and plain shops sell snacks (nothing is fake: DECISIONS 0008). */
export function shopKindOf(it: Pick<Interior, "kind" | "sub">): ShopKind | null {
  if (it.kind === "diner" || it.kind === "bar") return it.kind;
  if (it.kind !== "shop") return null;
  return it.sub && KINDS.has(it.sub) ? (it.sub as ShopKind) : "convenience";
}

// ---------------------------------------------------------------- robbing the till

/** Cash in the till, and the chance the clerk grabs the shotgun under the counter instead (brave clerks: double). */
export const TILL: Record<ShopKind, { cash: [number, number]; fight: number }> = {
  convenience: { cash: [150, 400], fight: 0.15 }, gun: { cash: [300, 600], fight: 0.6 }, clothes: { cash: [250, 550], fight: 0.05 },
  shoes: { cash: [200, 450], fight: 0.05 }, diner: { cash: [120, 300], fight: 0.1 }, bar: { cash: [200, 500], fight: 0.3 },
  jeweller: { cash: [700, 1400], fight: 0.1 }, barber: { cash: [80, 220], fight: 0.1 }, pawn: { cash: [400, 900], fight: 0.4 },
  garden: { cash: [100, 260], fight: 0.05 }, hardware: { cash: [150, 350], fight: 0.25 },
};
/** The jeweller's alarm is silent: no bell, the police just turn up. */
export const SILENT = new Set<ShopKind>(["jeweller"]);
/** Robbing range from the till, and the counter range for shopping. */
export const ROB_R = 6, COUNTER_R = 3.5;
/** Bag fill per second: slow while you only threaten, up to 3x after aiming steadily for AIM_FULL_MS. */
export const FILL_PER_S = 1 / 12, AIM_FULL_MS = 4000;
export const fillRate = (aimMs: number) => FILL_PER_S * (1 + (2 * Math.min(aimMs, AIM_FULL_MS)) / AIM_FULL_MS);
/** A robbery with no word from the robber this long is over (they left, lagged out or gave up). */
export const ROB_IDLE_MS = 2000;
/** The alarm company calls the police this long after the robbery starts. */
export const ALARM_MS = 6000;
/** A duffel bag holds more of the till. */
export const DUFFEL_BONUS = 1.25;
export const fightsBack = (kind: ShopKind, brave: boolean, roll: number) => roll < Math.min(1, TILL[kind].fight * (brave ? 2 : 1));

// ---------------------------------------------------------------- the pawn shop

/** Share of an item's value the pawn shop pays, by kind (valuables are what it's for). */
export const SELL_RATE: Partial<Record<ItemKind, number>> = { valuable: 0.6, weapon: 0.4, tool: 0.4 };
export const pawnPrice = (id: ItemId) => Math.floor(ITEMS[id].value * (SELL_RATE[ITEMS[id].kind] ?? 0));

/** A Fizzy Grog makes the camera wobble (and you hiccup) this long. */
export const TIPSY_MS = 30_000;
