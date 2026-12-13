// Bottom-docked panel for the quick machine games (slots, coin flip, wheel, high-low, dice, plonko, rocket cashout, shell shuffle). Play money only.
import "./machine-panel.css";
import type { MachineGame, MachineTable } from "../../shared/protocol";
import { CRASH_MAX, CRASH_MIN, PLINKO_ROWS, PLINKO_SLOTS, SLOT_SYMBOLS, WHEEL_SEGMENTS } from "../../shared/protocol";
import { ANIM_MS, COINFLIP_MULT, CRASH_EDGE, crashFlightMs, crashShown, CUPS_MULT, diceMultiplier, diceWinChance, highLowMultiplier, MIN_BET, PUSHER_PRIZES, SCRATCH_PAYS, SCRATCH_SYMBOLS } from "../../shared/tables/machines";
import type { Net } from "../net/types";
import { seatName } from "../../shared/tables/gamblers";
import { tableMax } from "../../shared/layout";

const CHIPS = [10, 50, 100, 250, 500];
const TITLES: Record<MachineGame, string> = { slots: "Lucky Slots", coinflip: "Coin Flip", wheel: "Prize Wheel", highlow: "High-Low", dice: "Lucky Dice", plinko: "Plonko", crash: "Rocket Cashout", cups: "Shell Shuffle", pusher: "Coin Pusher", scratch: "Scratch Cards" };
const CRASH_STEPS = [1.2, 1.5, 2, 3, 5, 10].filter((v) => v >= CRASH_MIN && v <= CRASH_MAX);
const CARD = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const DIE = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => n.toLocaleString("en-US");
const mult = (m: number) => `×${Number(m.toFixed(2))}`;
const rnd = (n: number) => Math.floor(Math.random() * n);

export function openMachinePanel(root: HTMLElement, tableId: string, net: Net): () => void {
  const el = document.createElement("div");
  el.className = "mp-panel";
  el.innerHTML = `
    <div class="mp-head"><div class="mp-title"></div><div class="mp-wallet"></div><button class="mp-btn mp-close" data-act="close" title="Close (Esc)">Close</button></div>
    <div class="mp-status"></div>
    <div class="mp-stage"></div>
    <div class="mp-row mp-chips"></div>
    <div class="mp-row mp-controls"></div>
    <div class="mp-toast"></div>`;
  root.appendChild(el);
  const $ = (s: string) => el.querySelector<HTMLElement>(s)!;
  const title = $(".mp-title"), wallet = $(".mp-wallet"), status = $(".mp-status"), stage = $(".mp-stage");
  const chips = $(".mp-chips"), controls = $(".mp-controls"), toast = $(".mp-toast");

  let bet = 10;
  /** Biggest bet: my cash, or the machine's max (shared/layout.ts). */
  const cap = () => Math.min(Math.floor(net.state.money), tableMax(tableId));
  let over = 7;
  let target = 2;
  let seenAt = -1;
  let animEnd = 0;
  let animTimer = 0;
  let toastTimer = 0;
  let closed = false;
  let resultHtml = "";

  const table = () => net.state.tables.find((t): t is MachineTable => t.id === tableId && t.kind === "machine");
  const nameOf = (id: string) => seatName(net.state, id) ?? "someone"; // players and NPC gamblers
  const seated = () => table()?.seats[0] ?? null;
  const animating = () => net.serverNow() < animEnd;
  const canPlay = () => {
    const t = table();
    return !!t && net.state.phase === "playing" && seated() === net.myId && !animating() && net.serverNow() >= t.busyUntil && net.state.money >= MIN_BET;
  };

  function showToast(msg: string) {
    toast.textContent = msg;
    toast.classList.add("mp-show");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("mp-show"), 2200);
  }

  function play(choice?: string | number) {
    if (!canPlay()) return;
    const amount = Math.max(MIN_BET, Math.min(bet, cap()));
    net.send({ t: "play", table: tableId, amount, choice });
  }

  // ---- stage (the game visual) ----
  function stageHtml(t: MachineTable, spinning: boolean): string {
    const d = t.last?.detail;
    switch (t.game) {
      case "slots": {
        const reels = spinning ? [rnd(7), rnd(7), rnd(7)] : d?.game === "slots" ? d.reels : [6, 6, 6];
        return `<div class="mp-reels">${reels.map((r, i) => `<div class="mp-reel${spinning ? " mp-spin" : ""}" style="--i:${i}">${SLOT_SYMBOLS[r]}</div>`).join("")}</div>`;
      }
      case "coinflip": {
        const side = spinning ? "" : d?.game === "coinflip" ? d.side : "heads";
        const pick = d?.game === "coinflip" ? `<div class="mp-sub">${spinning ? "Picked" : "Pick was"} <b>${d.pick.toUpperCase()}</b></div>` : "";
        return `<div class="mp-coin${spinning ? " mp-flip" : ""}">${spinning ? "🪙" : side === "heads" ? "😃" : "🦅"}</div><div class="mp-sub">${spinning ? "Flipping..." : side.toUpperCase()}</div>${pick}`;
      }
      case "wheel": {
        const hit = spinning ? rnd(12) : d?.game === "wheel" ? d.segment : -1;
        return `<div class="mp-wheel">${WHEEL_SEGMENTS.map((m, i) => `<div class="mp-seg${m === 0 ? " mp-zero" : m >= 10 ? " mp-jack" : ""}${i === hit ? " mp-hit" : ""}">${m === 0 ? "💀" : mult(m)}</div>`).join("")}</div>`;
      }
      case "highlow": {
        if (spinning && d?.game === "highlow") return `<div class="mp-cards">${cardHtml(d.from)}<div class="mp-arrow">${d.guess === "higher" ? "⬆" : "⬇"}</div>${cardHtml(-1)}</div>`;
        if (d?.game === "highlow") return `<div class="mp-cards"><div class="mp-old">${cardHtml(d.from)}</div><div class="mp-arrow">${d.guess === "higher" ? "⬆" : "⬇"}</div>${cardHtml(d.to)}</div>`;
        return `<div class="mp-cards">${cardHtml(t.card)}</div>`;
      }
      case "dice": {
        const dice = spinning ? [1 + rnd(6), 1 + rnd(6)] : d?.game === "dice" ? d.dice : [3, 4];
        const sum = !spinning && d?.game === "dice" ? `<div class="mp-sub">Total <b>${dice[0] + dice[1]}</b> (needed over ${d.over})</div>` : "";
        return `<div class="mp-dice">${dice.map((v) => `<span class="mp-die${spinning ? " mp-shake" : ""}">${DIE[v]}</span>`).join("")}</div>${sum}`;
      }
      case "plinko":
      case "crash":
      case "cups":
        return newGameHtml(t, spinning);
      case "pusher": {
        const p = d?.game === "pusher" ? d : null, lane = p ? p.lane : 2, pay = !spinning && p ? PUSHER_PRIZES[p.prize] : -1;
        const lanes = [0, 1, 2, 3, 4].map((i) => `<span class="mp-lane${i === lane && spinning ? " mp-drop" : ""}">${i === lane && p ? "🪙" : "·"}</span>`).join("");
        const pile = "🪙".repeat(pay > 0 ? Math.min(14, Math.ceil(pay * 2)) : 1);
        return `<div class="mp-pusher"><div class="mp-lanes">${lanes}</div><div class="mp-ledge${pay > 0 ? " mp-fall" : ""}">${pile}</div></div><div class="mp-sub">${spinning ? "Shove... shove..." : p ? (pay > 0 ? `Knocked off <b>${mult(pay)}</b>!` : "Teetering... nothing fell") : "Drop a coin, shove the pile off the ledge"}</div>`;
      }
      case "scratch": {
        const s = d?.game === "scratch" ? d : null, el = t.last ? net.serverNow() - t.last.at : 1e9;
        const shown = spinning ? Math.floor((el / ANIM_MS.scratch) * 10) : 9;
        const cells = (s?.cells ?? [0, 0, 0, 0, 0, 0, 0, 0, 0]).map((c, i) => `<span class="mp-cell${s && i < shown && c === s.win ? " mp-hit" : ""}">${s && i < shown ? SCRATCH_SYMBOLS[c] : "?"}</span>`).join("");
        return `<div class="mp-scratch">${cells}</div><div class="mp-sub">${!s ? "Three of a kind wins" : spinning ? "Scratch, scratch..." : s.win >= 0 ? `Three ${SCRATCH_SYMBOLS[s.win]}: <b>${mult(SCRATCH_PAYS[s.win])}</b>!` : "No luck. Fancy another?"}</div>`;
      }
    }
  }
  function newGameHtml(t: MachineTable, spinning: boolean): string {
    const d = t.last?.detail;
    const el = t.last ? net.serverNow() - t.last.at : 1e9;
    if (t.game === "plinko") {
      const p = d?.game === "plinko" ? d : null;
      const row = spinning && p ? Math.min(PLINKO_ROWS, Math.floor((el / (ANIM_MS.plinko * 0.85)) * PLINKO_ROWS)) : PLINKO_ROWS;
      const rights = p ? p.path.slice(0, row).reduce((a, b) => a + b, 0) : 4;
      const x = p || spinning ? (rights + (PLINKO_ROWS - row) / 2) / PLINKO_ROWS : 0.5;
      const y = p ? row / PLINKO_ROWS : 0;
      const slots = PLINKO_SLOTS.map((m, i) => `<div class="mp-pslot${m >= 2 ? " mp-hot" : m < 1 ? " mp-cold" : ""}${!spinning && p?.slot === i ? " mp-hit" : ""}">${mult(m)}</div>`).join("");
      return `<div class="mp-plinko"><div class="mp-pboard"><div class="mp-pchip" style="left:${(x * 100).toFixed(1)}%;top:${(y * 100).toFixed(1)}%"></div></div><div class="mp-pslots">${slots}</div></div>`;
    }
    if (t.game === "crash") {
      if (d?.game !== "crash") return `<div class="mp-rocket">×1.00</div><div class="mp-sub">Pick a cash-out, then launch</div>`;
      const shown = spinning ? crashShown(el, d.crash) : d.crash;
      const boom = !spinning || el >= crashFlightMs(d.crash);
      const out = shown >= d.target;
      return `<div class="mp-rocket${boom ? " mp-boom" : ""}">${boom ? "BOOM " : ""}×${shown.toFixed(2)}</div><div class="mp-sub">Cash-out at <b>×${d.target.toFixed(2)}</b>${out ? ` <span class="mp-tag">CASHED OUT</span>` : ""}</div>`;
    }
    // cups
    const c = d?.game === "cups" ? d : null;
    const step = c && spinning ? Math.floor((el / (ANIM_MS.cups * 0.8)) * c.swaps.length) : -1;
    const reveal = !!c && (!spinning || step >= c.swaps.length);
    const cups = [0, 1, 2].map((i) => `<div class="mp-cupwrap"><div class="mp-cup${spinning && !reveal ? " mp-shake" : ""}${reveal && c?.ball === i ? " mp-lift" : ""}${c?.pick === i ? " mp-picked" : ""}"></div><div class="mp-ball${reveal && c?.ball === i ? " mp-show" : ""}"></div></div>`).join("");
    const sub = !c ? "Keep your eye on the ball" : !reveal ? `Shuffling... ${Math.min(c.swaps.length, step + 1)}/${c.swaps.length}` : `Ball under cup <b>${c.ball + 1}</b> (picked ${c.pick + 1})`;
    return `<div class="mp-cups">${cups}</div><div class="mp-sub">${sub}</div>`;
  }
  const cardHtml = (c: number) => `<div class="mp-card${c < 0 ? " mp-back" : ""}">${c < 0 ? "?" : CARD[c]}</div>`;

  // ---- controls ----
  function controlsHtml(t: MachineTable): string {
    const dis = canPlay() ? "" : " disabled";
    const kbd = `<kbd>Space</kbd>`;
    switch (t.game) {
      case "slots":
      case "wheel":
        return `<button class="mp-btn mp-go mp-big" data-act="play"${dis}>Spin it ${kbd}</button><span class="mp-dim">${t.game === "slots" ? "Three 7s pay ×50" : `Top prize ×${Math.max(...WHEEL_SEGMENTS)}`}</span>`;
      case "coinflip":
        return `<button class="mp-btn mp-big mp-gold" data-act="play" data-choice="heads"${dis}>HEADS ${mult(COINFLIP_MULT)} ${kbd}</button><button class="mp-btn mp-big" data-act="play" data-choice="tails"${dis}>TAILS ${mult(COINFLIP_MULT)}</button>`;
      case "highlow": {
        const hi = highLowMultiplier(t.card, "higher"), lo = highLowMultiplier(t.card, "lower");
        return `<button class="mp-btn mp-big mp-go" data-act="play" data-choice="higher"${hi > 0 ? dis : " disabled"}>Higher ${hi > 0 ? mult(hi) : ""}</button><button class="mp-btn mp-big mp-red" data-act="play" data-choice="lower"${lo > 0 ? dis : " disabled"}>Lower ${lo > 0 ? mult(lo) : ""}</button><span class="mp-dim">Tie loses · Space = best odds</span>`;
      }
      case "pusher":
        return `<button class="mp-btn mp-go mp-big" data-act="play"${dis}>Drop a coin ${kbd}</button><span class="mp-dim">The big pile pays ×${PUSHER_PRIZES[PUSHER_PRIZES.length - 1]}</span>`;
      case "scratch":
        return `<button class="mp-btn mp-go mp-big" data-act="play"${dis}>Buy a card ${kbd}</button><span class="mp-dim">Three 7s pay ×${SCRATCH_PAYS[SCRATCH_PAYS.length - 1]}</span>`;
      case "plinko":
        return `<button class="mp-btn mp-go mp-big" data-act="play"${dis}>Drop chip ${kbd}</button><span class="mp-dim">Edges pay ×${PLINKO_SLOTS[0]}</span>`;
      case "crash": {
        const i = CRASH_STEPS.indexOf(target);
        return `<span class="mp-lbl">Cash out</span><button class="mp-btn" data-act="target" data-d="-1"${i <= 0 ? " disabled" : ""}>−</button><span class="mp-num">×${target}</span><button class="mp-btn" data-act="target" data-d="1"${i >= CRASH_STEPS.length - 1 ? " disabled" : ""}>+</button><span class="mp-odds">${Math.round((CRASH_EDGE / target) * 100)}% · <b>${mult(target)}</b></span><button class="mp-btn mp-go mp-big" data-act="play" data-choice="${target}"${dis}>Launch ${kbd}</button>`;
      }
      case "cups":
        return [0, 1, 2].map((i) => `<button class="mp-btn mp-big${i === 1 ? " mp-go" : ""}" data-act="play" data-choice="${i}"${dis}>Cup ${i + 1}${i === 1 ? ` ${kbd}` : ""}</button>`).join("") + `<span class="mp-dim">Right cup pays ${mult(CUPS_MULT)}</span>`;
      case "dice":
        return `<span class="mp-lbl">Over</span><button class="mp-btn" data-act="over" data-d="-1"${over <= 2 ? " disabled" : ""}>−</button><span class="mp-num">${over}</span><button class="mp-btn" data-act="over" data-d="1"${over >= 11 ? " disabled" : ""}>+</button><span class="mp-odds">${Math.round(diceWinChance(over) * 100)}% · <b>${mult(diceMultiplier(over))}</b></span><button class="mp-btn mp-go mp-big" data-act="play" data-choice="${over}"${dis}>Roll 'em ${kbd}</button>`;
    }
  }

  function render() {
    if (closed) return;
    const t = table();
    if (!t) return;
    const spinning = animating();
    title.textContent = `${TITLES[t.game]} · Max $${tableMax(tableId).toLocaleString("en-US")}`;
    wallet.innerHTML = `Cash <b>$${fmt(Math.floor(net.state.players.find((p) => p.id === net.myId)?.cash ?? 0))}</b>`;
    const who = seated();
    let st = "";
    if (net.state.phase !== "playing") st = `<span class="mp-dim">Machines are closed until the run starts</span>`;
    else if (who && who !== net.myId) st = `👀 Watching <b>${esc(nameOf(who))}</b>`;
    else if (!who) st = `<span class="mp-dim">Seat is free: sit down to play</span>`;
    status.innerHTML = spinning ? st : resultHtml || st;
    stage.innerHTML = stageHtml(t, spinning);
    const mine = who === net.myId;
    chips.style.display = controls.style.display = mine ? "" : "none";
    if (mine) {
      const max = cap();
      chips.innerHTML = `<span class="mp-lbl">Bet</span>` + CHIPS.map((c) => `<button class="mp-chip${c === bet ? " mp-on" : ""}" data-act="chip" data-v="${c}"${c > max ? " disabled" : ""}>${c}</button>`).join("");
      controls.innerHTML = controlsHtml(t);
    }
  }

  function onTable(t: MachineTable) {
    const l = t.last;
    if (l && l.at !== seenAt) {
      const first = seenAt === -1;
      seenAt = l.at;
      const end = l.at + ANIM_MS[t.game];
      if (first && net.serverNow() >= end) {
        resultHtml = ""; // old result from before we opened: just show it on the stage
      } else {
        animEnd = end;
        resultHtml = "";
        clearInterval(animTimer);
        animTimer = window.setInterval(() => {
          if (animating()) { stage.innerHTML = stageHtml(table() ?? t, true); return; }
          clearInterval(animTimer);
          const mineRes = l.playerId === net.myId;
          const name = mineRes ? "" : `${esc(nameOf(l.playerId))}: `;
          resultHtml = l.payout >= l.amount
            ? `<span class="mp-win">${name}${l.payout > l.amount ? `WIN +${fmt(l.payout - l.amount)} (paid ${fmt(l.payout)})` : `money back: ${fmt(l.payout)}`}${l.payout >= l.amount * 5 ? " 🎉" : ""}</span>`
            : `<span class="mp-lose">${name}lost ${fmt(l.amount)}${l.payout > 0 ? ` (+${fmt(l.payout)} back)` : ""}</span>`;
          render();
          if (mineRes && l.payout > 0) { el.classList.remove("mp-flash"); void el.offsetWidth; el.classList.add("mp-flash"); }
        }, 90);
      }
    } else if (!l) {
      seenAt = 0;
      resultHtml = "";
    }
    render();
  }

  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
    if (!b || (b as HTMLButtonElement).disabled) return;
    const act = b.dataset.act;
    if (act === "close") close();
    else if (act === "chip") { bet = Number(b.dataset.v); render(); }
    else if (act === "over") { over = Math.max(2, Math.min(11, over + Number(b.dataset.d))); render(); }
    else if (act === "target") { const i = CRASH_STEPS.indexOf(target) + Number(b.dataset.d); target = CRASH_STEPS[Math.max(0, Math.min(CRASH_STEPS.length - 1, i))]; render(); }
    else if (act === "play") { const c = b.dataset.choice; const g = table()?.game; play(c === undefined ? undefined : g === "dice" || g === "crash" || g === "cups" ? Number(c) : c); }
  });

  function onKey(e: KeyboardEvent) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (e.key === "Escape") { e.preventDefault(); close(); return; }
    if (e.code !== "Space") return;
    const t = table();
    if (!t || seated() !== net.myId) return;
    e.preventDefault();
    if (t.game === "coinflip") play("heads");
    else if (t.game === "dice") play(over);
    else if (t.game === "crash") play(target);
    else if (t.game === "cups") play(1);
    else if (t.game === "highlow") play(highLowMultiplier(t.card, "higher") > 0 && (t.card <= 7 || highLowMultiplier(t.card, "lower") === 0) ? "higher" : "lower");
    else play();
  }
  window.addEventListener("keydown", onKey);

  const unsubs = [
    net.on("table", (m) => { if (m.table.id === tableId && m.table.kind === "machine") onTable(m.table); }),
    net.on("error", (m) => showToast(m.msg)),
    net.on("wallet", () => render()),
    net.on("state", () => render()),
    net.on("player", () => render()),
  ];
  const t0 = table();
  if (t0) onTable(t0);
  // Re-render once the machine stops being busy (busyUntil can outlast our local animation).
  const busyTimer = window.setInterval(() => { const t = table(); if (t && !animating() && net.serverNow() < t.busyUntil + 200) render(); }, 250);

  function close() {
    if (closed) return;
    closed = true;
    unsubs.forEach((u) => u());
    window.removeEventListener("keydown", onKey);
    clearInterval(animTimer);
    clearInterval(busyTimer);
    clearTimeout(toastTimer);
    el.remove();
  }
  return close;
}
