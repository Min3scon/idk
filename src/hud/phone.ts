// The phone (P): Messages, Map, Contacts, Bank, Camera (selfie + emotes), Settings. Other tickets send texts with
// phone.messages.push({ from, text, kind }) (works before the phone is built; unread ones badge the app and hit the feed).

import { BODY_EMOTES, type EmoteId } from "../../shared/protocol";
import { ATMS, ATM_RANGE, COLLECT_HOUR, COLLECT_MIN, COLLECT_RATE, DEBT_RANGE, SHARK_OFFICE, bankLog, moveText } from "../../shared/room/economy";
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
import { DEALER, EFFECTS, HELPER, RANKS, effectNames, rankOf } from "../../shared/potions";
import { districtName } from "./maplayer";
import type { District } from "../../shared/town";

export type ThreadKind = "customer" | "shark" | "crew" | "other";
export interface PhoneMessage { from: string; text: string; kind?: ThreadKind; mine?: boolean }
interface Thread { from: string; kind: ThreadKind; msgs: { text: string; at: string; mine: boolean }[]; unread: number }

const KIND_COL: Record<ThreadKind, string> = { shark: "#ff3d7f", customer: "#ff7a59", crew: "#2bb3a3", other: "#7a5fbf" };
const KIND_ICON: Record<ThreadKind, IconName> = { shark: "fin", customer: "bag", crew: "person", other: "bubble" };

const threads = new Map<string, Thread>();
let clockText = () => "";
let refresh = () => {};
let isOpen = () => false;

/** The Story app (ST1): filled in by the story system (src/game/systems/story.ts). */
export const storyHooks = {
  tracked: () => true,
  setTracked: (_on: boolean) => {},
  /** A crewmate's job invite is waiting: the phone opens on the Story app. */
  invited: () => false,
  act: (_what: "start" | "join" | "quit") => {},
  gps: () => {},
  info: (): { title: string; mission: string; lines: string[]; act: "start" | "join" | "quit" | null; label: string; mine: boolean } | null => null,
};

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
  | { app: "bank" } | { app: "camera" } | { app: "settings" } | { app: "jobs" } | { app: "homes" } | { app: "fizz" } | { app: "story" };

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
      text: `Collection at 0${COLLECT_HOUR}:00. I take ${Math.round(COLLECT_RATE * 100)}% of the ${formatMoney(debt)} you owe, at least ${formatMoney(COLLECT_MIN)}, out of the crew bank, then your pockets. Don't make me send the boys.`,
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
          ["Story", "star", "#f2b632", () => go({ app: "story" })],
          ["Map", "map", "#e0a21f", () => { close(); hooks.openMap(); }],
          ["Contacts", "phone", "#ff3d7f", () => go({ app: "contacts" })],
          ["Crew bank", "cash", "#3f8f5a", () => go({ app: "bank" })],
          ["Camera", "camera", "#4b3a8a", () => { hudFlags.selfie = true; go({ app: "camera" }); }],
          ["Jobs", "bag", "#7a1730", () => go({ app: "jobs" })],
          ["Homes", "house", "#c48bff", () => go({ app: "homes" })],
          ["Fizz Biz", "glass", "#ff4f8b", () => go({ app: "fizz" })],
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
        for (const p of crew) row(p.name, p.connected ? "Online. Hand cash over face to face" : "Offline", "person", p.look.color, () => go({ app: "bank" }));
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
        // ECO2: one crew bank. Deposit anywhere, withdraw at an ATM (the server checks both), pay Sal by wire;
        // cash pays Sal in person at his office. Every move is logged for the whole crew.
        const st = net().state, cash = me?.cash ?? 0, { x, z } = ctx.me;
        const atAtm = ATMS.some((a) => Math.hypot(x - a.x, z - a.z) <= ATM_RANGE);
        const atSal = Math.hypot(x - SHARK_OFFICE.x, z - SHARK_OFFICE.z) <= DEBT_RANGE;
        const list = bar(atAtm ? "Crew bank · ATM" : "Crew bank", "#3f8f5a");
        const big = h("div", "hm-big", list);
        h("small", "", big, "Crew bank, shared by everyone");
        h("b", "", big, formatMoney(st.crewBank ?? 0));
        const kv = (k: string, v: string, bad = false) => { const r = h("div", bad ? "hm-kv bad" : "hm-kv", list); h("span", "", r, k); h("b", "", r, v); };
        kv("Cash on you", formatMoney(cash));
        if (st.debt) kv("Crew debt", formatMoney(st.debt), true);
        const f = h("div", "hm-form", list);
        const amount = h("input", "", f);
        amount.type = "number"; amount.min = "1"; amount.step = "1"; amount.placeholder = "Amount";
        amount.setAttribute("aria-label", "Amount");
        const chips = h("div", "hm-chips", f);
        for (const v of [100, 500, 1000]) button("hm-btn alt", formatMoney(v), chips, () => { amount.value = String(v); });
        button("hm-btn alt", "All cash", chips, () => { amount.value = String(cash); });
        const ask = (have: number, what: string) => {
          const n = Math.floor(Number(amount.value));
          if (!(n > 0)) { note = "Type an amount."; render(); return 0; }
          if (n > have) { note = `${what} only has ${formatMoney(have)}.`; render(); return 0; }
          return n;
        };
        const send = (m: Parameters<ReturnType<typeof net>["send"]>[0]) => { net().send(m); note = ""; amount.value = ""; };
        const acts = h("div", "hm-chips", f);
        button("hm-btn go", "Deposit", acts, () => { const n = ask(cash, "Your pocket"); if (n) send({ t: "bank", action: "deposit", amount: n }); });
        if (atAtm) button("hm-btn go", "Withdraw", acts, () => { const n = ask(st.crewBank, "The crew bank"); if (n) send({ t: "bank", action: "withdraw", amount: n }); });
        if (st.debt > 0) {
          button("hm-btn alt", "Pay Sal", acts, () => { const n = ask(st.crewBank, "The crew bank"); if (n) send({ t: "pay_debt", amount: n, from: "bank" }); });
          if (atSal) button("hm-btn alt", "Pay Sal in cash", acts, () => { const n = ask(cash, "Your pocket"); if (n) send({ t: "pay_debt", amount: n, from: "cash" }); });
        }
        h("div", "hm-note", list, note || (atAtm ? "" : "Withdraw at any ATM."));
        h("div", "hm-sec", list, "Last moves");
        const log = bankLog(st);
        if (!log.length) h("div", "hm-empty", list, "No moves yet. Whatever goes in here, the whole crew can use.");
        for (let i = log.length - 1; i >= 0; i--) {
          const m = log[i], r = h("div", "hm-row", list), d = h("div", "", r);
          avatar(r, m.k === "in" ? "cash" : m.k === "out" ? "bag" : "fin", m.k === "in" ? "#3f8f5a" : m.k === "out" ? "#e0a21f" : KIND_COL.shark);
          r.append(d);
          h("b", "", d, moveText(m));
          h("small", "", d, `Day ${m.day}, ${formatClock(Math.floor(m.min / 60), m.min % 60)}`);
        }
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
      case "story": {
        // ST1/Z21: the story's jobs: the job card (goal, pay, solo or with crew), start / join / quit, track it or not
        const list = bar("Story", "#b8860b"), S = storyHooks.info();
        if (!S) { h("div", "hm-empty", list, "The story starts with the crew's first run."); break; }
        const info = (r: Element, title: string, sub: string) => { const d = h("div", "", r); h("b", "", d, title); h("small", "", d, sub); };
        info(h("div", "hm-row", list), S.title, S.mission);
        for (const l of S.lines) h("div", "hm-row", list, l);
        const act = S.act;
        if (act) info(button("hm-row", "", list, () => { storyHooks.act(act); if (act === "quit") render(); else close(); }), S.label,
          act === "start" ? "You lead it; your crew gets an invite and can join or keep playing" : act === "join" ? "Help out and get paid too" : "Back to free roam; progress is kept");
        const on = storyHooks.tracked();
        if (S.mine) info(button("hm-row", "", list, () => { storyHooks.setTracked(!on); render(); }), on ? "Tracking: on" : "Tracking: off", on ? "Tap to hide the goal and its GPS pin" : "Tap to show the goal and its GPS pin again");
        if (S.mine && on) info(button("hm-row", "", list, () => { storyHooks.gps(); close(); }), "Show on GPS", "Point the GPS at the job again");
        h("div", "hm-empty", list, "Free roam any time: jobs wait until someone starts them.");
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
      case "fizz": {
        // EMP1: the potion business. Rank, deliveries (GPS), regulars and who serves them, dealers, the lab helper, the book.
        const list = bar("Fizz Biz", "#ff4f8b"), P = net()?.state.potions;
        if (!P) { h("div", "hm-empty", list, "Brew a potion in the Rover to start the business."); break; }
        const rank = rankOf(P.rep), R = RANKS[rank], N = RANKS[rank + 1];
        const info = (r: Element, title: string, sub: string) => { const d = h("div", "", r); h("b", "", d, title); h("small", "", d, sub); };
        const row = (title: string, sub: string, ico: IconName, col: string, fn: () => void) => { const r = button("hm-row", "", list, fn); avatar(r, ico, col); info(r, title, sub); return r; };
        const gps = (p: { x: number; z: number }) => () => { setWaypoint(p); close(); };
        row(R.name, `${P.rep} rep${N ? `. ${N.name} at ${N.rep}: ${N.districts} districts, ${N.dealers} dealer${N.dealers === 1 ? "" : "s"}${N.helper && !R.helper ? ", a lab helper" : ""}` : ". Top rank!"}`, "star", "#f2b632", () => {});
        h("div", "hm-sec", list, `Deliveries (${P.orders.length})`);
        if (!P.orders.length) h("div", "hm-empty", list, "No orders right now. Regulars text when they want more.");
        for (const o of P.orders) row(o.name, `${o.sample ? "Free sample" : `${o.qty} x ${EFFECTS[o.want].name}`} at ${o.place}. Tap for GPS`, "bag", "#2bb3a3", gps(o));
        const dealerName = (id?: string) => P.dealers.find((d) => d.id === id)?.name;
        h("div", "hm-sec", list, `Dealers (${P.dealers.length}/${R.dealers})`);
        for (const d of P.dealers) {
          const jail = d.jail > net().serverNow();
          const r = row(d.name, `${jail ? "IN JAIL. " : ""}${d.place}: ${d.stock} bottles, ${formatMoney(d.cash)} to collect, ${d.customers} regulars, ${d.sold} sold. Tap for GPS`, "person", jail ? "#7a1730" : "#c48bff", gps(d));
          const f = button("hm-btn", "Fire", r, () => net().send({ t: "potion_dealer", action: "fire", dealer: d.id }));
          f.style.marginLeft = "auto";
        }
        if (P.dealers.length < R.dealers) row(`Hire a dealer (${formatMoney(DEALER.hire[P.dealers.length] ?? DEALER.hire[DEALER.hire.length - 1])})`, `They take a district's regulars and keep ${DEALER.cut * 100}%. Hand them potions in person`, "person", "#f2b632", () => net().send({ t: "potion_dealer", action: "hire" }));
        else if (!R.dealers) h("div", "hm-empty", list, `Dealers work for a ${RANKS.find((x) => x.dealers)!.name} or better.`);
        h("div", "hm-sec", list, "Lab helper");
        const hp = P.helper;
        if (!hp) {
          if (R.helper) row(`Hire a lab helper (${formatMoney(HELPER.hire)})`, "Brews a book recipe every few minutes from supply money you give them", "glass", "#f2b632", () => net().send({ t: "potion_helper", action: "hire" }));
          else h("div", "hm-empty", list, `A lab helper works for a ${RANKS.find((x) => x.helper)!.name} or better.`);
        } else {
          const i = P.recipes.findIndex((r) => r.name === hp.recipe);
          row(`Brewing: ${hp.recipe ?? "nothing"}`, `${hp.cost ? `${formatMoney(hp.cost)} a batch. ` : ""}Tap to switch recipe`, "glass", "#2bb3a3", () => {
            const nx = P.recipes[(i + 1) % Math.max(1, P.recipes.length)];
            if (nx) net().send({ t: "potion_helper", action: "recipe", name: nx.name });
          });
          row(`Supply money ${formatMoney(hp.float)}`, "Tap to give them $100", "cash", "#3f8f5a", () => net().send({ t: "potion_helper", action: "fund", amount: 100 }));
          row(`${hp.shelf} bottles on the shelf`, "Pick them up at any brew station", "bag", "#c48bff", () => {});
        }
        h("div", "hm-sec", list, `Regulars (${P.regulars.length})`);
        for (const c of P.regulars) row(c.name, `${districtName(c.district as District)}. Likes ${c.likes.map((e) => EFFECTS[e].name).join(", ")}. ${"★".repeat(c.std + 1)} standards. ${c.dealer ? `Served by ${dealerName(c.dealer)}` : "You serve them"}${P.dealers.length ? " (tap to switch)" : ""}`, "person", "#ff3d7f", () => {
          if (!P.dealers.length) return;
          const k = P.dealers.findIndex((d) => d.id === c.dealer), nx = P.dealers[k + 1]; // you -> dealer 1 -> dealer 2 -> ... -> you
          net().send({ t: "potion_dealer", action: "assign", customer: c.id, ...(nx ? { dealer: nx.id } : {}) });
        });
        h("div", "hm-sec", list, `Recipe book (${P.recipes.length})`);
        for (const r of P.recipes) row(r.name, `${r.effects ? effectNames(r.effects) : ""}${r.by ? `. Found by ${r.by}` : ""}`, "glass", "#e0a21f", () => {});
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
    ctx.net?.send({ t: "pose", pose: id }); // CO1: the crew sees the pose too (group photos)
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
    at = app === "bank" ? { app: "bank" } : app === "messages" ? { app: "messages" } : !app && storyHooks.invited() ? { app: "story" } : { app: "home" };
    render();
  }
  function close() {
    if (!open) return;
    open = false;
    if (screen.contains(document.activeElement)) (document.activeElement as HTMLElement).blur(); // or the game's keys stay off
    hudFlags.selfie = false;
    frame.classList.remove("on");
    ctx.modalOpen = false;
    at = { app: "home" };
  }
  openFn = openPhone;
  closeFn = close;
  refresh = () => { if (open && (at.app === "messages" || at.app === "thread" || at.app === "home")) render(); };
  /** The crew bank moved (state): redraw its app, keeping an amount you're typing (Q6 R12: it went stale instead). */
  const bankChanged = () => {
    if (!open || (at.app !== "bank" && at.app !== "fizz")) return;
    const typed = typing() && screen.contains(document.activeElement) ? (document.activeElement as HTMLInputElement).value : null;
    render();
    const box = typed === null ? null : screen.querySelector("input");
    if (box) { box.value = typed!; box.focus(); }
  };

  const typing = () => { const a = document.activeElement; return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA"); };
  window.addEventListener("keydown", (e) => {
    if (open && e.code === "Backspace" && !typing()) { e.preventDefault(); back(); }
    // The game's keys skip text boxes, but P and Esc can't go into the bank's number box: put the phone away (Q6 R12)
    if (open && (e.code === "KeyP" || e.code === "Escape") && !e.repeat && (document.activeElement as HTMLInputElement | null)?.type === "number" && screen.contains(document.activeElement)) { e.preventDefault(); close(); }
  });

  let lastMinute = "";
  return {
    get open() { return open; },
    bankChanged,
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
