// One game room: players, the shared wallet, the run (rounds/targets), tables and challenges.
// Pure logic (no Node/DOM APIs) so it can be unit-tested; server/index.ts wires it to sockets.
// Money is fictional play money only.

import { CARRY_MAX_MS, EMOTES, GRAB_IMMUNE_MS, GRAB_RANGE, KO_IMMUNE_MS, KO_MS, STRUGGLE_GAP_MS, STRUGGLES_TO_ESCAPE, THROW_DIST, PUNCH_COOLDOWN_MS, PUNCH_HP, PUNCH_RANGE, PUNCH_REGEN_MS } from "./protocol";
import type { Anim, CarState, ChallengeInfo, ChallengeKind, ClientMsg, Look, PlayerPublic, RoomState, ServerMsg, Table } from "./protocol";
import { TOWN_BOUNDS, DEALERSHIP } from "./town";
import { CAR_ENTER_RANGE, CAR_RESALE, MAX_CAR_SPEED, MAX_CARS, carExitSpot, carSpec } from "./cars";
import { ARENA, BANK, NPC_IDS, BANK_FEE, BANK_INTEREST, CHALLENGE_NAMES, FLOOR, SPAWN, TABLES } from "./layout";
import { challengeRewardMultiplier, isEventActive, nextEventDelayMs, payoutMultiplier, pickEvent, walletEffect, type CasinoEvent } from "./events";
import { ACCESSORIES, HATS, OUTFITS } from "./cosmetics";
import type { CreateTable, TableHost, TableLogic } from "./tables/types";
import { createTable } from "./tables/index";

export interface RoomOptions {
  code: string;
  now(): number;
  rng(): number;
  /** to = player id, or null for everyone. */
  send(to: string | null, msg: ServerMsg): void;
  /** Override table factory (tests). Defaults to shared/tables createTable. */
  createTable?: CreateTable;
}

export const MAX_PLAYERS = 8;
export const START_MONEY = 1000;
export const START_TARGET = 2000;
export const ROUND_MS = 180_000;
export const BANKRUPT_BELOW = 10;
export const RECONNECT_MS = 60_000;
export const CHALLENGE_COOLDOWN_MS = 40_000;
/** Anti-cheat: fastest legal movement (units/s) and rewarded challenges per player per round. */
export const MAX_SPEED = 6.5;
export const MAX_CHALLENGES_PER_ROUND = 3;
export const CHALLENGE_MIN_MS = 8_000;
export const CHALLENGE_MAX_MS = 120_000;
/**
 * Per-job rules. base: reward for a perfect run. cooldownMs: per-player wait after a run.
 * minPath: anti-cheat, units the server must see the player travel in the arena for a perfect
 * score (score is capped at travelled / minPath). 0 = not a movement job (Count the Shoe), so its
 * reward is kept low and it needs a longer minimum duration (minMs) instead.
 */
export const CHALLENGE_RULES: Record<ChallengeKind, { base: number; cooldownMs: number; minPath: number; minMs: number }> = {
  vault: { base: 450, cooldownMs: 45_000, minPath: 40, minMs: CHALLENGE_MIN_MS },
  lasers: { base: 400, cooldownMs: 40_000, minPath: 24, minMs: CHALLENGE_MIN_MS },
  courier: { base: 400, cooldownMs: 40_000, minPath: 45, minMs: CHALLENGE_MIN_MS },
  counter: { base: 250, cooldownMs: 50_000, minPath: 0, minMs: 20_000 },
};
export const CHALLENGE_BASE: Record<ChallengeKind, number> = {
  vault: CHALLENGE_RULES.vault.base,
  lasers: CHALLENGE_RULES.lasers.base,
  courier: CHALLENGE_RULES.courier.base,
  counter: CHALLENGE_RULES.counter.base,
};
const KINDS: ChallengeKind[] = ["vault", "lasers", "courier", "counter"];
const SNAP_MS = 80; // ~12/s
const CHAT_MS = 700;

interface Player extends PlayerPublic {
  key: string;
  leftAt: number;
  readyAt: Record<ChallengeKind, number>;
  challenge: { kind: ChallengeKind; token: string; startedAt: number; /** Server-observed path in the arena. */ maxX: number; travelled: number } | null;
  /** Anti-cheat: last accepted move (server time) for the speed check. */
  lastMoveAt: number;
  /** Rewarded challenges this round (farming cap). */
  roundChallenges: number;
  /** Moves rejected for impossible speed (for logging / kicking). */
  strikes: number;
  lastChat: number;
  /** Simple message budget (token bucket) against floods. */
  budget: number;
  budgetAt: number;
  /** Punching: hits left before a knock-out, when last hit / last punched, immunity after waking. */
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
  lastInteract: number;
  lastHonk: number;
}

const strip = (s: unknown, max: number): string | null => {
  if (typeof s !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const t = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim();
  return t.length >= 1 && t.length <= max ? t : null;
};
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ANIMS: Anim[] = ["idle", "walk", "sit", "cheer", "sad"];

function validLook(l: unknown): Look | null {
  if (!l || typeof l !== "object") return null;
  const o = l as Record<string, unknown>;
  if (typeof o.color !== "string" || !/^#[0-9a-f]{6}$/i.test(o.color)) return null;
  if (!HATS.some((h) => h.id === o.hat)) return null;
  if (!OUTFITS.some((h) => h.id === o.outfit)) return null;
  if (!ACCESSORIES.some((h) => h.id === o.accessory)) return null;
  return { color: o.color, hat: o.hat, outfit: o.outfit, accessory: o.accessory } as Look;
}

export class Room {
  readonly code: string;
  private o: RoomOptions;
  private players = new Map<string, Player>();
  private tables: TableLogic[];
  private nextId = 1;
  private lastSnap = 0;
  phase: RoomState["phase"] = "lobby";
  money = START_MONEY;
  target = START_TARGET;
  round = 0;
  roundEndsAt = 0;
  brokeMode = false;
  savings = 0;
  event: CasinoEvent | null = null;
  private nextEventAt = 0;
  /** Team-owned cars. speed/lastMoveAt are server-side only. */
  private cars = new Map<string, CarState & { speed: number; lastMoveAt: number }>();
  private nextCarId = 1;
  /** Casino staff gags: who's holding them, punch hits left, knocked out until. Cosmetic only. */
  private npcs = new Map<string, { heldBy: string | null; hp: number; lastHitAt: number; koUntil: number }>(
    NPC_IDS.map((id) => [id, { heldBy: null, hp: PUNCH_HP, lastHitAt: 0, koUntil: 0 }]),
  );
  stats = { won: 0, lost: 0, peak: START_MONEY, challenges: 0 };
  bestRound = 0;
  endReason: RoomState["endReason"] = "";
  hostId = "";

  constructor(o: RoomOptions) {
    this.o = o;
    this.code = o.code;
    const hostFor = (spot: (typeof TABLES)[number]): TableHost => ({
      now: () => o.now(),
      rng: () => o.rng(),
      money: () => this.money,
      take: (pid, amount, reason) => this.take(pid, amount, reason),
      // Casino events (Happy Hour, Hot Table, Cold Deck…) scale real payouts, never refunds.
      give: (pid, amount, reason) => {
        const ev = this.event && isEventActive(this.event, o.now()) ? this.event : null;
        const refund = /refund|returned/i.test(reason);
        const m = ev && !refund ? payoutMultiplier(ev, spot.kind, (spot as { game?: string }).game, spot.id) : 1;
        this.give(pid, amount * m, m !== 1 ? `${reason} (${ev!.name})` : reason);
      },
      broadcast: (table: Table) => o.send(null, { t: "table", table }),
      feed: (text, kind) => o.send(null, { t: "feed", text, kind }),
      nameOf: (pid) => this.players.get(pid)?.name ?? "Someone",
      canBet: () => this.phase === "playing",
    });
    this.tables = TABLES.map((spot) => (o.createTable ?? createTable)(spot, hostFor(spot)));
  }

  /** True when nobody is connected (disconnected players may still be waiting to reconnect). */
  get empty(): boolean {
    for (const p of this.players.values()) if (p.connected) return false;
    return true;
  }

  // ---- wallet ----

  private take(pid: string, amount: number, reason: string): boolean {
    if (this.phase !== "playing" || !num(amount) || amount <= 0 || amount > this.money) return false;
    amount = Math.floor(amount);
    this.money -= amount;
    this.stats.lost += amount;
    this.o.send(null, { t: "wallet", money: this.money, delta: -amount, by: pid, reason });
    this.afterMoney();
    return true;
  }

  private give(pid: string | null, amount: number, reason: string): void {
    if (!num(amount) || amount <= 0) return;
    amount = Math.floor(amount);
    this.money += amount;
    this.stats.won += amount;
    this.stats.peak = Math.max(this.stats.peak, this.money);
    this.o.send(null, { t: "wallet", money: this.money, delta: amount, by: pid, reason });
    this.afterMoney();
  }

  private afterMoney() {
    const broke = this.phase === "playing" && this.money + this.savings < this.target * 0.25;
    if (broke !== this.brokeMode) {
      this.brokeMode = broke;
      if (broke) this.o.send(null, { t: "feed", text: "BROKE MODE: emergency challenges pay triple!", kind: "danger" });
    }
    this.sendState();
  }

  /** No stakes on any table: safe to declare bankruptcy (pending bets might still pay out). */
  private noStakesPending(): boolean {
    return this.tables.every((t) => {
      const s = t.state;
      if (s.kind === "blackjack") return s.phase === "betting" && s.seats.every((x) => x.bet === 0);
      if (s.kind === "machine") return true; // machines pay out instantly: nothing pending
      if (s.kind === "horses") return s.phase === "betting" && s.bets.length === 0;
      if (s.kind === "poker") return s.phase === "ante" && s.seats.every((x) => x.ante === 0);
      return s.phase === "betting" && s.bets.length === 0;
    });
  }

  // ---- run ----

  runState(): Omit<RoomState, "players" | "tables"> {
    return {
      code: this.code, phase: this.phase, money: this.money, target: this.target, round: this.round,
      roundEndsAt: this.roundEndsAt, brokeMode: this.brokeMode, stats: { ...this.stats },
      savings: this.savings, event: this.event, cars: [...this.cars.values()].map(carPub),
      bestRound: this.bestRound, endReason: this.endReason, hostId: this.hostId,
    };
  }
  fullState(): RoomState {
    return { ...this.runState(), players: [...this.players.values()].map(pub), tables: this.tables.map((t) => t.state) };
  }
  private sendState() {
    this.o.send(null, { t: "state", state: this.runState() });
  }

  private startRun() {
    for (const t of this.tables) t.reset();
    this.phase = "playing";
    this.money = START_MONEY;
    this.savings = 0;
    for (const p of this.players.values()) if (p.inCar) this.leaveCar(p);
    for (const c of this.cars.values()) this.o.send(null, { t: "car", car: carPub(c), gone: true });
    this.cars.clear();
    this.event = null;
    this.nextEventAt = this.o.now() + nextEventDelayMs(() => this.o.rng(), 1);
    this.target = START_TARGET;
    this.round = 1;
    for (const q of this.players.values()) q.roundChallenges = 0;
    this.roundEndsAt = this.o.now() + ROUND_MS;
    this.brokeMode = false;
    this.endReason = "";
    this.stats = { won: 0, lost: 0, peak: START_MONEY, challenges: 0 };
    this.bestRound = Math.max(this.bestRound, 1);
    for (const p of this.players.values()) p.challenge = null;
    this.o.send(null, { t: "feed", text: `Round 1! Target ${this.target}`, kind: "info" });
    this.sendState();
    for (const t of this.tables) this.o.send(null, { t: "table", table: t.state });
  }

  private gameOver(reason: "bankrupt" | "missed_target") {
    this.phase = "gameover";
    this.endReason = reason;
    this.roundEndsAt = 0;
    this.event = null;
    this.brokeMode = false;
    for (const t of this.tables) t.reset();
    for (const p of this.players.values()) p.challenge = null;
    this.o.send(null, {
      t: "feed",
      text: reason === "bankrupt" ? "BANKRUPT! The wallet is empty. Game over." : `Missed the target of ${this.target}. Game over.`,
      kind: "danger",
    });
    this.sendState();
    for (const t of this.tables) this.o.send(null, { t: "table", table: t.state });
  }

  private endRound() {
    if (this.money + this.savings >= this.target) {
      if (this.savings > 0) {
        const interest = Math.floor(this.savings * BANK_INTEREST);
        this.savings += interest;
        if (interest > 0) this.o.send(null, { t: "feed", text: `The Piggy Bank paid ${interest} interest. The raccoon looks annoyed.`, kind: "win" });
      }
      this.round++;
      for (const q of this.players.values()) q.roundChallenges = 0;
      this.target = Math.ceil((this.target * 1.6) / 100) * 100;
      this.roundEndsAt = this.o.now() + ROUND_MS;
      this.bestRound = Math.max(this.bestRound, this.round);
      this.o.send(null, { t: "feed", text: `Round ${this.round}! Target ${this.target}`, kind: "big" });
      this.afterMoney(); // re-evaluates broke mode against the new target and sends state
    } else this.gameOver("missed_target");
  }

  // ---- casino events ----

  /** After restoring a run (P2P host migration): no event running, next one after a normal delay. */
  resumeEvents(now: number) {
    this.event = null;
    this.nextEventAt = now + nextEventDelayMs(() => this.o.rng(), Math.max(1, this.round));
  }

  private tickEvents(now: number) {
    if (this.event && !isEventActive(this.event, now)) {
      this.event = null;
      this.o.send(null, { t: "event", event: null });
      this.sendState();
    }
    if (this.event || now < this.nextEventAt) return;
    const rng = () => this.o.rng();
    const ev = pickEvent(rng, now, { round: this.round, money: this.money, target: this.target, brokeMode: this.brokeMode, last: this.lastEventKind });
    this.lastEventKind = ev.kind;
    this.event = ev;
    this.nextEventAt = ev.endsAt + nextEventDelayMs(rng, this.round);
    this.o.send(null, { t: "event", event: ev });
    this.o.send(null, { t: "feed", text: `${ev.name}: ${ev.blurb}`, kind: "info" });
    const d = walletEffect(ev, this.money);
    if (d > 0) this.give(null, d, ev.name);
    else if (d < 0) {
      // The Tax Man only touches the wallet, never the Piggy Bank.
      const amt = Math.min(this.money, Math.floor(-d));
      this.money -= amt;
      this.o.send(null, { t: "wallet", money: this.money, delta: -amt, by: null, reason: ev.name });
      this.afterMoney();
    } else this.sendState();
  }
  private lastEventKind: CasinoEvent["kind"] | undefined;

  // ---- players ----

  join(socketId: string, msg: Extract<ClientMsg, { t: "join" }>): string | null {
    void socketId;
    const key = typeof msg.key === "string" ? msg.key.slice(0, 64) : "";
    const name = strip(msg.name, 16) ?? "Player";
    const look = validLook(msg.look) ?? { color: "#5ad1ff", hat: "none", outfit: "tee", accessory: "none" };
    const level = num(msg.level) ? clamp(Math.floor(msg.level), 1, 99) : 1;

    let p = key ? [...this.players.values()].find((q) => q.key === key) : undefined;
    if (p && p.connected) {
      // Same key while still "connected" (old socket not closed yet): take over.
      p.connected = false;
    }
    if (p) {
      p.connected = true;
      p.name = name;
      p.look = look;
      p.level = level;
      if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = p.id;
      this.o.send(null, { t: "player", player: pub(p) });
    } else {
      if ([...this.players.values()].filter((q) => q.connected).length >= MAX_PLAYERS) return null;
      // Make room for the newcomer by dropping disconnected ghosts if over capacity.
      if (this.players.size >= MAX_PLAYERS) for (const q of this.players.values()) if (!q.connected) { this.remove(q.id); break; }
      const id = "p" + this.nextId++;
      const now = this.o.now();
      p = {
        id, name, look, level, x: SPAWN.x + (this.o.rng() - 0.5) * 2, z: SPAWN.z, ry: Math.PI, anim: "idle", seat: null, connected: true,
        key, leftAt: 0, readyAt: { vault: now, lasers: now, courier: now, counter: now }, challenge: null, lastChat: 0, budget: 40, budgetAt: now, lastMoveAt: now, roundChallenges: 0, strikes: 0,
        hp: PUNCH_HP, lastHitAt: 0, lastPunchAt: 0, immuneUntil: 0, koUntil: 0,
        carriedBy: null, carrying: null, carryStart: 0, struggles: 0, lastStruggle: 0, grabImmuneUntil: 0, lastInteract: 0, lastHonk: 0, inCar: null,
      };
      this.players.set(id, p);
      if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = id;
      this.o.send(null, { t: "join", player: pub(p) });
    }
    this.o.send(p.id, { t: "welcome", you: p.id, state: this.fullState(), challenges: this.challengeList(p), serverTime: this.o.now() });
    this.sendState(); // hostId may have changed
    return p.id;
  }

  disconnect(playerId: string) {
    const p = this.players.get(playerId);
    if (!p || !p.connected) return;
    this.standUp(p);
    this.dropCarry(p);
    if (p.inCar) this.leaveCar(p);
    p.connected = false;
    p.leftAt = this.o.now();
    p.challenge = null;
    this.o.send(null, { t: "player", player: pub(p) });
    if (this.hostId === playerId) this.reassignHost();
  }

  private remove(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    this.standUp(p);
    this.dropCarry(p);
    if (p.inCar) this.leaveCar(p);
    this.players.delete(id);
    this.o.send(null, { t: "leave", id });
    if (this.hostId === id) this.reassignHost();
  }

  private reassignHost() {
    const next = [...this.players.values()].find((q) => q.connected) ?? [...this.players.values()][0];
    const nid = next?.id ?? "";
    if (nid !== this.hostId) {
      this.hostId = nid;
      this.sendState();
    }
  }

  // ---- cars ----

  private inShowroom(p: Player) {
    const r = DEALERSHIP.showroom;
    return p.x >= r.minX - 0.5 && p.x <= r.maxX + 0.5 && p.z >= r.minZ - 0.5 && p.z <= r.maxZ + 0.5;
  }

  /** p gets out of their car and stands beside it. */
  private leaveCar(p: Player) {
    const car = p.inCar ? this.cars.get(p.inCar) : undefined;
    p.inCar = null;
    if (!car) return;
    const spec = carSpec(car.model)!;
    let seat = 0;
    if (car.driver === p.id) {
      car.driver = null;
      car.speed = 0;
    } else {
      seat = car.passengers.indexOf(p.id) + 1;
      car.passengers = car.passengers.filter((id) => id !== p.id);
    }
    const spot = carExitSpot(car, spec, seat);
    p.x = clamp(spot.x, TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX);
    p.z = clamp(spot.z, TOWN_BOUNDS.minZ, TOWN_BOUNDS.maxZ);
    p.lastMoveAt = this.o.now();
    p.anim = "idle";
    this.o.send(null, { t: "car", car: carPub(car) });
    this.o.send(null, { t: "player", player: pub(p) });
  }

  /** Put down (or throw) whatever carrier c is holding: a player or an NPC ("npc:<id>"). */
  private putDown(c: Player, thrown: boolean) {
    if (!c.carrying) return;
    if (c.carrying.startsWith("npc:")) {
      const id = c.carrying.slice(4);
      const n = this.npcs.get(id);
      if (n) n.heldBy = null;
      const d = thrown ? THROW_DIST : 0.9;
      const x = clamp(c.x + Math.sin(c.ry) * d, FLOOR.minX, FLOOR.maxX);
      const z = clamp(c.z + Math.cos(c.ry) * d, FLOOR.minZ, FLOOR.maxZ);
      c.carrying = null;
      this.o.send(null, { t: "release", by: c.id, target: `npc:${id}`, x, z, thrown });
      return;
    }
    const v = this.players.get(c.carrying);
    if (v) this.release(v, thrown);
    else c.carrying = null;
  }

  /** Put down whoever p carries, and free p if p is being carried. */
  private dropCarry(p: Player) {
    this.putDown(p, false);
    if (p.carriedBy) this.release(p, false);
  }

  /** Carried player v lands: thrown THROW_DIST ahead of the carrier, or set down just in front. */
  private release(v: Player, thrown: boolean) {
    const c = v.carriedBy ? this.players.get(v.carriedBy) : undefined;
    const now = this.o.now();
    const from = c ?? v;
    const d = thrown ? THROW_DIST : 0.9;
    v.x = clamp(from.x + Math.sin(from.ry) * d, FLOOR.minX, FLOOR.maxX);
    v.z = clamp(from.z + Math.cos(from.ry) * d, FLOOR.minZ, FLOOR.maxZ);
    v.carriedBy = null;
    v.lastMoveAt = now;
    v.grabImmuneUntil = now + GRAB_IMMUNE_MS;
    if (c) c.carrying = null;
    this.o.send(null, { t: "release", by: c?.id ?? v.id, target: v.id, x: v.x, z: v.z, thrown });
  }

  private standUp(p: Player) {
    if (!p.seat) return;
    this.tables.find((t) => t.state.id === p.seat!.table)?.leave(p.id);
    p.seat = null;
    if (p.anim === "sit") p.anim = "idle";
    this.o.send(null, { t: "player", player: pub(p) });
  }

  private challengeList(p: Player): ChallengeInfo[] {
    const mult = (1 + 0.5 * Math.max(0, this.round - 1)) * (this.brokeMode ? 3 : 1);
    return KINDS.map((kind) => ({ kind, name: CHALLENGE_NAMES[kind], maxReward: Math.round(CHALLENGE_BASE[kind] * mult), readyAt: p.readyAt[kind] }));
  }

  // ---- messages ----

  handle(playerId: string, msg: ClientMsg) {
    const p = this.players.get(playerId);
    if (!p || !p.connected || !msg || typeof msg !== "object" || typeof msg.t !== "string") return;
    const now = this.o.now();
    // Rate limit: refill 30 msgs/s, burst 40. "move" is cheap but counts too.
    p.budget = Math.min(40, p.budget + ((now - p.budgetAt) / 1000) * 30);
    p.budgetAt = now;
    if (p.budget < 1) return;
    p.budget--;
    const err = (m: string) => this.o.send(playerId, { t: "error", msg: m });
    // Knocked out: you can only lie there (and chat about it).
    if (p.koUntil > now && msg.t !== "chat" && msg.t !== "profile") return;

    switch (msg.t) {
      case "move": {
        if (!num(msg.x) || !num(msg.z) || !num(msg.ry)) return;
        // Anti-cheat: seated players are placed by the server; the arena is only reachable during a
        // challenge; and nobody may move faster than the game allows (no speed hacks or teleports).
        if (p.seat || p.carriedBy || p.inCar) return;
        const inArena = !!p.challenge;
        const b = inArena ? ARENA : TOWN_BOUNDS;
        const nx = clamp(msg.x, b.minX, b.maxX);
        const nz = clamp(msg.z, b.minZ, b.maxZ);
        // The job arena is a locked building: only players on a job may be inside it.
        if (!inArena && nx > ARENA.minX - 1 && nx < ARENA.maxX + 1 && nz > ARENA.minZ - 1 && nz < ARENA.maxZ + 1) {
          this.o.send(playerId, { t: "player", player: pub(p) });
          return;
        }
        const wasInBounds = p.x >= b.minX - 0.01 && p.x <= b.maxX + 0.01 && p.z >= b.minZ - 0.01 && p.z <= b.maxZ + 0.01;
        const elapsed = Math.max(now - p.lastMoveAt, 1) / 1000;
        const dist = Math.hypot(nx - p.x, nz - p.z);
        // Walking is 4.6–5 units/s; allow slack for network jitter and knock-backs.
        if (wasInBounds && dist > MAX_SPEED * elapsed + 1.5) {
          p.strikes++;
          // Snap the cheater back to where the server last saw them.
          this.o.send(playerId, { t: "player", player: pub(p) });
          return;
        }
        if (p.challenge && wasInBounds) {
          p.challenge.travelled += dist;
          p.challenge.maxX = Math.max(p.challenge.maxX, nx);
        }
        p.x = nx;
        p.z = nz;
        p.lastMoveAt = now;
        const held = p.carrying ? this.players.get(p.carrying) : undefined;
        if (held) {
          held.x = nx;
          held.z = nz;
          held.lastMoveAt = now;
        }
        if (Number.isFinite(msg.ry)) p.ry = msg.ry % (Math.PI * 2);
        if (ANIMS.includes(msg.anim)) p.anim = msg.anim;
        return;
      }
      case "profile": {
        const name = strip(msg.name, 16);
        const look = validLook(msg.look);
        if (!name || !look) return err("Invalid profile");
        p.name = name;
        p.look = look;
        if (num(msg.level)) p.level = clamp(Math.floor(msg.level), 1, 99);
        this.o.send(null, { t: "player", player: pub(p) });
        return;
      }
      case "sit": {
        const spot = TABLES.find((s) => s.id === msg.table);
        const table = this.tables.find((t) => t.state.id === msg.table);
        if (!spot || !table) return err("No such table");
        if (p.seat?.table === spot.id) return;
        if (Math.hypot(p.x - spot.x, p.z - spot.z) > spot.reach) return err("Walk closer to the table");
        if (p.challenge) return err("Finish your challenge first");
        if (p.carrying || p.carriedBy || p.inCar) return err("Hands full");
        this.standUp(p);
        const seat = table.sit(p.id);
        if (seat < 0) return err("Table full: you can watch");
        p.seat = { table: spot.id, seat };
        p.anim = "sit";
        const s = spot.seats[seat];
        if (s) {
          p.x = s.x;
          p.z = s.z;
        }
        this.o.send(null, { t: "player", player: pub(p) });
        return;
      }
      case "stand":
        return this.standUp(p);
      case "start":
        if (playerId !== this.hostId) return err("Only the host can start");
        if (this.phase === "playing") return;
        return this.startRun();
      case "bj_bet":
      case "bj_action":
      case "rl_bet":
      case "play":
      case "horse_bet":
      case "pk_ante":
      case "pk_action": {
        const table = this.tables.find((t) => t.state.id === msg.table);
        if (!table) return err("No such table");
        if (p.seat?.table !== table.state.id) return err("Sit down first");
        if ((msg.t === "bj_bet" || msg.t === "rl_bet" || msg.t === "play" || msg.t === "horse_bet" || msg.t === "pk_ante") && this.phase !== "playing") return err("Start the run first");
        const e = table.handle(playerId, msg);
        if (e) err(e);
        return;
      }
      case "challenge_start": {
        if (!KINDS.includes(msg.kind)) return;
        if (this.phase !== "playing") return err("Start the run first");
        if (p.seat) return err("Stand up first");
        if (p.challenge) return err("Already in a challenge");
        if (p.carrying || p.carriedBy) return err("Hands full");
        if (now < p.readyAt[msg.kind]) return err(`Cooling down: ${Math.ceil((p.readyAt[msg.kind] - now) / 1000)} s`);
        const token = Math.floor(this.o.rng() * 2 ** 32).toString(36) + Math.floor(this.o.rng() * 2 ** 32).toString(36);
        if (p.roundChallenges >= MAX_CHALLENGES_PER_ROUND) return err(`You've done ${MAX_CHALLENGES_PER_ROUND} challenges this round. Win some money at the tables!`);
        p.challenge = { kind: msg.kind, token, startedAt: now, maxX: ARENA.spawn.x, travelled: 0 };
        p.x = ARENA.spawn.x;
        p.z = ARENA.spawn.z;
        p.lastMoveAt = now;
        this.o.send(playerId, { t: "challenge_go", kind: msg.kind, token, seed: Math.floor(this.o.rng() * 2 ** 31), emergency: this.brokeMode });
        return;
      }
      case "challenge_end": {
        // NOTE: challenge gameplay is simulated in the player's browser, so the server cannot verify
        // the score. It only checks the token, kind and plausible timing (8–120 s), clamps the score,
        // and enforces a per-player cooldown. Good enough for a co-op game with friends.
        const c = p.challenge;
        if (!c || c.token !== msg.token || c.kind !== msg.kind || !num(msg.score)) return err("Invalid challenge");
        const dt = now - c.startedAt;
        p.challenge = null;
        // Back to the casino floor in front of the portals.
        p.x = clamp(p.x, FLOOR.minX, FLOOR.maxX) === p.x ? p.x : SPAWN.x;
        p.z = clamp(p.z, FLOOR.minZ, FLOOR.maxZ) === p.z ? p.z : SPAWN.z;
        p.lastMoveAt = now;
        const rules = CHALLENGE_RULES[c.kind];
        if (dt < rules.minMs || dt > CHALLENGE_MAX_MS) return err("Challenge timing invalid");
        if (this.phase !== "playing") return;
        // Anti-cheat: the score is simulated in the browser, so cap it by what the server actually saw.
        // Movement jobs: capped by distance travelled vs. the job's minimum path. Laser Grid also needs
        // forward progress to the safe (x 66+). Count the Shoe can't be observed: low base + min duration.
        let cap = 1;
        if (rules.minPath > 0) cap = clamp(c.travelled / rules.minPath, 0, 1);
        if (c.kind === "lasers") cap = Math.min(cap, clamp((c.maxX - ARENA.spawn.x) / (66 - ARENA.spawn.x), 0, 1));
        const score = Math.min(clamp(msg.score, 0, 1), cap);
        p.roundChallenges++;
        const emergency = this.brokeMode;
        const reward = Math.round(score * CHALLENGE_BASE[c.kind] * (1 + 0.5 * (this.round - 1)) * (emergency ? 3 : 1) * challengeRewardMultiplier(this.event && isEventActive(this.event, now) ? this.event : null));
        p.readyAt[c.kind] = now + rules.cooldownMs;
        this.stats.challenges++;
        if (reward > 0) this.give(playerId, reward, `${CHALLENGE_NAMES[c.kind]}${emergency ? " (emergency x3)" : ""}`);
        else this.sendState();
        this.o.send(null, { t: "challenge_result", by: playerId, kind: c.kind, score, reward });
        this.o.send(playerId, { t: "challenges", challenges: this.challengeList(p) });
        return;
      }
      case "chat": {
        const text = strip(msg.text, 140);
        if (!text || now - p.lastChat < CHAT_MS) return;
        p.lastChat = now;
        this.o.send(null, { t: "chat", id: playerId, name: p.name, text });
        return;
      }
      case "grab": {
        if (p.carrying) return this.putDown(p, true);
        if (typeof msg.target === "string" && msg.target.startsWith("npc:")) {
          const n = this.npcs.get(msg.target.slice(4));
          if (!n || n.heldBy || p.seat || p.challenge || p.carriedBy) return;
          n.heldBy = p.id;
          n.koUntil = 0;
          p.carrying = msg.target;
          p.carryStart = now;
          this.o.send(null, { t: "grab", by: p.id, target: msg.target });
          return;
        }
        const v = typeof msg.target === "string" ? this.players.get(msg.target) : undefined;
        if (!v || v === p || !v.connected) return;
        if (p.seat || p.challenge || p.carriedBy || p.inCar || v.seat || v.challenge || v.carriedBy || v.carrying || v.inCar) return;
        if (now < v.grabImmuneUntil) return err("They're still dizzy from the last ride");
        if (Math.hypot(v.x - p.x, v.z - p.z) > GRAB_RANGE) return;
        v.carriedBy = p.id;
        v.struggles = 0;
        p.carrying = v.id;
        p.carryStart = now;
        v.x = p.x;
        v.z = p.z;
        this.o.send(null, { t: "grab", by: p.id, target: v.id });
        return;
      }
      case "buy_car": {
        const spec = carSpec(msg.model);
        if (!spec) return;
        if (this.phase !== "playing") return err("The dealership opens when the run starts");
        if (!this.inShowroom(p)) return err("Walk into the showroom to buy");
        if (this.cars.size >= MAX_CARS) return err("The lot is full. Sell one first.");
        const color = spec.colors.includes(msg.color) ? msg.color : spec.colors[0];
        const used = new Set([...this.cars.values()].map((c) => `${c.x.toFixed(1)},${c.z.toFixed(1)}`));
        const slot = DEALERSHIP.lot.find((l) => !used.has(`${l.x.toFixed(1)},${l.z.toFixed(1)}`)) ?? DEALERSHIP.lot[0];
        if (!this.take(p.id, spec.price, `bought a ${spec.name}`)) return err("Not enough money in the pot");
        const car = { id: `c${this.nextCarId++}`, model: spec.model, color, x: slot.x, z: slot.z, ry: slot.ry, driver: null, passengers: [], speed: 0, lastMoveAt: now };
        this.cars.set(car.id, car);
        this.o.send(null, { t: "car", car: carPub(car) });
        this.o.send(null, { t: "feed", text: `${p.name} bought a ${spec.name} for the team!`, kind: "big" });
        this.sendState();
        return;
      }
      case "sell_car": {
        const car = this.cars.get(String(msg.car));
        if (!car) return;
        if (!this.inShowroom(p)) return err("Sell it at the dealership");
        if (car.driver || car.passengers.length) return err("Someone's in it!");
        const spec = carSpec(car.model)!;
        this.cars.delete(car.id);
        this.o.send(null, { t: "car", car: carPub(car), gone: true });
        this.give(p.id, Math.floor(spec.price * CAR_RESALE), `sold the ${spec.name}`);
        return;
      }
      case "car_enter": {
        const car = this.cars.get(String(msg.car));
        if (!car || p.inCar || p.seat || p.challenge || p.carrying || p.carriedBy) return;
        const spec = carSpec(car.model)!;
        // Measured to the car's footprint (long cars can be entered from the side), plus jitter slack.
        if (Math.hypot(car.x - p.x, car.z - p.z) > CAR_ENTER_RANGE + spec.length / 2 + 1) return err("Walk up to the car");
        if (!car.driver) car.driver = p.id;
        else if (car.passengers.length < spec.seats - 1) car.passengers.push(p.id);
        else return err("Car's full");
        p.inCar = car.id;
        p.x = car.x;
        p.z = car.z;
        this.o.send(null, { t: "car", car: carPub(car) });
        this.o.send(null, { t: "player", player: pub(p) });
        return;
      }
      case "car_exit":
        if (p.inCar) this.leaveCar(p);
        return;
      case "car_move": {
        const car = p.inCar ? this.cars.get(p.inCar) : undefined;
        if (!car || car.driver !== p.id || !num(msg.x) || !num(msg.z) || !num(msg.ry)) return;
        // Anti-cheat: no car goes faster than the fastest car (plus jitter slack), no teleports.
        const elapsed = Math.max(now - car.lastMoveAt, 1) / 1000;
        const nx = clamp(msg.x, TOWN_BOUNDS.minX, TOWN_BOUNDS.maxX);
        const nz = clamp(msg.z, TOWN_BOUNDS.minZ, TOWN_BOUNDS.maxZ);
        if (Math.hypot(nx - car.x, nz - car.z) > MAX_CAR_SPEED * elapsed + 2) {
          p.strikes++;
          this.o.send(playerId, { t: "car", car: carPub(car) }); // snap back
          return;
        }
        car.x = nx;
        car.z = nz;
        car.ry = msg.ry % (Math.PI * 2);
        car.speed = num(msg.speed) ? clamp(msg.speed, -MAX_CAR_SPEED, MAX_CAR_SPEED) : 0;
        car.lastMoveAt = now;
        for (const id of [car.driver, ...car.passengers]) {
          const q = id ? this.players.get(id) : undefined;
          if (q) { q.x = nx; q.z = nz; q.lastMoveAt = now; }
        }
        return;
      }
      case "honk": {
        if (!p.inCar || now - p.lastHonk < 300) return;
        p.lastHonk = now;
        this.o.send(null, { t: "honk", car: p.inCar });
        return;
      }
      case "interact": {
        // Cosmetic only: relay to everyone so the whole room sees the lever pulled / cannon fired.
        if (typeof msg.id !== "string" || !/^[a-z0-9-]{1,32}$/.test(msg.id) || now - p.lastInteract < 400) return;
        p.lastInteract = now;
        this.o.send(null, { t: "interact", by: p.id, id: msg.id });
        return;
      }
      case "struggle": {
        if (!p.carriedBy || now - p.lastStruggle < STRUGGLE_GAP_MS) return;
        p.lastStruggle = now;
        if (++p.struggles >= STRUGGLES_TO_ESCAPE) {
          const c = this.players.get(p.carriedBy);
          this.release(p, false);
          this.o.send(null, { t: "feed", text: `${p.name} wriggled free from ${c?.name ?? "someone"}!`, kind: "info" });
        }
        return;
      }
      case "bank": {
        if (this.phase !== "playing") return err("The bank opens when the run starts");
        if (Math.hypot(p.x - BANK.x, p.z - BANK.z) > BANK.reach) return err("Walk up to the Piggy Bank");
        if (!num(msg.amount) || msg.amount < 1) return;
        const amount = Math.floor(msg.amount);
        if (msg.action === "deposit") {
          if (amount > this.money) return err("Not enough in the wallet");
          this.money -= amount;
          this.savings += amount;
          this.o.send(null, { t: "wallet", money: this.money, delta: -amount, by: playerId, reason: "bank deposit" });
          this.o.send(null, { t: "feed", text: `${p.name} stashed ${amount} in the Piggy Bank`, kind: "info" });
        } else if (msg.action === "withdraw") {
          if (amount > this.savings) return err("Not that much in savings");
          const fee = Math.ceil(amount * BANK_FEE);
          this.savings -= amount;
          this.money += amount - fee;
          this.o.send(null, { t: "wallet", money: this.money, delta: amount - fee, by: playerId, reason: "bank withdrawal" });
          this.o.send(null, { t: "feed", text: `${p.name} took ${amount} out of the Piggy Bank (raccoon fee ${fee})`, kind: "info" });
        } else return;
        this.afterMoney();
        return;
      }
      case "punch": {
        // Anti-cheat: the server decides every hit (range, cooldown, nobody in a job, no knock-out loops).
        if (typeof msg.target === "string" && msg.target.startsWith("npc:")) {
          const n = this.npcs.get(msg.target.slice(4));
          if (!n || n.heldBy || n.koUntil > now) return;
          if (p.seat || p.challenge || p.carrying || p.carriedBy || p.inCar || now - p.lastPunchAt < PUNCH_COOLDOWN_MS) return;
          p.lastPunchAt = now;
          if (now - n.lastHitAt > PUNCH_REGEN_MS) n.hp = PUNCH_HP;
          n.lastHitAt = now;
          const ko = --n.hp <= 0;
          if (ko) {
            n.hp = PUNCH_HP;
            n.koUntil = now + KO_MS;
          }
          this.o.send(null, { t: "punch", by: p.id, target: msg.target, hp: ko ? 0 : n.hp, ko, koUntil: n.koUntil, dx: Math.sin(p.ry), dz: Math.cos(p.ry) });
          return;
        }
        const v = typeof msg.target === "string" ? this.players.get(msg.target) : undefined;
        if (!v || v === p || !v.connected) return;
        if (p.seat || p.challenge || p.carrying || p.carriedBy || p.inCar || now - p.lastPunchAt < PUNCH_COOLDOWN_MS) return;
        if (v.challenge || v.carriedBy || v.inCar || v.koUntil > now || v.immuneUntil > now) return;
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d > PUNCH_RANGE) return;
        p.lastPunchAt = now;
        if (now - v.lastHitAt > PUNCH_REGEN_MS) v.hp = PUNCH_HP;
        v.lastHitAt = now;
        v.hp--;
        const ko = v.hp <= 0;
        // Punching a carrier makes them drop whoever they're holding.
        this.putDown(v, false);
        if (ko) {
          this.standUp(v);
          v.hp = PUNCH_HP;
          v.koUntil = now + KO_MS;
        }
        const k = d > 0.01 ? 1 / d : 0;
        this.o.send(null, { t: "punch", by: p.id, target: v.id, hp: ko ? 0 : v.hp, ko, koUntil: v.koUntil, dx: (v.x - p.x) * k, dz: (v.z - p.z) * k });
        if (ko) this.o.send(null, { t: "feed", text: `${p.name} knocked out ${v.name}!`, kind: "info" });
        return;
      }
      case "emote":
        if (!(EMOTES as readonly string[]).includes(msg.emoji)) return;
        this.o.send(null, { t: "emote", id: playerId, emoji: msg.emoji });
        return;
    }
  }

  tick() {
    const now = this.o.now();
    for (const t of this.tables) t.tick();
    for (const p of [...this.players.values()]) if (!p.connected && now - p.leftAt > RECONNECT_MS) this.remove(p.id);
    for (const p of this.players.values()) {
      if (!p.carrying) continue;
      const v = p.carrying.startsWith("npc:") ? null : this.players.get(p.carrying);
      if (v === undefined || (v && !v.connected)) p.carrying = null;
      else if (now - p.carryStart > CARRY_MAX_MS) this.putDown(p, false);
    }
    for (const [id, n] of this.npcs) {
      if (n.koUntil && now >= n.koUntil) {
        n.koUntil = 0;
        this.o.send(null, { t: "wake", id: `npc:${id}`, x: 0, z: 0 });
      }
    }
    // Knocked-out players wake up back at the entrance, still in the same room.
    for (const p of this.players.values()) {
      if (!p.koUntil || now < p.koUntil) continue;
      if (p.carriedBy) this.release(p, false);
      p.koUntil = 0;
      p.immuneUntil = now + KO_IMMUNE_MS;
      p.x = clamp(SPAWN.x + (this.o.rng() - 0.5) * 4, FLOOR.minX, FLOOR.maxX);
      p.z = SPAWN.z;
      p.lastMoveAt = now;
      p.anim = "idle";
      this.o.send(null, { t: "wake", id: p.id, x: p.x, z: p.z });
    }
    if (this.phase === "playing") {
      this.tickEvents(now);
      if (this.money + this.savings < BANKRUPT_BELOW && this.noStakesPending()) this.gameOver("bankrupt");
      else if (now >= this.roundEndsAt) this.endRound();
    }
    if (now - this.lastSnap >= SNAP_MS && this.players.size > 0) {
      this.lastSnap = now;
      const players = [...this.players.values()].filter((p) => p.connected).map((p) => ({ id: p.id, x: p.x, z: p.z, ry: p.ry, anim: p.anim }));
      const cars = [...this.cars.values()].map((c) => ({ id: c.id, x: c.x, z: c.z, ry: c.ry, speed: c.speed }));
      this.o.send(null, { t: "snap", serverTime: now, players, cars });
    }
  }
}

function carPub(c: CarState): CarState {
  return { id: c.id, model: c.model, color: c.color, x: c.x, z: c.z, ry: c.ry, driver: c.driver, passengers: [...c.passengers] };
}

function pub(p: Player): PlayerPublic {
  return { id: p.id, name: p.name, look: { ...p.look }, level: p.level, x: p.x, z: p.z, ry: p.ry, anim: p.anim, seat: p.seat ? { ...p.seat } : null, connected: p.connected, koUntil: p.koUntil, carriedBy: p.carriedBy, inCar: p.inCar };
}
