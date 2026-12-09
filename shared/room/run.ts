// The run: lobby -> playing -> gameover, the ONE shared wallet, round targets, savings, bankruptcy and
// casino events. take/give are the only wallet mutators (besides the Piggy Bank and the Tax Man).

import type { ClientMsg, RoomState } from "../protocol";
import { BANK_INTEREST } from "../layout";
import { isEventActive, nextEventDelayMs, pickEvent, walletEffect, type CasinoEvent } from "../events";
import { num, type Player, type RoomApi, type RoomModule } from "./module";
import type { TablesModule } from "./tables";
import type { CarsModule } from "./cars";

export type RunClientMsg = { t: "start" }; // host: start the run (lobby) or restart (gameover)

export type RunServerMsg =
  | { t: "wallet"; money: number; delta: number; by: string | null; reason: string }
  /** A casino event started (or ended: null). */
  | { t: "event"; event: CasinoEvent | null };

export const START_MONEY = 1000;
export const START_TARGET = 2000;
export const ROUND_MS = 180_000;
export const BANKRUPT_BELOW = 10;

/** What a new host restores (the run fields of src/net/migrate.ts RunSnapshot, already validated there). */
type RunSave = Pick<RoomState, "phase" | "money" | "target" | "round" | "brokeMode" | "stats" | "bestRound" | "endReason" | "savings"> & { remainingMs: number };

export class RunModule implements RoomModule {
  name = "run";
  private api!: RoomApi;
  phase: RoomState["phase"] = "lobby";
  money = START_MONEY;
  target = START_TARGET;
  round = 0;
  roundEndsAt = 0;
  brokeMode = false;
  savings = 0;
  event: CasinoEvent | null = null;
  nextEventAt = 0;
  private lastEventKind: CasinoEvent["kind"] | undefined;
  stats = { won: 0, lost: 0, peak: START_MONEY, challenges: 0 };
  bestRound = 0;
  endReason: RoomState["endReason"] = "";

  init(api: RoomApi) {
    this.api = api;
  }

  state(): Partial<RoomState> {
    return {
      phase: this.phase, money: this.money, target: this.target, round: this.round,
      roundEndsAt: this.roundEndsAt, brokeMode: this.brokeMode, stats: { ...this.stats },
      savings: this.savings, event: this.event, bestRound: this.bestRound, endReason: this.endReason,
    };
  }

  handle(p: Player, msg: ClientMsg): boolean {
    if (msg.t !== "start") return false;
    if (p.id !== this.api.hostId()) this.api.error(p.id, "Only the host can start");
    else if (this.phase !== "playing") this.startRun();
    return true;
  }

  // ---- wallet ----

  take(pid: string, amount: number, reason: string): boolean {
    if (this.phase !== "playing" || !num(amount) || amount <= 0 || amount > this.money) return false;
    amount = Math.floor(amount);
    this.money -= amount;
    this.stats.lost += amount;
    this.api.send(null, { t: "wallet", money: this.money, delta: -amount, by: pid, reason });
    this.afterMoney();
    return true;
  }

  give(pid: string | null, amount: number, reason: string): void {
    if (!num(amount) || amount <= 0) return;
    amount = Math.floor(amount);
    this.money += amount;
    this.stats.won += amount;
    this.stats.peak = Math.max(this.stats.peak, this.money);
    this.api.send(null, { t: "wallet", money: this.money, delta: amount, by: pid, reason });
    this.afterMoney();
  }

  afterMoney() {
    const broke = this.phase === "playing" && this.money + this.savings < this.target * 0.25;
    if (broke !== this.brokeMode) {
      this.brokeMode = broke;
      if (broke) this.api.send(null, { t: "feed", text: "BROKE MODE: emergency challenges pay triple!", kind: "danger" });
    }
    this.api.sendState();
  }

  // ---- run ----

  private startRun() {
    const tables = this.api.mod<TablesModule>("tables");
    tables.reset();
    this.phase = "playing";
    this.money = START_MONEY;
    this.savings = 0;
    this.api.mod<CarsModule>("cars").clear();
    this.event = null;
    this.nextEventAt = this.api.now() + nextEventDelayMs(() => this.api.rng(), 1);
    this.target = START_TARGET;
    this.round = 1;
    for (const q of this.api.players()) q.roundChallenges = 0;
    this.roundEndsAt = this.api.now() + ROUND_MS;
    this.brokeMode = false;
    this.endReason = "";
    this.stats = { won: 0, lost: 0, peak: START_MONEY, challenges: 0 };
    this.bestRound = Math.max(this.bestRound, 1);
    for (const p of this.api.players()) p.challenge = null;
    this.api.send(null, { t: "feed", text: `Round 1! Target ${this.target}`, kind: "info" });
    this.api.sendState();
    tables.broadcast();
  }

  private gameOver(reason: "bankrupt" | "missed_target") {
    const tables = this.api.mod<TablesModule>("tables");
    this.phase = "gameover";
    this.endReason = reason;
    this.roundEndsAt = 0;
    this.event = null;
    this.brokeMode = false;
    tables.reset();
    for (const p of this.api.players()) p.challenge = null;
    this.api.send(null, {
      t: "feed",
      text: reason === "bankrupt" ? "BANKRUPT! The wallet is empty. Game over." : `Missed the target of ${this.target}. Game over.`,
      kind: "danger",
    });
    this.api.sendState();
    tables.broadcast();
  }

  private endRound() {
    if (this.money + this.savings >= this.target) {
      if (this.savings > 0) {
        const interest = Math.floor(this.savings * BANK_INTEREST);
        this.savings += interest;
        if (interest > 0) this.api.send(null, { t: "feed", text: `The Piggy Bank paid ${interest} interest. The raccoon looks annoyed.`, kind: "win" });
      }
      this.round++;
      for (const q of this.api.players()) q.roundChallenges = 0;
      this.target = Math.ceil((this.target * 1.6) / 100) * 100;
      this.roundEndsAt = this.api.now() + ROUND_MS;
      this.bestRound = Math.max(this.bestRound, this.round);
      this.api.send(null, { t: "feed", text: `Round ${this.round}! Target ${this.target}`, kind: "big" });
      this.afterMoney(); // re-evaluates broke mode against the new target and sends state
    } else this.gameOver("missed_target");
  }

  tick(now: number) {
    if (this.phase !== "playing") return;
    this.tickEvents(now);
    if (this.money + this.savings < BANKRUPT_BELOW && this.api.mod<TablesModule>("tables").noStakesPending()) this.gameOver("bankrupt");
    else if (now >= this.roundEndsAt) this.endRound();
  }

  /** P2P host migration: put a fresh room back into the saved run (before anyone joins, so "welcome" carries it). */
  restoreRun(data: unknown) {
    const s = data as RunSave;
    const now = this.api.now();
    this.phase = s.phase;
    this.money = s.money;
    this.target = s.target;
    this.round = s.round;
    this.roundEndsAt = s.phase === "playing" ? now + s.remainingMs : 0;
    this.brokeMode = s.phase === "playing" && s.brokeMode;
    this.stats = { ...s.stats };
    this.bestRound = s.bestRound;
    this.endReason = s.endReason;
    if (typeof s.savings === "number") this.savings = s.savings;
    // No event running, and don't fire one on the restored room's first tick: next one after a normal delay.
    this.event = null;
    this.nextEventAt = now + nextEventDelayMs(() => this.api.rng(), Math.max(1, this.round));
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
    const ev = pickEvent(rng, now, { round: this.round, money: this.money, target: this.target, brokeMode: this.brokeMode, last: this.lastEventKind });
    this.lastEventKind = ev.kind;
    this.event = ev;
    this.nextEventAt = ev.endsAt + nextEventDelayMs(rng, this.round);
    this.api.send(null, { t: "event", event: ev });
    this.api.send(null, { t: "feed", text: `${ev.name}: ${ev.blurb}`, kind: "info" });
    const d = walletEffect(ev, this.money);
    if (d > 0) this.give(null, d, ev.name);
    else if (d < 0) {
      // The Tax Man only touches the wallet, never the Piggy Bank.
      const amt = Math.min(this.money, Math.floor(-d));
      this.money -= amt;
      this.api.send(null, { t: "wallet", money: this.money, delta: -amt, by: null, reason: ev.name });
      this.afterMoney();
    } else this.api.sendState();
  }
}
