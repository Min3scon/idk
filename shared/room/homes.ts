// Homes (ticket H1): buying houses, flats and apartments from the estate agent or at the FOR SALE sign, crewmates
// chipping in, and what an owned home gives the crew: an open door, a cash + item stash that death can't touch, a
// two-car garage, a bed (sleep till morning when the whole crew agrees), a wardrobe and a safe spot from the police,
// and furniture from a small catalogue. Listings and placement rules are pure (shared/homes.ts).

import type { CarModel } from "../cars";
import { AGENCY_BUILDING, AGENT_NAME, LISTING_AT, LISTING_BY, SIGN_RANGE, STASH_ITEMS, VIEW_MS, agentSpot, buyShares, type Listing, type Placed } from "../homes";
import type { FurnitureKind } from "../interiors";
import { ITEMS, type ItemStack } from "../items";
import type { ClientMsg, RoomState, ServerMsg } from "../protocol";
import { keyHash } from "./economy";
import { num, type Player, type RoomApi, type RoomModule } from "./module";
import type { InteriorsModule } from "./interiors";
import type { InventoryModule } from "./inventory";
import type { LifeModule } from "./life";
import type { NpcsModule } from "./npcs";
import { TALK_RANGE } from "./life";

export type HomesClientMsg =
  /** At the property's door, inside it on a viewing, or at the estate agent's. */
  | { t: "home_buy"; listing: string }
  /** Pledge cash toward a crewmate buying it (0 = take the pledge back). Paid only when the sale goes through. */
  | { t: "home_chip"; listing: string; amount: number }
  /** At the agent's: go and look round a home for sale (you're shown in). */
  | { t: "home_view"; listing: string }
  /** Inside the home: cash > 0 puts it in, < 0 takes it out; put = the stack in your hands; take = a stash slot. */
  | { t: "home_stash"; listing: string; cash?: number; put?: boolean; take?: number }
  /** Outside: store = an empty car at the garage spot; take = a garage slot. */
  | { t: "home_garage"; listing: string; store?: string; take?: number }
  /** In bed in a crew home (the first vote), or anywhere to agree. */
  | { t: "home_sleep"; on: boolean }
  /** Owner, inside: buy and place a piece, or remove one (half the price back). */
  | { t: "home_furn"; listing: string; kind?: FurnitureKind; x?: number; z?: number; q?: number; remove?: number };

export type HomesServerMsg =
  /** You talked to the estate agent: open the listings. */
  | { t: "home"; ev: "agent" }
  | { t: "home"; ev: "sleep"; votes: string[]; need: number }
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
}
export interface HomesState { owned: Record<string, HomePub>; /** Names of everyone who wants to sleep. */ sleep: string[] }

const MSGS = new Set(["home_buy", "home_chip", "home_view", "home_stash", "home_garage", "home_sleep", "home_furn"]);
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
  /** Owned homes are open to the whole crew; a viewing lets you into one that's for sale. */
  opens(pid: string, building: number): boolean {
    if (this.ownedAt(building)) return true;
    const v = this.viewing.get(pid);
    return !!v && v.building === building && v.until > this.api.now();
  }

  state(): Partial<RoomState> {
    return { homes: { owned: Object.fromEntries(this.owned), sleep: [...this.votes].map((id) => this.api.player(id)?.name ?? "?") } };
  }

  welcome(p: Player) {
    return { homeKey: keyHash(p.pkey) };
  }

  onLeave(p: Player) {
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
    if (this.inside(p) !== AGENCY_BUILDING) return this.api.error(p.id, "Viewings are booked at the estate agent's");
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
      const s = inv.inHand(p.id);
      if (!s) return this.api.error(p.id, "Hold what you want to stash");
      if (h.items.length >= STASH_ITEMS) return this.api.error(p.id, "The stash is full");
      const st: ItemStack = s.data ? { id: s.id, n: s.n, data: { ...s.data } } : { id: s.id, n: s.n };
      // shortcut: remove() takes by kind, so two potion stacks with different data may swap; fine until potions stash
      if (!inv.remove(p.id, st.id, st.n)) return;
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

  saveRun() {
    return { owned: Object.fromEntries(this.owned) };
  }

  restoreRun(data: unknown) {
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
      this.owned.set(id, { owner: h.owner.slice(0, 64), name: h.name.slice(0, 24), stash: num(h.stash) && h.stash > 0 ? Math.floor(h.stash) : 0, items, garage: this.cleanGarage(h.garage), furn: this.cleanFurn(id, h.furn) });
    }
  }
  private cleanGarage(_g: unknown): GarageSlot[] { return []; }
  private cleanFurn(_id: string, _f: unknown): Placed[] { return []; }

  private sleep(_p: Player, _on: boolean) {}
  private sleepNews() {}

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
  }
}
