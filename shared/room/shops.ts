// Shops (ticket 14): buy at the counter, sell loot at the pawn shop, or pull a weapon and rob the till GTA-style.
// The clerk puts their hands up and fills a bag (faster the longer you aim), the alarm rings (the jeweller's is
// silent) and the police are called; some clerks go for the shotgun under the counter instead (gun shops always).
// The till stays empty until the next in-game day. What sells where: shared/shops/catalog.ts.

import type { Look, ServerMsg } from "../protocol";
import { DOORS, interiorFor, type Interior } from "../interiors";
import { ITEMS, type ItemId } from "../items";
import { normalizeLook, withSlot } from "../look";
import { FIGHT_MS, type Npc } from "../npc/sim";
import { ALARM_MS, COUNTER_R, DUFFEL_BONUS, ROB_IDLE_MS, ROB_R, SILENT, TILL, TIPSY_MS, fightsBack, fillRate, pawnPrice, shopKindOf, stockOf, type ShopKind } from "../shops/catalog";
import { pub, type Player, type RoomApi, type RoomModule } from "./module";
import { timeOfDay, type ClockModule } from "./clock";
import type { CombatModule } from "./combat";
import type { InteriorsModule } from "./interiors";
import type { InventoryModule } from "./inventory";
import type { LifeModule } from "./life";
import type { NpcsModule } from "./npcs";
import type { WantedModule } from "./wanted";

export type ShopsClientMsg =
  | { t: "shop_buy"; ware: string }
  /** Pawn shop only. */
  | { t: "shop_sell"; item: ItemId; n?: number }
  /** Weapon in hand, near the till: start robbing it. */
  | { t: "shop_rob" }
  /** While robbing, every ~200 ms: still here, aiming at the clerk or not. The host times the bag itself. */
  | { t: "shop_rob_tick"; aim: boolean };

export type ShopsServerMsg =
  /** To the buyer; look = what they wear now (clothes / barber). */
  | { t: "shop"; ev: "bought"; ware: string; look?: Look }
  | { t: "shop"; ev: "sold"; item: ItemId; n: number; cash: number }
  /** To everyone: a robbery started (k 0) or the bag filled to k (robber only). Hook for AN1's clerk anims. */
  | { t: "shop"; ev: "rob"; building: number; by: string; clerk: string; k: number }
  | { t: "shop"; ev: "rob_stop"; building: number; by: string; clerk: string }
  | { t: "shop"; ev: "robbed"; building: number; by: string; clerk: string; cash: number }
  /** To a would-be robber: this till was emptied today (the client stops offering it, Q6 R10). */
  | { t: "shop"; ev: "empty"; building: number }
  /** The clerk went for the shotgun under the counter. */
  | { t: "shop"; ev: "fight"; building: number; by: string; clerk: string }
  | { t: "shop"; ev: "alarm"; building: number; x: number; z: number }
  /** A Fizzy Grog: wobbly camera and hiccups for ms. */
  | { t: "shop"; ev: "tipsy"; id: string; ms: number };

interface Rob { b: number; kind: ShopKind; clerk: string; k: number; last: number; aimMs: number }

const SERVING = new Set(["idle", "busy", "walk"]);
const pick = <T,>(a: readonly T[], r: number) => a[Math.floor(r * a.length)];
const HANDS_UP = ["Okay okay okay! Take it!", "Don't shoot! I'm on minimum wage!", "It's all yours! Please don't hurt me!", "I KNEW today was going to be bad."];
const SHOTGUN = ["Not in MY shop!", "Wrong store, pal!", "I've been waiting for this day!", "Say hello to Mr. Boomstick!"];

export class ShopsModule implements RoomModule {
  name = "shops";
  private api!: RoomApi;
  private robs = new Map<string, Rob>();
  /** building -> in-game day its till was emptied */
  private robbed = new Map<number, number>();
  private alarms: { at: number; b: number; by: string }[] = [];

  init(api: RoomApi) {
    this.api = api;
    const inv = api.mod<InventoryModule>("inventory");
    if (inv) inv.uses.grog = (p) => {
      inv.eat(p, "grog"); // tipsy even at full health
      this.send(null, { t: "shop", ev: "tipsy", id: p.id, ms: TIPSY_MS });
      this.api.mod<LifeModule>("life")?.tipsy.set(p.id, this.api.now() + TIPSY_MS);
      return true;
    };
  }

  onLeave(p: Player) { this.robs.delete(p.id); }

  handle(p: Player, m: Parameters<NonNullable<RoomModule["handle"]>>[1]): boolean {
    switch (m.t) {
      case "shop_buy": this.buy(p, m.ware); return true;
      case "shop_sell": this.sell(p, m.item, m.n); return true;
      case "shop_rob": this.rob(p); return true;
      case "shop_rob_tick": this.robTick(p, m.aim === true); return true;
    }
    return false;
  }

  private send(to: string | null, msg: ShopsServerMsg) { this.api.send(to, msg as ServerMsg); }
  private day() { return timeOfDay(this.api.mod<ClockModule>("clock").clock, this.api.now()).day; }

  /** The shop p is standing in, its till (the clerk's spot) and whoever is behind it. */
  private here(p: Player): { b: number; it: Interior; kind: ShopKind; till: Interior["spawns"][number]; clerk: Npc | undefined } | null {
    const b = this.api.mod<InteriorsModule>("interiors")?.buildingOf(p.id) ?? -1;
    if (b < 0) return null;
    const it = interiorFor(b), kind = shopKindOf(it), till = it.spawns.find((s) => s.role === "clerk");
    if (!kind || !till) return null;
    let clerk: Npc | undefined;
    for (const n of this.api.mod<NpcsModule>("npcs")?.all() ?? []) if (n.kind === "clerk" && Math.hypot(n.x - till.x, n.z - till.z) < 2.5 && n.mood !== "dead") clerk = n;
    return { b, it, kind, till, clerk };
  }

  /** At the counter with someone serving, or null (after telling p why not). */
  private counter(p: Player) {
    const s = this.here(p);
    if (!s) return this.api.error(p.id, "Find a shop counter"), null;
    if (Math.hypot(p.x - s.till.x, p.z - s.till.z) > COUNTER_R) return this.api.error(p.id, "Walk up to the counter"), null;
    if (!s.clerk || !SERVING.has(s.clerk.mood)) return this.api.error(p.id, "Nobody's serving right now"), null;
    return s;
  }

  private buy(p: Player, id: unknown) {
    const s = this.counter(p);
    if (!s) return;
    const w = stockOf(s.it).find((x) => x.id === id);
    if (!w) return this.api.error(p.id, "They don't sell that here");
    if (!this.api.take(p.id, w.price, `bought ${w.name}`)) return this.api.error(p.id, `Not enough cash for ${w.name}`);
    const refund = (why: string) => { this.api.give(p.id, w.price, "refund"); this.api.error(p.id, why); };
    if (w.armour) {
      if (!this.api.mod<CombatModule>("combat")?.wear(p.id)) return refund("Your armour is still fine");
    } else if (w.look) {
      p.look = normalizeLook(withSlot(p.look, w.look[0], w.look[1], w.colour)) ?? p.look;
      this.api.send(null, { t: "player", player: pub(p) });
    } else if (w.item) {
      const inv = this.api.mod<InventoryModule>("inventory"), n = w.n ?? 1, left = inv.add(p.id, w.item, n);
      if (left) { if (left < n) inv.remove(p.id, w.item, n - left); return refund("Your backpack is full"); }
    }
    this.send(p.id, { t: "shop", ev: "bought", ware: w.id, ...(w.look ? { look: p.look } : {}) });
  }

  private sell(p: Player, item: unknown, n: unknown = 1) {
    const s = this.counter(p);
    if (!s) return;
    if (s.kind !== "pawn") return this.api.error(p.id, "Try the pawn shop");
    const inv = this.api.mod<InventoryModule>("inventory");
    if (typeof item !== "string" || !Object.hasOwn(ITEMS, item) || !Number.isInteger(n) || (n as number) < 1) return;
    const id = item as ItemId, k = n as number, price = pawnPrice(id);
    if (price <= 0) return this.api.error(p.id, "Ricky doesn't buy that");
    if (!inv.remove(p.id, id, k)) return this.api.error(p.id, "You haven't got that");
    this.api.give(p.id, price * k, `pawned ${ITEMS[id].name}`);
    this.send(p.id, { t: "shop", ev: "sold", item: id, n: k, cash: price * k });
  }

  private rob(p: Player) {
    if (this.robs.has(p.id)) return;
    const s = this.here(p), held = this.api.mod<InventoryModule>("inventory")?.inHand(p.id);
    if (!s) return;
    if (!held || ITEMS[held.id].kind !== "weapon") return this.api.error(p.id, "You need a weapon in your hand");
    if (Math.hypot(p.x - s.till.x, p.z - s.till.z) > ROB_R) return this.api.error(p.id, "Get closer to the till");
    const c = s.clerk;
    if (!c || c.mood === "ko" || c.mood === "flee" || c.mood === "fight") return this.api.error(p.id, "Nobody to rob");
    if ((this.robbed.get(s.b) ?? -1) >= this.day()) return this.send(p.id, { t: "shop", ev: "empty", building: s.b });
    const now = this.api.now(), rng = this.api.rng();
    this.api.mod<WantedModule>("wanted")?.crime({ kind: "rob", x: c.x, z: c.z, by: p.id, victim: "clerk", vid: c.id });
    this.alarms.push({ at: now + ALARM_MS, b: s.b, by: p.id });
    const d = DOORS[s.b]!;
    if (!SILENT.has(s.kind)) this.send(null, { t: "shop", ev: "alarm", building: s.b, x: d.x, z: d.z });
    const first = !this.heldUp.has(p.pkey);
    this.heldUp.add(p.pkey);
    if (!first && fightsBack(s.kind, c.brave, rng)) { // your first hold-up always goes your way
      // A warning beat: the clerk yells and aims, the first shot comes ~1.5 s later (time to run).
      Object.assign(c, { target: p.id, drawn: true, gun: "shotgun", mood: "fight", anim: "aimPistol", until: now + FIGHT_MS, lastSwing: now + 1500 });
      this.api.mod<NpcsModule>("npcs")?.say(c.id, pick(SHOTGUN, this.api.rng()));
      return this.send(null, { t: "shop", ev: "fight", building: s.b, by: p.id, clerk: c.id });
    }
    Object.assign(c, { mood: "cower", anim: "handsUp", until: Infinity, fromX: p.x, fromZ: p.z });
    this.api.mod<NpcsModule>("npcs")?.say(c.id, pick(HANDS_UP, this.api.rng()));
    this.robs.set(p.id, { b: s.b, kind: s.kind, clerk: c.id, k: 0, last: now, aimMs: 0 });
    this.send(null, { t: "shop", ev: "rob", building: s.b, by: p.id, clerk: c.id, k: 0 });
  }

  /** pkeys that have held up a shop this session. */
  private heldUp = new Set<string>();

  private robTick(p: Player, aim: boolean) {
    const r = this.robs.get(p.id);
    if (!r) return;
    const now = this.api.now(), dt = Math.min(500, now - r.last); // host time, capped: spamming ticks fills nothing faster
    r.last = now;
    r.aimMs = aim ? r.aimMs + dt : 0;
    r.k += (dt / 1000) * fillRate(r.aimMs);
    const till = interiorFor(r.b).spawns.find((s) => s.role === "clerk")!, c = this.api.mod<NpcsModule>("npcs")?.get(r.clerk);
    if (c?.mood === "cower") c.until = Infinity; // hands stay up while the bag fills, aimed at or not (a scare resets the timer)
    if (!c || c.mood !== "cower" || this.api.mod<InteriorsModule>("interiors")?.buildingOf(p.id) !== r.b || Math.hypot(p.x - till.x, p.z - till.z) > ROB_R + 1) return this.stop(p.id, r);
    if (r.k < 1) return this.send(p.id, { t: "shop", ev: "rob", building: r.b, by: p.id, clerk: r.clerk, k: Math.round(r.k * 100) / 100 });
    this.robs.delete(p.id);
    this.robbed.set(r.b, this.day());
    const [lo, hi] = TILL[r.kind].cash, inv = this.api.mod<InventoryModule>("inventory");
    const cash = Math.round((lo + this.api.rng() * (hi - lo)) * (inv?.has(p.id, "duffel") ? DUFFEL_BONUS : 1));
    this.api.give(p.id, cash, `robbed ${interiorFor(r.b).name}`);
    if (r.kind === "jeweller") inv?.loot(p, "jewels");
    c.until = now + 3000; // hands stay up a moment, then they run for it
    this.send(null, { t: "shop", ev: "robbed", building: r.b, by: p.id, clerk: r.clerk, cash });
  }

  private stop(pid: string, r: Rob) {
    this.robs.delete(pid);
    const c = this.api.mod<NpcsModule>("npcs")?.get(r.clerk);
    if (c?.mood === "cower") c.until = this.api.now() + 1500;
    this.send(null, { t: "shop", ev: "rob_stop", building: r.b, by: pid, clerk: r.clerk });
  }

  tick(now: number) {
    for (const [pid, r] of this.robs) if (now - r.last > ROB_IDLE_MS) this.stop(pid, r);
    for (let i = this.alarms.length - 1; i >= 0; i--) {
      const a = this.alarms[i];
      if (now < a.at) continue;
      this.alarms.splice(i, 1);
      const d = DOORS[a.b]!;
      this.api.mod<WantedModule>("wanted")?.alarm({ kind: "rob", x: d.x, z: d.z, by: a.by });
    }
  }
  /** Emptied tills (building -> in-game day robbed) survive a save and a host migration; running hold-ups don't. */
  saveRun() { return { robbed: [...this.robbed] }; }

  restoreRun(data: unknown) {
    const a = data && typeof data === "object" ? (data as { robbed?: unknown }).robbed : null;
    if (Array.isArray(a)) for (const e of a) if (Array.isArray(e) && Number.isInteger(e[0]) && DOORS[e[0]] && Number.isInteger(e[1])) this.robbed.set(e[0], e[1]);
  }
}
