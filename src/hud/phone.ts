// The phone (P): Messages, Map, Contacts, Bank, Camera (selfie + emotes), Settings. Other tickets send texts with
// phone.messages.push({ from, text, kind }) (works before the phone is built; unread ones badge the app and hit the feed).

import { BODY_EMOTES, type EmoteId } from "../../shared/protocol";
import { COLLECT_HOUR, COLLECT_MIN, COLLECT_RATE } from "../../shared/room/economy";
import { timeOfDay } from "../../shared/room/clock";
import { MECHANIC_FEE } from "../../shared/room/cars";
import type { GameCtx } from "../game/context";
import { playSample } from "../audio/samples";
import { isMuted, playSound, setMuted } from "../ui/sounds";
import { formatClock, formatMoney } from "./format";
import { feed, hudFlags, hudHooks, setWaypoint, subtitle } from "./hud";
import { AGENCY_BUILDING, AGENCY_NAME, GARAGE_MAX, LISTING_BY } from "../../shared/homes";
import { DOORS } from "../../shared/interiors";
import { icon, type IconName } from "./icons";

export type ThreadKind = "customer" | "shark" | "crew" | "other";
export interface PhoneMessage { from: string; text: string; kind?: ThreadKind; mine?: boolean }
interface Thread { from: string; kind: ThreadKind; msgs: { text: string; at: string; mine: boolean }[]; unread: number }

const KIND_COL: Record<ThreadKind, string> = { shark: "#ff3d7f", customer: "#ff7a59", crew: "#2bb3a3", other: "#7a5fbf" };
const KIND_ICON: Record<ThreadKind, IconName> = { shark: "fin", customer: "bag", crew: "person", other: "bubble" };

const threads = new Map<string, Thread>();
let clockText = () => "";
let refresh = () => {};
let isOpen = () => false;

export const phone = {
  messages: {
    /** Add a text to the `from` thread (customers, the shark, crew, potion buyers...). */
    push(m: PhoneMessage) {
      let t = threads.get(m.from);
      if (!t) threads.set(m.from, (t = { from: m.from, kind: m.kind ?? "other", msgs: [], unread: 0 }));
      t.msgs.push({ text: m.text, at: clockText(), mine: !!m.mine });
      if (t.msgs.length > 60) t.msgs.shift();
      if (!m.mine) {
        t.unread++;
        if (!isOpen()) {
          feed(`${m.from}: ${m.text.length > 70 ? m.text.slice(0, 68) + "..." : m.text}`, "msg");
          if (!playSample("phone_buzz")) playSound("click");
        }
      }
      refresh();
    },
    list: () => [...threads.values()],
    unread: () => [...threads.values()].reduce((n, t) => n + t.unread, 0),
  },
  open: (app?: string) => openFn(app),
  close: () => closeFn(),
  get isOpen() { return isOpen(); },
};
let openFn = (_app?: string) => {};
let closeFn = () => {};

type Screen = { app: "home" } | { app: "messages" } | { app: "thread"; from: string } | { app: "contacts" } | { app: "call"; who: string; col: string; ico: IconName }
  | { app: "bank"; to?: string } | { app: "camera" } | { app: "settings" } | { app: "jobs" } | { app: "homes" };

export function createPhone(ctx: GameCtx, hooks: { openMap(): void; openSettings(): void }) {
  const body = document.createElement("div");
  body.className = "hm hm-phone-layer";
  body.style.zIndex = "36"; // above the screen-edge vignettes
  const frame = document.createElement("div");
  frame.className = "hm-phone";
  body.append(frame);
  document.body.append(body);
  const screen = document.createElement("div");
  screen.className = "hm-screen";
  frame.append(screen);

  let open = false;
  let at: Screen = { app: "home" };
  let note = "";
  isOpen = () => open;
  const net = () => ctx.net;
  clockText = () => {
    if (!ctx.net) return "";
    const t = timeOfDay(ctx.net.state.clock, ctx.net.serverNow());
    return `Day ${t.day}, ${formatClock(t.hour, t.minute)}`;
  };
  hudHooks({
    phoneOpen: () => open,
    shark: (debt) => phone.messages.push({
      from: "Sal", kind: "shark",
      text: `Collection at 0${COLLECT_HOUR}:00. I take ${Math.round(COLLECT_RATE * 100)}% of the ${formatMoney(debt)} you owe, at least ${formatMoney(COLLECT_MIN)}, out of the bank. Don't make me send the boys.`,
    }),
  });

  const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: Element, text?: string) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    parent.append(e);
    return e;
  };
  const button = (cls: string, text: string, parent: Element, fn: () => void) => {
    const b = h("button", cls, parent, text);
    b.type = "button";
    b.addEventListener("click", (e) => { e.stopPropagation(); playSound("click"); fn(); });
    return b;
  };
  const go = (s: Screen) => { at = s; note = ""; render(); };
  const back = () => {
    if (at.app === "home") return close();
    if (at.app === "camera") hudFlags.selfie = false;
    go(at.app === "thread" ? { app: "messages" } : at.app === "call" ? { app: "contacts" } : { app: "home" });
  };
  function bar(title: string, col: string) {
    const b = h("div", "hm-bar", screen);
    b.style.background = col;
    const bk = button("", "", b, back);
    bk.setAttribute("aria-label", "Back");
    bk.append(icon("back"));
    h("h3", "", b, title);
    return h("div", "hm-body", screen);
  }
  const avatar = (parent: Element, ico: IconName, col: string) => {
    const a = h("span", "hm-av", parent);
    a.style.background = col;
    a.append(icon(ico));
  };

  function render() {
    if (!open) return;
    screen.textContent = "";
    frame.classList.toggle("small", at.app === "camera");
    const s = h("div", "hm-status", screen);
    h("span", "", s, clockText());
    h("span", "", s, net()?.state.players.find((p) => p.id === net().myId)?.name ?? "");
    const me = net()?.state.players.find((p) => p.id === net().myId);
    const crew = net()?.state.players.filter((p) => p.id !== net().myId) ?? [];

    switch (at.app) {
      case "home": {
        const top = h("div", "hm-home-top", screen);
        const now = ctx.net ? timeOfDay(ctx.net.state.clock, ctx.net.serverNow()) : null;
        h("b", "", top, now ? formatClock(now.hour, now.minute) : "");
        h("span", "", top, now ? `Day ${now.day}` : "");
        if (net()?.state.debt) h("small", "", top, `Sal collects at 0${COLLECT_HOUR}:00. The crew owes ${formatMoney(net().state.debt)}.`);
        const grid = h("div", "hm-apps", screen);
        const apps: [string, IconName, string, () => void][] = [
          ["Messages", "bubble", "#2bb3a3", () => go({ app: "messages" })],
          ["Map", "map", "#e0a21f", () => { close(); hooks.openMap(); }],
          ["Contacts", "phone", "#ff3d7f", () => go({ app: "contacts" })],
          ["Bank", "cash", "#3f8f5a", () => go({ app: "bank" })],
          ["Camera", "camera", "#4b3a8a", () => { hudFlags.selfie = true; go({ app: "camera" }); }],
          ["Jobs", "bag", "#7a1730", () => go({ app: "jobs" })],
          ["Homes", "house", "#c48bff", () => go({ app: "homes" })],
          ["Settings", "sliders", "#6c6488", () => go({ app: "settings" })],
        ];
        for (const [name, ico, col, fn] of apps) {
          const b = button("hm-app", "", grid, fn);
          const tile = h("i", "", b);
          tile.style.background = col;
          tile.append(icon(ico));
          b.append(name);
          const n = name === "Messages" ? phone.messages.unread() : 0;
          if (n) h("span", "hm-badge", b, String(n));
        }
        const hint = h("div", "hm-home-hint", screen);
        hint.append(keycap("P"), " put away   ", keycap("Backspace"), " back");
        break;
      }
      case "messages": {
        const list = bar("Messages", KIND_COL.crew);
        const all = [...threads.values()].reverse();
        if (!all.length) h("div", "hm-empty", list, "No texts yet. Customers, the shark and your crew text this phone.");
        for (const t of all) {
          const r = button("hm-row", "", list, () => { t.unread = 0; go({ app: "thread", from: t.from }); });
          avatar(r, KIND_ICON[t.kind], KIND_COL[t.kind]);
          const d = h("div", "", r);
          h("b", "", d, t.from);
          h("small", "", d, t.msgs[t.msgs.length - 1]?.text ?? "");
          if (t.unread) h("span", "dot", r);
        }
        break;
      }
      case "thread": {
        const t = threads.get(at.from);
        const list = bar(at.from, KIND_COL[t?.kind ?? "other"]);
        const box = h("div", "hm-msgs", list);
        let lastAt = "";
        for (const m of t?.msgs ?? []) {
          if (m.at && m.at !== lastAt) h("time", "", box, (lastAt = m.at));
          h("p", m.mine ? "me" : "", box, m.text);
        }
        if (t) t.unread = 0;
        requestAnimationFrame(() => (list.scrollTop = list.scrollHeight));
        break;
      }
      case "contacts": {
        const list = bar("Contacts", KIND_COL.shark);
        const row = (name: string, sub: string, ico: IconName, col: string, fn: () => void) => {
          const r = button("hm-row", "", list, fn);
          avatar(r, ico, col);
          const d = h("div", "", r);
          h("b", "", d, name);
          h("small", "", d, sub);
        };
        row("Dent Doctor", `Mechanic. Brings a crew car to you, ${formatMoney(MECHANIC_FEE)}`, "car", "#2bb3a3", () => call("Dent Doctor", "#2bb3a3", "car"));
        row("Sal", net()?.state.debt ? `Loan shark. You owe ${formatMoney(net().state.debt)}` : "Loan shark. Paid off", "fin", KIND_COL.shark, () => call("Sal", KIND_COL.shark, "fin"));
        if (crew.length) h("div", "hm-sec", list, "Crew");
        for (const p of crew) row(p.name, p.connected ? "Tap to send money" : "Offline", "person", p.look.color, () => go({ app: "bank", to: p.id }));
        if (net()) row("Invite a friend", `Room ${net().state.code}. Tap to copy the link`, "person", "#f2b632", () => {
          navigator.clipboard?.writeText(location.href).then(() => feed("Invite link copied. Send it to a friend.", "info"), () => feed(`Invite: ${location.href}`, "info"));
        });
        break;
      }
      case "call": {
        const c = h("div", "hm-call", screen);
        avatar(c, at.ico, at.col);
        h("b", "", c, at.who);
        h("span", "", c, note || "Calling...");
        button("hm-btn", "Hang up", c, back);
        break;
      }
      case "homes": {
        const list = bar("Homes", "#c48bff");
        const owned = net()?.state.homes?.owned ?? {};
        if (!Object.keys(owned).length) h("div", "hm-empty", list, "The crew doesn't own a home yet. The estate agent in Old Town sells houses, flats and apartments.");
        for (const [id, o] of Object.entries(owned)) {
          const l = LISTING_BY.get(id);
          if (!l) continue;
          const r = button("hm-row", "", list, () => { setWaypoint(l.door); close(); });
          avatar(r, "house", "#f2b632");
          const d = h("div", "", r);
          h("b", "", d, l.name);
          h("small", "", d, `${o.name}'s. Stash ${formatMoney(o.stash)}, ${o.garage.length}/${GARAGE_MAX} cars. Tap for GPS`);
        }
        const r = button("hm-row", "", list, () => { setWaypoint(DOORS[AGENCY_BUILDING]!); close(); });
        avatar(r, "map", "#c48bff");
        const d = h("div", "", r);
        h("b", "", d, AGENCY_NAME);
        h("small", "", d, "Estate agent: houses, flats, apartments. Tap for GPS");
        break;
      }
      case "bank": {
        const list = bar("Bank", "#3f8f5a");
        const big = h("div", "hm-big", list);
        h("small", "", big, "Account balance");
        h("b", "", big, formatMoney(me?.bank ?? 0));
        const kv = (k: string, v: string, bad = false) => { const r = h("div", bad ? "hm-kv bad" : "hm-kv", list); h("span", "", r, k); h("b", "", r, v); };
        kv("Cash on you", formatMoney(me?.cash ?? 0));
        if (net()?.state.debt) kv("Crew debt", formatMoney(net().state.debt), true);
        h("div", "hm-sec", list, "Send to a crewmate");
        if (!crew.length) { h("div", "hm-empty", list, "Nobody else is in your crew right now."); break; }
        const f = h("div", "hm-form", list);
        const who = h("div", "hm-chips", f);
        let to = at.to ?? (crew.length === 1 ? crew[0].id : "");
        for (const p of crew) {
          const b = button(`hm-btn alt${p.id === to ? " sel" : ""}`, p.name, who, () => { (at as { to?: string }).to = p.id; render(); });
          b.setAttribute("aria-pressed", String(p.id === to));
        }
        const amount = h("input", "", f);
        amount.type = "number"; amount.min = "1"; amount.step = "1"; amount.placeholder = "Amount";
        amount.setAttribute("aria-label", "Amount");
        const chips = h("div", "hm-chips", f);
        for (const v of [100, 500, 1000]) button("hm-btn alt", formatMoney(v), chips, () => { amount.value = String(v); });
        const send = button("hm-btn go", "Send", f, () => {
          const n = Math.floor(Number(amount.value));
          const name = crew.find((p) => p.id === to)?.name;
          if (!to || !name) { note = "Pick who gets it."; return render(); }
          if (!(n > 0)) { note = "Type an amount."; return render(); }
          if (n > (me?.bank ?? 0)) { note = `You only have ${formatMoney(me?.bank ?? 0)} in the bank.`; return render(); }
          net().send({ t: "transfer", to, amount: n });
          note = `Sent ${formatMoney(n)} to ${name}.`;
          render();
        });
        send.disabled = !to;
        h("div", "hm-note", list, note);
        break;
      }
      case "camera": {
        const list = bar("Selfie", "#4b3a8a");
        h("div", "hm-sec", list, "Strike a pose");
        const grid = h("div", "hm-emotes", list);
        for (const e of BODY_EMOTES) button("hm-btn alt", e.name, grid, () => pose(e.id));
        const f = h("div", "hm-form", list);
        button("hm-btn go", "Save photo", f, snap);
        break;
      }
      case "jobs": {
        // odd jobs (the old permanent panel): what is ready now; you start them at the job board by the casino door
        const list = bar("Jobs", "#7a1730");
        const t = net().serverNow();
        for (const c of net().challenges) {
          const r = h("div", "hm-row", list);
          const d = h("div", "", r);
          h("b", "", d, c.name);
          const wait = c.readyAt - t;
          h("small", "", d, wait > 0 ? `Back in ${Math.ceil(wait / 60000)} min` : `Ready. Pays up to ${formatMoney(c.maxReward)}`);
        }
        h("div", "hm-empty", list, net().challenges.length ? "Start one at the job board by the casino door." : "No jobs on offer right now.");
        break;
      }
      case "settings": {
        const list = bar("Settings", "#6c6488");
        const toggle = (name: string, on: boolean, fn: () => void) => {
          const r = button("hm-row", "", list, () => { fn(); render(); });
          h("b", "", h("div", "", r), name);
          h("span", on ? "hm-switch on" : "hm-switch", r).setAttribute("role", "presentation");
          r.setAttribute("aria-pressed", String(on));
        };
        toggle("Sound", !isMuted(), () => setMuted(!isMuted()));
        toggle("Show HUD (F1)", !hudFlags.off, () => (hudFlags.off = !hudFlags.off));
        const r = button("hm-row", "", list, () => { close(); hooks.openSettings(); });
        h("b", "", h("div", "", r), "All game settings");
        break;
      }
    }
  }

  function keycap(k: string) {
    const i = document.createElement("i");
    i.className = "hm-key";
    i.textContent = k;
    return i;
  }

  function call(who: string, col: string, ico: IconName) {
    go({ app: "call", who, col, ico });
    const here = at;
    setTimeout(() => {
      if (at !== here) return;
      if (who === "Sal") {
        const debt = net()?.state.debt ?? 0;
        note = "On the line";
        subtitle("Sal", debt > 0 ? `${formatMoney(debt)}. That's the number. I collect at 0${COLLECT_HOUR}:00 every morning, so keep the bank topped up.` : "We're square. Come back when you need another loan.", 5000);
      } else {
        const car = net()?.state.cars.find((c) => !c.driver);
        if (!car) {
          note = "No answer";
          subtitle("Dent Doctor", "You don't own a car I can bring. Buy one at the dealership first.", 4000);
        } else {
          note = "On the way";
          net().send({ t: "car_deliver" });
          subtitle("Dent Doctor", `Your car's coming round to the nearest road. ${formatMoney(MECHANIC_FEE)}, cash.`, 4000);
        }
      }
      render();
    }, 1100);
  }

  function pose(id: EmoteId) {
    ctx.myAvatar.playEmote(id);
    ctx.reactUntil = performance.now() + (BODY_EMOTES.find((e) => e.id === id)?.loop ? 6000 : 2500);
  }

  function snap() {
    frame.style.visibility = "hidden";
    ctx.renderer.render(ctx.scene, ctx.camera);
    const url = ctx.renderer.domElement.toDataURL("image/png");
    frame.style.visibility = "";
    const a = document.createElement("a");
    a.href = url;
    a.download = `fortune-bay-selfie-${Date.now()}.png`;
    a.click();
    playSound("click");
    note = "Saved";
  }

  function openPhone(app?: string) {
    if (!ctx.net) return;
    open = true;
    frame.classList.add("on");
    ctx.modalOpen = true;
    ctx.input.releaseMouse();
    at = app === "bank" ? { app: "bank" } : app === "messages" ? { app: "messages" } : { app: "home" };
    render();
  }
  function close() {
    if (!open) return;
    open = false;
    hudFlags.selfie = false;
    frame.classList.remove("on");
    ctx.modalOpen = false;
    at = { app: "home" };
  }
  openFn = openPhone;
  closeFn = close;
  refresh = () => { if (open && (at.app === "messages" || at.app === "thread" || at.app === "home")) render(); };

  const typing = () => { const a = document.activeElement; return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA"); };
  window.addEventListener("keydown", (e) => {
    if (open && e.code === "Backspace" && !typing()) { e.preventDefault(); back(); }
  });

  let lastMinute = "";
  return {
    get open() { return open; },
    toggle() { if (typing()) return; open ? close() : openPhone(); },
    close,
    update() {
      if (!open) return;
      const c = clockText();
      if (c !== lastMinute) {
        lastMinute = c;
        if (at.app === "home") render();
        else { const s = screen.querySelector(".hm-status span"); if (s) s.textContent = c; }
      }
      if (hudFlags.selfie) {
        // selfie: swing the camera round in front of me
        ctx.cam.yaw = ctx.me.ry;
        ctx.cam.pitch = 0.1;
        ctx.cam.dist = 2.6;
      }
    },
  };
}
