// Casino tables: sitting down, and the games (blackjack, roulette, machines, horses, poker) behind the
// shared/tables TableLogic interface. Casino events scale payouts here. NPC gamblers (./gamblers.ts) sit in the same
// games: their stakes and winnings go to their own bankroll, never the crew's.

import type { ClientMsg, RoomState, RouletteBet, Table } from "../protocol";
import { TABLES, tableMax } from "../layout";
import { isEventActive, payoutMultiplier } from "../events";
import type { CreateTable, TableHost, TableLogic } from "../tables/types";
import { createTable } from "../tables/index";
import { pub, type Player, type RoomApi, type RoomModule } from "./module";
import type { EconomyModule } from "./economy";
import type { HouseModule } from "./house";
import { Gamblers } from "./gamblers";

export type TablesClientMsg =
  | { t: "sit"; table: string } // server picks a free seat (or says it's full: you can still spectate)
  | { t: "stand" } // leave your seat
  | { t: "bj_bet"; table: string; amount: number }
  | { t: "bj_action"; table: string; action: "hit" | "stand" | "double" }
  | { t: "rl_bet"; table: string; bet: RouletteBet; amount: number }
  /** Play a machine game. choice: coinflip "heads"|"tails", highlow "higher"|"lower", dice "over" number 2..11 (as string or number), crash cash-out 1.2..10 (2 decimals), cups 0..2; ignored by slots/wheel/plinko. */
  | { t: "play"; table: string; amount: number; choice?: string | number }
  | { t: "horse_bet"; table: string; horse: number; amount: number }
  | { t: "pk_ante"; table: string; amount: number }
  | { t: "pk_action"; table: string; action: "call" | "fold" };

export type TablesServerMsg = { t: "table"; table: Table };

const MSGS = new Set<string>(["sit", "stand", "bj_bet", "bj_action", "rl_bet", "play", "horse_bet", "pk_ante", "pk_action"]);

export class TablesModule implements RoomModule {
  name = "tables";
  private api!: RoomApi;
  private tables: TableLogic[] = [];
  /** CAS2: NPC gamblers, watchers and waiters on the casino floor. */
  readonly gamblers = new Gamblers();
  constructor(private make: CreateTable = createTable) {}

  init(api: RoomApi) {
    this.api = api;
    const run = () => api.mod<EconomyModule>("economy");
    const house = () => api.mod<HouseModule>("house") as HouseModule | undefined;
    const g = this.gamblers;
    const hostFor = (spot: (typeof TABLES)[number]): TableHost => {
      let npc: string | null = null; // the NPC the table just named: its win/loss line stays off the crew's feed
      return {
      now: () => api.now(),
      rng: () => api.rng(),

      take: (pid, amount, reason) => {
        if (g.has(pid)) return g.take(pid, amount);
        const ok = api.take(pid, amount, reason);
        if (ok) house()?.stake(pid, spot, amount); // streaks + the progressive jackpot
        return ok;
      },
      // Casino events (Happy Hour, Hot Table, Cold Deck…) scale real payouts, never refunds.
      give: (pid, amount, reason) => {
        const event = run().event;
        const ev = event && isEventActive(event, api.now()) ? event : null;
        const refund = /refund|returned/i.test(reason);
        const m = ev && !refund ? payoutMultiplier(ev, spot.kind, (spot as { game?: string }).game, spot.id) : 1;
        if (g.has(pid)) return g.give(pid, amount * m);
        api.give(pid, amount * m, m !== 1 ? `${reason} (${ev!.name})` : reason);
        if (pid && !refund) house()?.paid(pid, spot, amount * m);
      },
      broadcast: (table: Table) => api.send(null, { t: "table", table }),
      feed: (text, kind, floor) => {
        if (npc && text.includes(npc)) { npc = null; return; }
        if (floor) house()?.floorFeed(text, kind);
        else api.send(null, { t: "feed", text, kind });
      },
      nameOf: (pid) => (npc = g.nameOf(pid)) ?? api.player(pid)?.name ?? "Someone",
      canBet: () => run().phase === "playing",
      };
    };
    this.tables = TABLES.map((spot) => this.make(spot, hostFor(spot)));
    g.init(api, () => this.tables);
  }

  state(full: boolean): Partial<RoomState> {
    return full ? { tables: this.tables.map((t) => t.state) } : {};
  }

  tick() {
    for (const t of this.tables) t.tick();
    this.gamblers.tick(this.api.now());
  }

  reset() {
    for (const t of this.tables) t.reset();
  }

  broadcast() {
    for (const t of this.tables) this.api.send(null, { t: "table", table: t.state });
  }


  standUp(p: Player) {
    if (!p.seat) return;
    this.tables.find((t) => t.state.id === p.seat!.table)?.leave(p.id);
    p.seat = null;
    if (p.anim === "sit") p.anim = "idle";
    this.api.send(null, { t: "player", player: pub(p) });
  }

  onLeave(p: Player) {
    this.standUp(p);
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (!MSGS.has(msg.t)) return false;
    this.on(p, msg);
    return true;
  }

  private on(p: Player, msg: ClientMsg) {
    const err = (m: string) => this.api.error(p.id, m);
    switch (msg.t) {
      case "sit": {
        const spot = TABLES.find((s) => s.id === msg.table);
        const table = this.tables.find((t) => t.state.id === msg.table);
        if (!spot || !table) return err("No such table");
        if (p.seat?.table === spot.id) return;
        if (Math.hypot(p.x - spot.x, p.z - spot.z) > spot.reach) return err("Walk closer to the table");
        if (p.challenge) return err("Finish your challenge first");
        if (p.carrying || p.carriedBy || p.inCar) return err("Hands full");
        const rope = (this.api.mod<HouseModule>("house") as HouseModule | undefined)?.canSit(p, spot);
        if (rope) return err(rope);
        this.standUp(p);
        let seat = table.sit(p.id);
        const npcUp = seat < 0 && this.gamblers.makeRoom(spot.id); // NPCs always give up a seat for a player
        if (npcUp) seat = table.sit(p.id);
        if (seat < 0) return err(npcUp ? "Table full: a seat frees up after this hand" : "Table full: you can watch");
        p.seat = { table: spot.id, seat };
        p.anim = "sit";
        const s = spot.seats[seat];
        if (s) {
          p.x = s.x;
          p.z = s.z;
        }
        this.api.send(null, { t: "player", player: pub(p) });
        return;
      }
      case "stand":
        return this.standUp(p);
      case "bj_bet":
      case "bj_action":
      case "rl_bet":
      case "play":
      case "horse_bet":
      case "pk_ante":
      case "pk_action": {
        const table = this.tables.find((t) => t.state.id === msg.table);
        if (!table) return err("No such table");
        if (p.seat?.table !== table.state.id) return err("Sit down first");
        const min = TABLES.find((s) => s.id === msg.table)?.min;
        if (min && "amount" in msg && msg.amount < min) return err(`High-limit table: minimum bet $${min.toLocaleString("en-US")}`);
        if ("amount" in msg && msg.amount > tableMax(msg.table)) return err(`Table max $${tableMax(msg.table).toLocaleString("en-US")} a bet`);
        if ((msg.t === "bj_bet" || msg.t === "rl_bet" || msg.t === "play" || msg.t === "horse_bet" || msg.t === "pk_ante") && this.api.mod<EconomyModule>("economy").phase !== "playing") return err("Start the run first");
        const e = table.handle(p.id, msg);
        if (e) err(e);
        return;
      }
    }
  }
}
