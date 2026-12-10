// The starter goals (ticket Z6): drive the Rover to Fortune Bay, steal a car, rob a shop, brew a potion, sell one,
// pay off Sal. Progress is per player (keyed by their player key, so it survives reloads and saves), done in any
// order; the client shows the first goal not done yet. Polled (position, inventory, debt) or seen in what other
// modules send (observe), so no other module has to know about goals.
import type { ServerMsg } from "../protocol";
import { CITY_BOUNDS } from "../town";
import { keyHash, type EconomyModule } from "./economy";
import type { InventoryModule } from "./inventory";
import type { Player, RoomApi, RoomModule } from "./module";

export const GOALS = ["drive", "steal", "rob", "brew", "sell", "sal"] as const;
export type GoalId = (typeof GOALS)[number];
const ALL = (1 << GOALS.length) - 1;
const bit = (g: GoalId) => 1 << GOALS.indexOf(g);

export type ObjectivesServerMsg = { t: "objective"; done: number };

/** The first goal not done yet (null: all done). */
export const currentGoal = (done: number): GoalId | null => GOALS.find((g) => !(done & bit(g))) ?? null;

/** Past the outskirts, like the client's Fortune Bay arrow. */
const inCity = (x: number, z: number) => x > CITY_BOUNDS.minX + 250 && x < CITY_BOUNDS.maxX && z > CITY_BOUNDS.minZ && z < CITY_BOUNDS.maxZ;

export class ObjectivesModule implements RoomModule {
  name = "objectives";
  private api!: RoomApi;
  /** keyHash(pkey) -> done bits. */
  private done = new Map<string, number>();
  /** player id -> bits last sent. */
  private sent = new Map<string, number>();
  private nextAt = 0;

  init(api: RoomApi) { this.api = api; }

  private key = (p: Player) => keyHash(p.pkey || p.id);
  bits(p: Player) { return this.done.get(this.key(p)) ?? 0; }

  hit(pid: string | null, g: GoalId) {
    const p = pid ? this.api.player(pid) : undefined;
    if (p) this.done.set(this.key(p), this.bits(p) | bit(g));
  }

  observe(to: string | null, m: ServerMsg) {
    if (m.t === "car_promoted") this.hit(to, "steal");
    else if (m.t === "shop" && m.ev === "robbed") this.hit(m.by, "rob");
    else if (m.t === "potion_reply" && m.outcome === "accept") this.hit(to, "sell");
  }

  onLeave(p: Player) { this.sent.delete(p.id); }

  tick(now: number) {
    if (now < this.nextAt) return;
    this.nextAt = now + 1000;
    const inv = this.api.mod<InventoryModule>("inventory"), paid = !!this.api.mod<EconomyModule>("economy")?.cleared;
    for (const p of this.api.players()) {
      if (!p.connected) continue;
      if (!p.realm && inCity(p.x, p.z)) this.hit(p.id, "drive");
      if (inv?.has(p.id, "potion")) this.hit(p.id, "brew");
      if (paid) this.hit(p.id, "sal");
      const b = this.bits(p);
      if (this.sent.get(p.id) !== b) {
        this.sent.set(p.id, b);
        this.api.send(p.id, { t: "objective", done: b });
      }
    }
  }

  saveRun() { return Object.fromEntries(this.done); }

  restoreRun(data: unknown) {
    if (!data || typeof data !== "object") return;
    for (const [k, v] of Object.entries(data as Record<string, unknown>).slice(0, 256)) {
      if (typeof v === "number" && Number.isInteger(v) && v > 0) this.done.set(k.slice(0, 64), v & ALL);
    }
  }
}
