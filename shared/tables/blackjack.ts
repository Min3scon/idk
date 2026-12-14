// Multiplayer blackjack: one shared dealer, up to 5 seats, 6-deck shoe. Play money only.
// Runs on the server (pure logic, no Node/DOM). See shared/tables/types.ts for the host contract.

import type { BjSeat, BlackjackTable, ClientMsg } from "../protocol";
import { handValue } from "../protocol";
import type { TableSpot } from "../layout";
import type { TableHost, TableLogic } from "./types";

export const BJ_BET_MS = 12_000;
export const BJ_TURN_MS = 20_000;
export const BJ_DEALER_STEP_MS = 700;
export const BJ_PAYOUT_MS = 4_000;
export const BJ_MIN_BET = 10;
const DECKS = 6;
const BIG = 250;

const emptySeat = (): BjSeat => ({ playerId: null, bet: 0, cards: [], status: "empty", doubled: false, payout: null });

export class BlackjackLogic implements TableLogic {
  readonly state: BlackjackTable;
  private shoe: number[] = [];
  private hole = -1;
  /** Seats whose player got up mid-hand: the hand still settles to them (seat index -> player id). */
  private gone = new Map<number, string>();

  constructor(
    spot: TableSpot,
    private host: TableHost,
  ) {
    this.state = { kind: "blackjack", id: spot.id, phase: "betting", seats: Array.from({ length: Math.min(5, spot.seats.length || 5) }, emptySeat), dealer: [], turn: -1, deadline: 0 };
    this.shuffle();
  }

  private shuffle() {
    const s: number[] = [];
    for (let d = 0; d < DECKS; d++) for (let c = 0; c < 52; c++) s.push(c);
    for (let i = s.length - 1; i > 0; i--) {
      const j = Math.floor(this.host.rng() * (i + 1));
      [s[i], s[j]] = [s[j], s[i]];
    }
    this.shoe = s;
  }

  /** Test helper: the next cards drawn will be exactly these, in order. */
  rig(cards: number[]) {
    this.shuffle();
    this.shoe.push(...[...cards].reverse());
  }

  private draw(): number {
    if (this.shoe.length === 0) this.shuffle();
    return this.shoe.pop()!;
  }

  private send() {
    this.host.broadcast(this.state);
  }

  private seatOf(playerId: string) {
    return this.state.seats.findIndex((s) => s.playerId === playerId);
  }

  sit(playerId: string): number {
    const existing = this.seatOf(playerId);
    if (existing >= 0) return existing;
    const i = this.state.seats.findIndex((s) => s.playerId === null && s.bet === 0 && s.cards.length === 0);
    if (i < 0) return -1;
    this.state.seats[i] = { ...emptySeat(), playerId, status: "waiting" };
    this.send();
    return i;
  }

  leave(playerId: string): void {
    const i = this.seatOf(playerId);
    if (i < 0) return;
    const seat = this.state.seats[i];
    const inHand = seat.cards.length > 0 && (this.state.phase === "playing" || this.state.phase === "dealer");
    if (!inHand) {
      // Betting (stake forfeited) or payout already settled: just free the seat.
      this.state.seats[i] = emptySeat();
      if (this.state.phase === "betting") this.maybeEndBetting();
      this.send();
      return;
    }
    // Mid-hand: auto-stand, the hand still settles to whoever played it (Z22: it used to pay no one).
    this.gone.set(i, playerId);
    seat.playerId = null;
    if (seat.status === "playing") {
      seat.status = "stood";
      if (this.state.turn === i) this.nextTurn();
    }
    this.send();
  }

  handle(playerId: string, msg: ClientMsg): string | null {
    const i = this.seatOf(playerId);
    if (msg.t === "bj_bet") {
      if (i < 0) return "Sit down first to bet.";
      if (!this.host.canBet()) return "Bets are closed right now.";
      if (this.state.phase !== "betting") return "Wait for the next round to bet.";
      const seat = this.state.seats[i];
      if (seat.status === "bet") return "You already bet this round.";
      const amount = msg.amount;
      if (!Number.isInteger(amount) || amount < BJ_MIN_BET) return `Minimum bet is ${BJ_MIN_BET}.`;
      if (!this.host.take(playerId, amount, "blackjack bet")) return "The wallet can't cover that bet!";
      seat.bet = amount;
      seat.status = "bet";
      if (this.state.deadline === 0) this.state.deadline = this.host.now() + BJ_BET_MS;
      if (!this.maybeEndBetting()) this.send();
      return null;
    }
    if (msg.t === "bj_action") {
      if (i < 0) return "You are not seated here.";
      if (this.state.phase !== "playing" || this.state.turn !== i) return "It's not your turn.";
      const seat = this.state.seats[i];
      if (msg.action === "hit") {
        seat.cards.push(this.draw());
        const v = handValue(seat.cards);
        if (v > 21) seat.status = "bust";
        else if (v === 21) seat.status = "stood";
        if (seat.status !== "playing") this.nextTurn();
        else this.state.deadline = this.host.now() + BJ_TURN_MS;
      } else if (msg.action === "stand") {
        seat.status = "stood";
        this.nextTurn();
      } else if (msg.action === "double") {
        if (seat.cards.length !== 2 || seat.doubled) return "You can only double on your first two cards.";
        if (!this.host.take(playerId, seat.bet, "blackjack double")) return "The wallet can't cover the double!";
        seat.bet *= 2;
        seat.doubled = true;
        seat.cards.push(this.draw());
        seat.status = handValue(seat.cards) > 21 ? "bust" : "stood";
        this.nextTurn();
      } else return "Unknown action.";
      this.send();
      return null;
    }
    return null;
  }

  /** Ends betting early when every seated player has bet. Returns true if it dealt (and broadcast). */
  private maybeEndBetting(): boolean {
    const seated = this.state.seats.filter((s) => s.playerId !== null);
    if (seated.length > 0 && seated.every((s) => s.status === "bet")) {
      this.deal();
      return true;
    }
    return false;
  }

  private deal() {
    const st = this.state;
    if (this.shoe.length < DECKS * 52 * 0.25) this.shuffle();
    const players = st.seats.filter((s) => s.status === "bet");
    if (players.length === 0) {
      st.deadline = 0;
      this.send();
      return;
    }
    for (let r = 0; r < 2; r++) for (const s of players) s.cards.push(this.draw());
    const up = this.draw();
    this.hole = this.draw();
    st.dealer = [up, -1];
    for (const s of players) s.status = handValue(s.cards) === 21 ? "blackjack" : "playing";
    // Dealer peeks for blackjack.
    if (handValue([up, this.hole]) === 21) {
      st.dealer = [up, this.hole];
      for (const s of players) if (s.status === "playing") s.status = "stood";
      this.settle();
      return;
    }
    st.phase = "playing";
    st.turn = -1;
    this.nextTurn();
    this.send();
  }

  private nextTurn() {
    const st = this.state;
    for (let i = st.turn + 1; i < st.seats.length; i++) {
      if (st.seats[i].status === "playing") {
        st.turn = i;
        st.deadline = this.host.now() + BJ_TURN_MS;
        return;
      }
    }
    st.turn = -1;
    st.phase = "dealer";
    st.dealer = [st.dealer[0], this.hole];
    st.deadline = this.host.now() + BJ_DEALER_STEP_MS;
  }

  private settle() {
    const st = this.state;
    const d = handValue(st.dealer);
    const dealerBj = st.dealer.length === 2 && d === 21;
    for (const [i, s] of st.seats.entries()) {
      if (s.bet <= 0 || s.cards.length === 0) continue;
      const pid = s.playerId ?? this.gone.get(i) ?? null;
      const v = handValue(s.cards);
      let pay = 0;
      if (s.status === "bust") pay = 0;
      else if (s.status === "blackjack") pay = dealerBj ? s.bet : Math.floor(s.bet * 2.5);
      else if (dealerBj) pay = 0;
      else if (d > 21 || v > d) pay = s.bet * 2;
      else if (v === d) pay = s.bet;
      s.payout = pay;
      if (pay > 0) this.host.give(pid, pay, "blackjack payout");
      const net = pay - s.bet;
      const who = pid ? this.host.nameOf(pid) : "Someone";
      if (net >= BIG) this.host.feed(`${who} won ${net} at blackjack!`, s.status === "blackjack" ? "big" : "win");
      else if (net <= -BIG) this.host.feed(`${who} lost ${-net} at blackjack`, "loss");
    }
    st.phase = "payout";
    st.turn = -1;
    st.deadline = this.host.now() + BJ_PAYOUT_MS;
    this.send();
  }

  private newRound() {
    const st = this.state;
    st.phase = "betting";
    st.dealer = [];
    st.turn = -1;
    st.deadline = 0;
    this.gone.clear();
    this.hole = -1;
    st.seats = st.seats.map((s) => (s.playerId ? { ...emptySeat(), playerId: s.playerId, status: "waiting" } : emptySeat()));
    this.send();
  }

  tick(): void {
    const st = this.state;
    const now = this.host.now();
    if (st.deadline === 0 || now < st.deadline) return;
    if (st.phase === "betting") this.deal();
    else if (st.phase === "playing") {
      const seat = st.seats[st.turn];
      if (seat && seat.status === "playing") seat.status = "stood";
      this.nextTurn();
      this.send();
    } else if (st.phase === "dealer") {
      const needsDraw = st.seats.some((s) => s.status === "stood");
      if (needsDraw && handValue(st.dealer) < 17) {
        st.dealer.push(this.draw());
        st.deadline = now + BJ_DEALER_STEP_MS;
        this.send();
      } else this.settle();
    } else if (st.phase === "payout") this.newRound();
  }

  reset(): void {
    this.newRound();
  }
}

export function createBlackjack(spot: TableSpot, host: TableHost): TableLogic {
  return new BlackjackLogic(spot, host);
}
