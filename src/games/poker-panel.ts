// Casino Hold'em panel: dealer, board, every seat, and your ante / call / fold controls.
import "./poker-panel.css";
import { cardRank, cardSuit } from "../../shared/protocol";
import type { PokerTable } from "../../shared/protocol";
import type { Net } from "../net/types";
import { seatName } from "../../shared/tables/gamblers";
import { maxBet } from "../../shared/story";

const CHIPS = [10, 50, 100, 250];
const PHASE_MS = { ante: 15_000, deciding: 20_000, showdown: 6_000 } as const;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function cardHtml(c: number, small = false): string {
  const sz = small ? " pk-card-sm" : "";
  if (c < 0) return `<div class="pk-card pk-back${sz}"></div>`;
  const s = cardSuit(c);
  const red = s === "♥" || s === "♦" ? " pk-red" : "";
  return `<div class="pk-card${red}${sz}"><span class="pk-rank">${cardRank(c)}</span><span class="pk-suit">${s}</span></div>`;
}

export function openPokerPanel(root: HTMLElement, tableId: string, net: Net): () => void {
  const panel = el("div", "pk-panel");
  panel.innerHTML = `
    <button class="pk-close" title="Close (Esc)">Close</button>
    <div class="pk-head"><span class="pk-title">Casino Hold'em</span><span class="pk-rules">Beat the dealer. Dealer needs 4s or better.</span></div>
    <div class="pk-timer"><div class="pk-timer-fill"></div><span class="pk-timer-label"></span></div>
    <div class="pk-top">
      <div class="pk-dealer"><div class="pk-label">Dealer</div><div class="pk-cards pk-dealer-cards"></div><div class="pk-dealer-hand"></div></div>
      <div class="pk-board-wrap"><div class="pk-label">Board</div><div class="pk-cards pk-board"></div></div>
    </div>
    <div class="pk-seats"></div>
    <div class="pk-controls"></div>
    <div class="pk-error"></div>`;
  root.appendChild(panel);
  const $ = <T extends HTMLElement>(s: string) => panel.querySelector(s) as T;
  const dealerCards = $(".pk-dealer-cards");
  const dealerHand = $(".pk-dealer-hand");
  const boardEl = $(".pk-board");
  const seatsEl = $(".pk-seats");
  const controls = $(".pk-controls");
  const errEl = $(".pk-error");
  const fill = $(".pk-timer-fill");
  const timerLabel = $(".pk-timer-label");

  let chip = 50;
  let errTimer = 0;
  const table = () => net.state.tables.find((t) => t.id === tableId) as PokerTable | undefined;
  const mySeat = (t: PokerTable) => t.seats.find((s) => s.playerId === net.myId);
  const nameOf = (id: string) => seatName(net.state, id) ?? "?"; // players and NPC gamblers

  /** Biggest ante: my cash, or the chapter's table limit (shared/story.ts). */
  const cap = () => Math.min(net.state.money, maxBet(net.state.chapter ?? 1));
  const ante = () => net.send({ t: "pk_ante", table: tableId, amount: chip });
  const act = (action: "call" | "fold") => net.send({ t: "pk_action", table: tableId, action });

  let lastKey = "";
  function render() {
    const t = table();
    if (!t) return;
    const me = mySeat(t);
    const playing = net.state.phase === "playing";
    // Cheap change detection: only rebuild DOM when something visible changed.
    const key = JSON.stringify([t, chip, playing, net.state.money]);
    if (key === lastKey) return;
    lastKey = key;

    dealerCards.innerHTML = (t.dealer.length ? t.dealer : [-1, -1]).map((c) => cardHtml(c)).join("");
    dealerHand.textContent = t.dealerHand ? `${t.dealerHand}${t.dealerQualifies === false ? " · doesn't qualify!" : t.dealerQualifies ? " · qualifies" : ""}` : "";
    dealerHand.classList.toggle("pk-noqual", t.dealerQualifies === false);
    const board = t.board.length ? t.board : [-1, -1, -1, -1, -1];
    boardEl.innerHTML = board.map((c) => cardHtml(c)).join("");

    seatsEl.innerHTML = "";
    for (const s of t.seats) {
      const d = el("div", `pk-seat pk-st-${s.status}${s.playerId === net.myId ? " pk-me" : ""}`);
      if (!s.playerId) { d.innerHTML = `<div class="pk-seat-name pk-dim">empty</div>`; seatsEl.appendChild(d); continue; }
      const status = { empty: "", waiting: "waiting", ante: "anted", deciding: "thinking…", called: "CALLED", folded: "folded", done: "done" }[s.status];
      const badge = s.payout === null ? "" : `<div class="pk-payout ${s.payout > 0 ? "pk-win" : "pk-lose"}">${s.payout > 0 ? "+$" + s.payout : "$0"}</div>`;
      d.innerHTML = `
        <div class="pk-seat-name">${escapeHtml(nameOf(s.playerId))}${s.playerId === net.myId ? " (you)" : ""}</div>
        <div class="pk-cards">${(s.cards.length ? s.cards : []).map((c) => cardHtml(c, true)).join("")}</div>
        <div class="pk-bets">${s.ante ? `ante $${s.ante}` : ""}${s.call ? ` · call $${s.call}` : ""}</div>
        <div class="pk-status">${status}</div>
        ${s.hand ? `<div class="pk-hand">${s.hand}</div>` : ""}${badge}`;
      seatsEl.appendChild(d);
    }

    controls.innerHTML = "";
    if (!me) {
      controls.appendChild(el("div", "pk-hint", "Spectating: sit at the table to play."));
    } else if (t.phase === "ante" && me.status === "waiting") {
      if (chip > cap()) chip = CHIPS.filter((v) => v <= cap()).pop() ?? CHIPS[0]; // the $50 default is over chapter 1's $25 limit
      for (const v of CHIPS) {
        const b = el("button", `pk-chip pk-chip-${v}${v === chip ? " pk-sel" : ""}`, `$${v}`);
        b.disabled = !playing || v > cap();
        b.onclick = () => { chip = v; render(); };
        controls.appendChild(b);
      }
      const b = el("button", "pk-btn pk-ante", `Deal me in · $${chip}`);
      b.disabled = !playing || net.state.money < chip;
      b.onclick = ante;
      controls.appendChild(b);
    } else if (t.phase === "deciding" && me.status === "deciding") {
      const call = el("button", "pk-btn pk-call", `Call $${me.ante * 2} (C)`);
      call.disabled = !playing || net.state.money < me.ante * 2;
      call.onclick = () => act("call");
      const fold = el("button", "pk-btn pk-fold", "Fold like a lawn chair (F)");
      fold.disabled = !playing;
      fold.onclick = () => act("fold");
      controls.append(call, fold);
    } else {
      const msg = t.phase === "ante" ? (me.status === "ante" ? "Ante in, waiting for the deal…" : "") : me.status === "waiting" ? "Hand in progress: you're in on the next one" : t.phase === "deciding" ? "Waiting for the others…" : "Showdown!";
      controls.appendChild(el("div", "pk-hint", msg));
    }
  }

  function tickTimer() {
    const t = table();
    if (!t) return;
    const left = t.deadline ? Math.max(0, t.deadline - net.serverNow()) : 0;
    const frac = t.deadline ? Math.min(1, left / PHASE_MS[t.phase]) : 0;
    fill.style.width = `${frac * 100}%`;
    fill.classList.toggle("pk-hurry", t.deadline > 0 && left < 5000);
    const label = { ante: "Place your antes", deciding: "Call or fold", showdown: "Showdown" }[t.phase];
    timerLabel.textContent = t.deadline ? `${label} · ${Math.ceil(left / 1000)}s` : t.phase === "ante" ? "Ante to start the hand" : label;
  }

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    const t = table();
    if (!t || t.phase !== "deciding" || mySeat(t)?.status !== "deciding" || net.state.phase !== "playing") return;
    if (e.key === "c" || e.key === "C") act("call");
    else if (e.key === "f" || e.key === "F") act("fold");
  };
  window.addEventListener("keydown", onKey);

  const unsubs = [
    net.on("table", (m) => { if (m.table.id === tableId) render(); }),
    net.on("error", (m) => {
      errEl.textContent = m.msg;
      errEl.classList.add("pk-show");
      clearTimeout(errTimer);
      errTimer = window.setTimeout(() => errEl.classList.remove("pk-show"), 2500);
    }),
  ];
  const interval = window.setInterval(() => { tickTimer(); render(); }, 100);
  $(".pk-close").onclick = () => close();
  render();
  tickTimer();

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", onKey);
    unsubs.forEach((u) => u());
    clearInterval(interval);
    clearTimeout(errTimer);
    panel.remove();
  }
  return close;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}
