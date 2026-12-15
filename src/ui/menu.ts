// Front-end shell: title screen, settings, pause menu, credits. DOM only, overlaid on the live 3D scene.
import "./menu.css";
import { ACTIONS, type Action } from "../input";
import { loadSettings, onSettingsChange, saveSettings, type Settings } from "./settings";
import { PRESETS, conflicts, keyLabel, rebind, resetBindings } from "./settings-logic";
import type { SaveSlot } from "../net/migrate";
import { CHIPS, boardSections, type Board, type BoardRow } from "./updates-logic";

type Close = () => void;

// Only the top-most open screen reacts to keys (settings over title, etc).
const stack: HTMLElement[] = [];

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function mount(root: HTMLElement, el: HTMLElement): Close {
  if (loadSettings().reduceMotion) el.classList.add("lm-still");
  root.appendChild(el);
  stack.push(el);
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    const i = stack.indexOf(el);
    if (i >= 0) stack.splice(i, 1);
    el.remove();
  };
}
const isTop = (el: HTMLElement) => stack[stack.length - 1] === el;

/** Arrow-key focus movement among an element's `.lm-nav` items. Returns the keydown handler result. */
function navKeys(scope: HTMLElement, e: KeyboardEvent, axis: "y" | "x" = "y"): boolean {
  const prev = axis === "y" ? "ArrowUp" : "ArrowLeft";
  const next = axis === "y" ? "ArrowDown" : "ArrowRight";
  if (e.key !== prev && e.key !== next) return false;
  const items = [...scope.querySelectorAll<HTMLElement>(".lm-nav")].filter((b) => b.offsetParent !== null);
  if (!items.length) return false;
  const at = items.indexOf(document.activeElement as HTMLElement);
  const step = e.key === next ? 1 : -1;
  const to = at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
  items[to].focus();
  e.preventDefault();
  return true;
}

/** The GitHub feedback form (.github/ISSUE_TEMPLATE/feedback.yml). */
export const FEEDBACK_URL = "https://github.com/Min3scon/idk/issues/new?template=feedback.yml";

/** The GitHub issue form with the box's text filled in (issue forms take a field's id as a query parameter). */
export function feedbackUrl(happened: string, change: string, name: string): string {
  const q = (k: string, v: string) => (v ? `&${k}=${encodeURIComponent(v)}` : "");
  return FEEDBACK_URL + q("title", `[Feedback]${name ? ` from ${name}` : ""} ${change || happened}`.slice(0, 80)) + q("happened", happened) + q("improve", change) + q("name", name);
}

/** The same text for the clipboard (sent nowhere: the player pastes it to Jack). */
export const feedbackText = (happened: string, change: string, name: string) =>
  `House Money feedback${name ? ` from ${name}` : ""}\n\nWhat happened:\n${happened || "-"}\n\nWhat I'd change:\n${change || "-"}\n`;

/** In-game feedback box (Q4 R40: the GitHub form needs a GitHub login, which school players don't have): two
 *  questions and an optional name, then "Send on GitHub" (the form, prefilled) or "Copy text" (to paste to Jack). */
export function openFeedbackBox(root: HTMLElement): Close {
  const el = h("div", "lm-screen lm-dim");
  const card = h("div", "lm-card lm-feedback");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Send feedback");
  const field = (label: string, input: HTMLInputElement | HTMLTextAreaElement) => {
    const l = h("label", "lm-fb-field");
    l.append(h("span", "", label), input);
    return l;
  };
  const area = (ph: string) => { const t = document.createElement("textarea"); t.rows = 3; t.maxLength = 1500; t.placeholder = ph; return t; };
  const happened = area("I was in the Rover and...");
  const change = area("Make the cops...");
  const name = document.createElement("input");
  name.maxLength = 30;
  name.placeholder = "Leave blank to stay anonymous";
  const status = h("div", "lm-fb-status");
  status.setAttribute("aria-live", "polite");
  const vals = () => [happened.value.trim(), change.value.trim(), name.value.trim()] as const;
  const empty = () => { const [a, b] = vals(); if (a || b) return false; status.textContent = "Write something first."; return true; };
  const github = button("SEND ON GITHUB", "lm-primary", () => {
    if (empty()) return;
    window.open(feedbackUrl(...vals()), "_blank", "noopener");
    status.textContent = "Opened GitHub in a new tab (sign in to send). We review every report. Follow it on GitHub or in Updates: the label shows where it is.";
  });
  const copy = button("COPY TEXT", "lm-primary", () => {
    if (empty()) return;
    navigator.clipboard.writeText(feedbackText(...vals())).then(
      () => { status.textContent = "Copied, paste it to Jack"; },
      () => { status.textContent = "Couldn't copy here: select the text and copy it yourself."; },
    );
  });
  let close: Close = () => undefined;
  const back = button("BACK", "lm-done", () => close());
  const row = h("div", "lm-fb-row");
  row.append(github, copy);
  card.append(h("div", "lm-card-title", "SEND FEEDBACK"), field("What happened?", happened), field("What would you change?", change), field("Your name (optional)", name), row, status, back);
  el.appendChild(card);
  el.addEventListener("pointerdown", (e) => { if (e.target === el) close(); });
  const unmount = mount(root, el);
  happened.focus();
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el) || e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    close();
  };
  addEventListener("keydown", onKey, true);
  close = () => {
    removeEventListener("keydown", onKey, true);
    unmount();
  };
  return close;
}

function button(label: string, cls: string, onClick: () => void, onHover?: () => void): HTMLButtonElement {
  const b = h("button", "lm-btn lm-nav " + cls, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  if (onHover) {
    b.addEventListener("pointerenter", () => onHover());
    b.addEventListener("focus", () => onHover());
  }
  return b;
}

/* ---------------------------------------------------------------- updates */

const ISSUES_API = "https://api.github.com/repos/Min3scon/idk/issues?state=all&per_page=50&sort=updated";
let updates: { at: number; p: Promise<Board> } | null = null;
/** Z25: the issue desk's status labels, fetched only when the board or the title line shows, at most once a minute
 *  (GitHub allows 60 unauthenticated calls an hour). A failure is not cached, so the next open tries again. */
export function fetchUpdates(): Promise<Board> {
  if (updates && Date.now() - updates.at < 60_000) return updates.p;
  const p = fetch(ISSUES_API).then(async (r) => {
    if (!r.ok) throw new Error(`GitHub ${r.status}`);
    const list: unknown = await r.json();
    if (!Array.isArray(list)) throw new Error("not a list");
    return boardSections(list);
  });
  updates = { at: Date.now(), p };
  p.catch(() => { if (updates?.p === p) updates = null; });
  return p;
}

/** Z25 Updates board: what's being fixed and what got fixed from player reports. Titles are player text: textContent
 *  only, and only for reports that passed review (in progress / testing / fixed); the rest are counts. */
export function openUpdatesBoard(root: HTMLElement): Close {
  const prev = document.activeElement as HTMLElement | null;
  const el = h("div", "lm-screen lm-dim");
  const card = h("div", "lm-card lm-updates");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Updates");
  const status = h("div", "lm-up-status", "Loading updates...");
  status.setAttribute("aria-live", "polite");
  const body = h("div", "lm-up-body");
  let close: Close = () => undefined;
  const back = button("BACK", "lm-primary lm-done", () => close());
  card.append(h("div", "lm-card-title", "UPDATES"), status, body, back);
  const section = (head: string, rows: BoardRow[], empty: string, when: boolean) => {
    const ul = h("ul", "lm-up-list");
    for (const r of rows) {
      const a = h("a", "lm-nav");
      a.href = `https://github.com/Min3scon/idk/issues/${r.number}`;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = r.title || `Report #${r.number}`;
      const li = h("li");
      li.append(h("span", "lm-chip lm-chip-" + r.status, CHIPS[r.status]), a);
      if (when) li.append(h("span", "lm-up-ago", ago(r.closedAt)));
      ul.append(li);
    }
    if (!rows.length) ul.append(h("li", "lm-up-empty", empty));
    const sec = h("section", "lm-up-sec");
    sec.append(h("h3", "", head), ul);
    return sec;
  };
  fetchUpdates().then((b) => {
    status.textContent = [`${b.waiting} report${b.waiting === 1 ? "" : "s"} waiting`, `${b.reviewing} being reviewed`, b.onHold ? `${b.onHold} on hold` : ""].filter(Boolean).join(" · ");
    body.append(section("Being fixed", b.fixing, "Nothing right now.", false), section("Fixed recently", b.fixed, "Nothing yet.", true));
  }, () => { status.textContent = "Couldn't load updates right now. Try again in a minute."; });
  el.appendChild(card);
  el.addEventListener("pointerdown", (e) => { if (e.target === el) close(); });
  const unmount = mount(root, el);
  back.focus();
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el)) return;
    if (e.key === "Escape" || e.key === "Backspace") {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      return;
    }
    navKeys(card, e);
  };
  addEventListener("keydown", onKey, true);
  close = () => {
    removeEventListener("keydown", onKey, true);
    unmount();
    if (prev?.isConnected) prev.focus();
  };
  return close;
}

/* ------------------------------------------------------------------ title */

export interface TitleOpts {
  /** New crew: host one (friends join with your code). overwrite: the slot's room code to delete first. */
  onHost(overwrite: string | null): void;
  onJoin(code: string): void;
  onSolo(overwrite: string | null): void;
  /** Save games, last played first: "Continue crew" lists them. */
  slots: SaveSlot[];
  /** New crew / Solo ask which slot to overwrite once this many are used. */
  maxSlots: number;
  onContinue(code: string): void;
  onDelete(code: string): void;
  onCustomize(): void;
  onSettings(): void;
  onCredits(): void;
  onHover?(): void;
  version: string;
}

/** Chunky toy lettering: eight burgundy layers for the extrusion, mustard on top. */
function logo(): HTMLElement {
  const wrap = h("div", "hm-logo");
  const layers = Array.from({ length: 8 }, (_, i) => `<use href="#hm-word" x="${i + 1}" y="${i + 1}" fill="#7a1730" stroke="#1b0f2e" stroke-width="8"/>`).join("");
  wrap.innerHTML = `<svg viewBox="0 0 500 236" role="img" aria-label="House Money">
    <defs><g id="hm-word" font-family="'Bowlby One', Impact, sans-serif" font-size="112" stroke-linejoin="round" paint-order="stroke">
      <text x="6" y="104">HOUSE</text><text x="34" y="220">MONEY</text></g></defs>
    ${layers}<use href="#hm-word" fill="#f2b632" stroke="#1b0f2e" stroke-width="8"/></svg>`;
  return wrap;
}

function item(title: string, sub: string, onClick: () => void, onHover?: () => void): HTMLButtonElement {
  const b = button("", "hm-item", onClick, onHover);
  b.classList.remove("lm-btn");
  b.append(h("span", "hm-item-t", title), h("span", "hm-item-s", sub));
  return b;
}

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
function ago(at: number): string {
  const m = Math.max(0, Math.round((Date.now() - at) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
}
const crewNames = (s: SaveSlot) => (s.crew.length ? s.crew.slice(0, 3).join(", ") + (s.crew.length > 3 ? ` +${s.crew.length - 3}` : "") : "Your crew");

export function openTitleScreen(root: HTMLElement, opts: TitleOpts): Close {
  const el = h("div", "hm-panel hm-title");
  const menu = h("div", "hm-menu");
  // Continue crew: the save slots (crew, chapter, day, crew bank, last played), each with Delete. New crew or Solo
  // with every slot used shows the same list to pick one to overwrite. Delete and overwrite both ask twice.
  const slots = h("div", "hm-saves");
  let saves = [...opts.slots];
  let pending: ((overwrite: string | null) => void) | null = null;
  const showSlots = (then: typeof pending) => {
    pending = then;
    slots.textContent = "";
    if (then) slots.append(h("div", "hm-saves-h", `All ${opts.maxSlots} save slots are used. Pick a crew to replace:`));
    for (const s of saves) {
      const row = h("div", "hm-save");
      let armed = false;
      const card = item(crewNames(s), [s.chapter !== null && `Chapter ${s.chapter}`, `Day ${s.day}`, `Crew bank ${money(s.bank)}`, ago(s.at), `Room ${s.code}`].filter(Boolean).join(" · "), () => {
        if (!pending) return opts.onContinue(s.code);
        if (!armed) { armed = true; card.querySelector(".hm-item-t")!.textContent = `Replace ${crewNames(s)}? Click again`; return; }
        pending(s.code);
      }, opts.onHover);
      card.title = `Room ${s.code}`;
      let delArmed = false;
      const del = h("button", "hm-small lm-nav", "Delete");
      del.type = "button";
      del.setAttribute("aria-label", `Delete the save of ${crewNames(s)}`);
      del.addEventListener("click", () => {
        if (!delArmed) { delArmed = true; del.textContent = "Really?"; return; }
        opts.onDelete(s.code);
        saves = saves.filter((x) => x !== s);
        if (pending && saves.length < opts.maxSlots) return pending(null); // a slot is free now: go on
        row.remove();
        if (!saves.length) { cont?.remove(); slots.remove(); play.focus(); }
      });
      row.append(card, del);
      slots.append(row);
    }
    slots.classList.add("on");
    (slots.querySelector(".hm-item") as HTMLElement | null)?.focus();
  };
  const newCrew = (go: (overwrite: string | null) => void) => (saves.length >= opts.maxSlots ? showSlots(go) : go(null));
  const join = h("form", "hm-join");
  const input = h("input", "hm-input lm-nav");
  input.maxLength = 8;
  input.placeholder = "Room code";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("aria-label", "Room code, 4 to 8 letters or numbers");
  const go = h("button", "hm-go lm-nav", "Join");
  go.type = "submit";
  const err = h("div", "hm-err");
  join.append(input, go, err);
  input.addEventListener("input", () => {
    input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    err.textContent = "";
  });
  join.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!/^[A-Z0-9]{4,8}$/.test(input.value)) {
      err.textContent = "Codes are 4 to 8 letters or numbers.";
      input.focus();
      return;
    }
    opts.onJoin(input.value);
  });
  const play = item("New crew", "Host a crew. Friends join with your code.", () => newCrew(opts.onHost), opts.onHover);
  const joinBtn = item("Join", "Got a code from a friend?", () => {
    join.classList.toggle("on");
    if (join.classList.contains("on")) input.focus();
  }, opts.onHover);
  const cont = saves.length ? item("Continue crew", saves.length === 1 ? `${crewNames(saves[0])}, day ${saves[0].day}. Friends rejoin with the code.` : `${saves.length} saved crews. Friends rejoin with the code.`, () => {
    if (slots.classList.contains("on") && !pending) return slots.classList.remove("on");
    showSlots(null);
  }, opts.onHover) : null;
  if (cont) menu.append(cont, slots);
  menu.append(
    play, joinBtn, join,
    item("Solo", "Just you, the Rover and a lot of debt.", () => newCrew(opts.onSolo), opts.onHover),
    item("Character", "Change your look and name.", () => opts.onCustomize(), opts.onHover),
    item("Settings", "Controls, graphics, sound.", () => opts.onSettings(), opts.onHover),
    item("Credits", "Who to blame.", () => opts.onCredits(), opts.onHover),
  );
  const foot = h("div", "hm-foot");
  const news = h("button", "hm-news lm-nav");
  news.type = "button";
  news.hidden = true;
  news.title = "Updates: what we're fixing from your reports";
  news.addEventListener("click", () => openUpdatesBoard(root));
  fetchUpdates().then((b) => {
    news.textContent = [b.fixing.length && `🔨 ${b.fixing.length} being fixed`, b.fixedThisWeek && `✅ ${b.fixedThisWeek} fixed this week`].filter(Boolean).join(" · ") || "📋 See what we're fixing";
    news.hidden = false;
  }, () => undefined);
  foot.append(news, h("span", "", `v${opts.version}`), h("span", "", "Play money only. No real gambling."));
  el.append(logo(), menu, foot);
  const close = mount(root, el);
  (cont ?? play).focus();
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el)) return;
    if (e.key === "Escape" && join.classList.contains("on")) {
      join.classList.remove("on");
      joinBtn.focus();
      return;
    }
    if (e.key === "Escape" && slots.classList.contains("on")) {
      slots.classList.remove("on");
      pending = null;
      (cont ?? play).focus();
      return;
    }
    if (document.activeElement === input && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
    navKeys(menu, e);
  };
  addEventListener("keydown", onKey);
  return () => {
    removeEventListener("keydown", onKey);
    close();
  };
}

/* ------------------------------------------------------------------ lobby */

export interface LobbyCrew { id: string; name: string; color: string; host: boolean; ready: boolean; you: boolean }
export interface LobbyView { update(s: { code: string; crew: LobbyCrew[]; isHost: boolean; waiting: string[] }): void; close: Close }

/** The crew lobby inside the Rover: room code + copy, who's here and ready, Ready / Start / Leave. */
export function openLobby(root: HTMLElement, opts: { onReady(on: boolean): void; onStart(): void; onLeave(): void; onCopy(): void }): LobbyView {
  const el = h("div", "hm-panel hm-lobby");
  const head = h("div", "hm-lobby-head");
  head.append(h("h2", "hm-h", "The crew"), h("span", "hm-count"));
  const codeRow = h("div", "hm-code");
  const code = h("b", "");
  const copy = button("Copy invite link", "hm-small", () => opts.onCopy());
  copy.classList.remove("lm-btn");
  codeRow.append(h("span", "", "Room"), code, copy);
  const list = h("ul", "hm-crew");
  const ready = button("", "hm-primary", () => opts.onReady(!amReady));
  const start = button("Start the run", "hm-primary", () => opts.onStart());
  const note = h("div", "hm-note");
  const leave = button("Leave", "hm-small", () => opts.onLeave());
  for (const b of [ready, start]) b.classList.remove("lm-btn");
  leave.classList.remove("lm-btn");
  const hint = h("div", "hm-hint", "Drag to look around the Rover.");
  el.append(head, codeRow, list, ready, start, note, leave, hint);
  const close = mount(root, el);
  let amReady = false;
  const more = () => list.classList.toggle("more", list.scrollTop + list.clientHeight < list.scrollHeight - 2);
  list.addEventListener("scroll", more);
  const ro = new ResizeObserver(more); // window resizes change how much of the list fits
  ro.observe(list);
  return {
    update(s) {
      requestAnimationFrame(more); // after the new rows lay out
      code.textContent = s.code;
      (head.lastElementChild as HTMLElement).textContent = `${s.crew.length} of 8`;
      list.replaceChildren(...s.crew.map((c) => {
        const li = h("li", c.ready || c.host ? "on" : "");
        const dot = h("i", "");
        dot.style.background = c.color;
        li.append(dot, h("span", "hm-name", c.name + (c.you ? " (you)" : "")), h("span", "hm-tag", c.host ? "Host" : c.ready ? "Ready" : "Not ready"));
        return li;
      }));
      amReady = !!s.crew.find((c) => c.you)?.ready;
      ready.hidden = s.isHost;
      ready.textContent = amReady ? "Not ready yet" : "Ready";
      start.hidden = !s.isHost;
      start.disabled = s.waiting.length > 0;
      note.textContent = s.isHost
        ? s.waiting.length ? `Waiting for ${s.waiting.join(", ")} to get ready.` : s.crew.length > 1 ? "Everyone's in. Hit the road." : "Just you? Start whenever, friends can join later."
        : amReady ? "Waiting for the host to start." : "Press Ready when you are.";
    },
    close: () => { ro.disconnect(); close(); },
  };
}

/* --------------------------------------------------------------- settings */

type Tab = "controls" | "mouse" | "camera" | "graphics" | "audio" | "gameplay";
const TABS: [Tab, string][] = [["controls", "CONTROLS"], ["mouse", "MOUSE"], ["camera", "CAMERA"], ["graphics", "GRAPHICS"], ["audio", "AUDIO"], ["gameplay", "GAMEPLAY"]];
type NumKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const ACTION_LABELS: Record<Action, string> = {
  moveForward: "Move forward", moveBack: "Move back", moveLeft: "Move left", moveRight: "Move right", sprint: "Sprint", jump: "Jump",
  interact: "Interact", enterVehicle: "Enter / exit vehicle", attack: "Attack", aim: "Aim", reload: "Reload", backpack: "Backpack",
  emoteWheel: "Emote wheel", map: "Map", phone: "Phone", horn: "Horn", handbrake: "Handbrake", handsUp: "Hands up", lookBehind: "Look behind",
  chat: "Chat", pause: "Pause", grab: "Pick up / throw", shove: "Shove", sneak: "Sneak (pickpocket)", ping: "Ping for the crew",
};

export function openSettings(root: HTMLElement, opts: { onClose(): void }): Close {
  let s: Settings = loadSettings();
  const setMany = (p: Partial<Settings>) => {
    s = { ...s, ...p };
    saveSettings(s);
  };
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setMany({ [k]: v });

  const el = h("div", "lm-screen lm-dim");
  const card = h("div", "lm-card lm-settings");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Settings");
  const title = h("div", "lm-card-title", "SETTINGS");
  const tabs = h("div", "lm-tabs");
  tabs.setAttribute("role", "tablist");
  const body = h("div", "lm-tab-body");
  const done = button("DONE", "lm-primary lm-done", () => opts.onClose());
  const feedback = button("SEND FEEDBACK", "lm-reset", () => openFeedbackBox(root));
  feedback.title = "A short form: send it on GitHub or copy it for Jack";
  const upd = button("UPDATES", "lm-reset", () => openUpdatesBoard(root));
  upd.title = "What we're fixing from your reports";
  const links = h("div", "lm-set-links");
  links.append(feedback, upd);
  card.append(title, tabs, body, links, done);
  el.appendChild(card);
  el.addEventListener("pointerdown", (e) => {
    if (e.target === el) opts.onClose();
  });

  const row = (label: string, ctl: HTMLElement, hint = "") => {
    const r = h("label", "lm-row");
    const l = h("span", "lm-row-label", label);
    if (hint) l.appendChild(h("small", "", hint));
    r.append(l, ctl);
    return r;
  };
  const slider = (k: NumKey, min: number, max: number, step: number, fmt: (v: number) => string) => {
    const wrap = h("span", "lm-slider");
    const r = h("input", "lm-nav");
    r.type = "range";
    r.min = String(min);
    r.max = String(max);
    r.step = String(step);
    r.value = String(s[k]);
    const out = h("output", "", fmt(s[k]));
    const paint = () => r.style.setProperty("--fill", ((Number(r.value) - min) / (max - min)) * 100 + "%");
    paint();
    r.addEventListener("input", () => {
      const v = Number(r.value);
      out.textContent = fmt(v);
      paint();
      set(k, v as never);
    });
    wrap.append(r, out);
    return wrap;
  };
  const toggle = (k: BoolKey) => {
    const b = h("button", "lm-toggle lm-nav");
    b.type = "button";
    b.setAttribute("role", "switch");
    const paint = () => {
      b.setAttribute("aria-checked", String(s[k]));
      b.textContent = s[k] ? "ON" : "OFF";
    };
    paint();
    b.addEventListener("click", () => {
      set(k, !s[k] as never);
      paint();
      if (k === "reduceMotion") document.querySelectorAll(".lm-screen").forEach((x) => x.classList.toggle("lm-still", s.reduceMotion));
    });
    return b;
  };
  /** A row of chunky buttons; `pick` replaces the plain set (presets re-render the tab). */
  const choice = <V extends string | number | boolean>(k: keyof Settings, items: [V, string][], pick?: (v: V) => void) => {
    const g = h("span", "lm-seg");
    for (const [v, label] of items) {
      const b = h("button", "lm-seg-btn lm-nav", label);
      b.type = "button";
      b.setAttribute("aria-pressed", String(s[k] === v));
      b.addEventListener("click", () => {
        if (pick) pick(v);
        else set(k, v as never);
        g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      });
      g.appendChild(b);
    }
    return g;
  };
  const pct = (v: number) => Math.round(v * 100) + "%";
  const x = (v: number) => v.toFixed(1) + "x";

  let capturing = false;
  /** Modal: "Press a key for Sprint..." Esc cancels; middle/right/side mouse buttons bind too. */
  const capture = (action: Action, slot: 0 | 1) => {
    capturing = true;
    const m = h("div", "lm-capture");
    m.setAttribute("role", "alertdialog");
    m.append(h("b", "", `Press a key for ${ACTION_LABELS[action]}...`), h("small", "", "(Esc to cancel)"));
    el.appendChild(m);
    const end = (code?: string) => {
      removeEventListener("keydown", kd, true);
      removeEventListener("mousedown", md, true);
      m.remove();
      setTimeout(() => (capturing = false));
      if (!code) return;
      const clash = conflicts(s.bindings, action, code);
      setMany({ bindings: rebind(s.bindings, action, slot, code) });
      render("controls");
      const n = body.querySelector<HTMLElement>(".lm-note");
      if (n && clash.length) n.textContent = `${keyLabel(code)} is also used by ${clash.map((a) => ACTION_LABELS[a]).join(", ")}.`;
    };
    const kd = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      end(e.code === "Escape" ? undefined : e.code);
    };
    const md = (e: MouseEvent) => {
      if (e.button === 0) return; // a left click is how you pick a slot; leave it alone
      e.preventDefault();
      e.stopImmediatePropagation();
      end("Mouse" + e.button);
    };
    addEventListener("keydown", kd, true);
    addEventListener("mousedown", md, true);
  };

  const keysTab = () => {
    const note = h("div", "lm-note");
    note.setAttribute("aria-live", "polite");
    const reset = button("RESET TO DEFAULTS", "lm-reset", () => {
      setMany({ bindings: resetBindings() });
      render("controls");
    });
    const grid = h("div", "lm-binds");
    for (const a of ACTIONS) {
      const r = h("div", "lm-bind");
      r.append(h("span", "", ACTION_LABELS[a]));
      for (const slot of [0, 1] as const) {
        const b = h("button", "lm-key lm-nav", keyLabel(s.bindings[a][slot]));
        b.type = "button";
        if (!s.bindings[a][slot]) b.classList.add("lm-unbound");
        b.addEventListener("click", () => capture(a, slot));
        r.appendChild(b);
      }
      grid.appendChild(r);
    }
    body.append(note, grid, reset);
  };

  const autoPreset = () => (matchMedia("(pointer: coarse)").matches || navigator.hardwareConcurrency <= 4 ? "low" : "high");
  const render = (t: Tab) => {
    tab = t;
    body.replaceChildren();
    tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
    if (t === "controls") keysTab();
    else if (t === "mouse") {
      body.append(
        row("Look sensitivity", slider("lookSensitivity", 0.3, 3, 0.1, x)),
        row("Aim sensitivity", slider("aimSensitivity", 0.2, 2, 0.1, x), "Multiplier while aiming"),
        row("Invert Y", toggle("invertY")),
        row("Mouse look", choice("mouseSmooth", [[false, "RAW"], [true, "SMOOTH"]] as [boolean, string][])),
      );
    } else if (t === "camera") {
      body.append(
        row("Field of view", slider("fov", 60, 100, 1, (v) => v + "°")),
        row("Camera distance", slider("camDistance", 2.5, 8, 0.1, (v) => v.toFixed(1) + " m")),
        row("Camera shake", toggle("cameraShake")),
        row("Head bob", toggle("headBob"), "Off by default"),
      );
    } else if (t === "graphics") {
      const preset = (v: Settings["quality"]) => {
        setMany({ quality: v, ...PRESETS[v === "auto" ? autoPreset() : v] });
        render("graphics");
      };
      body.append(
        row("Preset", choice("quality", [["auto", "AUTO"], ["low", "LOW"], ["medium", "MEDIUM"], ["high", "HIGH"]] as [Settings["quality"], string][], preset), "Low is safe on a school PC"),
        row("Render scale", slider("renderScale", 0.5, 1, 0.05, pct)),
        row("Draw distance", choice("drawDistance", [["auto", "AUTO"], [250, "250 m"], [400, "400 m"], [600, "600 m"]] as [Settings["drawDistance"], string][])),
        row("Shadows", choice("shadows", [["off", "OFF"], ["low", "LOW"], ["high", "HIGH"]] as [string, string][])),
        row("Crowd density", choice("crowdDensity", [[0.5, "LOW"], [1, "MED"], [1.5, "HIGH"]] as [number, string][]), "Applies on reload"),
        row("Traffic density", choice("trafficDensity", [[0.5, "LOW"], [1, "MED"], [1.5, "HIGH"]] as [number, string][]), "Applies on reload"),
        row("Max FPS", choice("maxFps", [[30, "30"], [60, "60"], [0, "UNCAPPED"]] as [number, string][])),
        row("Show FPS", toggle("showFps")),
        row("Show draw calls", toggle("showDrawCalls")),
      );
    } else if (t === "audio") {
      body.append(
        row("Master", slider("masterVolume", 0, 1, 0.05, pct)),
        row("Music", slider("musicVolume", 0, 1, 0.05, pct), "Lounge jazz, mostly"),
        row("Effects", slider("sfxVolume", 0, 1, 0.05, pct)),
        row("Radio", slider("radioVolume", 0, 1, 0.05, pct)),
        row("Voices", slider("voiceVolume", 0, 1, 0.05, pct)),
      );
    } else {
      body.append(
        row("Subtitles", toggle("subtitles")),
        row("Big win / loss screens", toggle("winScreens")),
        row("Reduce motion", toggle("reduceMotion"), "Fewer wobbles and screen shakes"),
        row("Crosshair", choice("crosshair", [["none", "NONE"], ["dot", "DOT"], ["cross", "CROSS"]] as [string, string][])),
      );
    }
  };
  let tab: Tab = "controls";
  for (const [t, label] of TABS) {
    const b = h("button", "lm-tab", label);
    b.type = "button";
    b.dataset.tab = t;
    b.setAttribute("role", "tab");
    b.addEventListener("click", () => render(t));
    tabs.appendChild(b);
  }
  render(tab);

  const close = mount(root, el);
  (tabs.firstElementChild as HTMLElement).focus();
  const step = (dir: number) => render(TABS[(TABS.findIndex(([t]) => t === tab) + dir + TABS.length) % TABS.length][0]);
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el) || capturing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      opts.onClose();
      return;
    }
    if (e.key === "Tab" && e.shiftKey === false && (e.target as HTMLElement).classList.contains("lm-tab")) return;
    if ((e.key === "q" || e.key === "e" || e.key === "[" || e.key === "]") && !(e.target instanceof HTMLInputElement && e.target.type !== "range")) {
      step(e.key === "q" || e.key === "[" ? -1 : 1);
      return;
    }
    const t = e.target as HTMLElement;
    if (t instanceof HTMLInputElement && t.type === "range" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
    if (t.classList.contains("lm-tab") && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      step(e.key === "ArrowLeft" ? -1 : 1);
      (tabs.querySelector(`[data-tab="${tab}"]`) as HTMLElement).focus();
      e.preventDefault();
      return;
    }
    navKeys(card, e);
  };
  addEventListener("keydown", onKey, true);
  return () => {
    removeEventListener("keydown", onKey, true);
    close();
  };
}

/* ------------------------------------------------------------------ pause */

export interface PauseOpts {
  onResume(): void;
  onSettings(): void;
  onAchievements(): void;
  onInvite(): void;
  /** Z19: the host puts you on the nearest street (cooldown and wanted checks are the host's). */
  onUnstuck(): void;
  onLeave(): void;
  onHover?(): void;
  roomCode: string;
  /** Solo runs have no crew to invite. */
  solo?: boolean;
  crew: { name: string; color: string; host: boolean; you: boolean; online: boolean }[];
}

/** Pause: a right-hand panel like the title screen. Two tabs: Menu, and Crew (who you're playing with + invite). */
export function openPauseMenu(root: HTMLElement, opts: PauseOpts): Close {
  const el = h("div", "lm-screen hm-pause-wrap");
  const card = h("div", "hm-panel hm-pause");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Paused");
  const tabs = h("div", "hm-tabs");
  tabs.setAttribute("role", "tablist");
  const pages = { menu: h("div", "hm-page lm-menu hm-menu"), crew: h("div", "hm-page hm-crew-page") };
  const show = (t: keyof typeof pages) => {
    for (const [k, p] of Object.entries(pages)) p.classList.toggle("on", k === t);
    tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === t)));
  };
  for (const [t, label] of [["menu", "Paused"], ["crew", `Crew · ${opts.crew.filter((c) => c.online).length}`]] as const) {
    const b = h("button", "hm-tab lm-nav", label);
    b.type = "button";
    b.dataset.tab = t;
    b.setAttribute("role", "tab");
    b.addEventListener("click", () => show(t));
    tabs.append(b);
  }
  let leaveArmed = false;
  const leave = item("Leave", "Back to the title. Your crew keeps playing.", () => {
    if (!leaveArmed) {
      leaveArmed = true;
      leave.querySelector(".hm-item-t")!.textContent = "Really leave?";
      return;
    }
    opts.onLeave();
  }, opts.onHover);
  leave.classList.add("hm-danger");
  const feedbackRow = h("div", "hm-split");
  const upd = h("button", "hm-small lm-nav", "Updates");
  upd.type = "button";
  upd.title = "What we're fixing from your reports";
  upd.addEventListener("click", () => openUpdatesBoard(root));
  feedbackRow.append(item("Send feedback", "Tell us what to fix or add.", () => openFeedbackBox(root), opts.onHover), upd);
  pages.menu.append(
    item("Resume", "Back into it.", () => opts.onResume(), opts.onHover),
    item("Settings", "Controls, graphics, sound.", () => opts.onSettings(), opts.onHover),
    item("Achievements", "What you've pulled off so far.", () => opts.onAchievements(), opts.onHover),
    feedbackRow,
    item("Stuck? Get unstuck", "Back to the nearest street. Once a minute, not with the cops on you.", () => opts.onUnstuck(), opts.onHover),
    leave,
  );
  const list = h("ul", "hm-crew");
  for (const c of opts.crew) {
    const li = h("li", c.online ? "on" : "");
    const dot = h("i");
    dot.style.background = c.color;
    li.append(dot, h("span", "hm-name", c.name), h("span", "hm-tag", [c.you && "you", c.host && "host", !c.online && "offline"].filter(Boolean).join(" · ")));
    list.append(li);
  }
  const code = h("div", "hm-code");
  code.append(h("span", "", "Room"), h("b", "", opts.roomCode));
  const copy = h("button", "hm-small lm-nav", "Copy invite link");
  copy.type = "button";
  copy.addEventListener("click", () => { opts.onInvite(); copy.textContent = "Copied"; });
  code.append(copy);
  pages.crew.append(list, opts.solo ? h("p", "hm-note", "Solo run: nobody else can join this one. Host a crew from the title to play with friends.") : code);
  card.append(logo(), tabs, pages.menu, pages.crew);
  el.appendChild(card);
  el.addEventListener("pointerdown", (e) => {
    if (e.target === el) opts.onResume();
  });
  show("menu");
  const close = mount(root, el);
  (pages.menu.firstElementChild as HTMLElement).focus();
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el)) return;
    if ((e.target as HTMLElement).classList?.contains("hm-tab") && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const t = (e.target as HTMLElement).dataset.tab === "menu" ? "crew" : "menu";
      show(t);
      (tabs.querySelector(`[data-tab="${t}"]`) as HTMLElement).focus();
      return;
    }
    navKeys(card, e);
  };
  addEventListener("keydown", onKey);
  return () => {
    removeEventListener("keydown", onKey);
    close();
  };
}

/* ---------------------------------------------------------------- credits */

export function openCredits(root: HTMLElement, onClose: () => void): Close {
  const el = h("div", "lm-screen lm-dim");
  const card = h("div", "lm-card lm-credits");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Credits");
  card.appendChild(h("div", "lm-card-title", "CREDITS"));
  const lines: [string, string][] = [
    ["House Money", "A game by Jack (Min3scon)"],
    ["Play-testers", "Lucas and Charlie"],
    ["3D models", "Made in Blender"],
    ["Multiplayer", "PeerJS (MIT License)"],
    ["Display font", "Bowlby One (SIL Open Font License)"],
    ["Body font", "Nunito (SIL Open Font License)"],
    ["3D engine", "three.js (MIT License)"],
    ["Built with", "Vite (MIT License)"],
    ["Chickens", "Unpaid, furious"],
  ];
  const dl = h("dl", "lm-credit-list");
  for (const [k, v] of lines) dl.append(h("dt", "", k), h("dd", "", v));
  card.append(dl, h("div", "lm-joke", "No real money was won or lost in the making of this game."));
  let close: Close = () => undefined;
  const done = () => {
    close();
    onClose();
  };
  card.appendChild(button("BACK", "lm-primary lm-done", done));
  el.appendChild(card);
  el.addEventListener("pointerdown", (e) => {
    if (e.target === el) done();
  });
  const unmount = mount(root, el);
  (card.querySelector(".lm-done") as HTMLElement).focus();
  const onKey = (e: KeyboardEvent) => {
    if (!isTop(el) || e.key !== "Escape") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    done();
  };
  addEventListener("keydown", onKey, true);
  close = () => {
    removeEventListener("keydown", onKey, true);
    unmount();
  };
  return close;
}

export { onSettingsChange };
