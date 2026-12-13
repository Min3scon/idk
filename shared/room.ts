// One game room: the core (players, join/leave/reconnect, rate limit, knock-out gate, movement checks,
// per-player snapshots, host id) hosting feature modules in shared/room/*.ts, which own everything else.
// Pure logic (no Node/DOM APIs) so it can be unit-tested; server/index.ts wires it to sockets.
// Money is fictional play money only.

import { ANIMS, type ClientMsg, type RoomState, type ServerMsg } from "./protocol";
import { RV_SPOT, TOWN_BOUNDS } from "./town";
import { ARENA } from "./layout";
import { randomLook } from "./look";
import type { CreateTable } from "./tables/types";
import { clamp, moveCredit, num, pub, quant, strip, validLook, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./room/module";
import { EconomyModule, keyHash } from "./room/economy";
import { ClockModule } from "./room/clock";
import { SettingsModule } from "./room/settings";
import { TablesModule } from "./room/tables";
import { ScuffleModule } from "./room/scuffle";
import { CarsModule } from "./room/cars";
import { ChallengesModule } from "./room/challenges";
import { SocialModule } from "./room/social";
import { CombatModule } from "./room/combat";
import { NpcsModule } from "./room/npcs";
import { LobbyModule } from "./room/lobby";
import { InteriorsModule } from "./room/interiors";
import { HomesModule } from "./room/homes";
import { InventoryModule } from "./room/inventory";
import { ShopsModule } from "./room/shops";
import { WantedModule } from "./room/wanted";
import { LifeModule } from "./room/life";
import { HouseModule } from "./room/house";
import { TrafficModule } from "./room/traffic";
import { CurfewModule } from "./room/curfew";
import { PotionsModule } from "./room/potions";
import { StoryModule } from "./room/story";
import { RobbingModule } from "./room/robbing";
import { CrewModule } from "./room/crew";

export { START_CASH, START_DEBT } from "./room/economy";
export { CHALLENGE_COOLDOWN_MS, MAX_CHALLENGES_PER_ROUND, CHALLENGE_MIN_MS, CHALLENGE_MAX_MS, CHALLENGE_RULES, CHALLENGE_BASE } from "./room/challenges";

export interface RoomOptions {
  code: string;
  now(): number;
  rng(): number;
  /** to = player id, or null for everyone. */
  send(to: string | null, msg: ServerMsg): void;
  /** Override table factory (tests). Defaults to shared/tables createTable. */
  createTable?: CreateTable;
  /** Extra feature modules (tests): they see messages before the built-in ones. */
  modules?: RoomModule[];
}

export const MAX_PLAYERS = 8;
export const RECONNECT_MS = 60_000;
/** Anti-cheat: fastest legal movement (units/s). */
export const MAX_SPEED = 6.5;
const SNAP_MS = 80; // ~12/s
/** Interest radius: players further than this from you are left out of your snapshots. */
export const PLAYER_VIEW = 250;

export class Room {
  readonly code: string;
  private o: RoomOptions;
  private players = new Map<string, Player>();
  private nextId = 1;
  private lastSnap = 0;
  hostId = "";
  private economy = new EconomyModule();
  /** Order matters: messages go to the first module that consumes them; ticks run in this order. */
  private modules: RoomModule[];

  constructor(o: RoomOptions) {
    this.o = o;
    this.code = o.code;
    this.modules = [
      ...(o.modules ?? []),
      new StoryModule(), // first: turns away bets over the chapter limit, talks to story characters before life does
      new LobbyModule(),
      new TablesModule(o.createTable),
      new ScuffleModule(),
      new CombatModule(),
      new CarsModule(),
      new ChallengesModule(),
      new SocialModule(),
      new ClockModule(),
      new SettingsModule(),
      new NpcsModule(),
      new InteriorsModule(),
      new WantedModule(),
      new HomesModule(), // before life: talking to the estate agent opens the listings
      new InventoryModule(), // before economy: it takes the "pickup" messages for dropped items
      new ShopsModule(),
      new LifeModule(),
      new HouseModule(),
      new TrafficModule(),
      new PotionsModule(),
      new RobbingModule(), // ROB1: after npcs, wanted, inventory and life (hooks, pockets, phone calls)
      new CurfewModule(), // H2: after wanted, inventory and interiors
      new CrewModule(), // CO1: after potions, robbing and shops (crew bonus hooks), lobby (late joiners)
      this.economy,
    ];
    const watchers = this.modules.filter((m) => m.observe);
    const api: RoomApi = {
      now: () => o.now(),
      rng: () => o.rng(),
      send: (to, msg) => { o.send(to, msg); for (const m of watchers) m.observe!(to, msg); },
      error: (to, msg) => o.send(to, { t: "error", msg }),
      player: (id) => this.players.get(id),
      players: () => this.players.values(),
      hostId: () => this.hostId,
      take: (pid, amount, reason) => this.economy.take(pid, amount, reason),
      give: (pid, amount, reason) => this.economy.give(pid, amount, reason),
      sendState: () => this.sendState(),
      mod: <T extends RoomModule>(name: string) => this.modules.find((m) => m.name === name) as T,
    };
    for (const m of this.modules) m.init?.(api);
  }

  get phase() { return this.economy.phase; }
  /** Tests: keep random casino events out of the way. */
  set nextEventAt(v: number) { this.economy.nextEventAt = v; }

  /** True when nobody is connected (disconnected players may still be waiting to reconnect). */
  get empty(): boolean {
    for (const p of this.players.values()) if (p.connected) return false;
    return true;
  }

  // ---- state ----

  /** Every module's saveRun() data by name: the save game and the host-migration payload. */
  save(): Record<string, unknown> {
    const saved: Record<string, unknown> = {};
    for (const m of this.modules) if (m.saveRun) saved[m.name] = m.saveRun();
    return saved;
  }

  private state(full: boolean) {
    const saved = this.save();
    return Object.assign({ code: this.code, hostId: this.hostId }, ...this.modules.map((m) => m.state?.(full)), Object.keys(saved).length ? { saved } : {});
  }
  runState(): Omit<RoomState, "players" | "tables"> {
    return this.state(false);
  }
  fullState(): RoomState {
    return { ...this.state(true), players: [...this.players.values()].map(pub) };
  }
  private sendState() {
    this.o.send(null, { t: "state", state: this.runState() });
  }

  /** P2P host migration: data by module name (see src/net/migrate.ts). Call before anyone joins. */
  restoreRun(data: Record<string, unknown>) {
    for (const m of this.modules) if (m.name in data) m.restoreRun?.(data[m.name]);
  }

  // ---- players ----

  join(socketId: string, msg: Extract<ClientMsg, { t: "join" }>): string | null {
    void socketId;
    const key = typeof msg.key === "string" ? msg.key.slice(0, 64) : "";
    let pkey = typeof msg.pkey === "string" && msg.pkey ? msg.pkey.slice(0, 64) : key;
    // Two tabs of one browser send the same pkey: the second tab keeps its own money etc. under its tab key
    // (sessionStorage, so it survives reloads), else saves would store one wallet for both.
    if (key && pkey !== key && (this.economy.hasSaved(keyHash(key)) || [...this.players.values()].some((q) => q.connected && q.pkey === pkey && q.key !== key))) pkey = key;
    const name = strip(msg.name, 16) ?? "Player";
    const look = validLook(msg.look) ?? randomLook();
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
      // A host migration / reload: your old id back (keyed by your player key), else the next one nobody had.
      const was = pkey ? this.economy.savedId(keyHash(pkey)) : undefined;
      let id = was && !this.players.has(was) ? was : "";
      while (!id || this.players.has(id) || (id !== was && this.economy.idTaken(id))) id = "p" + this.nextId++;
      const now = this.o.now();
      // Modules fill in their own fields (onJoin).
      p = {
        id, name, look, level, x: RV_SPOT.x + (this.o.rng() - 0.5) * 2, z: RV_SPOT.z, ry: RV_SPOT.ry, anim: "idle", seat: null, connected: true,
        key, pkey, leftAt: 0, budget: 40, budgetAt: now, lastMoveAt: now, moveCredit: Infinity, strikes: 0, koUntil: 0, carriedBy: null, inCar: null,
      } as Partial<Player> as Player;
      for (const m of this.modules) m.onJoin?.(p);
      this.players.set(id, p);
      if (!this.hostId || !this.players.get(this.hostId)?.connected) this.hostId = id;
      this.o.send(null, { t: "join", player: pub(p) });
    }
    const welcome = { t: "welcome", you: p.id, state: { ...this.fullState(), money: p.cash }, serverTime: this.o.now() };
    for (const m of this.modules) Object.assign(welcome, m.welcome?.(p));
    this.o.send(p.id, welcome as Extract<ServerMsg, { t: "welcome" }>);
    this.sendState(); // hostId may have changed
    return p.id;
  }

  disconnect(playerId: string) {
    const p = this.players.get(playerId);
    if (!p || !p.connected) return;
    for (const m of this.modules) m.onLeave?.(p);
    p.connected = false;
    p.leftAt = this.o.now();
    this.o.send(null, { t: "player", player: pub(p) });
    if (this.hostId === playerId) this.reassignHost();
  }

  private remove(id: string) {
    const p = this.players.get(id);
    if (!p) return;
    for (const m of this.modules) m.onLeave?.(p);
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
    // Knocked out: you can only lie there (and chat about it).
    if (p.koUntil > now && msg.t !== "chat" && msg.t !== "profile") return;

    if (msg.t === "move") return this.move(p, msg, now);
    if (msg.t === "profile") {
      const name = strip(msg.name, 16);
      const look = validLook(msg.look);
      if (!name || !look) return this.o.send(playerId, { t: "error", msg: "Invalid profile" });
      p.name = name;
      p.look = look;
      if (num(msg.level)) p.level = clamp(Math.floor(msg.level), 1, 99);
      this.o.send(null, { t: "player", player: pub(p) });
      return;
    }
    for (const m of this.modules) if (m.handle?.(p, msg)) return;
  }

  private move(p: Player, msg: Extract<ClientMsg, { t: "move" }>, now: number) {
    if (!num(msg.x) || !num(msg.z) || !num(msg.ry)) return;
    // Anti-cheat: seated players are placed by the server; the arena is only reachable during a
    // challenge; and nobody may move faster than the game allows (no speed hacks or teleports).
    if (p.seat || p.carriedBy || p.inCar || p.aboard) return; // aboard: rv_move (car-local) instead, shared/room/lobby.ts
    const inArena = !!p.challenge;
    const b = inArena ? ARENA : p.realm ?? TOWN_BOUNDS;
    const nx = clamp(msg.x, b.minX, b.maxX);
    const nz = clamp(msg.z, b.minZ, b.maxZ);
    // The job arena is a locked building: only players on a job may be inside it.
    if (!inArena && nx > ARENA.minX - 1 && nx < ARENA.maxX + 1 && nz > ARENA.minZ - 1 && nz < ARENA.maxZ + 1) {
      this.o.send(p.id, { t: "player", player: pub(p) });
      return;
    }
    const wasInBounds = p.x >= b.minX - 0.01 && p.x <= b.maxX + 0.01 && p.z >= b.minZ - 0.01 && p.z <= b.maxZ + 0.01;
    // Z19: moved out of a building by the host (wasted, busted...) and not let go yet: a late step from inside it must
    // not pull them back in (interiors' tick lets them go).
    if (p.realm && !wasInBounds) return this.o.send(p.id, { t: "player", player: pub(p) });
    const elapsed = Math.max(now - p.lastMoveAt, 1) / 1000;
    const dist = Math.hypot(nx - p.x, nz - p.z);
    // Walking is 4.6–5 units/s. AC1: a distance credit (refills at MAX_SPEED, holds MOVE_SLACK_S of it) absorbs jitter,
    // bursts and knock-backs, but no stream of messages beats MAX_SPEED on average and standing still banks no teleport.
    const credit = moveCredit(p.moveCredit, MAX_SPEED, elapsed, 1.5);
    if (wasInBounds && dist > credit) {
      p.strikes++;
      // Snap the cheater back to where the server last saw them.
      this.o.send(p.id, { t: "player", player: pub(p) });
      return;
    }
    p.moveCredit = Math.max(0, credit - dist);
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
    if ((ANIMS as readonly string[]).includes(msg.anim)) p.anim = msg.anim;
  }

  tick() {
    const now = this.o.now();
    for (const p of [...this.players.values()]) if (!p.connected && now - p.leftAt > RECONNECT_MS) this.remove(p.id);
    for (const m of this.modules) m.tick?.(now);
    if (now - this.lastSnap >= SNAP_MS && this.players.size > 0) {
      this.lastSnap = now;
      for (const me of this.players.values()) if (me.connected) this.o.send(me.id, this.snapshot(me, now));
    }
  }

  /** What `me` needs: nearby players (crew in my car always), quantised; modules add theirs (cars...). */
  private snapshot(me: Player, now: number): SnapshotBuilder {
    const players = [...this.players.values()]
      .filter((q) => q.connected && (Math.hypot(q.x - me.x, q.z - me.z) <= PLAYER_VIEW || (q.inCar !== null && q.inCar === me.inCar)))
      .map((q) => ({ id: q.id, x: quant(q.x), z: quant(q.z), ry: quant(q.ry), anim: q.anim }));
    const out: SnapshotBuilder = { t: "snap", serverTime: now, players };
    for (const m of this.modules) m.snapshot?.(me, out);
    return out;
  }
}
