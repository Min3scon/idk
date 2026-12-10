// Potions (ticket P1): the crew's bootleg fizzy drinks, Schedule 1's product loop made goofy and school-safe.
// Pure data + rules; the host module (shared/room/potions.ts) enforces them. Every name here is made up and
// harmless (fizzy pop with silly side effects, no real substances). Play money only.

import { ITEMS, type ItemId } from "./items";
import type { Look } from "./protocol";

/** Silly side effects; pct is the value multiplier in percent (Schedule 1: +10..+60, a few duds at 0). */
export const EFFECTS = {
  bouncy: { name: "Bouncy", pct: 20 },
  glowing: { name: "Glowing", pct: 30 },
  giggly: { name: "Giggly", pct: 15 },
  squeaky: { name: "Squeaky Voice", pct: 35 },
  hiccups: { name: "Tiny Hiccups", pct: 10 },
  burps: { name: "Sparkly Burps", pct: 25 },
  moonwalk: { name: "Moonwalk", pct: 45 },
  zoomies: { name: "Zoomies", pct: 40 },
  cold_feet: { name: "Cold Feet", pct: 10 },
  toast: { name: "Smells Like Toast", pct: 50 },
  rainbow: { name: "Rainbow Hair", pct: 50 },
  floaty: { name: "Floaty", pct: 60 },
  dragon: { name: "Dragon Breath", pct: 55 },
  grumpy: { name: "Grumpy", pct: 0 },
  sneezy: { name: "Sneezy", pct: 0 },
} as const satisfies Record<string, { name: string; pct: number }>;
export type EffectId = keyof typeof EFFECTS;
export const isEffect = (v: unknown): v is EffectId => typeof v === "string" && Object.hasOwn(EFFECTS, v);

/** The tank of goo a batch starts from: paid in cash at the station; value is the bottle's base price. */
export const BASES = {
  fizz: { name: "Fizz", cost: 10, value: 30, adds: "burps" },
  goo: { name: "Goo", cost: 20, value: 40, adds: "bouncy" },
  glimmer: { name: "Glimmer", cost: 35, value: 55, adds: "glowing" },
} as const satisfies Record<string, { name: string; cost: number; value: number; adds: EffectId }>;
export type BaseId = keyof typeof BASES;
export const isBase = (v: unknown): v is BaseId => typeof v === "string" && Object.hasOwn(BASES, v);

/** Mix-ins (ingredient items): `turns` rewrites effects already in the brew, then `adds` joins (Schedule 1 rules). */
export const MIXINS: Partial<Record<ItemId, { adds: EffectId; turns: Partial<Record<EffectId, EffectId>> }>> = {
  glowberry: { adds: "glowing", turns: { hiccups: "burps", cold_feet: "giggly" } },
  thunder_tabs: { adds: "zoomies", turns: { bouncy: "moonwalk", glowing: "rainbow" } },
  moon_salt: { adds: "moonwalk", turns: { zoomies: "floaty", giggly: "squeaky" } },
  pickle_brine: { adds: "hiccups", turns: { burps: "grumpy", glowing: "cold_feet" } },
  bubblegum: { adds: "bouncy", turns: { grumpy: "giggly", hiccups: "squeaky" } },
  cosmic_dust: { adds: "floaty", turns: { moonwalk: "rainbow", sneezy: "burps" } },
  honey: { adds: "giggly", turns: { cold_feet: "toast", grumpy: "bouncy" } },
  ghost_pepper: { adds: "dragon", turns: { cold_feet: "zoomies", giggly: "sneezy" } },
  herb: { adds: "cold_feet", turns: { dragon: "squeaky", zoomies: "grumpy" } },
  shroom: { adds: "toast", turns: { floaty: "rainbow", bouncy: "giggly" } },
};
export const isMixin = (v: unknown): v is ItemId => typeof v === "string" && !!MIXINS[v as ItemId];

export const MAX_MIX = 8;
/** Bottles per batch by cauldron level (0 = the Rover's pot, 1 = the Copper Cauldron), plus up to 2 for a good stir. */
export const BATCH = [5, 10];
export const CAULDRON_COST = 750;
/** Ordering ingredients from the brew station costs this much over the shop price (Gerald's in person is cheaper). */
export const DELIVERY = 1.5;
export const supplyPrice = (value: number) => Math.ceil(value * DELIVERY);

/** What a bottle carries in its item data (bottles with different data never stack). q = quality tier (QUALITY index),
 *  color = bottle colour (BOTTLES), fancy = fancy bottle (EMP1). */
export interface PotionData { name: string; base: BaseId; effects: EffectId[]; value: number; q?: number; color?: string; fancy?: boolean; [k: string]: unknown }

// ---------------------------------------------------------------- quality, names, bottles (EMP1)
/** Quality tiers (Schedule 1: quality decides who buys, not the fair price). Beating a regular's standard pays more. */
export const QUALITY = ["Flat", "Fine", "Good", "Great", "Legendary"] as const;
export const stars = (q: number) => "★".repeat(q + 1);
/** Premium mix-ins (worth $18+ at the shop) lift a batch a tier. */
export const isPremium = (id: ItemId) => (ITEMS[id]?.value ?? 0) >= 18;
/** stir 0..1 gives up to 2 tiers, lab gear 2+ pieces 1 more (4+: 2), a premium mix-in 1 more. */
export function brewQuality(stir: number, gear: number, mix: readonly ItemId[]): number {
  return Math.max(0, Math.min(QUALITY.length - 1, Math.round(Math.max(0, Math.min(1, stir)) * 2) + (gear >= 4 ? 2 : gear >= 2 ? 1 : 0) + (mix.some(isPremium) ? 1 : 0)));
}
/** Bottle colours (cosmetic) and the fancy bottle: costs FANCY_COST each, +FANCY_PCT% value (customers like a nice bottle). */
export const BOTTLES = ["#8a5cf0", "#ff4f8b", "#2bb3a3", "#ffb830", "#5ad1ff", "#7ed957"] as const;
export const FANCY_COST = 3, FANCY_PCT = 15;

/** One crew recipe (order matters: mix-ins transform what's already in). */
export const recipeKey = (base: BaseId, mix: readonly ItemId[]) => base + ":" + mix.join(",");
const ADJ: Record<EffectId, string> = {
  bouncy: "Boingy", glowing: "Glowy", giggly: "Giggly", squeaky: "Squeaky", hiccups: "Hiccupy", burps: "Burpy", moonwalk: "Groovy", zoomies: "Zoomy",
  cold_feet: "Frosty", toast: "Toasty", rainbow: "Rainbow", floaty: "Floaty", dragon: "Dragon", grumpy: "Grumpy", sneezy: "Sneezy",
};
const NOUN: Partial<Record<ItemId, string>> = {
  glowberry: "Berry", thunder_tabs: "Thunder", moon_salt: "Moon", pickle_brine: "Pickle", bubblegum: "Bubble", cosmic_dust: "Comet", honey: "Honey", ghost_pepper: "Pepper", herb: "Mint", shroom: "Toadstool",
};
/** The same funny name on every screen for the same recipe (Schedule 1 names mixes from their ingredients). */
export function autoName(base: BaseId, mix: readonly ItemId[], effects: readonly EffectId[]): string {
  const adj = ADJ[effects[effects.length - 1]] ?? "Fizzy", noun = mix.length ? NOUN[mix[mix.length - 1]] ?? "Mystery" : "";
  return [adj, noun, BASES[base].name].filter(Boolean).join(" ");
}

/** One mix-in: its transforms first (only onto effects not already there), then its own effect if new. */
export function mixIn(effects: EffectId[], ing: ItemId): EffectId[] {
  const m = MIXINS[ing];
  if (!m) return effects;
  const out = effects.map((e) => m.turns[e] ?? e).map((e, i) => (e !== effects[i] && effects.includes(e) ? effects[i] : e));
  if (!out.includes(m.adds) && out.length < MAX_MIX) out.push(m.adds);
  return out.filter((e, i) => out.indexOf(e) === i);
}

export const brewEffects = (base: BaseId, mix: ItemId[]) => mix.reduce(mixIn, [BASES[base].adds as EffectId]);
/** Price = base x (1 + sum of effect multipliers), whole dollars. */
export const fairPrice = (base: BaseId, effects: EffectId[]) => Math.round((BASES[base].value * (100 + effects.reduce((s, e) => s + EFFECTS[e].pct, 0))) / 100);
export const effectNames = (effects: readonly EffectId[]) => effects.map((e) => EFFECTS[e].name).join(", ");

// ---------------------------------------------------------------- customers

/** A regular (or would-be regular) the crew sells to. Crew-shared; the cash goes to whoever hands it over. */
export interface Customer {
  id: string; seed: number; name: string; district: string;
  /** Favourite effects (two). */
  likes: EffectId[];
  /** Most they'll pay for one bottle before markups. */
  budget: number;
  /** 0..1: trust. Higher = bigger markups, more orders, referrals. */
  loyalty: number;
  /** Tried a free sample and liked it. */
  sampled: boolean;
  deals: number;
  /** Server ms of their next text. */
  next: number;
  /** Player id they text (the last one who dealt with them). */
  contact: string;
  /** EMP1: quality standard (QUALITY index they need); beating it pays more, below it they pay much less. */
  std?: number;
  /** EMP1: met on the street: they keep that look (and name) when they come to meet you. */
  look?: Look;
  /** The street NPC they were (not saved). */
  npc?: string;
  /** EMP1: the dealer who serves them (they stop texting you). */
  dealer?: string;
}

/** A customer orders every ORDER_MS x (1.6 - loyalty): 6.4 min when new, 2.4 min when devoted. */
export const ORDER_MS = 240_000;
export const orderGap = (loyalty: number) => Math.round(ORDER_MS * (1.6 - loyalty));
/** An order waits this long at the meeting spot. */
export const ORDER_TTL = 8 * 60_000;
/** Liked sample, good deal, refused / stood up. */
export const LOYALTY = { sample: 0.2, deal: 0.1, perLike: 0.05, sour: 0.05 };
export const REFER_AT = 0.5, REFER_CHANCE = 0.35;

export const matches = (c: Pick<Customer, "likes">, effects: readonly EffectId[]) => c.likes.filter((e) => effects.includes(e)).length;
/** A first-timer keeps buying if the sample has a favourite effect or is a proper 3+ effect brew. */
export const likesSample = (c: Pick<Customer, "likes">, effects: readonly EffectId[]) => matches(c, effects) > 0 || effects.length >= 3;

/** Most they pay per bottle: fair price (capped by their budget) + 10% markup, up to +60% more at full loyalty, +10% per favourite effect;
 *  with a quality q (EMP1): below their standard 60% of that, above it +15% per tier. */
export const limitPer = (c: Pick<Customer, "likes" | "budget" | "loyalty" | "std">, value: number, effects: readonly EffectId[], q?: number) =>
  (Math.min(value, c.budget) * (110 + 50 * c.loyalty + 10 * matches(c, effects))) / 100 * qualityK(c.std ?? 0, q);
export const qualityK = (std: number, q?: number) => q === undefined ? 1 : q < std ? 0.6 : 1 + 0.15 * (q - std);

export type Reply = { kind: "accept" } | { kind: "counter"; price: number } | { kind: "refuse" };
/** An offer for qty bottles: within the limit = yes; up to 35% over = a counteroffer (once); more = no. */
export function respond(c: Customer, offer: number, qty: number, value: number, effects: readonly EffectId[], countered: boolean, q?: number): Reply {
  const max = limitPer(c, value, effects, q) * qty;
  if (offer <= max) return { kind: "accept" };
  if (!countered && offer <= max * 1.35) return { kind: "counter", price: Math.max(5, Math.floor(max / 5) * 5) };
  return { kind: "refuse" };
}

export const hourText = (h: number) => `${h % 12 || 12}${h % 24 < 12 ? "am" : "pm"}`;

// School-safe potion names: leetspeak folded, then swear roots anywhere and short words as whole words.
const ROOTS = ["fuck", "shit", "cunt", "bitch", "niger", "niga", "slut", "whore", "pusy", "penis", "vagina", "nazi", "hitler", "porn", "cocaine", "bastard", "wank", "twat", "molest", "dildo", "jiz", "fagot"];
const WORDS = new Set(["ass", "arse", "asshole", "tit", "tits", "titty", "sex", "sexy", "meth", "weed", "dick", "cum", "crack", "fag", "hoe", "coke", "kys", "piss", "rape", "heroin", "drug", "drugs", "stoned", "boob", "boobs"]);
const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };
/** The name if it's clean, otherwise undefined (the caller falls back to "<Base> Potion"). */
export function cleanPotionName(name: string | null | undefined): string | undefined {
  if (!name) return undefined;
  const low = name.toLowerCase().replace(/[013457@$!]/g, (c) => LEET[c]);
  const squashed = low.replace(/[^a-z]/g, "").replace(/(.)\1+/g, "$1");
  if (ROOTS.some((r) => squashed.includes(r)) || low.split(/[^a-z]+/).some((w) => WORDS.has(w))) return undefined;
  return name;
}

// ---------------------------------------------------------------- street selling (EMP1)
// Walk up to anyone on the street with a potion in hand and offer it (Schedule 1's walk-up deal). Strangers react by
// temperament; buyers drink it on the spot (everyone sees the effect) and a happy one saves your number.

export type StreetOutcome = "buy" | "sample" | "haggle" | "refuse" | "broke" | "weird" | "cops";
/** How much of a bottle's fair price a stranger pays, by temperament (shady types love a bargain bottle). */
export const STREET_PAY: Record<string, number> = { chill: 1, chatty: 1.1, shady: 1.25, brave: 1, nervous: 0.85, grumpy: 0.8 };
/** How keen a stranger is to try one at all (a free sample is easier). */
export const STREET_KEEN: Record<string, number> = { chill: 0.7, chatty: 0.8, shady: 0.9, brave: 0.6, nervous: 0.4, grumpy: 0.3 };
export const SAMPLE_KEEN = 0.3;
/** Spending money a stranger has for a bottle on top of their pocket cash. */
export const STREET_FLOAT = 25;
/** A cop this close makes strangers jumpy: the nervous, grumpy and brave threaten to call them. */
export const COP_NEAR = 25;
/** The temperaments that call the police (when one is near) or call you weird (when they say no). */
const SNITCH = new Set(["nervous", "grumpy", "brave"]);

/** A stranger's answer to an offer of one bottle. countered = they already haggled once (the next too-high offer walks). */
export function streetReply(
  who: { temper: string; cash: number }, offer: { price: number; value: number; sample: boolean; effects: number; rich?: number },
  cops: boolean, countered: boolean, rng: () => number,
): { kind: StreetOutcome; price?: number } {
  if (cops) return SNITCH.has(who.temper) ? { kind: "cops" } : { kind: "refuse" };
  if (!countered) { // a haggle already means they want one
    const keen = (STREET_KEEN[who.temper] ?? 0.6) + (offer.sample ? SAMPLE_KEEN : 0) + 0.04 * Math.min(offer.effects, 5);
    if (rng() >= keen) return { kind: SNITCH.has(who.temper) && rng() < 0.6 ? "weird" : "refuse" };
  }
  if (offer.sample) return { kind: "sample" };
  const max = Math.floor(Math.min(offer.value * (STREET_PAY[who.temper] ?? 1) * (offer.rich ?? 1), who.cash + STREET_FLOAT));
  if (offer.price <= max) return { kind: "buy" };
  if (max < offer.value * 0.5) return { kind: "broke" };
  if (!countered && offer.price <= max * 1.4) return { kind: "haggle", price: Math.max(1, max) };
  return { kind: "refuse" };
}

/** What strangers say back (school-safe: potions, fizz, buzz). */
export const STREET_LINES: Record<StreetOutcome, readonly string[]> = {
  buy: ["Ooh, go on then!", "Deal! Bottoms up!", "Fizzy! I'm in.", "My doctor said no. My doctor isn't here."],
  sample: ["Free? Don't mind if I do!", "A freebie? Cheers!", "Ooh, what does it do? Never mind, I'll find out."],
  haggle: ["Bit steep. How about less?", "For that? Come on, knock a bit off.", "I've got some cash, but not THAT much."],
  refuse: ["No thanks, I'm good.", "Not today, pal.", "I don't drink mystery fizz.", "Hard pass."],
  broke: ["I've only got bus fare, sorry.", "Ask me on payday.", "My wallet is full of receipts and sadness."],
  weird: ["Why are you selling potions on the street? Weirdo.", "Back off, potion person!", "Did you brew that in a van?", "Ew. No."],
  cops: ["There's a cop RIGHT there. I'm telling!", "Officer! This one's selling fizz!", "Keep walking or I'm calling the police!"],
};
/** What a drinker says the moment it kicks in. */
export const DRANK_LINES = ["Whoa. WHOA.", "My eyes feel tingly!", "This is the good stuff!", "I can hear colours!", "Fizzy fizzy fizzy!", "I feel... bubbly."];

// ---------------------------------------------------------------- crew rank (EMP1)
/** Reputation ranks: each opens more districts for regulars, dealer slots and the lab helper. */
export const RANKS = [
  { name: "Fizz Kid", rep: 0, districts: 1, dealers: 0, helper: false },
  { name: "Corner Brewer", rep: 60, districts: 2, dealers: 1, helper: false },
  { name: "Potion Peddler", rep: 200, districts: 3, dealers: 1, helper: true },
  { name: "Bottle Boss", rep: 500, districts: 4, dealers: 2, helper: true },
  { name: "Fizz Baron", rep: 1000, districts: 6, dealers: 3, helper: true },
  { name: "Brew Tycoon", rep: 2000, districts: 8, dealers: 4, helper: true },
] as const;
export const rankOf = (rep: number) => { let i = 0; while (i + 1 < RANKS.length && rep >= RANKS[i + 1].rep) i++; return i; };
/** Rep for a sale: a point per $10 (at least 1). */
export const repFor = (cash: number) => Math.max(1, Math.round(cash / 10));

// ---------------------------------------------------------------- the empire: dealers and the lab helper (EMP1)
/** Dealers (Schedule 1): hire fee by slot, their cut, regulars each, a sale every everyMs (one regular whose order is
 *  due), the chance each sale gets them arrested (night: 21:00-05:00), jail time, bottles they hold. */
export const DEALER = { hire: [500, 1500, 3000, 5000], cut: 0.2, max: 8, everyMs: 40_000, risk: 0.02, nightRisk: 0.06, jailMs: 4 * 60_000, stockMax: 60 };
/** The lab helper brews the chosen recipe every everyMs out of the supply money you give them (base + mix-ins at shop
 *  price + a wage per batch); bottles wait on the shelf (any brew station) up to shelfMax. Always Fine quality. */
export const HELPER = { hire: 1500, everyMs: 150_000, shelfMax: 60, wage: 20, q: 1 };
export const helperCost = (base: BaseId, mix: readonly ItemId[]) => BASES[base].cost + mix.reduce((s, id) => s + (ITEMS[id]?.value ?? 0), 0) + HELPER.wage;

export interface Stack { data: PotionData; n: number }
/** The stack a dealer sells a regular: most favourite effects, then the dearest; -1 = nothing to sell. */
export function dealerPick(c: Pick<Customer, "likes">, stock: readonly Stack[]): number {
  let best = -1;
  for (let i = 0; i < stock.length; i++) {
    if (stock[i].n < 1) continue;
    const a = stock[i].data, b = best >= 0 ? stock[best].data : null;
    if (!b || matches(c, a.effects) > matches(c, b.effects) || (matches(c, a.effects) === matches(c, b.effects) && a.value > b.value)) best = i;
  }
  return best;
}
/** One dealer sale: 1-3 bottles (loyal regulars buy more) at 90% of what the regular would pay you in person. */
export function dealerSale(c: Pick<Customer, "likes" | "budget" | "loyalty" | "std">, s: Stack): { qty: number; price: number } {
  const qty = Math.min(s.n, 1 + Math.floor(c.loyalty * 2));
  return { qty, price: Math.max(1, Math.floor(limitPer(c, s.data.value, s.data.effects, s.data.q) * 0.9)) * qty };
}
/** Add bottles to a stock list (same data = same stack), up to max in all; returns how many didn't fit. */
export function stockUp(stock: Stack[], data: PotionData, n: number, max: number): number {
  const room = Math.max(0, max - stock.reduce((t, s) => t + s.n, 0)), k = Math.min(room, n);
  if (k <= 0) return n;
  const key = JSON.stringify(data), s = stock.find((x) => JSON.stringify(x.data) === key);
  if (s) s.n += k; else stock.push({ data: { ...data, effects: [...data.effects] }, n: k });
  return n - k;
}
