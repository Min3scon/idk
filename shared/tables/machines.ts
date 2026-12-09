// Quick machine games (slots, coin flip, prize wheel, high-low, dice). One seat; others watch.
// Play money only. Pure logic: no Node or DOM APIs.

import type { MachineDetail, MachineGame, MachineTable } from "../protocol";
import { WHEEL_SEGMENTS } from "../protocol";
import type { TableSpot } from "../layout";
import type { TableHost, TableLogic } from "./types";

/** Reel weights per symbol (🍒 🍋 🔔 🍀 ⭐ 💎 7), same on all three reels. RTP 95.28% (see test). */
export const SLOT_WEIGHTS = [11, 6, 5, 4, 3, 2, 1] as const;
/** Three-of-a-kind multipliers per symbol index. */
export const SLOT_TRIPLES = [4, 5, 8, 10, 15, 25, 50] as const;
/**
 * Wheel landing weights per segment. WHEEL_SEGMENTS averages 1.625× if picked uniformly (162% RTP),
 * so the 0× segments are weighted 29 vs 12 for paying ones: RTP = 19.5·12 / 246 ≈ 95.1%.
 */
/** Every segment is equally likely, so the wheel lands where it looks like it should. */
export const WHEEL_WEIGHTS: readonly number[] = WHEEL_SEGMENTS.map(() => 1);

export const ANIM_MS: Record<MachineGame, number> = { slots: 1800, coinflip: 1600, wheel: 4000, highlow: 1000, dice: 1400 };
export const COINFLIP_MULT = 1.95;
export const MIN_BET = 10;

/** Payout multiplier for a slots result (reels are symbol indices 0..6; 0 = 🍒). */
export function slotsPayout(reels: readonly number[]): number {
  if (reels[0] === reels[1] && reels[1] === reels[2]) return SLOT_TRIPLES[reels[0]] ?? 0;
  const cherries = reels.filter((r) => r === 0).length;
  return cherries === 2 ? 2 : cherries === 1 ? 0.5 : 0;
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
  const name: Record<MachineGame, string> = { slots: "Slots", coinflip: "Coin Flip", wheel: "Prize Wheel", highlow: "High-Low", dice: "Dice" };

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
      if (!host.take(playerId, amount, name[game])) return "Not enough money";
      const res = resolve(msg.choice);
      if (typeof res === "string") {
        host.give(playerId, amount, "refund");
        return res;
      }
      const payout = Math.round(amount * res.mult);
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
