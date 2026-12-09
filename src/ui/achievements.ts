// Achievement toasts and the "Achievements & Unlocks" screen. DOM only; the logic lives in src/progress/.

import "./achievements.css";
import { achievementName, type Achievement, type AchievementsStore } from "../progress/achievements";
import { ITEMS, unlockHint, type ItemSlot } from "../progress/unlocks";

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = ""): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

const fmt = (n: number) => n.toLocaleString("en-GB");

/* ------------------------------------------------------------------ toast */

const TOAST_MS = 3800;
let toastBox: HTMLElement | null = null;

/** "Achievement unlocked: <name> +N chips", sliding in at the top centre. Several stack up. */
export function showAchievementToast(a: Achievement, root: HTMLElement = document.body): void {
  if (!toastBox || !toastBox.isConnected) {
    toastBox = h("div", "la-toasts");
    toastBox.setAttribute("aria-live", "polite");
    root.appendChild(toastBox);
  }
  const t = h("div", "la-toast");
  const text = h("div", "la-toast-text");
  text.append("Achievement unlocked: ", h("b", "", a.name));
  if (a.items.length) text.append(h("div", "", "New look unlocked in the customiser"));
  t.append(h("span", "la-toast-badge", "NEW"), text, h("span", "la-toast-chips", `+${a.chips} chips`));
  toastBox.appendChild(t);
  setTimeout(() => {
    t.classList.add("la-out");
    setTimeout(() => t.remove(), 320);
  }, TOAST_MS);
}

/** Convenience: toast every achievement returned by `ach.record(...)`, a little apart. */
export function toastAll(list: Achievement[], root?: HTMLElement): void {
  list.forEach((a, i) => setTimeout(() => showAchievementToast(a, root), i * 450));
}

/* ----------------------------------------------------------------- screen */

const SLOT_LABEL: Record<ItemSlot, string> = { hat: "Hat", outfit: "Outfit", accessory: "Extra", color: "Colour" };

type Tab = "achievements" | "unlocks";

/** Full-screen "Achievements & Unlocks". Returns a close function (also closed by Close, Escape or clicking outside). */
export function openAchievements(root: HTMLElement, ach: AchievementsStore, onClose: () => void): () => void {
  let tab: Tab = "achievements";
  let armed: string | null = null; // item id waiting for a second "confirm" tap

  const el = h("div", "la-screen");
  const card = h("div", "la-card");
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-label", "Achievements and unlocks");

  const head = h("div", "la-head");
  const chips = h("div", "la-chips");
  head.append(h("h2", "la-title", "Achievements & Unlocks"), chips);
  const sub = h("div", "la-sub", "Lucky chips are earned from achievements only. Spend them on looks that stay unlocked for good.");
  const tabs = h("div", "la-tabs");
  const tabBtns = (["achievements", "unlocks"] as const).map((t) => {
    const b = h("button", "", t === "achievements" ? "Achievements" : "Unlocks");
    b.type = "button";
    b.addEventListener("click", () => {
      tab = t;
      armed = null;
      render();
    });
    return b;
  });
  tabs.append(...tabBtns);
  const grid = h("div", "la-grid");
  const closeBtn = h("button", "la-close", "Close");
  closeBtn.type = "button";
  card.append(head, sub, tabs, grid, closeBtn);
  el.appendChild(card);

  function renderAchievements() {
    grid.className = "la-grid";
    const list = ach.list();
    const done = list.filter((a) => a.unlocked).length;
    sub.textContent = `${done} of ${list.length} unlocked. Lucky chips are earned from achievements only.`;
    for (const a of list) {
      const hidden = a.secret && !a.unlocked;
      const tile = h("div", `la-tile ${a.unlocked ? "la-got" : "la-locked"}`);
      tile.append(h("div", "la-name", hidden ? "???" : a.name), h("div", "la-desc", hidden ? "Keep playing to find out." : a.description));
      if (!a.unlocked && a.goal > 1) {
        const bar = h("div", "la-bar");
        const fill = h("i");
        fill.style.width = `${Math.round((a.progress / a.goal) * 100)}%`;
        bar.appendChild(fill);
        bar.title = `${a.progress} / ${a.goal}`;
        tile.append(bar);
      }
      const meta = h("div", "la-meta");
      const reward = [`+${a.chips} chips`, ...a.items.map((id) => ITEMS.find((i) => i.id === id)?.name ?? id)].join(" + ");
      meta.append(
        h("span", "la-reward", reward),
        h("span", "la-state", a.unlocked ? "Got it" : a.goal > 1 ? `${a.progress}/${a.goal}` : "Locked"),
      );
      tile.append(meta);
      grid.append(tile);
    }
  }

  function renderUnlocks() {
    grid.className = "la-grid la-items";
    sub.textContent = "Free looks are always yours. The rest: earn the achievement, or buy with lucky chips.";
    for (const it of ITEMS) {
      if (it.rule.free) continue;
      const owned = ach.isUnlocked(it.id);
      const tile = h("div", `la-tile ${owned ? "la-got" : "la-locked"}`);
      tile.append(h("div", "la-slot", SLOT_LABEL[it.slot]));
      if (it.slot === "color") {
        const sw = h("div", "la-swatch");
        sw.style.background = it.id;
        tile.append(sw);
      }
      tile.append(h("div", "la-name", it.name));
      if (owned) tile.append(h("div", "la-meta", "Unlocked"));
      else {
        tile.append(h("div", "la-hint", unlockHint(it.id, achievementName)));
        const cost = it.rule.cost;
        if (cost !== undefined) {
          const afford = ach.chips() >= cost;
          const b = h("button", "la-buy" + (armed === it.id ? " la-armed" : ""), armed === it.id ? `Confirm ${cost} chips?` : afford ? `Buy for ${cost}` : `Need ${cost} chips`);
          b.type = "button";
          b.disabled = !afford;
          b.addEventListener("click", () => {
            if (armed !== it.id) {
              armed = it.id;
              render();
              grid.querySelector<HTMLButtonElement>(".la-armed")?.focus();
              return;
            }
            armed = null;
            ach.unlockItem(it.id, cost); // onChange re-renders
            render();
          });
          tile.append(b);
        }
      }
      grid.append(tile);
    }
  }

  function render() {
    const scroll = grid.scrollTop;
    chips.textContent = `${fmt(ach.chips())} lucky chips`;
    tabBtns.forEach((b, i) => b.classList.toggle("la-on", (i === 0) === (tab === "achievements")));
    grid.replaceChildren();
    if (tab === "achievements") renderAchievements();
    else renderUnlocks();
    grid.scrollTop = scroll;
  }

  const unsub = ach.onChange(render);
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    unsub();
    removeEventListener("keydown", onKey, true);
    el.remove();
  }
  const done = () => {
    close();
    onClose();
  };
  // Capture-phase: keys don't reach the menu or the game underneath while this is open
  // (default actions like Enter/Space on a focused button and Tab still work).
  function onKey(e: KeyboardEvent) {
    if (e.key === "Tab") return;
    e.stopImmediatePropagation();
    if (e.key !== "Escape") return;
    e.preventDefault();
    done();
  }
  closeBtn.addEventListener("click", done);
  el.addEventListener("pointerdown", (e) => {
    if (e.target === el) done();
  });
  addEventListener("keydown", onKey, true);

  root.appendChild(el);
  render();
  closeBtn.focus();
  return close;
}
