// The economy, Schedule 1 co-op style: every player has their own cash (on you) and bank (account) and
// can give money to friends; the crew shares ONE loan-shark debt. Also the phase (lobby -> playing: no
// rounds, targets or game over) and casino events. take/give (RoomApi) are the cash mutators for other
// modules; otherwise only the owner's own messages and host rules move money.

import type { ClientMsg, RoomState } from "../protocol";
import { BANK } from "../layout";
import { isEventActive, nextEventDelayMs, pickEvent, walletEffect, type CasinoEvent } from "../events";
import { num, pub, type Player, type RoomApi, type RoomModule } from "./module";
import { timeOfDay, type ClockModule } from "./clock";
import type { SettingsModule, SharkMode } from "./settings";

export type EconomyClientMsg =
  | { t: "start" } // host: lobby -> playing
  /** Hand cash to a player within GIVE_RANGE. */
  | { t: "give_cash"; to: string; amount: number }
  /** Bank to bank, by phone, from anywhere. */
  | { t: "transfer"; to: string; amount: number }
  /** Within ATM_RANGE of a cash machine. */
  | { t: "atm"; action: "deposit" | "withdraw"; amount: number }
  /** Legacy Piggy Bank panel (src/ui/bank-panel.ts): same as atm. */
  | { t: "bank"; action: "deposit" | "withdraw"; amount: number }
  /** From your cash, within DEBT_RANGE of the shark's office. */
  | { t: "pay_debt"; amount: number };

export type EconomyServerMsg =
  /** Your cash changed (to you only). */
  | { t: "wallet"; money: number; delta: number; by: string | null; reason: string }
  /** A casino event started (or ended: null). */
  | { t: "event"; event: CasinoEvent | null }
  /** Cash changed hands (play the hand-over). */
  | { t: "hand_over"; from: string; to: string; amount: number }
  /** The crew's debt hit 0 (once per save). The game goes on. */
  | { t: "debt_cleared" };

export const START_CASH = 300;
export const START_DEBT = 25_000;
export const GIVE_RANGE = 3;
export const ATM_RANGE = 3;
// shortcut: shared/town.ts has no PLACES list yet, so the casino bank booth is the only ATM; use PLACES (atm/bank/casino) once it exists.
export const ATMS: { x: number; z: number }[] = [BANK];
// shortcut: no shark office place in shared/town.ts yet; a spot on the casino plaza until the city ticket adds one.
export const SHARK_OFFICE = { x: 20, z: 40 };
export const DEBT_RANGE = 4;
/** Starting debt multiplier per settings.shark ("off": no debt, no collections). */
export const SHARK_SCALE: Record<SharkMode, number> = { off: 0, chill: 0.5, normal: 1, brutal: 2 };
export const COLLECT_HOUR = 6;
export const COLLECT_MIN = 400;
export const COLLECT_RATE = 0.04;
export const LATE_FEE = 0.2;
export const MAX_HEAT = 3;

/** Whole dollars >= 1, or 0 for anything else. */
const whole = (v: unknown) => (num(v) && v >= 1 ? Math.floor(v) : 0);

export class EconomyModule implements RoomModule {
  name = "economy";
  private api!: RoomApi;
  phase: RoomState["phase"] = "lobby";
  debt = START_DEBT;
  /** 0..3: missed collections; the goons act on it. Decays by 1 per successful collection. */
  sharkHeat = 0;
  /** debt_cleared was sent. */
  cleared = false;
  /** In-game day of the last 06:00 already handled. */
  collectedDay = 0;
  event: CasinoEvent | null = null;
  nextEventAt = 0;
  private lastEventKind: CasinoEvent["kind"] | undefined;

  init(api: RoomApi) {
    this.api = api;
  }

  onJoin(p: Player) {
    p.cash = START_CASH;
    p.bank = 0;
  }

  state(): Partial<RoomState> {
    return {
      phase: this.phase, debt: this.debt, sharkHeat: this.sharkHeat, event: this.event,
      // Legacy fields the HUD reads until it is rewired: harmless values.
      money: 0, target: 0, round: this.phase === "playing" ? 1 : 0, roundEndsAt: 0, savings: 0, brokeMode: false,
      stats: { won: 0, lost: 0, peak: 0, challenges: 0 }, bestRound: 0, endReason: "",
    };
  }

  handle(p: Player, msg: ClientMsg): boolean {
    switch (msg.t) {
      case "start":
        if (p.id !== this.api.hostId()) this.api.error(p.id, "Only the host can start");
        else if (this.phase === "lobby") this.start();
        return true;
      case "give_cash": this.giveCash(p, msg.to, msg.amount); return true;
      case "transfer": this.transfer(p, msg.to, msg.amount); return true;
      case "atm":
      case "bank": this.atm(p, msg.action, msg.amount); return true;
      case "pay_debt": this.payDebt(p, msg.amount); return true;
    }
    return false;
  }

  // ---- cash (other modules: RoomApi take/give) ----

  take(pid: string, amount: number, reason: string): boolean {
    const p = this.api.player(pid);
    const n = whole(amount);
    if (!p || !n || n > p.cash) return false;
    p.cash -= n;
    this.changed(p, -n, reason);
    return true;
  }

  give(pid: string | null, amount: number, reason: string): void {
    const p = pid ? this.api.player(pid) : undefined;
    const n = whole(amount);
    if (!p || !n) return;
    p.cash += n;
    this.changed(p, n, reason);
  }

  /** Tell everyone; the state carries the saved money (state.saved) that host migration needs. */
  private changed(p: Player, delta = 0, reason = "") {
    if (delta) this.api.send(p.id, { t: "wallet", money: p.cash, delta, by: p.id, reason });
    this.api.send(null, { t: "player", player: pub(p) });
    this.api.sendState();
  }

  private giveCash(p: Player, toId: unknown, amount: unknown) {
    const to = typeof toId === "string" ? this.api.player(toId) : undefined;
    const n = whole(amount);
    if (!to || to === p || !to.connected || !n) return;
    if (Math.hypot(to.x - p.x, to.z - p.z) > GIVE_RANGE) return this.api.error(p.id, "Walk closer to them");
    if (n > p.cash) return this.api.error(p.id, "Not enough cash");
    p.cash -= n;
    to.cash += n;
    this.api.send(null, { t: "hand_over", from: p.id, to: to.id, amount: n });
    this.changed(p, -n, `gave ${to.name}`);
    this.changed(to, n, `from ${p.name}`);
  }

  private transfer(p: Player, toId: unknown, amount: unknown) {
    const to = typeof toId === "string" ? this.api.player(toId) : undefined;
    const n = whole(amount);
    if (!to || to === p || !n) return;
    if (n > p.bank) return this.api.error(p.id, "Not enough in the bank");
    p.bank -= n;
    to.bank += n;
    this.changed(p);
    this.changed(to);
  }

  private atm(p: Player, action: unknown, amount: unknown) {
    if (!ATMS.some((a) => Math.hypot(p.x - a.x, p.z - a.z) <= ATM_RANGE)) return this.api.error(p.id, "Walk up to an ATM");
    const n = whole(amount);
    if (!n) return;
    if (action === "deposit") {
      if (n > p.cash) return this.api.error(p.id, "Not enough cash");
      p.cash -= n;
      p.bank += n;
      this.changed(p, -n, "deposit");
    } else if (action === "withdraw") {
      if (n > p.bank) return this.api.error(p.id, "Not enough in the bank");
      p.bank -= n;
      p.cash += n;
      this.changed(p, n, "withdrawal");
    }
  }

  // ---- the shark ----

  private payDebt(p: Player, amount: unknown) {
    if (Math.hypot(p.x - SHARK_OFFICE.x, p.z - SHARK_OFFICE.z) > DEBT_RANGE) return this.api.error(p.id, "Walk into the shark's office");
    const n = Math.min(whole(amount), this.debt);
    if (!n) return;
    if (n > p.cash) return this.api.error(p.id, "Not enough cash");
    p.cash -= n;
    this.debt -= n;
    this.changed(p, -n, "paid the shark");
    this.afterDebt();
  }

  private afterDebt() {
    if (this.debt <= 0 && !this.cleared) {
      this.cleared = true;
      this.api.send(null, { t: "debt_cleared" });
      this.api.send(null, { t: "feed", text: "DEBT CLEARED! The shark tips his hat. The city is yours.", kind: "big" });
    }
    this.api.sendState();
  }

  /** The last 06:00 that has passed, as an in-game day number. */
  private collectDay(now: number) {
    const t = timeOfDay(this.api.mod<ClockModule>("clock").clock, now);
    return t.hour >= COLLECT_HOUR ? t.day : t.day - 1;
  }

  /** Morning collection: max($400, 4%) from banks, then cash, split evenly; a shortfall costs a fee and heat. */
  private collect(now: number) {
    const day = this.collectDay(now);
    if (day <= this.collectedDay) return;
    this.collectedDay = day;
    if (this.debt <= 0 || this.api.mod<SettingsModule>("settings").settings.shark === "off") return;
    const due = Math.min(this.debt, Math.max(COLLECT_MIN, Math.ceil(this.debt * COLLECT_RATE)));
    const crew = [...this.api.players()];
    let left = due;
    for (const field of ["bank", "cash"] as const) {
      let payers = crew.filter((q) => q[field] > 0);
      while (left > 0 && payers.length) {
        const share = Math.ceil(left / payers.length);
        for (const q of payers) {
          const n = Math.min(share, q[field], left);
          q[field] -= n;
          left -= n;
        }
        payers = payers.filter((q) => q[field] > 0);
      }
    }
    const fee = Math.ceil(left * LATE_FEE);
    this.debt += fee - (due - left);
    this.sharkHeat = left > 0 ? Math.min(MAX_HEAT, this.sharkHeat + 1) : Math.max(0, this.sharkHeat - 1);
    for (const q of crew) this.api.send(null, { t: "player", player: pub(q) });
    this.api.send(null, left > 0
      ? { t: "feed", text: `The shark came for $${due} and got $${due - left}. +$${fee} late fee. He's sending people.`, kind: "danger" }
      : { t: "feed", text: `The shark collected $${due}.`, kind: "info" });
    this.afterDebt();
  }

  // ---- phase ----

  private start() {
    this.phase = "playing";
    this.debt = Math.round(START_DEBT * SHARK_SCALE[this.api.mod<SettingsModule>("settings").settings.shark]);
    this.collectedDay = this.collectDay(this.api.now());
    this.nextEventAt = this.api.now() + nextEventDelayMs(() => this.api.rng(), 1);
    this.api.send(null, { t: "feed", text: "Out of the RV. The shark wants his money.", kind: "info" });
    this.api.sendState();
  }

  tick(now: number) {
    if (this.phase !== "playing") return;
    this.tickEvents(now);
    this.collect(now);
  }

  // ---- casino events ----

  private tickEvents(now: number) {
    if (this.event && !isEventActive(this.event, now)) {
      this.event = null;
      this.api.send(null, { t: "event", event: null });
      this.api.sendState();
    }
    if (this.event || now < this.nextEventAt) return;
    const rng = () => this.api.rng();
    const crew = [...this.api.players()].filter((q) => q.connected);
    const avgCash = crew.reduce((s, q) => s + q.cash, 0) / Math.max(1, crew.length);
    const ev = pickEvent(rng, now, { round: 1, money: avgCash, target: this.debt, brokeMode: false, last: this.lastEventKind });
    this.lastEventKind = ev.kind;
    this.event = ev;
    this.nextEventAt = ev.endsAt + nextEventDelayMs(rng, 1);
    this.api.send(null, { t: "event", event: ev });
    this.api.send(null, { t: "feed", text: `${ev.name}: ${ev.blurb}`, kind: "info" });
    // Wallet events (Tax Man, Lucky Penny) hit each player's own cash.
    for (const q of crew) {
      const d = walletEffect(ev, q.cash);
      if (d > 0) this.give(q.id, d, ev.name);
      else if (d < 0) this.take(q.id, -d, ev.name);
    }
    this.api.sendState();
  }
}
