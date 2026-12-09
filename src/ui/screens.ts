// Full-screen phases: lobby, round-start banner, game over.
import "./ui.css";
import type { Net } from "../net/types";
import { announce, playSound } from "./sounds";

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}

const FUNNY_BANKRUPT = [
  "The chicken has filed for custody of the wallet.",
  "Your financial advisor has changed their phone number.",
  "Even the meatball feels bad for you.",
  "Somebody bet the rent on red. It was black.",
];
const FUNNY_MISSED = [
  "So close! (Not really.)",
  "The target was right there. Waving at you.",
  "The ducks expected more from you.",
  "Time flies when you're losing money.",
];
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

export function createScreens(root: HTMLElement, net: Net, opts: { onStart(): void }): { destroy(): void } {
  const layer = el("div", "ll-root ll-screens", undefined, root);
  layer.style.zIndex = "30";
  let screen: HTMLElement | null = null;
  let shownKey = "";
  let lastPhase = net.state.phase;
  let lastRound = net.state.round;
  let bannerTimer: ReturnType<typeof setTimeout> | undefined;

  const isHost = () => net.state.hostId === net.myId;
  const startBtn = (label: string, parent: HTMLElement) => {
    const b = el("button", "ll-btn ll-big", label, parent);
    b.type = "button";
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      playSound("chip");
      opts.onStart();
    });
  };

  function lobby() {
    const s = net.state;
    const scr = el("div", "ll-screen");
    const card = el("div", "ll-panel ll-card", undefined, scr);
    el("h1", "ll-title", "LUCKY LOBBY", card);
    el("div", "ll-sub", "One wallet. Several idiots. Try not to go broke.", card);
    const code = el("div", "ll-code", "Room ", card);
    el("b", "", s.code, code);
    el("div", "", "Send the link to your friends", card).style.opacity = "0.8";
    const chips = el("div", "ll-chips", undefined, card);
    for (const p of s.players) {
      const c = el("span", "", `${p.name}${p.id === net.myId ? " (you)" : ""}${p.id === s.hostId ? " · host" : ""}`, chips);
      c.style.borderColor = p.look.color;
      if (!p.connected) c.style.opacity = "0.4";
    }
    if (isHost()) startBtn("Open the doors", card);
    else el("div", "ll-wait", "Waiting on the host. Stretch your fingers.", card);
    const how = el("div", "ll-howto", undefined, card);
    how.innerHTML =
      "<kbd>WASD</kbd> move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> jump · <kbd>F</kbd> punch · <kbd>G</kbd> pick up / throw · drag mouse to look around<br>" +
      "<kbd>E</kbd> sit / use / talk · <kbd>T</kbd> chat with the dealer · <kbd>Enter</kbd> chat<br>" +
      "On phones: left thumb moves, right thumb drags to look.<br>" +
      "Win at the tables. Pick odd jobs at the job board by the entrance.<br>Hit the target before the 3-minute clock runs out.";
    el("div", "ll-foot", "Pretend money only. No real gambling here.", card);
    return scr;
  }

  function gameover() {
    const s = net.state;
    const bankrupt = s.endReason !== "missed_target";
    const scr = el("div", "ll-screen");
    const card = el("div", "ll-panel ll-card", undefined, scr);
    el("h1", "ll-title ll-bad", bankrupt ? "BANKRUPT!" : "TARGET MISSED", card);
    el("div", "ll-sub", bankrupt ? "The pot hit zero. We are so broke." : `Needed ${money(s.target)}, had ${money(s.money)}.`, card);
    const st = el("div", "ll-stats", undefined, card);
    const stat = (v: string, l: string) => {
      const d = el("div", "", undefined, st);
      el("b", "", v, d);
      el("small", "", l, d);
    };
    stat(String(Math.max(0, s.round - 1)), "rounds survived");
    stat(money(s.stats.peak), "peak money");
    stat(String(s.bestRound), "best round ever");
    stat(money(s.stats.won), "total won");
    stat(money(s.stats.lost), "total lost");
    stat(String(s.stats.challenges), "challenges done");
    el("div", "ll-funny", pick(bankrupt ? FUNNY_BANKRUPT : FUNNY_MISSED), card);
    if (isHost()) startBtn("Run it back", card);
    else el("div", "ll-wait", "Waiting on the host to run it back.", card);
    el("div", "ll-foot", "Pretend money only. No real gambling here.", card);
    return scr;
  }

  function banner() {
    const s = net.state;
    if (bannerTimer) clearTimeout(bannerTimer);
    layer.querySelector(".ll-banner")?.remove();
    const b = el("div", "ll-panel ll-banner", `ROUND ${s.round} · Target ${money(s.target)}`, layer);
    bannerTimer = setTimeout(() => b.remove(), 2500);
    playSound("win");
    announce(s.round === 1 ? "Welcome to Lucky Lobby! Place your bets!" : `Round ${s.round}! The target goes up!`);
  }

  function refresh() {
    const s = net.state;
    if (s.phase === "playing" && (lastPhase !== "playing" || s.round !== lastRound)) banner();
    if (s.phase === "gameover" && lastPhase !== "gameover") {
      playSound("gameover");
      announce(s.endReason === "missed_target" ? "Target missed! Game over!" : "Bankrupt! Everybody out!");
    }
    lastPhase = s.phase;
    lastRound = s.round;

    const key =
      s.phase === "playing"
        ? "playing"
        : `${s.phase}|${s.hostId === net.myId}|${s.code}|${s.players.map((p) => p.id + p.name + p.connected).join()}|${s.round}|${s.endReason}`;
    if (key === shownKey) return;
    shownKey = key;
    screen?.remove();
    screen = s.phase === "lobby" ? lobby() : s.phase === "gameover" ? gameover() : null;
    if (screen) layer.prepend(screen);
  }

  const offs = [net.on("state", refresh), net.on("welcome", refresh), net.on("join", refresh), net.on("leave", refresh), net.on("player", refresh)];
  refresh();

  return {
    destroy() {
      for (const f of offs) f();
      if (bannerTimer) clearTimeout(bannerTimer);
      layer.remove();
    },
  };
}
