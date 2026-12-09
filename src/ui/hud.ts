// In-game HUD: shared wallet, round/timer/target, players, feed, chat, challenges, emotes.
import "./ui.css";
import type { Net } from "../net/types";
import { EMOTES } from "../../shared/protocol";
import { CHALLENGE_NAMES } from "../../shared/layout";
import type { ChallengeKind } from "../../shared/protocol";
import { JOB_KINDS, jobLog } from "./job-board";
import { announce, isMuted, playSound, setMuted } from "./sounds";

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const fmtTime = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  if (parent) parent.append(e);
  return e;
}
function setText(e: HTMLElement, s: string) {
  if (e.textContent !== s) e.textContent = s;
}
function btn(cls: string, text: string, title: string, onClick: () => void, parent: HTMLElement) {
  const b = el("button", `ll-btn ${cls}`, text, parent);
  b.type = "button";
  b.title = title;
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    playSound("click");
    onClick();
  });
  return b;
}

export function createHud(
  root: HTMLElement,
  net: Net,
  opts: { onEmote(emoji: string): void; onCustomize(): void; onInvite(): void },
): {
  update(): void;
  destroy(): void;
  /** Show the running job's objective in the bottom-right tracker (null when no job is running). */
  setActiveObjective(text: string | null, kind?: ChallengeKind): void;
} {
  let activeText: string | null = null;
  let activeKind: ChallengeKind | null = null;
  const jobs = jobLog(net);
  const offs: (() => void)[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };
  const nameOf = (id: string | null) => {
    if (!id) return "The house";
    if (id === net.myId) return "You";
    return net.state.players.find((p) => p.id === id)?.name ?? "Someone";
  };

  const hud = el("div", "ll-root ll-hud", undefined, root);

  // ---- wallet ----
  const wallet = el("div", "ll-panel ll-wallet", undefined, hud);
  const wTop = el("div", "ll-wallet-top", undefined, wallet);
  const roundEl = el("span", "", "ROUND 1", wTop);
  el("span", "", "THE POT (everyone's)", wTop);
  const timerEl = el("span", "ll-timer", "3:00", wTop);
  const moneyEl = el("div", "ll-money", money(net.state.money), wallet);
  const bar = el("div", "ll-bar", undefined, wallet);
  const fill = el("div", "ll-bar-fill", undefined, bar);
  const barLabel = el("div", "ll-bar-label", "", bar);
  const savingsEl = el("div", "ll-savings", "", wallet);
  const eventEl = el("div", "ll-event", "", wallet);
  const brokeEl = el("div", "ll-broke", "WE ARE SO BROKE · emergency jobs pay ×3", wallet);
  let shown = net.state.money;

  // ---- top-left ----
  const tl = el("div", "ll-tl", undefined, hud);
  const roomP = el("div", "ll-panel ll-room", undefined, tl);
  const roomCode = el("b", "", "", roomP);
  btn("", "Invite", "Copy invite link", () => opts.onInvite(), roomP);
  const playersP = el("div", "ll-panel", undefined, tl);
  const plist = el("ul", "ll-players", undefined, playersP);
  const reconnect = el("div", "ll-reconnect", "Lost you for a sec. Reconnecting…", hud);

  // ---- feed ----
  const feed = el("div", "ll-feed", undefined, hud);
  function pushFeed(text: string, kind: string) {
    const d = el("div", `ll-${kind}`, text);
    feed.prepend(d);
    while (feed.children.length > 6) feed.lastElementChild?.remove();
    later(() => d.classList.add("ll-fade"), 6000);
    later(() => d.remove(), 6700);
  }

  // ---- challenges ----
  const chal = el("div", "ll-panel ll-chal", undefined, hud);
  const chalH = el("h4", "", "Odd jobs", chal);
  const chalUl = el("ul", "", undefined, chal);
  el("div", "ll-hint", "Pick one at the job board by the entrance", chal);

  // ---- chat ----
  const chat = el("div", "ll-chat", undefined, hud);
  const log = el("div", "ll-chat-log", undefined, chat);
  const row = el("div", "ll-chat-row", undefined, chat);
  const input = el("input", "", undefined, row);
  input.maxLength = 120;
  input.placeholder = "Say something dumb…";
  input.style.display = "none";
  const chatBtn = btn("ll-round", "Chat", "Chat (Enter)", () => openChat(), row);
  function openChat() {
    input.style.display = "";
    chatBtn.style.display = "none";
    input.focus();
  }
  function closeChat() {
    input.value = "";
    input.blur();
    input.style.display = "none";
    chatBtn.style.display = "";
  }
  const stop = (e: Event) => e.stopPropagation();
  input.addEventListener("keyup", stop);
  input.addEventListener("keypress", stop);
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      const text = input.value.trim();
      if (text) net.send({ t: "chat", text });
      closeChat();
    } else if (e.key === "Escape") closeChat();
  });
  input.addEventListener("blur", () => {
    if (!input.value) closeChat();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.repeat) return;
    const a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || (a as HTMLElement).isContentEditable)) return;
    if (net.state.phase !== "playing") return;
    e.preventDefault();
    openChat();
  };
  window.addEventListener("keydown", onKey);
  offs.push(() => window.removeEventListener("keydown", onKey));
  function pushChat(name: string, text: string) {
    const d = el("div", "", undefined, log);
    el("b", "", name + ": ", d);
    d.append(document.createTextNode(text));
    while (log.children.length > 6) log.firstElementChild?.remove();
    later(() => d.classList.add("ll-fade"), 12000);
    later(() => d.remove(), 13000);
  }

  // ---- bottom-right ----
  const br = el("div", "ll-br", undefined, hud);
  const picker = el("div", "ll-emotes", undefined, hud);
  picker.style.display = "none";
  for (const em of EMOTES) {
    const b = el("button", "", em, picker);
    b.type = "button";
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      picker.style.display = "none";
      opts.onEmote(em);
    });
  }
  const muteBtn = btn("ll-round", isMuted() ? "Sound off" : "Sound on", "Mute", () => {
    setMuted(!isMuted());
    muteBtn.textContent = isMuted() ? "Sound off" : "Sound on";
  }, br);
  btn("ll-round", "Emote", "Emotes", () => {
    picker.style.display = picker.style.display === "none" ? "" : "none";
  }, br);
  btn("ll-round", "Outfit", "Customise", () => opts.onCustomize(), br);

  // ---- events ----
  offs.push(
    net.on("wallet", (m) => {
      if (!m.delta) return;
      const pos = m.delta > 0;
      wallet.classList.remove("ll-gain", "ll-loss");
      void wallet.offsetWidth;
      wallet.classList.add(pos ? "ll-gain" : "ll-loss");
      const f = el("div", `ll-floater ${pos ? "ll-pos" : "ll-neg"}`, `${nameOf(m.by)} ${pos ? "+" : "-"}${money(Math.abs(m.delta)).slice(0)} ${m.reason}`.trim(), wallet);
      f.style.marginLeft = `${(Math.random() - 0.5) * 80}px`;
      later(() => f.remove(), 2300);
      if (pos && m.delta >= 1000) {
        playSound("bigwin");
        announce(["Jackpot, baby!", "Big money!", "The house is weeping!"][Math.floor(Math.random() * 3)]);
      } else playSound(pos ? "coin" : "lose");
    }),
    net.on("feed", (m) => pushFeed(m.text, m.kind)),
    net.on("challenge_result", (m) =>
      pushFeed(`${nameOf(m.by)}: ${CHALLENGE_NAMES[m.kind]} ${Math.round(m.score * 100)}% → +${money(m.reward)}`, m.reward > 0 ? "win" : "loss"),
    ),
    net.on("chat", (m) => pushChat(m.name, m.text)),
    net.onStatus(() => render()),
  );

  // ---- render loop ----
  let lastBroke = net.state.brokeMode;
  let lastTickSec = -1;
  let raf = 0;
  let last = performance.now();
  function render() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const s = net.state;
    hud.style.display = s.phase === "playing" ? "" : "none";

    // rolling number
    const diff = s.money - shown;
    if (Math.abs(diff) < 1) shown = s.money;
    else shown += diff * Math.min(1, dt * 6) + Math.sign(diff) * Math.min(Math.abs(diff), 1);
    setText(moneyEl, money(shown));

    setText(roundEl, `ROUND ${s.round}`);
    const left = s.roundEndsAt ? s.roundEndsAt - net.serverNow() : 0;
    setText(timerEl, fmtTime(left));
    const urgent = s.phase === "playing" && left > 0 && left < 30000;
    timerEl.classList.toggle("ll-urgent", urgent);
    const sec = Math.ceil(left / 1000);
    if (urgent && sec <= 10 && sec !== lastTickSec) {
      lastTickSec = sec;
      playSound("tick");
    }

    const savings = s.savings ?? 0;
    const total = s.money + savings;
    const pct = s.target > 0 ? Math.min(1, total / s.target) : 0;
    fill.style.width = `${(pct * 100).toFixed(1)}%`;
    fill.classList.toggle("ll-done", pct >= 1);
    setText(barLabel, pct >= 1 ? `TARGET ${money(s.target)} · WE DID IT` : `${money(total)} of ${money(s.target)}`);
    savingsEl.style.display = savings > 0 ? "" : "none";
    setText(savingsEl, `+ ${money(savings)} safe in the Piggy Bank`);
    const ev = s.event && net.serverNow() < s.event.endsAt ? s.event : null;
    eventEl.style.display = ev ? "" : "none";
    if (ev) setText(eventEl, `${ev.name.toUpperCase()} · ${Math.max(0, Math.ceil((ev.endsAt - net.serverNow()) / 1000))}s`);

    brokeEl.style.display = s.brokeMode ? "" : "none";
    if (s.brokeMode && !lastBroke && s.phase === "playing") {
      playSound("alarm");
      announce("Uh oh. We're broke. Emergency challenges pay triple!");
    }
    lastBroke = s.brokeMode;

    setText(roomCode, s.code);
    reconnect.style.display = net.status === "reconnecting" ? "" : "none";

    // players
    const key = s.players.map((p) => `${p.id}${p.name}${p.connected}${p.seat ? 1 : 0}${p.look.color}`).join("|") + s.hostId;
    if (plist.dataset.k !== key) {
      plist.dataset.k = key;
      plist.textContent = "";
      for (const p of s.players) {
        const li = el("li", p.connected ? "" : "ll-off", undefined, plist);
        const dot = el("span", "ll-dot", undefined, li);
        dot.style.background = p.look.color;
        el("span", "", `${p.name}${p.id === net.myId ? " (you)" : ""}${p.id === s.hostId ? " · host" : ""}${p.seat ? " · seated" : ""}`, li);
      }
    }

    // jobs tracker (bottom right)
    setText(chalH, s.brokeMode ? "Jobs · PAYING ×3" : `Jobs · ${jobs.left()} left this round`);
    const t = net.serverNow();
    const ck = JOB_KINDS.map((k) => {
      const c = net.challenges.find((x) => x.kind === k);
      return `${k}${c ? Math.max(0, Math.ceil((c.readyAt - t) / 1000)) : "?"}${jobs.done.has(k) ? "d" : ""}`;
    }).join() + s.brokeMode + activeKind + activeText + jobs.left();
    if (chalUl.dataset.k !== ck) {
      chalUl.dataset.k = ck;
      chalUl.textContent = "";
      for (const kind of JOB_KINDS) {
        const c = net.challenges.find((x) => x.kind === kind);
        const li = el("li", kind === activeKind ? "ll-job-active" : "", undefined, chalUl);
        const nm = el("span", "", c?.name || CHALLENGE_NAMES[kind], li);
        if (kind === activeKind && activeText) {
          el("span", "ll-job-obj", activeText, nm);
          el("span", "ll-ready", "ON THE CLOCK", li);
          continue;
        }
        if (s.brokeMode) {
          nm.append(" ");
          el("span", "ll-emerg", "EMERGENCY ×3", nm);
        }
        const wait = c ? c.readyAt - t : 0;
        if (wait > 0) el("span", "ll-cool", `back in ${fmtTime(wait)}`, li);
        else if (jobs.left() <= 0) el("span", "ll-cool", "no jobs left", li);
        else if (jobs.done.has(kind)) el("span", "ll-cool", `done · ${money((c?.maxReward ?? 0) * (s.brokeMode ? 3 : 1))}`, li);
        else el("span", "ll-ready", `READY · ${money((c?.maxReward ?? 0) * (s.brokeMode ? 3 : 1))}`, li);
      }
    }
  }
  const loop = () => {
    render();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return {
    update: render,
    setActiveObjective(text: string | null, kind?: ChallengeKind) {
      activeText = text;
      activeKind = text === null ? null : (kind ?? activeKind);
    },
    destroy() {
      cancelAnimationFrame(raf);
      for (const f of offs) f();
      for (const id of timers) clearTimeout(id);
      hud.remove();
    },
  };
}
