// In-game lobby HUD: room code + invite, players, chat, and the job tracker while a job runs. Money, the feed,
// wanted, map and phone live in the game HUD (src/hud/).
import "./ui.css";
import type { Net } from "../net/types";
import { CHALLENGE_NAMES } from "../../shared/layout";
import type { ChallengeKind } from "../../shared/protocol";
import { feed } from "../hud/hud";
import { formatMoney as money } from "../hud/format";
import { JOB_KINDS, jobLog } from "./job-board";
import { announce, playSound } from "./sounds";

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
  /** Show the running job's objective in the tracker (null when no job is running). */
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

  // ---- top-left ----
  const tl = el("div", "ll-tl", undefined, hud);
  tl.hidden = true; // room code + crew live in the pause menu (Jack: not on the HUD)
  const roomP = el("div", "ll-panel ll-room", undefined, tl);
  const roomCode = el("b", "", "", roomP);
  btn("", "Invite", "Copy invite link", () => opts.onInvite(), roomP);
  const playersP = el("div", "ll-panel", undefined, tl);
  const plist = el("ul", "ll-players", undefined, playersP);
  const reconnect = el("div", "ll-reconnect", "Lost you for a sec. Reconnecting...", hud);

  // ---- job tracker (only while a job runs) ----
  const chal = el("div", "ll-panel ll-chal", undefined, hud);
  const chalH = el("h4", "", "Odd jobs", chal);
  const chalUl = el("ul", "", undefined, chal);

  // ---- chat ----
  const chat = el("div", "ll-chat", undefined, hud);
  const log = el("div", "ll-chat-log", undefined, chat);
  const row = el("div", "ll-chat-row", undefined, chat);
  const input = el("input", "", undefined, row);
  input.maxLength = 120;
  input.placeholder = "Say something dumb...";
  input.style.display = "none";
  function openChat() {
    input.style.display = "";
    input.focus();
  }
  function closeChat() {
    input.value = "";
    input.blur();
    input.style.display = "none";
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

  // ---- events ----
  offs.push(
    net.on("wallet", (m) => {
      if (m.delta < 1000) return;
      playSound("bigwin");
      announce(["Jackpot, baby!", "Big money!", "The house is weeping!"][Math.floor(Math.random() * 3)]);
    }),
    net.on("challenge_result", (m) =>
      feed(`${nameOf(m.by)}: ${CHALLENGE_NAMES[m.kind]} ${Math.round(m.score * 100)}%, ${m.reward > 0 ? "+" : ""}${money(m.reward)}`, m.reward > 0 ? "money" : "bad"),
    ),
    net.on("chat", (m) => pushChat(m.name, m.text)),
    net.onStatus(() => render()),
  );

  // ---- render loop ----
  let raf = 0;
  function render() {
    const s = net.state;
    hud.style.display = s.phase === "playing" ? "" : "none";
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

    // job tracker: only while a job runs
    chal.style.display = activeText ? "" : "none";
    if (!activeText) return;
    setText(chalH, s.brokeMode ? "Jobs · paying x3" : `Jobs · ${jobs.left()} left this round`);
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
