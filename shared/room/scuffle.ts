// Cosmetic slapstick: punch, grab / carry / throw, struggle free, knock-outs, and the same gags on the
// casino staff NPCs. No health, damage or death.

import { CARRY_MAX_MS, GRAB_IMMUNE_MS, GRAB_RANGE, KO_IMMUNE_MS, KO_MS, PUNCH_COOLDOWN_MS, PUNCH_HP, PUNCH_RANGE, PUNCH_REGEN_MS, STRUGGLE_GAP_MS, STRUGGLES_TO_ESCAPE, THROW_DIST } from "../protocol";
import type { ClientMsg } from "../protocol";
import { FLOOR, NPC_IDS } from "../layout";
import { TOWN_BOUNDS, isIndoors, townBlocked } from "../town";
import { clamp, type Player, type RoomApi, type RoomModule } from "./module";
import type { TablesModule } from "./tables";
import type { CombatModule } from "./combat";
import { WEAPON } from "../combat/weapons";
import { NPC_PUNCH, type NpcsModule } from "./npcs";
import type { PotionsModule } from "./potions";

export type ScuffleClientMsg =
  /** Punch another player standing in reach. Server checks range, cooldown and knock-out rules. */
  | { t: "punch"; target: string }
  /** Pick up a player in reach (over your head), or throw the one you're carrying if target is omitted. */
  | { t: "grab"; target?: string }
  /** Wriggle while being carried: enough wriggles and you break free. */
  | { t: "struggle" };

export type ScuffleServerMsg =
  /** A punch landed. hp = hits the target can still take; ko = knocked out until koUntil. (dx, dz) = knock-back direction. */
  | { t: "punch"; by: string; target: string; hp: number; ko: boolean; koUntil: number; dx: number; dz: number }
  /** Someone picked someone up. */
  | { t: "grab"; by: string; target: string }
  /** A carried player was thrown (or dropped / broke free) and lands at (x, z). */
  | { t: "release"; by: string; target: string; x: number; z: number; thrown: boolean }
  /** A knocked-out player woke up back at the entrance. */
  | { t: "wake"; id: string; x: number; z: number };

export class ScuffleModule implements RoomModule {
  name = "scuffle";
  private api!: RoomApi;
  /** Casino staff gags: who's holding them, punch hits left, knocked out until. Cosmetic only. */
  private npcs = new Map<string, { heldBy: string | null; hp: number; lastHitAt: number; koUntil: number }>(
    NPC_IDS.map((id) => [id, { heldBy: null, hp: PUNCH_HP, lastHitAt: 0, koUntil: 0 }]),
  );

  init(api: RoomApi) {
    this.api = api;
  }

  onJoin(p: Player) {
    Object.assign(p, { hp: PUNCH_HP, lastHitAt: 0, lastPunchAt: 0, immuneUntil: 0, carrying: null, carryStart: 0, struggles: 0, lastStruggle: 0, grabImmuneUntil: 0 });
  }

  onLeave(p: Player) {
    this.dropCarry(p);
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
      this.api.send(null, { t: "release", by: c.id, target: `npc:${id}`, x, z, thrown });
      return;
    }
    const v = this.api.player(c.carrying);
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
    const c = v.carriedBy ? this.api.player(v.carriedBy) : undefined;
    const now = this.api.now();
    const from = c ?? v;
    const d = thrown ? THROW_DIST : 0.9;
    // Indoors you land on the casino floor; outdoors anywhere in town that isn't inside a wall.
    const indoors = isIndoors(from.x, from.z), b = indoors ? FLOOR : TOWN_BOUNDS;
    v.x = clamp(from.x + Math.sin(from.ry) * d, b.minX, b.maxX);
    v.z = clamp(from.z + Math.cos(from.ry) * d, b.minZ, b.maxZ);
    if (!indoors && townBlocked(v.x, v.z, 0.4)) { v.x = from.x; v.z = from.z; }
    v.carriedBy = null;
    v.lastMoveAt = now;
    v.grabImmuneUntil = now + GRAB_IMMUNE_MS;
    if (c) c.carrying = null;
    this.api.send(null, { t: "release", by: c?.id ?? v.id, target: v.id, x: v.x, z: v.z, thrown });
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (msg.t !== "punch" && msg.t !== "grab" && msg.t !== "struggle") return false;
    this.on(p, msg);
    return true;
  }

  private on(p: Player, msg: ScuffleClientMsg) {
    const now = this.api.now();
    const err = (m: string) => this.api.error(p.id, m);
    switch (msg.t) {
      case "grab": {
        if (p.carrying) return this.putDown(p, true);
        if (typeof msg.target === "string" && msg.target.startsWith("npc:")) {
          const n = this.npcs.get(msg.target.slice(4));
          if (!n || n.heldBy || p.seat || p.challenge || p.carriedBy) return;
          n.heldBy = p.id;
          n.koUntil = 0;
          p.carrying = msg.target;
          p.carryStart = now;
          this.api.send(null, { t: "grab", by: p.id, target: msg.target });
          return;
        }
        const v = typeof msg.target === "string" ? this.api.player(msg.target) : undefined;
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
        this.api.send(null, { t: "grab", by: p.id, target: v.id });
        return;
      }
      case "struggle": {
        if (!p.carriedBy || now - p.lastStruggle < STRUGGLE_GAP_MS) return;
        p.lastStruggle = now;
        if (++p.struggles >= STRUGGLES_TO_ESCAPE) {
          const c = this.api.player(p.carriedBy);
          this.release(p, false);
          this.api.send(null, { t: "feed", text: `${p.name} wriggled free from ${c?.name ?? "someone"}!`, kind: "info" });
        }
        return;
      }
      case "punch": {
        // Anti-cheat: the server decides every hit (range, cooldown, nobody in a job, no knock-out loops).
        if (typeof msg.target === "string" && msg.target.startsWith("n:")) {
          // Networked NPCs (shared/room/npcs.ts): positions lag a little on the puncher's screen, hence the slack.
          const npcs = this.api.mod<NpcsModule>("npcs"), n = npcs.get(msg.target);
          if (!n || p.seat || p.challenge || p.carrying || p.carriedBy || p.inCar || now - p.lastPunchAt < PUNCH_COOLDOWN_MS) return;
          if (Math.hypot(n.x - p.x, n.z - p.z) > PUNCH_RANGE + 1.5) return;
          p.lastPunchAt = now;
          npcs.damage(n.id, NPC_PUNCH * (this.brute(p) ? 2 : 1), p.id, "punch", { x: n.x - p.x, z: n.z - p.z }); // EMP2: a Knuckle Dragger hits twice as hard
          return;
        }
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
          this.api.send(null, { t: "punch", by: p.id, target: msg.target, hp: ko ? 0 : n.hp, ko, koUntil: n.koUntil, dx: Math.sin(p.ry), dz: Math.cos(p.ry) });
          return;
        }
        const v = typeof msg.target === "string" ? this.api.player(msg.target) : undefined;
        if (!v || v === p || !v.connected) return;
        if (p.seat || p.challenge || p.carrying || p.carriedBy || p.inCar || now - p.lastPunchAt < PUNCH_COOLDOWN_MS) return;
        if (v.challenge || v.carriedBy || v.inCar || !v.aboard !== !p.aboard || v.koUntil > now || v.immuneUntil > now) return; // no punches through the Rover's wall
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d > PUNCH_RANGE) return;
        p.lastPunchAt = now;
        if (now - v.lastHitAt > PUNCH_REGEN_MS) v.hp = PUNCH_HP;
        v.lastHitAt = now;
        const brute = this.brute(p);
        v.hp -= brute ? 2 : 1;
        const ko = v.hp <= 0;
        // Punching a carrier makes them drop whoever they're holding.
        this.putDown(v, false);
        if (ko) {
          this.api.mod<TablesModule>("tables").standUp(v);
          v.hp = PUNCH_HP;
          v.koUntil = now + KO_MS;
        }
        const k = d > 0.01 ? 1 / d : 0, kb = brute ? 1.8 * k : k; // a brute's punch knocks you further (the victim's client reads dx/dz)
        this.api.mod<CombatModule>("combat")?.damage(v, WEAPON.fists.damage * (brute ? 2 : 1), p, "fists", "body", (v.x - p.x) * k, (v.z - p.z) * k);
        this.api.send(null, { t: "punch", by: p.id, target: v.id, hp: ko ? 0 : v.hp, ko, koUntil: v.koUntil, dx: (v.x - p.x) * kb, dz: (v.z - p.z) * kb });
        if (ko) this.api.send(null, { t: "feed", text: `${p.name} knocked out ${v.name}!`, kind: "info" });
        return;
      }
    }
  }

  /** EMP2: p is a Knuckle Dragger right now (the strongest potions): harder punches. */
  private brute(p: Player) { return !!this.api.mod<PotionsModule>("potions")?.brute(p.id); }

  tick(now: number) {
    for (const p of this.api.players()) {
      if (!p.carrying) continue;
      const v = p.carrying.startsWith("npc:") ? null : this.api.player(p.carrying);
      if (v === undefined || (v && !v.connected)) p.carrying = null;
      else if (now - p.carryStart > CARRY_MAX_MS) this.putDown(p, false);
    }
    for (const [id, n] of this.npcs) {
      if (n.koUntil && now >= n.koUntil) {
        n.koUntil = 0;
        this.api.send(null, { t: "wake", id: `npc:${id}`, x: 0, z: 0 });
      }
    }
    // Knocked-out players get up where they lie.
    for (const p of this.api.players()) if (p.koUntil && now >= p.koUntil) this.wake(p);
  }

  /** p's knockout ends now (time up, cuffed, wasted). The one place a player's KO ends: clients only clear the KO
   *  screen and the lying body on "wake", so ending it anywhere else left them frozen (Q4 #1). */
  wake(p: Player) {
    const now = this.api.now();
    if (p.carriedBy) this.release(p, false);
    p.koUntil = 0;
    p.immuneUntil = now + KO_IMMUNE_MS;
    p.lastMoveAt = now;
    p.anim = "idle";
    this.api.send(null, { t: "wake", id: p.id, x: p.x, z: p.z });
  }
}
