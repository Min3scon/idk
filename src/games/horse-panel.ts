// Bottom-docked overlay for the horse race counter. Play money only.
import "./horse-panel.css";
import type { HorseTable } from "../../shared/protocol";
import { horsePositions, HORSE_FINISH, HR_MIN_BET } from "../../shared/tables/horses";
import type { Net } from "../net/types";
import { tableMax } from "../../shared/layout";

const CHIPS = [10, 50, 100, 250, 500];
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => n.toLocaleString("en-US");

export function openHorsePanel(root: HTMLElement, tableId: string, net: Net): () => void {
  const el = document.createElement("div");
  el.className = "hp-panel";
  el.innerHTML = `
    <div class="hp-head">
      <div class="hp-title">THE PONIES · MAX $${tableMax(tableId).toLocaleString("en-US")}</div>
      <div class="hp-status"></div>
      <div class="hp-timer"></div>
      <button class="hp-btn hp-close" data-act="close" title="Close (Esc)">Close</button>
    </div>
    <div class="hp-body">
      <div class="hp-card"></div>
      <div class="hp-side">
        <div class="hp-strip"></div>
        <div class="hp-controls">
          <div class="hp-chips">${CHIPS.map((c) => `<button class="hp-chip" data-chip="${c}">${c}</button>`).join("")}</div>
          <button class="hp-btn hp-bet" data-act="bet">BET</button>
        </div>
        <div class="hp-mine"></div>
      </div>
    </div>
    <div class="hp-toast"></div>`;
  root.appendChild(el);
  const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const card = $(".hp-card"), strip = $(".hp-strip"), mine = $(".hp-mine"), timer = $(".hp-timer"), status = $(".hp-status"), toast = $(".hp-toast");
  const betBtn = $<HTMLButtonElement>(".hp-bet");
  const chipBtns = [...el.querySelectorAll<HTMLButtonElement>(".hp-chip")];

  let selHorse = -1;
  let chip = 50;
  /** Biggest bet: my cash, or the table max (shared/layout.ts). */
  const cap = () => Math.min(Math.floor(net.state.money), tableMax(tableId));
  let toastTimer = 0;
  let lastKey = "";
  const lanes: HTMLElement[] = [];

  const table = (): HorseTable | null => {
    const t = net.state.tables.find((x) => x.id === tableId);
    return t && t.kind === "horses" ? t : null;
  };

  function showToast(msg: string) {
    toast.textContent = msg;
    toast.classList.add("hp-show");
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("hp-show"), 2200);
  }

  function render() {
    const t = table();
    if (!t) {
      card.innerHTML = `<div class="hp-empty">No race here.</div>`;
      return;
    }
    const seated = t.seats.includes(net.myId);
    const playing = net.state.phase === "playing";
    const hasBet = t.bets.some((b) => b.playerId === net.myId);
    const canBet = seated && playing && t.phase === "betting" && !hasBet;
    const totals = t.horses.map((_, i) => t.bets.filter((b) => b.horse === i).reduce((a, b) => a + b.amount, 0));
    const myTotals = t.horses.map((_, i) => t.bets.filter((b) => b.horse === i && b.playerId === net.myId).reduce((a, b) => a + b.amount, 0));
    const winner = t.race && t.phase === "result" ? t.race.order[0] : -1;
    card.innerHTML = t.horses
      .map((h, i) => `<button class="hp-horse${i === selHorse ? " hp-sel" : ""}${i === winner ? " hp-win" : ""}" data-horse="${i}" ${canBet ? "" : "disabled"}>
        <span class="hp-num" style="background:${h.color}">${i + 1}</span>
        <span class="hp-name">${esc(h.name)}</span>
        <span class="hp-odds">×${h.odds.toFixed(2)}</span>
        <span class="hp-tot">${totals[i] ? `$${fmt(totals[i])}` : ""}${myTotals[i] ? `<b> (you ${fmt(myTotals[i])})</b>` : ""}</span>
      </button>`)
      .join("");
    const max = Math.max(HR_MIN_BET, cap());
    chipBtns.forEach((b) => {
      const v = Number(b.dataset.chip);
      b.classList.toggle("hp-sel", v === chip);
      b.disabled = !canBet || v > max;
    });
    betBtn.disabled = !canBet || selHorse < 0 || net.state.money < HR_MIN_BET;
    betBtn.textContent = hasBet && t.phase === "betting" ? "Bet placed. Wait for the race" : selHorse >= 0 ? `BET ${fmt(Math.min(chip, cap()))} on #${selHorse + 1}` : "Pick a pony first";
    $(".hp-controls").classList.toggle("hp-hidden", !seated);

    status.textContent = !playing ? "Run not active" : !seated ? "Spectating – sit at the counter to bet" : t.phase === "betting" ? (hasBet ? "Bet locked in. Race starts soon." : "Bets open. Pick a pony.") : t.phase === "racing" ? "And they're off!" : "Photo finish!";
    const myBetsTotal = myTotals.reduce((a, b) => a + b, 0);
    if (t.phase === "result" && winner >= 0) {
      const pay = t.payouts[net.myId];
      const h = t.horses[winner];
      mine.innerHTML = `<div class="hp-result"><span class="hp-num" style="background:${h.color}">${winner + 1}</span> <b>${esc(h.name)}</b> wins!` +
        (pay ? `<div class="hp-pay">You won $${fmt(pay)}</div>` : myBetsTotal ? `<div class="hp-lost">No luck this time</div>` : "") + `</div>`;
    } else {
      mine.innerHTML = myBetsTotal ? `Your bets: $${fmt(myBetsTotal)}` : "";
    }
    // Race strip lanes
    const key = t.horses.map((h) => h.color).join();
    if (key !== lastKey) {
      lastKey = key;
      strip.innerHTML = `<div class="hp-finish" style="left:calc(${HORSE_FINISH * 100}% * 0.9)"></div>` + t.horses.map((h, i) => `<div class="hp-lane"><div class="hp-runner" style="background:${h.color}">${i + 1}</div></div>`).join("");
      lanes.length = 0;
      lanes.push(...strip.querySelectorAll<HTMLElement>(".hp-runner"));
    }
  }

  function frame() {
    const t = table();
    if (t) {
      const left = Math.max(0, t.deadline - net.serverNow());
      timer.textContent = t.phase === "racing" ? "GO" : `${Math.ceil(left / 1000)}s`;
      timer.classList.toggle("hp-hurry", t.phase === "betting" && left < 5000);
      let pos = t.horses.map(() => 0);
      if (t.race && t.phase !== "betting") {
        const u = t.phase === "result" ? 1 : (net.serverNow() - t.race.startAt) / t.race.durationMs;
        pos = horsePositions(t.race, u);
      }
      lanes.forEach((r, i) => (r.style.left = `calc(${(pos[i] ?? 0) * 90}% )`));
    }
    raf = requestAnimationFrame(frame);
  }

  el.addEventListener("click", (e) => {
    const target = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!target || (target as HTMLButtonElement).disabled) return;
    if (target.dataset.act === "close") return close();
    if (target.dataset.horse) selHorse = Number(target.dataset.horse);
    else if (target.dataset.chip) chip = Number(target.dataset.chip);
    else if (target.dataset.act === "bet" && selHorse >= 0) {
      const amount = Math.max(HR_MIN_BET, Math.min(chip, cap()));
      net.send({ t: "horse_bet", table: tableId, horse: selHorse, amount });
    }
    render();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); close(); } // handled: no pause menu too
  };
  window.addEventListener("keydown", onKey);
  const unsubs = [
    net.on("table", (m) => {
      if (m.table.id === tableId) render();
    }),
    net.on("wallet", () => render()),
    net.on("error", (m) => showToast(m.msg)),
    net.on("state", () => render()),
  ];
  let raf = requestAnimationFrame(frame);
  render();

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    clearTimeout(toastTimer);
    window.removeEventListener("keydown", onKey);
    unsubs.forEach((u) => u());
    el.remove();
  }
  return close;
}
