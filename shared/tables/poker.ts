// Casino Hold'em: every seated player against the house dealer, with shared community cards. Play money only.
// Co-op note: the host broadcasts ONE state to everyone, so hole cards are visible to all players. That's
// intended: everyone plays against the house with the same wallet, so teammates can advise each other.

import type { ClientMsg, PokerSeat, PokerTable } from "../protocol";
import type { TableSpot } from "../layout";
import type { TableHost, TableLogic } from "./types";
import { compare, evaluate } from "./poker-eval";

export const PK_ANTE_MS = 15_000;
export const PK_DECIDE_MS = 20_000;
export const PK_SHOWDOWN_MS = 6_000;
export const PK_MIN_ANTE = 10;
/** Z20: the real Casino Hold'em ante table (straight or less 1:1, flush 2:1, full house 3:1, quads 10:1, straight flush 20:1, royal 100:1), also when the dealer doesn't qualify. */
export const PK_ANTE_PAYS = [1, 1, 1, 1, 1, 2, 3, 10, 20, 100];
const BIG = 300;

const emptySeat = (): PokerSeat => ({ playerId: null, ante: 0, call: 0, cards: [], status: "empty", payout: null, hand: null });

/** Shuffled 52-card deck. */
export function shuffledDeck(rng: () => number): number[] {
  const d = Array.from({ length: 52 }, (_, i) => i);
  for (let i = d.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [d[i], d[j]] = [d[j], d[i]];
  }
  return d;
}

/** Dealer qualifies with a pair of 4s or better. */
export function dealerQualifies(cards: number[]): boolean {
  const h = evaluate(cards);
  return h.rank >= 2 || (h.rank === 1 && h.score[1] >= 4);
}

export interface PokerOptions {
  /** Deck to deal from (cards are drawn from the front: holes seat by seat, then 5 board, then 2 dealer). For tests. */
  deck?: () => number[];
}

export function createPoker(spot: TableSpot, host: TableHost, opts: PokerOptions = {}): TableLogic {
  const state: PokerTable = {
    kind: "poker", id: spot.id, phase: "ante", deadline: 0,
    seats: Array.from({ length: Math.min(5, spot.seats.length || 5) }, emptySeat),
    board: [], dealer: [], dealerHand: null, dealerQualifies: null,
  };
  // Real cards; the state shows -1 for the hidden ones.
  let board: number[] = [];
  let dealer: number[] = [];
  /** Players who left mid-hand: their seat stays until the hand resolves. */
  const leaving = new Set<string>();

  const send = () => host.broadcast(state);
  const seatOf = (pid: string) => state.seats.findIndex((s) => s.playerId === pid);

  function newRound() {
    for (const s of state.seats) {
      if (s.playerId && leaving.has(s.playerId)) s.playerId = null;
      Object.assign(s, { ante: 0, call: 0, cards: [], payout: null, hand: null, status: s.playerId ? "waiting" : "empty" });
    }
    leaving.clear();
    Object.assign(state, { phase: "ante", deadline: 0, board: [], dealer: [], dealerHand: null, dealerQualifies: null });
    board = [];
    dealer = [];
  }

  function deal() {
    const deck = opts.deck ? opts.deck() : shuffledDeck(() => host.rng());
    let k = 0;
    for (const s of state.seats) {
      if (s.status === "ante") {
        s.cards = [deck[k++], deck[k++]];
        s.status = "deciding";
      } else if (s.playerId) s.status = "waiting";
    }
    board = deck.slice(k, k + 5);
    dealer = deck.slice(k + 5, k + 7);
    state.board = [board[0], board[1], board[2], -1, -1];
    state.dealer = [-1, -1];
    state.phase = "deciding";
    state.deadline = host.now() + PK_DECIDE_MS;
  }

  function showdown() {
    for (const s of state.seats) if (s.status === "deciding") { s.status = "folded"; s.payout = 0; }
    state.board = [...board];
    state.dealer = [...dealer];
    const dHand = evaluate([...dealer, ...board]);
    const qualifies = dealerQualifies([...dealer, ...board]);
    state.dealerHand = dHand.name;
    state.dealerQualifies = qualifies;
    for (const s of state.seats) {
      if (s.status === "folded") { s.hand = evaluate([...s.cards, ...board]).name; s.payout = 0; continue; }
      if (s.status !== "called") continue;
      const h = evaluate([...s.cards, ...board]);
      s.hand = h.name;
      let pay = 0;
      let msg = "";
      if (!qualifies) { pay = s.ante * (1 + PK_ANTE_PAYS[h.rank]) + s.call; msg = "dealer didn't qualify"; }
      else {
        const c = compare(h, dHand);
        if (c > 0) { pay = s.ante * (1 + PK_ANTE_PAYS[h.rank]) + s.call * 2; msg = `${h.name} beats the dealer`; }
        else if (c === 0) { pay = s.ante + s.call; msg = "tie with the dealer"; }
        else msg = `dealer's ${dHand.name} wins`;
      }
      s.payout = pay;
      if (pay > 0) host.give(s.playerId, pay, `poker: ${msg}`);
      const stake = s.ante + s.call;
      const who = s.playerId ? host.nameOf(s.playerId) : "Someone";
      if (pay - stake >= BIG || h.rank >= 7) host.feed(`🃏 ${who} wins $${pay} at poker with ${h.name}!`, "big");
      else if (pay === 0 && stake >= BIG) host.feed(`🃏 ${who} lost $${stake} to the poker dealer`, "loss");
    }
    state.phase = "showdown";
    state.deadline = host.now() + PK_SHOWDOWN_MS;
  }

  return {
    state,
    sit(playerId) {
      const existing = seatOf(playerId);
      if (existing >= 0) { leaving.delete(playerId); return existing; }
      const i = state.seats.findIndex((s) => !s.playerId);
      if (i < 0) return -1;
      Object.assign(state.seats[i], { ...emptySeat(), playerId, status: "waiting" });
      send();
      return i;
    },
    leave(playerId) {
      const i = seatOf(playerId);
      if (i < 0) return;
      const s = state.seats[i];
      if (state.phase === "ante" || s.status === "waiting") {
        if (s.ante > 0) host.give(playerId, s.ante, "poker: ante returned"); // nothing dealt yet
        state.seats[i] = emptySeat();
        if (state.phase === "ante" && !state.seats.some((x) => x.status === "ante")) state.deadline = 0;
      } else {
        // Hand in progress: an undecided hand folds, a called hand still plays out into the shared wallet.
        if (s.status === "deciding") { s.status = "folded"; s.payout = 0; }
        leaving.add(playerId);
        if (state.phase === "deciding" && !state.seats.some((x) => x.status === "deciding")) showdown();
      }
      send();
    },
    handle(playerId, msg: ClientMsg) {
      const i = seatOf(playerId);
      if (i < 0) return "Sit at the table first";
      const s = state.seats[i];
      if (msg.t === "pk_ante") {
        if (!host.canBet()) return "Betting is closed";
        if (state.phase !== "ante") return "Wait for the next hand";
        if (s.ante > 0) return "You already anted";
        const amount = msg.amount;
        if (!Number.isInteger(amount) || amount < PK_MIN_ANTE) return `Minimum ante is $${PK_MIN_ANTE}`;
        if (!host.take(playerId, amount, "poker ante")) return "Not enough money in the wallet";
        s.ante = amount;
        s.status = "ante";
        if (!state.deadline) state.deadline = host.now() + PK_ANTE_MS;
        if (state.seats.every((x) => !x.playerId || x.status === "ante")) deal();
        send();
        return null;
      }
      if (msg.t === "pk_action") {
        if (state.phase !== "deciding" || s.status !== "deciding") return "Nothing to decide right now";
        if (msg.action === "call") {
          if (!host.take(playerId, s.ante * 2, "poker call")) return "Not enough money to call";
          s.call = s.ante * 2;
          s.status = "called";
        } else if (msg.action === "fold") {
          s.status = "folded";
          s.payout = 0;
        } else return "Unknown action";
        if (!state.seats.some((x) => x.status === "deciding")) showdown();
        send();
        return null;
      }
      return null;
    },
    tick() {
      const now = host.now();
      if (state.phase === "ante" && state.deadline && now >= state.deadline) {
        if (state.seats.some((s) => s.status === "ante")) deal();
        else state.deadline = 0;
        send();
      } else if (state.phase === "deciding" && now >= state.deadline) {
        showdown();
        send();
      } else if (state.phase === "showdown" && now >= state.deadline) {
        newRound();
        send();
      }
    },
    reset() {
      newRound();
      send();
    },
  };
}
