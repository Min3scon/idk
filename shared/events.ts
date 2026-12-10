// Random casino events: short, floor-wide happenings that nudge payouts, job rewards or the
// shared wallet ("Happy Hour", "Tax Man", ...). Pure logic: no Node/DOM APIs, no hidden state,
// randomness only through the rng passed in, so the Room (server or host browser) can run it
// and tests can replay it.
//
// Lifecycle (owned by Room): wait nextEventDelayMs(), pickEvent(), apply walletEffect() once at
// start, use payoutMultiplier()/challengeRewardMultiplier() while isEventActive(), then clear it.
// Money is fictional play money only.

import { TABLES, type TableSpot } from "./layout";

export type CasinoEventKind =
  | "happy_hour" // slots pay more
  | "hot_table" // one table pays double
  | "cold_deck" // blackjack pays less
  | "pit_boss" // all card/wheel tables pay a bit less
  | "free_drinks" // every machine pays a bit more
  | "overtime" // jobs pay double
  | "tax_man" // instant: takes a capped slice of the wallet
  | "lucky_penny" // instant: small find on the floor
  | "slot_jam"; // instant: a stuck machine coughs up a refund

export interface CasinoEvent {
  kind: CasinoEventKind;
  name: string;
  blurb: string;
  /** Server ms when the event started. */
  startsAt: number;
  /** Server ms when it stops applying (instant events: how long the HUD banner shows). */
  endsAt: number;
  /** Optional per-kind params: hot_table → { table, tableName }; tax_man → { cap }; lucky_penny/slot_jam → { amount }. */
  data?: Record<string, number | string>;
}

export interface EventContext {
  round: number;
  money: number;
  target: number;
  brokeMode: boolean;
  /** Kind of the previous event, so the same one doesn't fire twice in a row. */
  last?: CasinoEventKind;
}

/** walletEffect never takes money below this (and never takes anything from a wallet already under it). */
export const EVENT_MONEY_FLOOR = 250;
/** Tax Man takes this share of the wallet... */
export const TAX_RATE = 0.05;
/** ...but never more than this share of the round target. */
export const TAX_CAP_OF_TARGET = 0.05;

interface Def {
  name: string;
  blurb: string;
  /** Duration range in ms. */
  ms: [number, number];
  /** Base pick weight. */
  weight: number;
}

const S = 1000;
// Payout boosts stay short (15-30 s) so they're a rush, not a free lunch. Penalties last longer.
export const EVENT_DEFS: Record<CasinoEventKind, Def> = {
  happy_hour: { name: "Happy Hour", blurb: "Slots pay 1.5x. The cherries have been drinking.", ms: [20 * S, 30 * S], weight: 3 },
  hot_table: { name: "Hot Table", blurb: "One table is on fire. Payouts doubled there, briefly.", ms: [15 * S, 20 * S], weight: 2 },
  cold_deck: { name: "Cold Deck", blurb: "The blackjack shoe feels damp. Blackjack pays 0.8x.", ms: [40 * S, 60 * S], weight: 2 },
  pit_boss: { name: "Pit Boss on the Floor", blurb: "Someone in a nice suit is watching. Table games pay 0.9x.", ms: [30 * S, 45 * S], weight: 2 },
  free_drinks: { name: "Free Drinks", blurb: "Complimentary mocktails. Every machine pays 1.2x.", ms: [15 * S, 25 * S], weight: 2 },
  overtime: { name: "Overtime", blurb: "Management is desperate. Jobs pay double.", ms: [25 * S, 30 * S], weight: 2 },
  tax_man: { name: "The Tax Man Cometh", blurb: "A man with a clipboard takes 5% of the cash on everyone in The House. Banked cash is safe.", ms: [8 * S, 8 * S], weight: 2 },
  lucky_penny: { name: "Lucky Penny", blurb: "Someone found chips under the carpet. Finders keepers.", ms: [8 * S, 8 * S], weight: 2 },
  slot_jam: { name: "Slot Jam", blurb: "A machine jammed and spat out a refund. Don't tell anyone.", ms: [8 * S, 8 * S], weight: 1 },
};

export const EVENT_KINDS = Object.keys(EVENT_DEFS) as CasinoEventKind[];

/** Tables Hot Table can land on: the dealt/staffed games (one seat machines would be too swingy). */
const HOT_TABLES: TableSpot[] = TABLES.filter((t) => t.kind !== "machine");

function tableName(t: TableSpot): string {
  const n = t.id.split("-").pop();
  const label = { blackjack: "Blackjack", roulette: "Roulette", poker: "Poker", horses: "Horse track", machine: "Machine" }[t.kind];
  return `${label} ${n}`;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** Pick weights for this moment of the run: kinder when the team is broke, no tax on an empty wallet. */
function weights(ctx: EventContext): Record<CasinoEventKind, number> {
  const w = Object.fromEntries(EVENT_KINDS.map((k) => [k, EVENT_DEFS[k].weight])) as Record<CasinoEventKind, number>;
  if (ctx.brokeMode || ctx.money <= EVENT_MONEY_FLOOR * 2) {
    w.tax_man = 0;
    w.lucky_penny *= 2;
    w.overtime *= 2;
  }
  // A team well ahead of its target is fair game for the taxman.
  if (ctx.target > 0 && ctx.money >= ctx.target) w.tax_man *= 1.5;
  if (ctx.last) w[ctx.last] = 0;
  return w;
}

/** Choose the next event. Pure and deterministic for a given rng sequence. */
export function pickEvent(rng: () => number, now: number, ctx: EventContext): CasinoEvent {
  const w = weights(ctx);
  const total = EVENT_KINDS.reduce((s, k) => s + w[k], 0);
  let r = clamp01(rng()) * total;
  let kind: CasinoEventKind = EVENT_KINDS.find((k) => w[k] > 0) ?? "lucky_penny";
  for (const k of EVENT_KINDS) {
    if (w[k] <= 0) continue;
    kind = k;
    r -= w[k];
    if (r < 0) break;
  }
  const def = EVENT_DEFS[kind];
  const duration = Math.round(lerp(def.ms[0], def.ms[1], clamp01(rng())));
  const ev: CasinoEvent = { kind, name: def.name, blurb: def.blurb, startsAt: now, endsAt: now + duration };
  const target = Math.max(0, ctx.target);

  if (kind === "hot_table") {
    const t = HOT_TABLES[Math.min(HOT_TABLES.length - 1, Math.floor(clamp01(rng()) * HOT_TABLES.length))];
    ev.data = { table: t.id, tableName: tableName(t) };
    ev.blurb = `${tableName(t)} is on fire. Payouts doubled there, briefly.`;
  } else if (kind === "tax_man") {
    ev.data = { cap: Math.max(0, Math.round(target * TAX_CAP_OF_TARGET)) };
  } else if (kind === "lucky_penny") {
    // 1-3% of the target, at least 20.
    ev.data = { amount: Math.max(20, Math.round(target * lerp(0.01, 0.03, clamp01(rng())))) };
  } else if (kind === "slot_jam") {
    ev.data = { amount: Math.max(30, Math.round(target * lerp(0.02, 0.04, clamp01(rng())))) };
  }
  return ev;
}

/** Time until the next event: ~60-90 s in round 1, shrinking to ~45-70 s by round 5+. */
export function nextEventDelayMs(rng: () => number, round: number): number {
  const speed = Math.min(4, Math.max(0, (Number.isFinite(round) ? round : 1) - 1)) / 4; // 0 at round 1, 1 at round 5+
  const min = lerp(60, 45, speed) * S;
  const max = lerp(90, 70, speed) * S;
  return Math.round(lerp(min, max, clamp01(rng())));
}

/** True while the event's effects apply. Room should clear the event once this turns false. */
export function isEventActive(ev: CasinoEvent | null, now: number): ev is CasinoEvent {
  return !!ev && now >= ev.startsAt && now < ev.endsAt;
}

/**
 * Multiplier for a payout at a table while `ev` is running (1 = no effect). Apply it to real
 * payouts only, not refunds/returned antes. tableId is needed for Hot Table.
 */
export function payoutMultiplier(ev: CasinoEvent | null, tableKind: string, game?: string, tableId?: string): number {
  if (!ev) return 1;
  switch (ev.kind) {
    case "happy_hour":
      return tableKind === "machine" && game === "slots" ? 1.5 : 1;
    case "hot_table":
      return tableId !== undefined && ev.data?.table === tableId ? 2 : 1;
    case "cold_deck":
      return tableKind === "blackjack" ? 0.8 : 1;
    case "pit_boss":
      return tableKind === "blackjack" || tableKind === "roulette" || tableKind === "poker" ? 0.9 : 1;
    case "free_drinks":
      return tableKind === "machine" ? 1.2 : 1;
    default:
      return 1;
  }
}

/**
 * One-off change to the wallet when `ev` starts (positive = give, negative = take, 0 = none).
 * Never takes the wallet below EVENT_MONEY_FLOOR, so an event alone can't bankrupt the team.
 */
export function walletEffect(ev: CasinoEvent | null, money: number): number {
  if (!ev || !Number.isFinite(money)) return 0;
  const n = (k: string) => {
    const v = Number(ev.data?.[k]);
    return Number.isFinite(v) && v > 0 ? v : 0;
  };
  switch (ev.kind) {
    case "tax_man": {
      const room = Math.max(0, money - EVENT_MONEY_FLOOR);
      const take = Math.floor(Math.min(money * TAX_RATE, n("cap"), room));
      return take > 0 ? -take : 0;
    }
    case "lucky_penny":
    case "slot_jam":
      return Math.floor(n("amount"));
    default:
      return 0;
  }
}

/** Multiplier for job (challenge) rewards finished while `ev` runs. */
export function challengeRewardMultiplier(ev: CasinoEvent | null): number {
  return ev?.kind === "overtime" ? 2 : 1;
}
