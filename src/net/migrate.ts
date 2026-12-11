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
import type { RoomState, ServerMsg } from "../../shared/protocol";
import { START_CASH, keyHash } from "../../shared/room/economy";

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
  /** Other room modules' saveRun() data by module name (RoomState.saved); each module validates its own. */
  modules?: Record<string, unknown>;
  /** Local Date.now() when taken (only compared within one browser). */
  savedAt: number;
}

/** Snapshots older than this are ignored (e.g. the tab comes back to the code much later). */
export const SNAPSHOT_MAX_AGE_MS = 10 * 60_000;

const r2 = (v: number) => Math.round(v * 100) / 100;
/** Connected players' spots by id: [x, z, 1 = car-local inside the Rover]. */
const spots = (st: RoomState) =>
  Object.fromEntries(st.players.filter((p) => p.connected).map((p) => [p.id, [r2(p.x), r2(p.z), (p as { rv?: 1 }).rv ? 1 : 0]]));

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
    // The clock's saved game time is as old as the last state message: take it fresh from serverNow. So are the
    // module saves' spots: crew.at is where everyone is now (snapshots), in the Rover (rv 1, car-local) or out (Z15).
    ...(st.saved ? { modules: { ...st.saved, crew: { at: spots(st), t: serverNow }, ...(st.clock ? { clock: { elapsed: serverNow - st.clock.epoch, dayMs: st.clock.dayMs } } : {}) } } : {}),
  };
}

// ---- save games: the host keeps the crew's progress in localStorage by room code ----
// The title's "Continue crew" lists them (up to MAX_SLOTS); friends rejoin by room code and get their own money,
// bag and goals back by player key, exactly as after a reload.

export interface SaveStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  /** Browsers' localStorage has these; the slot list and delete need them. */
  readonly length?: number;
  key?(i: number): string | null;
  removeItem?(k: string): void;
}
export const SAVE_PREFIX = "luckylobby.save.";
export const SAVE_EVERY_MS = 30_000;
/** Crews one browser keeps. New crew asks which to overwrite past this; a friend's copy never takes a new slot. */
export const MAX_SLOTS = 3;

/** One save game as the Continue list shows it. chapter: any module's saved `chapter` number (the story), else null. */
export interface SaveSlot { code: string; at: number; crew: string[]; chapter: number | null; day: number; bank: number; debt: number }

/** What a save holds, for its slot card. Untrusted data: defaults for anything odd. */
export function slotInfo(code: string, m: Record<string, unknown>, at: number): SaveSlot {
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  const eco = (m.economy ?? {}) as { crew?: unknown; bank?: unknown; money?: unknown; debt?: unknown };
  const crew = eco.crew && typeof eco.crew === "object" ? Object.values(eco.crew).filter((v): v is string => typeof v === "string").slice(0, 8) : [];
  // before the crew bank (ECO2) every player had a bank: the restore sums them, so does the card
  const old = eco.money && typeof eco.money === "object" ? Object.values(eco.money).reduce((s: number, v) => s + (Array.isArray(v) ? n(v[1]) : 0), 0) : 0;
  const clock = (m.clock ?? {}) as { elapsed?: unknown; dayMs?: unknown };
  const day = n(clock.dayMs) >= 60_000 ? Math.floor(n(clock.elapsed) / n(clock.dayMs)) + 1 : 1;
  const story = Object.values(m).find((v) => !!v && typeof v === "object" && typeof (v as { chapter?: unknown }).chapter === "number") as { chapter: number } | undefined;
  return { code, at, crew, chapter: story ? n(story.chapter) : null, day, bank: typeof eco.bank === "number" ? n(eco.bank) : old, debt: n(eco.debt) };
}

/** Every save game in this browser, last played first. */
export function listSaves(storage: SaveStorage | null): SaveSlot[] {
  const out: SaveSlot[] = [];
  try {
    for (let i = 0; storage?.key && i < (storage.length ?? 0); i++) {
      const k = storage.key(i);
      if (!k?.startsWith(SAVE_PREFIX)) continue;
      const code = k.slice(SAVE_PREFIX.length), m = readSave(storage, code);
      if (!m) continue;
      const at = Number((JSON.parse(storage.getItem(k)!) as { at?: unknown }).at) || 0; // saves before "at" count as oldest
      out.push(slotInfo(code, m, at));
    }
  } catch {
    /* storage blocked */
  }
  return out.sort((a, b) => b.at - a.at);
}

export function deleteSave(storage: SaveStorage | null, code: string): void {
  try {
    storage?.removeItem?.(SAVE_PREFIX + code);
  } catch {
    /* storage blocked */
  }
}

/** Big moments the host saves on at once (besides every 30 s and page hide): purchases, crew bank moves, brewing,
 *  the debt paid, a story chapter done (announce it as a "big" feed). */
export const bigMoment = (m: ServerMsg) =>
  (m.t === "feed" && (m.kind === "big" || m.kind === "win")) || m.t === "debt_cleared" || (m.t === "wallet" && m.reason.startsWith("bought "));
const PLAYER_KEY = "luckylobby.player";

/** localStorage in a browser; null elsewhere (Node tests) or when blocked. */
export function localSaves(): SaveStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Stable per-browser player key, made once (join's pkey): matches this player to their saved money. */
export function playerKey(storage: SaveStorage | null): string | undefined {
  try {
    let k = storage?.getItem(PLAYER_KEY);
    if (storage && !k) {
      k = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      storage.setItem(PLAYER_KEY, k);
    }
    return k ?? undefined;
  } catch {
    return undefined;
  }
}

interface Saveable {
  code: string;
  save(): Record<string, unknown>;
}

export function writeSave(storage: SaveStorage | null, room: Saveable, now = Date.now()): void {
  try {
    storage?.setItem(SAVE_PREFIX + room.code, JSON.stringify({ v: 1, code: room.code, at: now, modules: room.save() }));
  } catch {
    /* storage full / blocked */
  }
}

/** Module data for Room.restoreRun, or null. Untrusted: each module validates its own part.
 *  pkey (restoring as this browser): an old solo save's player is handed to it, see adoptOldSolo. */
export function readSave(storage: SaveStorage | null, code: string, pkey?: string): Record<string, unknown> | null {
  try {
    const o = JSON.parse(storage?.getItem(SAVE_PREFIX + code) ?? "null") as { v?: unknown; code?: unknown; modules?: unknown } | null;
    const m = o && o.v === 1 && o.code === code && o.modules && typeof o.modules === "object" && !Array.isArray(o.modules) ? (o.modules as Record<string, unknown>) : null;
    return m && pkey ? adoptOldSolo(m, pkey) : m;
  } catch {
    return null;
  }
}

/** Solo saves before per-browser keys kept the player (money, bag, home, goals) under pkey "local". Hand that to this
 *  browser's key when it has nothing of its own, or only an untouched start wallet (the old save opened on a newer
 *  build first): the two key hashes swap everywhere in the save. */
function adoptOldSolo(m: Record<string, unknown>, pkey: string): Record<string, unknown> {
  const old = `"${keyHash("local")}"`, mine = `"${keyHash(pkey)}"`;
  const money = (m.economy as { money?: Record<string, unknown> } | undefined)?.money;
  const fresh = (w: unknown) => w === undefined || w === START_CASH || JSON.stringify(w) === `[${START_CASH},0]`; // [cash, bank] before ECO2
  if (pkey === "local" || !money?.[old.slice(1, -1)] || !fresh(money[mine.slice(1, -1)])) return m;
  return JSON.parse(JSON.stringify(m).split(old).map((part) => part.split(mine).join(old)).join(mine)) as Record<string, unknown>;
}

/** A client's copy of the crew's save game (so a friend's progress as host is not lost when this browser hosts or
 *  Continues later). Never replaces a save that is further along by game clock: another run under the same code
 *  (a fresh room) can't wipe it. */
export function keepSave(storage: SaveStorage | null, code: string, modules: Record<string, unknown>, now = Date.now()): void {
  const elapsed = (m: Record<string, unknown> | null) => Number((m?.clock as { elapsed?: unknown } | undefined)?.elapsed) || 0;
  const old = readSave(storage, code);
  if (old && elapsed(old) > elapsed(modules)) return;
  if (!old && listSaves(storage).length >= MAX_SLOTS) return; // a friend's crew never pushes out one of yours
  writeSave(storage, { code, save: () => modules }, now);
}

/** Room code of the most recently written save game, or null. */
export function latestSave(storage: SaveStorage | null): string | null {
  return listSaves(storage)[0]?.code ?? null;
}

/** Host: save every 30 s, when the page is hidden or closed, and soon() after a big moment (see bigMoment). */
export function autosave(storage: SaveStorage | null, room: Saveable): { stop(): void; soon(): void } {
  if (!storage) return { stop: () => {}, soon: () => {} };
  const save = () => writeSave(storage, room);
  const iv = setInterval(save, SAVE_EVERY_MS);
  (iv as unknown as { unref?(): void }).unref?.();
  let pending: ReturnType<typeof setTimeout> | null = null;
  globalThis.addEventListener?.("pagehide", save);
  globalThis.addEventListener?.("visibilitychange", save);
  return {
    stop: () => {
      clearInterval(iv);
      if (pending) clearTimeout(pending);
      globalThis.removeEventListener?.("pagehide", save);
      globalThis.removeEventListener?.("visibilitychange", save);
    },
    // a buy or a bank move often comes in a burst (feed + wallet + state): one write a second later covers it
    soon: () => void (pending ??= setTimeout(() => { pending = null; save(); }, 1000)),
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
    ...(o.modules && typeof o.modules === "object" && !Array.isArray(o.modules) ? { modules: o.modules as Record<string, unknown> } : {}),
  };
}

/** shared/room.ts Room: hands each room module its saved data (before anyone joins, so "welcome" carries it). */
export interface RestorableRun {
  restoreRun(data: Record<string, unknown>): void;
}

/** The run module's save is the snapshot's own fields; every other module's is under `modules`. */
export function restoreRun(room: RestorableRun, s: RunSnapshot): void {
  room.restoreRun({ ...s.modules, run: s });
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
