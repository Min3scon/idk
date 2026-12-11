// NPC gamblers at the casino tables (ticket CAS2, docs/research/robbing-police-empire.md section 6): who they are
// (five personalities as four numbers and their own lines), how much they bet, how they play each game, how many
// seats they may take, and walking paths round the casino floor. Pure: the host drives them (shared/room/gamblers.ts).

import { handValue, type ClientMsg, type RouletteBet, type Table } from "../protocol";
import { FLOOR } from "../layout";
import { COLLIDERS, overlaps } from "../colliders";
import { evaluate } from "./poker-eval";

/** bold: bet size; luck: chases losses; chatty: talks at the table; sore: grumpy when they lose. */
export interface Persona { id: string; bold: number; luck: number; chatty: number; sore: number; win: readonly string[]; loss: readonly string[]; chat: readonly string[] }

export const PERSONAS: readonly Persona[] = [
  { id: "grandma", bold: 0.2, luck: 0.9, chatty: 0.8, sore: 0.1,
    win: ["Bingo! Wrong game. Still!", "Grandma's buying lunch!", "I've been doing this since 1962, dear."],
    loss: ["Oh, fiddlesticks.", "That's the bus fare gone.", "Back in my day the cards were nicer."],
    chat: ["Has anyone seen my handbag?", "My lucky socks are on, dear.", "I only came in for the toilets."] },
  { id: "intern", bold: 0.05, luck: 0.3, chatty: 0.5, sore: 0.6,
    win: ["Wait, I won? Is that allowed?", "I'm telling my manager!", "Oh wow. Oh WOW."],
    loss: ["That was my lunch money.", "I should be at work.", "Nobody tell my mum."],
    chat: ["Is the minimum bet per hand or per day?", "My boss thinks I'm at the dentist.", "Okay. Okay. Small bets. Small bets."] },
  { id: "bigshot", bold: 0.9, luck: 0.7, chatty: 0.7, sore: 0.9,
    win: ["Too easy!", "Put it on my yacht!", "Another day, another stack!"],
    loss: ["This deck is RIGGED!", "Do you know who I am?!", "I'll buy this casino and fire you."],
    chat: ["Bring me the good chips.", "I tip in gold bars.", "Watch and learn, kid."] },
  { id: "tourist", bold: 0.4, luck: 0.5, chatty: 0.9, sore: 0.3,
    win: ["Wait till they hear this back home!", "Selfie with the chips!", "Holiday's paid for!"],
    loss: ["Well, there goes the gift shop.", "Is that normal?", "Ah well, it's a holiday!"],
    chat: ["Which way is the beach?", "Is this the famous House?", "We drove nine hours for this!"] },
  { id: "shark", bold: 0.6, luck: 0.1, chatty: 0.3, sore: 0.4,
    win: ["As calculated.", "Mm-hm.", "The maths never lies."],
    loss: ["Variance.", "Hm. Noted.", "Statistically irrelevant."],
    chat: ["I count everything. Even sheep.", "Don't split tens.", "Watch the dealer's left hand."] },
];
/** When a player at their table wins big. */
export const SHOW_OFF = ["Show-off!", "Teach me your ways!", "Somebody get them a drink!", "WOOO!", "This table's HOT!", "Okay, legend!"];
/** Off home with empty pockets. */
export const BROKE = ["I'm cleaned out!", "That's me done.", "Back to the bus stop...", "The house always wins, huh."];
/** Crowd at a hot table. */
export const GASP = ["Ooooh!", "No WAY!", "Did you see that?!", "Again! Again!", "Get in!"];
export const WAITER = ["Lemonade? Sparkling water?", "Drinks! On the house!", "Mind the tray, sweetie.", "Who ordered the fizzy orange?"];

export const pick = <T>(a: readonly T[], rng: () => number): T => a[Math.floor(rng() * a.length) % a.length];

/** Their stake: table min x (1 + 4 x bold), x1.5 after two losses when they believe in luck, at most a quarter of
 *  their stack and the chapter's table limit (shared/story.ts maxBet), whole and rounded down to 5. 0 = can't cover it. */
export function npcStake(p: Persona, min: number, cap: number, stack: number, losses: number): number {
  if (stack < min || cap < min) return 0;
  let b = min * (1 + 4 * p.bold);
  if (losses >= 2 && p.luck > 0.6) b *= 1.5;
  b = Math.floor(Math.min(b, stack * 0.25, cap) / 5) * 5;
  return Math.max(min, Math.min(b, cap, stack));
}

/** A simple readable blackjack: hit to 12, stand on 17, 12-16 hit when the dealer shows 7+, double 10/11 if bold. */
export function bjMove(cards: number[], up: number, bold: number, canDouble: boolean): "hit" | "stand" | "double" {
  const v = handValue(cards), d = handValue([up]);
  if (canDouble && cards.length === 2 && bold > 0.3 && (v === 11 || (v === 10 && d < 10))) return "double";
  if (v <= 11) return "hit";
  if (v >= 17) return "stand";
  return d >= 7 || (v === 12 && d <= 3) ? "hit" : "stand";
}

/** Casino Hold'em on the flop: call with a pair or better, mostly with an ace or king high; otherwise fold, but
 *  bluff now and then (bolder people more). r = one random 0..1. */
export function pokerCall(hole: number[], flop: number[], bold: number, r: number): boolean {
  if (evaluate([...hole, ...flop]).rank >= 1) return true;
  if (hole.some((c) => c % 13 === 0 || c % 13 === 12)) return r < 0.7;
  return r < 0.08 + 0.3 * bold;
}

const OUTSIDE = ["red", "black", "odd", "even", "low", "high"] as const;
function rouletteBet(bold: number, rng: () => number): RouletteBet {
  return rng() < 0.1 + 0.3 * bold ? { kind: "number", n: Math.floor(rng() * 37) % 37 } : { kind: pick(OUTSIDE, rng) };
}

/** What an NPC seated at t does now (a message for the table), or null. stake 0 = no new bets. */
export function npcMove(t: Table, id: string, p: Persona, stake: number, stack: number, rng: () => number): ClientMsg | null {
  const table = t.id;
  switch (t.kind) {
    case "blackjack": {
      const i = t.seats.findIndex((s) => s.playerId === id), s = t.seats[i];
      if (!s) return null;
      if (t.phase === "betting" && s.status === "waiting") return stake ? { t: "bj_bet", table, amount: stake } : null;
      if (t.phase === "playing" && t.turn === i && s.status === "playing") return { t: "bj_action", table, action: bjMove(s.cards, t.dealer[0], p.bold, stack >= s.bet) };
      return null;
    }
    case "roulette":
      return t.phase === "betting" && stake && !t.bets.some((b) => b.playerId === id) ? { t: "rl_bet", table, bet: rouletteBet(p.bold, rng), amount: stake } : null;
    case "horses": {
      if (t.phase !== "betting" || !stake || t.bets.some((b) => b.playerId === id) || !t.horses.length) return null;
      // timid people back the favourite, bold ones a long shot
      const order = t.horses.map((h, i) => [h.odds, i] as const).sort((a, b) => a[0] - b[0]);
      return { t: "horse_bet", table, horse: order[Math.min(order.length - 1, Math.floor(p.bold * order.length * rng() * 1.5))][1], amount: stake };
    }
    case "poker": {
      const s = t.seats.find((x) => x.playerId === id);
      if (!s) return null;
      if (t.phase === "ante" && s.status === "waiting") return stake && stack >= stake * 3 ? { t: "pk_ante", table, amount: stake } : null;
      if (t.phase === "deciding" && s.status === "deciding") return { t: "pk_action", table, action: stack >= s.ante * 2 && pokerCall(s.cards, t.board.slice(0, 3), p.bold, rng()) ? "call" : "fold" };
      return null;
    }
    case "machine":
      return t.game === "slots" && stake && t.seats[0] === id ? { t: "play", table, amount: stake } : null;
  }
}

/** This round's result for id at t once it has settled: what they staked, what came back, and a key unique to the round. */
export function npcResult(t: Table, id: string): { staked: number; back: number; key: number } | null {
  switch (t.kind) {
    case "blackjack": {
      const s = t.seats.find((x) => x.playerId === id);
      return t.phase === "payout" && s && s.bet > 0 ? { staked: s.bet, back: s.payout ?? 0, key: t.deadline } : null;
    }
    case "roulette": case "horses": {
      if (t.phase !== "result") return null;
      let staked = 0;
      for (const b of t.bets as { playerId: string; amount: number }[]) if (b.playerId === id) staked += b.amount;
      return staked ? { staked, back: t.payouts[id] ?? 0, key: t.deadline } : null;
    }
    case "poker": {
      const s = t.seats.find((x) => x.playerId === id);
      return t.phase === "showdown" && s && s.ante > 0 ? { staked: s.ante + s.call, back: s.payout ?? 0, key: t.deadline } : null;
    }
    case "machine":
      return t.last && t.last.playerId === id ? { staked: t.last.amount, back: t.last.payout, key: t.last.at } : null;
  }
}

/** Who sits in each seat (player and NPC ids; empty seats left out). */
export function seated(t: Table): string[] {
  const out: string[] = [];
  for (const s of t.seats as (string | null | { playerId: string | null })[]) {
    const id = typeof s === "string" ? s : s?.playerId;
    if (id) out.push(id);
  }
  return out;
}

/** How many NPC gamblers a table should have: up to `want`, but a free seat for every player waiting nearby and one
 *  more on tables with several seats (never block the last free seat); a one-seat machine goes to any player near it. */
export function npcRoom(seats: number, players: number, waiting: number, want: number): number {
  return Math.max(0, Math.min(want, seats - players - waiting - (seats > 1 ? 1 : 0)));
}

/** A seat's name for the table panels: the player's, else the NPC gambler's (table.npcs), else null. */
export function seatName(state: { players: { id: string; name: string }[]; tables: Table[] }, id: string): string | null {
  const p = state.players.find((q) => q.id === id);
  if (p) return p.name;
  for (const t of state.tables) if (t.npcs?.[id]) return t.npcs[id];
  return null;
}

// ---------------------------------------------------------------- walking round the floor
/** Grid cell size (m) and body radius for paths round the tables and machines. */
const CELL = 0.5, BODY = 0.4;
const GW = Math.ceil((FLOOR.maxX - FLOOR.minX) / CELL), GH = Math.ceil((FLOOR.maxZ - FLOOR.minZ) / CELL);
let grid: Uint8Array | null = null;
const cx = (i: number) => FLOOR.minX + (i % GW + 0.5) * CELL, cz = (i: number) => FLOOR.minZ + (Math.floor(i / GW) + 0.5) * CELL;
const cellAt = (x: number, z: number) => {
  const gx = Math.min(GW - 1, Math.max(0, Math.floor((x - FLOOR.minX) / CELL))), gz = Math.min(GH - 1, Math.max(0, Math.floor((z - FLOOR.minZ) / CELL)));
  return gz * GW + gx;
};
/** 1 = solid; built once, the first time anyone walks. */
function solid(): Uint8Array {
  if (grid) return grid;
  grid = new Uint8Array(GW * GH);
  for (let i = 0; i < grid.length; i++) {
    const x = cx(i), z = cz(i);
    if (x < FLOOR.minX + BODY || x > FLOOR.maxX - BODY || z < FLOOR.minZ + BODY) grid[i] = 1;
    else for (const c of COLLIDERS) if (overlaps(c, x, z, BODY)) { grid[i] = 1; break; }
  }
  return grid;
}
function clear(ax: number, az: number, bx: number, bz: number, g: Uint8Array): boolean {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL * 0.5));
  for (let k = 1; k < n; k++) if (g[cellAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)]) return false;
  return true;
}
/** The nearest walkable cell to (x, z) within ~3 m, or -1. */
function free(x: number, z: number, g: Uint8Array): number {
  const c = cellAt(x, z);
  if (!g[c]) return c;
  let best = -1, bd = Infinity;
  for (let dz = -6; dz <= 6; dz++) for (let dx = -6; dx <= 6; dx++) {
    const gx = (c % GW) + dx, gz = Math.floor(c / GW) + dz;
    if (gx < 0 || gz < 0 || gx >= GW || gz >= GH || g[gz * GW + gx]) continue;
    const d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = gz * GW + gx; }
  }
  return best;
}
let prev: Int32Array | null = null;
/** Waypoints [x0, z0, x1, z1, ...] from (ax, az) round everything solid to (bx, bz) (the last leg goes straight to it,
 *  so a seat tucked against a table is reachable); [bx, bz] when there is no way through. */
export function floorPath(ax: number, az: number, bx: number, bz: number): number[] {
  const g = solid(), s = free(ax, az, g), e = free(bx, bz, g);
  if (s < 0 || e < 0 || clear(ax, az, bx, bz, g)) return [bx, bz];
  prev ??= new Int32Array(GW * GH);
  prev.fill(-1);
  prev[s] = s;
  const q = [s];
  for (let h = 0; h < q.length && prev[e] < 0; h++) { // breadth-first, 8 ways (no corner cutting)
    const c = q[h], x = c % GW, z = Math.floor(c / GW);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, nz = z + dz, n = nz * GW + nx;
      if ((!dx && !dz) || nx < 0 || nz < 0 || nx >= GW || nz >= GH || g[n] || prev[n] >= 0) continue;
      if (dx && dz && (g[z * GW + nx] || g[nz * GW + x])) continue;
      prev[n] = c;
      q.push(n);
    }
  }
  if (prev[e] < 0) return [bx, bz];
  const cells: number[] = [];
  for (let c = e; c !== s; c = prev[c]) cells.push(c);
  cells.reverse();
  // string-pull: from each anchor, jump to the furthest cell in plain sight
  const out: number[] = [];
  let ax2 = ax, az2 = az, k = 0;
  while (k < cells.length) {
    let j = k;
    while (j + 1 < cells.length && clear(ax2, az2, cx(cells[j + 1]), cz(cells[j + 1]), g)) j++;
    ax2 = cx(cells[j]); az2 = cz(cells[j]);
    out.push(ax2, az2);
    k = j + 1;
  }
  out.push(bx, bz);
  return out;
}
