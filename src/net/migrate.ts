// Host migration for peer-to-peer rooms (see p2p.ts): what survives when the browser running the room goes
// away, and who takes over.
//
// Every browser in a P2P room already mirrors the run (wallet, round, target, phase, timer, stats) from the
// host's messages, so the "snapshot" is just that mirror, saved to sessionStorage every second (so a reload
// keeps it) and frozen at the moment the host is lost (so a client that takes over restores it).
//
// What is NOT carried over: the current casino event, table hands in progress (bets already taken from the wallet are lost), players'
// challenge cooldowns and per-round challenge counts, seats and positions. Player ids change too (the new
// Room numbers players as they rejoin), which the UI already handles on "welcome".
import type { RoomState } from "../../shared/protocol";

export interface RunSnapshot {
  v: 1;
  code: string;
  phase: RoomState["phase"];
  money: number;
  target: number;
  round: number;
  /** Time left in the round when the snapshot was taken (the clock doesn't run while nobody hosts). */
  remainingMs: number;
  brokeMode: boolean;
  stats: RoomState["stats"];
  bestRound: number;
  endReason: RoomState["endReason"];
  /** Piggy Bank savings (0 if this build's Room has none). */
  savings: number;
  /** Local Date.now() when taken (only compared within one browser). */
  savedAt: number;
}

/** Snapshots older than this are ignored (e.g. the tab comes back to the code much later). */
export const SNAPSHOT_MAX_AGE_MS = 10 * 60_000;

export function takeSnapshot(st: RoomState, serverNow: number, localNow: number): RunSnapshot {
  return {
    v: 1,
    code: st.code,
    phase: st.phase,
    money: st.money,
    target: st.target,
    round: st.round,
    remainingMs: st.phase === "playing" ? Math.max(0, st.roundEndsAt - serverNow) : 0,
    brokeMode: st.brokeMode,
    stats: { ...st.stats },
    bestRound: st.bestRound,
    endReason: st.endReason,
    savings: typeof (st as { savings?: unknown }).savings === "number" ? (st as { savings: number }).savings : 0,
    savedAt: localNow,
  };
}

const fin = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.floor(v))) : null;

/** Validates a snapshot (from storage, so treat as untrusted). Null if unusable for room `code`. */
export function parseSnapshot(raw: unknown, code: string, localNow: number): RunSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.v !== 1 || o.code !== code) return null;
  if (o.phase !== "lobby" && o.phase !== "playing" && o.phase !== "gameover") return null;
  if (o.endReason !== "" && o.endReason !== "bankrupt" && o.endReason !== "missed_target") return null;
  const BIG = 1e12;
  const money = fin(o.money, 0, BIG);
  const target = fin(o.target, 0, BIG);
  const round = fin(o.round, 0, 1e6);
  const remainingMs = fin(o.remainingMs, 0, 24 * 3600_000);
  const bestRound = fin(o.bestRound, 0, 1e6);
  const savings = fin(o.savings ?? 0, 0, BIG);
  const savedAt = fin(o.savedAt, 0, Number.MAX_SAFE_INTEGER);
  const s = (o.stats ?? {}) as Record<string, unknown>;
  const stats = { won: fin(s.won, 0, BIG), lost: fin(s.lost, 0, BIG), peak: fin(s.peak, 0, BIG), challenges: fin(s.challenges, 0, 1e9) };
  if (money === null || target === null || round === null || remainingMs === null || bestRound === null || savings === null || savedAt === null) return null;
  if (stats.won === null || stats.lost === null || stats.peak === null || stats.challenges === null) return null;
  if (localNow - savedAt > SNAPSHOT_MAX_AGE_MS || savedAt - localNow > 60_000) return null;
  return {
    v: 1, code, phase: o.phase, money, target, round, remainingMs, brokeMode: o.brokeMode === true,
    stats: stats as RunSnapshot["stats"], bestRound, endReason: o.endReason, savings, savedAt,
  };
}

/**
 * The run fields of shared/room.ts Room. They are public on Room today, so a fresh Room can be put back
 * into the saved run by assigning them (before anyone joins, so "welcome" carries them).
 */
export interface RestorableRun {
  phase: RoomState["phase"];
  money: number;
  target: number;
  round: number;
  roundEndsAt: number;
  brokeMode: boolean;
  stats: RoomState["stats"];
  bestRound: number;
  endReason: RoomState["endReason"];
  savings?: number;
  resumeEvents?(now: number): void;
}

export function restoreRun(room: RestorableRun, s: RunSnapshot, now: number): void {
  room.phase = s.phase;
  room.money = s.money;
  room.target = s.target;
  room.round = s.round;
  room.roundEndsAt = s.phase === "playing" ? now + s.remainingMs : 0;
  room.brokeMode = s.phase === "playing" && s.brokeMode;
  room.stats = { ...s.stats };
  room.bestRound = s.bestRound;
  room.endReason = s.endReason;
  if (typeof room.savings === "number") room.savings = s.savings;
  // Don't fire a casino event on the restored room's first tick.
  room.resumeEvents?.(now);
}

const idNum = (id: string) => {
  const m = /(\d+)$/.exec(id);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
};

/**
 * Who should take over hosting, as seen from this browser's last view of the room: the players still
 * connected (minus the browser that was hosting), earliest joiner first. 0 = claim at once; rank r waits
 * r stagger periods first, so if the favourite is gone too the next one steps up. This only decides who
 * TRIES first: claiming the PeerJS id is atomic, so two browsers can never both host.
 */
export function claimRank(st: RoomState | null, hostPlayer: string, me: string): number {
  if (!st) return 0;
  const order = st.players
    .filter((p) => p.connected && p.id !== hostPlayer)
    .map((p) => p.id)
    .sort((a, b) => idNum(a) - idNum(b) || (a < b ? -1 : a > b ? 1 : 0));
  const i = order.indexOf(me);
  return i >= 0 ? i : order.length;
}
