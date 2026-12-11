// Wanted stars and the police (ticket 13; DECISIONS 0007: forgiving at 1-2 stars, dangerous from 4, silly at 6).
// Every crime goes through npcs.crime; the NPCs who see it are witnesses (hooks.onWitness). A cop who sees it adds
// stars at once (double heat); a pedestrian calls it in 3-6 s later, unless knocked out or held up at close range.
// Police remember where they last saw you, your clothes (outfitSignature) and your car: change either out of sight
// and they only know you again up close, and give up twice as fast. Crew next to you (or in your car) share your
// stars while police are looking. Units (a car + its cops) come by star level; road following in shared/npc/cop.ts.

import { CLOTH_COLORS, outfitSignature } from "../look";
import { DOORS, SLOT_X0, slotOf } from "../interiors";
import { RV_ID } from "../rv";
import { radioLine, type RadioEv } from "../npc/radio";

/** A spot inside an interior (its building's slot far off the map) is that building's front door to the police. */
export function street(x: number, z: number): { x: number; z: number } {
  const d = x >= SLOT_X0 - 32 ? DOORS[slotOf(x, z)] : null;
  return d ? { x: d.x, z: d.z } : { x, z };
}
import { PLACES, ROADS, onRoad, townBlocked } from "../town";
import { carSpec, type CarModel } from "../cars";
import { chaseStep, copLook, driveStep, onto, roadAhead, roadNet, type Drive, type RoadNet } from "../npc/cop";
import { npcName, steer, type Npc, type NpcWorld } from "../npc/sim";
import { COMBAT_DEBUG, type CombatModule } from "./combat";
import type { CarsModule } from "./cars";
import type { CarState } from "../protocol";
/** Host cars carry their speed (CarState, the public shape, leaves it out). */
const speedOf = (c: CarState) => (c as { speed?: number }).speed ?? 0;
import type { EconomyModule } from "./economy";
import type { InventoryModule } from "./inventory";
import type { Crime, CrimeKind, NpcsModule } from "./npcs";
import { clamp, num, quant, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import type { ClientMsg } from "../protocol";

export type WantedClientMsg =
  /** Debug pages only (?debug=1 host): set my stars. */
  { t: "debug_stars"; n: number };

export type WantedServerMsg =
  /** A player's stars changed, or they started / stopped being searched for (stars flash). */
  | { t: "wanted"; id: string; stars: number; searching: boolean; /** While searching: ms until they give up, at the current pace. */ ms?: number; /** Hiding spot they're in ("an alley", ...). */ hide?: string }
  /** They lost the police: the big moment, and a getaway bonus from 2 stars (already paid). */
  | { t: "escaped"; id: string; stars: number; bonus: number }
  /** A police radio bark about player id (subtitles for them and crew nearby). */
  | { t: "radio"; id: string; ev: RadioEv; text: string }
  /** Arrested: they lost some cash and wake at the police station door (x, z). */
  | { t: "busted"; id: string; x: number; z: number };

/** Heat per crime (100 = one star) and the most stars that crime alone can bring. */
export const CRIMES: Record<CrimeKind, { w: number; cap: number }> = {
  punch: { w: 40, cap: 2 }, car_alarm: { w: 40, cap: 2 }, trespass: { w: 40, cap: 1 }, car: { w: 60, cap: 3 },
  car_theft: { w: 100, cap: 3 }, carjack: { w: 100, cap: 3 }, burglary: { w: 100, cap: 3 },
  shoot: { w: 100, cap: 3 }, bullet: { w: 100, cap: 4 }, explosion: { w: 100, cap: 4 }, rob: { w: 200, cap: 4 },
  pickpocket: { w: 100, cap: 2 }, // ROB1: a caught pinch, a robbed sleeper, a victim who spots you again
  // H2: fizz = brewing in the Rover / clinking with lots of potions (light heat); curfew = contraband found in a
  // curfew search; flee = running from a curfew stop
  fizz: { w: 100, cap: 1 }, curfew: { w: 100, cap: 2 }, flee: { w: 200, cap: 2 },
};
export const MAX_STARS = 6;
/** A cop sees a crime: heat x2. */
export const COP_SEEN = 2;
export const CALL_MS = 3000, CALL_SPREAD_MS = 3000;
/** Car crimes are loud: witnesses within HEAR_R m notice without a clear line of sight, and the first one shouts. */
export const HEAR_R = 18;
const CAR_SHOUT: Partial<Record<CrimeKind, string[]>> = {
  car_theft: ["Hey, that's not your car!", "HEY! That's not your car!", "Somebody's nicking a car!"],
  car_alarm: ["Hey, that's not your car!", "Car thief! CAR THIEF!"],
  carjack: ["Hey, that's not your car!", "They just yoinked that car!"],
};
/** Stand this close to a cowering witness and they keep their hands up instead of calling. */
export const HOLDUP_R = 5;
/** Police recognise you this far off (with LOS), or only this close once you changed clothes or cars. */
export const SIGHT = 40, SIGHT_CHANGED = 10, HELI_SIGHT = 28;
export const SHARE_R = 8;
/** Out of sight this long and the stars clear (halved when you changed since they last saw you). */
export const searchMs = (stars: number) => 15_000 + (stars - 1) * 9_000;
/** A cop this close for ARREST_MS at 1-2 stars cuffs you (2 stars: tasers reach further). */
export const ARREST_R = 1.6, TASER_R = 4, ARREST_MS = 1500;
export const SPRAY_COST = 200;
/** Getaway bonus for losing the police (1 star: just the moment). */
export const escapeBonus = (stars: number) => (stars < 2 ? 0 : 25 * stars * stars);
/** Units by star level: police cruisers, SWAT, an army truck and the cartoon tank. The helicopter joins from HELI_STARS. */
export const HELI_STARS = 4;
export const FORCE: CarModel[][] = [[], ["police"], ["police", "police"], ["police", "police", "police"], ["police", "police", "swat"], ["police", "police", "swat", "swat"], ["police", "swat", "truck", "tank"]];
/** Roadblocks from 3 stars when you drive: cruisers parked across the road BLOCK_AHEAD m ahead, one every BLOCK_EVERY ms. */
export const BLOCK_STARS = 3, BLOCK_AHEAD = 80, BLOCK_EVERY = 25_000, BLOCK_MS = 40_000;
/** From 2 stars cruisers within RAM_R m of a wanted driver leave the road to box them in and ram (PIT). */
export const RAM_STARS = 2, RAM_R = 45;
/** Crimes serious enough that the police shoot (Jack's playtest: otherwise they only ever arrest). */
const LETHAL = new Set<CrimeKind>(["shoot", "bullet", "explosion"]);
/** Cops on foot keep at least this far apart (m). */
export const COP_GAP = 0.9;
/** The host's browser runs the low preset (set by the client wanted system): at most LOW_UNITS chasing units and
 *  one-car roadblocks, so a weak PC isn't drowned in cop cars. */
export const WANTED_CAPS = { low: false };
export const LOW_UNITS = 3;
const TICK_MS = 100;
const SPRAYS = PLACES.filter((p) => p.kind === "spray");
const ALLEYS = ROADS.filter((r) => /Alley$/.test(r.name));
const WASHES = PLACES.filter((p) => p.kind === "gas");
const inLot = (p: (typeof PLACES)[number], x: number, z: number) => Math.abs(p.lot.x - x) < p.lot.w / 2 && Math.abs(p.lot.z - z) < p.lot.d / 2;
/** A hiding spot at (x, z) ("" = none): an alley, a gas station's car wash, or inside the Rover. Police there only make
 *  you out up close (SIGHT_CHANGED), the helicopter not at all, and the search runs twice as fast. */
export function hideSpot(x: number, z: number, realm: unknown): string {
  if (realm === RV_ID) return "the Rover";
  if (realm) return "";
  for (const r of ALLEYS) if (x >= Math.min(r.ax, r.bx) - r.width / 2 && x <= Math.max(r.ax, r.bx) + r.width / 2 && z >= Math.min(r.az, r.bz) - r.width / 2 && z <= Math.max(r.az, r.bz) + r.width / 2) return "an alley";
  return WASHES.some((p) => inLot(p, x, z)) ? "the car wash" : "";
}
const STATIONS = PLACES.filter((p) => p.kind === "police").map((p) => p.door);

interface Heat { stars: number; heat: number; x: number; z: number; seenAt: number; outfit: string; car: string; seen: boolean; searching: boolean; arrest: number; /** search progress (ms, faster when changed or hiding) and its pace */ prog: number; sent: string; hide: string; barkAt: number; /** a serious crime: the police may shoot */ lethal: boolean }
interface Call { n: Npc; c: Crime; at: number; outfit: string; car: string }
interface Unit {
  model: CarModel; car: string | null; cops: string[]; foot: boolean; drive: Drive; stuck: number; wx: number; wz: number; leaving: number; fireAt: number;
  /** A roadblock: parked at (x, z) facing traffic coming along (dx, dz), until the target is past or `until`. */
  post?: { x: number; z: number; dx: number; dz: number; until: number };
  /** Driving off the road net (ramming, or on the way back to a road). */
  off?: boolean;
}
const solid = (x: number, z: number) => townBlocked(x, z, 1);

const police = (n: Npc) => n.kind === "cop" || n.kind === "army";
const up = (n: Npc) => n.mood !== "ko" && n.mood !== "dead";

/** Nothing solid between a and b (sampled every 2 m). */
export function clearLine(ax: number, az: number, bx: number, bz: number) {
  const d = Math.hypot(bx - ax, bz - az), steps = Math.floor(d / 2);
  for (let i = 1; i < steps; i++) if (townBlocked(ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps, 0.05)) return false;
  return true;
}

export class WantedModule implements RoomModule {
  name = "wanted";
  /** false = no police units come (tests of the star rules; a calm-room setting later). Cops already about still see you. */
  dispatch = true;
  private api!: RoomApi;

  /** P1 hook for night pat-downs (21:00-05:00, Schedule 1's curfew): the contraband potion bottles p carries. */
  searchable(playerId: string): number {
    return this.api.mod<InventoryModule>("inventory")?.count(playerId, "potion") ?? 0;
  }
  private heat = new Map<string, Heat>();
  private reported = new WeakSet<Crime>();
  private shouted = new WeakSet<Crime>();
  private calls: Call[] = [];
  private units: Unit[] = [];
  private heli: { x: number; z: number } | null = null;
  private shells: { x: number; z: number; at: number }[] = [];
  private sprayed = new Set<string>();
  private net: RoadNet | null = null;
  private world!: NpcWorld;
  private lastTick = 0;
  private lastSpawn = 0;
  private lastBlock = 0;

  init(api: RoomApi) {
    this.api = api;
    this.world = { blocked: townBlocked, road: onRoad, pos: () => undefined, rng: () => api.rng() };
    const npcs = api.mod<NpcsModule>("npcs");
    if (!npcs) return;
    const scare = npcs.hooks.onWitness;
    npcs.hooks.onWitness = (n, c) => { if (!police(n)) scare(n, c); this.witness(n, c); };
    // Hurting a cop always counts: they radio it in.
    const prev = npcs.hooks.onCrime;
    npcs.hooks.onCrime = (c) => { prev(c); if (c.victim === "cop" || c.victim === "army") this.report(c, 1); };
  }

  // ---- the API other modules call ----

  /** Any crime by player `by` at (x, z): whoever sees it (within 30 m, line of sight) may report it. */
  crime(c: Crime) { this.api.mod<NpcsModule>("npcs")?.crime(c); }
  /** A burglar alarm (shops): the alarm company reports it, no witness needed. */
  alarm(c: Crime) { this.report(c, 1); }
  stars(pid: string) { return this.heat.get(pid)?.stars ?? 0; }
  searching(pid: string) { return this.heat.get(pid)?.searching ?? false; }
  /** Set stars (debug); the police know where you are and what you look like. */
  set(pid: string, n: number) {
    const p = this.api.player(pid);
    if (!p) return;
    const h = this.of(pid);
    h.heat = n * 100;
    h.lethal = n >= 4; // debug stars: 4+ counts as violent
    this.spot(p, h);
    this.setStars(p, h, n);
  }
  /** Stars gone: wasted, busted, resprayed, or (houses ticket) hiding in a place you own unseen. */
  clear(pid: string) { const p = this.api.player(pid), h = this.heat.get(pid); if (p && h) this.setStars(p, h, 0); }
  /** Hiding somewhere the police can't follow (a place you own): clears the search if nobody sees you go in. */
  hide(pid: string) { if (!this.heat.get(pid)?.seen) this.clear(pid); }

  handle(p: Player, m: ClientMsg): boolean {
    if (m.t !== "debug_stars") return false;
    if (!COMBAT_DEBUG.on) this.api.error(p.id, "Behave.");
    else if (num(m.n)) this.set(p.id, clamp(Math.round(m.n), 0, MAX_STARS));
    return true;
  }

  // ---- witnesses ----

  private witness(n: Npc, c: Crime) {
    const p = this.api.player(c.by);
    // A window smash, an alarm or a yanked-out driver is heard within HEAR_R even round a lamp post or a meter.
    const loud = c.kind in CAR_SHOUT && Math.hypot(n.x - c.x, n.z - c.z) < HEAR_R;
    if (!p || !up(n) || this.reported.has(c) || (!loud && !clearLine(n.x, n.z, c.x, c.z))) return;
    if (police(n)) return this.report(c, COP_SEEN);
    const shout = CAR_SHOUT[c.kind];
    if (shout && !this.shouted.has(c)) { this.shouted.add(c); this.api.mod<NpcsModule>("npcs")?.say(n.id, shout[Math.floor(this.api.rng() * shout.length)]); }
    this.calls.push({ n, c, at: this.api.now() + CALL_MS + this.api.rng() * CALL_SPREAD_MS, outfit: outfitSignature(p.look), car: this.carSig(p) });
  }

  private runCalls(now: number) {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const k = this.calls[i], p = this.api.player(k.c.by);
      if (!p || !up(k.n) || this.reported.has(k.c)) { this.calls.splice(i, 1); continue; }
      if (k.n.mood === "cower" && Math.hypot(p.x - k.n.x, p.z - k.n.z) < HOLDUP_R) {
        k.n.until = Math.max(k.n.until, now + 1000); // held up: hands stay up, no phone
        k.at = Math.max(k.at, now + CALL_MS);
        continue;
      }
      if (now < k.at) continue;
      this.calls.splice(i, 1);
      this.report(k.c, 1, k);
    }
  }

  /** The police hear about crime c: heat for the culprit, who is "seen" there wearing what the witness saw. */
  private report(c: Crime, mult: number, desc?: { outfit: string; car: string }) {
    if (this.reported.has(c)) return;
    this.reported.add(c);
    const p = this.api.player(c.by);
    if (!p) return;
    const r = CRIMES[c.kind] ?? { w: 40, cap: 2 };
    let w = r.w * mult, cap = r.cap, min = 0;
    if (c.victim === "cop" || c.victim === "army") { w += 100; cap = 5; if (c.dead) { cap = MAX_STARS; min = 4; } }
    else if (c.dead) { w += 100; cap = Math.max(cap, 3); }
    const h = this.of(p.id), top = Math.max(h.stars, cap);
    h.heat = Math.min(Math.max(h.heat + w, min * 100), top * 100 + 99);
    // Serious: shooting or blowing people up, a death, or violence (punches, running people over, hurting a cop)
    // worth 4+ stars. Anything else (theft, robbery, trespass) the police only ever arrest you for.
    if (LETHAL.has(c.kind) || c.dead || ((c.kind === "punch" || c.kind === "car" || c.victim === "cop" || c.victim === "army") && h.heat >= 400)) h.lethal = true;
    this.spot(p, h, desc);
    if (desc) ({ x: h.x, z: h.z } = street(c.x, c.z));
    this.setStars(p, h, Math.max(h.stars, Math.min(MAX_STARS, Math.floor(h.heat / 100))));
  }

  // ---- memory ----

  private of(pid: string): Heat {
    let h = this.heat.get(pid);
    if (!h) this.heat.set(pid, (h = { stars: 0, heat: 0, x: 0, z: 0, seenAt: 0, outfit: "", car: "", seen: false, searching: false, arrest: 0, prog: 0, sent: "", hide: "", barkAt: 0, lethal: false }));
    return h;
  }

  private carSig(p: Player) {
    const c = p.inCar ? this.api.mod<CarsModule>("cars")?.get(p.inCar) : undefined;
    return c ? `${c.model}:${c.color}` : "";
  }

  /** Clothes changed, or a different car, since the police last saw them. */
  private changed(p: Player, h: Heat) { return outfitSignature(p.look) !== h.outfit || (!!p.inCar && this.carSig(p) !== h.car); }

  private spot(p: Player, h: Heat, desc?: { outfit: string; car: string }) {
    ({ x: h.x, z: h.z } = street(p.x, p.z)); // inside a building: the police go to its front door
    h.seenAt = this.api.now();
    h.prog = 0;
    h.outfit = desc?.outfit ?? outfitSignature(p.look);
    h.car = desc?.car ?? this.carSig(p);
  }

  private setStars(p: Player, h: Heat, n: number) {
    const searching = n > 0 && h.searching;
    if (n === h.stars && searching === h.searching) return;
    if (n === 0) { h.heat = 0; h.arrest = 0; h.lethal = false; }
    if (n > h.stars) this.bark(p, h, "dispatch", false, n);
    h.stars = n; h.searching = searching;
    this.api.send(null, { t: "wanted", id: p.id, stars: n, searching });
  }

  /** Can any cop (or the helicopter) see p right now? */
  private sees(p: Player, h: Heat): boolean {
    const r = this.changed(p, h) || h.hide ? SIGHT_CHANGED : SIGHT;
    for (const n of this.api.mod<NpcsModule>("npcs")?.all() ?? []) {
      if (police(n) && up(n) && Math.abs(n.x - p.x) <= r && Math.abs(n.z - p.z) <= r && Math.hypot(n.x - p.x, n.z - p.z) <= r && clearLine(n.x, n.z, p.x, p.z)) return true;
    }
    return !!this.heli && !p.realm && !h.hide && Math.hypot(this.heli.x - p.x, this.heli.z - p.z) <= Math.min(r, HELI_SIGHT);
  }

  tick(now: number) {
    if (now - this.lastTick < TICK_MS) return;
    const dt = Math.min(0.25, (now - this.lastTick) / 1000);
    this.lastTick = now;
    this.runCalls(now);
    const wanted: [Player, Heat][] = [];
    for (const [pid, h] of this.heat) {
      const p = this.api.player(pid);
      if (!p || !h.stars) continue;
      h.hide = hideSpot(p.x, p.z, p.aboard ? RV_ID : p.realm);
      h.seen = p.connected && this.sees(p, h);
      if (h.seen) this.spot(p, h);
      wanted.push([p, h]);
    }
    // Crew next to a wanted player the police are looking at (or in their car) are in it too.
    for (const [w, h] of wanted) {
      if (!h.seen) continue;
      for (const o of this.api.players()) {
        if (o === w || !o.connected || !((o.inCar && o.inCar === w.inCar) || Math.hypot(o.x - w.x, o.z - w.z) <= SHARE_R)) continue;
        const oh = this.of(o.id);
        if (oh.stars >= h.stars) continue;
        oh.heat = Math.max(oh.heat, h.stars * 100);
        this.spot(o, oh);
        oh.seen = true;
        this.setStars(o, oh, h.stars);
      }
    }
    for (const [p, h] of wanted) {
      if (!h.stars) continue;
      const rate = (this.changed(p, h) ? 2 : 1) * (h.hide ? 2 : 1), total = searchMs(h.stars);
      if (!h.seen) h.prog += dt * 1000 * rate;
      if (h.prog >= total) { this.escape(p, h); continue; }
      const searching = now - h.seenAt > 1000, key = `${searching}|${rate}|${h.hide}`;
      if (searching !== h.searching || key !== h.sent) {
        if (searching !== h.searching) this.bark(p, h, searching ? (h.hide ? "hiding" : "lost") : "spotted", true);
        h.searching = searching; h.sent = key;
        this.api.send(null, { t: "wanted", id: p.id, stars: h.stars, searching, ...(h.hide ? { hide: h.hide } : {}), ...(searching ? { ms: Math.round((total - h.prog) / rate) } : {}) });
      }
      this.arrest(p, h, dt, now);
      this.respray(p, h);
    }
    this.police(now, dt);
  }

  /** A police radio subtitle about p (flap = lost/spotted/hiding: at most one every 4 s). */
  private bark(p: Player, h: Heat, ev: RadioEv, flap = false, n = h.stars) {
    const now = this.api.now();
    if (flap && now - h.barkAt < 4000) return;
    if (flap) h.barkAt = now;
    this.api.send(null, { t: "radio", id: p.id, ev, text: radioLine(ev, { name: p.name, n, look: p.look, hide: h.hide }, () => this.api.rng()) });
  }

  /** The police may shoot at p: a serious crime and p is still on their feet (never at someone downed). */
  private lethalOn(p: Player, h: Heat) { return h.lethal && !this.api.mod<CombatModule>("combat")?.isDowned(p.id); }

  /** For other modules (dialogue: a cop talking to you): your stars, whether they're searching, and whether they'd shoot. */
  status(pid: string) { const h = this.heat.get(pid); return { stars: h?.stars ?? 0, searching: h?.searching ?? false, lethal: h?.lethal ?? false }; }

  /** Out of sight long enough: they give up. */
  private escape(p: Player, h: Heat) {
    const stars = h.stars, bonus = escapeBonus(stars);
    this.bark(p, h, "escaped");
    this.setStars(p, h, 0);
    if (bonus) this.api.give(p.id, bonus, "getaway");
    this.api.send(null, { t: "escaped", id: p.id, stars, bonus });
    this.api.send(null, { t: "feed", text: `${p.name} lost the cops!`, kind: "info" });
  }

  // ---- busted / wasted / respray ----

  private arrest(p: Player, h: Heat, dt: number, now: number) {
    // Police arrest: any star level, unless the crime was serious and you are still up (then they shoot first).
    const down = !!this.api.mod<CombatModule>("combat")?.isDowned(p.id);
    if (p.inCar || (h.lethal && !down)) { h.arrest = 0; return; }
    const r = h.stars >= 2 ? TASER_R : ARREST_R;
    let near = false;
    // Cops still sitting in their car (anim "drive") can't cuff anyone.
    for (const n of this.api.mod<NpcsModule>("npcs")?.all() ?? []) if (police(n) && up(n) && n.anim !== "drive" && Math.hypot(n.x - p.x, n.z - p.z) <= r) { near = true; break; }
    h.arrest = near ? h.arrest + dt * 1000 : 0;
    if (h.arrest < ARREST_MS) return;
    // Busted: some cash gone, and you wake on the steps of the nearest station.
    this.api.mod<EconomyModule>("economy")?.busted(p.id);
    this.api.mod<CombatModule>("combat")?.standUp(p.id); // cuffed where you lay: no hospital
    let d = STATIONS[0];
    for (const s of STATIONS) if (Math.hypot(s.x - p.x, s.z - p.z) < Math.hypot(d.x - p.x, d.z - p.z)) d = s;
    p.x = d.x; p.z = d.z; p.lastMoveAt = now;
    this.setStars(p, h, 0);
    this.api.send(null, { t: "busted", id: p.id, x: quant(d.x), z: quant(d.z) });
    this.api.send(null, { t: "feed", text: `${p.name} got BUSTED!`, kind: "danger" });
  }

  /** Bay Respray: drive in at <= 3 stars with nobody watching, pay, and the car and its riders are someone else. */
  private respray(p: Player, h: Heat) {
    const cars = this.api.mod<CarsModule>("cars"), car = p.inCar ? cars?.get(p.inCar) : undefined;
    const inside = !!car && car.driver === p.id && SPRAYS.some((s) => Math.hypot(s.door.x - p.x, s.door.z - p.z) < 8 || (Math.abs(s.lot.x - p.x) < s.lot.w / 2 && Math.abs(s.lot.z - p.z) < s.lot.d / 2));
    if (!inside || !car || !cars) { this.sprayed.delete(p.id); return; }
    if (h.stars > 3 || h.seen || this.sprayed.has(p.id)) return;
    this.sprayed.add(p.id);
    if (!this.api.take(p.id, SPRAY_COST, "respray")) return this.api.error(p.id, `A respray is $${SPRAY_COST}. Come back with cash.`);
    const colors = [...(carSpec(car.model)?.colors ?? []), ...CLOTH_COLORS].filter((c) => c !== car.color);
    cars.repaint(car.id, colors[Math.floor(this.api.rng() * colors.length)]);
    for (const id of [car.driver, ...car.passengers]) if (id) this.clear(id);
    this.api.send(p.id, { t: "feed", text: "Fresh paint! The cops are looking for some other car now.", kind: "info" });
  }

  // ---- the police force ----

  private roads() { return (this.net ??= roadNet(ROADS)); }

  private police(now: number, dt: number) {
    let top: [Player, Heat] | null = null;
    for (const [pid, h] of this.heat) { const p = this.api.player(pid); if (p?.connected && h.stars && (!top || h.stars > top[1].stars)) top = [p, h]; }
    const force = this.dispatch && top ? FORCE[top[1].stars].slice(0, WANTED_CAPS.low ? LOW_UNITS : undefined) : [];
    // Units no longer needed head off; missing ones arrive (one every 1.5 s).
    const need = [...force];
    for (const u of this.units) { if (u.post) continue; const i = need.indexOf(u.model); if (i >= 0 && !u.leaving) need.splice(i, 1); else if (!u.leaving) u.leaving = now + 15_000; }
    if (top && need.length && now - this.lastSpawn > 1500) { this.lastSpawn = now; this.spawnUnit(need[0], top[1]); }
    if (top && this.dispatch && top[1].stars >= BLOCK_STARS && now - this.lastBlock > BLOCK_EVERY) this.roadblock(top[0], now);
    this.units = this.units.filter((u) => this.stepUnit(u, now, dt));
    this.spread();
    // The helicopter (4+ stars): a flying cop with a spotlight that follows you, or circles where you were.
    if (!top || top[1].stars < HELI_STARS || !this.dispatch) this.heli = null;
    else {
      const [p, h] = top, tx = h.seen ? p.x : h.x + Math.sin(now / 3000) * 25, tz = h.seen ? p.z : h.z + Math.cos(now / 3000) * 25;
      if (!this.heli) { this.heli = { x: h.x + 120, z: h.z + 120 }; this.bark(p, h, "heli"); }
      const d = Math.hypot(tx - this.heli.x, tz - this.heli.z), step = Math.min(d, 22 * dt);
      if (d > 0.01) { this.heli.x += ((tx - this.heli.x) / d) * step; this.heli.z += ((tz - this.heli.z) / d) * step; }
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      if (now < s.at) continue;
      this.shells.splice(i, 1);
      this.api.mod<CombatModule>("combat")?.explode(null, s.x, 0.5, s.z, 6, 45, "launcher");
    }
  }

  private spawnUnit(model: CarModel, h: Heat) {
    const net = this.roads(), rng = () => this.api.rng(), npcs = this.api.mod<NpcsModule>("npcs"), cars = this.api.mod<CarsModule>("cars");
    if (!npcs || !cars) return;
    for (let k = 0; k < 6; k++) {
      const a = rng() * Math.PI * 2, r = 90 + rng() * 30, d = onto(net, h.x + Math.sin(a) * r, h.z + Math.cos(a) * r);
      let near = false;
      for (const p of this.api.players()) if (p.connected && Math.hypot(p.x - d.x, p.z - d.z) < 60) near = true;
      if (near) continue;
      const army = model === "truck" || model === "tank", crew = model === "tank" ? 1 : model === "police" ? 2 : 3;
      const cops: string[] = [];
      for (let i = 0; i < crew; i++) {
        const n = npcs.spawn(army ? "army" : "cop", d.x, d.z, { look: copLook(army ? "army" : model === "swat" ? "swat" : "police", rng), name: `${army ? "Private" : "Officer"} ${npcName(rng).split(" ")[1]}` });
        if (!n) break;
        n.until = Infinity; n.anim = "drive";
        cops.push(n.id);
      }
      const car = cops.length ? cars.spawn(model, model === "truck" ? "#5f7a3a" : carSpec(model)?.colors[0] ?? "#1b0f2e", d.x, d.z, d.ry, "police", cops[0]) : null;
      if (!car) { for (const id of cops) npcs.remove(id); return; }
      this.units.push({ model, car: car.id, cops, foot: false, drive: d, stuck: 0, wx: h.x, wz: h.z, leaving: 0, fireAt: 0 });
      return;
    }
  }

  /** Cops on foot never stand inside each other: pairs closer than COP_GAP split the overlap (a dozen cops at most). */
  private spread() {
    const npcs = this.api.mod<NpcsModule>("npcs"), foot: Npc[] = [];
    if (!npcs) return;
    for (const u of this.units) if (u.foot) for (const id of u.cops) { const n = npcs.get(id); if (n && up(n)) foot.push(n); }
    for (let i = 0; i < foot.length; i++) for (let j = i + 1; j < foot.length; j++) {
      const a = foot[i], b = foot[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d >= COP_GAP) continue;
      const k = d > 0.01 ? (COP_GAP - d) / 2 / d : 0, ux = d > 0.01 ? dx * k : COP_GAP / 2, uz = d > 0.01 ? dz * k : 0;
      if (!townBlocked(a.x - ux, a.z - uz, 0.3)) { a.x -= ux; a.z -= uz; }
      if (!townBlocked(b.x + ux, b.z + uz, 0.3)) { b.x += ux; b.z += uz; }
    }
  }

  /** Cruisers parked across the road ahead of p's car, a cop behind each. */
  private roadblock(p: Player, now: number) {
    const cars = this.api.mod<CarsModule>("cars"), npcs = this.api.mod<NpcsModule>("npcs"), car = p.inCar ? cars?.get(p.inCar) : undefined;
    if (!cars || !npcs || !car || Math.abs(speedOf(car)) < 8) return;
    this.lastBlock = now - BLOCK_EVERY + 2000; // no road ahead: look again in 2 s
    const fx = Math.sin(car.ry) * Math.sign(speedOf(car)), fz = Math.cos(car.ry) * Math.sign(speedOf(car));
    const at = roadAhead(this.roads(), car.x, car.z, fx, fz, BLOCK_AHEAD);
    if (!at) return;
    for (const q of this.api.players()) if (q.connected && Math.hypot(q.x - at.x, q.z - at.z) < 45) return;
    this.lastBlock = now;
    this.bark(p, this.of(p.id), "roadblock");
    const dx = at.alongX ? Math.sign(fx) : 0, dz = at.alongX ? 0 : Math.sign(fz), rng = () => this.api.rng();
    for (const side of WANTED_CAPS.low ? [0] : [-1, 1]) {
      const x = at.x + (at.alongX ? 0 : side * 2.6), z = at.z + (at.alongX ? side * 2.6 : 0);
      const n = npcs.spawn("cop", x + dx * 3.5, z + dz * 3.5, { look: copLook("police", rng), name: `Officer ${npcName(rng).split(" ")[1]}` });
      if (!n) return;
      n.until = Infinity; n.anim = "idle"; n.ry = Math.atan2(-dx, -dz);
      const c = cars.spawn("police", carSpec("police")?.colors[0] ?? "#1b0f2e", x, z, at.alongX ? 0 : Math.PI / 2, "police", null);
      if (!c) { npcs.remove(n.id); return; }
      this.units.push({ model: "police", car: c.id, cops: [n.id], foot: true, drive: onto(this.roads(), x, z, c.ry), stuck: 0, wx: x, wz: z, leaving: 0, fireAt: 0, post: { x: at.x, z: at.z, dx, dz, until: now + BLOCK_MS } });
    }
  }

  /** One unit's brain. false = it's gone (despawned, or every cop down: the car stays for you to steal). */
  private stepUnit(u: Unit, now: number, dt: number): boolean {
    const npcs = this.api.mod<NpcsModule>("npcs"), cars = this.api.mod<CarsModule>("cars");
    if (!npcs || !cars) return false;
    let car = u.car ? cars.get(u.car) : undefined;
    if (!car || car.wreck || car.hp === 0 || car.owner !== "police") { car = undefined; u.car = null; u.foot = true; } // gone, burnt or stolen (VEH3)
    const cops: Npc[] = [];
    for (const id of u.cops) { const n = npcs.get(id); if (n && n.mood !== "dead") cops.push(n); }
    u.cops = cops.map((n) => n.id);
    if (!cops.length) { if (car?.driver?.startsWith("n:")) { car.driver = null; cars.changed(car.id); } return false; }
    for (const n of cops) if (n.mood !== "idle" && up(n)) { n.mood = "idle"; n.until = Infinity; } // woke up: back to work
    if (u.leaving && now >= u.leaving) {
      let seen = false;
      for (const p of this.api.players()) if (p.connected && Math.hypot(p.x - (car?.x ?? cops[0].x), p.z - (car?.z ?? cops[0].z)) < 70) seen = true;
      if (!seen) { for (const n of cops) npcs.remove(n.id); if (car) cars.despawn(car.id); return false; }
    }
    // Target: the nearest wanted player; seen = chase them, else search round where they were last seen.
    let p: Player | undefined, h: Heat | undefined, best = Infinity;
    const ux = car && !u.foot ? car.x : cops[0].x, uz = car && !u.foot ? car.z : cops[0].z; // on foot: where the cops are (else they idle at a reached waypoint)
    for (const [pid, hh] of this.heat) { const q = this.api.player(pid); if (q?.connected && hh.stars && Math.hypot(q.x - ux, q.z - uz) < best) { best = Math.hypot(q.x - ux, q.z - uz); p = q; h = hh; } }
    let tx = u.wx, tz = u.wz;
    if (u.leaving || !p || !h) { if (!u.leaving) u.leaving = now + 15_000; tx = ux + (ux - (p?.x ?? 0)) * 4; tz = uz + (uz - (p?.z ?? 0)) * 4; }
    else if (h.seen) { tx = p.x; tz = p.z; }
    else if (Math.hypot(u.wx - ux, u.wz - uz) < 8 || Math.hypot(u.wx - h.x, u.wz - h.z) > 20 + 15 * h.stars) {
      const a = this.api.rng() * Math.PI * 2, r = this.api.rng() * (20 + 15 * h.stars);
      u.wx = tx = h.x + Math.sin(a) * r; u.wz = tz = h.z + Math.cos(a) * r;
    }
    if (u.post && !u.leaving) {
      const past = p ? (p.x - u.post.x) * u.post.dx + (p.z - u.post.z) * u.post.dz : Infinity;
      if (!p || !h || past > 60 || now > u.post.until) u.leaving = now; // they're through (or gone): pack up
      else {
        for (const n of cops) if (up(n)) { n.anim = "idle"; n.ry = Math.atan2(p.x - n.x, p.z - n.z); }
        if (h.seen && this.lethalOn(p, h)) this.shoot(u, cops, p, h, now);
        return true;
      }
    }
    const chasing = !!p && !!h?.seen && !u.leaving;
    if (!u.foot && car) {
      const top = Math.min(carSpec(u.model)?.topSpeed ?? 20, u.model === "tank" ? 8 : 24);
      // 2+ stars and the target drives within RAM_R: leave the road to box them in and ram.
      const pc = chasing && h!.stars >= RAM_STARS && u.model !== "tank" && p!.inCar && Math.hypot(p!.x - car.x, p!.z - car.z) < RAM_R ? cars.get(p!.inCar) : undefined;
      if (pc) {
        u.off = true;
        const fx = Math.sin(pc.ry), fz = Math.cos(pc.ry), lead = Math.max(0, speedOf(pc)) * 0.3, role = this.units.indexOf(u) % 3;
        // 0: PIT the rear quarter, 1: cut across the nose, 2: lean on the other side
        const side = role === 2 ? -1 : 1, fwd = role === 1 ? 6 + lead : role === 0 ? lead - 1.5 : lead;
        chaseStep(u.drive, pc.x + fx * fwd + fz * side * 0.9, pc.z + fz * fwd - fx * side * 0.9, top + 4, dt, solid);
      } else if (u.off) { // back onto the road, then follow it again
        const r = onto(this.roads(), u.drive.x, u.drive.z, u.drive.ry);
        if (Math.hypot(r.x - u.drive.x, r.z - u.drive.z) < 1.5) { r.speed = u.drive.speed; u.drive = r; u.off = false; }
        else chaseStep(u.drive, r.x, r.z, 10, dt, solid);
      }
      const left = u.off ? Math.hypot(tx - u.drive.x, tz - u.drive.z) : driveStep(this.roads(), u.drive, tx, tz, top, dt);
      cars.place(car.id, u.drive.x, u.drive.z, u.drive.ry, u.drive.speed);
      for (const n of cops) { n.x = u.drive.x; n.z = u.drive.z; n.ry = u.drive.ry; n.anim = "drive"; }
      u.stuck = u.drive.speed < 0.5 && left > 25 ? u.stuck + dt : 0;
      const outNow = u.model !== "tank" && !u.leaving && ((chasing && !p!.inCar && left < 25) || (!chasing && left < 10) || u.stuck > 2);
      if (outNow) {
        u.foot = true;
        car.driver = null; u.drive.speed = 0;
        cars.place(car.id, u.drive.x, u.drive.z, u.drive.ry, 0);
        cars.changed(car.id);
        cops.forEach((n, i) => { n.x = car!.x + Math.cos(car!.ry) * (i % 2 ? 1.8 : -1.8); n.z = car!.z - Math.sin(car!.ry) * (i % 2 ? 1.8 : -1.8); n.anim = "idle"; });
      }
    } else {
      const backToCar = !!car && (u.leaving || (chasing && !!p!.inCar)) && Math.hypot(car.x - cops[0].x, car.z - cops[0].z) < 40;
      for (const n of cops) {
        if (!up(n)) continue;
        const gx = backToCar ? car!.x : tx, gz = backToCar ? car!.z : tz, d = Math.hypot(gx - n.x, gz - n.z);
        if (d > 1.2) { n.anim = "run"; steer(n, this.world, (gx - n.x) / d, (gz - n.z) / d, u.model === "swat" ? 4.8 : 4.4, dt, false); }
        else n.anim = "idle";
      }
      if (backToCar && car && Math.hypot(car.x - cops[0].x, car.z - cops[0].z) < 3) {
        u.foot = false; u.drive = onto(this.roads(), car.x, car.z, car.ry);
        car.driver = cops[0].id; cars.changed(car.id);
      }
    }
    if (chasing && this.lethalOn(p!, h!)) this.shoot(u, cops, p!, h!, now);
    return true;
  }

  /** From 3 stars the police shoot (through the combat damage path); the tank lobs slow, dodgeable shells. */
  private shoot(u: Unit, cops: Npc[], p: Player, h: Heat, now: number) {
    if (now < u.fireAt) return;
    const npcs = this.api.mod<NpcsModule>("npcs"), combat = this.api.mod<CombatModule>("combat");
    const tank = u.model === "tank", swat = u.model === "swat" || h.stars >= 4;
    u.fireAt = now + (tank ? 4500 : swat ? 700 : 1100) + this.api.rng() * 300;
    if (!combat) return;
    if (tank) {
      const n = cops[0], d = Math.hypot(p.x - n.x, p.z - n.z);
      if (d > 80) return;
      const x = p.x + (this.api.rng() - 0.5) * 4, z = p.z + (this.api.rng() - 0.5) * 4;
      this.shells.push({ x, z, at: now + 1500 });
      this.api.send(null, { t: "shot", by: n.id, weapon: "launcher", ox: quant(n.x), oy: 2.4, oz: quant(n.z), ex: quant(x), ey: 0, ez: quant(z), hit: true });
      if (npcs && this.api.rng() < 0.5) this.api.send(null, { t: "npc", ev: "say", id: n.id, text: "KA-BLOOEY!" });
      return;
    }
    if (!u.foot) return;
    for (const n of cops) {
      const d = Math.hypot(p.x - n.x, p.z - n.z);
      if (!up(n) || d > 35 || !clearLine(n.x, n.z, p.x, p.z)) continue;
      n.anim = swat ? "aimRifle" : "aimPistol";
      n.ry = Math.atan2(p.x - n.x, p.z - n.z);
      const hit = this.api.rng() < clamp(0.75 - d / 50, 0.15, 0.7) + (h.stars >= 4 ? 0.1 : 0);
      const ex = hit ? p.x : p.x + (this.api.rng() - 0.5) * 5, ez = hit ? p.z : p.z + (this.api.rng() - 0.5) * 5;
      const weapon = swat ? "rifle" : "pistol";
      this.api.send(null, { t: "shot", by: n.id, weapon, ox: quant(n.x), oy: 1.4, oz: quant(n.z), ex: quant(ex), ey: 1, ez: quant(ez), hit });
      if (hit && d > 0.01) combat.damage(p, swat ? 12 : 8, null, weapon, "body", (p.x - n.x) / d, (p.z - n.z) / d);
    }
  }

  snapshot(me: Player, out: SnapshotBuilder) {
    if (this.heli && Math.hypot(this.heli.x - me.x, this.heli.z - me.z) < 400) out.heli = [{ x: quant(this.heli.x), z: quant(this.heli.z) }];
  }

  onLeave(p: Player) { this.sprayed.delete(p.id); }
  // shortcut: stars, units and the helicopter are not in saveRun, so a P2P host migration lets everyone off; add it if that bites.
}
