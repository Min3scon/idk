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
export interface Ware { id: string; name: string; price: number; item?: ItemId; n?: number; look?: [LookSlot, string]; armour?: true; /** shoes: the colourway's hex ("" = as made) */ colour?: string }

const item = (id: ItemId, price: number, n = 1): Ware => ({ id, name: n > 1 ? `${ITEMS[id].name} x${n}` : ITEMS[id].name, price, item: id, n });
const NAMES: Record<string, string> = { "top:suit": "Suit jacket", "bottom:suit": "Suit trousers", "glasses:visor": "Sun visor", ...Object.fromEntries(HATS.map((h) => [`hat:${h.id}`, h.name])) };
const ARMOUR = (price: number): Ware => ({ id: "armour", name: "Body armour", price, armour: true });
const nice = (v: string) => v[0].toUpperCase() + v.slice(1);
/** Shoe shops sell every style in colourways: name -> hex ("" = the shoe as made). */
export const COLOURWAYS: Record<string, string> = {
  Classic: "", Bubblegum: "#ff6b8b", Midnight: "#26346b", Mint: "#8fe0c0", Sunshine: "#ffd23f", Tangerine: "#e0772b",
  Snow: "#f4f4f4", Tar: "#2a2730", Grape: "#6b3fa0", Cherry: "#d7263d", Teal: "#2fa79b", Gold: "#f2b632",
};
export const SHOE_NAMES: Record<string, string> = { sneakers: "Sneakers", boots: "Boots", flipflops: "Flip-flops", dress: "Dress shoes", heels: "Stiletto heels" };
/** One shoe style in some colourways (ids: shoes:<style> for the classic, shoes:<style>:<colourway> for the rest). */
const shoes = (style: string, price: number, ways: string[] = Object.keys(COLOURWAYS)): Ware[] =>
  ways.map((w) => ({ id: w === "Classic" ? `shoes:${style}` : `shoes:${style}:${w.toLowerCase()}`, name: w === "Classic" ? SHOE_NAMES[style] : `${SHOE_NAMES[style]}, ${w}`, price: w === "Classic" ? price : price + 10, look: ["shoes", style] as [LookSlot, string], ...(COLOURWAYS[w] ? { colour: COLOURWAYS[w] } : {}) }));
const looks = (slot: LookSlot, ids: readonly string[], price: number): Ware[] =>
  ids.filter((v) => v !== "none").map((v) => ({ id: `${slot}:${v}`, name: NAMES[`${slot}:${v}`] ?? nice(v), price, look: [slot, v] }));

export const STOCK: Record<ShopKind, Ware[]> = {
  convenience: [item("soda", 3), item("crisps", 4), item("burger", 6), item("ammo_light", 40, 24), item("pickle_brine", 6), item("bubblegum", 8), item("honey", 10)],
  gun: [item("pistol", 400), item("smg", 900), item("shotgun", 800), item("rifle", 1400), item("launcher", 3000),
    item("ammo_light", 30, 24), item("ammo_shell", 36, 12), item("ammo_rifle", 90, 60), item("rocket", 120), { id: "armour", name: "Body armour", price: 250, armour: true }],
  clothes: [...looks("top", TOPS, 45), ...looks("bottom", BOTTOMS, 40), ...looks("hat", HATS.map((h) => h.id), 25), ...looks("glasses", GLASSES, 20)],
  shoes: SHOES.filter((v) => v !== "none").flatMap((v) => shoes(v, 35, ["Classic", "Midnight", "Snow", "Cherry"])),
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

const H = (ids: string, price: number, slot: LookSlot = "hat") => looks(slot, ids.split(" "), price);
const ALL_HATS = HATS.map((h) => h.id).join(" ");
/** Ticket I2: what each named shop sells, to fit its name (Jack: "every shop sells the same things"). Chains that share a
 *  name share their stock; a shop not listed here sells its kind's STOCK. */
export const SHOP_STOCK: Record<string, Ware[]> = {
  // corner shops
  "Quick Stop & Stare": [item("soda", 3), item("crisps", 4), item("energy", 5), item("bubblegum", 8), ...H("shades", 22, "glasses")],
  "Open Most Hours": [item("coffee", 3), item("donut", 4), item("crisps", 4), item("soda", 3), item("ammo_light", 42, 24), item("phone", 130)],
  "The Corner Corner": [...STOCK.convenience],
  "Grab N Dash": [item("hotdog", 5), item("energy", 5), item("crisps", 4), item("soda", 3), item("duffel", 70)],
  "Milk & Regret": [item("milk", 2), item("coffee", 3), item("donut", 4), item("pie", 10), item("honey", 10)],
  "Lotto & Lettuce": [item("lettuce", 2), item("crisps", 4), item("soda", 3), item("pickle_brine", 6), item("ghost_pepper", 22), item("herb", 12)],
  "Pop Inn": [item("soda", 2), item("energy", 5), item("milkshake", 5), item("bubblegum", 7), item("glowberry", 13)],
  "Snack Attack Mart": [item("crisps", 3), item("hotdog", 5), item("nachos", 5), item("donut", 4), item("peanuts", 3), item("ammo_light", 40, 24)],
  "Open 24/7 Sometimes": [item("soda", 4), item("crisps", 5), item("burger", 7), item("coffee", 4), item("ammo_light", 45, 24)],
  // gas stations
  "Gas-o-Rama": [item("hotdog", 5), item("coffee", 3), item("energy", 5), item("crisps", 4), item("soda", 3), item("ammo_light", 40, 24)],
  "LAST CHANCE GAS": [item("energy", 6), item("hotdog", 6), item("peanuts", 3), item("ammo_shell", 40, 12), item("ghost_pepper", 25), item("crowbar", 45)],
  "Last Gas Before Nowhere": [item("coffee", 4), item("hotdog", 6), item("energy", 6), item("moon_salt", 20), item("duffel", 65)],
  "Pump & Circumstance": [item("coffee", 4), item("pie", 11), item("milkshake", 6), item("juice", 5), item("watch", 480)],
  "Fill 'Er Up Phil's": [item("hotdog", 5), item("burger", 7), item("fries", 4), item("milkshake", 5), item("soda", 3)],
  "Petrol Pals": [item("energy", 5), item("hotdog", 5), item("crisps", 4), item("peanuts", 3), item("bat", 65)],
  // gun shops: a budget one, an all-rounder, a heavy one
  "Bang For Your Buck": [item("pistol", 360), item("shotgun", 720), item("smg", 850), item("ammo_light", 26, 24), item("ammo_shell", 32, 12), ARMOUR(230)],
  "Lock, Stock & Bargains": [...STOCK.gun.filter((w) => w.id !== "launcher" && w.id !== "rocket" && w.id !== "smg"), item("crowbar", 40)],
  "Trigger Happy Hour": [item("pistol", 420), item("smg", 900), item("rifle", 1350), item("launcher", 3000), item("ammo_light", 30, 24), item("ammo_rifle", 85, 60), item("rocket", 120), ARMOUR(260)],
  // clothes and shoes
  "Threads of Fortune": [...looks("top", TOPS, 55), ...H("tophat crown cap party", 30), ...H("round", 25, "glasses")],
  "Dressed to Kill Time": [...H("shirt suit hoodie tee", 50, "top"), ...H("suit jeans skirt", 45, "bottom"), ...H("shades round", 22, "glasses"), item("watch", 460)],
  "Wear It Again, Sam": [...looks("top", TOPS, 25), ...looks("bottom", BOTTOMS, 22), ...H("cap beanie cowboy", 15)],
  // Shoe-nami: the big trainer store; Heel Thyself: the high-heel boutique (pink heel on the map)
  "Shoe-nami": [...shoes("sneakers", 28), ...shoes("boots", 34, ["Classic", "Tar", "Snow", "Tangerine", "Midnight", "Cherry"]), ...shoes("flipflops", 12, ["Classic", "Mint", "Sunshine", "Grape", "Cherry"]), ...H("visor", 18, "glasses")],
  "Heel Thyself": [...shoes("heels", 120), ...shoes("dress", 60, ["Classic", "Tar", "Cherry", "Midnight", "Snow", "Gold"])],
  "Hairway to Heaven": [...H("bob quiff ponytail afro buzz bald", 30, "hair"), ...H("round", 20, "glasses")],
  "Mullet Over": [...H("messy mohawk quiff buzz bald", 22, "hair"), ...H("cap", 18)],
  // diners and bars
  "The Greasy Spoonful": [item("burger", 7), item("fries", 4), item("milkshake", 6), item("soda", 3), item("pie", 12)],
  "Eggs-istential Diner": [item("eggs", 6), item("pancakes", 8), item("coffee", 3), item("hashbrown", 4), item("juice", 5)],
  "Hash Brown Town": [item("hashbrown", 3), item("pancakes", 8), item("burger", 8), item("coffee", 3), item("milkshake", 6)],
  "Dinah's Diner": [item("pie", 10), item("coffee", 3), item("milkshake", 6), item("burger", 8), item("waffle", 7)],
  "The Last Chip": [item("grog", 5), item("nachos", 6), item("crisps", 4), item("peanuts", 3), item("root_beer", 4)],
  "Bust Bar": [item("grog", 4), item("root_beer", 3), item("peanuts", 2), item("soda", 3)],
  "Dead Man's Hand Tavern": [item("grog", 6), item("root_beer", 5), item("pie", 10), item("peanuts", 3)],
  // the rest
  "Bling Thing Jewellers": [item("watch", 440), item("jewel", 700), item("gold_bar", 2400), ...H("crown", 900), ...H("round", 120, "glasses")],
  "Pawn Again": [...STOCK.pawn, item("phone", 90), item("painting", 260), item("pistol", 450)],
  "Grow Your Own Way": [...STOCK.garden, item("lettuce", 2)],
  // plain high-street shops, by their sign
  "Bank of Mattress": [item("duffel", 55), item("watch", 330), item("soda", 3)],
  "Big Hat Emporium": H(ALL_HATS, 28),
  "Bob's Discount Lawyers": [item("coffee", 3), item("phone", 110), item("donut", 4)],
  "Brew-ha-ha Coffee": [item("coffee", 3), item("donut", 4), item("milkshake", 5), item("pie", 9), item("honey", 9)],
  "Bubble Tea Trouble": [item("bubble_tea", 5), item("bubblegum", 8), item("glowberry", 12), item("juice", 5)],
  "Cheap Wigs": looks("hair", HAIRS, 15),
  "Clown College": [...H("party", 12), item("pie", 8), item("bubblegum", 6), ...H("round", 15, "glasses"), item("soda", 3)],
  "Copy Shop Copy Shop": [item("phone", 115), item("coffee", 3), item("crisps", 4), item("soda", 3)],
  "Discount Dentist": [item("bubblegum", 5), item("soda", 2), item("crisps", 3), item("donut", 3)],
  "Donut Disturb": [item("donut", 3), item("coffee", 3), item("milk", 2), item("milkshake", 5)],
  "Fried Everything": [item("fries", 3), item("hotdog", 5), item("burger", 6), item("donut", 4), item("nachos", 5)],
  "Gym & Tonic": [item("protein", 5), item("energy", 4), item("juice", 4), ...H("tank", 30, "top"), ...H("trackies", 30, "bottom")],
  "Hot Dog Hotline": [item("hotdog", 4), item("soda", 3), item("fries", 4), item("phone", 120)],
  "Insurance Maybe": [ARMOUR(280), item("coffee", 3), item("phone", 125)],
  "Juice Is Loose": [item("juice", 4), item("glowberry", 12), item("honey", 10), item("lettuce", 2)],
  "Knit Wits": [...H("beanie", 18), ...H("puffer", 50, "top"), ...H("hoodie", 40, "top")],
  "Lamps & Lamps": [item("glowberry", 12), item("thunder_tabs", 15), item("cosmic_dust", 32), item("phone", 120)],
  "Llama Laundromat": [...H("tee", 20, "top"), ...H("jeans", 20, "bottom"), ...H("shorts", 18, "bottom"), item("soda", 3)],
  "Loans Loans Loans": [item("duffel", 65), item("watch", 320), item("coffee", 3)],
  "Mattress Mountain": [item("milk", 2), item("honey", 9), item("coffee", 4)],
  "Moustache Museum": [...H("round", 20, "glasses"), ...H("tophat", 30), item("soda", 3)],
  "Nacho Average Store": [item("nachos", 4), item("ghost_pepper", 18), item("soda", 3), item("crisps", 4)],
  "Nail It Salon": [...H("shades", 22, "glasses"), ...H("bob ponytail", 25, "hair"), item("bubblegum", 8)],
  "Pet Rocks Unlimited": [item("pet_rock", 8), item("moon_salt", 18), item("crowbar", 40)],
  "Pizza Pizzazz": [item("pizza", 4), item("soda", 3), item("ghost_pepper", 20), item("milkshake", 5)],
  "Psychic (Closed)": [item("cosmic_dust", 28), item("moon_salt", 16), item("thunder_tabs", 14)],
  "Rent-a-Goat": [item("milk", 3), item("lettuce", 1), item("honey", 9)],
  "Second Hand First Rate": [item("bat", 45), item("watch", 280), ...H("puffer", 20, "top"), ...shoes("boots", 18, ["Classic"]), item("phone", 80)],
  "Socks & Regret": [...SHOES.filter((v) => v !== "none" && v !== "heels").flatMap((v) => shoes(v, 25, ["Classic", "Grape", "Teal"])), ...H("shorts", 15, "bottom")],
  "Spoons R Us": [item("pie", 9), item("milkshake", 5), item("honey", 9)],
  "Taco 'Bout It": [item("taco", 4), item("nachos", 5), item("ghost_pepper", 18), item("soda", 3)],
  "Tattoos & Apologies": [...H("tank", 25, "top"), ...H("shades", 20, "glasses"), item("bubblegum", 7), item("pie", 9)],
  "Tax Advice (Probably)": [item("coffee", 3), item("phone", 125), item("duffel", 70)],
  "The Velvet Painting Gallery": [item("painting", 300), item("watch", 460), ...H("tophat", 35)],
  "Vacuum Sales (Sucks)": [item("duffel", 55), item("crowbar", 45), item("phone", 100)],
  "Waffle Shuffle": [item("waffle", 4), item("pancakes", 7), item("coffee", 3), item("honey", 9)],
  "Wok This Way": [item("noodles", 5), item("ghost_pepper", 18), item("juice", 4), item("soda", 3)],
};

/** What this shop sells: its own list by name, else its kind's. Empty when it isn't a shop. */
export function stockOf(it: Pick<Interior, "kind" | "sub" | "name">): Ware[] {
  const k = shopKindOf(it);
  return k ? SHOP_STOCK[it.name] ?? STOCK[k] : [];
}
/** Any ware by id (its name, for the "bought" toast). */
export const wareById = (id: string) => [...Object.values(STOCK), ...Object.values(SHOP_STOCK)].flat().find((w) => w.id === id);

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
