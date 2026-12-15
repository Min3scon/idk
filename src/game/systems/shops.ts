// Shops (client, ticket 14): at a staffed counter E opens the shop panel, or with a weapon in hand robs the till
// (aiming at the clerk near the till starts it too). While robbing, the bag's progress shows and a tick goes to the
// host every 200 ms saying whether I still aim. Also the alarm bell, the pawn shop and a Fizzy Grog's wobble.
// The host (shared/room/shops.ts) decides everything.

import { ITEMS, type ItemId } from "../../../shared/items";
import type { Look } from "../../../shared/protocol";
import { resolveLook, withSlot } from "../../../shared/look";
import { COUNTER_R, ROB_R, pawnPrice, shopKindOf, stockOf, wareById, type Ware } from "../../../shared/shops/catalog";
import { inv } from "../../hud/inventory";
import { saveProfile } from "../../progress";
import { SHOP_BOUGHT, SHOP_BROKE, isShoeShop, openShop } from "../../ui/shop";
import { setFitting } from "./camera";
import { playSound } from "../../ui/sounds";
import { keyOf } from "../../ui/settings-logic";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { npcNear } from "./npcs";
import { timeOfDay } from "../../../shared/room/clock";

let ctx: GameCtx;
let mine: (() => void) | null = null;
let panel: ReturnType<typeof openShop> | null = null;
/** The clerk I'm shopping with: their talk line (host, shared/npc/talk.ts: about their shop, or what they see) shows in the panel. */
let clerkId: string | null = null;
let robbing: { b: number; k: number; next: number } | null = null;
let tryRobAt = 0, tipsyUntil = 0, hicAt = 0, wob = { yaw: 0, pitch: 0 };
/** building -> in-game day its till was emptied (from "robbed" and the host's "empty" answer): no Rob prompt, no aim hold-up. */
const emptied = new Map<number, number>();
const today = () => timeOfDay(ctx.net.state.clock, ctx.net.serverNow()).day;
let bar: HTMLDivElement;
const tipsy = new Map<string, number>();

const held = () => inv.state.slots[inv.state.selected] ?? null;
const armed = () => { const s = held(); return !!s && ITEMS[s.id].kind === "weapon"; };
const cash = () => ctx.net?.state.players.find((p) => p.id === ctx.net.myId)?.cash ?? 0;

function setLabel(label: string, act: () => void) {
  const btn = ctx.promptBtn;
  if (btn.classList.contains("on") && !mine) return;
  const k = keyOf(ctx.input.bindings, "interact");
  if (btn.dataset.label !== label + k) { btn.dataset.label = label + k; btn.innerHTML = `${label} <kbd>${k}</kbd>`; }
  btn.classList.add("on");
  mine = act;
}

/** The shop I'm standing in, its till and whoever is behind it. */
function here() {
  const it = ctx.world.interior.active, kind = it ? shopKindOf(it) : null, till = it?.spawns.find((s) => s.role === "clerk");
  if (!it || !kind || !till) return null;
  const clerk = npcNear(till.x, till.z, 2.5, "clerk");
  return { it, kind, till, clerk: clerk && clerk.mood !== "ko" && clerk.mood !== "dead" ? clerk : null };
}

function open() {
  const s = here();
  if (!s || panel) return;
  ctx.modalOpen = true;
  let tried: Look | null = null;
  panel = openShop(ctx.uiRoot, s.it.name, s.kind, {
    cash,
    sellables: () => {
      const n = new Map<ItemId, number>();
      for (const x of inv.state.slots) if (x && pawnPrice(x.id) > 0) n.set(x.id, (n.get(x.id) ?? 0) + x.n);
      return [...n].map(([id, k]) => ({ id, n: k }));
    },
    buy: (w) => { if (w.price > cash()) panel?.say(SHOP_BROKE[Math.floor(Math.random() * SHOP_BROKE.length)]); else ctx.net.send({ t: "shop_buy", ware: w.id }); },
    sell: (id, n) => ctx.net.send({ t: "shop_sell", item: id, n }),
    preview: (w: Ware | null) => { // 3D try-on: wear it in the dollhouse until you leave the row
      tried = w?.look ? withSlot(ctx.profile.look, w.look[0], w.look[1], w.colour) : null;
      ctx.myAvatar.setLook(tried ?? ctx.profile.look);
    },
    wearing: (w) => {
      if (w.look?.[0] !== "shoes") return false;
      const o = resolveLook(ctx.profile.look);
      return o.shoes === w.look[1] && o.shoeColor === (w.colour ?? "");
    },
    onClose: () => { panel = null; clerkId = null; ctx.modalOpen = false; setFitting(false); },
  }, stockOf(s.it));
  if (isShoeShop(stockOf(s.it))) setFitting(true);
  clerkId = s.clerk?.id ?? null;
  if (clerkId) ctx.net.send({ t: "npc_talk", id: clerkId });
}

/** I'm in reach of a staffed till: its "Shop at" / "Rob the till" prompt beats "Talk to <clerk>" (interact.ts). */
export function atCounter(): boolean {
  const s = ctx?.net && here();
  if (!s || !s.clerk) return false;
  return Math.hypot(ctx.me.x - s.till.x, ctx.me.z - s.till.z) < (armed() ? ROB_R : COUNTER_R);
}

/** A hold-up is running: the till is mine to empty here, so interiors offers no "Empty the till" over it. */
export const isRobbing = () => robbing !== null;

function showBar(k: number | null) {
  bar.style.display = k === null ? "none" : "block";
  if (k !== null) (bar.lastElementChild!.firstElementChild as HTMLElement).style.width = `${Math.min(100, k * 100)}%`;
}

function update(now: number) {
  const { me, input } = ctx;
  mine = null;
  if (panel && (!here() || Math.hypot(me.x - here()!.till.x, me.z - here()!.till.z) > COUNTER_R + 1)) panel.close();
  if (robbing && now >= robbing.next) { robbing.next = now + 200; ctx.net.send({ t: "shop_rob_tick", aim: input.down("aim") }); }
  if (robbing || panel || ctx.myCarId() || ctx.modalOpen || ctx.talking || ctx.knockedOut()) return;
  const s = here();
  if (!s?.clerk) return;
  const d = Math.hypot(me.x - s.till.x, me.z - s.till.z);
  const empty = (emptied.get(s.it.building) ?? -1) >= today();
  if (armed() && d < ROB_R && !empty) {
    const rob = () => { tryRobAt = now + 1500; ctx.net.send({ t: "shop_rob" }); };
    if (input.down("aim") && now > tryRobAt && s.clerk.mood !== "cower") rob(); // pointing a weapon at the clerk is a hold-up
    else setLabel("Rob the till", rob);
  } else if (d < COUNTER_R) setLabel(stockOf(s.it).length ? `Shop at ${s.it.name}` : "Talk", open);
  else if (armed() && d < ROB_R) setLabel("Till's empty (robbed today)", () => {});
  const act = mine as (() => void) | null;
  if (act && input.pressed("interact")) act();
}

/** Fizzy Grog: the camera sways (an offset added and taken off again every frame, so it never drifts) and I hiccup. */
function wobble(now: number) {
  ctx.cam.yaw -= wob.yaw; ctx.cam.pitch -= wob.pitch;
  const k = Math.max(0, Math.min(1, (tipsyUntil - now) / 4000)); // eases off over the last 4 s
  wob = { yaw: Math.sin(now / 700) * 0.09 * k, pitch: Math.sin(now / 1100) * 0.04 * k };
  ctx.cam.yaw += wob.yaw; ctx.cam.pitch += wob.pitch;
  if (now < hicAt) return;
  hicAt = now + 2200 + Math.random() * 2500;
  for (const [id, until] of tipsy) {
    if (now > until) { tipsy.delete(id); continue; }
    ctx.avatarOf(id)?.say("*hic!*");
    if (id === ctx.net.myId) playSound("flop");
  }
}

export const shopsSystem: System = {
  name: "shops",
  init(c) {
    ctx = c;
    bar = document.createElement("div");
    bar.style.cssText = "position:fixed;left:50%;bottom:120px;width:260px;margin-left:-130px;z-index:26;display:none;font:900 16px Nunito,system-ui;color:#fff1d6;text-align:center;text-shadow:0 2px 0 #1b0f2e";
    bar.innerHTML = `<div>Clerk filling the bag: stay at the till. Hold RMB (aim) to hurry them</div><div style="height:14px;margin-top:4px;border-radius:7px;background:#1b0f2ecc;border:2px solid #fff1d6;overflow:hidden"><div style="height:100%;width:0;background:#7ef0c8"></div></div>`;
    document.body.append(bar);
    ctx.promptBtn.addEventListener("click", () => mine?.());
    addEventListener("keydown", (e) => { if (panel && e.code === "Escape") { e.stopPropagation(); panel.close(); } }, true);
  },
  update() {
    if (!ctx.net) return;
    const now = performance.now();
    update(now);
    panel?.update();
    if (tipsy.size || wob.yaw || wob.pitch) wobble(now);
  },
  onMessage(m) {
    if (m.t === "wallet") panel?.update();
    if (m.t === "npc" && m.ev === "say" && panel && m.id === clerkId) panel.say(m.text);
    if (m.t === "interior" && m.ev === "exit") { panel?.close(); robbing = null; showBar(null); }
    if (m.t !== "shop") return;
    const me = ctx.net.myId;
    switch (m.ev) {
      case "bought": {
        const w = wareById(m.ware);
        if (m.look) { ctx.profile.look = m.look; saveProfile(ctx.profile); ctx.myAvatar.setLook(m.look); }
        playSound("coin");
        ctx.toast(`Bought ${w?.name ?? m.ware}`);
        panel?.say(SHOP_BOUGHT[Math.floor(Math.random() * SHOP_BOUGHT.length)]);
        panel?.refresh();
        break;
      }
      case "sold": playSound("coin"); ctx.toast(`Sold ${ITEMS[m.item].name}${m.n > 1 ? ` x${m.n}` : ""} for $${m.cash}`); setTimeout(() => panel?.refresh(), 100); break;
      case "rob":
        if (m.by !== me) break;
        robbing ??= { b: m.building, k: 0, next: 0 };
        robbing.k = m.k;
        showBar(m.k);
        break;
      case "empty": emptied.set(m.building, today()); ctx.toast("The till's empty. Come back tomorrow"); break;
      case "robbed": case "rob_stop":
        if (m.ev === "robbed") emptied.set(m.building, today());
        if (m.by !== me) break;
        robbing = null;
        showBar(null);
        if (m.ev === "robbed") { playSound("bigwin"); ctx.toast(`Robbed the till: +$${m.cash}. Get out of here!`); }
        else ctx.toast("The clerk stopped filling the bag");
        break;
      case "fight":
        if (m.by === me) ctx.toast("The clerk pulled a shotgun from under the counter!");
        break;
      case "alarm": {
        const inside = ctx.world.interior.active?.building === m.building;
        if (!inside && Math.hypot(ctx.me.x - m.x, ctx.me.z - m.z) > 60) break;
        for (const t of [0, 1600, 3200, 4800]) setTimeout(() => playSound("alarm"), t);
        if (inside) ctx.toast("ALARM! The police are on their way");
        break;
      }
      case "tipsy":
        tipsy.set(m.id, performance.now() + m.ms);
        if (m.id === me) { tipsyUntil = performance.now() + m.ms; ctx.toast("Fizzy Grog! Everything's a bit wobbly"); }
        break;
    }
  },
};
