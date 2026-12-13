// Homes (ticket H1): buying houses, flats and apartments from the estate agent or at the FOR SALE sign, crewmates
// chipping in, and what an owned home gives the crew: an open door, a cash + item stash that death can't touch, a
// two-car garage, a bed (sleep till morning when the whole crew agrees), a wardrobe and a safe spot from the police,
// and furniture from a small catalogue. Listings and placement rules are pure (shared/homes.ts).

import { carExitSpot, carSpec, type CarModel } from "../cars";
import { RV_ID } from "../rv";
import { AGENCY_BUILDING, AGENT_NAME, HOME_LOCKS, LOCK_NAMES, homeLets, type HomeLock, CATALOGUE_BY, FURN_MAX, canPlace, GARAGE_MAX, GARAGE_R, GARAGE_REACH, LISTING_AT, LISTING_BY, MORNING_HOUR, SIGN_RANGE, SLEEP_VOTE_MS, STASH_ITEMS, VIEW_MS, agentSpot, buyShares, type Listing, type Placed } from "../homes";
import { interiorFor, type FurnitureKind } from "../interiors";
import { ITEMS, type ItemStack } from "../items";
import { isLab } from "../lab";
import type { ClientMsg, RoomState, ServerMsg } from "../protocol";
import { keyHash } from "./economy";
import { num, type Player, type RoomApi, type RoomModule } from "./module";
import type { InteriorsModule } from "./interiors";
import type { CarsModule } from "./cars";
import type { CombatModule } from "./combat";
import { timeOfDay, type ClockModule } from "./clock";
import type { InventoryModule } from "./inventory";
import type { LifeModule } from "./life";
import type { NpcsModule } from "./npcs";
import { TALK_RANGE } from "./life";
import type { EconomyModule } from "./economy";
import { TOWN_BOUNDS } from "../town";

export type HomesClientMsg =
  /** At the property's door, inside it on a viewing, or at the estate agent's. */
  | { t: "home_buy"; listing: string }
  /** Pledge cash toward a crewmate buying it (0 = take the pledge back). Paid only when the sale goes through. */
  | { t: "home_chip"; listing: string; amount: number }
  /** At the agent's or at its door (the FOR SALE sign): look round a home for sale (you're shown in). */
  | { t: "home_view"; listing: string }
  /** Inside the home: cash > 0 puts it in, < 0 takes it out; put = the stack in your hands; take = a stash slot. */
  | { t: "home_stash"; listing: string; cash?: number; put?: boolean; take?: number }
  /** Outside: store = an empty car at the garage spot; take = a garage slot. */
  | { t: "home_garage"; listing: string; store?: string; take?: number }
  /** In bed in a crew home (the first vote), or anywhere to agree. */
  | { t: "home_sleep"; on: boolean }
  /** Owner, inside: buy and place a piece, or remove one (half the price back). */
  | { t: "home_furn"; listing: string; kind?: FurnitureKind; x?: number; z?: number; q?: number; remove?: number }
  /** Owner, anywhere (in the home's panel or the phone): who gets in at the door (Z20). */
  | { t: "home_lock"; listing: string; lock: HomeLock };

export type HomesServerMsg =
  /** You talked to the estate agent: open the listings. */
  | { t: "home"; ev: "agent" }
  | { t: "home"; ev: "sleep"; votes: string[]; ids: string[]; need: number }
  | { t: "home"; ev: "morning" };

export interface GarageSlot { model: CarModel; color: string; /** Car id while it's out; null = in the garage. */ out: string | null }
export interface HomePub {
  /** keyHash of the owner's player key (welcome.homeKey tells you yours). */
  owner: string;
  name: string;
  stash: number;
  items: ItemStack[];
  garage: GarageSlot[];
  furn: Placed[];
  /** Who gets in at the door (Z20); missing = "crew". */
  lock?: HomeLock;
  /** In state only: the owner's player id while they're here ("" when not). */
  by?: string;
}
export interface HomesState { owned: Record<string, HomePub>; /** Names of everyone who wants to sleep. */ sleep: string[] }

const MSGS = new Set(["home_buy", "home_chip", "home_view", "home_stash", "home_garage", "home_sleep", "home_furn", "home_lock"]);
const whole = (v: unknown): v is number => num(v) && Number.isInteger(v);
const money = (n: number) => `$${n.toLocaleString("en-US")}`;

export class HomesModule implements RoomModule {
  name = "homes";
  private api!: RoomApi;
  private owned = new Map<string, HomePub>();
  /** listing -> pledger -> amount */
  private pledges = new Map<string, Map<string, number>>();
  private viewing = new Map<string, { building: number; until: number }>();
  private votes = new Set<string>();
  private voteAt = 0;
  private agent: string | null = null;
  private nextCheck = 0;
  /** keyHash -> last outdoor spot, so a reload or a new host doesn't send you back to the camp. */
  private where = new Map<string, [number, number]>();
  private nextWhere = 0;

  init(api: RoomApi) {
    this.api = api;
  }

  home(id: string): HomePub | undefined {
    return this.owned.get(id);
  }
  pledged(id: string): number {
    let s = 0;
    for (const v of this.pledges.get(id)?.values() ?? []) s += v;
    return s;
  }
  ownedAt(building: number): boolean {
    const l = LISTING_AT.get(building);
    return !!l && this.owned.has(l.id);
  }
  /** Z20: the line a player hears when the owner's lock keeps them out of this building, or null. */
  lockedOut(p: Player, building: number): string | null {
    const l = LISTING_AT.get(building), h = l && this.owned.get(l.id);
    return !h || homeLets(h.lock, this.mine(p, h)) ? null : `Locked. ${h.name} keeps ${l.name} to themselves (Just me)`;
  }
  /** Owned homes are open to the whole crew; a viewing lets you into one that's for sale. */
  opens(pid: string, building: number): boolean {
    if (this.ownedAt(building)) return true;
    const v = this.viewing.get(pid);
    return !!v && v.building === building && v.until > this.api.now();
  }

  state(): Partial<RoomState> {
    const by = new Map<string, string>();
    for (const p of this.api.players()) if (p.connected && !by.has(keyHash(p.pkey))) by.set(keyHash(p.pkey), p.id);
    const owned = Object.fromEntries([...this.owned].map(([id, h]) => [id, { ...h, by: by.get(h.owner) ?? "" }]));
    return { homes: { owned, sleep: [...this.votes].map((id) => this.api.player(id)?.name ?? "?") } };
  }

  onLeave(p: Player) {
    this.mark(p);
    for (const m of this.pledges.values()) m.delete(p.id);
    if (this.votes.delete(p.id)) this.sleepNews();
  }

  private send(to: string | null, msg: HomesServerMsg) {
    this.api.send(to, msg as ServerMsg);
  }
  private inside(p: Player) {
    return this.api.mod<InteriorsModule>("interiors")?.buildingOf(p.id) ?? -1;
  }
  private mine(p: Player, h: HomePub) {
    return h.owner === keyHash(p.pkey);
  }
  /** A deal happens at the property (its door or inside it) or at the agency. */
  private canDeal(p: Player, l: Listing) {
    const b = this.inside(p);
    return b === AGENCY_BUILDING || b === l.building || (b < 0 && Math.hypot(p.x - l.door.x, p.z - l.door.z) <= SIGN_RANGE);
  }

  handle(p: Player, m: ClientMsg): boolean {
    if (m.t === "npc_talk") return this.talk(p, m.id);
    if (!MSGS.has(m.t)) return false;
    const mm = m as HomesClientMsg;
    if (mm.t === "home_sleep") { this.sleep(p, mm.on === true); return true; }
    const l = typeof mm.listing === "string" ? LISTING_BY.get(mm.listing) : undefined;
    if (!l) return true;
    switch (mm.t) {
      case "home_buy": this.buy(p, l); break;
      case "home_chip": this.chip(p, l, mm.amount); break;
      case "home_view": this.view(p, l); break;
      case "home_stash": this.stash(p, l, mm); break;
      case "home_garage": this.garage(p, l, mm); break;
      case "home_furn": this.furnish(p, l, mm); break;
      case "home_lock": this.lock(p, l, mm.lock); break;
    }
    return true;
  }

  private buy(p: Player, l: Listing) {
    if (this.owned.has(l.id)) return this.api.error(p.id, `${l.name} is already sold`);
    if (!this.canDeal(p, l)) return this.api.error(p.id, "Buy it at the property or at the estate agent's");
    const pl = [...(this.pledges.get(l.id) ?? [])].filter(([id]) => id !== p.id && this.api.player(id)?.connected).map(([id, amount]) => ({ id, amount, cash: this.api.player(id)!.cash }));
    const pays = buyShares(l.price, p, pl);
    if (!pays) {
      const have = p.cash + pl.reduce((s, q) => s + Math.min(q.amount, q.cash), 0);
      return this.api.error(p.id, `${money(l.price - have)} short for ${l.name}`);
    }
    for (const [id, a] of pays) this.api.take(id, a, `bought ${l.name}`);
    this.owned.set(l.id, { owner: keyHash(p.pkey), name: p.name, stash: 0, items: [], garage: [], furn: [] });
    this.pledges.delete(l.id);
    const helped = pays.filter(([id]) => id !== p.id).map(([id]) => this.api.player(id)?.name).filter(Boolean);
    this.api.send(null, { t: "feed", text: `${p.name} bought ${l.name} for ${money(l.price)}${helped.length ? ` (with help from ${helped.join(", ")})` : ""}! Crew's always welcome.`, kind: "big" });
    this.api.sendState();
  }

  private lock(p: Player, l: Listing, lock: unknown) {
    const h = this.owned.get(l.id);
    if (!h) return this.api.error(p.id, `${l.name} isn't anyone's yet`);
    if (!this.mine(p, h)) return this.api.error(p.id, `Only ${h.name} can change the lock`);
    if (!HOME_LOCKS.includes(lock as HomeLock)) return;
    h.lock = lock as HomeLock;
    this.api.send(p.id, { t: "feed", text: `${l.name}: door set to ${LOCK_NAMES[h.lock]}`, kind: "info" });
    this.api.sendState();
  }

  private chip(p: Player, l: Listing, amount: unknown) {
    if (!whole(amount) || amount < 0) return;
    if (this.owned.has(l.id)) return this.api.error(p.id, `${l.name} is already sold`);
    if (amount > p.cash) return this.api.error(p.id, "You don't have that much on you");
    const m = this.pledges.get(l.id) ?? this.pledges.set(l.id, new Map()).get(l.id)!;
    if (amount === 0) { m.delete(p.id); return; }
    m.set(p.id, amount);
    this.api.send(null, { t: "feed", text: `${p.name} chips in ${money(amount)} toward ${l.name}`, kind: "info" });
  }

  private view(p: Player, l: Listing) {
    if (!this.canDeal(p, l)) return this.api.error(p.id, "Viewings are booked at the estate agent's");
    if (this.owned.has(l.id)) return this.api.error(p.id, `${l.name} is already sold`);
    this.viewing.set(p.id, { building: l.building, until: this.api.now() + VIEW_MS });
    const ints = this.api.mod<InteriorsModule>("interiors");
    ints.leave(p, l.door);
    ints.handle(p, { t: "enter", building: l.building });
  }

  /** The estate agent: talking to her opens the listings (instead of small talk). */
  private talk(p: Player, id: unknown): boolean {
    if (!this.agent || id !== this.agent) return false;
    const n = this.api.mod<NpcsModule>("npcs")?.get(this.agent);
    if (n && Math.hypot(n.x - p.x, n.z - p.z) <= TALK_RANGE) {
      n.ry = Math.atan2(p.x - n.x, p.z - n.z);
      this.send(p.id, { t: "home", ev: "agent" });
    }
    return true;
  }

  /** Cash and items kept in the house: death and busts can't touch them. Anyone in the crew adds; the owner takes. */
  private stash(p: Player, l: Listing, m: Extract<HomesClientMsg, { t: "home_stash" }>) {
    const h = this.owned.get(l.id);
    if (!h || this.inside(p) !== l.building) return this.api.error(p.id, "The stash is inside the house");
    const inv = this.api.mod<InventoryModule>("inventory");
    const ownerOnly = () => (this.mine(p, h) ? true : (this.api.error(p.id, `Only ${h.name} can take things out of the stash`), false));
    if (whole(m.cash) && m.cash > 0) {
      if (!this.api.take(p.id, m.cash, "stash")) return this.api.error(p.id, "You don't have that much on you");
      h.stash += m.cash;
    } else if (whole(m.cash) && m.cash < 0) {
      const a = Math.min(-m.cash, h.stash);
      if (a <= 0 || !ownerOnly()) return;
      h.stash -= a;
      this.api.give(p.id, a, "stash");
    } else if (m.put === true && inv) {
      if (!inv.inHand(p.id)) return this.api.error(p.id, "Hold what you want to stash");
      if (h.items.length >= STASH_ITEMS) return this.api.error(p.id, "The stash is full");
      // AC1: the very stack in hand (taking by item id from the back of the bag duped good potions for junk ones)
      const st = inv.takeHand(p.id, inv.inHand(p.id)!.n);
      if (!st) return;
      h.items.push(st);
    } else if (whole(m.take) && m.take >= 0 && m.take < h.items.length && inv) {
      if (!ownerOnly()) return;
      const it = h.items[m.take], left = inv.add(p.id, it.id, it.n, it.data);
      if (left === it.n) return this.api.error(p.id, "Your pockets are full");
      if (left > 0) it.n = left;
      else h.items.splice(m.take, 1);
    } else return;
    this.api.sendState();
  }

  /** Remember where you stand outdoors (not inside, in the Rover or in a challenge). */
  private mark(p: Player) {
    if (!p.pkey || !p.connected || p.realm || p.aboard || p.challenge) return;
    // In a car: its door, not its middle (a reload puts nobody back in a car).
    const car = p.inCar ? this.api.mod<CarsModule>("cars")?.get(p.inCar) : undefined, spec = car && carSpec(car.model);
    const at = car && spec ? carExitSpot(car, spec, car.driver === p.id ? 0 : car.passengers.indexOf(p.id) + 1) : p;
    this.where.set(keyHash(p.pkey), [Math.round(at.x * 10) / 10, Math.round(at.z * 10) / 10]);
  }

  /** After the lobby's camp spot: outside your own home if you have one, else where you last stood. */
  onJoin(p: Player) {
    if (this.api.mod<EconomyModule>("economy")?.phase !== "playing" || !p.pkey) return;
    const k = keyHash(p.pkey), home = [...this.owned].find(([, h]) => h.owner === k), w = this.where.get(k);
    const l = home && LISTING_BY.get(home[0]);
    if (l) Object.assign(p, { x: l.door.x + Math.sin(l.door.ry) * 2.5, z: l.door.z + Math.cos(l.door.ry) * 2.5, ry: l.door.ry });
    else if (w) Object.assign(p, { x: w[0], z: w[1] });
  }

  saveRun() {
    for (const q of this.api.players()) this.mark(q);
    return { owned: Object.fromEntries(this.owned), where: Object.fromEntries(this.where) };
  }

  restoreRun(data: unknown) {
    const where = (data as { where?: unknown } | null)?.where, B = TOWN_BOUNDS;
    if (where && typeof where === "object") {
      for (const [k, v] of Object.entries(where as Record<string, unknown>)) {
        if (Array.isArray(v) && num(v[0]) && num(v[1]) && v[0] > B.minX && v[0] < B.maxX && v[1] > B.minZ && v[1] < B.maxZ) this.where.set(k.slice(0, 64), [v[0], v[1]]);
      }
    }
    const owned = (data as { owned?: unknown } | null)?.owned;
    if (!owned || typeof owned !== "object") return;
    this.owned.clear();
    for (const [id, v] of Object.entries(owned as Record<string, unknown>)) {
      const h = v as Partial<Record<keyof HomePub, unknown>> | null;
      if (!LISTING_BY.has(id) || !h || typeof h.owner !== "string" || typeof h.name !== "string") continue;
      const items: ItemStack[] = [];
      for (const i of Array.isArray(h.items) ? (h.items as Partial<ItemStack>[]) : []) {
        if (items.length < STASH_ITEMS && i && typeof i.id === "string" && i.id in ITEMS && whole(i.n) && i.n > 0 && i.n <= 999) items.push(i.data && typeof i.data === "object" ? { id: i.id, n: i.n, data: { ...i.data } } : { id: i.id, n: i.n });
      }
      this.owned.set(id, { owner: h.owner.slice(0, 64), name: h.name.slice(0, 24), stash: num(h.stash) && h.stash > 0 ? Math.floor(h.stash) : 0, items, garage: this.cleanGarage(h.garage), furn: this.cleanFurn(id, h.furn), ...(HOME_LOCKS.includes(h.lock as HomeLock) ? { lock: h.lock as HomeLock } : {}) });
    }
  }
  private cleanGarage(g: unknown): GarageSlot[] {
    const ok = (k: Partial<GarageSlot> | null) => !!k && typeof k.model === "string" && !!carSpec(k.model) && typeof k.color === "string";
    return (Array.isArray(g) ? (g as Partial<GarageSlot>[]) : []).filter(ok).slice(0, GARAGE_MAX).map((k) => ({ model: k.model!, color: k.color!.slice(0, 16), out: null }));
  }

  /** Two cars: an empty one parked at the garage spot goes in; out they come at the same spot. */
  private garage(p: Player, l: Listing, m: Extract<HomesClientMsg, { t: "home_garage" }>) {
    const h = this.owned.get(l.id), cars = this.api.mod<CarsModule>("cars"), g = l.garage;
    if (!h || !cars) return;
    if (this.inside(p) >= 0 || Math.hypot(p.x - g.x, p.z - g.z) > GARAGE_REACH) return this.api.error(p.id, "Go round to the garage");
    if (typeof m.store === "string") {
      const c = cars.get(m.store);
      if (!c || c.id === RV_ID || c.wreck || c.driver || c.passengers.length || Math.hypot(c.x - g.x, c.z - g.z) > GARAGE_R) return this.api.error(p.id, "Park an empty car right outside the garage");
      const back = h.garage.find((k) => k.out === c.id);
      if (back) back.out = null;
      else if (h.garage.length >= GARAGE_MAX) return this.api.error(p.id, `The garage holds ${GARAGE_MAX} cars`);
      else h.garage.push({ model: c.model, color: c.color, out: null });
      cars.despawn(c.id);
    } else if (whole(m.take) && h.garage[m.take]) {
      const k = h.garage[m.take];
      if (k.out) return this.api.error(p.id, "That one's already out");
      const c = cars.spawn(k.model, k.color, g.x, g.z, g.ry, "crew", null);
      if (!c) return this.api.error(p.id, "Too many cars about. Try again in a bit");
      k.out = c.id;
    } else return;
    this.api.sendState();
  }

  /** A car out of the garage that's gone (written off, cleared away): it's back in the garage. */
  private garageCheck() {
    const cars = this.api.mod<CarsModule>("cars");
    let changed = false;
    for (const h of this.owned.values()) for (const k of h.garage) {
      const c = k.out ? cars?.get(k.out) : undefined;
      if (k.out && (!c || c.wreck)) { k.out = null; changed = true; }
    }
    if (changed) this.api.sendState();
  }
  /** Saved pieces that still fit (a new layout may have moved the walls). */
  private cleanFurn(id: string, f: unknown): Placed[] {
    const it = interiorFor(LISTING_BY.get(id)!.building), out: Placed[] = [];
    for (const p of Array.isArray(f) ? (f as Placed[]) : []) {
      if (out.length < FURN_MAX && p && canPlace(it, out, p)) out.push({ kind: p.kind, x: p.x, z: p.z, q: p.q });
    }
    return out;
  }

  private furnish(p: Player, l: Listing, m: Extract<HomesClientMsg, { t: "home_furn" }>) {
    const h = this.owned.get(l.id);
    if (!h || this.inside(p) !== l.building) return;
    if (!this.mine(p, h)) return this.api.error(p.id, `It's ${h.name}'s place: only they can move the furniture`);
    const inv = this.api.mod<InventoryModule>("inventory");
    if (whole(m.remove)) {
      const f = h.furn[m.remove];
      if (!f) return;
      // lab gear (H2) goes back in your bag; furniture is sold back for half
      if (isLab(f.kind)) { if (inv.add(p.id, f.kind, 1)) return this.api.error(p.id, "Your pockets are full"); }
      else this.api.give(p.id, Math.floor(CATALOGUE_BY.get(f.kind)!.price / 2), "sold furniture");
      h.furn.splice(m.remove, 1);
    } else {
      const c = typeof m.kind === "string" ? CATALOGUE_BY.get(m.kind) : undefined, piece = { kind: m.kind!, x: m.x!, z: m.z!, q: m.q! };
      if (!c) return;
      if (h.furn.length >= FURN_MAX) return this.api.error(p.id, "That's enough furniture for one home");
      const lab = isLab(piece.kind) ? piece.kind : null;
      if (lab && !inv.has(p.id, lab)) return this.api.error(p.id, `Buy a ${c.name} at the hardware store first`);
      if (lab && h.furn.some((f) => f.kind === piece.kind)) return this.api.error(p.id, `There's already a ${c.name} here`);
      if (!canPlace(interiorFor(l.building), h.furn, piece)) return this.api.error(p.id, "It doesn't fit there");
      if (lab) inv.remove(p.id, lab, 1);
      else if (!this.api.take(p.id, c.price, `bought a ${c.name}`)) return this.api.error(p.id, `A ${c.name} costs ${money(c.price)}`);
      h.furn.push(piece);
    }
    this.api.sendState();
  }

  /** The first vote comes from a bed in a crew home; everyone else agrees from wherever they are. */
  private sleep(p: Player, on: boolean) {
    if (!on) { if (this.votes.delete(p.id)) this.sleepNews(); return; }
    if (this.votes.has(p.id)) return;
    if (!this.votes.size) {
      if (!this.ownedAt(this.inside(p))) return this.api.error(p.id, "Get into bed at a crew home first");
      this.voteAt = this.api.now();
    }
    this.votes.add(p.id);
    const crew = [...this.api.players()].filter((q) => q.connected);
    if (crew.every((q) => this.votes.has(q.id))) return this.morning(crew);
    this.sleepNews();
  }
  private sleepNews() {
    const need = [...this.api.players()].filter((q) => q.connected).length;
    this.send(null, { t: "home", ev: "sleep", votes: [...this.votes].map((id) => this.api.player(id)?.name ?? "?"), ids: [...this.votes], need });
    this.api.sendState();
  }
  private morning(crew: Player[]) {
    const clock = this.api.mod<ClockModule>("clock"), now = this.api.now(), { day, hour } = timeOfDay(clock.clock, now);
    const days = (hour < MORNING_HOUR ? day - 1 : day) + MORNING_HOUR / 24;
    clock.clock = { epoch: Math.round(now - days * clock.clock.dayMs), dayMs: clock.clock.dayMs };
    for (const q of crew) this.api.mod<CombatModule>("combat")?.heal(q.id, 1000);
    this.votes.clear();
    this.send(null, { t: "home", ev: "morning" });
    this.api.send(null, { t: "feed", text: "Everyone slept like a baby. Rise and shine: it's 07:00!", kind: "info" });
    this.api.sendState();
  }

  tick(now: number) {
    if (now < this.nextCheck) return;
    this.nextCheck = now + 1000;
    // the agent is at her desk whenever someone's in the agency
    const ints = this.api.mod<InteriorsModule>("interiors"), npcs = this.api.mod<NpcsModule>("npcs");
    if (ints && npcs && (!this.agent || !npcs.get(this.agent))) {
      let anyone = false;
      for (const p of this.api.players()) if (p.connected && ints.buildingOf(p.id) === AGENCY_BUILDING) anyone = true;
      const s = anyone ? agentSpot() : null;
      const n = s ? this.api.mod<LifeModule>("life")?.person(s.x, s.z, s.ry, { job: "office", ambient: false, seed: 0xa9e47 }) : null;
      if (n) { Object.assign(n, { name: AGENT_NAME, mood: "busy", anim: "idle", until: Infinity }); this.agent = n.id; }
    }
    for (const [pid, v] of this.viewing) if (v.until < now) this.viewing.delete(pid);
    if (this.votes.size && now - this.voteAt > SLEEP_VOTE_MS) { this.votes.clear(); this.sleepNews(); }
    this.garageCheck();
    if (now < this.nextWhere) return;
    this.nextWhere = now + 15_000;
    // Browsers keep the run from state messages (reloads, host migration): resend when someone's wandered off.
    for (const p of this.api.players()) {
      if (!p.pkey || !p.connected || p.realm || p.aboard || p.challenge) continue;
      const w = this.where.get(keyHash(p.pkey));
      if (!w || Math.hypot(p.x - w[0], p.z - w[1]) > 25) return this.api.sendState();
    }
  }
}
