// Bottom-docked overlay for a casino table (blackjack or roulette). Play money only.
import "./table-panel.css";
import type { BjSeat, BlackjackTable, RouletteBet, RouletteTable } from "../../shared/protocol";
import { cardRank, cardSuit, handValue, isRed, RED_NUMBERS } from "../../shared/protocol";
import type { Net } from "../net/types";
import { seatName } from "../../shared/tables/gamblers";
import { tableMax } from "../../shared/layout";

const CHIPS = [10, 50, 100, 250, 500];
const HL_CHIPS = [1_000, 5_000, 10_000, 25_000];

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => n.toLocaleString("en-US");
const numColor = (n: number) => (n === 0 ? "green" : RED_NUMBERS.includes(n) ? "red" : "black");
const betLabel = (b: RouletteBet) => (b.kind === "number" ? `#${b.n}` : { red: "Red", black: "Black", even: "Even", odd: "Odd", low: "1–18", high: "19–36" }[b.kind]);
const betKey = (b: RouletteBet) => (b.kind === "number" ? `n${b.n}` : b.kind);

function cardHtml(c: number, i: number): string {
  if (c < 0) return `<div class="tp-card tp-back" style="--i:${i}"></div>`;
  const red = isRed(c) ? " tp-cred" : "";
  return `<div class="tp-card${red}" style="--i:${i}"><span class="tp-rank">${cardRank(c)}</span><span class="tp-suit">${cardSuit(c)}</span></div>`;
}

export function openTablePanel(root: HTMLElement, tableId: string, net: Net): () => void {
  const el = document.createElement("div");
  el.className = "tp-panel";
  el.innerHTML = `<div class="tp-head"><div class="tp-title"></div><div class="tp-timer"><div class="tp-timer-text"></div><div class="tp-bar"><div class="tp-bar-fill"></div></div></div><div class="tp-head-btns"><button class="tp-btn tp-leave" data-act="leave">Leave table</button><button class="tp-btn tp-close" data-act="close" title="Close (Esc)">Close</button></div></div><div class="tp-body"></div><div class="tp-toast"></div>`;
  root.appendChild(el);
  const body = el.querySelector<HTMLElement>(".tp-body")!;
  const title = el.querySelector<HTMLElement>(".tp-title")!;
  const timerText = el.querySelector<HTMLElement>(".tp-timer-text")!;
  const barFill = el.querySelector<HTMLElement>(".tp-bar-fill")!;
  const toast = el.querySelector<HTMLElement>(".tp-toast")!;

  let pendingBet = 0;
  let chip = 10;
  let lastKey = "";
  let toastTimer = 0;
  let closed = false;
  const history: number[] = [];
  let recorded = false;
  /** Blackjack: the last hand's dealer total and my result, shown while the next round takes bets (payout lasts 4 s). */
  let lastHand = "";
  let phaseStart = { key: "", at: 0 };

  type CardTable = BlackjackTable | RouletteTable;
  /** Only blackjack / roulette are handled here; machines have their own panel. */
  const table = (): CardTable | undefined => net.state.tables.find((t): t is CardTable => t.id === tableId && (t.kind === "blackjack" || t.kind === "roulette"));
  const nameOf = (id: string | null) => (id ? (seatName(net.state, id) ?? "???") : "(left)"); // players and NPC gamblers
  const mySeat = (t: CardTable) => (t.kind === "blackjack" ? t.seats.findIndex((s) => s.playerId === net.myId) : t.seats.indexOf(net.myId));
  /** Biggest bet: my cash, or the table max (shared/layout.ts). High-limit tables get big chips. */
  const max = tableMax(tableId), chips = max > 1_000 ? HL_CHIPS : CHIPS;
  const cap = () => Math.min(net.state.money, max);
  const betBlock = (): string | null => (net.state.phase !== "playing" ? "Bets open once the run starts" : null);

  function showError(msg: string) {
    toast.textContent = msg;
    toast.classList.add("tp-show");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("tp-show"), 2500);
  }

  /** Roulette: result is revealed only once the spin animation (deadline) is over. */
  function rlRevealed(t: RouletteTable) {
    return t.result !== null && (t.phase === "result" || (t.phase === "spinning" && net.serverNow() >= t.deadline));
  }

  function chipsHtml(selected: number, max: number, act: string) {
    return `<div class="tp-chips">${chips.map((c) => `<button class="tp-chip tp-chip-${c}${selected === c ? " tp-sel" : ""}" data-act="${act}" data-v="${c}" ${c > max ? "disabled" : ""}>${c >= 1_000 ? `${c / 1_000}k` : c}</button>`).join("")}</div>`;
  }

  function seatBadge(s: BjSeat, t: BlackjackTable): string {
    const out: string[] = [];
    if (s.status === "bust") out.push(`<span class="tp-badge tp-bad">BUST</span>`);
    if (s.status === "blackjack") out.push(`<span class="tp-badge tp-gold">BLACKJACK!</span>`);
    if (s.doubled) out.push(`<span class="tp-badge">x2</span>`);
    if (s.status === "waiting") out.push(`<span class="tp-badge tp-dim">${t.phase === "betting" ? "deciding…" : "next round"}</span>`);
    if (t.phase === "payout" && s.payout !== null && s.cards.length) {
      if (s.payout > s.bet) out.push(`<span class="tp-badge tp-win">WIN +${fmt(s.payout - s.bet)}</span>`);
      else if (s.payout === s.bet) out.push(`<span class="tp-badge">PUSH</span>`);
      else if (s.status !== "bust") out.push(`<span class="tp-badge tp-bad">LOSE −${fmt(s.bet)}</span>`);
    }
    return out.join("");
  }

  function renderBlackjack(t: BlackjackTable) {
    const me = mySeat(t);
    const seat = me >= 0 ? t.seats[me] : null;
    const money = net.state.money;
    const dealerVal = handValue(t.dealer);
    if (t.phase === "payout" && t.dealer.length) {
      const mine = seat && seat.payout !== null && seat.cards.length ? (seat.payout > seat.bet ? `you won +${fmt(seat.payout - seat.bet)}` : seat.payout === seat.bet ? "push" : `you lost ${fmt(seat.bet)}`) : "";
      lastHand = `Last hand: dealer ${dealerVal > 21 ? "bust" : dealerVal}${mine ? ` · ${mine}` : ""}`;
    }
    const seats = t.seats
      .map((s, i) => {
        if (!s.playerId && s.cards.length === 0) return `<div class="tp-seat tp-empty"><div class="tp-seat-name">Seat ${i + 1}</div><div class="tp-dim">empty</div></div>`;
        const cls = ["tp-seat", t.turn === i && t.phase === "playing" ? "tp-turn" : "", i === me ? "tp-me" : ""].join(" ");
        const v = handValue(s.cards);
        return `<div class="${cls}"><div class="tp-seat-name">${esc(nameOf(s.playerId))}${i === me ? " (you)" : ""}</div><div class="tp-hand">${s.cards.map(cardHtml).join("")}</div><div class="tp-seat-foot">${s.cards.length ? `<span class="tp-total">${v}</span>` : ""}${s.bet ? `<span class="tp-betamt">● ${fmt(s.bet)}</span>` : ""}${seatBadge(s, t)}</div>${t.turn === i && t.phase === "playing" ? `<div class="tp-bar tp-turnbar"><div class="tp-bar-fill"></div></div>` : ""}</div>`;
      })
      .join("");
    let controls = "";
    if (!seat) controls = `<div class="tp-watch">👀 Watching — walk up and sit to play</div>`;
    else {
      const block = betBlock();
      if (t.phase === "betting" && seat.status !== "bet") {
        const reason = block ?? (money < 10 ? "Wallet too low" : "");
        controls = `${chipsHtml(-1, reason ? 0 : cap(), "bjchip")}<div class="tp-row"><span class="tp-pending">Bet: <b>${fmt(pendingBet)}</b></span><button class="tp-btn" data-act="bjclear" ${pendingBet ? "" : "disabled"}>Clear</button><button class="tp-btn tp-go" data-act="bjbet" ${pendingBet >= 10 && !reason ? "" : "disabled"}>Deal me in</button>${reason ? `<span class="tp-reason">${reason}</span>` : ""}</div>`;
      } else {
        const myTurn = t.phase === "playing" && t.turn === me;
        const canDouble = myTurn && seat.cards.length === 2 && !seat.doubled && money >= seat.bet;
        const reason = myTurn ? "" : t.phase === "betting" ? "Bet placed — waiting for others" : seat.status === "waiting" ? "You'll join next round" : t.phase === "playing" ? `Waiting for ${esc(nameOf(t.seats[t.turn]?.playerId ?? null))}` : t.phase === "dealer" ? "Dealer is drawing…" : "Round over";
        controls = `<div class="tp-row"><button class="tp-btn tp-big tp-go" data-act="hit" ${myTurn ? "" : "disabled"}>Hit me <kbd>H</kbd></button><button class="tp-btn tp-big" data-act="stand" ${myTurn ? "" : "disabled"}>Stand <kbd>S</kbd></button><button class="tp-btn tp-big tp-gold-btn" data-act="double" ${canDouble ? "" : "disabled"}>Double <kbd>D</kbd></button>${reason ? `<span class="tp-reason">${reason}</span>` : `<span class="tp-reason tp-yourturn">You're up.</span>`}</div>`;
      }
    }
    body.innerHTML = `<div class="tp-bj"><div class="tp-dealer"><div class="tp-seat-name">Dealer</div><div class="tp-hand">${t.dealer.map(cardHtml).join("")}</div>${t.dealer.length ? `<span class="tp-total">${dealerVal}${t.dealer.includes(-1) ? "+?" : ""}</span>` : ""}${t.dealer.length && !t.dealer.includes(-1) && dealerVal > 21 ? `<span class="tp-badge tp-bad">BUST</span>` : ""}${!t.dealer.length && lastHand ? `<span class="tp-dim">${lastHand}</span>` : ""}</div><div class="tp-seats">${seats}</div><div class="tp-controls">${controls}</div></div>`;
  }

  function renderRoulette(t: RouletteTable) {
    const me = mySeat(t);
    const revealed = rlRevealed(t);
    if (t.phase === "betting") recorded = false;
    else if (revealed && t.result !== null && !recorded) {
      recorded = true; // once per spin: the deadline changes between the reveal and the result phase
      history.unshift(t.result);
      history.length = Math.min(history.length, 12);
    }
    const mine = t.bets.filter((b) => b.playerId === net.myId);
    const myOn = new Map<string, number>();
    for (const b of mine) myOn.set(betKey(b.bet), (myOn.get(betKey(b.bet)) ?? 0) + b.amount);
    const totals = new Map<string, number>();
    for (const b of t.bets) totals.set(b.playerId, (totals.get(b.playerId) ?? 0) + b.amount);
    const block = me < 0 ? "Sit down to bet" : (betBlock() ?? (t.phase !== "betting" ? "No more bets!" : net.state.money < chip ? "Wallet too low for that chip" : ""));
    const dis = block ? "disabled" : "";
    const stake = (k: string) => (myOn.get(k) ? `<span class="tp-stake">${fmt(myOn.get(k)!)}</span>` : "");
    const win = (b: RouletteBet) => revealed && t.result !== null && ((b.kind === "number" && b.n === t.result) || (b.kind !== "number" && outsideWins(b.kind, t.result)));
    const outside = (["red", "black", "odd", "even", "low", "high"] as const).map((k) => `<button class="tp-cell tp-out tp-out-${k}${win({ kind: k } as RouletteBet) ? " tp-hit" : ""}" data-act="rl" data-k="${k}" ${dis}>${betLabel({ kind: k } as RouletteBet)}${stake(k)}</button>`).join("");
    let grid = `<button class="tp-cell tp-num tp-green tp-zero${win({ kind: "number", n: 0 }) ? " tp-hit" : ""}" data-act="rl" data-k="number" data-n="0" ${dis}>0${stake("n0")}</button><div class="tp-grid">`;
    for (let col = 0; col < 12; col++)
      for (let row = 2; row >= 0; row--) {
        const n = col * 3 + row + 1;
        grid += `<button class="tp-cell tp-num tp-${numColor(n)}${win({ kind: "number", n }) ? " tp-hit" : ""}" style="grid-column:${col + 1};grid-row:${3 - row}" data-act="rl" data-k="number" data-n="${n}" ${dis}>${n}${stake(`n${n}`)}</button>`;
      }
    grid += `</div>`;
    let resultHtml: string;
    if (revealed && t.result !== null) {
      const mp = t.payouts[net.myId];
      resultHtml = `<div class="tp-result tp-${numColor(t.result)}">${t.result}</div>${mp !== undefined ? (mp > 0 ? `<span class="tp-badge tp-win">+${fmt(mp)}</span>` : `<span class="tp-badge tp-bad">no luck</span>`) : ""}`;
    } else if (t.phase === "spinning") resultHtml = `<div class="tp-result tp-spin">?</div><span class="tp-dim">Spinning…</span>`;
    else resultHtml = `<div class="tp-dim">Place your bets!</div>`;
    const players = [...totals].map(([id, a]) => `<span class="tp-pill${id === net.myId ? " tp-me" : ""}">${esc(nameOf(id))}: ${fmt(a)}</span>`).join("") || `<span class="tp-dim">No bets yet</span>`;
    body.innerHTML = `<div class="tp-rl"><div class="tp-rl-side"><div class="tp-resultbox">${resultHtml}</div><div class="tp-strip">${history.map((n) => `<span class="tp-mini tp-${numColor(n)}">${n}</span>`).join("")}</div><div class="tp-label">Your bets</div><div class="tp-mybets">${mine.map((b) => `<span class="tp-pill">${betLabel(b.bet)} ${fmt(b.amount)}</span>`).join("") || `<span class="tp-dim">${me < 0 ? "👀 Watching" : "none"}</span>`}</div><div class="tp-label">Table</div><div class="tp-mybets">${players}</div></div><div class="tp-rl-main"><div class="tp-board">${grid}</div><div class="tp-outs">${outside}</div><div class="tp-row">${chipsHtml(chip, me < 0 ? 0 : cap(), "rlchip")}${block ? `<span class="tp-reason">${block}</span>` : ""}</div></div></div>`;
  }

  function render() {
    if (closed) return;
    const t = table();
    if (!t) {
      body.innerHTML = `<div class="tp-dim">Table not found.</div>`;
      return;
    }
    const seated = mySeat(t) >= 0;
    (el.querySelector(".tp-leave") as HTMLButtonElement).style.display = seated ? "" : "none";
    const phaseName = t.kind === "blackjack" ? { betting: "Place your bets", playing: "Playing", dealer: "Dealer's turn", payout: "Payout" }[t.phase] : { betting: "Place your bets", spinning: "No more bets!", result: "Result" }[t.phase];
    title.innerHTML = `<span class="tp-game">${t.kind === "blackjack" ? "Blackjack" : "Roulette"}</span><span class="tp-phase">${phaseName}</span><span class="tp-wallet">Cash $${fmt(net.state.money)} · Max $${fmt(max)}</span>`;
    if (pendingBet > cap()) pendingBet = Math.max(0, cap());
    if (t.kind === "blackjack") renderBlackjack(t);
    else renderRoulette(t);
    tickTimers();
  }

  function tickTimers() {
    const t = table();
    if (!t) return;
    const now = net.serverNow();
    const key = `${t.phase}:${t.deadline}:${t.kind === "blackjack" ? t.turn : ""}`;
    if (phaseStart.key !== key) phaseStart = { key, at: now };
    const left = t.deadline ? Math.max(0, t.deadline - now) : 0;
    const total = Math.max(1, t.deadline - phaseStart.at);
    const frac = t.deadline ? Math.min(1, left / total) : 0;
    timerText.textContent = t.deadline ? `${Math.ceil(left / 1000)}s` : t.kind === "blackjack" && t.phase === "betting" ? "waiting for a bet" : "";
    barFill.style.width = `${frac * 100}%`;
    el.querySelectorAll<HTMLElement>(".tp-turnbar .tp-bar-fill").forEach((f) => (f.style.width = `${frac * 100}%`));
    // Re-render once when the roulette spin finishes (reveal moment).
    const rk = t.kind === "roulette" ? `${t.phase}:${rlRevealed(t)}` : "";
    if (rk !== lastKey) {
      lastKey = rk;
      if (t.kind === "roulette") render();
    }
  }

  let raf = 0;
  const loop = () => {
    tickTimers();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  function act(a: string, data: DOMStringMap) {
    const t = table();
    if (a === "close") return close();
    if (a === "leave") return close(); // closing stands you up (interact.ts); a watch panel would leave you frozen at the table
    if (!t) return;
    if (a === "bjchip") pendingBet = Math.min(cap(), pendingBet + Number(data.v));
    else if (a === "bjclear") pendingBet = 0;
    else if (a === "bjbet" && pendingBet >= 10) {
      net.send({ t: "bj_bet", table: tableId, amount: pendingBet });
      pendingBet = 0;
    } else if (a === "hit" || a === "stand" || a === "double") net.send({ t: "bj_action", table: tableId, action: a });
    else if (a === "rlchip") chip = Number(data.v);
    else if (a === "rl") {
      const bet: RouletteBet = data.k === "number" ? { kind: "number", n: Number(data.n) } : ({ kind: data.k } as RouletteBet);
      net.send({ t: "rl_bet", table: tableId, bet, amount: Math.min(chip, cap()) });
    }
    render();
  }

  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!b || (b as HTMLButtonElement).disabled) return;
    act(b.dataset.act!, b.dataset);
  });

  const onKey = (e: KeyboardEvent) => {
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.tagName === "INPUT" || tg.tagName === "TEXTAREA" || tg.isContentEditable)) return;
    if (e.key === "Escape") {
      e.preventDefault(); // handled: the game must not also open the pause menu
      close();
      return;
    }
    const t = table();
    if (!t || t.kind !== "blackjack") return;
    const me = mySeat(t);
    if (me < 0 || t.phase !== "playing" || t.turn !== me) return;
    const k = e.key.toLowerCase();
    const a = k === "h" ? "hit" : k === "s" ? "stand" : k === "d" ? "double" : null;
    if (a) {
      e.preventDefault();
      e.stopPropagation();
      net.send({ t: "bj_action", table: tableId, action: a });
    }
  };
  window.addEventListener("keydown", onKey, true);

  const unsubs = [net.on("table", (m) => m.table.id === tableId && render()), net.on("wallet", render), net.on("state", render), net.on("player", render), net.on("error", (m) => showError(m.msg))];

  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    clearTimeout(toastTimer);
    window.removeEventListener("keydown", onKey, true);
    unsubs.forEach((u) => u());
    el.remove();
  }

  render();
  return close;
}

function outsideWins(k: Exclude<RouletteBet["kind"], "number">, n: number): boolean {
  if (n === 0) return false;
  const red = RED_NUMBERS.includes(n);
  return { red, black: !red, odd: n % 2 === 1, even: n % 2 === 0, low: n <= 18, high: n >= 19 }[k];
}
