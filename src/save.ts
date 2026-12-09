// Progress that lasts between runs, kept in the browser's localStorage.

const KEY = "game-save-v1";

export interface Save {
  coins: number;
  bestSeconds: number;
  bestKills: number;
  runs: number;
  streak: number;
  lastDay: string;
  perm: Record<string, number>;
  name: string;
  /** Friend challenges this player created, waiting for a result link. Key: challenge id. */
  myChallenges: Record<string, { stake: number; t: number; settled: boolean; at: number }>;
  /** Ids of friends' challenges already played, so a link can't be replayed for coins. */
  played: string[];
}

const fresh = (): Save => ({
  coins: 50, // welcome coins, so a new player can accept a friend's challenge straight away
  bestSeconds: 0,
  bestKills: 0,
  runs: 0,
  streak: 0,
  lastDay: "",
  perm: {},
  name: "",
  myChallenges: {},
  played: [],
});

export function loadSave(): Save {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...fresh(), ...JSON.parse(raw) } : fresh();
  } catch {
    return fresh();
  }
}

export function writeSave(s: Save): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage full or blocked (private mode): progress just won't persist.
  }
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/** Gives the daily login reward once per UTC day. Returns coins awarded (0 if already claimed). */
export function claimDaily(s: Save): number {
  const now = new Date();
  const today = dayKey(now);
  if (s.lastDay === today) return 0;
  const yesterday = dayKey(new Date(now.getTime() - 86_400_000));
  s.streak = s.lastDay === yesterday ? s.streak + 1 : 1;
  s.lastDay = today;
  const reward = 10 * Math.min(s.streak, 7);
  s.coins += reward;
  writeSave(s);
  return reward;
}
