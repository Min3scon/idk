// The House's floor life (ticket CAS2): NPC gamblers who sit at the tables and play WITH the crew, watchers who
// stroll between games and crowd round a big win, waiters with drinks. Gamblers sit in the same table games as players
// (same TableLogic, same rules, the chapter's table limits), bet from their own bankroll, react, leave when broke or
// bored and are replaced, and always leave seats for players. Bodies are networked NPCs (life.person): clients draw
// them with the shared avatar pool, about as many as the old rail birds. Rules: shared/tables/gamblers.ts.
// The tables module owns one of these and routes NPC stakes and winnings here.

import type { ClientMsg, Table } from "../protocol";
import { FLOOR, TABLES, type TableSpot } from "../layout";
import { CASINO_DOOR } from "../town";
import { maxBet } from "../story";
import type { TableLogic } from "../tables/types";
import { BROKE, floorPath, GASP, npcMove, npcResult, npcRoom, npcStake, PERSONAS, pick, seated, SHOW_OFF, WAITER, type Persona } from "../tables/gamblers";
import type { Job } from "../npc/life";
import { npcName } from "../npc/sim";
import type { NpcsModule } from "./npcs";
import type { LifeModule } from "./life";
import type { StoryModule } from "./story";
import type { RoomApi } from "./module";

/** NPC gamblers per table when nobody needs the seats (13 with the high-limit room open; the casino is the heaviest scene). */
export const WANT: Readonly<Record<string, number>> = { "bj-1": 2, "bj-2": 2, "bj-3": 1, "roulette-1": 2, "roulette-2": 1, "poker-1": 2, "horses-1": 1, "slots-3": 1, "hl-bj": 1 };
export const WATCHERS = 3, WAITERS = 2;
const MIN = 10, WALK = 1.3, THINK_MS = 250, BARK_MS = 4000;
const DOOR = { x: CASINO_DOOR.x, z: FLOOR.maxZ - 1.5 };
const JOBS: Job[] = ["tourist", "retiree", "local", "office", "tourist", "student"];
const inCasino = (x: number, z: number) => x > FLOOR.minX && x < FLOOR.maxX && z > FLOOR.minZ && z < FLOOR.maxZ;
const face = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z);
const spotOf = (id: string | null) => (id ? TABLES.find((s) => s.id === id) : undefined);
/** Where people stand to watch a table: behind the seats (+Z side), spread round the arc. */
function railAt(t: TableSpot, k: number) {
  const a = Math.PI * [0.06, 0.94, 0.3, 0.7][k % 4], R = t.seats.length > 1 ? t.r + 1.9 : t.r + 1.6;
  return { x: t.x + Math.cos(a) * R, z: t.z + Math.sin(a) * R };
}

export interface Gambler {
  id: string; role: "gambler" | "watcher" | "waiter"; p: Persona; name: string;
  stack: number; hands: number; maxHands: number; losses: number;
  /** The table they sit at or are heading to (watchers and waiters: the one they stand by). */
  table: string | null; sat: boolean;
  path: number[]; k: number; then: "sit" | "watch" | "serve" | "gone" | null;
  /** When a table move goes in (0 = none), the next stroll, the end of a cheer or slump, the last round seen, when to go. */
  pend: number; until: number; animUntil: number; key: number; leaveAt: number;
  /** Punched or scared off: the NPC brains run them until they calm down, then they head home. */
  scared: boolean;
}

export class Gamblers {
  private api!: RoomApi;
  private logic!: () => TableLogic[];
  private g = new Map<string, Gambler>();
  private lastThink = 0;
  private lastStep = 0;
  private lastNear = 0;
  private nearAt = -Infinity;
  private filled = false;
  private nextSpawn = 0;
  private seed = 0;
  private bark = new Map<string, number>();

  init(api: RoomApi, logic: () => TableLogic[]) { this.api = api; this.logic = logic; }

  has(id: string | null): id is string { return !!id && this.g.has(id); }
  nameOf(id: string): string | null { return this.g.get(id)?.name ?? null; }
  take(id: string, amount: number): boolean {
    const g = this.g.get(id);
    if (!g || !(amount > 0) || amount > g.stack) return false;
    g.stack -= amount;
    return true;
  }
  give(id: string, amount: number) { const g = this.g.get(id); if (g && amount > 0) g.stack += Math.floor(amount); }
  /** Everyone on the floor (tests, debugging). */
  list(): Gambler[] { return [...this.g.values()]; }

  private npcs() { return this.api.mod<NpcsModule>("npcs"); }
  private table(id: string | null) { return id ? this.logic().find((t) => t.state.id === id) : undefined; }
  private rng = () => this.api.rng();
  private ch() { return this.api.mod<StoryModule>("story")?.ch ?? 1; }

  // ---------------------------------------------------------------- tick
  tick(now: number) {
    const dt = Math.min(0.25, Math.max(0, (now - this.lastStep) / 1000));
    this.lastStep = now;
    if (this.g.size) this.walk(dt, now);
    if (now - this.lastThink < THINK_MS) return;
    this.lastThink = now;
    if (now - this.lastNear >= 1000) { this.lastNear = now; this.population(now); }
    for (const g of this.g.values()) if (!g.scared) this.think(g, now);
  }

  private walk(dt: number, now: number) {
    const npcs = this.npcs();
    for (const g of this.g.values()) {
      if (!g.then || g.scared) continue;
      const n = npcs?.get(g.id);
      if (!n) continue;
      let step = (g.animUntil === Infinity ? WALK * 2.2 : WALK) * dt; // hurrying over to a big win
      while (step > 0 && g.k < g.path.length) {
        const tx = g.path[g.k], tz = g.path[g.k + 1], dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz);
        if (d <= step) { n.x = tx; n.z = tz; step -= d; g.k += 2; continue; }
        n.x += (dx / d) * step; n.z += (dz / d) * step; n.ry = Math.atan2(dx, dz);
        step = 0;
      }
      n.anim = "walk";
      if (g.k >= g.path.length) this.arrive(g, now);
    }
  }

  private go(g: Gambler, x: number, z: number, then: Gambler["then"]) {
    const n = this.npcs()?.get(g.id);
    g.path = n ? floorPath(n.x, n.z, x, z) : [x, z];
    g.k = 0;
    g.then = then;
  }

  // ---------------------------------------------------------------- who is on the floor
  /** Players near or inside The House keep the floor alive; half a minute after the last one leaves it empties. */
  private population(now: number) {
    let near = false;
    for (const p of this.api.players()) {
      if (!p.connected || p.realm) continue;
      if (inCasino(p.x, p.z) || Math.hypot(p.x - CASINO_DOOR.x, p.z - CASINO_DOOR.z) < 30) near = true;
    }
    if (near) this.nearAt = now;
    if (now - this.nearAt > 30_000) {
      for (const g of [...this.g.values()]) this.remove(g);
      this.filled = false;
      return;
    }
    const npcs = this.npcs();
    for (const g of [...this.g.values()]) {
      const n = npcs?.get(g.id);
      if (!n) { this.stand(g); this.g.delete(g.id); continue; }
      if (n.mood === "busy" && !g.scared) continue;
      if (!g.scared) { g.scared = true; g.then = null; n.held = undefined; this.stand(g); continue; } // the brains take over
      if (n.mood === "busy" || n.mood === "walk" || n.mood === "idle") { // calmed down: that's enough casino for today
        g.scared = false; n.mood = "busy"; n.until = Infinity; g.table = null;
        this.go(g, DOOR.x, DOOR.z, "gone");
      }
    }
    // gamblers: fill each table up to the room it has (seated straight away the first time, walking in after that)
    for (const t of this.logic()) {
      const spot = spotOf(t.state.id), want = WANT[t.state.id];
      if (!spot || !want || npcStake(PERSONAS[0], Math.max(MIN, spot.min ?? 0), maxBet(this.ch()), Infinity, 0) === 0) continue;
      for (let mine = this.count(spot.id, false), room = this.room(t, spot, want); mine < room; mine++) {
        if (this.filled && now < this.nextSpawn) break;
        if (!this.spawn("gambler", spot, !this.filled)) return;
        if (this.filled) this.nextSpawn = now + 3000 + this.rng() * 5000;
      }
    }
    for (let i = this.roles("watcher"); i < WATCHERS; i++) if (!this.spawn("watcher", null, !this.filled)) return;
    for (let i = this.roles("waiter"); i < WAITERS; i++) if (!this.spawn("waiter", null, !this.filled)) return;
    this.filled = true;
  }

  private roles(r: Gambler["role"]) { let c = 0; for (const g of this.g.values()) if (g.role === r) c++; return c; }
  private count(tableId: string, seatedOnly: boolean) {
    let c = 0;
    for (const g of this.g.values()) if (g.role === "gambler" && g.table === tableId && (!seatedOnly || g.sat)) c++;
    return c;
  }

  /** How many NPCs table t may have now: players seated at it and waiting near it come first. */
  private room(t: TableLogic, spot: TableSpot, want: number): number {
    let players = 0, waiting = 0;
    for (const id of seated(t.state)) if (!this.g.has(id)) players++;
    for (const p of this.api.players()) {
      if (!p.connected || p.seat || p.realm) continue;
      if (Math.hypot(p.x - spot.x, p.z - spot.z) < spot.reach + 1) waiting++;
    }
    return npcRoom(t.state.seats.length, players, waiting, want);
  }

  private spawn(role: Gambler["role"], spot: TableSpot | null, here: boolean): boolean {
    const life = this.api.mod<LifeModule>("life");
    if (!life) return false;
    const k = this.seed++;
    const n = life.person(DOOR.x + (this.rng() - 0.5) * 3, DOOR.z, Math.PI, { job: role === "waiter" ? "clerk" : JOBS[k % JOBS.length], ambient: false, seed: 2600 + (k % 997) });
    if (!n) return false;
    n.mood = "busy"; n.until = Infinity; n.anim = "idle";
    if (role === "waiter") { n.name = `Waiter ${n.name.split(" ")[0]}`; n.held = "drink"; }
    // One name per person on the floor (Q4 #17: the same gambler at two tables at once).
    const taken = (name: string) => [...this.g.values()].some((o) => o.name === name);
    for (let i = 0; i < 12 && taken(n.name); i++) n.name = role === "waiter" ? `Waiter ${npcName(this.rng).split(" ")[0]}` : npcName(this.rng);
    const min = Math.max(MIN, spot?.min ?? 0);
    const g: Gambler = { id: n.id, role, p: pick(PERSONAS, this.rng), name: n.name, stack: Math.round(min * (15 + 40 * this.rng())), hands: 0,
      maxHands: spot?.kind === "machine" ? 12 + Math.floor(this.rng() * 14) : 6 + Math.floor(this.rng() * 10),
      losses: 0, table: spot?.id ?? null, sat: false, path: [], k: 0, then: null, pend: 0, until: 0, animUntil: 0, key: -1, leaveAt: 0, scared: false };
    this.g.set(n.id, g);
    if (role !== "gambler" || !spot) this.stroll(g, here);
    else if (!here || !this.sit(g, spot)) this.go(g, ...this.seatSpot(spot), "sit");
    return true;
  }

  /** The seat they'll probably get (the first free one). */
  private seatSpot(spot: TableSpot): [number, number] {
    const st = this.table(spot.id)?.state, free = st ? (st.seats as unknown[]).findIndex((s) => !(typeof s === "string" ? s : (s as { playerId: string | null } | null)?.playerId)) : 0;
    const s = spot.seats[Math.max(0, free)] ?? spot.seats[0];
    return [s.x, s.z];
  }

  // ---------------------------------------------------------------- sitting and getting up
  private sit(g: Gambler, spot: TableSpot): boolean {
    const t = this.table(spot.id), n = this.npcs()?.get(g.id);
    if (!t || !n) return false;
    const st = t.state as Table;
    (st.npcs ??= {})[g.id] = g.name; // before sit(): it broadcasts
    const i = t.sit(g.id);
    if (i < 0) { delete st.npcs[g.id]; return false; }
    const s = spot.seats[i] ?? spot.seats[0];
    n.x = s.x; n.z = s.z; n.ry = face(s.x, s.z, spot.x, spot.z); n.anim = "sit"; n.y = 0;
    Object.assign(g, { table: spot.id, sat: true, then: null, path: [], k: 0, pend: 0, key: npcResult(st, g.id)?.key ?? -1 });
    return true;
  }

  private stand(g: Gambler) {
    if (!g.sat) return;
    g.sat = false;
    const t = this.table(g.table);
    if (!t) return;
    t.leave(g.id);
    const st = t.state as Table;
    if (st.npcs) delete st.npcs[g.id];
  }

  /** Get up and go: to another table with room (walking between games) or out of the door. */
  private leave(g: Gambler, broke: boolean) {
    const from = g.table;
    this.stand(g);
    g.hands = 0; g.losses = 0; g.leaveAt = 0; g.maxHands = 6 + Math.floor(this.rng() * 10);
    if (broke) this.npcs()?.say(g.id, pick(BROKE, this.rng));
    if (!broke && this.rng() < 0.6) {
      for (const t of this.logic()) {
        const spot = spotOf(t.state.id), want = WANT[t.state.id];
        if (!spot || !want || spot.id === from || npcStake(g.p, Math.max(MIN, spot.min ?? 0), maxBet(this.ch()), g.stack / 4, 0) === 0) continue;
        if (this.count(spot.id, false) >= this.room(t, spot, want)) continue;
        g.table = spot.id;
        return this.go(g, ...this.seatSpot(spot), "sit");
      }
    }
    g.table = null;
    this.go(g, DOOR.x + (this.rng() - 0.5) * 3, DOOR.z, "gone");
  }

  /** A player wants a seat at a full table: the NPC with the smallest stack cashes out now. true = one got up. */
  makeRoom(tableId: string): boolean {
    const low = this.poorest(tableId);
    if (!low) return false;
    this.npcs()?.say(low.id, "Here, take my seat!");
    this.leave(low, false);
    return true;
  }

  private poorest(tableId: string): Gambler | null {
    let low: Gambler | null = null;
    for (const g of this.g.values()) if (g.sat && g.table === tableId && (!low || g.stack < low.stack)) low = g;
    return low;
  }

  private remove(g: Gambler) {
    this.stand(g);
    this.g.delete(g.id);
    this.npcs()?.remove(g.id);
  }

  // ---------------------------------------------------------------- arriving, strolling
  private arrive(g: Gambler, now: number) {
    const then = g.then, n = this.npcs()?.get(g.id);
    g.then = null; g.path = []; g.k = 0;
    if (!n) return;
    n.anim = "idle";
    if (then === "gone") return this.remove(g);
    if (then === "sit") {
      const t = this.table(g.table), spot = spotOf(g.table);
      if (!t || !spot || this.count(spot.id, true) >= this.room(t, spot, WANT[spot.id] ?? 0) || !this.sit(g, spot)) this.leave(g, false);
      return;
    }
    const spot = spotOf(g.table);
    if (spot) n.ry = face(n.x, n.z, spot.x, spot.z);
    g.until = now + (then === "serve" ? 2500 + this.rng() * 2500 : 9000 + this.rng() * 14_000);
    if (g.animUntil === Infinity) { n.anim = "cheer"; g.animUntil = now + 5000; } // rushed over to a big win
    if (then === "serve" && this.rng() < 0.35) this.npcs()?.say(g.id, pick(WAITER, this.rng));
  }

  /** Watchers drift to a table where something is happening (players at it), waiters do the rounds. here = start there. */
  private stroll(g: Gambler, here: boolean) {
    const ids = Object.keys(WANT);
    let spot = spotOf(ids[Math.floor(this.rng() * ids.length) % ids.length])!;
    if (g.role === "watcher" && this.rng() < 0.6) {
      const busy = TABLES.filter((s) => WANT[s.id] && (this.table(s.id) ? seated(this.table(s.id)!.state).some((id) => !this.g.has(id)) : false));
      if (busy.length) spot = busy[Math.floor(this.rng() * busy.length) % busy.length];
    }
    g.table = spot.id;
    const r = railAt(spot, Math.floor(this.rng() * 4)), then = g.role === "waiter" ? "serve" : "watch";
    const n = this.npcs()?.get(g.id);
    if (here && n) { n.x = r.x; n.z = r.z; g.then = then; return this.arrive(g, this.api.now()); }
    this.go(g, r.x, r.z, then);
  }

  // ---------------------------------------------------------------- playing
  private think(g: Gambler, now: number) {
    const n = this.npcs()?.get(g.id);
    if (!n || g.then) return;
    if (!g.sat) {
      if (n.anim !== "idle" && now >= g.animUntil) n.anim = "idle"; // a cheer, or a chat with a player
      if (now >= g.until) this.stroll(g, false);
      return;
    }
    const t = this.table(g.table), spot = spotOf(g.table);
    if (!t || !spot) return this.leave(g, false);
    const st = t.state as Table, min = Math.max(MIN, spot.min ?? 0);
    if (now >= g.animUntil) { n.anim = "sit"; n.ry = face(n.x, n.z, spot.x, spot.z); } // back in the seat, facing the game
    const r = npcResult(st, g.id);
    if (r && r.key !== g.key && (st.kind !== "machine" || now >= st.busyUntil)) { g.key = r.key; this.settled(g, st, r.staked, r.back, now); }
    if (g.leaveAt && now >= g.leaveAt) return this.leave(g, g.stack < min);
    // more NPCs here than the room left for players (someone walked up): the poorest one gets up
    if (this.count(spot.id, true) > this.room(t, spot, WANT[spot.id] ?? 1) && this.poorest(spot.id) === g) return this.leave(g, false);
    const stake = g.leaveAt ? 0 : npcStake(g.p, min, maxBet(this.ch()), g.stack, g.losses);
    if (!g.leaveAt && g.stack < min) g.leaveAt = now + 1500;
    const m: ClientMsg | null = npcMove(st, g.id, g.p, stake, g.stack, this.rng);
    if (!m) { g.pend = 0; return; }
    if (!g.pend) { g.pend = now + 600 + this.rng() * 1800; return; } // a beat to think, like a person
    if (now < g.pend) return;
    g.pend = 0;
    if (t.handle(g.id, m) === null && m.t !== "bj_action" && m.t !== "pk_action" && this.rng() < 0.12 * g.p.chatty) this.say(g, spot.id, pick(g.p.chat, this.rng));
  }

  /** A round settled for g: cheer or slump, say so (now and then), high-five a player beside them on a big win. */
  private settled(g: Gambler, t: Table, staked: number, back: number, now: number) {
    const n = this.npcs()?.get(g.id);
    g.hands++;
    if (!n) return;
    const win = back > staked, lost = back < staked, big = back >= staked * 2.5 || back - staked >= 500;
    g.losses = win ? 0 : lost ? g.losses + 1 : g.losses;
    // seated: no cheer/slump anim (none has a seated version; standing up for 1.5 s looked like leaving, Z10): the line says it
    if (win && this.rng() < 0.6) this.say(g, t.id, pick(g.p.win, this.rng));
    else if (lost && this.rng() < 0.25 + 0.3 * g.p.sore) this.say(g, t.id, pick(g.p.loss, this.rng));
    if (big && this.rng() < 0.5) {
      const mate = seated(t).find((id) => !this.g.has(id) && this.api.player(id));
      if (mate) this.api.send(null, { t: "high_five", a: g.id, b: mate });
    }
    if (g.hands >= g.maxHands) g.leaveAt = now + 1600;
  }

  /** Table talk: at most one line per table every 4 s. */
  private say(g: Gambler, tableId: string, text: string) {
    const now = this.api.now();
    if (now - (this.bark.get(tableId) ?? -Infinity) < BARK_MS) return;
    this.bark.set(tableId, now);
    this.npcs()?.say(g.id, text);
  }

  /** A player (by) won big or is on a heater at spotId: NPCs at that table cheer (one says so, one may high-five
   *  them), people at tables nearby look over and clap, and the watchers hurry over to crowd round. */
  cheer(spotId: string, by: string | null) {
    const spot = spotOf(spotId);
    if (!spot) return;
    const now = this.api.now(), npcs = this.npcs();
    let k = 0, spoke = false;
    for (const g of this.g.values()) {
      const n = npcs?.get(g.id);
      if (!n || g.scared) continue;
      const d = Math.hypot(n.x - spot.x, n.z - spot.z);
      if (g.sat && d < 14) {
        // they stay seated (Z10): the show-off line and the high five are the cheer
        if (g.table !== spotId) continue;
        if (!spoke) { spoke = true; this.say(g, spotId, pick(SHOW_OFF, this.rng)); }
        if (by && this.rng() < 0.4) { this.api.send(null, { t: "high_five", a: g.id, b: by }); by = null; }
      } else if (g.role === "watcher" && !g.sat && d < 32) {
        const r = railAt(spot, k++);
        g.table = spotId;
        g.animUntil = Infinity; // cheer once they get there (arrive)
        this.go(g, r.x, r.z, "watch");
        if (!spoke && d < 15) { spoke = true; npcs?.say(g.id, pick(GASP, this.rng)); }
      }
    }
  }
}
