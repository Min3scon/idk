// Small DOM + effect helpers shared by the HUD, overlays and game panels.
import "./ui.css";
import type { Net } from "../net/types";

export const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

/** Compact chip amount: 950, 1.2K, 25K, 1.5M. */
export const fmtShort = (n: number) => {
  const a = Math.abs(n);
  if (a >= 1e6) return `${+(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${Math.round(n / 1e3)}K`;
  if (a >= 1e3) return `${+(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
};

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function button(cls: string, text: string, onClick: (e: MouseEvent) => void): HTMLButtonElement {
  const b = h("button", `ll-btn ${cls}`, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

/** Only writes when the text changed (avoids layout work every frame). */
export function setText(e: HTMLElement, s: string) {
  if (e.textContent !== s) e.textContent = s;
}

/** Restart a CSS animation class on an element. */
export function pulse(e: HTMLElement, cls: string) {
  e.classList.remove(cls);
  void e.offsetWidth;
  e.classList.add(cls);
}

const CONFETTI = ["#ffcc4d", "#ff4d6d", "#3dff8e", "#5ad1ff", "#b48cff", "#ff9a3d", "#fff3c4"];

/** Burst of CSS confetti falling over `host` (which should be position: relative/fixed). */
export function confetti(host: HTMLElement, n = 70, ms = 3200) {
  const box = h("div", "ll-confetti");
  for (let i = 0; i < n; i++) {
    const p = h("i");
    p.style.setProperty("--x", `${Math.random() * 100}%`);
    p.style.setProperty("--dx", `${(Math.random() - 0.5) * 160}px`);
    p.style.setProperty("--r", `${(Math.random() - 0.5) * 1440}deg`);
    p.style.setProperty("--c", CONFETTI[i % CONFETTI.length]);
    p.style.setProperty("--d", `${Math.random() * 0.6}s`);
    p.style.setProperty("--t", `${1.6 + Math.random() * 1.4}s`);
    if (i % 3 === 0) p.style.borderRadius = "50%";
    box.append(p);
  }
  host.append(box);
  setTimeout(() => box.remove(), ms + 600);
}

export function playerName(net: Net, id: string | null): string {
  if (!id) return "The house";
  if (id === net.myId) return "You";
  return net.state.players.find((p) => p.id === id)?.name ?? "Someone";
}

/** Track subscriptions and timers so a component can clean up in one call. */
export class Bag {
  private fns: (() => void)[] = [];
  add(fn: () => void) {
    this.fns.push(fn);
  }
  timeout(fn: () => void, ms: number) {
    const id = setTimeout(fn, ms);
    this.fns.push(() => clearTimeout(id));
    return id;
  }
  listen<K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void, capture = false) {
    target.addEventListener(type, fn, capture);
    this.fns.push(() => target.removeEventListener(type, fn, capture));
  }
  clear() {
    for (const f of this.fns.splice(0)) f();
  }
}
