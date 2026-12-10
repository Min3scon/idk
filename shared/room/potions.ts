// The potion hustle (ticket P1): brew bootleg fizzy potions at the Rover's brew station, customers text you
// (phone Messages), meet them at a shop door and deal hand to hand (the potion in your hand). Schedule 1's loop,
// goofy and school-safe (shared/potions.ts holds the rules). Co-op: customers, recipes and the cauldron belong to
// the crew; cash goes to whoever brews / sells. Dealers (later) would call settle() for their customers.

import type { ClientMsg } from "../protocol";
import { ITEMS, type ItemId, type ItemStack } from "../items";
import { PLACES, type District } from "../town";
import { BREW_R, RV_BREW } from "../rv";
import {
  BASES, BATCH, CAULDRON_COST, EFFECTS, LOYALTY, MAX_MIX, ORDER_MS, ORDER_TTL, REFER_AT, REFER_CHANCE, brewEffects, effectNames,
  cleanPotionName, fairPrice, hourText, isBase, isEffect, isMixin, likesSample, matches, orderGap, respond, supplyPrice,
  COP_NEAR, DRANK_LINES, RANKS, STREET_LINES, rankOf, repFor, streetReply, BOTTLES, FANCY_COST, FANCY_PCT, QUALITY, autoName, brewQuality, recipeKey, stars,
  type BaseId, type Customer, type EffectId, type PotionData, type StreetOutcome,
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
  | { t: "potion_deal"; order: string; price: number }
  /** EMP1: offer the potion in hand to a stranger on the street (sample = free). */
  | { t: "potion_offer"; npc: string; price: number; sample: boolean };
export type PotionsServerMsg =
  | { t: "potion_text"; from: string; text: string }
  /** Someone drank a potion: everyone plays its effects on them for ms. */
  | { t: "potion_fx"; id: string; fx: EffectId[]; ms: number }
  | { t: "potion_reply"; order: string; outcome: "accept" | "counter" | "refuse" | "sample" | "meh"; price: number; text: string }
  /** EMP1: a stranger's answer to potion_offer (to the seller; the line is also said out loud for everyone). */
  | { t: "potion_street"; npc: string; outcome: StreetOutcome; price: number; text: string };

/** A crew recipe: effects and who found it first (EMP1: the shared recipe book). */
export interface Recipe { name: string; base: BaseId; mix: ItemId[]; effects?: EffectId[]; by?: string }
/** The crew's recipe book holds this many. */
export const BOOK_MAX = 30;
/** Rep for discovering a new recipe. */
export const NEW_RECIPE_REP = 10;
export interface Order { id: string; cid: string; name: string; place: string; x: number; z: number; qty: number; want: EffectId; sample: boolean; until: number; npc?: string; counter?: number }
export interface PotionsPublic { orders: Order[]; recipes: Recipe[]; cauldron: number; customers: number; /** EMP1: crew reputation (rank = rankOf(rep)). */ rep: number }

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
  | { ev: "rank"; rank: number; name: string };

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
  /** Bottles being drunk: the effect starts a beat after the drink anim. */
  private sips: { npc: string; at: number; fx: EffectId[] }[] = [];
  private offerAt = new Map<string, number>();

  init(api: RoomApi) {
    this.api = api;
    const inv = this.inv();
    if (inv) inv.uses.potion = (p, s) => this.drink(p, s);
  }

  private inv() { return this.api.mod<InventoryModule>("inventory"); }

  state(): { potions: PotionsPublic } {
    return { potions: { orders: [...this.orders.values()], recipes: this.recipes, cauldron: this.cauldron, customers: this.customers.length, rep: this.rep } };
  }

  handle(p: Player, m: ClientMsg): boolean {
    switch (m.t) {
      case "potion_brew": this.brew(p, m); return true;
      case "potion_buy": this.buy(p, m.item, m.n); return true;
      case "potion_upgrade": this.upgrade(p); return true;
      case "potion_deal": this.deal(p, m.order, m.price); return true;
      case "potion_offer": this.offer(p, m); return true;
    }
    return false;
  }

  private atStation(p: Player) { return this.station(p) !== null; }
  /** Where p can brew: "rover", or the lab gear kinds of the crew home they're in (H1's brewing corner or, H2,
   *  any lab piece; [] = just the corner); null = nowhere (with an error). */
  private station(p: Player): "rover" | string[] | null {
    if (Math.hypot(p.x - RV_BREW.x, p.z - RV_BREW.z) <= BREW_R) return "rover";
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
    if (at === "rover" && this.api.rng() < ROVER_HEAT) {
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
    this.api.send(p.id, { t: "feed", text: `You drink the ${typeof s.data?.name === "string" ? s.data.name : "potion"}: ${fx.length ? effectNames(fx) : "nothing happens"}!`, kind: "info" });
    if (fx.length) this.api.send(null, { t: "potion_fx", id: p.id, fx, ms: 20_000 });
    if (fx.length) this.api.mod<LifeModule>("life")?.tipsy.set(p.id, this.api.now() + 20_000); // people notice (talk lines)
    return true;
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
    let changed = false;
    for (const o of this.orders.values()) {
      if (now < o.until) continue;
      const c = this.customers.find((x) => x.id === o.cid);
      if (c) { this.sour(c, now); const p = this.contactOf(c); if (p) this.text(p.id, c.name, "nvm, you never showed. maybe next time"); }
      this.close(o);
      changed = true;
    }
    for (const c of this.customers) if (now >= c.next && ![...this.orders.values()].some((o) => o.cid === c.id) && this.order(c, now)) changed = true;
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
    if (!p) return false;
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
      const d = DISTRICTS.find((x) => this.customers.filter((y) => y.district === x).length < PER_DISTRICT) ?? c.district;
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
    const s = this.inv().inHand(p.id);
    if (s?.id !== "potion" || !s.data) return this.api.error(p.id, "Hold the potion you're offering");
    const effects = Array.isArray(s.data.effects) ? (s.data.effects as unknown[]).filter(isEffect) : [], value = num(s.data.value) ? s.data.value : 0;
    const sample = m.sample === true, price = sample ? 0 : num(m.price) ? clamp(Math.round(m.price), 0, 100_000) : -1;
    if (price < 0) return;
    const met = this.met.get(n.id);
    if (met && !met.countered) return this.street(p, n.id, "refuse", 0, "I already said. Leave me be!");
    let cops = false;
    for (const c of npcs!.all()) if ((c.kind === "cop" || c.kind === "army") && c.mood !== "dead" && c.mood !== "ko" && Math.hypot(c.x - n.x, c.z - n.z) < COP_NEAR) cops = true;
    const q = Number.isInteger(s.data.q) ? (s.data.q as number) : 1; // a better batch fetches more on the street too
    const who = n.person ?? { temper: n.brave ? "brave" : "chill", cash: 40 }, rich = (1 + 0.1 * Math.max(0, DISTRICTS.indexOf(districtOf(n.x, n.z)))) * (1 + 0.08 * (q - 1));
    const r = streetReply(who, { price, value, sample, effects: effects.length, rich }, cops, !!met?.countered, () => this.api.rng());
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
      } else if (r.kind === "weird") { n.mood = "busy"; n.anim = "handsUp"; n.until = now + 2500; }
      return this.street(p, n.id, r.kind, 0, this.pick(STREET_LINES[r.kind]));
    }
    // a deal: one bottle out of the hand, the cash in, and they drink it right here
    this.inv().takeHand(p.id, 1);
    if (price) {
      this.api.give(p.id, price, "potion sale");
      if (n.person) n.person.cash = Math.max(0, n.person.cash - price);
    }
    n.mood = "busy"; n.anim = "idle"; n.until = now + DRINK_MS;
    this.api.send(null, { t: "act", id: n.id, kind: "drink" });
    this.sips.push({ npc: n.id, at: now + SIP_MS, fx: effects });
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
      if (s.fx.length) this.api.send(null, { t: "potion_fx", id: n.id, fx: s.fx, ms: NPC_FX_MS });
      n.anim = s.fx.includes("grumpy") || s.fx.includes("sneezy") ? "sad" : "cheer";
      npcs!.say(n.id, s.fx.length ? this.pick(DRANK_LINES) : "...tastes like pond water.");
    }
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
    return { customers: this.customers, recipes: this.recipes, cauldron: this.cauldron, nextId: this.nextId, rep: this.rep, stats: this.stats };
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
    if (!Array.isArray(d.customers)) return;
    this.customers.length = 0;
    for (const c of d.customers.slice(0, MAX_CUSTOMERS)) {
      if (!c || typeof c !== "object" || typeof c.id !== "string" || !Number.isInteger(c.seed) || typeof c.district !== "string" || !Array.isArray(c.likes) || !c.likes.every(isEffect)) continue;
      this.customers.push({
        id: c.id, seed: c.seed, name: (validLook(c.look) && strip(c.name, 24)) || citizen(c.seed, c.district as District).name, district: c.district,
        ...(validLook(c.look) ? { look: validLook(c.look)! } : {}), likes: c.likes.slice(0, 2), budget: num(c.budget) ? clamp(c.budget, 5, 1000) : 50,
        loyalty: num(c.loyalty) ? clamp(c.loyalty, 0, 1) : 0, ...(Number.isInteger(c.std) ? { std: clamp(c.std, 0, 2) } : {}), sampled: c.sampled === true, deals: Number.isInteger(c.deals) ? c.deals : 0, next: 0, contact: "",
      });
    }
  }
}
