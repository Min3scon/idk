// The House (ticket 19) on the client: the new floor and shared screens, the Rocket Rover / Wheel of Fortune Bay
// betting card (top right while you're inside), the velvet rope, heater flames, jackpot and pit-boss moments.
// Everything shared is host-driven (shared/room/house.ts): screens are drawn from server time, so they match.

import "../../games/machine-panel.css";
import "./house.css";
import { ConeGeometry, InstancedMesh, Matrix4 } from "three";
import type { ServerMsg } from "../../../shared/protocol";
import { RR_SCREEN, WOFB_WHEEL } from "../../../shared/layout";
import { ropeOpen } from "../../../shared/story";
import { HIGH_LIMIT, HIGH_LIMIT_CASH, inHighLimit, RR_BET_MS, rrMultiplier, WOFB_BET_MS, WOFB_COLOURS, WOFB_PAYS, WOFB_SEGMENTS } from "../../../shared/house";
import { HEATER, inHouse, type HouseEvent, type HouseState } from "../../../shared/room/house";
import { timeOfDay } from "../../../shared/room/clock";
import { createHouseFloor, type HouseFloor } from "../../world/house-floor";
import { glow } from "../../world/materials";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let floor: HouseFloor;
let st: HouseState | null = null;
let card: HTMLElement;
let flames: InstancedMesh;
const m4 = new Matrix4();
let stake = 100;
let cash = 0, cashAt = 0, cardAt = 0, ropeToastAt = 0;
let lastRrPhase = "", lastWofbPhase = "";
const STAKES = [10, 100, 1_000, 10_000];
const HEX = ["#d7263d", "#2f6fdc", "#1fb55a", "#ffd23f"];
const $ = (n: number) => "$" + Math.floor(n).toLocaleString("en-US");
const short = (n: number) => (n >= 1000 ? `$${n / 1000}k` : `$${n}`);

function onEvent(ev: HouseEvent) {
  const me = ev.id === ctx.net.myId;
  if (ev.k === "jackpot") {
    floor.flash();
    if (!me) { ctx.toast(`JACKPOT! ${ev.name} hit the progressive for ${$(ev.amount)}!`); playSound("bigwin"); }
  } else if (ev.k === "pit" && me) {
    ctx.toast(ev.text);
    if (ev.ev === "eject") {
      Object.assign(ctx.me, { x: ev.x, z: ev.z, vx: 0, vz: 0 });
      ctx.cam.snap = true;
      ctx.juice.shake(0.4, 0.4);
    }
  } else if (ev.k === "heater" && me) {
    ctx.toast(`🔥 ON A HEATER: ${ev.n} wins in a row!`);
    ctx.juice.streak(ev.n);
  }
}

/** Sad trombone when the rocket pops with my stake on it, or the wheel lands on someone else's colour. */
function phaseChanges(h: HouseState) {
  const myId = ctx.net.myId;
  if (h.rr.phase !== lastRrPhase) {
    if (h.rr.phase === "popped" && h.rr.bets.some((b) => b.id === myId && !b.cashed)) playSound("trombone");
    if (h.rr.phase === "flying" && inHouse(ctx.me.x, ctx.me.z)) playSound("whoosh");
    lastRrPhase = h.rr.phase;
  }
  if (h.wofb.phase !== lastWofbPhase) {
    if (h.wofb.phase === "result") {
      const mine = h.wofb.bets.filter((b) => b.id === myId);
      if (mine.length && !mine.some((b) => b.colour === winColour(h))) playSound("trombone");
    }
    if (h.wofb.phase === "spinning") playSound("spin");
    lastWofbPhase = h.wofb.phase;
  }
}

const winColour = (h: HouseState): number => (h.wofb.seg >= 0 ? WOFB_SEGMENTS[h.wofb.seg] : -1);

/** The betting card: rebuilt a few times a second (actions use pointerdown so a rebuild never eats a click). */
function renderCard(now: number) {
  const h = st!, r = h.rr, w = h.wofb, myId = ctx.net.myId;
  const mine = r.bets.find((b) => b.id === myId);
  const el = now - r.at, m = r.phase === "flying" ? rrMultiplier(el) : r.crash || 1;
  let rr = "";
  if (r.phase === "betting") rr = `<div class="hs-sub">Launch in <b>${Math.max(0, Math.ceil((RR_BET_MS - el) / 1000))}s</b> · ${r.bets.length} riding</div>` +
    (mine ? `<div class="hs-sub">You're on for <b>${$(mine.amount)}</b>. Hold tight.</div>` : `<div class="hs-row"><button class="mp-btn mp-go" data-act="rr">Ride ${short(stake)}</button></div>`);
  else if (r.phase === "flying") rr = `<div class="hs-big hs-up">×${m.toFixed(2)}</div>` +
    (mine && !mine.cashed ? `<div class="hs-row"><button class="mp-btn mp-gold mp-big" data-act="cash">CASH OUT ${$(mine.amount * m)}</button></div>` : mine ? `<div class="hs-sub">Cashed at <b>×${mine.cashed.toFixed(2)}</b></div>` : `<div class="hs-sub">Next launch soon</div>`);
  else rr = `<div class="hs-big hs-pop">POPPED ×${r.crash.toFixed(2)}</div>` + (mine ? `<div class="hs-sub">${mine.cashed ? `You bailed at ×${mine.cashed.toFixed(2)}` : "You went down with the Rover"}</div>` : "");
  let wheel = "";
  if (w.phase === "betting") {
    const left = Math.max(0, Math.ceil((WOFB_BET_MS - (now - w.at)) / 1000));
    wheel = `<div class="hs-h">🎡 WHEEL OF FORTUNE BAY <span class="hs-t">${left}s</span></div><div class="hs-row">${WOFB_PAYS.map((p, c) => `<button class="mp-btn hs-col" style="--c:${HEX[c]}" data-act="wofb" data-c="${c}">${WOFB_COLOURS[c]} ×${p}</button>`).join("")}</div>` +
      (w.bets.some((b) => b.id === myId) ? `<div class="hs-sub">Your bets: ${w.bets.filter((b) => b.id === myId).map((b) => `${WOFB_COLOURS[b.colour]} ${$(b.amount)}`).join(", ")}</div>` : "");
  } else if (w.phase === "spinning" || w.phase === "result") wheel = `<div class="hs-h">🎡 WHEEL OF FORTUNE BAY</div><div class="hs-sub">${w.phase === "spinning" ? "Round and round..." : `<b style="color:${HEX[winColour(h)]}">${WOFB_COLOURS[winColour(h)]}</b> wins!`}</div>`;
  const heat = h.heat[myId] ?? 0;
  card.innerHTML = `<div class="hs-h">🚀 ROCKET ROVER</div>${rr}${wheel}` +
    `<div class="hs-row hs-stakes">${STAKES.map((s) => `<button class="mp-btn${s === stake ? " hs-on" : ""}" data-act="stake" data-s="${s}">${short(s)}</button>`).join("")}</div>` +
    `<div class="hs-jp">JACKPOT ${$(h.pot)}</div>${heat >= HEATER ? `<div class="hs-heat">🔥 ON A HEATER ×${heat}</div>` : ""}` +
    (inHighLimit(ctx.me.x, ctx.me.z) ? `<div class="hs-sub">High-limit room · $50k+ wallets only</div>` : "");
}

export const houseSystem: System = {
  name: "house",
  init(c) {
    ctx = c;
    floor = createHouseFloor(ctx.scene, ctx.quality);
    flames = new InstancedMesh(new ConeGeometry(0.2, 0.55, 6), glow(0xff7a1a, { opacity: 0.9 }), 8);
    flames.frustumCulled = false; flames.count = 0;
    ctx.scene.add(flames);
    card = document.createElement("div");
    card.className = "hs-card";
    card.dataset.zone = "house"; // __ll.uiOverlaps() checks it against the money stack
    card.hidden = true;
    ctx.uiRoot.appendChild(card);
    card.addEventListener("pointerdown", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
      if (!b || !ctx.net) return;
      e.stopPropagation();
      const act = b.dataset.act;
      if (act === "stake") stake = Number(b.dataset.s);
      else if (act === "rr") ctx.net.send({ t: "rr_bet", amount: Math.min(stake, Math.max(10, Math.floor(cash))) });
      else if (act === "cash") ctx.net.send({ t: "rr_cash" });
      else if (act === "wofb") ctx.net.send({ t: "wofb_bet", colour: Number(b.dataset.c), amount: Math.min(stake, Math.max(10, Math.floor(cash))) });
      playSound("chip");
      cardAt = 0;
    });
  },
  update(dt) {
    if (!ctx.net) return;
    const now = ctx.net.serverNow(), pnow = performance.now();
    if (pnow - cashAt > 250) { cashAt = pnow; cash = ctx.net.state.players.find((p) => p.id === ctx.net.myId)?.cash ?? 0; }
    const clock = ctx.net.state.clock;
    const chapter = ctx.net.state.chapter ?? 4, open = ropeOpen(chapter, cash, HIGH_LIMIT_CASH);
    floor.update(dt, now, st, clock ? timeOfDay(clock, now).night : 0, open, ctx.camera.position);
    // the velvet rope: closed before chapter 4, under $50k you bounce off it in chapter 4, open from chapter 5
    if (!open && inHighLimit(ctx.me.x, ctx.me.z)) {
      ctx.me.z = HIGH_LIMIT.maxZ + 0.55;
      if (pnow - ropeToastAt > 2500) { ropeToastAt = pnow; ctx.toast(chapter < 4 ? "Velvet rope: the high-limit room opens in chapter 4." : `Velvet rope: ${$(HIGH_LIMIT_CASH)} cash on you to get in.`); }
    }
    if (!st) return;
    // heater flames over everyone on a streak (one instanced draw)
    let n = 0;
    for (const id in st.heat) {
      if (st.heat[id] < HEATER || n >= 8) continue;
      const pos = id === ctx.net.myId ? ctx.myAvatar.root.position : ctx.remotes.get(id)?.avatar.root.position;
      if (!pos) continue;
      m4.makeTranslation(pos.x, pos.y + 2.55 + Math.sin(pnow / 120 + n) * 0.06, pos.z);
      flames.setMatrixAt(n++, m4);
    }
    flames.count = n;
    if (n) flames.instanceMatrix.needsUpdate = true;
    // The betting card only by the Rocket Rover screen or the big wheel, or while you're in a round; never over a table.
    const { x, z } = ctx.me, myId = ctx.net.myId;
    const near = Math.hypot(x - RR_SCREEN.x, z - RR_SCREEN.z) < 9 || Math.hypot(x - WOFB_WHEEL.x, z - WOFB_WHEEL.z) < 8;
    const inRound = st.rr.bets.some((b) => b.id === myId) || st.wofb.bets.some((b) => b.id === myId);
    const inside = inHouse(x, z) && (near || inRound) && !ctx.panelTable && !ctx.mySeat() && !ctx.modalOpen;
    card.hidden = !inside;
    if (inside && pnow - cardAt > 150) { cardAt = pnow; renderCard(now); }
  },
  onMessage(m: ServerMsg) {
    if (m.t === "welcome") { st = m.state.house ?? null; if (st) { lastRrPhase = st.rr.phase; lastWofbPhase = st.wofb.phase; } }
    else if (m.t === "house") {
      st = m.house;
      phaseChanges(st);
      if (m.ev) onEvent(m.ev);
      cardAt = 0;
    }
  },
};
