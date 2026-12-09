// Weapons and health: who owns what, ammo, health and armour, downed / revive / wasted. Host-authoritative:
// the shooter's browser resolves the hit and says what it hit; the host checks the claim (weapon, ammo,
// fire rate, range, a building in the way, target alive and near the line of fire) before any damage.
// Fists stay in scuffle.ts (punch / KO); punches call damage() here so everything shares one damage path.

import type { ClientMsg, RoomState } from "../protocol";
import { PLACES } from "../town";
import {
  DOWNED_MS, HEAD_Y, MAX_ARMOUR, MAX_HP, REVIVE_HP, REVIVE_MS, REVIVE_RANGE, CAR_R, WEAPON,
  alongRay, applyDamage, isWeapon, newGun, rayWall, segBlocked, settle, shotDamage, startReload, tryFire,
  type Gun, type WeaponId, type WeaponSpec,
} from "../combat/weapons";
import { num, quant, type Player, type RoomApi, type RoomModule } from "./module";
import type { SettingsModule } from "./settings";
import type { WantedModule } from "./wanted";
import type { EconomyModule } from "./economy";
import type { TablesModule } from "./tables";
import type { CarsModule } from "./cars";
import type { NpcsModule } from "./npcs";

export type HitPart = "head" | "body";

export type CombatClientMsg =
  /** One trigger pull (or swing). hit = what the shooter's raycast hit; n = shotgun pellets that hit it. */
  | { t: "shoot"; weapon: WeaponId; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; hit?: { kind: "player" | "npc" | "car"; id: string; part?: HitPart; n?: number } }
  | { t: "reload" }
  | { t: "equip"; weapon: WeaponId }
  /** Start reviving a downed crewmate in reach (hold E); no target = let go. */
  | { t: "revive"; target?: string }
  /** ?debug=1 on the host only, until gun shops (ticket 14). */
  | { t: "debug_give"; item: WeaponId | "armour" };

export type CombatServerMsg =
  /** A shot / swing for tracers and sounds on every screen: from o to e (impact or max range). */
  | { t: "shot"; by: string; weapon: WeaponId; ox: number; oy: number; oz: number; ex: number; ey: number; ez: number; hit: boolean }
  /** A player (or car) took damage. downedUntil > 0: the player is down until then. (dx, dz) = hit direction. */
  | { t: "hurt"; kind: "player" | "car"; id: string; by: string; weapon: WeaponId; hp: number; armour: number; part: HitPart; dx: number; dz: number; downedUntil: number; blast?: boolean }
  /** Firework launcher impact. */
  | { t: "boom"; by: string; x: number; y: number; z: number; r: number }
  | { t: "revived"; id: string; by: string; hp: number }
  /** Not revived in time: wakes at the nearest hospital. */
  | { t: "wasted"; id: string; x: number; z: number }
  /** What a player is holding (for their avatar on everyone's screen). */
  | { t: "held"; id: string; weapon: WeaponId }
  /** Your own weapons, ammo and health (after every change you made, and on equip). */
  | { t: "arsenal"; held: WeaponId; hp: number; armour: number; guns: { id: WeaponId; mag: number; ammo: number; reloadUntil: number }[] };

/** In the welcome's room state, for late joiners. */
export interface CombatPublic { held: Record<string, WeaponId>; downed: Record<string, number> }

/** Set by a ?debug=1 host page: allows debug_give. Never set on the Node server. */
export const COMBAT_DEBUG = { on: false };
/** Muzzle vs the host's copy of the shooter (lag, shoulder offset). */
const ORIGIN_SLACK = 3;
/** Target drift between the shooter's screen and the host (interpolation delay, walking). */
const HIT_SLACK = 2.2;
const HOSPITALS = PLACES.filter((p) => p.kind === "hospital").map((p) => p.door);
const MSGS = new Set<string>(["shoot", "reload", "equip", "revive", "debug_give"]);

interface Fighter { hp: number; armour: number; held: WeaponId; guns: Partial<Record<WeaponId, Gun>>; downedUntil: number; reviving: string | null; reviveStart: number }

export class CombatModule implements RoomModule {
  name = "combat";
  private api!: RoomApi;
  private f = new Map<string, Fighter>();

  init(api: RoomApi) {
    this.api = api;
  }

  onJoin(p: Player) {
    this.f.set(p.id, { hp: MAX_HP, armour: 0, held: "fists", guns: { fists: newGun("fists") }, downedUntil: 0, reviving: null, reviveStart: 0 });
  }

  onLeave(p: Player) {
    const f = this.f.get(p.id);
    if (f) f.reviving = null;
  }

  state(full: boolean): Partial<RoomState> {
    if (!full) return {};
    const c: CombatPublic = { held: {}, downed: {} };
    for (const [id, f] of this.f) {
      if (f.held !== "fists") c.held[id] = f.held;
      if (f.downedUntil) c.downed[id] = f.downedUntil;
    }
    return { combat: c };
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (!MSGS.has(msg.t)) return false;
    const f = this.f.get(p.id);
    if (f) this.on(p, f, msg as CombatClientMsg);
    return true;
  }

  isDowned(id: string): boolean {
    return !!this.f.get(id)?.downedUntil;
  }

  private on(p: Player, f: Fighter, msg: CombatClientMsg) {
    const now = this.api.now();
    switch (msg.t) {
      case "debug_give":
        if (!COMBAT_DEBUG.on) return this.api.error(p.id, "Weapons come from gun shops");
        if (msg.item === "armour") f.armour = MAX_ARMOUR;
        else if (isWeapon(msg.item)) {
          f.guns[msg.item] = newGun(msg.item);
          this.hold(p, f, msg.item);
        }
        return this.sendArsenal(p);
      case "equip":
        if (isWeapon(msg.weapon) && f.guns[msg.weapon]) this.hold(p, f, msg.weapon);
        return this.sendArsenal(p);
      case "reload": {
        const g = f.guns[f.held];
        if (g) startReload(g, WEAPON[f.held], now);
        return this.sendArsenal(p);
      }
      case "revive": {
        f.reviving = null;
        const v = typeof msg.target === "string" ? this.api.player(msg.target) : undefined;
        if (!v || v === p || f.downedUntil || !this.f.get(v.id)?.downedUntil) return;
        if (Math.hypot(v.x - p.x, v.z - p.z) > REVIVE_RANGE) return;
        f.reviving = v.id;
        f.reviveStart = now;
        return;
      }
      case "shoot":
        this.shoot(p, f, msg, now);
        // Always resync the shooter's ammo, accepted or not (their prediction may have spent rounds).
        if (isWeapon(msg.weapon) && f.guns[msg.weapon]) this.sendArsenal(p);
        return;
    }
  }

  private hold(p: Player, f: Fighter, w: WeaponId) {
    if (f.held === w) return;
    f.held = w;
    this.api.send(null, { t: "held", id: p.id, weapon: w });
  }

  private sendArsenal(p: Player) {
    const f = this.f.get(p.id);
    if (!f) return;
    const now = this.api.now();
    const guns = Object.entries(f.guns).map(([id, g]) => {
      settle(g, WEAPON[id as WeaponId], now);
      return { id: id as WeaponId, mag: g.mag, ammo: g.ammo, reloadUntil: g.reloadUntil };
    });
    this.api.send(p.id, { t: "arsenal", held: f.held, hp: f.hp, armour: f.armour, guns });
  }

  private shoot(p: Player, f: Fighter, m: Extract<CombatClientMsg, { t: "shoot" }>, now: number) {
    if (!isWeapon(m.weapon) || m.weapon === "fists") return;
    const wp = WEAPON[m.weapon], g = f.guns[m.weapon];
    if (!g || f.downedUntil || p.inCar || p.seat || p.challenge || p.carriedBy || p.koUntil > now) return;
    if (![m.ox, m.oy, m.oz, m.dx, m.dy, m.dz].every(num)) return;
    const len = Math.hypot(m.dx, m.dy, m.dz);
    if (len < 0.5 || len > 2 || m.oy < 0 || m.oy > 3 || Math.hypot(m.ox - p.x, m.oz - p.z) > ORIGIN_SLACK) return;
    const dx = m.dx / len, dy = m.dy / len, dz = m.dz / len;
    this.hold(p, f, m.weapon);
    const fired = tryFire(g, wp, now);
    if (fired !== "ok") return;

    // How far the round can fly: its range, the first building, the ground.
    let end = rayWall(m.ox, m.oz, dx, dz, wp.range);
    const wall = end < wp.range;
    if (dy < -1e-3 && m.oy / -dy < end) end = m.oy / -dy;
    const ff = this.api.mod<SettingsModule>("settings")?.settings.friendlyFire ?? true;
    const h = Math.hypot(dx, dz) || 1;
    let hitT = -1;
    const hit = m.hit && typeof m.hit === "object" && typeof m.hit.id === "string" ? m.hit : null;
    if (hit) {
      // Where the claimed target is now, on the host.
      let tx = NaN, tz = NaN, r = 0;
      if (hit.kind === "player") {
        const v = this.api.player(hit.id);
        if (v && v !== p && v.connected && !v.inCar && !this.f.get(v.id)?.downedUntil) { tx = v.x; tz = v.z; }
      } else if (hit.kind === "car") {
        const c = this.api.mod<CarsModule>("cars")?.get(hit.id);
        if (c && !c.wreck) { tx = c.x; tz = c.z; r = CAR_R; }
      }
      const dist = Math.hypot(tx - m.ox, tz - m.oz);
      const t = alongRay(m.ox, m.oz, dx, dz, tx, tz, HIT_SLACK + r + wp.spread * 2 * dist + (wp.melee ? 1 : 0));
      if (t >= 0 && t <= wp.range + 1 + r && !segBlocked(m.ox, m.oz, tx, tz)) {
        hitT = Math.max(0, t - r);
        const part: HitPart = hit.part === "head" && m.oy + dy * t >= HEAD_Y - 0.4 ? "head" : "body";
        const dmg = shotDamage(wp, part, num(hit.n) ? hit.n : 1, t);
        if (!wp.blast && hit.kind === "player" && ff) this.damage(this.api.player(hit.id)!, dmg, p, m.weapon, part, dx / h, dz / h);
        if (!wp.blast && hit.kind === "car") this.damageCar(hit.id, dmg, p, m.weapon, dx / h, dz / h);
      }
      if (hit.kind === "npc" && !wp.blast) {
        // Networked NPCs (npcs.ts) check their own positions and state.
        this.api.mod<NpcsModule>("npcs")?.damage(hit.id, shotDamage(wp, hit.part === "head" ? "head" : "body", num(hit.n) ? hit.n : 1, end), p.id, wp.melee ? "punch" : "bullet", { x: dx / h, z: dz / h });
      }
    }
    // A wall hit stops just short of the wall, so a blast there reaches the people in front of it.
    const T = hitT >= 0 ? hitT : wall && end > 0.3 ? end - 0.3 : end;
    const ex = m.ox + dx * T, ey = Math.max(0, m.oy + dy * T), ez = m.oz + dz * T;
    if (!wp.melee) this.api.mod<NpcsModule>("npcs")?.crime({ kind: "shoot", x: p.x, z: p.z, by: p.id }); // gunfire near people
    this.api.send(null, { t: "shot", by: p.id, weapon: m.weapon, ox: quant(m.ox), oy: quant(m.oy), oz: quant(m.oz), ex: quant(ex), ey: quant(ey), ez: quant(ez), hit: hitT >= 0 });
    if (wp.blast) this.explode(p.id, ex, ey, ez, wp.blast, wp.damage, wp.id);
  }

  /** Launcher rounds and exploding cars: damage falls off with distance, everyone in reach is knocked over
   *  (players, networked NPCs, other cars); walls shelter. by = the player to blame, if any. */
  explode(by: string | null, x: number, y: number, z: number, r: number, dmg: number, weapon: WeaponId) {
    const ff = this.api.mod<SettingsModule>("settings")?.settings.friendlyFire ?? true;
    const p = by ? this.api.player(by) ?? null : null;
    this.api.send(null, { t: "boom", by: by ?? "", x: quant(x), y: quant(y), z: quant(z), r });
    for (const v of this.api.players()) {
      if (!v.connected || v.inCar || (p && v !== p && !ff)) continue;
      const d = Math.hypot(v.x - x, v.z - z);
      if (d > r || segBlocked(x, z, v.x, v.z)) continue;
      const k = d > 0.01 ? 1 / d : 0;
      this.damage(v, dmg * (0.25 + 0.75 * (1 - d / r)), p, weapon, "body", (v.x - x) * k, (v.z - z) * k, true);
    }
    const npcs = this.api.mod<NpcsModule>("npcs");
    for (const n of npcs ? [...npcs.all()] : []) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d > r || segBlocked(x, z, n.x, n.z)) continue;
      const k = d > 0.01 ? 1 / d : 0;
      npcs!.damage(n.id, dmg * (0.25 + 0.75 * (1 - d / r)), by ?? "", "explosion", { x: (n.x - x) * k, z: (n.z - z) * k });
    }
    const cars = this.api.mod<CarsModule>("cars");
    for (const c of cars ? [...cars.list()] : []) {
      const d = Math.hypot(c.x - x, c.z - z) - CAR_R;
      if (d < r) this.damageCar(c.id, dmg * 2 * (1 - Math.max(0, d) / r), p, weapon, 0, 0);
    }
  }

  /** The one damage path for players: bullets, swings, blasts and punches (scuffle.ts). */
  damage(v: Player, amount: number, by: Player | null, weapon: WeaponId, part: HitPart = "body", dx = 0, dz = 0, blast = false) {
    const f = this.f.get(v.id);
    if (!f || f.downedUntil || v.inCar || !(amount > 0)) return; // in a car you are safe (a wreck throws you out before its blast)
    ({ hp: f.hp, armour: f.armour } = applyDamage(f.hp, f.armour, amount));
    if (f.hp <= 0) {
      f.downedUntil = this.api.now() + DOWNED_MS;
      f.reviving = null;
      this.api.mod<TablesModule>("tables")?.standUp(v);
      this.api.send(null, { t: "feed", text: by === v ? `${v.name} flattened themselves!` : by ? `${by.name} flattened ${v.name}!` : `${v.name} got flattened!`, kind: "danger" });
    }
    this.api.send(null, { t: "hurt", kind: "player", id: v.id, by: by?.id ?? "", weapon, hp: Math.ceil(f.hp), armour: Math.ceil(f.armour), part, dx, dz, downedUntil: f.downedUntil, ...(blast ? { blast: true } : {}) });
  }

  /** Cars keep their own health (cars.ts: fire, explosion, wreck); the hurt message drives the shooter's hit marker. */
  private damageCar(id: string, amount: number, by: Player | null, weapon: WeaponId, dx: number, dz: number) {
    const hp = this.api.mod<CarsModule>("cars")?.damage(id, amount, by?.id ?? null);
    if (hp == null) return;
    this.api.send(null, { t: "hurt", kind: "car", id, by: by?.id ?? "", weapon, hp: Math.ceil(hp), armour: 0, part: "body", dx, dz, downedUntil: 0 });
  }

  tick(now: number) {
    for (const [id, f] of this.f) {
      const p = this.api.player(id);
      if (!p) { this.f.delete(id); continue; }
      if (f.reviving) {
        const v = this.api.player(f.reviving), vf = v && this.f.get(v.id);
        if (!v || !vf || !vf.downedUntil || f.downedUntil || !p.connected || Math.hypot(v.x - p.x, v.z - p.z) > REVIVE_RANGE + 1) f.reviving = null;
        else if (now - f.reviveStart >= REVIVE_MS) {
          f.reviving = null;
          vf.downedUntil = 0;
          vf.hp = REVIVE_HP;
          this.api.send(null, { t: "revived", id: v.id, by: p.id, hp: vf.hp });
          this.api.send(null, { t: "feed", text: `${p.name} got ${v.name} back on their feet!`, kind: "info" });
        }
      }
      if (f.downedUntil && now >= f.downedUntil) this.wasted(p, f, now);
    }
  }

  private wasted(p: Player, f: Fighter, now: number) {
    let best = HOSPITALS[0] ?? { x: 0, z: 0 };
    for (const d of HOSPITALS) if (Math.hypot(d.x - p.x, d.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z)) best = d;
    // Cash drops where they fell (economy.wasted), then they wake at the hospital.
    this.api.mod<EconomyModule>("economy")?.wasted?.(p.id);
    this.api.mod<WantedModule>("wanted")?.clear(p.id);
    Object.assign(f, { hp: MAX_HP, armour: 0, downedUntil: 0, reviving: null });
    p.x = best.x;
    p.z = best.z;
    p.lastMoveAt = now;
    p.anim = "idle";
    this.api.send(null, { t: "wasted", id: p.id, x: p.x, z: p.z });
    this.api.send(null, { t: "feed", text: `${p.name} got WASTED (mostly just embarrassed)`, kind: "danger" });
  }
}
