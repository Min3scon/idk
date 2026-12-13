// European single-zero roulette, up to 8 seats. Play money only.

import type { ClientMsg, RouletteBet, RouletteTable } from "../protocol";
import { RED_NUMBERS } from "../protocol";
import { tableMax, type TableSpot } from "../layout";
import type { TableHost, TableLogic } from "./types";

export const RL_BET_MS = 15_000;
export const RL_SPIN_MS = 6_000;
export const RL_RESULT_MS = 4_000;
export const RL_MIN_BET = 10;
const BIG = 250;

/** Total returned for a winning bet (stake included), 0 if it lost. */
export function roulettePayout(bet: RouletteBet, amount: number, n: number): number {
  const red = RED_NUMBERS.includes(n);
  let win = false;
  switch (bet.kind) {
    case "number":
      return bet.n === n ? amount * 36 : 0;
    case "red":
      win = n !== 0 && red;
      break;
    case "black":
      win = n !== 0 && !red;
      break;
    case "even":
      win = n !== 0 && n % 2 === 0;
      break;
    case "odd":
      win = n % 2 === 1;
      break;
    case "low":
      win = n >= 1 && n <= 18;
      break;
    case "high":
      win = n >= 19;
      break;
  }
  return win ? amount * 2 : 0;
}

function validBet(b: RouletteBet): boolean {
  if (!b || typeof b !== "object") return false;
  if (b.kind === "number") return Number.isInteger(b.n) && b.n >= 0 && b.n <= 36;
  return ["red", "black", "even", "odd", "low", "high"].includes(b.kind);
}

export class RouletteLogic implements TableLogic {
  readonly state: RouletteTable;

  constructor(
    spot: TableSpot,
    private host: TableHost,
  ) {
    this.state = { kind: "roulette", id: spot.id, phase: "betting", seats: Array.from({ length: Math.min(8, spot.seats.length || 8) }, () => null), bets: [], result: null, payouts: {}, deadline: host.now() + RL_BET_MS };
  }

  private send() {
    this.host.broadcast(this.state);
  }

  sit(playerId: string): number {
    const existing = this.state.seats.indexOf(playerId);
    if (existing >= 0) return existing;
    const i = this.state.seats.indexOf(null);
    if (i < 0) return -1;
    this.state.seats[i] = playerId;
    this.send();
    return i;
  }

  leave(playerId: string): void {
    const i = this.state.seats.indexOf(playerId);
    if (i < 0) return;
    this.state.seats[i] = null; // placed bets stay on the table and still pay into the shared wallet
    this.send();
  }

  handle(playerId: string, msg: ClientMsg): string | null {
    if (msg.t !== "rl_bet") return null;
    if (!this.state.seats.includes(playerId)) return "Sit down first to bet.";
    if (!this.host.canBet()) return "Bets are closed right now.";
    if (this.state.phase !== "betting") return "No more bets! Wait for the next spin.";
    if (!validBet(msg.bet)) return "Invalid bet.";
    if (!Number.isInteger(msg.amount) || msg.amount < RL_MIN_BET) return `Minimum bet is ${RL_MIN_BET}.`;
    const mine = this.state.bets.reduce((a, b) => a + (b.playerId === playerId ? b.amount : 0), 0), max = tableMax(this.state.id);
    if (mine + msg.amount > max) return `Table max $${max.toLocaleString("en-US")} a spin.`;
    if (!this.host.take(playerId, msg.amount, "roulette bet")) return "The wallet can't cover that bet!";
    this.state.bets.push({ playerId, bet: msg.bet.kind === "number" ? { kind: "number", n: msg.bet.n } : { kind: msg.bet.kind }, amount: msg.amount });
    this.send();
    return null;
  }

  tick(): void {
    const st = this.state;
    const now = this.host.now();
    if (now < st.deadline) return;
    if (st.phase === "betting") {
      if (st.bets.length === 0) {
        st.deadline = now + RL_BET_MS;
      } else {
        st.phase = "spinning";
        st.result = Math.floor(this.host.rng() * 37) % 37;
        st.payouts = {};
        st.deadline = now + RL_SPIN_MS;
      }
      this.send();
    } else if (st.phase === "spinning") {
      const n = st.result ?? 0;
      const payouts: Record<string, number> = {};
      const staked: Record<string, number> = {};
      for (const b of st.bets) {
        const p = roulettePayout(b.bet, b.amount, n);
        payouts[b.playerId] = (payouts[b.playerId] ?? 0) + p;
        staked[b.playerId] = (staked[b.playerId] ?? 0) + b.amount;
      }
      for (const [pid, p] of Object.entries(payouts)) {
        if (p > 0) this.host.give(pid, p, "roulette payout");
        const net = p - staked[pid];
        if (net >= BIG) this.host.feed(`${this.host.nameOf(pid)} won ${net} on ${n}!`, net >= BIG * 4 ? "big" : "win");
        else if (net <= -BIG) this.host.feed(`${this.host.nameOf(pid)} lost ${-net} at roulette`, "loss");
      }
      st.payouts = payouts;
      st.phase = "result";
      st.deadline = now + RL_RESULT_MS;
      this.send();
    } else {
      st.phase = "betting";
      st.bets = [];
      st.deadline = now + RL_BET_MS;
      this.send();
    }
  }

  reset(): void {
    const st = this.state;
    st.phase = "betting";
    st.bets = [];
    st.payouts = {};
    st.result = null;
    st.deadline = this.host.now() + RL_BET_MS;
    this.send();
  }
}

export function createRoulette(spot: TableSpot, host: TableHost): TableLogic {
  return new RouletteLogic(spot, host);
}
