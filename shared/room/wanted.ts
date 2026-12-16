// Wanted stars and the police (ticket 13; DECISIONS 0007: forgiving at 1-2 stars, dangerous from 4, silly at 6).
// Every crime goes through npcs.crime; the NPCs who see it are witnesses (hooks.onWitness). A cop who sees it adds
// stars at once (double heat); a pedestrian calls it in 3-6 s later, unless knocked out or held up at close range.
// Police remember where they last saw you, your clothes (outfitSignature) and your car: change either out of sight
// and they only know you again up close, and give up twice as fast. Crew next to you (or in your car) share your
// stars while police are looking. Units (a car + its cops) come by star level; road following in shared/npc/cop.ts.

import { CLOTH_COLORS, outfitSignature } from "../look";
import { DOORS, blockedAt, interiorFor, nextStep, slotOf, street, wallsClear, type FurnitureKind, type Interior } from "../interiors";
import { RV_ID } from "../rv";
import { radioLine, type RadioEv } from "../npc/radio";

export { street };
import { PLACES, ROADS, onRoad, townBlocked } from "../town";
import { carExitSpot, carSpec, type CarModel } from "../cars";
import { COP_CLOSE, COP_RUN, COP_SEARCH, COP_SPACE, SWAT_RUN, chaseStep, closeLimit, copLook, cuffSpot, hangSpot, driveStep, onto, roadAhead, roadNet, type Drive, type RoadNet } from "../npc/cop";
import { npcName, steer, type Npc, type NpcWorld } from "../npc/sim";
import { COMBAT_DEBUG, type CombatModule } from "./combat";
import type { CarsModule } from "./cars";
import type { CarState } from "../protocol";
/** Host cars carry their speed (CarState, the public shape, leaves it out). */
const speedOf = (c: CarState) => (c as { speed?: number }).speed ?? 0;
import type { EconomyModule } from "./economy";
import type { ScuffleModule } from "./scuffle";
import type { CurfewModule } from "./curfew";
import type { InventoryModule } from "./inventory";
import { ITEMS, type ItemId } from "../items";
import type { Crime, CrimeKind, NpcsModule } from "./npcs";
import { clamp, inVehicle, num, quant, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import type { ClientMsg } from "../protocol";

export type WantedClientMsg =
  /** Debug pages only (?debug=1 host): set my stars. */
  { t: "debug_stars"; n: number };

export type WantedServerMsg =
  /** A player's stars changed, or they started / stopped being searched for (stars flash). */
  | { t: "wanted"; id: string; stars: number; searching: boolean; /** While searching: ms until they give up, at the current pace. */ ms?: number; /** Hiding spot they're in ("an alley", ...). */ hide?: string;
      /** While searching: the search area (centre, radius m) for the map. */ cx?: number; cz?: number; r?: number; /** A cop is cuffing them right now: run! */ cuff?: boolean;
      /** #34: a cop saw them go into the building they are in (the police are coming in / at the door). */ door?: boolean }
  /** They lost the police: the big moment, and a getaway bonus from 2 stars (already paid). */
  | { t: "escaped"; id: string; stars: number; bonus: number }
  /** A police radio bark about player id (subtitles for them and crew nearby). */
  | { t: "radio"; id: string; ev: RadioEv; text: string }
  /** Arrested: fined (cash on them), contraband taken (`took`, "" = none), let out at the station steps (x, z, facing ry). */
  | { t: "busted"; id: string; x: number; z: number; ry?: number; fine?: number; took?: string };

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
/** Holding up someone on the street (ROB1's mugging): lighter than a till ("rob" with a clerk victim). */
export const MUG = { w: 100, cap: 2 };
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
/** Cuffing: a cop standing within ARREST_R of you for ARREST_MS (they shout first; run and it starts over).
 *  Tased (stunned) it takes only STUNNED_ARREST_MS. */
export const ARREST_R = 1.6, ARREST_MS = 2500, STUNNED_ARREST_MS = 900;
/** From 2 stars a cop within TASER_R with a clear line stops, shouts "Taser!" and aims for TASER_AIM_MS; still in
 *  range then and you're stunned for STUN_MS (then cuffed if a cop gets to you), else it misses. TASER_REST_MS between tries. */
export const TASER_R = 5, TASER_AIM_MS = 1200, STUN_MS = 2200, TASER_REST_MS = 3500;
/** The search area (GTA IV's circle): round where they last saw you. Outside it the search runs twice as fast. */
export const searchR = (stars: number) => 20 + 15 * stars;
/** While searching, cops see only in a cone ahead (±CONE rad) or anyone within HEAR_SIGHT m; chasing, all round.
 *  A searching cop must keep you in view for REACT_MS before they shout "there!". */
export const CONE = 1.05, HEAR_SIGHT = 8, REACT_MS = 700;
/** At most one new unit every SPAWN_MS; it spawns SPAWN_R+ m from where you were seen, out of every player's sight. */
export const SPAWN_MS = 4000, SPAWN_R = 100;
/** Units go after the most-wanted player within DECOY_R m (a crewmate can drag them off you), else the nearest. */
export const DECOY_R = 60;
/** Cop cars brake for anyone on foot within CAR_BUBBLE m ahead of them. */
export const CAR_BUBBLE = 7;
export const SPRAY_COST = 200;
/** Getaway bonus for losing the police (1 star: just the moment). */
export const escapeBonus = (stars: number) => (stars < 2 ? 0 : 25 * stars * stars);
/** Units by star level: police cruisers, SWAT, an army truck and the cartoon tank. The helicopter joins from HELI_STARS. */
export const HELI_STARS = 4;
/** Fewer, smarter cops (POL4): 1-2 stars are one or two cruisers you can lose on foot; 3+ adds roadblocks and the
 *  chaser + cut-off split, 4+ the heli. */
export const FORCE: CarModel[][] = [[], ["police"], ["police", "police"], ["police", "police"], ["police", "police", "swat"], ["police", "police", "swat", "swat"], ["police", "swat", "truck", "tank"]];
/** Roadblocks from 3 stars when you drive: cruisers parked across the road BLOCK_AHEAD m ahead, one every BLOCK_EVERY ms. */
export const BLOCK_STARS = 3, BLOCK_AHEAD = 80, BLOCK_EVERY = 25_000, BLOCK_MS = 40_000;
/** From 2 stars cruisers within RAM_R m of a wanted driver leave the road to box them in and ram (PIT). */
export const RAM_STARS = 2, RAM_R = 45;
/** 1-2 star cruisers chase no faster than this: 90% of a starter sedan, so good driving loses a low-star chase (GitHub #32). */
export const LOW_CHASE = 0.9 * (carSpec("sedan")?.topSpeed ?? 21);
/** A police unit's top speed (m/s). VEH3 made cars faster: 3+ stars chase flat out (a cruiser does 34 m/s), 1-2 stars at
 *  most LOW_CHASE, searching slower still. */
export function chaseTop(model: CarModel, stars: number, chasing: boolean): number {
  if (model === "tank") return 8;
  const top = carSpec(model)?.topSpeed ?? 20;
  return !chasing ? top * 0.55 : stars >= 3 ? top : Math.min(top * 0.8, LOW_CHASE);
}
/** Crimes serious enough that the police shoot (Jack's playtest: otherwise they only ever arrest). */
const LETHAL = new Set<CrimeKind>(["shoot", "bullet", "explosion"]);
/** Cops on foot keep at least this far apart (m). */
export const COP_GAP = 0.9;
/** The host's browser runs the low preset (set by the client wanted system): at most LOW_UNITS chasing units and
 *  one-car roadblocks, so a weak PC isn't drowned in cop cars. */
export const WANTED_CAPS = { low: false };
export const LOW_UNITS = 3;
/** Several wanted players: each gets their own star level's units (GTA), at most MAX_UNITS in all (Q5 #3: the police
 *  only chased the most wanted, so a 4-star and a 3-star walked off down an open road). */
export const MAX_UNITS = 8;
const TICK_MS = 100;
const SPRAYS = PLACES.filter((p) => p.kind === "spray");
const ALLEYS = ROADS.filter((r) => /Alley$/.test(r.name));
const WASHES = PLACES.filter((p) => p.kind === "gas");
const inLot = (p: (typeof PLACES)[number], x: number, z: number) => Math.abs(p.lot.x - x) < p.lot.w / 2 && Math.abs(p.lot.z - z) < p.lot.d / 2;
/** GitHub #34: indoors, tucked in by one of these (within its half-size + HIDE_IN_R): police only spot you within HIDE_IN_SIGHT. */
const HIDE_IN: Partial<Record<FurnitureKind, string>> = { wardrobe: "the wardrobe", locker: "a locker", fridge: "the fridge", cabinet: "a cupboard", tub: "the bathtub", crate: "the crates" };
export const HIDE_IN_R = 0.7, HIDE_IN_SIGHT = 1.5;
/** Police who saw you go into a building: at most IN_MAX follow you in, and the rest of up to IN_MAX + DOOR_MAX cops
 *  (units sent after you) wait at the door. */
export const IN_MAX = 2, DOOR_MAX = 2;
/** A searching cop indoors tries a new room after this long; once the police give up, a cop who can't find the way
 *  out is out anyway after OUT_MS; no cop got in within HOLD_MS of last seeing you: the search starts anyway. */
const ROOM_MS = 8000, OUT_MS = 10_000, HOLD_MS = 60_000;
/** A hiding spot at (x, z) ("" = none): an alley, a gas station's car wash, inside the Rover, or indoors in a wardrobe,
 *  fridge... Police there only make you out up close (SIGHT_CHANGED, HIDE_IN_SIGHT indoors), the helicopter not at all,
 *  and the search runs twice as fast. */
export function hideSpot(x: number, z: number, realm: unknown): string {
  if (realm === RV_ID) return "the Rover";
  if (realm) {
    const i = slotOf(x, z);
    if (i >= 0) for (const f of interiorFor(i).furniture) { const name = HIDE_IN[f.kind]; if (name && Math.hypot(f.x - x, f.z - z) < Math.max(f.w, f.d) / 2 + HIDE_IN_R) return name; }
    return "";
  }
  for (const r of ALLEYS) if (x >= Math.min(r.ax, r.bx) - r.width / 2 && x <= Math.max(r.ax, r.bx) + r.width / 2 && z >= Math.min(r.az, r.bz) - r.width / 2 && z <= Math.max(r.az, r.bz) + r.width / 2) return "an alley";
  return WASHES.some((p) => inLot(p, x, z)) ? "the car wash" : "";
}
/** Station doors and the way out of each (from the lot's centre through the door). */
const STATIONS = PLACES.filter((p) => p.kind === "police").map((p) => { const dx = p.door.x - p.lot.x, dz = p.door.z - p.lot.z, d = Math.hypot(dx, dz) || 1; return { x: p.door.x, z: p.door.z, ox: dx / d, oz: dz / d }; });
/** Where busted player number k stands: a few metres out from the door, side by side (never in the doorway or each other). */
export function bustedSpot(st: { x: number; z: number; ox: number; oz: number }, k: number) {
  const side = ((k % 5) - 2) * 1.5, out = 3.5 + Math.floor(k / 5) * 1.5;
  for (let t = 0; t < 4; t++) {
    const x = st.x + st.ox * (out + t) - st.oz * side, z = st.z + st.oz * (out + t) + st.ox * side;
    if (!townBlocked(x, z, 0.5)) return { x, z, ry: Math.atan2(st.ox, st.oz) };
  }
  return { x: st.x + st.ox * out - st.oz * side, z: st.z + st.oz * out + st.ox * side, ry: Math.atan2(st.ox, st.oz) }; // side by side even here (Q4 #9)
}
const SPOT = { x: 0, z: 0 };
const wrap = (a: number) => ((a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
const pick = (a: string[], r: number) => a[Math.floor(r * a.length) % a.length];
const FREEZE = ["Freeze! Hands where I can see 'em!", "Stop right there! You're nicked!", "Don't move! Cuffs coming!"];

interface Heat {
  stars: number; heat: number; x: number; z: number; seenAt: number; outfit: string; car: string; seen: boolean; searching: boolean; arrest: number;
  /** search progress (ms, faster when changed, hiding or out of the circle) and its pace */ prog: number; sent: string; hide: string; barkAt: number;
  /** a serious crime: the police may shoot */ lethal: boolean;
  /** stars set by the debug cheat (Z15): losing them pays no getaway bonus */ debug: boolean;
  /** ms a searching cop has had you in view (reaction time) */ seeMs: number;
  /** where they were last tick and their velocity (m/s, smoothed): the cut-off cop heads where you're going */ lx: number; lz: number; vx: number; vz: number;
  /** taser: the cop aiming, when the shot goes off, and no new try before `rest` */ aim: string; fireAt: number; rest: number;
  /** a cop has started cuffing (the warning went out) */ cuffing: boolean;
  /** GitHub #34: the building a cop saw them go into (or saw them inside), -1 = none; quit = the police gave up on it
   *  and walk out; (ix, iz) = where inside they were last seen. */
  door: number; quit: boolean; ix: number; iz: number;
}
interface Call { n: Npc; c: Crime; at: number; outfit: string; car: string }
interface Unit {
  model: CarModel; car: string | null; cops: string[]; foot: boolean; drive: Drive; stuck: number; wx: number; wz: number; leaving: number; fireAt: number;
  /** The wanted player this unit was sent after (it chases them first). */
  for?: string;
  /** A roadblock: parked at (x, z) facing traffic coming along (dx, dz), until the target is past or `until`. */
  post?: { x: number; z: number; dx: number; dz: number; until: number };
  /** Driving off the road net (ramming, or on the way back to a road). */
  off?: boolean;
}
const solid = (x: number, z: number) => townBlocked(x, z, 1);

const police = (n: Npc) => n.kind === "cop" || n.kind === "army";
const up = (n: Npc) => n.mood !== "ko" && n.mood !== "dead";
/** A guard at their post indoors (bank, station staff): never shoved about (#34). */
const posted = (n: Npc) => n.mood === "busy" && slotOf(n.x, n.z) >= 0;

/** Nothing solid between a and b (sampled every 2 m). */
export function clearLine(ax: number, az: number, bx: number, bz: number) {
  const d = Math.hypot(bx - ax, bz - az), steps = Math.floor(d / 2);
  for (let i = 1; i < steps; i++) if (townBlocked(ax + ((bx - ax) * i) / steps, az + ((bz - az) * i) / steps, 0.05)) return false;
  return true;
}

/** A cop's view from a to b: clearLine in the city; indoors (#34) only within the same building, round no wall. */
export function seeLine(ax: number, az: number, bx: number, bz: number) {
  const slot = slotOf(ax, az);
  if (slot < 0 && slotOf(bx, bz) < 0) return clearLine(ax, az, bx, bz);
  return slot === slotOf(bx, bz) && wallsClear(interiorFor(slot), ax, az, bx, bz);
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
  /** Busted players so far (they stand side by side at the station). */
  private bustN = 0;
  /** Per tick: how many cuffing slots round each player are taken. */
  private slots = new Map<string, number>();
  /** Per tick: how near a cop must be to a wanted player to close in (the CLOSE_MAX nearest); the rest hang back. */
  private closeD = new Map<string, number>();
  private foot: Npc[] = [];
  private near: Npc[] = [];
  /** #34, per tick: units sent into the building a wanted player was seen going into; per player, how many cops are in
   *  there, waiting at its door, and on that job; door spots taken per building. */
  private jobs = new Set<Unit>();
  private inN = new Map<number, number>();
  private doorN = new Map<number, number>();
  private jobN = new Map<string, number>();
  private doorK = new Map<number, number>();
  /** Cop id -> the building whose door they're waiting at; cop id -> where they're searching indoors. */
  private watch = new Map<string, number>();
  private inWay = new Map<string, { x: number; z: number; t: number }>();
  private outBy = new Map<string, number>();

  init(api: RoomApi) {
    this.api = api;
    this.world = { blocked: blockedAt, road: onRoad, pos: () => undefined, rng: () => api.rng() };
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
  /** Set stars (debug cheat, or the story: the vault); the police know where you are and what you look like. */
  set(pid: string, n: number, debug = false) {
    const p = this.api.player(pid);
    if (!p) return;
    const h = this.of(pid);
    h.heat = n * 100;
    h.lethal = n >= 4; // debug stars: 4+ counts as violent
    if (debug) h.debug = true;
    this.spot(p, h);
    this.setStars(p, h, n);
  }
  /** Stars gone: wasted, busted, resprayed, or (houses ticket) hiding in a place you own unseen. */
  clear(pid: string) { const p = this.api.player(pid), h = this.heat.get(pid); if (p && h) this.setStars(p, h, 0); }
  /** Hiding somewhere the police can't follow (a place you own): clears the search if nobody sees you go in. */
  hide(pid: string) { if (!this.heat.get(pid)?.seen) this.clear(pid); }
  /** p walked into building b (GitHub #34): if a cop saw them go in, the police know they're in there and come in after them. */
  entered(pid: string, b: number) {
    const p = this.api.player(pid), h = this.heat.get(pid);
    if (!p || !h?.stars || !h.seen) return;
    h.door = b; h.quit = false; h.ix = p.x; h.iz = p.z;
    this.bark(p, h, "inside");
    h.barkAt = this.api.now(); // no "lost visual" bark straight after
  }

  handle(p: Player, m: ClientMsg): boolean {
    if (m.t !== "debug_stars") return false;
    if (!COMBAT_DEBUG.on || p.id !== this.api.hostId()) this.api.error(p.id, "Behave.");
    else if (num(m.n)) this.set(p.id, clamp(Math.round(m.n), 0, MAX_STARS), true);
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
    // A street hold-up is a GTA mugging: a star each, two at most; a till robbery is two at once (Q6 R8: 4 muggings = 4 stars)
    if (c.kind === "rob" && (c.victim === "ped" || c.victim === "customer")) { w = MUG.w * mult; cap = MUG.cap; }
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
    if (c.kind === "carjack" && c.victim === "cop") this.bark(p, h, "stolen"); // VEH3: someone took a cruiser
  }

  // ---- memory ----

  private of(pid: string): Heat {
    let h = this.heat.get(pid);
    if (!h) this.heat.set(pid, (h = { stars: 0, heat: 0, x: 0, z: 0, seenAt: 0, outfit: "", car: "", seen: false, searching: false, arrest: 0, prog: 0, sent: "", hide: "", barkAt: 0, lethal: false, debug: false, seeMs: 0, lx: NaN, lz: 0, vx: 0, vz: 0, aim: "", fireAt: 0, rest: 0, cuffing: false, door: -1, quit: false, ix: 0, iz: 0 }));
    return h;
  }

  private carSig(p: Player) {
    const c = p.inCar ? this.api.mod<CarsModule>("cars")?.get(p.inCar) : undefined;
    return c ? `${c.model}:${c.color}` : "";
  }

  /** Clothes changed, or a different car, since the police last saw them. */
  private changed(p: Player, h: Heat) { return outfitSignature(p.look) !== h.outfit || (!!p.inCar && !this.cruiser(p) && this.carSig(p) !== h.car); }
  /** In a police car or SWAT van that isn't theirs any more (VEH3): every cop knows it on sight. */
  private cruiser(p: Player) { const m = p.inCar ? this.api.mod<CarsModule>("cars")?.get(p.inCar)?.model : undefined; return m === "police" || m === "swat"; }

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
    if (n === 0) { h.heat = 0; h.arrest = 0; h.lethal = false; h.debug = false; h.seeMs = 0; h.aim = ""; h.cuffing = false; h.door = -1; h.quit = false; }
    if (n > h.stars) this.bark(p, h, "dispatch", false, n);
    h.stars = n; h.searching = searching;
    this.api.send(null, { t: "wanted", id: p.id, stars: n, searching });
  }

  /** Can any cop (or the helicopter) see p right now? */
  private sees(p: Player, h: Heat): boolean {
    const r = p.realm && !p.aboard && h.hide ? HIDE_IN_SIGHT : !this.cruiser(p) && (this.changed(p, h) || h.hide) ? SIGHT_CHANGED : SIGHT;
    for (const n of this.api.mod<NpcsModule>("npcs")?.all() ?? []) {
      if (!police(n) || !up(n) || Math.abs(n.x - p.x) > r || Math.abs(n.z - p.z) > r) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      // searching: they look where they're facing (GTA V's cones), and hear anyone right next to them
      if (d > r || (h.searching && d > HEAR_SIGHT && Math.abs(wrap(Math.atan2(p.x - n.x, p.z - n.z) - n.ry)) > CONE)) continue;
      if (seeLine(n.x, n.z, p.x, p.z)) return true;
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
      const b = p.realm ? slotOf(p.x, p.z) : -1;
      h.hide = b >= 0 && h.door !== b ? "" : hideSpot(p.x, p.z, p.aboard ? RV_ID : p.realm); // #34: nobody knows you're in here: nothing changes
      const sees = p.connected && this.sees(p, h);
      h.seeMs = sees ? h.seeMs + dt * 1000 : 0;
      h.seen = sees && (!h.searching || h.seeMs >= REACT_MS); // a searching cop takes a moment to be sure it's you
      if (!h.seen && p.connected && this.api.mod<CombatModule>("combat")?.isDowned(p.id)) h.seen = true; // down: they know where you fell
      if (h.seen) this.spot(p, h);
      // #34: out of the building they knew you were in, they stop knowing; seen inside one, they know you're in there
      if (b !== h.door) { h.door = -1; h.quit = false; }
      if (h.seen && b >= 0 && DOORS[b]) { h.door = b; h.quit = false; h.ix = p.x; h.iz = p.z; }
      if (Number.isNaN(h.lx) || Math.hypot(p.x - h.lx, p.z - h.lz) > 20) { h.lx = p.x; h.lz = p.z; h.vx = h.vz = 0; } // first look / teleport
      const k = Math.min(1, dt * 4);
      h.vx += ((p.x - h.lx) / dt - h.vx) * k; h.vz += ((p.z - h.lz) / dt - h.vz) * k;
      h.lx = p.x; h.lz = p.z;
      wanted.push([p, h]);
    }
    // Crew riding in a wanted player's car (not hidden in the Rover's room) while police watch are accomplices.
    for (const [w, h] of wanted) {
      if (!h.seen) continue;
      for (const o of this.api.players()) {
        if (o === w || !o.connected || o.realm || !o.inCar || o.inCar !== w.inCar) continue;
        const oh = this.of(o.id);
        if (oh.stars >= h.stars) continue;
        oh.heat = Math.max(oh.heat, h.stars * 100);
        this.spot(o, oh);
        oh.seen = true;
        this.setStars(o, oh, h.stars);
        this.api.send(o.id, { t: "feed", kind: "danger", text: `You're riding with ${w.name}: the cops want you too!` });
      }
    }
    for (const [p, h] of wanted) {
      if (!h.stars) continue;
      const at = street(p.x, p.z), out = h.searching && Math.hypot(at.x - h.x, at.z - h.z) > searchR(h.stars);
      const rate = (this.changed(p, h) ? 2 : 1) * (h.hide ? 2 : 1) * (out ? 2 : 1), total = searchMs(h.stars);
      // #34: they saw you go in: no search (so no clearing) until a cop is inside looking for you, while any are on the way
      const known = h.door >= 0 && !h.quit, inside = p.realm ? this.inN.get(slotOf(p.x, p.z)) ?? 0 : 0;
      const held = known && !inside && !!this.jobN.get(p.id) && now - h.seenAt < HOLD_MS; // no cop got in for a minute: the search starts anyway
      if (!h.seen && !held) h.prog += dt * 1000 * rate;
      if (h.prog >= total) {
        // searched long enough: they give up on the building, and you're clear once every cop in there has walked out
        if (known) { h.quit = true; if (inside) { this.bark(p, h, "gaveup"); h.barkAt = now; } }
        if (!inside) { this.escape(p, h); continue; }
        h.prog = total;
      }
      this.arrest(p, h, dt, now);
      if (!h.stars) continue; // busted
      const searching = now - h.seenAt > 1000, shown = searching && !held, key = `${shown}|${rate}|${h.hide}|${h.cuffing}|${known}|${searching ? `${Math.round(h.x)},${Math.round(h.z)}` : ""}`;
      if (searching !== h.searching || key !== h.sent) {
        if (searching !== h.searching) this.bark(p, h, searching ? (h.hide ? "hiding" : "lost") : "spotted", true);
        h.searching = searching; h.sent = key;
        // held: the stars stay solid (they know where you are), the HUD says they saw you go in
        this.api.send(null, { t: "wanted", id: p.id, stars: h.stars, searching: shown, ...(h.hide ? { hide: h.hide } : {}), ...(h.cuffing ? { cuff: true } : {}), ...(known ? { door: true } : {}),
          ...(shown ? { ms: Math.round(Math.max(0, total - h.prog) / rate), cx: quant(h.x), cz: quant(h.z), r: searchR(h.stars) } : {}) });
      }
      this.respray(p, h);
    }
    this.police(now, dt);
  }

  /** A police radio subtitle about p (flap = lost/spotted/hiding: at most one every 4 s). */
  private bark(p: Player, h: Heat, ev: RadioEv, flap = false, n = h.stars) {
    const now = this.api.now();
    if (flap && now - h.barkAt < 4000) return;
    if (flap) h.barkAt = now;
    const c = p.inCar ? this.api.mod<CarsModule>("cars")?.get(p.inCar) : undefined, road = this.roads().segs[onto(this.roads(), h.x, h.z).seg];
    this.api.send(null, { t: "radio", id: p.id, ev, text: radioLine(ev, { name: p.name, n, look: p.look, hide: h.hide, street: road?.name, car: c ? carSpec(c.model)?.name : "" }, () => this.api.rng()) });
  }

  /** The police may shoot at p: a serious crime and p is still on their feet (never at someone downed). */
  private lethalOn(p: Player, h: Heat) { return h.lethal && !this.api.mod<CombatModule>("combat")?.isDowned(p.id); }

  /** For other modules (dialogue: a cop talking to you): your stars, whether they're searching, and whether they'd shoot. */
  status(pid: string) { const h = this.heat.get(pid); return { stars: h?.stars ?? 0, searching: h?.searching ?? false, lethal: h?.lethal ?? false }; }

  /** Out of sight long enough: they give up. */
  private escape(p: Player, h: Heat) {
    const stars = h.stars, bonus = h.debug ? 0 : escapeBonus(stars); // cheat stars pay nothing (Z15, Q7)
    this.bark(p, h, "escaped");
    this.setStars(p, h, 0);
    if (bonus) this.api.give(p.id, bonus, `Getaway bonus: lost a ${stars}-star chase`); // the win card shows this (Q4 #8: a bare "+$900")
    this.api.send(null, { t: "escaped", id: p.id, stars, bonus });
    this.api.send(null, { t: "feed", text: `${p.name} lost the cops!`, kind: "info" });
  }

  // ---- busted / wasted / respray ----

  private arrest(p: Player, h: Heat, dt: number, now: number) {
    // Police arrest: any star level, unless the crime was serious and you are still up (then they shoot first).
    const down = !!this.api.mod<CombatModule>("combat")?.isDowned(p.id), npcs = this.api.mod<NpcsModule>("npcs");
    if (!npcs || inVehicle(p) || (h.lethal && !down)) { h.arrest = 0; h.aim = ""; h.cuffing = false; return; }
    const stunned = down || p.koUntil > now;
    // The taser goes off: still in range with a clear line and you're stunned, else a miss.
    if (h.aim && now >= h.fireAt) {
      const n = npcs.get(h.aim), d = n ? Math.hypot(n.x - p.x, n.z - p.z) : Infinity;
      h.aim = ""; h.rest = now + TASER_REST_MS;
      if (n && up(n) && !stunned && d <= TASER_R + 0.5 && seeLine(n.x, n.z, p.x, p.z)) {
        p.koUntil = now + STUN_MS;
        this.api.send(null, { t: "punch", by: n.id, target: p.id, hp: 0, ko: true, koUntil: p.koUntil, dx: quant((p.x - n.x) / (d || 1)), dz: quant((p.z - n.z) / (d || 1)) });
        npcs.say(n.id, "ZAP! Stay down!");
      } else if (n) npcs.say(n.id, "Missed! Get back here!");
    }
    // Cops still sitting in their car (anim "drive") can't cuff anyone.
    let near: Npc | null = null, best = Infinity;
    for (const n of npcs.all()) {
      if (!police(n) || !up(n) || n.anim === "drive" || Math.abs(n.x - p.x) > TASER_R || Math.abs(n.z - p.z) > TASER_R) continue;
      const d = Math.hypot(n.x - p.x, n.z - p.z);
      if (d < best) { best = d; near = n; }
    }
    // 2+ stars: a cop in taser range stops, shouts and aims first (Q3: no more cuffs from 4 m away).
    if (near && h.stars >= 2 && !stunned && !h.aim && now >= h.rest && best > ARREST_R && best <= TASER_R && seeLine(near.x, near.z, p.x, p.z)) {
      h.aim = near.id; h.fireAt = now + TASER_AIM_MS;
      npcs.say(near.id, "Taser! TASER!");
    }
    // Cuffing: a cop at arm's length shouts first, and it takes a while (run and it starts over).
    const cuffing = !!near && best <= ARREST_R;
    if (cuffing && !h.cuffing) npcs.say(near!.id, pick(FREEZE, this.api.rng()));
    h.cuffing = cuffing;
    h.arrest = cuffing ? h.arrest + dt * 1000 : 0;
    if (h.arrest < (stunned ? STUNNED_ARREST_MS : ARREST_MS)) return;
    // Busted: a fine from the cash on you, contraband taken, and you're let out on the steps of the nearest station.
    const fine = this.api.mod<EconomyModule>("economy")?.busted(p.id, h.stars) ?? 0, took = this.confiscate(p.id);
    this.api.mod<CombatModule>("combat")?.standUp(p.id); // cuffed where you lay: no hospital
    let st = STATIONS[0];
    for (const t of STATIONS) if (Math.hypot(t.x - p.x, t.z - p.z) < Math.hypot(st.x - p.x, st.z - p.z)) st = t;
    const at = bustedSpot(st, this.bustN++);
    p.x = at.x; p.z = at.z; p.ry = at.ry; p.lastMoveAt = now;
    if (p.koUntil) this.api.mod<ScuffleModule>("scuffle")?.wake(p); // tased: every client clears the KO (Q4 #1)
    p.koUntil = 0;
    this.setStars(p, h, 0);
    this.api.mod<CurfewModule>("curfew")?.released(p.id); // not stopped again on the station steps (Q5 #8)
    this.api.send(null, { t: "busted", id: p.id, x: quant(at.x), z: quant(at.z), ry: quant(at.ry), fine, took });
    this.api.send(null, { t: "feed", text: `${p.name} got BUSTED!`, kind: "danger" });
  }

  /** Busted: the police keep the potions and loot you carry (weapons, food and the rest stay). A line for the card. */
  private confiscate(pid: string): string {
    const inv = this.api.mod<InventoryModule>("inventory"), out: string[] = [];
    if (!inv) return "";
    for (const id of Object.keys(ITEMS) as ItemId[]) {
      const k = ITEMS[id].kind, n = k === "potion" || k === "valuable" ? inv.count(pid, id) : 0;
      if (n > 0 && inv.remove(pid, id, n)) out.push(`${n} ${ITEMS[id].name.toLowerCase()}${n > 1 && !/s$/.test(ITEMS[id].name) ? "s" : ""}`);
    }
    return out.join(", ");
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
    // Every wanted player's units, taken in turns (each one's first car, then each one's second...), most wanted first.
    const need: { model: CarModel; pid: string; h: Heat }[] = [];
    let chased = 1;
    if (this.dispatch) {
      const wanted: [string, Heat][] = [];
      for (const [pid, h] of this.heat) if (h.stars && this.api.player(pid)?.connected) wanted.push([pid, h]);
      wanted.sort((x, y) => y[1].stars - x[1].stars);
      chased = Math.max(1, Math.min(3, wanted.length)); // several to chase: the cars come faster
      for (let k = 0; k < FORCE[6].length; k++) for (const [pid, h] of wanted) { const m = FORCE[h.stars][k]; if (m) need.push({ model: m, pid, h }); }
      need.length = Math.min(need.length, WANTED_CAPS.low ? LOW_UNITS : MAX_UNITS);
    }
    // Units no longer needed head off (one after the same player first, else any of the model); missing ones arrive.
    this.slots.clear();
    this.closeD.clear();
    this.jobs.clear(); this.inN.clear(); this.doorN.clear(); this.jobN.clear(); this.doorK.clear();
    // Only the player's own chasers on foot that can see them count, so a friend's cops or one stuck behind a wall don't hold the rest back.
    const npcs = this.api.mod<NpcsModule>("npcs"), near = this.near;
    for (const [pid, h] of this.heat) {
      const p = h.stars && npcs ? this.api.player(pid) : undefined;
      if (!p) continue;
      near.length = 0;
      for (const u of this.units) if (u.foot && u.for === pid) for (const id of u.cops) {
        const n = npcs!.get(id);
        if (n && up(n) && Math.abs(n.x - p.x) < 12 && Math.abs(n.z - p.z) < 12 && seeLine(n.x, n.z, p.x, p.z)) near.push(n);
      }
      this.closeD.set(pid, closeLimit(p.x, p.z, near));
      // #34: in a building: count the cops in there and at its door; if they saw p go in, the first of p's units (up to
      // IN_MAX + DOOR_MAX cops) take the job of going in after them, the rest search the streets round it.
      const b = p.realm ? slotOf(p.x, p.z) : -1;
      if (b < 0) continue;
      let i = 0, a = 0, job = 0;
      const count = !this.inN.has(b); // per building: two wanted players in one still get IN_MAX cops in all
      for (const u of this.units) {
        if (count) for (const id of u.cops) { const n = npcs!.get(id); if (n && up(n)) { if (slotOf(n.x, n.z) === b) i++; else if (this.watch.get(id) === b) a++; } }
        // the tank's driver never gets out
        if (h.door === b && !h.quit && u.for === pid && !u.post && !u.leaving && u.model !== "tank" && (!job || job + u.cops.length <= IN_MAX + DOOR_MAX)) { this.jobs.add(u); job += u.cops.length; }
      }
      if (count) { this.inN.set(b, i); this.doorN.set(b, a); }
      this.jobN.set(pid, job);
    }
    for (const u of this.units) {
      if (u.post || u.leaving) continue;
      let i = need.findIndex((n) => n.model === u.model && n.pid === u.for);
      if (i < 0) i = need.findIndex((n) => n.model === u.model);
      if (i >= 0) { u.for = need[i].pid; need.splice(i, 1); } else u.leaving = now + 15_000;
    }
    if (need.length && now - this.lastSpawn > SPAWN_MS / chased) { this.lastSpawn = now; this.spawnUnit(need[0].model, need[0].h, need[0].pid); }
    if (top && this.dispatch && top[1].stars >= BLOCK_STARS && now - this.lastBlock > BLOCK_EVERY) this.roadblock(top[0], now);
    this.units = this.units.filter((u) => this.stepUnit(u, now, dt) || this.forget(u));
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

  private spawnUnit(model: CarModel, h: Heat, pid: string) {
    const net = this.roads(), rng = () => this.api.rng(), npcs = this.api.mod<NpcsModule>("npcs"), cars = this.api.mod<CarsModule>("cars");
    if (!npcs || !cars) return;
    for (let k = 0; k < 6; k++) {
      const a = rng() * Math.PI * 2, r = SPAWN_R + rng() * 30, d = onto(net, h.x + Math.sin(a) * r, h.z + Math.cos(a) * r);
      let near = false;
      // Never pop in where someone can see it (Cyberpunk 2.0's lesson); the last tries only keep the distance.
      for (const p of this.api.players()) {
        const pd = Math.hypot(p.x - d.x, p.z - d.z);
        if (p.connected && (pd < 70 || (k < 4 && pd < 160 && clearLine(p.x, p.z, d.x, d.z)))) near = true;
      }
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
      this.units.push({ model, car: car.id, cops, foot: false, drive: d, stuck: 0, wx: h.x, wz: h.z, leaving: 0, fireAt: 0, for: pid });
      return;
    }
  }

  /** Cops on foot (any: units, roadblocks, curfew patrols) never stand inside each other (COP_GAP), nor ever within
   *  COP_SPACE of a player: they're pushed straight out, or to the side when a wall is behind them (Q3 #3). */
  private spread() {
    const npcs = this.api.mod<NpcsModule>("npcs"), foot = this.foot;
    if (!npcs) return;
    foot.length = 0;
    for (const n of npcs.all()) if (police(n) && up(n) && n.anim !== "drive") foot.push(n);
    for (let i = 0; i < foot.length; i++) for (let j = i + 1; j < foot.length; j++) {
      const a = foot[i], b = foot[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d >= COP_GAP) continue;
      const k = d > 0.01 ? (COP_GAP - d) / 2 / d : 0, ux = d > 0.01 ? dx * k : COP_GAP / 2, uz = d > 0.01 ? dz * k : 0;
      if (!posted(a) && !blockedAt(a.x - ux, a.z - uz, 0.3)) { a.x -= ux; a.z -= uz; }
      if (!posted(b) && !blockedAt(b.x + ux, b.z + uz, 0.3)) { b.x += ux; b.z += uz; }
    }
    for (const p of this.api.players()) {
      if (!p.connected || p.inCar || p.aboard) continue; // indoors too: cops follow you in (#34)
      for (const n of foot) {
        if (posted(n)) continue;
        const dx = n.x - p.x, dz = n.z - p.z;
        if (dx >= COP_SPACE || dx <= -COP_SPACE || dz >= COP_SPACE || dz <= -COP_SPACE) continue;
        const d = Math.hypot(dx, dz);
        if (d >= COP_SPACE) continue;
        const ux = d > 1e-3 ? dx / d : -Math.sin(p.ry), uz = d > 1e-3 ? dz / d : -Math.cos(p.ry);
        for (let t = 0; t < 3; t++) { // straight out, then either side
          const cx = t === 0 ? ux : t === 1 ? -uz : uz, cz = t === 0 ? uz : t === 1 ? ux : -ux, x = p.x + cx * COP_SPACE, z = p.z + cz * COP_SPACE;
          if (!blockedAt(x, z, 0.3)) { n.x = x; n.z = z; break; }
        }
      }
    }
  }

  /** The next free cuffing slot round player pid this tick. */
  private slot(pid: string) { const k = this.slots.get(pid) ?? 0; this.slots.set(pid, k + 1); return k; }
  /** Someone on foot stands within the brake bubble ahead of a car at d. */
  private footAhead(d: Drive) {
    const fx = Math.sin(d.ry), fz = Math.cos(d.ry);
    for (const p of this.api.players()) {
      if (!p.connected || p.inCar || p.realm || p.aboard) continue;
      const dx = p.x - d.x, dz = p.z - d.z, f = dx * fx + dz * fz;
      if (f > -1 && f < CAR_BUBBLE && Math.abs(dx * fz - dz * fx) < 2.2) return true;
    }
    return false;
  }
  private playerAt(x: number, z: number) { for (const p of this.api.players()) if (p.connected && !inVehicle(p) && Math.hypot(p.x - x, p.z - z) < COP_SPACE) return true; return false; }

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
    for (const id of u.cops) { const n = npcs.get(id); if (n && n.mood !== "dead") cops.push(n); else this.forgetCop(id); }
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
    // The player it was sent after; else NFS Heat's co-op rule: the most-wanted within DECOY_R, else the nearest.
    const mine = u.for ? this.api.player(u.for) : undefined, mh = u.for ? this.heat.get(u.for) : undefined;
    if (mine?.connected && mh?.stars) { p = mine; h = mh; }
    else for (const [pid, hh] of this.heat) {
      const q = this.api.player(pid);
      if (!q?.connected || !hh.stars) continue;
      const d = Math.hypot(q.x - ux, q.z - uz), score = d <= DECOY_R ? d - hh.stars * 1000 : d;
      if (score < best) { best = score; p = q; h = hh; }
    }
    let tx = u.wx, tz = u.wz;
    // #34: sent into the building they saw p go into (to its door, then in or waiting there); p indoors otherwise:
    // nobody on the street can see them, so search round the door as usual
    const atB = this.jobs.has(u) && !u.leaving && !!p && !!h && u.for === p.id && h.door >= 0 && !!DOORS[h.door], pin = !!p?.realm;
    if (u.leaving || !p || !h) { if (!u.leaving) u.leaving = now + 15_000; tx = ux + (ux - (p?.x ?? 0)) * 4; tz = uz + (uz - (p?.z ?? 0)) * 4; }
    else if (atB) { const d = DOORS[h.door]!; tx = d.x; tz = d.z; }
    else if (h.seen && !pin) {
      // Chaser + cut-off (Cyberpunk's Pac-Man ghosts): every other unit heads where you'll be, not where you are.
      const lead = this.units.indexOf(u) % 2 && Math.hypot(p.x - ux, p.z - uz) > 12 ? (inVehicle(p) ? 4 : 2) : 0;
      tx = p.x + h.vx * lead; tz = p.z + h.vz * lead;
    }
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
    const chasing = !!p && !!h && (atB || (h.seen && !pin)) && !u.leaving;
    if (!u.foot && car) {
      const top = chaseTop(u.model, h?.stars ?? 0, chasing);
      // 2+ stars and the target drives within RAM_R: leave the road to box them in and ram.
      const pc = chasing && h!.stars >= RAM_STARS && u.model !== "tank" && p!.inCar && Math.hypot(p!.x - car.x, p!.z - car.z) < RAM_R ? cars.get(p!.inCar) : undefined;
      // Never drive into someone on foot: brake to a stop while anyone is in the bubble ahead.
      const brake = this.footAhead(u.drive);
      if (brake) u.drive.speed = 0;
      else if (pc) {
        u.off = true;
        const fx = Math.sin(pc.ry), fz = Math.cos(pc.ry), lead = Math.max(0, speedOf(pc)) * 0.3, role = this.units.indexOf(u) % 3;
        // 0: PIT the rear quarter, 1: cut across the nose, 2: lean on the other side
        const side = role === 2 ? -1 : 1, fwd = role === 1 ? 6 + lead : role === 0 ? lead - 1.5 : lead;
        chaseStep(u.drive, pc.x + fx * fwd + fz * side * 0.9, pc.z + fz * fwd - fx * side * 0.9, top, dt, solid);
      } else if (u.off) { // back onto the road, then follow it again
        const r = onto(this.roads(), u.drive.x, u.drive.z, u.drive.ry);
        if (Math.hypot(r.x - u.drive.x, r.z - u.drive.z) < 1.5) { r.speed = u.drive.speed; u.drive = r; u.off = false; }
        else chaseStep(u.drive, r.x, r.z, 10, dt, solid);
      }
      const left = brake || u.off ? Math.hypot(tx - u.drive.x, tz - u.drive.z) : driveStep(this.roads(), u.drive, tx, tz, top, dt);
      cars.place(car.id, u.drive.x, u.drive.z, u.drive.ry, u.drive.speed);
      for (const n of cops) { n.x = u.drive.x; n.z = u.drive.z; n.ry = u.drive.ry; n.anim = "drive"; }
      // Stopped short of every get-out distance below (the road ends 12-25 m from a robber standing still): get out (Z18).
      u.stuck = u.drive.speed < 0.5 && left >= 10 ? u.stuck + dt : 0;
      const outNow = u.model !== "tank" && !u.leaving && ((chasing && !inVehicle(p!) && left < (Math.hypot(h!.vx, h!.vz) < 1 ? 12 : 25)) || (!chasing && left < 10) || u.stuck > 2);
      if (outNow) {
        u.foot = true;
        car.driver = null; u.drive.speed = 0;
        cars.place(car.id, u.drive.x, u.drive.z, u.drive.ry, 0);
        cars.changed(car.id);
        const spec = carSpec(u.model)!;
        cops.forEach((n, i) => {
          let at: { x: number; z: number } = car!;
          for (const seat of [i, i ^ 1, (i % 2) + 2, ((i + 1) % 2) + 2]) { const s = carExitSpot(car!, spec, seat); if (!townBlocked(s.x, s.z, 0.4) && !this.playerAt(s.x, s.z)) { at = s; break; } }
          n.x = at.x; n.z = at.z; n.anim = "idle";
        });
      }
    } else {
      const backToCar = !!car && (u.leaving || (chasing && inVehicle(p!))) && Math.hypot(car.x - cops[0].x, car.z - cops[0].z) < 40;
      const onFoot = chasing && !inVehicle(p!) && !backToCar;
      for (const n of cops) {
        if (!up(n)) continue;
        // #34: a cop indoors (in a building's slot) goes after p while the police know p is in there, else back out.
        const nb = slotOf(n.x, n.z), here = nb >= 0 && !!p && !!h && !u.leaving && h.door === nb && !h.quit && slotOf(p.x, p.z) === nb;
        const foot = nb >= 0 ? here && h!.seen : onFoot;
        const pd = foot ? Math.hypot(p!.x - n.x, p!.z - n.z) : Infinity;
        if (foot && h!.aim === n.id) { n.anim = "aimPistol"; n.ry = Math.atan2(p!.x - n.x, p!.z - n.z); continue; } // taser: stand still and aim
        let gx = backToCar ? car!.x : tx, gz = backToCar ? car!.z : tz, waitAt: { x: number; z: number } | null = null;
        if (nb >= 0) {
          const it = interiorFor(nb);
          if (!here) { // back out of the front door (a cop who can't find the way is out anyway after OUT_MS)
            gx = it.exit.x; gz = it.exit.z;
            const by = this.outBy.get(n.id) ?? now + OUT_MS;
            this.outBy.set(n.id, by);
            if (now >= by || Math.hypot(gx - n.x, gz - n.z) < 1.2) { this.goOut(n, nb); continue; }
          } else {
            this.outBy.delete(n.id);
            if (!foot) { const w = this.searchIn(n, it, h!, now); gx = w.x; gz = w.z; } // lost you: where they last saw you, then room by room
            else this.inWay.delete(n.id);
          }
        } else if (atB) {
          // at the door: the first goes in, the next waits outside, the next goes in... (IN_MAX in, the rest at the door)
          const b = h!.door, d = DOORS[b]!, i = this.inN.get(b) ?? 0, a = this.doorN.get(b) ?? 0, w = this.watch.get(n.id) === b;
          if (w && i > 0) {
            const k = this.doorK.get(b) ?? 0, side = (k % 2 ? 1 : -1) * (1.3 + Math.floor(k / 2) * 1.3);
            this.doorK.set(b, k + 1);
            gx = d.x + Math.sin(d.ry) * 2.2 + Math.cos(d.ry) * side; gz = d.z + Math.cos(d.ry) * 2.2 - Math.sin(d.ry) * side;
            waitAt = d;
          } else {
            gx = d.x; gz = d.z;
            if (Math.hypot(d.x - n.x, d.z - n.z) < 1.6) {
              if (w || (i < IN_MAX && i <= a)) { this.goIn(n, b); this.inN.set(b, i + 1); if (w) this.doorN.set(b, a - 1); continue; }
              this.watch.set(n.id, b); this.doorN.set(b, a + 1);
            }
          }
        } else this.watch.delete(n.id);
        // Close in on a slot in front of them (fanned out, round them, never through them), at a walk for the last bit.
        // Only the nearest few do: the rest wait HANG_R back, so ten cops never pile onto one player (GitHub #32).
        if (foot && pd < 12) {
          if (pd <= (this.closeD.get(p!.id) ?? Infinity)) { cuffSpot(n.x, n.z, p!.x, p!.z, p!.ry, this.slot(p!.id), SPOT); gx = SPOT.x; gz = SPOT.z; }
          else { hangSpot(n.x, n.z, p!.x, p!.z, onRoad, SPOT); gx = SPOT.x; gz = SPOT.z; }
        }
        if (nb >= 0) { nextStep(interiorFor(nb), n.x, n.z, gx, gz, SPOT); gx = SPOT.x; gz = SPOT.z; } // round the walls, through the doorways (gx, gz were copied in first)
        const d = Math.hypot(gx - n.x, gz - n.z), speed = !chasing || (nb >= 0 && !foot) ? COP_SEARCH : pd < 3.5 ? COP_CLOSE : u.model === "swat" ? SWAT_RUN : COP_RUN;
        if (d > 0.3) { n.anim = speed > 3 ? "run" : "walk"; steer(n, this.world, (gx - n.x) / d, (gz - n.z) / d, Math.min(speed, d / dt), dt, false); }
        else n.anim = "idle";
        if (foot && pd < 12 && d <= 0.3) n.ry = Math.atan2(p!.x - n.x, p!.z - n.z);
        else if (waitAt && d <= 0.3) n.ry = Math.atan2(waitAt.x - n.x, waitAt.z - n.z); // waiting: eyes on the door
      }
      if (backToCar && car && Math.hypot(car.x - cops[0].x, car.z - cops[0].z) < 3) {
        u.foot = false; u.drive = onto(this.roads(), car.x, car.z, car.ry);
        car.driver = cops[0].id; cars.changed(car.id);
      }
    }
    if (chasing && this.lethalOn(p!, h!)) this.shoot(u, cops, p!, h!, now);
    return true;
  }

  /** #34: through the front door into building b's interior, just inside the entrance. */
  private goIn(n: Npc, b: number) {
    const it = interiorFor(b);
    n.x = it.exit.x; n.z = it.exit.z - 0.6; n.ry = Math.PI;
    this.watch.delete(n.id); this.inWay.delete(n.id);
  }
  /** #34: out of building b's front door onto the street. */
  private goOut(n: Npc, b: number) {
    const d = DOORS[b];
    this.outBy.delete(n.id);
    if (!d) return;
    n.x = d.x + Math.sin(d.ry) * 1.2; n.z = d.z + Math.cos(d.ry) * 1.2; n.ry = d.ry;
    this.inWay.delete(n.id);
  }
  /** #34: where a cop indoors who lost sight of you searches: first where they last saw you, then a room at a time. */
  private searchIn(n: Npc, it: Interior, h: Heat, now: number) {
    let w = this.inWay.get(n.id);
    if (!w) this.inWay.set(n.id, (w = { x: h.ix, z: h.iz, t: now + ROOM_MS }));
    else if (now > w.t || Math.hypot(w.x - n.x, w.z - n.z) < 1) {
      const r = it.rooms[Math.floor(this.api.rng() * it.rooms.length) % it.rooms.length];
      w.x = (r.minX + r.maxX) / 2; w.z = (r.minZ + r.maxZ) / 2; w.t = now + ROOM_MS;
    }
    return w;
  }
  /** A unit is gone (or one of its cops): forget their door posts, indoor searches and ways out. */
  private forget(u: Unit) { for (const id of u.cops) this.forgetCop(id); return false; }
  private forgetCop(id: string) { this.watch.delete(id); this.inWay.delete(id); this.outBy.delete(id); }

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
      const car = u.car ? this.api.mod<CarsModule>("cars")?.get(u.car) : undefined;
      // the turret swings round and the gun goes off on every screen (the shell lands in 1.5 s, dodge it)
      if (car) this.api.send(null, { t: "tank", car: car.id, yaw: quant(Math.atan2(x - car.x, z - car.z)), fire: { x: quant(x), z: quant(z), ms: 1500 } });
      else this.api.send(null, { t: "shot", by: n.id, weapon: "launcher", ox: quant(n.x), oy: 2.4, oz: quant(n.z), ex: quant(x), ey: 0, ez: quant(z), hit: true });
      if (npcs && this.api.rng() < 0.5) this.api.send(null, { t: "npc", ev: "say", id: n.id, text: "KA-BLOOEY!" });
      return;
    }
    if (!u.foot) return;
    for (const n of cops) {
      const d = Math.hypot(p.x - n.x, p.z - n.z);
      if (!up(n) || d > 35 || !seeLine(n.x, n.z, p.x, p.z)) continue;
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
