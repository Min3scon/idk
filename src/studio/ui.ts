// The page around the 3D view, in the game's style: title, the "AI agents" note, the "Who's doing what" list (real
// buttons, so it works with a keyboard and a screen reader), the card for whoever is picked, and the paused chip.
import type { Activity } from "./activity";
import { REPO } from "./activity";
import { HOME_NAME } from "./room";
import { TEAM, type Key } from "./team";

export interface UI {
  /** Refresh the list lines (cheap: only touches text that changed). */
  lines(line: (k: Key) => string): void;
  setActs(acts: Map<Key, Activity>): void;
  paused(on: boolean, at: number): void;
  select(k: Key | null): void;
  /** Pixels of the screen's right side the open list covers (0 when it's folded or floats over a small screen). */
  coverRight(): number;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const issueUrl = (n: number) => `https://github.com/${REPO}/issues/${n}`;
export function ago(ms: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - ms) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

const wide = () => innerWidth > 760 && innerHeight > 480;

export function createUI(root: HTMLElement, onSelect: (k: Key | null) => void, onLayout: () => void): UI {
  const head = el("header", "st-head");
  const h1 = el("h1", "", "The dev team's apartment");
  const sub = el("p", "st-sub", HOME_NAME);
  const back = el("a", "st-back", "Back to the game");
  back.href = "../";
  const row = el("div", "st-hrow");
  row.append(h1, back);
  head.append(row, sub);

  const note = el("p", "st-note", "The dev team are AI agents. Who's working on what is live from GitHub; the walking around, coffee breaks and TV are just for fun.");
  const chip = el("div", "st-chip");
  chip.setAttribute("role", "status");

  const side = el("aside", "st-side");
  side.setAttribute("aria-labelledby", "st-list-h");
  const h2 = el("h2"), toggle = el("button", "st-toggle"), state = el("span", "st-fold");
  toggle.type = "button";
  toggle.id = "st-list-h";
  toggle.setAttribute("aria-controls", "st-list");
  toggle.append("Who's doing what", state);
  h2.append(toggle);
  const list = el("ul", "st-list");
  list.id = "st-list";
  side.append(h2, list);
  const fold = (open: boolean) => {
    side.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
    state.textContent = open ? "Hide" : "Show";
    onLayout();
  };
  toggle.addEventListener("click", () => fold(!side.classList.contains("open")));
  fold(wide());

  const rows = new Map<Key, { btn: HTMLButtonElement; line: HTMLSpanElement; text: string }>();
  for (const m of TEAM) {
    const li = el("li"), btn = el("button", "st-row");
    btn.type = "button";
    btn.setAttribute("aria-pressed", "false");
    const img = el("img");
    img.src = `../team/${m.key}.png`; img.alt = ""; img.width = 40; img.height = 40; img.loading = "lazy";
    const txt = el("span", "st-txt"), name = el("span", "st-name", m.name), line = el("span", "st-line", "");
    txt.append(name, line);
    btn.append(img, txt);
    btn.addEventListener("click", () => onSelect(selected === m.key ? null : m.key));
    li.append(btn);
    list.append(li);
    rows.set(m.key, { btn, line, text: "" });
  }

  // the card for whoever is picked
  const card = el("section", "st-card");
  card.setAttribute("aria-live", "polite");
  card.hidden = true;
  const close = el("button", "st-close", "Close");
  close.type = "button";
  close.addEventListener("click", () => onSelect(null));
  const cImg = el("img"), cName = el("h3"), cJob = el("p", "st-job"), cDoing = el("p", "st-doing"), cSaid = el("blockquote"), cWhen = el("p", "st-when");
  cImg.width = 96; cImg.height = 96; cImg.alt = "";
  const cTop = el("div", "st-ctop"), cHead = el("div");
  cHead.append(cName, cJob);
  cTop.append(cImg, cHead);
  card.append(close, cTop, cDoing, cSaid, cWhen);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && selected) onSelect(null); });

  root.append(head, side, card, note, chip);

  let selected: Key | null = null, acts = new Map<Key, Activity>(), lineOf: (k: Key) => string = () => "";
  function fillCard() {
    if (!selected) return;
    const m = TEAM.find((t) => t.key === selected)!, a = acts.get(selected);
    cImg.src = `../team/${m.key}.png`;
    cName.textContent = m.name;
    cJob.textContent = m.job;
    cDoing.replaceChildren();
    const line = lineOf(m.key), n = a?.issue;
    if (n && a.state !== "free" && line.includes(`#${n}`)) { // link the issue number in the line
      const [pre, post] = line.split(`#${n}`), link = el("a", "", `#${n}`);
      link.href = issueUrl(n); link.target = "_blank"; link.rel = "noopener";
      cDoing.append(pre, link, post);
      if (a.title) cDoing.append(el("span", "st-title", a.title));
    } else cDoing.textContent = line;
    if (a?.lastSaid && a.lastAt) {
      cSaid.hidden = false; cWhen.hidden = false;
      cSaid.textContent = a.lastSaid;
      cWhen.replaceChildren(`${ago(a.lastAt)}`);
      if (a.lastIssue) {
        const link = el("a", "", `on #${a.lastIssue}`);
        link.href = a.lastUrl ?? issueUrl(a.lastIssue); link.target = "_blank"; link.rel = "noopener";
        cWhen.append(", ", link);
      }
    } else { cSaid.hidden = true; cWhen.hidden = false; cWhen.textContent = "Nothing said on GitHub lately."; }
  }

  return {
    lines(line) {
      lineOf = line;
      for (const [k, r] of rows) { const t = line(k); if (t !== r.text) { r.text = t; r.line.textContent = t; } }
      fillCard();
    },
    setActs(a) { acts = a; fillCard(); },
    paused(on, at) {
      chip.classList.toggle("on", on);
      chip.textContent = on ? (at ? `Live data paused (last update ${ago(at)})` : "Live data paused") : "";
    },
    coverRight: () => (wide() && side.classList.contains("open") ? side.getBoundingClientRect().width + 12 : 0),
    select(k) {
      selected = k;
      for (const [key, r] of rows) r.btn.setAttribute("aria-pressed", String(key === k));
      card.hidden = !k;
      fillCard();
    },
  };
}
