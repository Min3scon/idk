// Quick machine games (slots, coin flip, prize wheel, high-low, dice, plonko, rocket cashout, shell shuffle). One seat; others watch.
// Play money only. Pure logic: no Node or DOM APIs.

import type { MachineDetail, MachineGame, MachineTable } from "../protocol";
import { CRASH_MAX, CRASH_MIN, CUPS_SWAPS, PLINKO_ROWS, PLINKO_SLOTS, WHEEL_SEGMENTS } from "../protocol";
import type { TableSpot } from "../layout";
import type { TableHost, TableLogic } from "./types";

/** Reel weights per symbol (🍒 🍋 🔔 🍀 ⭐ 💎 7), same on all three reels. Base RTP 90.9%, ~93% with the progressive jackpot (odds.test.ts). */
export const SLOT_WEIGHTS = [11, 6, 5, 4, 3, 2, 1] as const;
/** Three-of-a-kind multipliers per symbol index. */
export const SLOT_TRIPLES = [4, 5, 8, 10, 15, 25, 50] as const;
/**
 * Wheel landing weights per segment. WHEEL_SEGMENTS averages 1.625× if picked uniformly (162% RTP),
 * so the 0× segments are weighted 29 vs 12 for paying ones: RTP = 19.5·12 / 246 ≈ 95.1%.
 */
/** Every segment is equally likely, so the wheel lands where it looks like it should. */
export const WHEEL_WEIGHTS: readonly number[] = WHEEL_SEGMENTS.map(() => 1);

export const ANIM_MS: Record<MachineGame, number> = { slots: 1800, coinflip: 1600, wheel: 4000, highlow: 1000, dice: 1400, plinko: 2800, crash: 4800, cups: 3600, pusher: 2600, scratch: 2200 };
/** Rocket Cashout house edge: P(crash >= m) = CRASH_EDGE / m, so any cash-out has RTP 96%. */
export const CRASH_EDGE = 0.96;
/** Shell Shuffle pays this on the right cup: RTP 2.85 / 3 = 95%. */
export const CUPS_MULT = 2.85;
export const CUPS_SHUFFLES = 8;
export const COINFLIP_MULT = 1.95;
export const MIN_BET = 10;
/** Coin pusher: what one dropped coin knocks off the ledge (x stake). RTP 94/99 = 94.95% (see shared/house.test.ts). */
export const PUSHER_PRIZES = [0, 0.5, 1, 2, 5, 25] as const;
export const PUSHER_WEIGHTS = [49, 20, 14, 10, 5, 1] as const;
/** Scratch cards: three of a symbol pays SCRATCH_PAYS[symbol] x stake. Tier 0 = no win; RTP exactly 95%. */
export const SCRATCH_SYMBOLS = ["🍒", "🍋", "🔔", "💎", "7"] as const;
export const SCRATCH_PAYS = [1, 2, 5, 20, 100] as const;
export const SCRATCH_WEIGHTS = [630, 200, 110, 50, 9, 1] as const;

/** A 3x3 card for a tier (0 = losing card, k = three of symbol k-1). No other symbol shows up three times. */
export function scratchCard(tier: number, rng: () => number): number[] {
  const win = tier - 1;
  const pool: number[] = [];
  for (let s = 0; s < SCRATCH_PAYS.length; s++) if (s !== win) pool.push(s, s);
  shuffle(pool, rng);
  return shuffle(win >= 0 ? [win, win, win, ...pool.slice(0, 6)] : pool.slice(0, 9), rng);
}

/** What a card pays (x stake): the symbol that shows up three times, or 0. */
export function scratchPrize(cells: readonly number[]): number {
  for (let s = 0; s < SCRATCH_PAYS.length; s++) if (cells.filter((c) => c === s).length >= 3) return SCRATCH_PAYS[s];
  return 0;
}

function shuffle<T>(a: T[], rng: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.min(i, Math.floor(rng() * (i + 1))); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Payout multiplier for a slots result (reels are symbol indices 0..6; 0 = 🍒). */
export function slotsPayout(reels: readonly number[]): number {
  if (reels[0] === reels[1] && reels[1] === reels[2]) return SLOT_TRIPLES[reels[0]] ?? 0;
  const cherries = reels.filter((r) => r === 0).length;
  return cherries === 2 ? 2 : cherries === 1 ? 0.4 : 0;
}

/** Win probability of a high-low guess from `card` (1..13); the next card is uniform 1..13, tie loses. */
export function highLowWinChance(card: number, guess: "higher" | "lower"): number {
  return (guess === "higher" ? 13 - card : card - 1) / 13;
}

/** Payout multiplier for a high-low guess, 0 if impossible. */
export function highLowMultiplier(card: number, guess: "higher" | "lower"): number {
  const p = highLowWinChance(card, guess);
  return p <= 0 ? 0 : Math.floor((100 * 0.96) / p) / 100;
}

/** P(2d6 total > over). */
export function diceWinChance(over: number): number {
  let wins = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b > over) wins++;
  return wins / 36;
}

/** Payout multiplier for 2d6 "over N" (N 2..11). */
export function diceMultiplier(over: number): number {
  const p = diceWinChance(over);
  return p <= 0 ? 0 : Math.floor((100 * 0.96) / p) / 100;
}

/** Crash point from a uniform r in [0,1): floor to 2 decimals so P(crash >= m) = CRASH_EDGE / m exactly for 2-decimal m >= 1. Capped at 1000. */
export function crashPoint(r: number): number {
  const x = CRASH_EDGE / Math.max(1e-6, 1 - r);
  return Math.min(1000, Math.max(1, Math.floor(x * 100 + 1e-9) / 100));
}

/** Parse a cash-out multiplier choice: CRASH_MIN..CRASH_MAX, at most 2 decimals. NaN if invalid. */
export function crashTarget(choice: unknown): number {
  const v = typeof choice === "number" ? choice : typeof choice === "string" && choice.trim() !== "" ? Number(choice) : NaN;
  if (!Number.isFinite(v) || v < CRASH_MIN || v > CRASH_MAX) return NaN;
  const c = Math.round(v * 100);
  return Math.abs(c - v * 100) < 1e-6 ? c / 100 : NaN;
}

/** Shared by panel and 3D: how long the rocket climbs before it blows (ms after launch). */
export function crashFlightMs(crash: number): number {
  return 500 + 3000 * Math.min(1, Math.log(crash) / Math.log(15));
}

/** Multiplier shown `elapsed` ms after launch (stops at the crash point). */
export function crashShown(elapsed: number, crash: number): number {
  const f = crashFlightMs(crash);
  if (elapsed <= 500) return 1;
  if (elapsed >= f) return crash;
  return Math.floor(Math.exp((Math.log(crash) * (elapsed - 500)) / (f - 500)) * 100) / 100;
}

/** Cup position the ball ends under after applying swaps (indices into CUPS_SWAPS) to `start`. */
export function cupsFinal(start: number, swaps: readonly number[]): number {
  let p = start;
  for (const s of swaps) { const [a, b] = CUPS_SWAPS[s]; if (p === a) p = b; else if (p === b) p = a; }
  return p;
}

function weighted(weights: readonly number[], r: number): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let x = r * total;
  for (let i = 0; i < weights.length; i++) {
    x -= weights[i];
    if (x < 0) return i;
  }
  return weights.length - 1;
}

export function createMachine(spot: TableSpot, host: TableHost): TableLogic {
  const game: MachineGame = spot.game ?? "slots";
  const roll = (n: number) => Math.min(n - 1, Math.floor(host.rng() * n));
  const state: MachineTable = {
    kind: "machine",
    id: spot.id,
    game,
    seats: spot.seats.map(() => null),
    last: null,
    card: 1 + roll(13),
    busyUntil: 0,
  };
  const name: Record<MachineGame, string> = { slots: "Slots", coinflip: "Coin Flip", wheel: "Prize Wheel", highlow: "High-Low", dice: "Dice", plinko: "Plonko", crash: "Rocket Cashout", cups: "Shell Shuffle", pusher: "Coin Pusher", scratch: "Scratch Card" };
  const cupPick = (c: unknown) => { const v = typeof c === "number" ? c : typeof c === "string" && c.trim() !== "" ? Number(c) : NaN; return Number.isInteger(v) && v >= 0 && v <= 2 ? v : -1; };

  function resolve(choice: string | number | undefined): { detail: MachineDetail; mult: number } | string {
    switch (game) {
      case "slots": {
        const reels: [number, number, number] = [weighted(SLOT_WEIGHTS, host.rng()), weighted(SLOT_WEIGHTS, host.rng()), weighted(SLOT_WEIGHTS, host.rng())];
        return { detail: { game, reels }, mult: slotsPayout(reels) };
      }
      case "coinflip": {
        if (choice !== "heads" && choice !== "tails") return "Pick heads or tails";
        const side = host.rng() < 0.5 ? "heads" : "tails";
        return { detail: { game, side, pick: choice }, mult: side === choice ? COINFLIP_MULT : 0 };
      }
      case "wheel": {
        const segment = weighted(WHEEL_WEIGHTS, host.rng());
        const multiplier = WHEEL_SEGMENTS[segment];
        return { detail: { game, segment, multiplier }, mult: multiplier };
      }
      case "highlow": {
        if (choice !== "higher" && choice !== "lower") return "Pick higher or lower";
        const mult = highLowMultiplier(state.card, choice);
        if (mult <= 0) return choice === "higher" ? "Nothing is higher than a King" : "Nothing is lower than an Ace";
        const from = state.card;
        const to = 1 + roll(13);
        const win = choice === "higher" ? to > from : to < from;
        return { detail: { game, from, to, guess: choice }, mult: win ? mult : 0 };
      }
      case "dice": {
        const over = typeof choice === "number" ? choice : Number(choice);
        if (!Number.isInteger(over) || over < 2 || over > 11) return "Pick a number from 2 to 11";
        const dice: [number, number] = [1 + roll(6), 1 + roll(6)];
        return { detail: { game, dice, over }, mult: dice[0] + dice[1] > over ? diceMultiplier(over) : 0 };
      }
      case "plinko": {
        const path: number[] = [];
        for (let i = 0; i < PLINKO_ROWS; i++) path.push(host.rng() < 0.5 ? 0 : 1);
        const slot = path.reduce((a, b) => a + b, 0);
        const multiplier = PLINKO_SLOTS[slot];
        return { detail: { game, path, slot, multiplier }, mult: multiplier };
      }
      case "crash": {
        const target = crashTarget(choice);
        if (Number.isNaN(target)) return `Pick a cash-out from ${CRASH_MIN} to ${CRASH_MAX}`;
        const crash = crashPoint(host.rng());
        return { detail: { game, crash, target }, mult: crash >= target ? target : 0 };
      }
      case "cups": {
        const pick = cupPick(choice);
        if (pick < 0) return "Pick a cup";
        const start = roll(3);
        const swaps: number[] = [];
        for (let i = 0; i < CUPS_SHUFFLES; i++) swaps.push(roll(3));
        const ball = cupsFinal(start, swaps);
        return { detail: { game, start, swaps, ball, pick }, mult: ball === pick ? CUPS_MULT : 0 };
      }
      case "pusher": {
        const prize = weighted(PUSHER_WEIGHTS, host.rng());
        return { detail: { game, prize, lane: roll(5) }, mult: PUSHER_PRIZES[prize] };
      }
      case "scratch": {
        const tier = weighted(SCRATCH_WEIGHTS, host.rng());
        return { detail: { game, cells: scratchCard(tier, () => host.rng()), win: tier - 1 }, mult: tier ? SCRATCH_PAYS[tier - 1] : 0 };
      }
    }
  }

  return {
    state,
    sit(playerId) {
      const mine = state.seats.indexOf(playerId);
      if (mine >= 0) return mine;
      const free = state.seats.indexOf(null);
      if (free < 0) return -1;
      state.seats[free] = playerId;
      host.broadcast(state);
      return free;
    },
    leave(playerId) {
      const i = state.seats.indexOf(playerId);
      if (i < 0) return;
      state.seats[i] = null;
      host.broadcast(state);
    },
    handle(playerId, msg) {
      if (msg.t !== "play") return null;
      if (!state.seats.includes(playerId)) return "Sit at the machine first";
      if (!host.canBet()) return "Bets are closed";
      const now = host.now();
      if (now < state.busyUntil) return "Wait for the machine";
      const amount = msg.amount;
      if (!Number.isInteger(amount) || amount < MIN_BET) return `Minimum bet is ${MIN_BET}`;
      // Validate the choice before taking the stake (resolve() for highlow/dice/coinflip checks it first).
      if (game === "coinflip" && msg.choice !== "heads" && msg.choice !== "tails") return "Pick heads or tails";
      if (game === "highlow") {
        if (msg.choice !== "higher" && msg.choice !== "lower") return "Pick higher or lower";
        if (highLowMultiplier(state.card, msg.choice) <= 0) return msg.choice === "higher" ? "Nothing is higher than a King" : "Nothing is lower than an Ace";
      }
      if (game === "dice") {
        const over = Number(msg.choice);
        if (!Number.isInteger(over) || over < 2 || over > 11) return "Pick a number from 2 to 11";
      }
      if (game === "crash" && Number.isNaN(crashTarget(msg.choice))) return `Pick a cash-out from ${CRASH_MIN} to ${CRASH_MAX}`;
      if (game === "cups" && cupPick(msg.choice) < 0) return "Pick a cup";
      if (!host.take(playerId, amount, name[game])) return "Not enough money";
      const res = resolve(msg.choice);
      if (typeof res === "string") {
        host.give(playerId, amount, "refund");
        return res;
      }
      const payout = Math.floor(amount * res.mult); // the house rounds down
      if (payout > 0) host.give(playerId, payout, name[game]);
      if (res.detail.game === "highlow") state.card = res.detail.to;
      state.last = { playerId, amount, payout, detail: res.detail, at: now };
      state.busyUntil = now + ANIM_MS[game];
      if (payout >= amount * 5 || payout >= 1000) host.feed(`${host.nameOf(playerId)} won ${payout} on ${name[game]}!`, "big");
      host.broadcast(state);
      return null;
    },
    tick() {},
    reset() {
      state.last = null;
      state.busyUntil = 0;
      host.broadcast(state);
    },
  };
}
