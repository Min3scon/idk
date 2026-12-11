// Inventory (ticket I1): every player's hotbar (slots 0-7) and backpack (8-27), the one source of truth for what
// they carry, weapons and ammo included (combat.ts arms the gun in the selected slot and spends ammo items here).
// Host-authoritative: every inv_* message is checked at this trust boundary (slot ranges, stack sizes, what you
// own, give range). Dropped items lie in the snapshot's `pickups` beside economy's dropped cash; the `pickup`
// message for an item id is consumed here, cash ids fall through to economy. Saved per player key like money.
// Other tickets: add / remove / has / count (shops, selling loot: 14), loot (interiors), uses (potions: P1).

import type { ClientMsg } from "../protocol";
import { AMMO, BACKPACK, HOTBAR, ITEMS, type ItemId, type ItemKind, type ItemStack } from "../items";
import type { ContainerKind } from "../interiors";
import { START_MAGS, WEAPON, isWeapon } from "../combat/weapons";
import { quant, type Player, type RoomApi, type RoomModule, type SnapshotBuilder } from "./module";
import { GIVE_RANGE, PICKUP_RANGE, keyHash } from "./economy";
import type { CombatModule } from "./combat";
import type { PotionsModule } from "./potions";

export const SLOTS = HOTBAR + BACKPACK;
export type Slots = (ItemStack | null)[];
/** Dropped items stay this long. */
export const ITEM_PICKUP_MS = 5 * 60_000;
const MAX_PICKUPS = 200;
const PICKUP_VIEW = 120;
/** Health a bite or a sip gives back. */
export const FOOD_HP: Partial<Record<ItemId, number>> = { crisps: 15, soda: 20, grog: 25, burger: 40, pie: 60,
  // I2 shop food, on F1's scale: snacks and drinks 8-25, meals 30-50
  coffee: 12, donut: 20, hotdog: 35, fries: 20, pancakes: 50, hashbrown: 18, eggs: 35, milkshake: 22, milk: 12, lettuce: 8, energy: 15,
  root_beer: 18, nachos: 30, peanuts: 12, pizza: 40, taco: 35, waffle: 35, noodles: 45, juice: 20, bubble_tea: 20, protein: 25 };
/** These fill the backpack before the hotbar (the hotbar is for things you hold). */
const PACK_FIRST = new Set<ItemKind>(["ammo", "ingredient", "valuable", "key"]);
/** What a robbed container holds besides its cash: [item, how many, chance]. */
export const LOOT: Record<ContainerKind, [ItemId, number, number][]> = {
  drawer: [["watch", 1, 0.3], ["burger", 1, 0.2], ["soda", 1, 0.2], ["ammo_light", 12, 0.1]],
  register: [["soda", 1, 0.25]],
  safe: [["gold_bar", 1, 0.6], ["jewel", 2, 0.4], ["pistol", 1, 0.25]],
  jewels: [["jewel", 2, 0.9], ["watch", 1, 0.5]],
  locker: [["ammo_light", 24, 0.35], ["crowbar", 1, 0.25], ["ammo_shell", 6, 0.2], ["soda", 1, 0.3]],
};

export const isItem = (v: unknown): v is ItemId => typeof v === "string" && Object.hasOwn(ITEMS, v);
const same = (a: ItemStack, b: ItemStack) => a.id === b.id && JSON.stringify(a.data ?? null) === JSON.stringify(b.data ?? null);
const copy = (s: ItemStack, n: number): ItemStack => (s.data ? { id: s.id, n, data: structuredClone(s.data) } : { id: s.id, n });
const slotOk = (v: unknown, max = SLOTS): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < max;
/** n is optional; when given it must be a whole count the stack has. */
const countOk = (n: unknown, s: ItemStack) => n === undefined || (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= s.n);
export const itemName = (s: ItemStack) => (typeof s.data?.name === "string" ? s.data.name : ITEMS[s.id].name) + (s.n > 1 ? ` x${s.n}` : "");

// ---------------------------------------------------------------- pure slot rules

/** Puts a stack in: tops up matching stacks, then fills empty slots. Returns how many didn't fit. */
export function addTo(slots: Slots, s: ItemStack): number {
  const max = ITEMS[s.id].stack;
  let left = s.n;
  for (const x of slots) if (left > 0 && x && same(x, s) && x.n < max) { const k = Math.min(left, max - x.n); x.n += k; left -= k; }
  const order = [...slots.keys()];
  if (PACK_FIRST.has(ITEMS[s.id].kind)) order.push(...order.splice(0, HOTBAR));
  for (const i of order) if (left > 0 && !slots[i]) { const k = Math.min(left, max); slots[i] = copy(s, k); left -= k; }
  return left;
}

export const countIn = (slots: Slots, id: ItemId) => slots.reduce((n, x) => n + (x?.id === id ? x.n : 0), 0);

/** Takes up to n of an item, from the back of the backpack first. Returns how many it took. */
export function removeFrom(slots: Slots, id: ItemId, n: number): number {
  let got = 0;
  for (let i = slots.length - 1; i >= 0 && got < n; i--) {
    const x = slots[i];
    if (x?.id !== id) continue;
    const k = Math.min(n - got, x.n);
    x.n -= k;
    got += k;
    if (!x.n) slots[i] = null;
  }
  return got;
}

/** inv_move: onto the same item merges, onto an empty slot moves (n < all splits), onto another item swaps whole stacks. False = refused. */
export function moveIn(slots: Slots, from: unknown, to: unknown, n?: unknown): boolean {
  if (!slotOk(from) || !slotOk(to) || from === to) return false;
  const a = slots[from], b = slots[to];
  if (!a || !countOk(n, a)) return false;
  const k = (n as number | undefined) ?? a.n;
  if (b && same(a, b)) {
    const m = Math.min(k, ITEMS[a.id].stack - b.n);
    if (!m) return false;
    b.n += m;
    a.n -= m;
  } else if (!b) {
    slots[to] = copy(a, k);
    a.n -= k;
  } else if (k === a.n) {
    slots[from] = b;
    slots[to] = a;
    return true;
  } else return false;
  if (!a.n) slots[from] = null;
  return true;
}

/** Takes n (default all) out of one slot: the stack that came out, or null for a bad request. */
export function takeFrom(slots: Slots, slot: unknown, n?: unknown): ItemStack | null {
  const a = slotOk(slot) ? slots[slot] : null;
  if (!a || !countOk(n, a)) return null;
  const k = (n as number | undefined) ?? a.n;
  a.n -= k;
  if (!a.n) slots[slot as number] = null;
  return copy(a, k);
}

/** A stack out of an untrusted save, or null. */
export function cleanStack(v: unknown): ItemStack | null {
  const s = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  if (!s || !isItem(s.id) || !Number.isInteger(s.n) || (s.n as number) < 1) return null;
  const out: ItemStack = { id: s.id, n: Math.min(s.n as number, ITEMS[s.id].stack) };
  if (s.data && typeof s.data === "object" && !Array.isArray(s.data) && JSON.stringify(s.data).length <= 400) out.data = structuredClone(s.data as Record<string, unknown>);
  return out;
}

// ---------------------------------------------------------------- the module

interface Bag { slots: Slots; /** Hotbar slot in hand, -1 = empty hands (the default). */ selected: number }
interface Pickup { id: string; x: number; z: number; s: ItemStack; until: number }

export class InventoryModule implements RoomModule {
  name = "inventory";
  private api!: RoomApi;
  private bags = new Map<string, Bag>();
  /** Slots by keyHash(pkey) of players not in the room (from a save, or gone). */
  private ledger = new Map<string, Slots>();
  private pickups = new Map<string, Pickup>();
  private nextPickup = 1;
  /** Use effects by item id or kind (P1 plugs real potions in here). true = it worked: one is used up. */
  uses: Partial<Record<ItemId | ItemKind, (p: Player, s: ItemStack) => boolean>> = {
    food: (p, s) => this.eat(p, s.id) || (this.api.error(p.id, "You're not hungry"), false),
    potion: (p, s) => (this.api.send(p.id, { t: "feed", text: `You drink the ${itemName({ ...s, n: 1 })}. Nothing happens... yet.`, kind: "info" }), true),
  };

  init(api: RoomApi) {
    this.api = api;
  }

  /** Heal by the food's FOOD_HP and say so. false = full health (or downed): nothing eaten. */
  eat(p: Player, id: ItemId): boolean {
    const goblin = !!this.api.mod<PotionsModule>("potions")?.munchies(p.id), n = (FOOD_HP[id] ?? 10) * (goblin ? 2 : 1); // EMP2: Snack Goblin
    if (!this.api.mod<CombatModule>("combat")?.heal(p.id, n)) return false;
    this.api.send(p.id, { t: "feed", text: `${goblin ? "NOM NOM NOM (Snack Goblin)!" : "Nom!"} ${ITEMS[id].name} +${n} HP`, kind: "win" });
    return true;
  }

  onJoin(p: Player) {
    const k = p.pkey ? keyHash(p.pkey) : "";
    const saved = this.ledger.get(k);
    this.ledger.delete(k);
    this.bags.set(p.id, { slots: saved ?? Array(SLOTS).fill(null), selected: -1 });
  }

  onLeave(p: Player) {
    const b = this.bags.get(p.id);
    if (b && p.pkey) this.ledger.set(keyHash(p.pkey), b.slots);
  }

  saveRun() {
    const bags: Record<string, Slots> = Object.fromEntries(this.ledger);
    for (const q of this.api.players()) {
      const b = this.bags.get(q.id);
      if (b && q.pkey) bags[keyHash(q.pkey)] = b.slots;
    }
    return { bags };
  }

  /** Untrusted (a browser's storage or another peer). Call before anyone joins. */
  restoreRun(data: unknown) {
    const bags = data && typeof data === "object" ? (data as { bags?: unknown }).bags : null;
    if (!bags || typeof bags !== "object") return;
    for (const [k, v] of Object.entries(bags)) if (Array.isArray(v)) this.ledger.set(k, Array.from({ length: SLOTS }, (_, i) => cleanStack(v[i])));
  }

  snapshot(me: Player, out: SnapshotBuilder) {
    for (const k of this.pickups.values()) {
      if (Math.hypot(k.x - me.x, k.z - me.z) <= PICKUP_VIEW) (out.pickups ??= []).push({ id: k.id, x: quant(k.x), z: quant(k.z), amount: 0, item: k.s.id, n: k.s.n });
    }
  }

  tick(now: number) {
    for (const k of this.pickups.values()) if (now >= k.until) this.pickups.delete(k.id);
    for (const id of this.bags.keys()) if (!this.api.player(id)) this.bags.delete(id);
  }

  // ---- API for other modules (ticket 14 shops / selling, interiors loot, combat) ----

  /** Puts items in; returns how many didn't fit (the caller decides: refuse the sale, drop them...). */
  add(pid: string, id: ItemId, n = 1, data?: Record<string, unknown>): number {
    const b = this.bags.get(pid);
    if (!b || !isItem(id) || !Number.isInteger(n) || n < 1) return n;
    const left = addTo(b.slots, data ? { id, n, data } : { id, n });
    if (left < n) this.changed(pid);
    return left;
  }

  /** All or nothing: false (and nothing taken) if they don't have n. */
  remove(pid: string, id: ItemId, n = 1): boolean {
    const b = this.bags.get(pid);
    if (!b || !Number.isInteger(n) || n < 1 || countIn(b.slots, id) < n) return false;
    removeFrom(b.slots, id, n);
    this.changed(pid);
    return true;
  }

  has(pid: string, id: ItemId, n = 1): boolean {
    return this.count(pid, id) >= n;
  }

  count(pid: string, id: ItemId): number {
    const b = this.bags.get(pid);
    return b ? countIn(b.slots, id) : 0;
  }

  /** The live stack in p's hand (the selected hotbar slot), or null for empty hands. */
  inHand(pid: string): ItemStack | null {
    const b = this.bags.get(pid);
    return b && b.selected >= 0 ? b.slots[b.selected] : null;
  }

  /** Takes n from the stack in p's hand (a potion deal, P1): null (nothing taken) if they don't hold that many. */
  takeHand(pid: string, n = 1): ItemStack | null {
    const b = this.bags.get(pid), s = b && b.selected >= 0 ? takeFrom(b.slots, b.selected, n) : null;
    if (s) this.changed(pid);
    return s;
  }

  /** A robbed container (interiors.ts): rolls LOOT[kind]; whatever doesn't fit drops at their feet. */
  loot(p: Player, kind: ContainerKind): ItemStack[] {
    const got = (LOOT[kind] ?? []).filter(([, , chance]) => this.api.rng() < chance).map(([id, n]): ItemStack => ({ id, n }));
    for (const s of got) {
      const left = this.add(p.id, s.id, s.n);
      if (left) this.dropAt(p.x, p.z, { id: s.id, n: left });
    }
    if (got.length) this.api.send(p.id, { t: "feed", text: `Found ${got.map(itemName).join(", ")}`, kind: "win" });
    return got;
  }

  /** ?debug=1 (combat's debug_give): any item; a gun comes loaded with 3 spare magazines and goes into your hand. */
  debugGive(p: Player, id: unknown, n?: unknown) {
    const b = this.bags.get(p.id);
    if (!b || !isItem(id)) return;
    this.add(p.id, id, Number.isInteger(n) && (n as number) > 0 ? (n as number) : isWeapon(id) ? 1 : ITEMS[id].stack);
    const ammo = isWeapon(id) ? AMMO[id] : undefined;
    if (ammo) this.add(p.id, ammo, WEAPON[id as keyof typeof WEAPON].mag * START_MAGS);
    const slot = isWeapon(id) ? b.slots.findIndex((x, i) => i < HOTBAR && x?.id === id) : -1;
    if (slot >= 0) b.selected = slot;
    this.changed(p.id);
  }

  // ---- messages ----

  handle(p: Player, m: ClientMsg): boolean {
    const b = this.bags.get(p.id);
    switch (m.t) {
      case "inv_select":
        // Always answers: the client re-selects after a welcome to get its inventory back.
        if (b && (m.slot === -1 || slotOk(m.slot, HOTBAR))) b.selected = m.slot;
        this.changed(p.id, false);
        return true;
      case "inv_move":
        if (b && moveIn(b.slots, m.from, m.to, m.n)) this.changed(p.id);
        return true;
      case "inv_drop": {
        const s = b && !this.down(p) ? takeFrom(b.slots, m.slot, m.n) : null;
        if (s) { this.dropAt(p.x, p.z, s); this.changed(p.id); }
        return true;
      }
      case "inv_give": this.give(p, b, m.to, m.slot, m.n); return true;
      case "inv_use": this.use(p, b, m.slot); return true;
      case "pickup":
        if (typeof m.id !== "string" || !this.pickups.has(m.id)) return false; // dropped cash: economy's
        this.grab(p, b, this.pickups.get(m.id)!);
        return true;
    }
    return false;
  }

  /** Downed or knocked out: hands are useless. */
  private down(p: Player) {
    return !!this.api.mod<CombatModule>("combat")?.isDowned(p.id) || p.koUntil > this.api.now();
  }

  dropAt(x: number, z: number, s: ItemStack) {
    if (this.pickups.size >= MAX_PICKUPS) this.pickups.delete(this.pickups.keys().next().value!);
    const id = "i" + this.nextPickup++;
    this.pickups.set(id, { id, x, z, s, until: this.api.now() + ITEM_PICKUP_MS });
  }

  private grab(p: Player, b: Bag | undefined, k: Pickup) {
    if (!b || this.down(p)) return;
    if (Math.hypot(p.x - k.x, p.z - k.z) > PICKUP_RANGE) return this.api.error(p.id, "Walk closer to grab it");
    const left = addTo(b.slots, k.s);
    if (left === k.s.n) return this.api.error(p.id, "Your backpack is full");
    if (left) k.s.n = left;
    else this.pickups.delete(k.id);
    this.changed(p.id);
  }

  private give(p: Player, b: Bag | undefined, toId: unknown, slot: unknown, n: unknown) {
    const to = typeof toId === "string" ? this.api.player(toId) : undefined, tb = to && this.bags.get(to.id);
    const s = b && slotOk(slot) ? b.slots[slot] : null;
    if (!b || !to || !tb || to === p || !to.connected || !s || !countOk(n, s) || this.down(p)) return;
    if (Math.hypot(to.x - p.x, to.z - p.z) > GIVE_RANGE) return this.api.error(p.id, "Walk closer to them");
    const want = (n as number | undefined) ?? s.n;
    const fit = want - addTo(tb.slots.map((x) => x && copy(x, x.n)), copy(s, want));
    if (!fit) return this.api.error(p.id, `${to.name}'s backpack is full`);
    const moved = takeFrom(b.slots, slot, fit)!;
    addTo(tb.slots, moved);
    this.api.send(to.id, { t: "feed", text: `${p.name} gave you ${itemName(moved)}`, kind: "info" });
    this.changed(p.id);
    this.changed(to.id);
  }

  private use(p: Player, b: Bag | undefined, slot: unknown) {
    const s = b && slotOk(slot) ? b.slots[slot] : null;
    if (!b || !s || this.down(p)) return;
    const fn = this.uses[s.id] ?? this.uses[ITEMS[s.id].kind];
    if (!fn) return this.api.error(p.id, "You can't use that");
    if (fn(p, s)) { takeFrom(b.slots, slot, 1); this.changed(p.id); }
  }

  /** To the owner (a copy: the host's own page may share memory with it), then combat re-arms; save = the run's saved state changed. */
  private changed(pid: string, save = true) {
    const b = this.bags.get(pid);
    if (!b) return;
    this.api.send(pid, { t: "inventory", slots: b.slots.map((x) => x && copy(x, x.n)), selected: b.selected });
    this.api.mod<CombatModule>("combat")?.sync(pid);
    if (save) this.api.sendState();
  }
}
