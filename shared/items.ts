// Item definitions and the inventory messages (contract between the host inventory, ticket I1, and the hotbar /
// backpack UI, ticket U1: .scratch/open-world/issues/I1-inventory.md "Split"). Cash is not an item (wallet).
// `icon` names a glyph in src/hud/icons.ts (ITEM_ICON); weapon items use their weapon id.

import type { WeaponId } from "./combat/weapons";

export type ItemKind = "weapon" | "ammo" | "potion" | "ingredient" | "valuable" | "food" | "tool" | "key";
export interface ItemDef { name: string; kind: ItemKind; stack: number; model?: string; icon: string; value: number }

export const ITEMS = {
  bat: { name: "Bat", kind: "weapon", stack: 1, icon: "bat", value: 60 },
  knife: { name: "Knife", kind: "weapon", stack: 1, icon: "knife", value: 80 },
  pistol: { name: "Pistol", kind: "weapon", stack: 1, icon: "pistol", value: 400 },
  smg: { name: "SMG", kind: "weapon", stack: 1, icon: "smg", value: 900 },
  shotgun: { name: "Shotgun", kind: "weapon", stack: 1, icon: "shotgun", value: 800 },
  rifle: { name: "Rifle", kind: "weapon", stack: 1, icon: "rifle", value: 1400 },
  launcher: { name: "Launcher", kind: "weapon", stack: 1, icon: "launcher", value: 3000 },
  ammo_light: { name: "Pistol rounds", kind: "ammo", stack: 250, icon: "ammo", value: 1 },
  ammo_shell: { name: "Shells", kind: "ammo", stack: 60, icon: "ammo", value: 3 },
  ammo_rifle: { name: "Rifle rounds", kind: "ammo", stack: 180, icon: "ammo", value: 2 },
  rocket: { name: "Rocket", kind: "ammo", stack: 5, icon: "rocket", value: 120 },
  potion: { name: "Potion", kind: "potion", stack: 10, icon: "potion", value: 50 },
  // potion mix-ins (P1, shared/potions.ts): goofy and school-safe; Gerald's Garden Supply / shops sell them (14)
  herb: { name: "Swamp Mint", kind: "ingredient", stack: 20, icon: "leaf", value: 8 },
  shroom: { name: "Glowcap Toadstool", kind: "ingredient", stack: 20, icon: "shroom", value: 12 },
  glowberry: { name: "Glowberry Syrup", kind: "ingredient", stack: 20, icon: "potion", value: 12 },
  thunder_tabs: { name: "Thunder Fizz Tablets", kind: "ingredient", stack: 20, icon: "gem", value: 15 },
  moon_salt: { name: "Moon Salt", kind: "ingredient", stack: 20, icon: "gem", value: 18 },
  pickle_brine: { name: "Pickle Brine", kind: "ingredient", stack: 20, icon: "can", value: 6 },
  bubblegum: { name: "Bubble Gum Extract", kind: "ingredient", stack: 20, icon: "potion", value: 8 },
  cosmic_dust: { name: "Cosmic Dust", kind: "ingredient", stack: 20, icon: "gem", value: 30 },
  honey: { name: "Grandma's Honey", kind: "ingredient", stack: 20, icon: "can", value: 10 },
  ghost_pepper: { name: "Spicy Ghost Pepper", kind: "ingredient", stack: 20, icon: "leaf", value: 20 },
  watch: { name: "Gold watch", kind: "valuable", stack: 5, icon: "watch", value: 220 },
  jewel: { name: "Jewel", kind: "valuable", stack: 10, icon: "gem", value: 350 },
  gold_bar: { name: "Gold bar", kind: "valuable", stack: 3, icon: "bar", value: 1200 },
  burger: { name: "Burger", kind: "food", stack: 5, icon: "burger", value: 6 },
  soda: { name: "Fizzy pop", kind: "food", stack: 5, icon: "can", value: 3 },
  crisps: { name: "Crisps", kind: "food", stack: 5, icon: "burger", value: 2 },
  pie: { name: "Slice of pie", kind: "food", stack: 5, icon: "burger", value: 6 },
  grog: { name: "Fizzy Grog", kind: "food", stack: 5, icon: "can", value: 3 },
  // I2: shop food that fits each shop's name
  coffee: { name: "Coffee", kind: "food", stack: 5, icon: "can", value: 3 },
  donut: { name: "Donut", kind: "food", stack: 5, icon: "burger", value: 3 },
  hotdog: { name: "Hot dog", kind: "food", stack: 5, icon: "burger", value: 4 },
  fries: { name: "Fries", kind: "food", stack: 5, icon: "burger", value: 3 },
  pancakes: { name: "Pancake stack", kind: "food", stack: 5, icon: "burger", value: 5 },
  hashbrown: { name: "Hash brown", kind: "food", stack: 5, icon: "burger", value: 2 },
  eggs: { name: "Fried eggs", kind: "food", stack: 5, icon: "burger", value: 4 },
  milkshake: { name: "Milkshake", kind: "food", stack: 5, icon: "can", value: 4 },
  milk: { name: "Milk", kind: "food", stack: 5, icon: "can", value: 2 },
  lettuce: { name: "Lettuce", kind: "food", stack: 5, icon: "leaf", value: 1 },
  energy: { name: "Zap! energy drink", kind: "food", stack: 5, icon: "can", value: 4 },
  root_beer: { name: "Root beer", kind: "food", stack: 5, icon: "can", value: 3 },
  nachos: { name: "Nachos", kind: "food", stack: 5, icon: "burger", value: 4 },
  peanuts: { name: "Salted peanuts", kind: "food", stack: 5, icon: "burger", value: 2 },
  pizza: { name: "Pizza slice", kind: "food", stack: 5, icon: "burger", value: 4 },
  taco: { name: "Taco", kind: "food", stack: 5, icon: "burger", value: 4 },
  waffle: { name: "Waffle", kind: "food", stack: 5, icon: "burger", value: 4 },
  noodles: { name: "Noodle box", kind: "food", stack: 5, icon: "burger", value: 5 },
  juice: { name: "Fresh juice", kind: "food", stack: 5, icon: "can", value: 4 },
  bubble_tea: { name: "Bubble tea", kind: "food", stack: 5, icon: "can", value: 5 },
  protein: { name: "Protein shake", kind: "food", stack: 5, icon: "can", value: 5 },
  painting: { name: "Velvet painting", kind: "valuable", stack: 3, icon: "gem", value: 180 },
  pet_rock: { name: "Pet rock", kind: "valuable", stack: 10, icon: "gem", value: 4 },
  // ROB1: lifted off someone on the street; the pawn shop takes it
  stolen_phone: { name: "Somebody's phone", kind: "valuable", stack: 5, icon: "phone", value: 70 },
  crowbar: { name: "Crowbar", kind: "tool", stack: 1, icon: "crowbar", value: 40 },
  duffel: { name: "Duffel bag", kind: "tool", stack: 1, icon: "crowbar", value: 30 },
  phone: { name: "Phone", kind: "tool", stack: 1, icon: "phone", value: 0 },
  car_key: { name: "Car key", kind: "key", stack: 1, icon: "key", value: 0 },
  house_key: { name: "House key", kind: "key", stack: 1, icon: "key", value: 0 },
  // home potion lab gear (H2, shared/lab.ts): placed in a home you own like furniture
  lab_cauldron: { name: "Bubbling Cauldron", kind: "tool", stack: 1, icon: "potion", value: 600 },
  lab_bottler: { name: "Bottling Table", kind: "tool", stack: 1, icon: "potion", value: 450 },
  lab_mixer: { name: "Mixing Station", kind: "tool", stack: 1, icon: "can", value: 400 },
  lab_rack: { name: "Drying Rack", kind: "tool", stack: 1, icon: "leaf", value: 300 },
  lab_fridge: { name: "Potion Fridge", kind: "tool", stack: 1, icon: "can", value: 350 },
} as const satisfies Record<string, ItemDef>;
export type ItemId = keyof typeof ITEMS;

/** One slot's contents; potions keep their name / effects in data. */
export interface ItemStack { id: ItemId; n: number; data?: Record<string, unknown> }

/** Slots 0-7 are the hotbar, 8-27 the backpack. */
export const HOTBAR = 8;
export const BACKPACK = 20;

export type InventoryClientMsg =
  | { t: "inv_select"; slot: number }
  | { t: "inv_move"; from: number; to: number; n?: number }
  | { t: "inv_drop"; slot: number; n?: number }
  | { t: "inv_give"; to: string; slot: number; n?: number }
  | { t: "inv_use"; slot: number };

/** Host -> owner only, the whole inventory on every change. */
export type InventoryServerMsg = { t: "inventory"; slots: (ItemStack | null)[]; selected: number };

/** The ammo item each gun loads (melee weapons take none). */
export const AMMO: Partial<Record<WeaponId, ItemId>> = { pistol: "ammo_light", smg: "ammo_light", shotgun: "ammo_shell", rifle: "ammo_rifle", launcher: "rocket" };
