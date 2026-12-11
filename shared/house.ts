// The House (ticket 19): rules for the casino's shared room games and its floor. Pure logic, no DOM / Node.
// Play money only: nothing here is ever bought with real money or cashed out (CLAUDE.md, UK law).

import { crashPoint } from "./tables/machines";
import { HIGH_LIMIT } from "./layout";
export { HIGH_LIMIT };

// ---------------------------------------------------------------- the floor: high-limit room + pit boss
/** Cash you need on you to get past the velvet rope (and to sit at a high-limit table). */
export const HIGH_LIMIT_CASH = 50_000;
export const canEnterHighLimit = (cash: number) => cash >= HIGH_LIMIT_CASH;
export const inHighLimit = (x: number, z: number) => x > HIGH_LIMIT.minX && x < HIGH_LIMIT.maxX && z > HIGH_LIMIT.minZ && z < HIGH_LIMIT.maxZ;

/** Fights inside The House: one warning, a second strike inside PIT_WINDOW_MS and security walks you out. */
export const PIT_WINDOW_MS = 60_000;
export const PIT_STRIKES = 2;
export const PIT_BAN_MS = 90_000;
export interface PitRecord { strikes: number[]; banUntil: number }
export function pitStrike(rec: PitRecord, now: number): "warn" | "eject" {
  rec.strikes = rec.strikes.filter((t) => now - t <= PIT_WINDOW_MS);
  rec.strikes.push(now);
  if (rec.strikes.length < PIT_STRIKES) return "warn";
  rec.strikes = [];
  rec.banUntil = now + PIT_BAN_MS;
  return "eject";
}
export const pitBanned = (rec: PitRecord, now: number) => now < rec.banUntil;

// ---------------------------------------------------------------- progressive jackpot (shared, saved)
export const JACKPOT_SEED = 10_000;
/** Share of every slots bet that goes into the pot. */
export const JACKPOT_RATE = 0.01;
/** Chance per slots spin; a spin of JACKPOT_FULL_BET or more wins the whole pot, smaller spins a share. */
/** Z20: the pot returns ~2% of slots bets (the rate + the house's seed); 1/2500 with a $25k seed paid ~13%. */
export const JACKPOT_ODDS = 1 / 10_000;
export const JACKPOT_FULL_BET = 100;
export const JACKPOT_MAX = 1e9;
const cents = (v: number) => Math.round(v * 100) / 100;

/** One slots spin: grow the pot, then roll r (uniform) for the jackpot. */
export function jackpotSpin(pot: number, bet: number, r: number): { pot: number; win: number } {
  const grown = cents(Math.min(JACKPOT_MAX, pot + bet * JACKPOT_RATE));
  if (r >= JACKPOT_ODDS) return { pot: grown, win: 0 };
  const win = Math.floor(grown * Math.min(1, bet / JACKPOT_FULL_BET));
  return { pot: Math.max(JACKPOT_SEED, cents(grown - win)), win };
}

/** Untrusted save data (it went through a browser's storage). */
export function jackpotRestore(data: unknown): number {
  const pot = (data as { pot?: unknown } | null)?.pot;
  return typeof pot === "number" && Number.isFinite(pot) && pot >= JACKPOT_SEED && pot <= JACKPOT_MAX ? pot : JACKPOT_SEED;
}

// ---------------------------------------------------------------- Wheel of Fortune Bay (room event)
/** shortcut: every 10 real minutes of play (10 in-game minutes is only 10 s on a 24-minute day); tie to the clock if Jack wants. */
export const WOFB_EVERY_MS = 10 * 60_000;
export const WOFB_BET_MS = 25_000;
export const WOFB_SPIN_MS = 7_000;
export const WOFB_SHOW_MS = 6_000;
/** Colour of each of the 20 segments: 10 red, 6 blue, 3 green, 1 gold. */
export const WOFB_SEGMENTS = [0, 1, 0, 2, 0, 1, 0, 1, 0, 2, 0, 1, 0, 3, 0, 1, 0, 2, 0, 1] as const;
/** Stake x this comes back on your colour: 95-96% for every colour (see test). */
export const WOFB_PAYS = [1.9, 3.2, 6.4, 19] as const;
export const WOFB_COLOURS = ["Red", "Blue", "Green", "Gold"] as const;
export type WofbPhase = "idle" | "betting" | "spinning" | "result";
export interface WofbBet { id: string; name: string; colour: number; amount: number }
export interface WofbPublic { phase: WofbPhase; at: number; /** Server ms the next wheel opens. */ next: number; /** Landed segment, -1 until it spins. */ seg: number; bets: WofbBet[] }

export class WheelEvent {
  phase: WofbPhase = "idle";
  at: number;
  next: number;
  seg = -1;
  bets: WofbBet[] = [];
  constructor(now: number) { this.at = now; this.next = now + WOFB_EVERY_MS; }

  canBet(id: string, colour: number, amount: number): string | null {
    if (this.phase === "spinning" || this.phase === "result") return "The wheel is already spinning";
    if (this.phase !== "betting") return "The wheel isn't taking bets yet";
    if (!Number.isInteger(colour) || colour < 0 || colour >= WOFB_PAYS.length) return "Pick a colour";
    if (!Number.isInteger(amount) || amount < RR_MIN_BET) return `Minimum bet is $${RR_MIN_BET}`;
    if (amount > RR_MAX_BET) return `Max bet is $${RR_MAX_BET.toLocaleString("en-US")}`;
    return null;
  }

  place(id: string, name: string, colour: number, amount: number) {
    const b = this.bets.find((x) => x.id === id && x.colour === colour);
    if (b) b.amount += amount;
    else this.bets.push({ id, name, colour, amount });
  }

  tick(now: number, rng: () => number): "open" | "spin" | "land" | "close" | null {
    if (this.phase === "idle" && now >= this.next) { this.phase = "betting"; this.at = now; this.bets = []; this.seg = -1; this.next = now + WOFB_EVERY_MS; return "open"; }
    if (this.phase === "betting" && now >= this.at + WOFB_BET_MS) { this.phase = "spinning"; this.at = now; this.seg = Math.min(WOFB_SEGMENTS.length - 1, Math.floor(rng() * WOFB_SEGMENTS.length)); return "spin"; }
    if (this.phase === "spinning" && now >= this.at + WOFB_SPIN_MS) { this.phase = "result"; this.at = now; return "land"; }
    if (this.phase === "result" && now >= this.at + WOFB_SHOW_MS) { this.phase = "idle"; this.at = now; this.bets = []; return "close"; }
    return null;
  }

  /** Winners of the landed segment (call on "land"). */
  payouts(): { id: string; name: string; win: number }[] {
    const c = WOFB_SEGMENTS[this.seg];
    return this.bets.filter((b) => b.colour === c).map((b) => ({ id: b.id, name: b.name, win: Math.floor(b.amount * WOFB_PAYS[c]) }));
  }

  pub(): WofbPublic { return { phase: this.phase, at: this.at, next: this.next, seg: this.phase === "spinning" || this.phase === "result" ? this.seg : -1, bets: this.bets }; }
}

// ---------------------------------------------------------------- Rocket Rover (room-wide crash game)
/** Betting window before each launch, and how long the wreck stays on screen. */
export const RR_BET_MS = 10_000;
export const RR_POP_MS = 4_000;
/** The multiplier doubles every this many ms of flight (10x at ~20 s, 100x at ~40 s). */
export const RR_DOUBLE_MS = 6_000;
export const RR_MAX = 100;
export const RR_MIN_BET = 10;
/** Z20: the shared screens are floor games, so the floor's $1,000 table max. */
export const RR_MAX_BET = 1_000;

/** Multiplier `ms` after launch, floored to cents. */
export function rrMultiplier(ms: number): number {
  return Math.floor(2 ** (Math.max(0, ms) / RR_DOUBLE_MS) * 100 + 1e-9) / 100;
}

/** Where the rocket pops, from a uniform r: P(crash >= m) = 0.96 / m (4% house edge), capped at RR_MAX. */
export function rrCrash(r: number): number {
  return Math.min(RR_MAX, crashPoint(r));
}

export type RrPhase = "betting" | "flying" | "popped";
export interface RrBet { id: string; name: string; amount: number; /** Multiplier cashed out at; 0 = still riding (or lost). */ cashed: number }
export interface RrPublic { phase: RrPhase; /** Server ms the phase started. */ at: number; /** 0 until it pops (never sent early). */ crash: number; bets: RrBet[]; round: number }

/** One shared rocket for the whole room: bet in the window, cash out before it pops. */
export class RocketRound {
  phase: RrPhase = "betting";
  at: number;
  round = 1;
  bets: RrBet[] = [];
  private crash = 1;
  constructor(now: number) { this.at = now; }

  canBet(id: string, amount: number): string | null {
    if (this.phase !== "betting") return "The rocket already launched";
    if (!Number.isInteger(amount) || amount < RR_MIN_BET) return `Minimum bet is $${RR_MIN_BET}`;
    if (amount > RR_MAX_BET) return `Max bet is $${RR_MAX_BET.toLocaleString("en-US")}`;
    if (this.bets.some((b) => b.id === id)) return "You're already on this rocket";
    return null;
  }

  /** Call after canBet() said yes and the stake was taken. */
  place(id: string, name: string, amount: number) { this.bets.push({ id, name, amount, cashed: 0 }); }

  /** Cash out now: the payout (stake x multiplier), or 0 if there's nothing to cash or it already popped. */
  cash(id: string, now: number): number {
    const b = this.bets.find((x) => x.id === id);
    if (this.phase !== "flying" || !b || b.cashed) return 0;
    const m = rrMultiplier(now - this.at);
    if (m >= this.crash) return 0;
    b.cashed = m;
    return Math.floor(b.amount * m);
  }

  /** Advance the round; returns what changed (the module broadcasts it). */
  tick(now: number, rng: () => number): "fly" | "pop" | "open" | null {
    if (this.phase === "betting" && now >= this.at + RR_BET_MS) {
      this.phase = "flying"; this.at = now; this.crash = rrCrash(rng());
      return "fly";
    }
    if (this.phase === "flying" && rrMultiplier(now - this.at) >= this.crash) {
      this.phase = "popped"; this.at = now;
      return "pop";
    }
    if (this.phase === "popped" && now >= this.at + RR_POP_MS) {
      this.phase = "betting"; this.at = now; this.bets = []; this.round++;
      return "open";
    }
    return null;
  }

  pub(): RrPublic {
    return { phase: this.phase, at: this.at, crash: this.phase === "popped" ? this.crash : 0, bets: this.bets, round: this.round };
  }
}
