// Achievements and lucky chips: permanent, between-run progress kept in this browser.
// Lucky chips are an earn-only meta currency: they come from achievements and are spent on cosmetics.
// They are never sold, never bought with real money and never turn back into anything of value.
// Pure logic: pass a fake storage object to test it without a DOM.

import type { MachineGame } from "../../shared/protocol";
import { isFree, itemsForAchievement, priceOf } from "./unlocks";

/** Things that happened to THIS player. The game records them; the store decides what they unlock. */
export type GameEvent =
  /** A bet/play finished with a profit. amount = net profit (payout minus stake). */
  | { type: "win"; game: string; amount: number }
  /** A bet/play finished with a loss. amount = money lost (stake minus anything returned). */
  | { type: "loss"; game: string; amount: number }
  /** Got your stake back exactly: doesn't break or extend streaks. */
  | { type: "push"; game: string }
  /** You placed a bet / played. game = table kind ("blackjack", "roulette", "poker", "horses") or a machine game ("slots", "crash"...). */
  | { type: "played"; game: string }
  /** You were dealt a natural blackjack (two-card 21). */
  | { type: "blackjack" }
  /** The team reached the target and moved past `round` (round = the round just cleared). */
  | { type: "round_cleared"; round: number }
  /** The run ended. reason: "bankrupt" | "missed_target". round = the round it ended on. */
  | { type: "run_over"; reason: string; round: number }
  /** You finished a job (challenge). score 0..1, emergency = broke-mode triple pay. */
  | { type: "job_done"; kind: string; reward: number; emergency: boolean; score?: number }
  /** Your punch landed on someone. ko = it knocked them out. */
  | { type: "punched"; ko: boolean }
  /** Someone punched you. ko = you got knocked out. */
  | { type: "got_punched"; ko: boolean }
  /** The shared wallet's balance changed (for "peak wallet" achievements). */
  | { type: "wallet"; money: number }
  /** The team's Piggy Bank savings balance changed. */
  | { type: "savings"; amount: number }
  /** A random casino event started (kind from shared/events.ts, e.g. "tax_man"). */
  | { type: "casino_event"; kind: string };

export interface Stats {
  wins: number;
  losses: number;
  winStreak: number;
  lossStreak: number;
  bestWinStreak: number;
  bestLossStreak: number;
  biggestWin: number;
  plays: number;
  blackjacks: number;
  bestRoundCleared: number;
  bankruptcies: number;
  missedTargets: number;
  jobs: number;
  emergencyWins: number;
  perfectJobs: number;
  hits: number;
  kos: number;
  timesKoed: number;
  peakWallet: number;
  peakSavings: number;
  taxed: number;
  /** Table kinds played: blackjack, roulette, poker, horses, machine. */
  kinds: string[];
  /** Machine games played. */
  machines: string[];
}

export interface Achievement {
  id: string;
  name: string;
  description: string;
  /** Lucky chips awarded on unlock. */
  chips: number;
  /** Cosmetic ids this achievement unlocks directly (from unlocks.ts). */
  items: string[];
  /** Target for progress bars (1 = a one-off). */
  goal: number;
  /** Hidden until unlocked (shown as "???"). */
  secret?: boolean;
}

export const TABLE_KINDS = ["blackjack", "roulette", "poker", "horses", "machine"] as const;
export const MACHINE_GAMES = ["slots", "coinflip", "wheel", "highlow", "dice", "plinko", "crash", "cups"] as const satisfies readonly MachineGame[];
const isMachine = (g: string) => (MACHINE_GAMES as readonly string[]).includes(g);

interface Def extends Omit<Achievement, "items" | "goal"> {
  goal?: number;
  /** Current progress towards the goal, from the stats. */
  value(s: Stats): number;
}

const DEFS: Def[] = [
  { id: "first_win", name: "Beginner's Luck", description: "Win any bet.", chips: 5, value: (s) => s.wins },
  { id: "natural", name: "Natural Twenty-One", description: "Get dealt a blackjack.", chips: 10, value: (s) => s.blackjacks },
  { id: "hot_hands", name: "Hot Hands", description: "Win 3 bets in a row.", chips: 15, goal: 3, value: (s) => s.bestWinStreak },
  { id: "fire_brigade", name: "Somebody Call the Fire Brigade", description: "Win 6 bets in a row.", chips: 35, goal: 6, value: (s) => s.bestWinStreak },
  { id: "rough_patch", name: "It's Just a Rough Patch", description: "Lose 5 bets in a row.", chips: 5, goal: 5, value: (s) => s.bestLossStreak },
  { id: "high_roller", name: "High Roller", description: "Win over $1,000 on a single bet.", chips: 20, value: (s) => (s.biggestWin > 1000 ? 1 : 0) },
  { id: "whale", name: "Whale Watching", description: "Win over $5,000 on a single bet.", chips: 40, value: (s) => (s.biggestWin > 5000 ? 1 : 0) },
  { id: "regular", name: "Regular Customer", description: "Place 100 bets.", chips: 25, goal: 100, value: (s) => s.plays },
  { id: "tourist", name: "Casino Tourist", description: "Play blackjack, roulette, poker, the horses and a machine.", chips: 20, goal: TABLE_KINDS.length, value: (s) => s.kinds.length },
  { id: "button_masher", name: "Button Masher", description: `Play all ${MACHINE_GAMES.length} quick machine games.`, chips: 20, goal: MACHINE_GAMES.length, value: (s) => s.machines.length },
  { id: "round3", name: "Still Standing", description: "Clear round 3.", chips: 10, goal: 3, value: (s) => s.bestRoundCleared },
  { id: "round5", name: "Five Rounds of Bad Ideas", description: "Clear round 5.", chips: 25, goal: 5, value: (s) => s.bestRoundCleared },
  { id: "round10", name: "Professional Gambler (Unlicensed)", description: "Clear round 10.", chips: 60, goal: 10, value: (s) => s.bestRoundCleared },
  { id: "rock_bottom", name: "Rock Bottom", description: "Go bankrupt.", chips: 5, value: (s) => s.bankruptcies },
  { id: "frequent_flyer", name: "Frequent Bankruptee", description: "Go bankrupt 5 times.", chips: 15, goal: 5, value: (s) => s.bankruptcies },
  { id: "no_cigar", name: "Close, But No Cigar", description: "Run out of time before hitting the target.", chips: 5, value: (s) => s.missedTargets },
  { id: "honest_work", name: "Honest Work", description: "Finish a job.", chips: 5, value: (s) => s.jobs },
  { id: "employed", name: "Gainfully Employed", description: "Finish 15 jobs.", chips: 20, goal: 15, value: (s) => s.jobs },
  { id: "flawless", name: "Flawless Heist", description: "Get a perfect score on a job.", chips: 15, value: (s) => s.perfectJobs },
  { id: "clutch", name: "Clutch Paycheque", description: "Get paid for a job in emergency (broke) mode.", chips: 20, value: (s) => s.emergencyWins },
  { id: "slap_happy", name: "Slap Happy", description: "Land 25 punches.", chips: 10, goal: 25, value: (s) => s.hits },
  { id: "pugilist", name: "Friendly Fire", description: "Knock out a friend.", chips: 10, value: (s) => s.kos },
  { id: "glass_jaw", name: "Glass Jaw", description: "Get knocked out by a friend.", chips: 5, value: (s) => s.timesKoed },
  { id: "piggy", name: "Rainy Day Fund", description: "Stash $1,000 in the Piggy Bank.", chips: 10, value: (s) => (s.peakSavings >= 1000 ? 1 : 0) },
  { id: "taxed", name: "Death and Taxes", description: "Get a visit from the Tax Man.", chips: 5, value: (s) => s.taxed },
  { id: "deep_pockets", name: "Deep Pockets", description: "Get the shared wallet to $10,000.", chips: 25, value: (s) => (s.peakWallet >= 10_000 ? 1 : 0) },
];

export const ACHIEVEMENTS: Achievement[] = DEFS.map(({ value: _v, goal, ...d }) => ({ ...d, goal: goal ?? 1, items: itemsForAchievement(d.id).map((i) => i.id) }));

export const achievementName = (id: string) => ACHIEVEMENTS.find((a) => a.id === id)?.name;

// ---------------------------------------------------------------- storage

/** The bit of the Web Storage API we use (localStorage fits; tests pass a Map-backed fake). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const DEFAULT_KEY = "lucky-lobby-achievements-v1";

interface Saved {
  v: 1;
  chips: number;
  /** achievement id -> unlock time (ms) */
  unlocked: Record<string, number>;
  /** cosmetic ids owned (bought or earned) */
  items: string[];
  stats: Stats;
}

const freshStats = (): Stats => ({
  wins: 0, losses: 0, winStreak: 0, lossStreak: 0, bestWinStreak: 0, bestLossStreak: 0, biggestWin: 0, plays: 0,
  blackjacks: 0, bestRoundCleared: 0, bankruptcies: 0, missedTargets: 0, jobs: 0, emergencyWins: 0, perfectJobs: 0,
  hits: 0, kos: 0, timesKoed: 0, peakWallet: 0, peakSavings: 0, taxed: 0, kinds: [], machines: [],
});

const fresh = (): Saved => ({ v: 1, chips: 0, unlocked: {}, items: [], stats: freshStats() });

function load(storage: StorageLike | null, key: string): Saved {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return fresh();
    const p = JSON.parse(raw) as Partial<Saved>;
    if (p.v !== 1) return fresh();
    const stats = { ...freshStats(), ...p.stats };
    return {
      v: 1,
      chips: Math.max(0, Math.floor(Number(p.chips) || 0)),
      unlocked: p.unlocked && typeof p.unlocked === "object" ? p.unlocked : {},
      items: Array.isArray(p.items) ? p.items.filter((x) => typeof x === "string") : [],
      stats: { ...stats, kinds: Array.isArray(stats.kinds) ? stats.kinds : [], machines: Array.isArray(stats.machines) ? stats.machines : [] },
    };
  } catch {
    return fresh(); // corrupted save: start over rather than crash
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null; // storage blocked (privacy mode)
  }
}

// ---------------------------------------------------------------- store

export interface AchievementsStore {
  /** Feed in something that happened. Returns achievements unlocked by it (usually none). */
  record(e: GameEvent): Achievement[];
  list(): (Achievement & { unlocked: boolean; unlockedAt?: number; progress: number })[];
  chips(): number;
  /** Spend chips; false (and nothing spent) if you can't afford it. */
  spendChips(n: number): boolean;
  /** True for free items and items you own. */
  isUnlocked(itemId: string): boolean;
  /** Buy an item for good. cost defaults to its price in unlocks.ts. False if owned, not for sale or too expensive. */
  unlockItem(itemId: string, cost?: number): boolean;
  stats(): Readonly<Stats>;
  /** Called after every change (chips, unlocks, purchases). Returns an unsubscribe function. */
  onChange(fn: () => void): () => void;
}

export function createAchievements(storageKey = DEFAULT_KEY, storage: StorageLike | null = defaultStorage()): AchievementsStore {
  const data = load(storage, storageKey);
  const listeners = new Set<() => void>();

  const save = () => {
    try {
      storage?.setItem(storageKey, JSON.stringify(data));
    } catch {
      // storage full or blocked: progress just won't persist
    }
    for (const fn of listeners) fn();
  };

  const s = data.stats;
  const addUnique = (list: string[], v: string) => {
    if (!list.includes(v)) list.push(v);
  };

  function apply(e: GameEvent) {
    switch (e.type) {
      case "win":
        s.wins++;
        s.winStreak++;
        s.lossStreak = 0;
        s.bestWinStreak = Math.max(s.bestWinStreak, s.winStreak);
        s.biggestWin = Math.max(s.biggestWin, e.amount);
        break;
      case "loss":
        s.losses++;
        s.lossStreak++;
        s.winStreak = 0;
        s.bestLossStreak = Math.max(s.bestLossStreak, s.lossStreak);
        break;
      case "push":
        break;
      case "played":
        s.plays++;
        if (isMachine(e.game)) {
          addUnique(s.machines, e.game);
          addUnique(s.kinds, "machine");
        } else if ((TABLE_KINDS as readonly string[]).includes(e.game)) addUnique(s.kinds, e.game);
        break;
      case "blackjack":
        s.blackjacks++;
        break;
      case "round_cleared":
        s.bestRoundCleared = Math.max(s.bestRoundCleared, e.round);
        break;
      case "run_over":
        if (e.reason === "bankrupt") s.bankruptcies++;
        else if (e.reason === "missed_target") s.missedTargets++;
        s.winStreak = s.lossStreak = 0;
        break;
      case "job_done":
        s.jobs++;
        if (e.emergency && e.reward > 0) s.emergencyWins++;
        if ((e.score ?? 0) >= 0.999) s.perfectJobs++;
        break;
      case "punched":
        s.hits++;
        if (e.ko) s.kos++;
        break;
      case "got_punched":
        if (e.ko) s.timesKoed++;
        break;
      case "wallet":
        s.peakWallet = Math.max(s.peakWallet, e.money);
        break;
      case "savings":
        s.peakSavings = Math.max(s.peakSavings, e.amount);
        break;
      case "casino_event":
        if (e.kind === "tax_man") s.taxed++;
        break;
    }
  }

  const progressOf = (d: Def) => Math.min(d.goal ?? 1, d.value(s));

  function check(): Achievement[] {
    const got: Achievement[] = [];
    for (const d of DEFS) {
      if (data.unlocked[d.id] || progressOf(d) < (d.goal ?? 1)) continue;
      data.unlocked[d.id] = Date.now();
      data.chips += d.chips;
      const a = ACHIEVEMENTS.find((x) => x.id === d.id)!;
      for (const item of a.items) addUnique(data.items, item);
      got.push(a);
    }
    return got;
  }

  const isUnlocked = (itemId: string) => isFree(itemId) || data.items.includes(itemId);

  return {
    record(e) {
      apply(e);
      const got = check();
      // Stats change on nearly every event, so always save: it's a tiny JSON blob and events are rare.
      save();
      return got;
    },
    list() {
      return DEFS.map((d) => {
        const a = ACHIEVEMENTS.find((x) => x.id === d.id)!;
        const at = data.unlocked[d.id];
        return { ...a, unlocked: !!at, unlockedAt: at, progress: progressOf(d) };
      });
    },
    chips: () => data.chips,
    spendChips(n) {
      if (!Number.isFinite(n) || n < 0 || n > data.chips) return false;
      data.chips -= Math.floor(n);
      save();
      return true;
    },
    isUnlocked,
    unlockItem(itemId, cost = priceOf(itemId)) {
      if (isUnlocked(itemId) || cost === undefined || !Number.isFinite(cost) || cost < 0 || cost > data.chips) return false;
      data.chips -= Math.floor(cost);
      data.items.push(itemId);
      save();
      return true;
    },
    stats: () => s,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
