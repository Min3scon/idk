// Curfew, client side (ticket H2): a CURFEW tag on the HUD clock (amber from 21:30, red 22:00-05:00) and a banner
// while a patrol has stopped you. The host (shared/room/curfew.ts) runs the patrols, searches and fines.

import { curfew, type CurfewPhase } from "../../../shared/curfew";
import { timeOfDay } from "../../../shared/room/clock";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { interactHooks } from "./interact";
import { DEAL_MS } from "../../../shared/curfew";

let ctx: GameCtx;
let tag: HTMLElement | null = null, banner: HTMLElement;
let shown: CurfewPhase = "off", hideAt = 0, next = 0;
/** A potion deal at a curfew stop (Q4 #8): E slips the cop the bribe until dealUntil. */
let dealUntil = 0, deal = "";

export const curfewSystem: System = {
  name: "curfew",
  init(c) {
    ctx = c;
    banner = document.createElement("div");
    banner.style.cssText = "position:fixed;left:50%;top:18%;transform:translateX(-50%);z-index:30;display:none;max-width:min(520px,90vw);padding:10px 18px;border:3px solid #1b0f2e;border-radius:12px;background:#fff1d6;color:#1b0f2e;font:800 17px Nunito,sans-serif;text-align:center;box-shadow:0 5px 0 #1b0f2e;pointer-events:none";
    document.body.append(banner);
  },
  update(_dt, now) {
    if (hideAt && now > hideAt) { banner.style.display = "none"; hideAt = 0; }
    if (performance.now() < dealUntil && !interactHooks.first) interactHooks.first = { label: deal, use: () => { ctx.net.send({ t: "curfew_bribe" }); dealUntil = 0; } };
    if (now < next || !ctx.net?.state.clock) return;
    next = now + 500;
    const t = timeOfDay(ctx.net.state.clock, ctx.net.serverNow()), phase = curfew(t.hour + t.minute / 60);
    if (!tag?.isConnected) {
      const clock = document.querySelector(".hm-clock");
      if (!clock) return;
      tag = document.createElement("span");
      tag.style.cssText = "margin-left:6px;padding:0 6px;border-radius:6px;font-weight:900;color:#1b0f2e";
      clock.append(tag);
      shown = "off";
      tag.style.display = "none";
    }
    if (phase === shown) return;
    shown = phase;
    tag.style.display = phase === "off" ? "none" : "";
    tag.style.background = phase === "on" ? "#ff5a5a" : "#f2b632";
    tag.textContent = phase === "on" ? "CURFEW" : "CURFEW 22:00";
  },
  onMessage(m) {
    if (m.t !== "curfew") return;
    dealUntil = m.ev === "deal" ? performance.now() + DEAL_MS : 0;
    deal = `Slip ${m.cop ?? "the cop"} $${m.bribe ?? 0}`;
    banner.textContent = m.ev === "stop" ? `STOPPED! ${m.text}` : m.text;
    banner.style.display = "";
    banner.style.background = m.ev === "run" ? "#ff8fb8" : m.ev === "stop" || m.ev === "search" || m.ev === "deal" ? "#ffe9a8" : "#fff1d6";
    // a stop stays up until the search ends (or 12 s); the outcome shows for 5 s
    hideAt = performance.now() + (m.ev === "stop" || m.ev === "search" ? 12_000 : m.ev === "deal" ? DEAL_MS : 5000);
    playSound(m.ev === "run" ? "whoosh" : "click");
  },
};
