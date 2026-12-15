// Weapons and health: who owns what, ammo, health and armour, downed / revive / wasted. Host-authoritative:
// the shooter's browser resolves the hit and says what it hit; the host checks the claim (weapon, ammo,
// fire rate, range, a building in the way, target alive and near the line of fire) before any damage.
// Fists stay in scuffle.ts (punch / KO); punches call damage() here so everything shares one damage path.
// What you own is the inventory (inventory.ts): the weapon in your selected hotbar slot is the one in your hands,
// its magazine lives in the item (data.mag) and its reserve is the ammo items you carry.

import type { CarState, ClientMsg, RoomState } from "../protocol";
import { PLACES } from "../town";
import {
  DOWNED_MS, HEAD_Y, MAX_ARMOUR, MAX_HP, REVIVE_HP, REVIVE_MS, REVIVE_RANGE, CAR_R, WEAPON,
  alongRay, applyDamage, isWeapon, newGun, rayWall, segBlocked, settle, shotDamage, startReload, tryFire,
  type Gun, type WeaponId,
} from "../combat/weapons";
import { AMMO, type ItemId } from "../items";
import type { InventoryModule } from "./inventory";
import { clamp, inVehicle, num, quant, type Player, type RoomApi, type RoomModule } from "./module";
import type { SettingsModule } from "./settings";
import type { WantedModule } from "./wanted";
import type { EconomyModule } from "./economy";
import type { TablesModule } from "./tables";
import type { CarsModule } from "./cars";
import type { NpcsModule } from "./npcs";
import type { ScuffleModule } from "./scuffle";
import type { CurfewModule } from "./curfew";

export type HitPart = "head" | "body";

export type CombatClientMsg =
  /** One trigger pull (or swing). hit = what the shooter's raycast hit; n = shotgun pellets that hit it. */
  | { t: "shoot"; weapon: WeaponId; ox: number; oy: number; oz: number; dx: number; dy: number; dz: number; hit?: { kind: "player" | "npc" | "car"; id: string; part?: HitPart; n?: number } }
  | { t: "reload" }
  /** Start reviving a downed crewmate in reach (hold E); no target = let go. */
  | { t: "revive"; target?: string }
  /** ?debug=1 on the host only, until gun shops (ticket 14): any item (n of it) or armour. */
  | { t: "debug_give"; item: ItemId | "armour"; n?: number }
  /** Driving a tank: where the turret points (world yaw, rad), a few times a second while it turns. */
  | { t: "tank_aim"; yaw: number }
  /** Driving a tank: fire the main gun along the turret (world yaw). */
  | { t: "tank_fire"; yaw: number };

export type CombatServerMsg =
  /** A shot / swing for tracers and sounds on every screen: from o to e (impact or max range). */
  | { t: "shot"; by: string; weapon: WeaponId; ox: number; oy: number; oz: number; ex: number; ey: number; ez: number; hit: boolean }
  /** A player (or car) took damage. downedUntil > 0: the player is down until then. (dx, dz) = hit direction. */
  | { t: "hurt"; kind: "player" | "car"; id: string; by: string; weapon: WeaponId; hp: number; armour: number; part: HitPart; dx: number; dz: number; downedUntil: number; blast?: boolean }
  /** A tank's turret (world yaw) for every screen; fire = the main gun just went off (flash, recoil, a shell to x, z). */
  | { t: "tank"; car: string; yaw: number; fire?: { x: number; z: number; ms: number } }
  /** Firework launcher impact. */
  | { t: "boom"; by: string; x: number; y: number; z: number; r: number }
  | { t: "revived"; id: string; by: string; hp: number }
  /** Not revived in time: wakes at the nearest hospital. */
  | { t: "wasted"; id: string; x: number; z: number; why?: string }
  /** What a player is holding (for their avatar on everyone's screen): a weapon, or with fists any other item in hand. */
  | { t: "held"; id: string; weapon: WeaponId; item?: ItemId }
  /** Your health and the gun in your hands (guns: [] when empty-handed), after every change. Ownership is the inventory. */
  | { t: "arsenal"; held: WeaponId; hp: number; armour: number; guns: { id: WeaponId; mag: number; ammo: number; reloadUntil: number }[] };

/** In the welcome's room state, for late joiners. */
export interface CombatPublic { held: Record<string, WeaponId>; downed: Record<string, number>; /** Non-weapon items in hand. */ items?: Record<string, ItemId> }

/** Set by a ?debug=1 page: allows debug_give / debug_stars from the host player only (AC1: a P2P host can cheat its
 *  own game anyway; joiners never). Never set on the Node server. */
export const COMBAT_DEBUG = { on: false };
/** Muzzle vs the host's copy of the shooter (lag, shoulder offset). */
const ORIGIN_SLACK = 3;
/** Target drift between the shooter's screen and the host (interpolation delay, walking). */
const HIT_SLACK = 2.2;
const HOSPITALS = PLACES.filter((p) => p.kind === "hospital").map((p) => p.door);
const MSGS = new Set<string>(["shoot", "reload", "revive", "debug_give", "tank_aim", "tank_fire"]);
/** The tank's main gun: reload, range (m), shell speed (m/s), blast radius (m) and damage. */
export const TANK_GUN = { reloadMs: 1600, range: 110, speed: 85, blast: 7.5, damage: 150 };
/** Turret pivot and barrel tip in the tank's own space (shared with src/vehicles/models.ts). */
export const TANK_TURRET = { z: -0.4, y: 1.75, muzzle: 4.2 };

/** guns: fire-rate clocks and reloads per weapon kind (the rounds themselves live in the inventory). */
interface Fighter { hp: number; armour: number; held: WeaponId; item?: ItemId | null; guns: Partial<Record<WeaponId, Gun>>; downedUntil: number; reviving: string | null; reviveStart: number; /** What knocked them down (said on WASTED). */ why?: string }

/** "Ben's pistol", "Dan's car" (a fists hit with blast is a car), "a passing car", "an explosion". */
export function hitBy(who: string, weapon: WeaponId, blast: boolean): string {
  const what = weapon === "fists" ? (blast ? "car" : "fists") : WEAPON[weapon]?.name.toLowerCase() ?? weapon;
  if (who) return `${who === "their own" ? who : who + "'s"} ${what}`;
  return weapon === "fists" ? (blast ? "a passing car" : "a punch") : blast ? "an explosion" : `a stray ${what}`;
}

export class CombatModule implements RoomModule {
  name = "combat";
  private api!: RoomApi;
  private f = new Map<string, Fighter>();
  /** Tank shells in flight, and when each driver's gun is loaded again. */
  private shells: { by: string; x: number; z: number; at: number }[] = [];
  private gunReady = new Map<string, number>();

  init(api: RoomApi) {
    this.api = api;
  }

  onJoin(p: Player) {
    this.f.set(p.id, { hp: MAX_HP, armour: 0, held: "fists", item: null, guns: {}, downedUntil: 0, reviving: null, reviveStart: 0 });
  }

  onLeave(p: Player) {
    const f = this.f.get(p.id);
    if (f) f.reviving = null;
  }

  state(full: boolean): Partial<RoomState> {
    if (!full) return {};
    const c: CombatPublic = { held: {}, downed: {}, items: {} };
    for (const [id, f] of this.f) {
      if (f.held !== "fists") c.held[id] = f.held;
      if (f.item) c.items![id] = f.item;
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

  /** What a player has in hand ("fists" = nothing). */
  heldBy(id: string): WeaponId { return this.f.get(id)?.held ?? "fists"; }

  /** Arrested while down (wanted module): back on their feet in cuffs, no hospital. */
  standUp(id: string) {
    const f = this.f.get(id);
    if (!f?.downedUntil) return;
    f.downedUntil = 0; f.hp = REVIVE_HP;
    this.api.send(null, { t: "revived", id, by: "", hp: f.hp });
  }

  isDowned(id: string): boolean {
    return !!this.f.get(id)?.downedUntil;
  }

  /** The tank p is driving, if any. */
  private tankOf(p: Player): CarState | null {
    const c = p.inCar ? this.api.mod<CarsModule>("cars")?.get(p.inCar) : undefined;
    return c && c.model === "tank" && c.driver === p.id && !c.wreck ? c : null;
  }

  /** The main gun: the shell flies along the turret to the first car, person or wall (or its range), then blows. */
  private tankFire(p: Player, yaw: unknown, now: number) {
    const car = this.tankOf(p);
    if (!car || !num(yaw) || now < (this.gunReady.get(p.id) ?? 0)) return;
    this.gunReady.set(p.id, now + TANK_GUN.reloadMs - 150); // a little slack for lag
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    const px = car.x + Math.sin(car.ry) * TANK_TURRET.z, pz = car.z + Math.cos(car.ry) * TANK_TURRET.z;
    const ox = px + dx * TANK_TURRET.muzzle, oz = pz + dz * TANK_TURRET.muzzle;
    let T = rayWall(ox, oz, dx, dz, TANK_GUN.range);
    if (T < TANK_GUN.range) T = Math.max(0, T - 0.3);
    const near = (x: number, z: number, r: number) => { const t = alongRay(ox, oz, dx, dz, x, z, r); if (t >= 0 && t < T) T = Math.max(0, t - r * 0.5); };
    for (const c of this.api.mod<CarsModule>("cars")?.list() ?? []) if (c.id !== car.id && !c.wreck) near(c.x, c.z, CAR_R);
    for (const v of this.api.players()) if (v !== p && v.connected && !inVehicle(v)) near(v.x, v.z, 0.8);
    for (const n of this.api.mod<NpcsModule>("npcs")?.all() ?? []) near(n.x, n.z, 0.8);
    const x = ox + dx * T, z = oz + dz * T, ms = Math.round((T / TANK_GUN.speed) * 1000);
    this.shells.push({ by: p.id, x, z, at: now + ms });
    this.api.send(null, { t: "tank", car: car.id, yaw: quant(yaw), fire: { x: quant(x), z: quant(z), ms } });
    this.api.mod<NpcsModule>("npcs")?.crime({ kind: "shoot", x: p.x, z: p.z, by: p.id });
  }

  private on(p: Player, f: Fighter, msg: CombatClientMsg) {
    const now = this.api.now();
    switch (msg.t) {
      case "tank_fire": return this.tankFire(p, msg.yaw, now);
      case "tank_aim": {
        const car = this.tankOf(p);
        if (car && num(msg.yaw)) this.api.send(null, { t: "tank", car: car.id, yaw: quant(msg.yaw) });
        return;
      }
      case "debug_give":
        if (!COMBAT_DEBUG.on || p.id !== this.api.hostId()) return this.api.error(p.id, "Weapons come from gun shops");
        if (msg.item === "armour") f.armour = MAX_ARMOUR;
        else this.api.mod<InventoryModule>("inventory")?.debugGive(p, msg.item, msg.n);
        return this.sendArsenal(p);
      case "reload": {
        const a = this.armed(p, f);
        if (startReload(a.g, a.wp, now)) a.save();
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
        this.sendArsenal(p);
        return;
    }
  }

  /** The weapon in p's hands as a Gun: magazine from the item (a fresh gun comes loaded), reserve = ammo items. save() writes back what the rules spent. */
  private armed(p: Player, f: Fighter) {
    const inv = this.api.mod<InventoryModule>("inventory");
    const s = inv?.inHand(p.id) ?? null;
    const w: WeaponId = s && isWeapon(s.id) ? s.id : "fists";
    const wp = WEAPON[w], g = (f.guns[w] ??= newGun(w)), ammo = AMMO[w];
    if (s && w !== "fists") {
      const m = s.data?.mag;
      g.mag = num(m) ? clamp(Math.floor(m), 0, wp.mag) : wp.mag;
      g.ammo = ammo ? inv!.count(p.id, ammo) : 0;
    }
    const had = g.ammo;
    const save = () => {
      if (!s || w === "fists") return;
      s.data = { ...s.data, mag: g.mag };
      if (ammo && had > g.ammo) inv!.remove(p.id, ammo, had - g.ammo);
    };
    return { w, wp, g, save };
  }

  /** The inventory changed (selection, weapons, ammo): re-arm. Switching weapons cancels a reload. */
  sync(pid: string) {
    const p = this.api.player(pid), f = this.f.get(pid);
    if (!p || !f) return;
    const w = this.armed(p, f).w, item = w === "fists" ? this.api.mod<InventoryModule>("inventory")?.inHand(pid)?.id ?? null : null;
    if (w !== f.held || item !== f.item) {
      const g = f.guns[f.held];
      if (g && w !== f.held) g.reloadUntil = 0;
      f.held = w; f.item = item;
      this.api.send(null, { t: "held", id: p.id, weapon: w, ...(item ? { item } : {}) });
    }
    this.sendArsenal(p);
  }

  /** Food and potions (inventory uses): false when down or already at full health. */
  /** Put on fresh body armour (gun shops): false if what you wear is still full. */
  wear(pid: string): boolean {
    const p = this.api.player(pid), f = this.f.get(pid);
    if (!p || !f || f.armour >= MAX_ARMOUR) return false;
    f.armour = MAX_ARMOUR;
    this.sendArsenal(p);
    return true;
  }

  heal(pid: string, n: number): boolean {
    const p = this.api.player(pid), f = this.f.get(pid);
    if (!p || !f || f.downedUntil || f.hp >= MAX_HP) return false;
    f.hp = Math.min(MAX_HP, f.hp + n);
    this.sendArsenal(p);
    return true;
  }

  private sendArsenal(p: Player) {
    const f = this.f.get(p.id);
    if (!f) return;
    const { w, g } = this.armed(p, f);
    const guns = w === "fists" ? [] : [{ id: w, mag: g.mag, ammo: g.ammo, reloadUntil: g.reloadUntil }];
    this.api.send(p.id, { t: "arsenal", held: w, hp: f.hp, armour: f.armour, guns });
  }

  private shoot(p: Player, f: Fighter, m: Extract<CombatClientMsg, { t: "shoot" }>, now: number) {
    if (!isWeapon(m.weapon) || m.weapon === "fists") return;
    const a = this.armed(p, f), { wp, g } = a;
    if (a.w !== m.weapon || f.downedUntil || p.inCar || p.seat || p.challenge || p.carriedBy || p.koUntil > now) return;
    if (![m.ox, m.oy, m.oz, m.dx, m.dy, m.dz].every(num)) return;
    const len = Math.hypot(m.dx, m.dy, m.dz);
    if (len < 0.5 || len > 2 || m.oy < 0 || m.oy > 3 || Math.hypot(m.ox - p.x, m.oz - p.z) > ORIGIN_SLACK) return;
    const dx = m.dx / len, dy = m.dy / len, dz = m.dz / len;
    const fired = tryFire(g, wp, now);
    a.save();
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
      } else if (hit.kind === "npc") {
        const n = this.api.mod<NpcsModule>("npcs")?.get(hit.id);
        if (n) { tx = n.x; tz = n.z; }
      }
      const dist = Math.hypot(tx - m.ox, tz - m.oz);
      const t = alongRay(m.ox, m.oz, dx, dz, tx, tz, HIT_SLACK + r + wp.spread * 2 * dist + (wp.melee ? 1 : 0));
      // AC1: NPCs get the same range and line-of-fire check as players (it used to trust any NPC id, anywhere in town).
      const clear = t >= 0 && t <= wp.range + 1 + r && !segBlocked(m.ox, m.oz, tx, tz);
      if (clear && hit.kind !== "npc") {
        hitT = Math.max(0, t - r);
        const part: HitPart = hit.part === "head" && m.oy + dy * t >= HEAD_Y - 0.4 ? "head" : "body";
        const dmg = shotDamage(wp, part, num(hit.n) ? hit.n : 1, t);
        if (!wp.blast && hit.kind === "player" && ff) this.damage(this.api.player(hit.id)!, dmg, p, m.weapon, part, dx / h, dz / h);
        if (!wp.blast && hit.kind === "car") this.damageCar(hit.id, dmg, p, m.weapon, dx / h, dz / h);
      }
      if (hit.kind === "npc" && !wp.blast && clear) {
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
      if (!v.connected || inVehicle(v) || (p && v !== p && !ff)) continue;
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
  /** why: what hit them, for the feed and the WASTED card ("a passing car", "Officer Biscuits' pistol"); the default
   *  comes from by and weapon (Q5 #9: a bystander went to hospital and nothing said why). */
  damage(v: Player, amount: number, by: Player | null, weapon: WeaponId, part: HitPart = "body", dx = 0, dz = 0, blast = false, why?: string) {
    const f = this.f.get(v.id);
    if (!f || f.downedUntil || inVehicle(v) || !(amount > 0)) return; // in a car you are safe (a wreck throws you out before its blast)
    ({ hp: f.hp, armour: f.armour } = applyDamage(f.hp, f.armour, amount));
    if (f.hp <= 0) {
      f.downedUntil = this.api.now() + DOWNED_MS;
      f.reviving = null;
      f.why = why ?? hitBy(by && by !== v ? by.name : by ? "their own" : "", weapon, blast);
      this.api.mod<TablesModule>("tables")?.standUp(v);
      this.api.send(null, { t: "feed", text: by === v ? `${v.name} flattened themselves!` : `${v.name} got flattened by ${f.why}!`, kind: "danger" });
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
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      if (now < s.at) continue;
      this.shells.splice(i, 1);
      this.explode(s.by, s.x, 0.6, s.z, TANK_GUN.blast, TANK_GUN.damage, "launcher");
    }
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
      // A reload that has run its time moves rounds from the ammo items into the gun.
      const g = f.guns[f.held];
      if (g?.reloadUntil && now >= g.reloadUntil) {
        const a = this.armed(p, f);
        settle(a.g, a.wp, now);
        a.save();
        this.sendArsenal(p);
      }
    }
  }

  private wasted(p: Player, f: Fighter, now: number) {
    let best = HOSPITALS[0] ?? { x: 0, z: 0 };
    for (const d of HOSPITALS) if (Math.hypot(d.x - p.x, d.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z)) best = d;
    // Cash drops where they fell (economy.wasted), then they wake at the hospital. Items are kept (DECISIONS 0012).
    const why = f.why ?? "a nasty fall";
    f.why = undefined;
    this.api.mod<EconomyModule>("economy")?.wasted?.(p.id, why);
    this.api.mod<WantedModule>("wanted")?.clear(p.id);
    Object.assign(f, { hp: MAX_HP, armour: 0, downedUntil: 0, reviving: null });
    if (p.inCar) this.api.mod<CarsModule>("cars")?.leaveCar(p); // out of the car first, or the hospital is where the car is (GitHub #29)
    p.x = best.x;
    p.z = best.z;
    p.lastMoveAt = now;
    p.anim = "idle";
    if (p.koUntil) this.api.mod<ScuffleModule>("scuffle")?.wake(p); // knocked out as well: wake at the hospital
    this.api.mod<CurfewModule>("curfew")?.released(p.id); // not stopped on the hospital steps at night
    this.api.send(null, { t: "wasted", id: p.id, x: p.x, z: p.z, why });
    this.api.send(null, { t: "feed", text: `${p.name} got WASTED by ${why} (mostly just embarrassed)`, kind: "danger" });
  }
}
