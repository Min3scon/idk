// CO1: playing together beats playing side by side. Pings (Z / middle mouse: "Cop!", "Customer", "Here" on everyone's
// screen and minimap), body emotes and high-fives everyone sees, a crew bonus when you sell or rob with a crewmate
// close by (they get a lookout cut too), a hand up for a tased or knocked-out friend, and late joiners landing next
// to the crew instead of at a Rover parked kilometres away. Host rules only; the client is src/game/systems/crew.ts.

import { BODY_EMOTES, type ClientMsg, type EmoteId, type ServerMsg } from "../protocol";
import { RV_IN, RV_SHELL } from "../rv";
import { TOWN_BOUNDS } from "../town";
import { street } from "../interiors";
import { num, quant, strip, type Player, type RoomApi, type RoomModule } from "./module";
import type { CarsModule } from "./cars";
import type { CombatModule } from "./combat";
import type { EconomyModule } from "./economy";
import type { LobbyModule } from "./lobby";
import type { PotionsModule } from "./potions";
import type { RobbingModule } from "./robbing";

export const PING_KINDS = ["here", "go", "cop", "person", "car", "shop", "danger", "loot"] as const;
export type PingKind = (typeof PING_KINDS)[number];
/** One ping per player this often; a ping lives PING_LIFE_MS on screen (client). */
export const PING_GAP_MS = 400, PING_LIFE_MS = 9000, PING_RANGE = 260;
/** Crewmates within CREW_R m of a sale or a robbery make it a crew job: +CREW_PCT for the earner, LOOKOUT_PCT each
 *  for up to MAX_LOOKOUTS of them (new money, nobody's share is taken). */
export const CREW_R = 15, CREW_PCT = 0.1, LOOKOUT_PCT = 0.1, MAX_LOOKOUTS = 3;
/** High five: two crewmates within HIGH_FIVE_R m both press it within HIGH_FIVE_MS. */
export const HIGH_FIVE_R = 4, HIGH_FIVE_MS = 2500;
/** Helping up a tased / knocked-out crewmate: you must be this close. */
export const HELP_R = 2.2;
/** A late joiner lands beside a crewmate when the crew is this far from the Rover. */
export const FAR_FROM_RV = 60;
/** A host move's "where everyone was" is used only this soon after it was taken (ms). */
export const BACK_MS = 120_000;

/** The bonus for the earner and the cut for each lookout (0 with nobody near). */
export function crewCut(cash: number, near: number): { bonus: number; cut: number } {
  if (near <= 0 || !(cash > 0)) return { bonus: 0, cut: 0 };
  return { bonus: Math.max(1, Math.round(cash * CREW_PCT)), cut: Math.max(1, Math.round(cash * LOOKOUT_PCT)) };
}

export type CrewClientMsg =
  | { t: "mark"; x: number; z: number; kind: PingKind; /** what the pinger saw ("Cop!", "Gun shop"...) */ label?: string; /** an NPC / car id to follow */ target?: string }
  | { t: "pose"; pose: EmoteId }
  | { t: "high_five" }
  | { t: "help_up"; target: string };

export type CrewServerMsg =
  | { t: "mark"; id: string; x: number; z: number; kind: PingKind; label?: string; target?: string }
  | { t: "pose"; id: string; pose: EmoteId }
  /** a = who held it up first, b = who slapped it; wait = a raised hand with nobody to meet it (yet). */
  | { t: "high_five"; a: string; b?: string }
  /** To one player: their crew bonus (role crew) or lookout cut (role lookout); with = the other names. */
  | { t: "crew_bonus"; cash: number; role: "crew" | "lookout"; with: string }
  | { t: "helped_up"; by: string; id: string };

const POSES = new Set<string>(BODY_EMOTES.map((e) => e.id));
const KINDS = new Set<string>(PING_KINDS);
const free = (p: Player) => p.connected && !p.inCar && !p.challenge && !p.carriedBy;

export class CrewModule implements RoomModule {
  name = "crew";
  private api!: RoomApi;
  private lastPing = new Map<string, number>();
  /** AC1: last pose / high five per player (they go to everyone: a hacked client could send 30 a second). */
  private lastPose = new Map<string, number>();
  private hand = new Map<string, number>();
  /** Late joiners to put in the moving Rover once their welcome is out. */
  private toBoard: string[] = [];
  /** Joined this moment (onJoin runs before welcome): not a reconnect. */
  private fresh = new Set<string>();
  /** Dropped (disconnected) while riding in the Rover. */
  private riders = new Set<string>();
  /** Host moved (Z15): where each player was a moment before (the old host's last snapshot, by id): a world spot, or
   *  car-local in the Rover (rv). They come back exactly there, inside or outside it. */
  private back = new Map<string, { x: number; z: number; rv: boolean }>();
  /** Riders to put back at their own spot in the cabin (else RV_IN). */
  private cabinAt = new Map<string, { x: number; z: number; ry: number }>();

  init(api: RoomApi) {
    this.api = api;
    const potions = api.mod<PotionsModule>("potions"), rob = api.mod<RobbingModule>("robbing");
    if (potions) {
      const prev = potions.hooks.onEvent;
      potions.hooks.onEvent = (e) => { prev(e); if (e.ev === "sale" && e.street) this.crewJob(e.by, e.cash); };
    }
    if (rob) {
      const prev = rob.hooks.onEvent;
      rob.hooks.onEvent = (e) => {
        prev(e);
        if (e.ev === "pinch" && e.loot.id === "cash") this.crewJob(e.by, e.loot.n);
        else if (e.ev === "mug") this.crewJob(e.by, e.cash);
      };
    }
  }

  /** A shop till robbed (shops has no hook: we watch its message). */
  observe(_to: string | null, msg: ServerMsg) {
    if (msg.t === "shop" && msg.ev === "robbed") this.crewJob(msg.by, msg.cash);
  }

  /** Crewmates near the earner: a bonus for them and a lookout cut for each crewmate (closest first). */
  crewJob(by: string, cash: number) {
    const p = this.api.player(by);
    if (!p || !(cash > 0)) return;
    const near: [Player, number][] = [];
    for (const q of this.api.players()) {
      if (q === p || !q.connected) continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d <= CREW_R) near.push([q, d]);
    }
    if (!near.length) return;
    near.sort((a, b) => a[1] - b[1]);
    const mates = near.slice(0, MAX_LOOKOUTS).map(([q]) => q), { bonus, cut } = crewCut(cash, mates.length);
    this.api.give(p.id, bonus, "crew bonus");
    this.api.send(p.id, { t: "crew_bonus", cash: bonus, role: "crew", with: mates.map((q) => q.name).join(", ") });
    for (const q of mates) {
      this.api.give(q.id, cut, "lookout cut");
      this.api.send(q.id, { t: "crew_bonus", cash: cut, role: "lookout", with: p.name });
    }
  }

  onLeave(p: Player) {
    this.lastPing.delete(p.id);
    this.hand.delete(p.id);
    if (p.aboard) this.riders.add(p.id); // the lobby drops them out of the van on its next tick
  }

  /** Mid-run newcomers land next to the crew when the crew is out in the world away from the Rover (the lobby module
   *  lined them up at the van). If the van is rolling with crew aboard, they're put inside it. */
  onJoin(p: Player) {
    this.fresh.add(p.id);
    if (this.api.mod<EconomyModule>("economy")?.phase !== "playing") return;
    const rv = this.api.mod<CarsModule>("cars")?.rv();
    if (!rv) return;
    const b = this.back.get(p.id);
    if (b) { // a host move: the crew was here all along, so the spot beats the line-up, home and save spots (homes.ts)
      this.back.delete(p.id);
      if (!b.rv) Object.assign(p, { x: b.x, z: b.z, lastMoveAt: this.api.now() });
      else if (!rv.wreck) { Object.assign(p, { x: rv.x, z: rv.z }); this.cabinAt.set(p.id, { x: b.x, z: b.z, ry: 0 }); this.toBoard.push(p.id); }
      return;
    }
    const mates = [...this.api.players()].filter((q) => q.connected && q !== p);
    if (!mates.length) return;
    if (Math.hypot(p.x - rv.x, p.z - rv.z) > 15) return; // homes put them back where they were (a reload / new host)
    if (this.rolling()) { this.toBoard.push(p.id); return; }
    if (mates.some((q) => Math.hypot(q.x - rv.x, q.z - rv.z) < FAR_FROM_RV)) return; // someone is at the van: the line-up is fine
    // Beside the host, or a crewmate on foot over one at a wheel (1.4 m from a driver was inside their car, Z18).
    const free = (m: Player | undefined) => !!m && m.connected && !m.realm && !m.aboard;
    const host = this.api.player(this.api.hostId()), q = [host, ...mates].find((m) => free(m) && !m!.inCar) ?? (free(host) ? host : mates.find(free));
    if (!q) return;
    const side = q.ry + Math.PI / 2, n = mates.length, r = q.inCar ? 3.5 : 1.4;
    p.x = q.x + Math.sin(side) * r * (n % 2 ? 1 : -1);
    p.z = q.z + Math.cos(side) * r * (n % 2 ? 1 : -1);
    p.ry = q.ry;
    p.lastMoveAt = this.api.now();
  }

  /** Untrusted (a crewmate's snapshot, src/net/migrate.ts takeSnapshot): { at: { id: [x, z, rv] }, t }. Only a fresh
   *  one counts (a "Continue crew" save days later puts nobody back on old spots). */
  restoreRun(data: unknown) {
    const d = data as { at?: unknown; t?: unknown } | null;
    if (!d || typeof d !== "object" || !num(d.t) || Math.abs(this.api.now() - d.t) > BACK_MS || !d.at || typeof d.at !== "object") return;
    const W = TOWN_BOUNDS, S = RV_SHELL;
    for (const [id, v] of Object.entries(d.at).slice(0, 16)) {
      if (!/^p\d{1,6}$/.test(id) || !Array.isArray(v) || !num(v[0]) || !num(v[1])) continue;
      // Z19: inside a building is its front door (a new host knows nothing of who was inside); clamping the far-off
      // interior slot into the world put them out at sea behind the water walls.
      const rv = v[2] === 1, B = rv ? S : W, at = rv ? { x: v[0], z: v[1] } : street(v[0], v[1]);
      this.back.set(id, { x: Math.max(B.minX, Math.min(B.maxX, at.x)), z: Math.max(B.minZ, Math.min(B.maxZ, at.z)), rv });
    }
  }

  /** Someone is at the Rover's wheel: a (re)joiner belongs inside it, not on the road it left. */
  private rolling(): boolean {
    const rv = this.api.mod<CarsModule>("cars")?.rv();
    return !!rv?.driver && !rv.wreck && this.api.mod<EconomyModule>("economy")?.phase === "playing";
  }

  /** Called for joins and reconnects alike; someone who dropped while riding in the Rover (a reconnect: no onJoin) is
   *  put back aboard, wherever it went (their stale cabin spot is overwritten: the lobby only drops a gone rider while
   *  someone else is aboard). Anyone else reappears where they were. */
  welcome(p: Player) {
    const rode = this.riders.delete(p.id), rv = this.api.mod<CarsModule>("cars")?.rv();
    if (!this.fresh.delete(p.id) && rode && rv && !rv.wreck && !p.inCar && !p.realm) this.toBoard.push(p.id);
    return {};
  }

  tick(now: number) {
    if (this.toBoard.length) {
      const lobby = this.api.mod<LobbyModule>("lobby");
      for (const id of this.toBoard.splice(0)) {
        const p = this.api.player(id), at = this.cabinAt.get(id) ?? RV_IN;
        this.cabinAt.delete(id);
        if (p?.connected && !p.inCar) lobby.board(p, at);
      }
    }
    for (const [id, at] of this.hand) if (now - at > HIGH_FIVE_MS) this.hand.delete(id);
  }

  handle(p: Player, msg: ClientMsg): boolean {
    const now = this.api.now();
    if (msg.t === "pose" || msg.t === "high_five") {
      if (now - (this.lastPose.get(p.id) ?? -Infinity) < PING_GAP_MS) return true;
      this.lastPose.set(p.id, now);
    }
    switch (msg.t) {
      case "mark": {
        if (!num(msg.x) || !num(msg.z) || !KINDS.has(msg.kind) || now - (this.lastPing.get(p.id) ?? -Infinity) < PING_GAP_MS) return true;
        if (Math.hypot(msg.x - p.x, msg.z - p.z) > PING_RANGE) return true;
        this.lastPing.set(p.id, now);
        const label = strip(msg.label, 24), target = typeof msg.target === "string" && /^[\w:.-]{1,40}$/.test(msg.target) ? msg.target : undefined;
        this.api.send(null, { t: "mark", id: p.id, x: quant(msg.x), z: quant(msg.z), kind: msg.kind, ...(label ? { label } : {}), ...(target ? { target } : {}) });
        return true;
      }
      case "pose":
        if (POSES.has(msg.pose) && free(p)) this.api.send(null, { t: "pose", id: p.id, pose: msg.pose });
        return true;
      case "high_five": {
        if (!free(p) || p.koUntil > now) return true;
        let mate: Player | null = null, best = HIGH_FIVE_R;
        for (const [id, at] of this.hand) {
          const q = this.api.player(id);
          if (!q || q === p || !free(q) || now - at > HIGH_FIVE_MS) continue;
          const d = Math.hypot(q.x - p.x, q.z - p.z);
          if (d <= best) { best = d; mate = q; }
        }
        if (mate) {
          this.hand.delete(mate.id);
          this.api.send(null, { t: "high_five", a: mate.id, b: p.id });
          this.api.send(null, { t: "feed", text: `${mate.name} and ${p.name} high-five!`, kind: "info" });
        } else {
          this.hand.set(p.id, now);
          this.api.send(null, { t: "high_five", a: p.id });
        }
        return true;
      }
      case "help_up": {
        const q = typeof msg.target === "string" ? this.api.player(msg.target) : undefined;
        if (!q || q === p || !q.connected || !free(p) || p.koUntil > now || q.koUntil <= now) return true;
        if (this.api.mod<CombatModule>("combat")?.isDowned(q.id)) return true; // shot down: that's combat's hold-E revive
        if (Math.hypot(q.x - p.x, q.z - p.z) > HELP_R) return true;
        q.koUntil = now; // the scuffle module wakes them on its next tick (immunity, out of anyone's arms, the wake message)
        this.api.send(null, { t: "helped_up", by: p.id, id: q.id });
        return true;
      }
    }
    return false;
  }
}
