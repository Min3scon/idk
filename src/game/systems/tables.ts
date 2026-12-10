// Tables: server table state -> 3D tables (cards, wheels, machines, horses, poker), dealer reactions, my bet results.

import { TABLES } from "../../../shared/layout";
import { handValue, type Table } from "../../../shared/protocol";
import { cardDeal } from "../../audio/music";
import { dealerReact, type DealerEvent } from "../../npc/dealers";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { dealerSpeak, dialogueCtx } from "./npc";

let ctx: GameCtx;
const lastPhase = new Map<string, string>();
const cardCounts = new Map<string, number>();
const lastMachineAt = new Map<string, number>();
let lastSeat: string | null = null;
let wasBroke = false;
const winStreak = { n: 0 };

/** Extra 3D renderers for newer table kinds (machines, horses, poker) register here. */
const tableViews: ((t: Table) => void)[] = [
  (t) => {
    const { machines3d, horseTrack, poker3d } = ctx.world;
    if (t.kind === "machine") machines3d.apply(t, ctx.net.serverNow());
    else if (t.kind === "horses") horseTrack.apply(t);
    else if (t.kind === "poker") poker3d.apply(t);
  },
];

function applyTable(t: Table) {
  const casino = ctx.world.casino;
  for (const view of tableViews) view(t);
  if (t.kind === "roulette") {
    casino.setRoulette(t.id, t.phase, t.result, t.deadline, ctx.net.serverNow());
    if (t.phase === "spinning" && lastPhase.get(t.id) !== "spinning") playSound("spin");
  } else if (t.kind === "blackjack") {
    const count = t.seats.reduce((n, s) => n + s.cards.length, t.dealer.length);
    if (count > (cardCounts.get(t.id) ?? 0)) cardDeal();
    cardCounts.set(t.id, count);
    casino.setBlackjackCards(t.id, t.seats.map((s) => s.cards), t.dealer);
  }
  reactToTable(t);
}

function react(t: Table, ev: DealerEvent, amount?: number, payout?: number) {
  const spot = TABLES.find((s) => s.id === t.id);
  const line = dealerReact(t.id, spot?.game ?? "", ev, { ...dialogueCtx(), amount, payout, streak: winStreak.n });
  if (line) dealerSpeak(t.id, line);
}

/** Achievements for one of MY bets settling: played + win/loss/push (amounts are net). */
function myResult(game: string, stake: number, back: number) {
  ctx.achieve({ type: "played", game });
  if (back > stake) ctx.achieve({ type: "win", game, amount: back - stake });
  else if (back < stake) {
    ctx.achieve({ type: "loss", game, amount: stake - back });
    if (stake - back >= 100) playSound("trombone"); // The House (ticket 19): a proper sad trombone for a real loss
  }
  else ctx.achieve({ type: "push", game });
}

/** Win, big win or loss for one stake, keeping the team's streak. */
function outcome(t: Table, stake: number, back: number) {
  if (back > stake) winStreak.n++;
  else if (back < stake) winStreak.n = 0;
  const ev: DealerEvent = back === stake ? "push" : back <= 0 ? "lose" : back >= stake * 10 ? "jackpot" : back >= stake * 5 || winStreak.n >= 3 ? "bigwin" : back > stake ? "win" : "lose";
  react(t, ev, stake, back);
}

function reactToTable(t: Table) {
  const myId = ctx.net.myId;
  if (t.kind === "machine") {
    const last = t.last;
    if (!last || last.at === lastMachineAt.get(t.id)) return;
    const first = !lastMachineAt.has(t.id);
    lastMachineAt.set(t.id, last.at);
    if (first) return; // don't comment on results from before we arrived
    if (last.playerId === myId) myResult(last.detail.game, last.amount, last.payout);
    if (last.detail.game === "crash" && last.payout === 0) react(t, "bust", last.amount, 0);
    else outcome(t, last.amount, last.payout);
    return;
  }
  const prev = lastPhase.get(t.id);
  if (prev === t.phase) return;
  lastPhase.set(t.id, t.phase);
  if (!prev) return;
  if (t.kind === "blackjack") {
    if (t.phase === "betting") react(t, "bet");
    else if (t.phase === "playing") react(t, "deal");
    else if (t.phase === "payout") {
      const seats = t.seats.filter((s) => s.playerId && s.bet > 0);
      if (!seats.length) return;
      const s = seats.find((x) => x.playerId === myId) ?? seats[0];
      const back = s.payout ?? 0;
      if (s.playerId === myId) {
        if (s.cards.length === 2 && handValue(s.cards) === 21) ctx.achieve({ type: "blackjack" });
        myResult("blackjack", s.bet, back);
      }
      if (s.cards.length === 2 && handValue(s.cards) === 21 && back > s.bet) react(t, "blackjack", s.bet, back);
      else if (handValue(s.cards) > 21) react(t, "bust", s.bet, 0);
      else outcome(t, s.bet, back);
    }
  } else if (t.kind === "roulette") {
    if (t.phase === "betting") react(t, "bet");
    else if (t.phase === "spinning") react(t, "deal");
    else if (t.phase === "result" && t.bets.length) {
      const stake = t.bets.reduce((n, b) => n + b.amount, 0);
      const back = Object.values(t.payouts).reduce((n, v) => n + v, 0);
      mySettle(t.kind, t.bets, t.payouts);
      outcome(t, stake, back);
    }
  } else if (t.kind === "poker") {
    if (t.phase === "deciding") react(t, "deal");
    else if (t.phase === "showdown") {
      const s = t.seats.find((x) => x.playerId === myId && x.ante > 0) ?? t.seats.find((x) => x.playerId && x.ante > 0);
      if (!s) return;
      if (s.playerId === myId) myResult("poker", s.ante + s.call, s.status === "folded" ? 0 : (s.payout ?? 0));
      if (s.status === "folded") react(t, "fold", s.ante, 0);
      else outcome(t, s.ante + s.call, s.payout ?? 0);
    }
  } else if (t.kind === "horses") {
    if (t.phase === "racing") react(t, "deal");
    else if (t.phase === "result" && t.bets.length) {
      const stake = t.bets.reduce((n, b) => n + b.amount, 0);
      const back = Object.values(t.payouts).reduce((n, v) => n + v, 0);
      mySettle(t.kind, t.bets, t.payouts);
      outcome(t, stake, back);
    }
  }
}

/** Roulette / horses: my total stake vs my payout this spin or race. */
function mySettle(game: string, bets: { playerId: string; amount: number }[], payouts: Record<string, number>) {
  const myId = ctx.net.myId;
  const stake = bets.filter((b) => b.playerId === myId).reduce((n, b) => n + b.amount, 0);
  if (stake > 0) myResult(game, stake, payouts[myId] ?? 0);
}

export const tablesSystem: System = {
  name: "tables",
  init(c) {
    ctx = c;
  },
  update() {
    if (!ctx.net) return;
    const st = ctx.net.state;
    // Roulette wheels follow the server clock.
    for (const tb of st.tables) if (tb.kind === "roulette") ctx.world.casino.setRoulette(tb.id, tb.phase, tb.result, tb.deadline, ctx.net.serverNow());
    if (st.brokeMode && !wasBroke) {
      // Whoever's dealing to you has opinions about your finances.
      const t = st.tables.find((x) => x.id === ctx.mySeat()?.table) ?? st.tables.find((x) => x.kind === "blackjack");
      if (t) react(t, "broke");
    }
    wasBroke = st.brokeMode;
  },
  onMessage(m) {
    switch (m.t) {
      case "welcome":
        for (const tb of m.state.tables) applyTable(tb);
        break;
      case "table":
        applyTable(m.table);
        break;
      case "player": {
        const p = m.player;
        if (p.id !== ctx.net.myId) break;
        if (p.seat) {
          const spot = TABLES.find((t) => t.id === p.seat!.table);
          const seat = spot?.seats[p.seat.seat];
          if (spot && seat) {
            const t = ctx.net.state.tables.find((x) => x.id === spot.id);
            if (t && lastSeat !== spot.id) react(t, "sit");
            if (lastSeat !== spot.id) ctx.bus.emit("sat", spot.id);
          }
        } else if (lastSeat) {
          const t = ctx.net.state.tables.find((x) => x.id === lastSeat);
          if (t) react(t, "leave");
        }
        lastSeat = p.seat?.table ?? null;
        break;
      }
    }
  },
};
