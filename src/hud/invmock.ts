// Dev stand-in for the host inventory (ticket I1): applies my own inv_* messages locally so the hotbar and backpack
// can be driven before I1 lands (__ll.fakeInventory()). shortcut: no give, no pickups; delete once I1 answers for real.

import { ITEMS, type InventoryClientMsg, type ItemStack } from "../../shared/items";

export interface InvState { slots: (ItemStack | null)[]; selected: number }

export function applyLocal(s: InvState, m: InventoryClientMsg): InvState {
  const slots = s.slots.map((x) => (x ? { ...x } : null));
  if (m.t === "inv_select") return { slots, selected: m.slot };
  if (m.t === "inv_drop") slots[m.slot] = null;
  else if (m.t === "inv_use") {
    const x = slots[m.slot];
    if (x) slots[m.slot] = x.n > 1 ? { ...x, n: x.n - 1 } : null;
  } else if (m.t === "inv_move" && m.from !== m.to) {
    const a = slots[m.from], b = slots[m.to];
    if (!a) return { slots, selected: s.selected };
    const n = Math.min(a.n, m.n ?? a.n);
    if (b && b.id === a.id) {
      const moved = Math.min(n, ITEMS[a.id].stack - b.n);
      b.n += moved;
      a.n -= moved;
      if (!a.n) slots[m.from] = null;
    } else if (!b) {
      slots[m.to] = { ...a, n };
      a.n -= n;
      if (!a.n) slots[m.from] = null;
    } else if (n === a.n) [slots[m.from], slots[m.to]] = [b, a];
  }
  return { slots, selected: s.selected };
}
