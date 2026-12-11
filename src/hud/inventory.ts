// Hotbar (8 slots, bottom-centre) + backpack grid (Tab / I), Schedule 1 style. Renders the host's
// `{ t: "inventory" }` message (ticket I1 owns the logic); sends inv_select / inv_move / inv_drop / inv_use.
// The host's inventory module (shared/room/inventory.ts) answers; dev pages with no host use __ll.fakeInventory()
// (invmock.ts) through the same send() adapter. Mouse: drag moves, Shift-drag splits, drag out of the backpack
// drops, right-click uses. Keys 1-8 or the mouse wheel select; the same key again empties your hands.

import { BACKPACK, HOTBAR, ITEMS, type InventoryClientMsg, type ItemStack } from "../../shared/items";
import type { WeaponId } from "../../shared/combat/weapons";
import type { ServerMsg } from "../../shared/protocol";
import type { GameCtx } from "../game/context";
import { playSound } from "../ui/sounds";
import { formatMoney } from "./format";
import { fizzLabel, isEffect, potionStrength } from "../../shared/potions";
import { ITEM_ICON, WEAPON_ICON, svgIcon } from "./icons";
import { applyLocal, type InvState } from "./invmock";

export const inv = { live: false, fake: false, open: false, state: { slots: [], selected: -1 } as InvState };
const KIND_LABEL = { weapon: "Weapon", ammo: "Ammo", potion: "Potion", ingredient: "Ingredient", valuable: "Valuable", food: "Food", tool: "Tool", key: "Key" } as const;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: Element, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent.append(e);
  return e;
}
const itemSvg = (s: ItemStack) => {
  const d = ITEMS[s.id];
  return d.kind === "weapon" ? svgIcon(WEAPON_ICON[d.icon as WeaponId], "", true) : svgIcon(ITEM_ICON[d.icon] ?? ITEM_ICON.key);
};
const nameOf = (s: ItemStack) => (typeof s.data?.name === "string" ? s.data.name : ITEMS[s.id].name);

export function createInventory(ctx: GameCtx, world: HTMLElement, root: HTMLElement) {
  const bar = el("div", "hm-hotbar", world);
  bar.dataset.zone = "hotbar";
  const pack = el("div", "hm-pack", root);
  pack.dataset.zone = "backpack";
  const head = el("div", "hm-pack-head", pack);
  el("b", "", head, "Backpack");
  el("span", "", head, "Drag to move · Shift splits · Right-click uses · Drag out drops");
  const grid = el("div", "hm-pack-grid", pack);
  const tip = el("div", "hm-tip", root);
  const ghost = el("div", "hm-slot hm-ghost", root);
  const cells = Array.from({ length: HOTBAR + BACKPACK }, (_, i) => {
    const c = el("div", "hm-slot", i < HOTBAR ? bar : grid);
    c.dataset.slot = String(i);
    if (i < HOTBAR) el("i", "hm-slot-k", c, String(i + 1));
    return c;
  });

  function render() {
    bar.classList.toggle("on", inv.live || inv.fake);
    cells.forEach((c, i) => {
      const it = inv.state.slots[i] ?? null;
      const k = it ? `${it.id}|${it.n}|${nameOf(it)}` : "";
      if (c.dataset.k !== k) {
        c.dataset.k = k;
        c.querySelector("svg")?.remove();
        c.querySelector("b")?.remove();
        if (it) {
          c.append(itemSvg(it));
          if (it.n > 1) el("b", "", c, `${it.n}x`);
        }
        c.classList.toggle("full", !!it);
        c.classList.toggle("wide", !!it && ITEMS[it.id].kind === "weapon");
        if (it) c.animate?.([{ transform: "scale(0.9)", opacity: 0.4 }, { transform: "none", opacity: 1 }], { duration: 140, easing: "ease-out" });
      }
      c.classList.toggle("sel", i === inv.state.selected);
    });
  }

  /** The adapter: the host when I1 is live, the local mock in dev. */
  function send(m: InventoryClientMsg) {
    if (inv.live) {
      ctx.net?.send(m);
      if (m.t === "inv_select") { inv.state = { ...inv.state, selected: m.slot }; render(); }
    } else if (inv.fake) {
      inv.state = applyLocal(inv.state, m);
      render();
    }
  }

  function setOpen(on: boolean) {
    if (on === inv.open) return;
    inv.open = on;
    ctx.modalOpen = on;
    if (on) ctx.input.releaseMouse();
    root.classList.toggle("inv-open", on);
    tip.classList.remove("on");
    playSound("click");
  }

  window.addEventListener("keydown", (e) => {
    const a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA")) return;
    if (!(inv.live || inv.fake) || !ctx.net || ctx.mode === "menu" || (ctx.modalOpen && !inv.open)) return;
    if (ctx.input.bindings.backpack.includes(e.code)) {
      e.preventDefault();
      setOpen(!inv.open);
    } else if (/^Digit[1-8]$/.test(e.code) && !inv.open) {
      const slot = Number(e.code.slice(5)) - 1;
      send({ t: "inv_select", slot: slot === inv.state.selected ? -1 : slot });
      playSound("click");
    }
  });

  // The mouse wheel walks the hotbar (on foot, nothing open).
  addEventListener("wheel", (e) => {
    if (!inv.live || inv.open || ctx.modalOpen || ctx.mode !== "onFoot" || !e.deltaY) return;
    const d = Math.sign(e.deltaY), cur = inv.state.selected;
    send({ t: "inv_select", slot: cur < 0 ? (d > 0 ? 0 : HOTBAR - 1) : (cur + d + HOTBAR) % HOTBAR });
  }, { passive: true });

  // ---- mouse: drag, split, drop, use, tooltips (backpack open only) ----
  let drag: { from: number; n?: number; x: number; y: number; moved: boolean } | null = null;
  const slotAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest(".hm-slot[data-slot]") as HTMLElement | null);
  root.addEventListener("pointerdown", (e) => {
    const c = (e.target as Element).closest(".hm-slot[data-slot]") as HTMLElement | null;
    if (!c || !inv.open || e.button !== 0) return;
    const from = Number(c.dataset.slot), it = inv.state.slots[from];
    if (!it) return;
    drag = { from, n: e.shiftKey && it.n > 1 ? Math.ceil(it.n / 2) : undefined, x: e.clientX, y: e.clientY, moved: false };
    ghost.replaceChildren(itemSvg(it));
    ghost.classList.toggle("wide", ITEMS[it.id].kind === "weapon");
  });
  addEventListener("pointermove", (e) => {
    if (drag) {
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) { drag.moved = true; ghost.classList.add("on"); tip.classList.remove("on"); }
      if (drag.moved) ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`;
      return;
    }
    const c = inv.open ? (e.target as Element).closest?.(".hm-slot[data-slot]") as HTMLElement | null : null;
    const it = c ? inv.state.slots[Number(c.dataset.slot)] : null;
    if (!c || !it) return void tip.classList.remove("on");
    const d = ITEMS[it.id];
    const fx = Array.isArray(it.data?.effects) ? (it.data.effects as unknown[]).join(", ") : "";
    tip.innerHTML = "";
    el("b", "", tip, nameOf(it));
    el("span", "", tip, [KIND_LABEL[d.kind], it.n > 1 ? `${it.n} of ${d.stack}` : "", d.value ? `worth ${formatMoney(d.value * it.n)}` : ""].filter(Boolean).join(" · "));
    if (fx) el("small", "", tip, fx);
    if (it.id === "potion" && Array.isArray(it.data?.effects)) el("small", "", tip, "Fizz " + fizzLabel(potionStrength(it.data.q as number | undefined, (it.data.effects as unknown[]).filter(isEffect)))); // EMP2 strength
    const r = c.getBoundingClientRect();
    tip.style.left = `${r.left + r.width / 2}px`;
    tip.style.top = `${r.top - 10}px`;
    tip.classList.add("on");
  });
  addEventListener("pointerup", (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    ghost.classList.remove("on");
    const to = slotAt(e.clientX, e.clientY);
    if (!d.moved) {
      if (d.from < HOTBAR) send({ t: "inv_select", slot: d.from });
      return;
    }
    if (to) {
      const n = Number(to.dataset.slot);
      if (n !== d.from) { send({ t: "inv_move", from: d.from, to: n, n: d.n }); playSound("click"); }
    } else if (!(document.elementFromPoint(e.clientX, e.clientY)?.closest(".hm-pack, .hm-hotbar"))) send({ t: "inv_drop", slot: d.from, n: d.n });
  });
  root.addEventListener("contextmenu", (e) => {
    const c = (e.target as Element).closest(".hm-slot[data-slot]") as HTMLElement | null;
    if (!c || !inv.open) return;
    e.preventDefault();
    if (inv.state.slots[Number(c.dataset.slot)]) send({ t: "inv_use", slot: Number(c.dataset.slot) });
  });

  return {
    close: () => setOpen(false),
    onMessage(m: ServerMsg) {
      if (m.t !== "inventory") return;
      inv.live = true;
      inv.fake = false;
      inv.state = { slots: m.slots, selected: m.selected };
      render();
    },
    /** Dev: a believable inventory with no host behind it. */
    fake() {
      inv.fake = true;
      const slots: (ItemStack | null)[] = Array(HOTBAR + BACKPACK).fill(null);
      const put: [number, ItemStack][] = [
        [0, { id: "pistol", n: 1 }], [1, { id: "bat", n: 1 }], [2, { id: "potion", n: 3, data: { name: "Liquid Courage", effects: ["Fast feet", "Hiccups"] } }],
        [3, { id: "burger", n: 2 }], [4, { id: "crowbar", n: 1 }], [7, { id: "phone", n: 1 }],
        [8, { id: "ammo_light", n: 48 }], [9, { id: "watch", n: 1 }], [10, { id: "jewel", n: 4 }], [11, { id: "herb", n: 12 }],
        [12, { id: "shroom", n: 5 }], [13, { id: "soda", n: 3 }], [14, { id: "car_key", n: 1 }], [15, { id: "gold_bar", n: 1 }], [16, { id: "rocket", n: 2 }],
      ];
      for (const [i, s] of put) slots[i] = s;
      inv.state = { slots, selected: 0 };
      render();
    },
  };
}
