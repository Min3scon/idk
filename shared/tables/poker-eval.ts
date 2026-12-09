// Poker hand evaluator: best 5 of up to 7 cards. Cards are 0..51 (rank = c % 13 with 0 = ace, suit = c / 13).

export const HAND_NAMES = ["High Card", "Pair", "Two Pair", "Three of a Kind", "Straight", "Flush", "Full House", "Four of a Kind", "Straight Flush", "Royal Flush"] as const;

export interface HandValue {
  /** 0 = High Card … 9 = Royal Flush. */
  rank: number;
  name: string;
  /** [rank, tiebreakers...] with card values 2..14 (ace high); compare lexicographically. */
  score: number[];
}

/** Card value 2..14 (ace = 14). */
const val = (c: number) => (c % 13 === 0 ? 14 : (c % 13) + 1);

/** Highest straight top card among the given distinct values (wheel A-5 counts as 5), or 0. */
function straightTop(vals: Set<number>): number {
  for (let top = 14; top >= 5; top--) {
    let ok = true;
    for (let k = 0; k < 5; k++) {
      const v = top - k === 1 ? 14 : top - k;
      if (!vals.has(v)) { ok = false; break; }
    }
    if (ok) return top;
  }
  return 0;
}

function make(rank: number, tie: number[]): HandValue {
  return { rank, name: HAND_NAMES[rank], score: [rank, ...tie] };
}

export function evaluate(cards: number[]): HandValue {
  const cs = cards.filter((c) => c >= 0 && c < 52);
  // Flush / straight flush.
  const bySuit: number[][] = [[], [], [], []];
  for (const c of cs) bySuit[Math.floor(c / 13)].push(val(c));
  const flushSuit = bySuit.find((s) => s.length >= 5);
  if (flushSuit) {
    const top = straightTop(new Set(flushSuit));
    if (top) return make(top === 14 ? 9 : 8, [top]);
  }
  const counts = new Map<number, number>();
  for (const c of cs) counts.set(val(c), (counts.get(val(c)) ?? 0) + 1);
  // Groups sorted by count desc, then value desc.
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const kickers = (exclude: number[], n: number) =>
    [...counts.keys()].filter((v) => !exclude.includes(v)).sort((a, b) => b - a).slice(0, n);

  if (groups[0]?.[1] === 4) return make(7, [groups[0][0], ...kickers([groups[0][0]], 1)]);
  if (groups[0]?.[1] === 3) {
    const pairs = groups.slice(1).filter((g) => g[1] >= 2).map((g) => g[0]);
    if (pairs.length) return make(6, [groups[0][0], Math.max(...pairs)]);
  }
  if (flushSuit) return make(5, [...flushSuit].sort((a, b) => b - a).slice(0, 5));
  const st = straightTop(new Set(counts.keys()));
  if (st) return make(4, [st]);
  if (groups[0]?.[1] === 3) return make(3, [groups[0][0], ...kickers([groups[0][0]], 2)]);
  if (groups[0]?.[1] === 2 && groups[1]?.[1] === 2) {
    const [a, b] = [groups[0][0], groups[1][0]];
    return make(2, [a, b, ...kickers([a, b], 1)]);
  }
  if (groups[0]?.[1] === 2) return make(1, [groups[0][0], ...kickers([groups[0][0]], 3)]);
  return make(0, kickers([], 5));
}

/** > 0 if a beats b, < 0 if b wins, 0 for a tie. */
export function compare(a: HandValue, b: HandValue): number {
  const n = Math.max(a.score.length, b.score.length);
  for (let i = 0; i < n; i++) {
    const d = (a.score[i] ?? 0) - (b.score[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}
