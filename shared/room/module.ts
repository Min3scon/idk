// Room feature modules. shared/room.ts is a small core (players, join/leave, rate limit, snapshots) that
// hosts these; a feature adds a file in shared/room/ and one line in the module list in room.ts.
// Each module owns its messages (declared beside it, joined into ClientMsg / ServerMsg in protocol.ts),
// its state and its tick.

import type { ChallengeKind, ClientMsg, Look, PlayerPublic, RoomState, ServerMsg } from "../protocol";
import { normalizeLook } from "../look";
import type { Rect } from "../town";

/** A player as the room sees it. Feature modules set their own fields in onJoin. */
export interface Player extends PlayerPublic {
  key: string;
  /** Stable per-browser player key (localStorage): matches the player to their saved money. */
  pkey: string;
  leftAt: number;
  /** Anti-cheat: last accepted move (server time) for the speed check. */
  lastMoveAt: number;
  /** Anti-cheat: metres the next moves may still cover (see moveCredit). */
  moveCredit: number;
  /** Moves rejected for impossible speed (for logging / kicking). */
  strikes: number;
  /** Simple message budget (token bucket) against floods. */
  budget: number;
  budgetAt: number;
  // challenges
  readyAt: Record<ChallengeKind, number>;
  challenge: { kind: ChallengeKind; token: string; startedAt: number; /** Server-observed path in the arena. */ maxX: number; travelled: number } | null;

  // scuffle: hits left before a knock-out, when last hit / last punched, immunity after waking
  hp: number;
  lastHitAt: number;
  lastPunchAt: number;
  immuneUntil: number;
  /** Picking up: who I'm carrying, since when, wriggles while carried, grab immunity. */
  carrying: string | null;
  carryStart: number;
  struggles: number;
  lastStruggle: number;
  grabImmuneUntil: number;
  // social
  lastChat: number;
  lastInteract: number;
  /** interiors: moves are held inside this rect (an interior slot); null = the city. */
  realm: Rect | null;
  /** Walking around inside the Lucky Rover (RV3): spot and facing in car-local metres (x, z, x and z stay in the world
   *  at the van, kept up to date by the lobby module); null = not inside it. */
  aboard: { x: number; z: number; ry: number } | null;
  // cars
  lastHonk: number;
}

/** The snapshot being built for one player: modules fill their arrays (cars, later npcs...). */
export type SnapshotBuilder = Extract<ServerMsg, { t: "snap" }> & Record<string, unknown>;

/** What the room core gives its modules. */
export interface RoomApi {
  now(): number;
  rng(): number;
  /** to = player id, or null for everyone. */
  send(to: string | null, msg: ServerMsg): void;
  error(to: string, msg: string): void;
  player(id: string): Player | undefined;
  /** Every player, including disconnected ones still allowed to reconnect. */
  players(): IterableIterator<Player>;
  hostId(): string;
  /** A player's cash (owned by the economy module). take is false (and takes nothing) if they can't cover it. */
  take(pid: string, amount: number, reason: string): boolean;
  give(pid: string | null, amount: number, reason: string): void;
  /** Broadcast the run fields of the room state (after changing anything a module puts in state()). */
  sendState(): void;
  /** Another module by name. */
  mod<T extends RoomModule>(name: string): T;
}

export interface RoomModule {
  name: string;
  init?(room: RoomApi): void;
  /** true = consumed (later modules don't see it). */
  handle?(p: Player, msg: ClientMsg): boolean;
  tick?(now: number): void;
  /** A new player (not a reconnect): set this module's Player fields. */
  onJoin?(p: Player): void;
  /** Disconnect or removal: drop whatever the player was doing. */
  onLeave?(p: Player): void;
  /** Fields this module adds to the room state; full = the welcome (otherwise a "state" message). */
  state?(full: boolean): Partial<RoomState>;
  /** Extra top-level fields of p's welcome message. */
  welcome?(p: Player): Record<string, unknown>;
  snapshot?(forPlayer: Player, out: SnapshotBuilder): void;
  /** Sees every message a module sends (to = player id or null for everyone), after it went out. */
  observe?(to: string | null, msg: ServerMsg): void;
  /** Persistent state for P2P host migration: sent as RoomState.saved[name], restored by the next host. */
  saveRun?(): unknown;
  /** Untrusted (it went through a browser's storage): validate before use. */
  restoreRun?(data: unknown): void;
}

/** Validates and migrates a client-sent look (old outfit ids map onto the new clothing slots). */
export const validLook = normalizeLook;

export const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** AC1: seconds of top speed a mover can bank (jitter, bursts, knock-backs). Standing still banks no more than this. */
export const MOVE_SLACK_S = 3;
/** Distance a move may cover now: what was left plus top speed since the last accepted move, capped (undefined = full). */
export const moveCredit = (left: number | undefined, top: number, elapsed: number, slack: number) =>
  Math.min(top * MOVE_SLACK_S + slack, (left ?? Infinity) + top * elapsed);
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Snapshot precision: 0.01 m / 0.01 rad. */
export const quant = (v: number) => Math.round(v * 100) / 100;
/** Inside a vehicle: a car seat or riding in the walk-in Rover. Riders keep the van's world x/z, but nothing on the
 *  street reaches them: traffic, punches, shots, tasers and cuffs (Q4 #2, #3). */
export const inVehicle = (p: Player) => !!(p.inCar || p.aboard);

export const strip = (s: unknown, max: number): string | null => {
  if (typeof s !== "string") return null;
  // eslint-disable-next-line no-control-regex
  // AC1: no markup from players anywhere (names, chat, potion names): < > become look-alike quotes, so "<3" still reads.
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").replace(/</g, "‹").replace(/>/g, "›").trim();
  return t.length >= 1 && t.length <= max ? t : null;
};

/** Positions on the snapshot grid too, so a "player" message and a snapshot of the same spot agree. */
export function pub(p: Player): PlayerPublic {
  return { id: p.id, name: p.name, look: { ...p.look }, level: p.level, x: quant(p.x), z: quant(p.z), ry: quant(p.ry), anim: p.anim, seat: p.seat ? { ...p.seat } : null, connected: p.connected, koUntil: p.koUntil, carriedBy: p.carriedBy, inCar: p.inCar, cash: p.cash };
}
