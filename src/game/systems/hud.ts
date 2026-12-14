// HUD system: builds the game HUD, phone and big map, routes keys (P phone, M map, F1 HUD on/off) and server
// messages to them. Runs before the camera so selfie mode can turn it.

import { createBigMap } from "../../hud/bigmap";
import { closeBackpack, createGameHud, feed, hudFlags, subtitle } from "../../hud/hud";
import { createPhone, phone } from "../../hud/phone";
import { announceHooks } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { showSettings } from "./menus";

let ctx: GameCtx;
let hud: ReturnType<typeof createGameHud>;
let map: ReturnType<typeof createBigMap>;
let ph: ReturnType<typeof createPhone>;
let wasSelfie = false, mapFromPhone = false;

/** Esc: close the big map or the phone first (true = something closed, so don't open the pause menu). */
export function closeOverlays(): boolean {
  if (map?.open) return map.hide(), true;
  if (ph?.open) return ph.close(), true;
  if (closeBackpack()) return true;
  return false;
}

export const hudSystem: System = {
  name: "hud",
  init(c) {
    ctx = c;
    hud = createGameHud(c);
    map = createBigMap(c, () => {});
    ph = createPhone(c, { openMap: () => { map.show(); mapFromPhone = true; }, openSettings: showSettings });
    c.toast = (text) => feed(text, "info");
    announceHooks.push((text) => subtitle("", text));
    window.addEventListener("keydown", (e) => {
      // Z23: Backspace is the phone's back key: it closes the big map, back to the phone home if it came from there
      if (e.code === "Backspace" && map.open && !e.repeat) { e.preventDefault(); map.hide(); if (mapFromPhone) phone.open("home"); return; }
      if (e.code !== "F1") return;
      e.preventDefault();
      hudFlags.off = !hudFlags.off;
    });
  },
  update(dt, now) {
    if (ctx.net && ctx.mode !== "menu") {
      // never over the pause menu or another modal (Q4 R41: phone and pause both open); Esc closes the phone first
      if (ctx.input.pressed("phone") && !map.open && (ph.open || !ctx.modalOpen)) ph.toggle();
      if (ctx.input.pressed("map") && (map.open || ph.open || !ctx.modalOpen)) map.open ? map.hide() : (ph.close(), map.show(), mapFromPhone = false);
    }
    ph.update();
    if (wasSelfie && !hudFlags.selfie) {
      ctx.cam.dist = ctx.settings.camDistance;
      ctx.cam.pitch = 0.28;
    }
    wasSelfie = hudFlags.selfie;
    hud.update(dt, now);
    map.update(now);
  },
  onMessage(m) {
    hud.onMessage(m);
    if (m.t === "chat") phone.messages.push({ from: "Crew chat", kind: "crew", text: `${m.name}: ${m.text}`, mine: m.name === ctx.profile.name });
    else if (m.t === "state") ph.bankChanged();
    else if (m.t === "debt_cleared") phone.messages.push({ from: "Sal", kind: "shark", text: "Paid in full. Pleasure doing business. Call me if you need another loan." });
  },
};
