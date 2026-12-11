// The potion hustle (ticket P1): brew bootleg fizzy potions at the Rover's brew station, customers text you
// (phone Messages), meet them at a shop door and deal hand to hand (the potion in your hand). Schedule 1's loop,
// goofy and school-safe (shared/potions.ts holds the rules). Co-op: customers, recipes and the cauldron belong to
// the crew; cash goes to whoever brews / sells. Dealers (later) would call settle() for their customers.

import type { ClientMsg } from "../protocol";
import { ITEMS, type ItemId, type ItemStack } from "../items";
import { PLACES, type District } from "../town";
import { BREW_R, RV_BREW, RV_BREW_R } from "../rv";
import {
  BASES, BATCH, CAULDRON_COST, EFFECTS, LOYALTY, MAX_MIX, ORDER_MS, ORDER_TTL, REFER_AT, REFER_CHANCE, brewEffects, effectNames,
  cleanPotionName, fairPrice, hourText, isBase, isEffect, isMixin, likesSample, matches, orderGap, respond, supplyPrice,
  COP_NEAR, COP_SHY_LINES, DRANK_LINES, RANKS, STREET_LINES, rankOf, repFor, streetReply, DEALER, HELPER, dealerPick, dealerSale, helperCost, stockUp, type Stack, BOTTLES, FANCY_COST, FANCY_PCT, QUALITY, autoName, brewQuality, recipeKey, stars,
  type BaseId, type Customer, type EffectId, type PotionData, type StreetOutcome,
  BRUTE_LINES, DOSE, FX_MS, STRONG_LINES, TOO_STRONG_LINES, doseLeft, fizzLabel, potionStrength, sideEffects, sideNames, stackDose,
} from "../potions";
import { clamp, num, strip, validLook, type Player, type RoomApi, type RoomModule } from "./module";
import type { Npc } from "../npc/sim";
import type { InventoryModule } from "./inventory";
import type { InteriorsModule } from "./interiors";
import type { HomesModule } from "./homes";
import { LISTING_AT, frontOf, homeSpots, pieceOf } from "../homes";
import { ROVER_HEAT, isLab, labPower } from "../lab";
import type { WantedModule } from "./wanted";
import { interiorFor } from "../interiors";
import { citizen, type LifeModule } from "./life";
import type { NpcsModule } from "./npcs";
import { timeOfDay, type ClockModule } from "./clock";
import { districtOf } from "../town";
import { TALK_RANGE } from "./life";

export type PotionsClientMsg =
  | { t: "potion_brew"; base: BaseId; mix: ItemId[]; name: string; /** Stir minigame score 0..1. */ q: number; /** EMP1: bottle colour (BOTTLES), fancy bottles. */ color?: string; fancy?: boolean }
  | { t: "potion_buy"; item: ItemId; n: number }
  | { t: "potion_upgrade" }
  /** EMP2: a (re)joined client asks who is under a potion right now. */
  | { t: "potion_sync" }
  | { t: "potion_deal"; order: string; price: number }
  /** EMP1: offer the potion in hand to a stranger on the street (sample = free). */
  | { t: "potion_offer"; npc: string; price: number; sample: boolean }
  /** EMP1 empire (phone app / dealer in person): hire or fire a dealer, (un)assign a regular, hand over the potions in
   *  your hand, collect their takings. */
  | { t: "potion_dealer"; action: "hire" | "fire" | "assign" | "stock" | "collect"; dealer?: string; customer?: string }
  /** EMP1 lab helper: hire, give supply money, pick the recipe they brew, take the shelf (at a brew station). */
  | { t: "potion_helper"; action: "hire" | "fund" | "recipe" | "take"; amount?: number; name?: string };
export type PotionsServerMsg =
  | { t: "potion_text"; from: string; text: string }
  /** Someone drank a potion: everyone plays its effects on them for ms. EMP2: s = strength 1..5 (side effects, the crash
   *  after); out = they drank one too many and pass out for this many ms (cartoon stars, a headache when they wake). */
  | { t: "potion_fx"; id: string; fx: EffectId[]; ms: number; s?: number; out?: number; /** a replay for a (re)joiner: no kick-in fuss */ sync?: true }
  | { t: "potion_reply"; order: string; outcome: "accept" | "counter" | "refuse" | "sample" | "meh"; price: number; text: string }
  /** EMP1: a stranger's answer to potion_offer (to the seller; the line is also said out loud for everyone). */
  | { t: "potion_street"; npc: string; outcome: StreetOutcome; price: number; text: string };

/** EMP2: a potion someone is under right now; until = server ms its effect ends (the crash after is client-side). */
export interface LiveFx { fx: EffectId[]; s: number; until: number }

/** A crew recipe: effects and who found it first (EMP1: the shared recipe book). */
export interface Recipe { name: string; base: BaseId; mix: ItemId[]; effects?: EffectId[]; by?: string }
/** The crew's recipe book holds this many. */
export const BOOK_MAX = 30;
/** Rep for discovering a new recipe. */
export const NEW_RECIPE_REP = 10;
export interface Order { id: string; cid: string; name: string; place: string; x: number; z: number; qty: number; want: EffectId; sample: boolean; until: number; npc?: string; counter?: number }
export interface PotionsPublic {
  orders: Order[]; recipes: Recipe[]; cauldron: number; customers: number; /** EMP1: crew reputation (rank = rankOf(rep)). */ rep: number;
  /** EMP1: the phone's Fizz Biz app. */
  regulars: RegularPublic[]; dealers: DealerPublic[]; helper: HelperPublic | null;
}
export interface RegularPublic { id: string; name: string; district: string; likes: EffectId[]; loyalty: number; deals: number; std: number; dealer?: string }
export interface DealerPublic { id: string; name: string; district: string; place: string; x: number; z: number; stock: number; cash: number; sold: number; /** Server ms they're out of jail (0 = free). */ jail: number; customers: number }
export interface HelperPublic { recipe: string | null; float: number; shelf: number; cost: number }
interface Dealer { id: string; name: string; seed: number; district: string; place: string; x: number; z: number; stock: Stack[]; cash: number; sold: number; jail: number; next: number; dry: boolean; npc?: string }
interface Helper { recipe: string | null; float: number; shelf: Stack[]; next: number; broke: boolean }

/** Customers meet you outside places like these. */
const MEET = PLACES.filter((p) => ["convenience", "diner", "bar", "gas", "atm", "barber", "shoes", "clothes"].includes(p.kind));
/** Districts customers unlock in, one after another as referrals fill each (Schedule 1's regions). */
export const DISTRICTS = ["oldtown", "downtown", "suburb", "beach", "strip", "hills", "industrial", "casino"].filter((d) => MEET.some((p) => p.district === d));
export const PER_DISTRICT = 4, MAX_CUSTOMERS = 24, STARTERS = 2;
/** Deal from this close to the meeting spot; the customer shows up when a player is within SHOW_R. */
export const DEAL_R = 4, SHOW_R = 90;
const GOOD = (Object.keys(EFFECTS) as EffectId[]).filter((e) => EFFECTS[e].pct > 0);
/** A street drinker stands still this long (the drink anim); the effect starts SIP_MS in and shows NPC_FX_MS for everyone. */
export const DRINK_MS = 4500, SIP_MS = 1300, NPC_FX_MS = 30_000;
/** A stranger who said no (or just had one) won't take another offer for this long. */
export const STREET_NO_MS = 90_000;
/** EMP1 story / game events (ST1 chains hooks.onEvent; listed in DECISIONS 0014). first = the crew's first of that kind. */
export type PotionEvent =
  | { ev: "sale"; by: string; cash: number; street: boolean; first: boolean }
  | { ev: "sample"; by: string; first: boolean }
  | { ev: "brew"; by: string; mixins: number; first: boolean; firstMix: boolean }
  | { ev: "recipe"; by: string; name: string }
  | { ev: "customer"; by: string; name: string }
  | { ev: "rank"; rank: number; name: string }
  | { ev: "dealer"; by: string; name: string }
  | { ev: "helper"; by: string };

export class PotionsModule implements RoomModule {
  name = "potions";
  private api!: RoomApi;
  readonly customers: Customer[] = [];
  readonly orders = new Map<string, Order>();
  recipes: Recipe[] = [];
  cauldron = 0;
  private nextId = 1;
  private lastTick = 0;
  /** EMP1: crew reputation from sales; rankOf(rep) opens districts, dealers and the lab helper. */
  rep = 0;
  /** Crew totals (story hooks; saved). */
  stats = { sales: 0, street: 0, samples: 0, brews: 0, mixes: 0 };
  /** ST1 and others chain this (keep calling the previous one). */
  hooks = { onEvent: (_e: PotionEvent) => {} };
  /** Strangers met on the street: npc id -> won't deal again until, already haggled once. */
  private met = new Map<string, { until: number; countered: boolean }>();
  /** Bottles being drunk: the effect starts a beat after the drink anim (food: a Snack Goblin heads off to eat). */
  private sips: { npc: string; at: number; fx: EffectId[]; s: number; food?: boolean }[] = [];
  /** EMP2: who is under a potion now (players and street people; late joiners get these in their welcome). */
  private live = new Map<string, LiveFx>();
  /** EMP2: each player's dose (fades; too much and they pass out). */
  private dose = new Map<string, { n: number; at: number }>();
  private offerAt = new Map<string, number>();
  /** EMP1 empire: hired dealers and the lab helper (crew-wide, saved). */
  dealers: Dealer[] = [];
  helper: Helper | null = null;

  init(api: RoomApi) {
    this.api = api;
    const inv = this.inv();
    if (inv) inv.uses.potion = (p, s) => this.drink(p, s);
  }

  private inv() { return this.api.mod<InventoryModule>("inventory"); }

  state(): { potions: PotionsPublic } {
    const h = this.helper, hr = h && this.recipes.find((r) => r.name === h.recipe);
    return { potions: {
      orders: [...this.orders.values()], recipes: this.recipes, cauldron: this.cauldron, customers: this.customers.length, rep: this.rep,
      regulars: this.customers.filter((c) => c.sampled).map((c) => ({ id: c.id, name: c.name, district: c.district, likes: c.likes, loyalty: Math.round(c.loyalty * 100) / 100, deals: c.deals, std: c.std ?? 0, ...(c.dealer ? { dealer: c.dealer } : {}) })),
      dealers: this.dealers.map((d) => ({ id: d.id, name: d.name, district: d.district, place: d.place, x: d.x, z: d.z, stock: d.stock.reduce((t, s) => t + s.n, 0), cash: d.cash, sold: d.sold, jail: d.jail, customers: this.customers.filter((c) => c.dealer === d.id).length })),
      helper: h ? { recipe: h.recipe, float: h.float, shelf: h.shelf.reduce((t, s) => t + s.n, 0), cost: hr ? helperCost(hr.base, hr.mix) : 0 } : null,
    } };
  }

  handle(p: Player, m: ClientMsg): boolean {
    switch (m.t) {
      case "potion_brew": this.brew(p, m); return true;
      case "potion_buy": this.buy(p, m.item, m.n); return true;
      case "potion_upgrade": this.upgrade(p); return true;
      case "potion_sync": this.sync(p); return true;
      case "potion_deal": this.deal(p, m.order, m.price); return true;
      case "potion_offer": this.offer(p, m); return true;
      case "potion_dealer": this.dealer(p, m); return true;
      case "potion_helper": this.helping(p, m); return true;
    }
    return false;
  }

  private atStation(p: Player) { return this.station(p) !== null; }
  /** Where p can brew: "rover", or the lab gear kinds of the crew home they're in (H1's brewing corner or, H2,
   *  any lab piece; [] = just the corner); null = nowhere (with an error). */
  private station(p: Player): "rover" | string[] | null {
    if (p.aboard && Math.hypot(p.aboard.x - RV_BREW.x, p.aboard.z - RV_BREW.z) <= RV_BREW_R) return "rover"; // car-local, even while it drives
    const b = this.api.mod<InteriorsModule>("interiors")?.buildingOf(p.id) ?? -1, l = LISTING_AT.get(b);
    const h = l && this.api.mod<HomesModule>("homes")?.home(l.id);
    if (h) {
      const near = (f: { x: number; z: number }) => Math.hypot(p.x - f.x, p.z - f.z) <= BREW_R;
      const lab = h.furn.filter((f) => isLab(f.kind));
      if (near(homeSpots(interiorFor(b)).brew.at) || lab.some((f) => near(frontOf(pieceOf(f)!)))) return lab.map((f) => f.kind);
    }
    this.api.error(p.id, "Use the brew station in the Rover or a home's brewing corner");
    return null;
  }

  private brew(p: Player, m: Extract<ClientMsg, { t: "potion_brew" }>) {
    const at = this.station(p);
    if (!at) return;
    const lab = labPower(at === "rover" ? [] : at), { base, mix } = m;
    if (!isBase(base) || !Array.isArray(mix) || mix.length > MAX_MIX || !mix.every(isMixin)) return this.api.error(p.id, "That recipe won't brew");
    const inv = this.inv(), need = new Map<ItemId, number>();
    for (const id of mix) need.set(id, (need.get(id) ?? 0) + 1);
    for (const [id, n] of need) if (inv.count(p.id, id) < n) return this.api.error(p.id, `You need ${n} ${ITEMS[id].name}`);
    const B = BASES[base];
    if (!this.api.take(p.id, B.cost, "potion base")) return this.api.error(p.id, `The ${B.name} base costs $${B.cost}`);
    for (const [id, n] of need) inv.remove(p.id, id, n);
    const key = recipeKey(base, mix), known = this.recipes.find((r) => recipeKey(r.base, r.mix) === key), effects = brewEffects(base, mix);
    const name = cleanPotionName(strip(m.name, 24)) ?? known?.name ?? autoName(base, mix, effects);
    const stir = Math.max(lab.minQ, clamp(num(m.q) ? m.q : 0, 0, 1)), q = brewQuality(stir, at === "rover" ? 0 : new Set(at.filter(isLab)).size, mix);
    const bottles = BATCH[this.cauldron] + lab.bottles + Math.round(2 * stir);
    const fancy = m.fancy === true && this.api.take(p.id, FANCY_COST * bottles, "fancy bottles");
    const value = Math.round(fairPrice(base, effects) * (1 + lab.value + (fancy ? FANCY_PCT / 100 : 0)));
    const data: PotionData = { name, base, effects, value, q, ...(BOTTLES.includes(m.color as never) ? { color: m.color } : {}), ...(fancy ? { fancy: true } : {}) };
    const left = inv.add(p.id, "potion", bottles, data);
    if (left) inv.dropAt(p.x, p.z, { id: "potion", n: left, data: data as unknown as Record<string, unknown> }); // a full bag: the rest land at your feet
    this.recipes = [{ name, base, mix: [...mix], effects, by: known?.by ?? p.name }, ...this.recipes.filter((r) => r.name !== name && recipeKey(r.base, r.mix) !== key)].slice(0, BOOK_MAX);
    this.api.send(p.id, { t: "feed", text: `Brewed ${bottles - left} ${name} (${QUALITY[q]} ${stars(q)}): ${effectNames(effects)}. Worth about $${value} a bottle${left ? ` (${left} didn't fit: they're on the floor)` : ""}`, kind: "win" });
    this.stats.brews++;
    if (mix.length) this.stats.mixes++;
    if (!known && mix.length) { // a discovery: the crew's book gets a page
      this.api.send(null, { t: "feed", text: `${p.name} discovered a new recipe: ${name} (${effectNames(effects)})! +${NEW_RECIPE_REP} rep`, kind: "big" });
      this.addRep(NEW_RECIPE_REP);
      this.emit({ ev: "recipe", by: p.id, name });
    }
    this.emit({ ev: "brew", by: p.id, mixins: mix.length, first: this.stats.brews === 1, firstMix: mix.length > 0 && this.stats.mixes === 1 });
    // H2: home is the safe base; the Rover's fizz can be smelled from the street (light heat)
    if (at === "rover" && districtOf(p.x, p.z) !== "desert" && this.api.rng() < ROVER_HEAT) { // no neighbours out in the desert (Z18)
      this.api.mod<WantedModule>("wanted")?.alarm({ kind: "fizz", x: p.x, z: p.z, by: p.id });
      this.api.send(p.id, { t: "feed", text: "A nosy neighbour smelled the fizz from the Rover and called the cops! Brew at home: nobody smells a thing there.", kind: "danger" });
    }
    if (!this.customers.length) for (let i = 0; i < STARTERS; i++) this.addCustomer(DISTRICTS[0] ?? "oldtown", p.id, this.api.now() + 20_000 + i * 40_000);
    this.api.sendState();
  }

  private buy(p: Player, item: unknown, n: unknown) {
    if (!this.atStation(p)) return;
    if (!isMixin(item) || !Number.isInteger(n) || (n as number) < 1 || (n as number) > 20) return;
    const each = supplyPrice(ITEMS[item].value);
    if (!this.api.take(p.id, each * (n as number), "potion supplies")) return this.api.error(p.id, `That's $${each * (n as number)}`);
    const left = this.inv().add(p.id, item, n as number);
    if (left) { this.api.give(p.id, each * left, "refund"); this.api.error(p.id, "Your backpack is full"); }
  }

  private upgrade(p: Player) {
    if (!this.atStation(p) || this.cauldron >= BATCH.length - 1) return;
    if (!this.api.take(p.id, CAULDRON_COST, "copper cauldron")) return this.api.error(p.id, `The Copper Cauldron costs $${CAULDRON_COST}`);
    this.cauldron++;
    this.api.send(null, { t: "feed", text: `${p.name} installed a Copper Cauldron: batches of ${BATCH[this.cauldron]}`, kind: "big" });
    this.api.sendState();
  }

  private drink(p: Player, s: ItemStack) {
    const fx = Array.isArray(s.data?.effects) ? (s.data.effects as unknown[]).filter(isEffect) : [];
    const name = typeof s.data?.name === "string" ? s.data.name : "potion";
    if (!fx.length) { this.api.send(p.id, { t: "feed", text: `You drink the ${name}: nothing happens!`, kind: "info" }); return true; }
    // EMP2: strength, stacking with what's still in you, passing out past the limit
    const now = this.api.now(), q = Number.isInteger(s.data?.q) ? (s.data!.q as number) : 1;
    const st = stackDose(doseLeft(this.dose.get(p.id), now), potionStrength(q, fx));
    if (st.out && !p.inCar && !p.seat && !p.carriedBy && !p.carrying && !p.challenge && p.koUntil <= now) {
      this.dose.delete(p.id);
      this.live.delete(p.id);
      p.koUntil = now + DOSE.outMs; // the scuffle module wakes them (the "wake" message: "You come round with a headache.")
      this.api.send(null, { t: "potion_fx", id: p.id, fx, ms: 0, s: st.s, out: DOSE.outMs });
      this.api.send(null, { t: "feed", text: `${p.name} had one fizz too many and passed out!`, kind: "info" });
      return true;
    }
    this.dose.set(p.id, { n: Math.min(st.dose, DOSE.max), at: now });
    const ms = FX_MS[st.s], side = sideNames(sideEffects(st.s, fx));
    this.live.set(p.id, { fx, s: st.s, until: now + ms });
    this.api.send(p.id, { t: "feed", text: `You drink the ${name} (${fizzLabel(st.s)}): ${effectNames(fx)}!${side ? ` Side effects: ${side}.` : ""}`, kind: "info" });
    this.api.send(null, { t: "potion_fx", id: p.id, fx, ms, s: st.s });
    this.api.mod<LifeModule>("life")?.tipsy.set(p.id, now + ms); // people notice (talk lines)
    return true;
  }

  /** EMP2: under a strength-5 potion right now (the Knuckle Dragger: harder punches and shoves). */
  brute(id: string) { const l = this.live.get(id); return !!l && l.s >= 5 && l.until > this.api.now(); }
  /** EMP2: has the Snack Goblin right now (food heals double). */
  munchies(id: string) { const l = this.live.get(id); return !!l && l.until > this.api.now() && sideEffects(l.s, l.fx).includes("munchies"); }

  /** EMP2: replay everyone's live potion to a client that just joined or reloaded (the first welcome is rebuilt
   *  client-side from net.state, so module welcome fields never reach the systems). */
  private sync(p: Player) {
    const now = this.api.now();
    for (const [id, l] of this.live) if (l.until > now) this.api.send(p.id, { t: "potion_fx", id, fx: l.fx, ms: l.until - now, s: l.s, sync: true });
  }

  // ---------------------------------------------------------------- customers and deals

  private addCustomer(district: string, contact: string, next: number, met?: Npc): Customer {
    const rng = () => this.api.rng(), seed = Math.floor(rng() * 2 ** 31), a = GOOD[Math.floor(rng() * GOOD.length)];
    const others = GOOD.filter((e) => e !== a), b = others[Math.floor(rng() * others.length)];
    const rich = 1 + 0.25 * Math.max(0, DISTRICTS.indexOf(district));
    const c: Customer = { id: "c" + this.nextId++, seed, name: met?.name ?? citizen(seed, district as District).name, district, likes: [a, b], budget: Math.round(((40 + rng() * 60) * rich) / 5) * 5, loyalty: 0, sampled: false, deals: 0, next, contact };
    c.std = Math.min(2, Math.floor(Math.max(0, DISTRICTS.indexOf(district)) / 2) + (seed % 4 === 0 ? 1 : 0)); // pickier uptown
    if (met) { c.look = { ...met.look }; c.npc = met.id; }
    this.customers.push(c);
    return c;
  }

  private text(pid: string, from: string, text: string) { this.api.send(pid, { t: "potion_text", from, text }); }

  /** The player a customer texts: their contact, else anyone connected. */
  private contactOf(c: Customer): Player | undefined {
    const p = this.api.player(c.contact);
    if (p?.connected) return p;
    for (const q of this.api.players()) if (q.connected) return q;
  }

  tick(now: number) {
    if (this.sips.length) this.drinkUp(now);
    if (now - this.lastTick < 1000) return;
    this.lastTick = now;
    for (const [id, l] of this.live) if (l.until <= now) this.live.delete(id);
    let changed = false;
    for (const o of this.orders.values()) {
      if (now < o.until) continue;
      const c = this.customers.find((x) => x.id === o.cid);
      if (c) { this.sour(c, now); const p = this.contactOf(c); if (p) this.text(p.id, c.name, "nvm, you never showed. maybe next time"); }
      this.close(o);
      changed = true;
    }
    for (const c of this.customers) if (!c.dealer && now >= c.next && ![...this.orders.values()].some((o) => o.cid === c.id) && this.order(c, now)) changed = true;
    if (this.empire(now)) changed = true;
    for (const [id, m] of this.met) if (now >= m.until) this.met.delete(id);
    const life = this.api.mod<LifeModule>("life");
    for (const o of this.orders.values()) {
      if (o.npc || !life) continue;
      let near = false;
      for (const p of this.api.players()) if (p.connected && !p.realm && Math.hypot(p.x - o.x, p.z - o.z) < SHOW_R) near = true;
      const c = near ? this.customers.find((x) => x.id === o.cid) : undefined;
      // a fast reorder: the same person can't still be wandering off from the last deal
      const was = c && this.left.get(c.id), npcs = this.api.mod<NpcsModule>("npcs");
      if (c && was !== undefined) { this.left.delete(c.id); if (npcs?.get(was)?.mood === "walk") { npcs.remove(was); life.ambient.delete(was); } }
      const n = c && life.person(o.x, o.z, 0, { ambient: false, seed: c.seed });
      if (!n) continue;
      n.mood = "busy"; n.anim = "phone"; n.until = Infinity;
      if (c.look) { n.look = { ...c.look }; n.name = c.name; }
      o.npc = n.id;
      changed = true;
    }
    if (changed) this.api.sendState();
  }

  private order(c: Customer, now: number): boolean {
    const p = this.contactOf(c);
    if (!p || districtOf(p.x, p.z) === "desert") return false; // out in the desert: city customers wait till you're back (Q4 #14)
    const rng = () => this.api.rng(), spots = MEET.filter((s) => s.district === c.district), list = spots.length ? spots : MEET.length ? MEET : PLACES;
    const at = list[Math.floor(rng() * list.length)];
    const o: Order = {
      id: "o" + this.nextId++, cid: c.id, name: c.name, place: at.name, qty: c.sampled ? 1 + Math.floor(rng() * (1 + 2 * c.loyalty)) : 1,
      x: at.door.x + Math.cos(at.ry) * 1.6, z: at.door.z - Math.sin(at.ry) * 1.6, want: c.likes[Math.floor(rng() * c.likes.length)], sample: !c.sampled, until: now + ORDER_TTL,
    };
    this.orders.set(o.id, o);
    const clock = this.api.mod<ClockModule>("clock"), hour = clock ? hourText(timeOfDay(clock.clock, now + ORDER_TTL / 2).hour) : "soon";
    this.text(p.id, c.name, o.sample
      ? `hey, heard you brew fizzy potions?? can I try one free? meet me at ${at.name}, ${hour}`
      : `got any of that ${EFFECTS[o.want].name.toLowerCase()} stuff? need ${o.qty}. meet me at ${at.name}, ${hour}`);
    return true;
  }

  /** The customer leaves (back into the street crowd, who wander off and despawn far from everyone). */
  /** customer id -> the NPC that walked off after their last order (removed if they reorder before despawning). */
  private left = new Map<string, string>();
  private close(o: Order) {
    this.orders.delete(o.id);
    const n = o.npc ? this.api.mod<NpcsModule>("npcs")?.get(o.npc) : undefined;
    if (!n) return;
    n.mood = "walk"; n.anim = "walk"; n.until = this.api.now() + 8000; n.hx = Math.sin(n.ry); n.hz = Math.cos(n.ry);
    this.api.mod<LifeModule>("life")?.ambient.add(n.id);
    this.left.set(o.cid, n.id);
  }

  private sour(c: Customer, now: number) {
    c.loyalty = Math.max(0, c.loyalty - LOYALTY.sour);
    c.next = now + orderGap(c.loyalty);
  }

  private reply(p: Player, o: Order, outcome: Extract<PotionsServerMsg, { t: "potion_reply" }>["outcome"], price: number, text: string) {
    this.api.send(p.id, { t: "potion_reply", order: o.id, outcome, price, text });
  }

  private deal(p: Player, oid: unknown, price: unknown) {
    const o = typeof oid === "string" ? this.orders.get(oid) : undefined, c = o && this.customers.find((x) => x.id === o.cid);
    if (!o || !c) return this.api.error(p.id, "That order is gone");
    if (Math.hypot(p.x - o.x, p.z - o.z) > DEAL_R) return this.api.error(p.id, `Meet ${c.name} at ${o.place}`);
    const s = this.inv().inHand(p.id);
    if (s?.id !== "potion" || !s.data) return this.api.error(p.id, "Hold the potion you're selling");
    const effects = Array.isArray(s.data.effects) ? (s.data.effects as unknown[]).filter(isEffect) : [], value = num(s.data.value) ? s.data.value : 0;
    const now = this.api.now();
    if (o.sample) {
      this.inv().takeHand(p.id, 1);
      if (likesSample(c, effects)) {
        Object.assign(c, { sampled: true, loyalty: LOYALTY.sample, contact: p.id, next: now + orderGap(LOYALTY.sample) });
        this.sampled(p);
        this.reply(p, o, "sample", 0, `ooh, ${effectNames(effects).toLowerCase()}! I'll text you when I want more`);
      } else {
        c.next = now + ORDER_MS / 2;
        this.reply(p, o, "meh", 0, `meh. got anything with ${EFFECTS[c.likes[0]].name.toLowerCase()} in it?`);
      }
      this.close(o);
      return this.api.sendState();
    }
    if (s.n < o.qty) return this.api.error(p.id, `${c.name} wants ${o.qty}: hold a stack that big`);
    if (!num(price) || price < 0) return;
    const r = respond(c, Math.round(price), o.qty, value, effects, o.counter !== undefined, Number.isInteger(s.data.q) ? (s.data.q as number) : undefined);
    if (r.kind === "counter") {
      o.counter = r.price;
      this.reply(p, o, "counter", r.price, `too rich for me. $${r.price}?`);
      return this.api.sendState();
    }
    if (r.kind === "refuse") {
      this.sour(c, now);
      this.reply(p, o, "refuse", 0, "no way. I'm out");
    } else this.settle(p, o, c, Math.round(price), effects, now);
    this.close(o);
    this.api.sendState();
  }

  /** A sale: bottles out of the seller's hand, cash into their own wallet, the customer warms up (and may refer a pal). */
  settle(p: Player, o: Order, c: Customer, price: number, effects: EffectId[], now: number) {
    this.inv().takeHand(p.id, o.qty);
    this.api.give(p.id, price, "potion sale");
    this.sold(p, price, false);
    c.loyalty = Math.min(1, c.loyalty + LOYALTY.deal + LOYALTY.perLike * matches(c, effects));
    c.deals++;
    c.contact = p.id;
    c.next = now + orderGap(c.loyalty);
    this.reply(p, o, "accept", price, "pleasure doing business");
    if (c.loyalty >= REFER_AT && this.customers.length < MAX_CUSTOMERS && this.api.rng() < REFER_CHANCE) {
      const d = this.open().find((x) => this.customers.filter((y) => y.district === x).length < PER_DISTRICT) ?? c.district;
      const f = this.addCustomer(d, p.id, now + 30_000);
      this.text(p.id, c.name, `told my pal ${f.name} about your stuff. they'll text you`);
    }
  }

  // ---------------------------------------------------------------- street selling (EMP1)

  /** Offer the potion in p's hand to stranger `npc`: they buy, haggle, refuse, call you weird or (cops near) threaten
   *  to call them. A buyer drinks it on the spot (everyone sees the effect); a happy one becomes a regular. */
  private offer(p: Player, m: Extract<ClientMsg, { t: "potion_offer" }>) {
    const now = this.api.now(), npcs = this.api.mod<NpcsModule>("npcs");
    if (now - (this.offerAt.get(p.id) ?? -Infinity) < 800) return;
    this.offerAt.set(p.id, now);
    const n = typeof m.npc === "string" ? npcs?.get(m.npc) : undefined;
    if (!n || (n.kind !== "ped" && n.kind !== "customer") || !["walk", "idle", "busy", "film"].includes(n.mood) || n.y) return this.api.error(p.id, "They're not up for a chat");
    if (Math.hypot(n.x - p.x, n.z - p.z) > TALK_RANGE + 0.5) return this.api.error(p.id, `Get closer to ${n.name}`);
    if ([...this.orders.values()].some((o) => o.npc === n.id)) return this.api.error(p.id, `${n.name} has an order: deal with them`);
    if (this.dealers.some((d) => d.npc === n.id)) return this.api.error(p.id, `${n.name} works for you`);
    const s = this.inv().inHand(p.id);
    if (s?.id !== "potion" || !s.data) return this.api.error(p.id, "Hold the potion you're offering");
    const effects = Array.isArray(s.data.effects) ? (s.data.effects as unknown[]).filter(isEffect) : [], value = num(s.data.value) ? s.data.value : 0;
    const sample = m.sample === true, price = sample ? 0 : num(m.price) ? clamp(Math.round(m.price), 0, 100_000) : -1;
    if (price < 0) return;
    const met = this.met.get(n.id);
    if (met && !met.countered) return this.street(p, n.id, "refuse", 0, "I already said. Leave me be!");
    // ROB1: people you robbed or knocked out don't buy from you
    if (n.mem?.[p.id] === "robbed" || n.mem?.[p.id] === "hurt") return this.street(p, n.id, "refuse", 0, "From YOU? After what you did? Get lost!");
    let cops = false, cop = "a cop";
    for (const c of npcs!.all()) if ((c.kind === "cop" || c.kind === "army") && c.mood !== "dead" && c.mood !== "ko" && Math.hypot(c.x - n.x, c.z - n.z) < COP_NEAR) { cops = true; cop = c.name || cop; }
    const q = Number.isInteger(s.data.q) ? (s.data.q as number) : 1; // a better batch fetches more on the street too
    const who = n.person ?? { temper: n.brave ? "brave" : "chill", cash: 40 }, rich = (1 + 0.1 * Math.max(0, DISTRICTS.indexOf(districtOf(n.x, n.z)))) * (1 + 0.08 * (q - 1));
    const strength = potionStrength(q, effects);
    const r = streetReply(who, { price, value, sample, effects: effects.length, rich, strength }, cops, !!met?.countered, () => this.api.rng());
    if (!n.y) n.ry = Math.atan2(p.x - n.x, p.z - n.z); // they turn to you
    if (r.kind === "haggle") {
      this.met.set(n.id, { until: now + STREET_NO_MS, countered: true });
      n.mood = "busy"; n.anim = "chat"; n.until = now + 8000;
      return this.street(p, n.id, "haggle", r.price!, `${this.pick(STREET_LINES.haggle)} $${r.price}?`);
    }
    this.met.set(n.id, { until: now + STREET_NO_MS, countered: false });
    if (r.kind !== "buy" && r.kind !== "sample") {
      if (r.kind === "cops") {
        n.mood = "busy"; n.anim = "phone"; n.until = now + 6000;
        this.api.mod<WantedModule>("wanted")?.alarm({ kind: "fizz", x: p.x, z: p.z, by: p.id });
      } else if (r.kind === "weird" || r.strong) { n.mood = "busy"; n.anim = "handsUp"; n.until = now + 2500; }
      return this.street(p, n.id, r.kind, 0, r.cop ? this.pick(COP_SHY_LINES).replace("{cop}", cop) : this.pick(r.strong ? TOO_STRONG_LINES : STREET_LINES[r.kind]));
    }
    // a deal: one bottle out of the hand, the cash in, and they drink it right here
    this.inv().takeHand(p.id, 1);
    if (price) {
      this.api.give(p.id, price, "potion sale");
      if (n.person) n.person.cash = Math.max(0, n.person.cash - price);
    }
    n.mood = "busy"; n.anim = "idle"; n.until = now + DRINK_MS;
    this.api.send(null, { t: "act", id: n.id, kind: "drink" });
    this.sips.push({ npc: n.id, at: now + SIP_MS, fx: effects, s: strength });
    this.street(p, n.id, r.kind, price, this.pick(STREET_LINES[r.kind]));
    if (price) this.sold(p, price, true); else this.sampled(p);
    this.befriend(p, n, effects);
    this.api.sendState();
  }

  private pick<T>(a: readonly T[]): T { return a[Math.floor(this.api.rng() * a.length)]; }

  /** Tell the seller and say it out loud (speech bubble for everyone). */
  private street(p: Player, npc: string, outcome: StreetOutcome, price: number, text: string) {
    this.api.send(p.id, { t: "potion_street", npc, outcome, price, text });
    this.api.mod<NpcsModule>("npcs")?.say(npc, text);
  }

  /** The drink kicks in: everyone sees the effect on them, they say so, then the giggles. */
  private drinkUp(now: number) {
    const npcs = this.api.mod<NpcsModule>("npcs");
    for (let i = this.sips.length - 1; i >= 0; i--) {
      const s = this.sips[i];
      if (now < s.at) continue;
      this.sips.splice(i, 1);
      const n = npcs?.get(s.npc);
      if (!n || n.mood !== "busy") continue; // scared off mid-sip
      if (s.food) { this.snackRun(n, now); continue; }
      if (s.fx.length) {
        const ms = Math.max(NPC_FX_MS, FX_MS[s.s]); // EMP2: bigger reactions and longer for stronger bottles
        this.live.set(n.id, { fx: s.fx, s: s.s, until: now + ms });
        this.api.send(null, { t: "potion_fx", id: n.id, fx: s.fx, ms, s: s.s });
        if (sideEffects(s.s, s.fx).includes("munchies")) this.sips.push({ npc: n.id, at: now + DRINK_MS - SIP_MS - 400, fx: [], s: s.s, food: true });
      }
      n.anim = s.s >= 5 ? "aimMelee" : s.fx.includes("grumpy") || s.fx.includes("sneezy") ? "sad" : "cheer";
      npcs!.say(n.id, !s.fx.length ? "...tastes like pond water." : this.pick(s.s >= 5 ? BRUTE_LINES : s.s >= 3 ? STRONG_LINES : DRANK_LINES));
    }
  }

  /** EMP2 Snack Goblin: a street drinker heads for the nearest diner or corner shop (walks up and stares at it). */
  private snackRun(n: Npc, now: number) {
    let best: (typeof PLACES)[number] | null = null, bd = 150;
    for (const pl of PLACES) {
      if (pl.kind !== "diner" && pl.kind !== "convenience") continue;
      const d = Math.hypot(pl.door.x - n.x, pl.door.z - n.z);
      if (d < bd) { bd = d; best = pl; }
    }
    this.api.mod<NpcsModule>("npcs")?.say(n.id, best ? `Need... snacks... ${best.name}!` : "Need... snacks... NOW.");
    if (!best) return;
    Object.assign(n, { mood: "film", gawk: true, anim: "walk", fromX: best.door.x, fromZ: best.door.z, until: now + 25_000 }); // film + gawk walks over and looks
  }

  /** A stranger who liked it saves your number (if their district is open to the crew's rank). */
  private befriend(p: Player, n: Npc, effects: EffectId[]) {
    const d = districtOf(n.x, n.z), open = DISTRICTS.slice(0, RANKS[rankOf(this.rep)].districts);
    if (this.customers.length >= MAX_CUSTOMERS || this.customers.some((c) => c.npc === n.id)) return;
    const c = this.addCustomer(DISTRICTS.includes(d) ? d : DISTRICTS[0] ?? "oldtown", p.id, 0, n);
    if (!likesSample(c, effects) && effects.length < 2 && this.api.rng() < 0.5) { this.customers.pop(); return; } // meh: a one-off
    if (!open.includes(c.district)) {
      this.customers.pop();
      return this.text(p.id, n.name, "nice stuff. I'd buy more but nobody round here knows your crew yet");
    }
    Object.assign(c, { sampled: true, loyalty: LOYALTY.sample, next: this.api.now() + orderGap(LOYALTY.sample) });
    this.text(p.id, n.name, `hey it's ${n.name}, the one you met on the street. that was great. text you when I want more!`);
    this.emit({ ev: "customer", by: p.id, name: n.name });
  }

  // ---------------------------------------------------------------- the empire: dealers and the lab helper (EMP1)

  /** Districts the crew's rank has opened for regulars. */
  open(): string[] { return DISTRICTS.slice(0, RANKS[rankOf(this.rep)].districts); }

  private dealer(p: Player, m: Extract<ClientMsg, { t: "potion_dealer" }>) {
    const now = this.api.now(), d = typeof m.dealer === "string" ? this.dealers.find((x) => x.id === m.dealer) : undefined;
    switch (m.action) {
      case "hire": {
        const R = RANKS[rankOf(this.rep)];
        if (this.dealers.length >= R.dealers) return this.api.error(p.id, R.dealers ? "No more dealer slots at this rank" : `Dealers trust a ${RANKS.find((r) => r.dealers)!.name} or better`);
        const fee = DEALER.hire[this.dealers.length] ?? DEALER.hire[DEALER.hire.length - 1];
        // the open district with the most regulars nobody serves yet
        const open = this.open(), free = (x: string) => this.customers.filter((c) => c.sampled && !c.dealer && c.district === x).length;
        const district = [...open].sort((a, b) => free(b) - free(a))[0] ?? DISTRICTS[0] ?? "oldtown";
        const spots = MEET.filter((s) => s.district === district), at = spots.length ? spots[Math.floor(this.api.rng() * spots.length)] : MEET[0] ?? PLACES[0];
        if (!this.api.take(p.id, fee, "hired a dealer")) return this.api.error(p.id, `A dealer wants $${fee} up front`);
        const seed = Math.floor(this.api.rng() * 2 ** 31);
        const nd: Dealer = { id: "d" + this.nextId++, name: citizen(seed, district as District).name, seed, district, place: at.name, x: at.door.x + Math.cos(at.ry) * 2.6, z: at.door.z - Math.sin(at.ry) * 2.6, stock: [], cash: 0, sold: 0, jail: 0, next: now + DEALER.everyMs, dry: false };
        this.dealers.push(nd);
        for (const c of this.customers) if (c.sampled && !c.dealer && c.district === district && this.served(nd.id) < DEALER.max) c.dealer = nd.id;
        this.api.send(null, { t: "feed", text: `${p.name} hired ${nd.name} to deal at ${nd.place}. Hand them potions in person; they keep ${DEALER.cut * 100}%.`, kind: "big" });
        this.emit({ ev: "dealer", by: p.id, name: nd.name });
        break;
      }
      case "fire": {
        if (!d) return;
        this.dealers = this.dealers.filter((x) => x !== d);
        for (const c of this.customers) if (c.dealer === d.id) delete c.dealer;
        if (d.npc) this.api.mod<NpcsModule>("npcs")?.remove(d.npc);
        this.api.send(null, { t: "feed", text: `${p.name} let ${d.name} go${d.stock.length || d.cash ? " (they kept what they had)" : ""}`, kind: "info" });
        break;
      }
      case "assign": {
        const c = this.customers.find((x) => x.id === m.customer && x.sampled);
        if (!c) return;
        if (!d) { delete c.dealer; break; }
        if (this.served(d.id) >= DEALER.max) return this.api.error(p.id, `${d.name} already serves ${DEALER.max}`);
        c.dealer = d.id;
        break;
      }
      case "stock": case "collect": {
        if (!d) return;
        if (Math.hypot(p.x - d.x, p.z - d.z) > DEAL_R) return this.api.error(p.id, `Meet ${d.name} at ${d.place}`);
        if (now < d.jail) return this.api.error(p.id, `${d.name} is in jail`);
        if (m.action === "collect") {
          if (!d.cash) return this.api.error(p.id, `${d.name} has nothing for you yet`);
          this.api.give(p.id, d.cash, "dealer takings");
          this.api.send(p.id, { t: "feed", text: `${d.name} hands you $${d.cash} (after their cut)`, kind: "win" });
          d.cash = 0;
          break;
        }
        const s = this.inv().inHand(p.id);
        if (s?.id !== "potion" || !s.data || !Array.isArray(s.data.effects)) return this.api.error(p.id, "Hold the potions you're handing over");
        const data: PotionData = { name: String(s.data.name), base: isBase(s.data.base) ? s.data.base : "fizz", effects: (s.data.effects as unknown[]).filter(isEffect), value: num(s.data.value) ? s.data.value : 0, ...(Number.isInteger(s.data.q) ? { q: s.data.q as number } : {}) };
        const left = stockUp(d.stock, data, s.n, DEALER.stockMax), given = s.n - left;
        if (!given) return this.api.error(p.id, `${d.name} can't carry more than ${DEALER.stockMax}`);
        this.inv().takeHand(p.id, given);
        d.dry = false;
        this.api.send(p.id, { t: "feed", text: `${d.name} takes ${given} ${data.name}`, kind: "info" });
        break;
      }
      default: return;
    }
    this.api.sendState();
  }

  private served(id: string) { return this.customers.filter((c) => c.dealer === id).length; }

  private helping(p: Player, m: Extract<ClientMsg, { t: "potion_helper" }>) {
    const h = this.helper;
    switch (m.action) {
      case "hire": {
        if (h) return;
        if (!RANKS[rankOf(this.rep)].helper) return this.api.error(p.id, `A lab helper works for a ${RANKS.find((r) => r.helper)!.name} or better`);
        if (!this.api.take(p.id, HELPER.hire, "hired a lab helper")) return this.api.error(p.id, `A lab helper costs $${HELPER.hire}`);
        this.helper = { recipe: this.recipes[0]?.name ?? null, float: 0, shelf: [], next: this.api.now() + HELPER.everyMs, broke: false };
        this.api.send(null, { t: "feed", text: `${p.name} hired a lab helper. Give them supply money in the phone; collect bottles at any brew station.`, kind: "big" });
        this.emit({ ev: "helper", by: p.id });
        break;
      }
      case "fund": {
        const n = Number.isInteger(m.amount) ? (m.amount as number) : 0;
        if (!h || n < 1 || n > 10_000) return;
        if (!this.api.take(p.id, n, "lab supplies")) return this.api.error(p.id, `That's $${n}`);
        h.float += n; h.broke = false;
        break;
      }
      case "recipe": {
        if (!h || !this.recipes.some((r) => r.name === m.name)) return;
        h.recipe = m.name!;
        break;
      }
      case "take": {
        if (!h || !this.station(p)) return;
        for (const s of h.shelf) s.n = this.inv().add(p.id, "potion", s.n, s.data);
        h.shelf = h.shelf.filter((s) => s.n > 0);
        if (h.shelf.length) this.api.error(p.id, "Your backpack is full: the rest stays on the shelf");
        break;
      }
      default: return;
    }
    this.api.sendState();
  }

  /** Dealers sell to their regulars on a timer (and sometimes get arrested); the helper brews. true = state changed. */
  private empire(now: number): boolean {
    let changed = false;
    const npcs = this.api.mod<NpcsModule>("npcs"), life = this.api.mod<LifeModule>("life"), clock = this.api.mod<ClockModule>("clock");
    const hour = clock ? timeOfDay(clock.clock, now).hour : 12, night = hour >= 21 || hour < 5;
    for (const d of this.dealers) {
      // stand at their corner when someone's near (the order NPCs' rule), gone while in jail
      const n = d.npc ? npcs?.get(d.npc) : undefined;
      if (d.npc && !n) d.npc = undefined;
      if (!d.npc && now >= d.jail && life) {
        let near = false;
        for (const p of this.api.players()) if (p.connected && !p.realm && Math.hypot(p.x - d.x, p.z - d.z) < SHOW_R) near = true;
        const nn = near ? life.person(d.x, d.z, 0, { ambient: false, seed: d.seed }) : null;
        if (nn) { nn.mood = "busy"; nn.anim = "idle"; nn.until = Infinity; nn.name = d.name; d.npc = nn.id; }
      }
      if (now < d.next || now < d.jail) continue;
      d.next = now + DEALER.everyMs;
      const c = this.customers.find((x) => x.dealer === d.id && now >= x.next);
      if (!c) continue;
      const i = dealerPick(c, d.stock);
      if (i < 0) {
        if (!d.dry) { d.dry = true; this.api.send(null, { t: "potion_text", from: d.name, text: `out of stock. ${c.name} wants some. bring me potions at ${d.place}` }); }
        continue;
      }
      const s = d.stock[i], sale = dealerSale(c, s);
      s.n -= sale.qty;
      d.stock = d.stock.filter((x) => x.n > 0);
      const take = Math.round(sale.price * (1 - DEALER.cut));
      d.cash += take; d.sold += sale.qty;
      c.loyalty = Math.min(1, c.loyalty + LOYALTY.deal + LOYALTY.perLike * matches(c, s.data.effects));
      c.deals++; c.next = now + orderGap(c.loyalty);
      this.stats.sales++;
      this.addRep(repFor(sale.price));
      this.emit({ ev: "sale", by: d.id, cash: take, street: false, first: this.stats.sales === 1 });
      changed = true;
      if (this.api.rng() < (night ? DEALER.nightRisk : DEALER.risk)) { // busted: the stock and half the takings go
        d.jail = now + DEALER.jailMs; d.stock = []; d.cash = Math.floor(d.cash / 2);
        if (d.npc) { npcs?.say(d.npc, "Aw, man. The cops!"); npcs?.remove(d.npc); d.npc = undefined; }
        this.api.send(null, { t: "feed", text: `${d.name} got arrested at ${d.place}! The cops took their potions. Out in ${Math.round(DEALER.jailMs / 60_000)} min.`, kind: "danger" });
      }
    }
    const h = this.helper, r = h?.recipe ? this.recipes.find((x) => x.name === h.recipe) : undefined;
    if (h && r && now >= h.next) {
      h.next = now + HELPER.everyMs;
      const cost = helperCost(r.base, r.mix);
      if (h.float < cost) {
        if (!h.broke) { h.broke = true; this.api.send(null, { t: "potion_text", from: "Lab helper", text: `out of supply money. ${r.name} costs $${cost} a batch. top me up in the phone` }); }
      } else {
        const effects = brewEffects(r.base, r.mix), data: PotionData = { name: r.name, base: r.base, effects, value: fairPrice(r.base, effects), q: HELPER.q };
        const made = BATCH[this.cauldron] - stockUp(h.shelf, data, BATCH[this.cauldron], HELPER.shelfMax);
        if (made) { h.float -= cost; this.stats.brews++; this.api.send(null, { t: "feed", text: `Lab helper brewed ${made} ${r.name} (pick them up at any brew station)`, kind: "info" }); }
      }
      changed = true;
    }
    return changed;
  }

  // ---------------------------------------------------------------- rep and story events

  emit(e: PotionEvent) { this.hooks.onEvent(e); }

  /** Rep for the crew; a rank-up is news for everyone. */
  addRep(n: number) {
    const was = rankOf(this.rep);
    this.rep = Math.max(0, Math.round(this.rep + n));
    const now = rankOf(this.rep);
    if (now <= was) return;
    const R = RANKS[now];
    this.api.send(null, { t: "feed", text: `Crew rank up: ${R.name}! ${R.districts} district${R.districts > 1 ? "s" : ""} of regulars${R.dealers ? `, ${R.dealers} dealer${R.dealers > 1 ? "s" : ""}` : ""}${R.helper ? ", a lab helper" : ""}`, kind: "big" });
    this.emit({ ev: "rank", rank: now, name: R.name });
  }

  private sold(p: Player, cash: number, street: boolean) {
    this.stats.sales++;
    if (street) this.stats.street++;
    this.addRep(repFor(cash));
    this.emit({ ev: "sale", by: p.id, cash, street, first: this.stats.sales === 1 });
  }

  private sampled(p: Player) {
    this.stats.samples++;
    this.addRep(1);
    this.emit({ ev: "sample", by: p.id, first: this.stats.samples === 1 });
  }

  // ---------------------------------------------------------------- save

  saveRun() {
    return { customers: this.customers, recipes: this.recipes, cauldron: this.cauldron, nextId: this.nextId, rep: this.rep, stats: this.stats, dealers: this.dealers.map(({ npc: _n, ...d }) => d), helper: this.helper };
  }

  /** Untrusted: keeps only well-formed customers / recipes. */
  restoreRun(data: unknown) {
    const d = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    if (Number.isInteger(d.cauldron)) this.cauldron = clamp(d.cauldron as number, 0, BATCH.length - 1);
    if (Number.isInteger(d.nextId)) this.nextId = clamp(d.nextId as number, 1, 1e9);
    if (num(d.rep)) this.rep = clamp(Math.round(d.rep), 0, 1e7);
    const st = d.stats && typeof d.stats === "object" ? (d.stats as Record<string, unknown>) : {};
    for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[]) if (Number.isInteger(st[k])) this.stats[k] = clamp(st[k] as number, 0, 1e9);
    if (Array.isArray(d.recipes)) this.recipes = d.recipes.filter((r): r is Recipe => !!r && isBase(r.base) && typeof r.name === "string" && strip(r.name, 24) === r.name && Array.isArray(r.mix) && r.mix.length <= MAX_MIX && r.mix.every(isMixin))
      .slice(0, BOOK_MAX).map((r) => ({ name: r.name, base: r.base, mix: [...r.mix], effects: brewEffects(r.base, r.mix), ...(strip(r.by, 24) ? { by: strip(r.by, 24)! } : {}) }));
    const stack = (s: unknown): Stack | null => {
      const o = s && typeof s === "object" ? (s as Record<string, unknown>) : {}, x = o.data && typeof o.data === "object" ? (o.data as Record<string, unknown>) : null;
      if (!x || !isBase(x.base) || !Array.isArray(x.effects) || !num(x.value) || !Number.isInteger(o.n) || (o.n as number) < 1) return null;
      return { data: { name: strip(x.name, 24) ?? "Potion", base: x.base, effects: x.effects.filter(isEffect), value: clamp(x.value, 0, 1e5), ...(Number.isInteger(x.q) ? { q: clamp(x.q as number, 0, 4) } : {}) }, n: clamp(o.n as number, 1, 999) };
    };
    const stacks = (a: unknown) => (Array.isArray(a) ? a.map(stack).filter((s): s is Stack => !!s).slice(0, 20) : []);
    if (Array.isArray(d.dealers)) this.dealers = d.dealers.slice(0, DEALER.hire.length).flatMap((x): Dealer[] => {
      if (!x || typeof x !== "object" || typeof x.id !== "string" || !Number.isInteger(x.seed) || typeof x.district !== "string" || !num(x.x) || !num(x.z)) return [];
      return [{ id: x.id, seed: x.seed, district: x.district, name: citizen(x.seed, x.district as District).name, place: strip(x.place, 40) ?? "the corner", x: x.x, z: x.z, stock: stacks(x.stock), cash: num(x.cash) ? clamp(Math.round(x.cash), 0, 1e7) : 0, sold: Number.isInteger(x.sold) ? x.sold : 0, jail: 0, next: 0, dry: false }];
    });
    const h = d.helper && typeof d.helper === "object" ? (d.helper as Record<string, unknown>) : null;
    if (h) this.helper = { recipe: typeof h.recipe === "string" && this.recipes.some((r) => r.name === h.recipe) ? h.recipe : null, float: num(h.float) ? clamp(Math.round(h.float), 0, 1e7) : 0, shelf: stacks(h.shelf), next: 0, broke: false };
    if (!Array.isArray(d.customers)) return;
    this.customers.length = 0;
    for (const c of d.customers.slice(0, MAX_CUSTOMERS)) {
      if (!c || typeof c !== "object" || typeof c.id !== "string" || !Number.isInteger(c.seed) || typeof c.district !== "string" || !Array.isArray(c.likes) || !c.likes.every(isEffect)) continue;
      this.customers.push({
        id: c.id, seed: c.seed, name: (validLook(c.look) && strip(c.name, 24)) || citizen(c.seed, c.district as District).name, district: c.district,
        ...(validLook(c.look) ? { look: validLook(c.look)! } : {}), likes: c.likes.slice(0, 2), budget: num(c.budget) ? clamp(c.budget, 5, 1000) : 50,
        loyalty: num(c.loyalty) ? clamp(c.loyalty, 0, 1) : 0, ...(Number.isInteger(c.std) ? { std: clamp(c.std, 0, 2) } : {}), ...(this.dealers.some((x) => x.id === c.dealer) ? { dealer: c.dealer } : {}), sampled: c.sampled === true, deals: Number.isInteger(c.deals) ? c.deals : 0, next: 0, contact: "",
      });
    }
  }
}
