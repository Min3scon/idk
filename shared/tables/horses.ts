// Virtual horse racing: one shared race, everyone at the counter bets on it. Play money only.

import type { ClientMsg, HorseTable } from "../protocol";
import type { TableSpot } from "../layout";
import type { TableHost, TableLogic } from "./types";

export const HR_BET_MS = 20_000;
export const HR_RACE_MS = 14_000;
export const HR_RESULT_MS = 5_000;
export const HR_MIN_BET = 10;
export const HR_HORSES = 6;
/** House edge: odds = floor(100 × HR_RTP / p) / 100. */
export const HR_RTP = 0.85; // a real track take (~15%)
export const HR_MIN_ODDS = 1.2;
/** Progress (0..1) at which the finish line sits; horses coast a little past it. */
export const HORSE_FINISH = 0.92;
const BIG = 500;

const FIRST = ["Sir", "Lord", "Lady", "Captain", "Doctor", "Señor", "Little", "Big", "Professor", "Count", "Duchess", "Uncle"];
const LAST = ["Gallops-a-Lot", "Neigh", "Trots McGee", "Hoofington", "Canterbury", "Sugarcubes", "Whinny", "Fetlock", "Oatmeal", "Saddlesore", "Ponytail", "Clip-Clop"];
const SOLO = [
  "Glue Factory Escapee", "Mortgage Payment", "Hay Fever", "Definitely Not A Donkey", "Neigh Sayer", "Horse Of Course",
  "Mane Event", "Unbridled Panic", "Seabiscuit's Cousin", "Rent Money", "Four Legs No Brakes", "Stable Genius",
  "Pony Express Delivery", "Night Mare", "Spaghetti Legs", "Last Paycheck", "Carrot Top", "Galloping Gourmet",
];
const COLORS = ["#ff4fa3", "#3ff6ff", "#ffd23f", "#7dff5c", "#ff8c1a", "#b57bff", "#ff3b3b", "#4f7bff", "#ffffff", "#00d1a0"];

/** Deterministic PRNG for race animation. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Decimal odds for a true win probability p. */
export function horseOdds(p: number): number {
  return Math.max(HR_MIN_ODDS, Math.floor((100 * HR_RTP) / p) / 100);
}

/** Roll a field of horses: names, colours, true win probabilities and odds. */
export function rollHorses(rng: () => number): { horses: HorseTable["horses"]; probs: number[]; strengths: number[] } {
  const names = new Set<string>();
  while (names.size < HR_HORSES) {
    names.add(rng() < 0.55 ? SOLO[Math.floor(rng() * SOLO.length)] : `${FIRST[Math.floor(rng() * FIRST.length)]} ${LAST[Math.floor(rng() * LAST.length)]}`);
  }
  const cols = [...COLORS];
  for (let i = cols.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [cols[i], cols[j]] = [cols[j], cols[i]];
  }
  const strengths = Array.from({ length: HR_HORSES }, () => 0.4 + rng() * 1.6);
  const sum = strengths.reduce((a, b) => a + b, 0);
  const probs = strengths.map((s) => s / sum);
  const nameList = [...names];
  const horses = probs.map((p, i) => ({ name: nameList[i], color: cols[i], odds: horseOdds(p) }));
  return { horses, probs, strengths };
}

/** Finishing order: winner drawn by the true probabilities, the rest by strength with noise. */
export function pickOrder(probs: number[], strengths: number[], rng: () => number): number[] {
  let r = rng();
  let winner = probs.length - 1;
  for (let i = 0; i < probs.length; i++) {
    r -= probs[i];
    if (r < 0) {
      winner = i;
      break;
    }
  }
  const rest = strengths.map((s, i) => ({ i, k: s * (0.5 + rng()) })).filter((h) => h.i !== winner);
  rest.sort((a, b) => b.k - a.k);
  return [winner, ...rest.map((h) => h.i)];
}

/**
 * Progress of every horse (index = horse number) at normalised race time t01 (0..1).
 * The finish line is at HORSE_FINISH: order[0] crosses first (~t 0.80), the last at ~t 0.975,
 * then they coast; at t = 1 positions are strictly sorted by `order`. Deterministic from race.seed.
 */
export function horsePositions(race: { order: number[]; seed: number }, t01: number): number[] {
  const t = Math.max(0, Math.min(1, t01));
  const rng = mulberry32(race.seed);
  const n = race.order.length;
  const out = new Array<number>(n).fill(0);
  for (let rank = 0; rank < n; rank++) {
    const h = race.order[rank];
    const T = 0.8 + rank * 0.035;
    // Wobbles vanish at start and finish; amplitudes keep the curve monotonic (sum a·k·π < 1).
    let a1 = (rng() - 0.5) * 0.16;
    const a2 = (rng() - 0.5) * 0.08;
    const a3 = (rng() - 0.5) * 0.05;
    if (rank === 0) a1 = -0.05 - rng() * 0.04; // the winner comes from behind: dramatic finish
    if (rank === n - 1) a1 = 0.05 + rng() * 0.03; // the loser starts hot and fades
    let p: number;
    if (t <= T) {
      const u = t / T;
      p = HORSE_FINISH * (u + a1 * Math.sin(Math.PI * u) + a2 * Math.sin(2 * Math.PI * u) + a3 * Math.sin(3 * Math.PI * u));
    } else {
      const d = t - T; // ≤ 0.2
      p = HORSE_FINISH + (1 - HORSE_FINISH) * Math.min(1, 2 * d * (1 - d * 1.5) / 0.25);
    }
    out[h] = Math.max(0, Math.min(1, p));
  }
  return out;
}

export class HorseLogic implements TableLogic {
  readonly state: HorseTable;
  private probs: number[] = [];
  private strengths: number[] = [];

  constructor(
    spot: TableSpot,
    private host: TableHost,
  ) {
    this.state = { kind: "horses", id: spot.id, phase: "betting", deadline: 0, seats: Array.from({ length: spot.seats.length || 6 }, () => null), horses: [], bets: [], race: null, payouts: {} };
    this.newField();
  }

  private send() {
    this.host.broadcast(this.state);
  }

  private newField() {
    const f = rollHorses(() => this.host.rng());
    this.probs = f.probs;
    this.strengths = f.strengths;
    Object.assign(this.state, { phase: "betting", deadline: this.host.now() + HR_BET_MS, horses: f.horses, bets: [], race: null, payouts: {} });
  }

  /** True win probabilities of the current field (for tests / debugging). */
  get trueProbs(): number[] {
    return [...this.probs];
  }

  sit(playerId: string): number {
    const existing = this.state.seats.indexOf(playerId);
    if (existing >= 0) return existing;
    const i = this.state.seats.indexOf(null);
    if (i < 0) return -1;
    this.state.seats[i] = playerId;
    this.send();
    return i;
  }

  leave(playerId: string): void {
    const i = this.state.seats.indexOf(playerId);
    if (i < 0) return;
    this.state.seats[i] = null; // bets stay on the race
    this.send();
  }

  handle(playerId: string, msg: ClientMsg): string | null {
    if (msg.t !== "horse_bet") return "Wrong table";
    if (!this.host.canBet()) return "Betting is closed";
    if (!this.state.seats.includes(playerId)) return "Take a seat first";
    if (this.state.phase !== "betting") return "Wait for the next race";
    if (this.state.bets.some((b) => b.playerId === playerId)) return "One bet per race";
    const { horse, amount } = msg;
    if (!Number.isInteger(horse) || horse < 0 || horse >= this.state.horses.length) return "Pick a horse";
    if (!Number.isInteger(amount) || amount < HR_MIN_BET) return `Minimum bet is ${HR_MIN_BET}`;
    if (!this.host.take(playerId, amount, `Horse bet on ${this.state.horses[horse].name}`)) return "Not enough money";
    this.state.bets.push({ playerId, horse, amount });
    this.send();
    return null;
  }

  tick(): void {
    const now = this.host.now();
    if (now < this.state.deadline) return;
    if (this.state.phase === "betting") {
      if (this.state.bets.length === 0) {
        this.newField(); // nobody bet: skip the race, new horses
        this.send();
        return;
      }
      const order = pickOrder(this.probs, this.strengths, () => this.host.rng());
      const seed = Math.floor(this.host.rng() * 2 ** 31);
      this.state.phase = "racing";
      this.state.race = { order, seed, startAt: now, durationMs: HR_RACE_MS };
      this.state.deadline = now + HR_RACE_MS;
      this.host.feed("And they're off! 🐎", "info", true);
      this.send();
    } else if (this.state.phase === "racing") {
      const winner = this.state.race!.order[0];
      const horse = this.state.horses[winner];
      const payouts: Record<string, number> = {};
      for (const b of this.state.bets) {
        if (!(b.playerId in payouts)) payouts[b.playerId] = 0;
        if (b.horse === winner) payouts[b.playerId] += Math.floor(b.amount * horse.odds);
      }
      for (const [pid, amt] of Object.entries(payouts)) {
        if (amt <= 0) continue;
        this.host.give(pid, amt, `${horse.name} won`);
        if (amt >= BIG) this.host.feed(`${this.host.nameOf(pid)} won ${amt} on ${horse.name}!`, "big");
      }
      this.host.feed(`${horse.name} wins the race at ×${horse.odds}!`, "win", true);
      this.state.payouts = payouts;
      this.state.phase = "result";
      this.state.deadline = now + HR_RESULT_MS;
      this.send();
    } else {
      this.newField();
      this.send();
    }
  }

  reset(): void {
    this.newField();
    this.send();
  }
}

export function createHorses(spot: TableSpot, host: TableHost): TableLogic {
  return new HorseLogic(spot, host);
}
