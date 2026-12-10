// The game HUD (DOM + one minimap canvas): wanted stars, cash / bank / crew debt, clock, minimap with the health and
// armour ring, street name, weapon + ammo, the one interaction prompt, the feed, subtitles. Owns the waypoint + GPS
// route (minimap, big map and a ribbon on the road while driving). Phone in phone.ts, big map in bigmap.ts.
// Other code talks to it through the exported functions; the hud system (src/game/systems/hud.ts) drives it.

import "./hud.css";
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, type Scene } from "three";
import { WEAPON, type WeaponId } from "../../shared/combat/weapons";
import { timeOfDay } from "../../shared/room/clock";
import { nearestHighway } from "../../shared/terrain";
import { PLACES, RV_SPOT, districtOf, nearestRoad } from "../../shared/town";
import type { ServerMsg } from "../../shared/protocol";
import type { GameCtx } from "../game/context";
import { playSound } from "../ui/sounds";
import { formatClock, formatDelta, formatMoney } from "./format";
import { findRoute, roadGraph, type RoadGraph, type Route } from "./gps";
import { BLIP, GUN_BLIP, ICON, WEAPON_ICON, drawBlip, icon, svgIcon, type IconName } from "./icons";
import { districtName, drawWorld } from "./maplayer";
import { project, type MapView } from "./mapview";

export type FeedKind = "money" | "bad" | "crime" | "msg" | "info";
const FEED_ICON: Record<FeedKind, IconName> = { money: "cash", bad: "alert", crime: "alert", msg: "bubble", info: "pin" };

// ---- state other systems write ----
const ext = { stars: -1, searching: false, hp: 100, armour: 0, weapon: "fists" as WeaponId, mag: 0, reserve: 0, reloading: false };
/** Wanted level from the wanted system (0..5); -1 = not set, fall back to state.wanted. */
export function setStars(n: number, searching = false) { ext.stars = n; ext.searching = searching; }
export function setVitals(hp: number, armour: number) { ext.hp = hp; ext.armour = armour; }
export function setWeapon(id: WeaponId, mag: number, reserve: number, reloading: boolean) { Object.assign(ext, { weapon: id, mag, reserve, reloading }); }

let waypoint: { x: number; z: number } | null = null;
let route: Route | null = null;
let routeAt = 0;
let graph: RoadGraph | null = null;
export const getWaypoint = () => waypoint;
export const getRoute = () => route;
export function setWaypoint(p: { x: number; z: number } | null) {
  waypoint = p;
  route = null;
  routeAt = 0;
  if (p) playSound("click");
}

const EMOJI = /\p{Extended_Pictographic}️?/gu;

let api: ReturnType<typeof build> | null = null;
export const feed = (text: string, kind: FeedKind = "info") => api?.feed(text, kind);
export const subtitle = (who: string, text: string, ms?: number) => api?.subtitle(who, text, ms);
export const setPrompt = (text: string | null, key = "E", progress = -1) => api?.prompt(text, key, progress);
/** F1, selfie mode and the big map hide the HUD. */
export const hudFlags = { off: false, selfie: false, overlay: false };

export function createGameHud(ctx: GameCtx) {
  api = build(ctx);
  return api;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: Element, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent.append(e);
  return e;
}
const setText = (e: HTMLElement, s: string) => { if (e.textContent !== s) e.textContent = s; };

function build(ctx: GameCtx) {
  const root = el("div", "hm", document.body);
  const world = el("div", "hm-world", root); // hidden by F1 / selfie / menus

  // top right
  const tr = el("div", "hm-tr", world);
  const stars = el("div", "hm-stars", tr);
  const starEls = Array.from({ length: 5 }, () => { const s = icon("star"); stars.append(s); return s; });
  const cashRow = el("div", "hm-cash", tr);
  const delta = el("span", "hm-delta", cashRow);
  const cash = el("span", "", cashRow, "$0");
  const bankRow = el("div", "hm-line", tr);
  el("span", "", bankRow, "Bank");
  const bank = el("b", "", bankRow);
  const debtRow = el("div", "hm-line hm-debt", tr);
  el("span", "", debtRow, "Crew debt");
  const debt = el("b", "", debtRow);

  // bottom left
  const box = el("div", "hm-mapbox", world);
  const mini = el("canvas", "hm-mini", box);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  mini.width = mini.height = 200 * dpr;
  const g = mini.getContext("2d")!;
  const clock = el("div", "hm-clock", box);
  const clockDay = el("span", "", clock);
  const clockTime = el("b", "", clock);
  const street = el("div", "hm-street", world);
  const streetName = el("b", "", street);
  const streetArea = el("span", "", street);

  // bottom right
  const weap = el("div", "hm-weapon", world);
  let weapIcon: SVGSVGElement = svgIcon(WEAPON_ICON.fists, "", true);
  weap.append(weapIcon);
  const ammo = el("div", "hm-ammo", weap);
  const ammoMag = el("b", "", ammo);
  const ammoName = el("span", "", ammo);

  // prompt, feed, subtitles
  const prompt = el("div", "hm-prompt", root);
  const promptKey = el("span", "hm-key", prompt);
  const promptText = el("span", "", prompt);
  const promptProg = el("div", "hm-prog", prompt);
  const promptBar = el("i", "", promptProg);
  const feedBox = el("div", "hm-feed", root);
  const sub = el("div", "hm-sub", root);
  let subUntil = 0;

  const view: MapView = { cx: 0, cz: 0, scale: 1.15, yaw: 0 };

  const cops = new Map<string, { x: number; z: number; t: number }>();
  const copIds = new Set<string>();
  let miniAcc = 1, streetAcc = 1, shownCash = NaN, lastDeltaAt = 0, lastKey = "", lastWeapKey = "", lastStars = "";
  let lastReminderDay = 0;

  function feedPush(text: string, kind: FeedKind) {
    text = text.replace(EMOJI, "").trim();
    if (!text) return;
    const d = el("div", `k-${kind}`, feedBox);
    d.append(icon(FEED_ICON[kind]));
    el("span", "", d, text);
    while (feedBox.children.length > 5) feedBox.firstElementChild?.remove();
    setTimeout(() => d.classList.add("gone"), 5200);
    setTimeout(() => d.remove(), 5700);
  }

  function me() {
    return ctx.net?.state.players.find((p) => p.id === ctx.net.myId);
  }

  // ---- minimap (15 Hz) ----
  const R = 84, C = 100;
  function drawMini(now: number) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, 200, 200);
    // vitals ring: health up the left half, armour up the right, both from the bottom
    g.beginPath();
    g.arc(C, C, 97, 0, Math.PI * 2);
    g.fillStyle = "#1b0f2e";
    g.fill();
    g.lineWidth = 7;
    g.lineCap = "round";
    const half = Math.PI - 0.24;
    const ring = (from: number, span: number, ccw: boolean, col: string) => {
      g.beginPath();
      g.arc(C, C, 91, from, ccw ? from - span : from + span, ccw);
      g.strokeStyle = col;
      g.stroke();
    };
    ring(Math.PI / 2 + 0.12, half, false, "rgba(255,241,214,.14)");
    ring(Math.PI / 2 - 0.12, half, true, "rgba(255,241,214,.14)");
    const hp = Math.max(0, Math.min(100, ext.hp)), ar = Math.max(0, Math.min(100, ext.armour));
    if (hp > 0) ring(Math.PI / 2 + 0.12, (half * hp) / 100, false, hp <= 25 ? "#ff3d7f" : "#5fe08a");
    if (ar > 0) ring(Math.PI / 2 - 0.12, (half * ar) / 100, true, "#4fb8ff");

    g.save();
    g.beginPath();
    g.arc(C, C, R, 0, Math.PI * 2);
    g.clip();
    g.save();
    g.translate(C, C);
    g.rotate(view.yaw);
    g.scale(view.scale, view.scale);
    g.translate(-view.cx, -view.cz);
    drawWorld(g);
    if (route) {
      g.beginPath();
      route.points.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
      g.lineJoin = "round";
      g.lineWidth = 7 / view.scale;
      g.strokeStyle = "#1b0f2e";
      g.stroke();
      g.lineWidth = 4 / view.scale;
      g.strokeStyle = "#f2b632";
      g.stroke();
    }
    g.restore();

    const reach = R - 4;
    const at = (x: number, z: number, clamp: boolean): [number, number] | null => {
      let [sx, sy] = project(view, x, z);
      const d = Math.hypot(sx, sy);
      if (d > reach) {
        if (!clamp) return null;
        sx *= reach / d; sy *= reach / d;
      }
      return [C + sx, C + sy];
    };
    for (const p of PLACES) {
      if (p.kind === "house" && !p.price) continue;
      const s = at(p.door.x, p.door.z, false);
      if (!s) continue;
      const b = BLIP[p.kind];
      drawBlip(g, s[0], s[1], 8, p.kind === "gun" ? GUN_BLIP : ICON[b.icon], b.bg, b.fg, p.kind === "gun");
    }
    const net = ctx.net;
    if (net) {
      for (const c of net.state.cars) {
        if (c.driver) continue;
        const s = at(c.x, c.z, false);
        if (s) drawBlip(g, s[0], s[1], 7, ICON.car, "#2bb3a3", "#1b0f2e");
      }
      const flash = Math.floor(now / 250) % 2;
      for (const [, c] of cops) {
        const s = at(c.x, c.z, false);
        if (!s) continue;
        g.beginPath();
        g.arc(s[0], s[1], 4.5, 0, Math.PI * 2);
        g.fillStyle = flash ? "#ff3d7f" : "#4f7dff";
        g.fill();
        g.lineWidth = 1.5;
        g.strokeStyle = "#1b0f2e";
        g.stroke();
      }
      for (const [id, r] of ctx.remotes) {
        const p = net.state.players.find((q) => q.id === id);
        const s = at(r.avatar.root.position.x, r.avatar.root.position.z, true);
        if (!s || !p) continue;
        g.beginPath();
        g.arc(s[0], s[1], 5.5, 0, Math.PI * 2);
        g.fillStyle = p.look.color;
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = "#fff1d6";
        g.stroke();
      }
    }
    const rv = at(RV_SPOT.x, RV_SPOT.z, true);
    if (rv) drawBlip(g, rv[0], rv[1], 9, ICON.rover, "#f2b632", "#1b0f2e");
    if (waypoint) {
      const s = at(waypoint.x, waypoint.z, true);
      if (s) drawBlip(g, s[0], s[1], 9, ICON.pin, "#fff1d6", "#ff3d7f");
    }
    // me: chevron pointing where I face
    const [fx, fy] = project({ cx: 0, cz: 0, scale: 1, yaw: view.yaw }, Math.sin(ctx.me.ry), Math.cos(ctx.me.ry));
    g.translate(C, C);
    g.rotate(Math.atan2(fy, fx) + Math.PI / 2);
    g.beginPath();
    g.moveTo(0, -9); g.lineTo(7, 7); g.lineTo(0, 3.5); g.lineTo(-7, 7); g.closePath();
    g.fillStyle = "#fff1d6";
    g.fill();
    g.lineWidth = 2;
    g.lineJoin = "round";
    g.strokeStyle = "#1b0f2e";
    g.stroke();
    g.restore();
    // north tick on the rim
    const [nx, ny] = project({ cx: 0, cz: 0, scale: 1, yaw: view.yaw }, 0, -1);
    const px = C + nx * 84, py = C + ny * 84;
    g.beginPath();
    g.arc(px, py, 9, 0, Math.PI * 2);
    g.fillStyle = "#1b0f2e";
    g.fill();
    g.fillStyle = "#fff1d6";
    g.font = "400 11px 'Bowlby One', sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("N", px, py + 0.5);
  }

  // ---- GPS ribbon on the road (driving only) ----
  const ribbonMat = new MeshBasicMaterial({ color: 0xf2b632, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const ribbon = new Mesh(new BufferGeometry(), ribbonMat);
  ribbon.frustumCulled = false;
  ribbon.renderOrder = 3;
  ribbon.visible = false;
  (ctx.scene as Scene).add(ribbon);
  let ribbonFor: Route | null = null;
  function buildRibbon(r: Route) {
    const pos: number[] = [];
    const w = 0.22, y = 0.09;
    for (let i = 1; i < r.points.length; i++) {
      const [ax, az] = r.points[i - 1], [bx, bz] = r.points[i];
      const len = Math.hypot(bx - ax, bz - az) || 1;
      const nx = (-(bz - az) / len) * w, nz = ((bx - ax) / len) * w;
      pos.push(ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz, ax + nx, y, az + nz, bx - nx, y, bz - nz, ax - nx, y, az - nz);
    }
    ribbon.geometry.dispose();
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    ribbon.geometry = geo;
    ribbonFor = r;
  }

  function updateRoute(now: number) {
    if (!waypoint) { route = null; return; }
    const d = Math.hypot(waypoint.x - ctx.me.x, waypoint.z - ctx.me.z);
    if (d < 14) {
      feedPush("You've arrived.", "info");
      setWaypoint(null);
      return;
    }
    if (route && now - routeAt < 1200) return;
    routeAt = now;
    graph ??= roadGraph();
    const r = findRoute(graph, ctx.me.x, ctx.me.z, waypoint.x, waypoint.z);
    // GPS line: from me to the road, the route, then off the road to the pin
    route = r ? { points: [[ctx.me.x, ctx.me.z], ...r.points, [waypoint.x, waypoint.z]], length: r.length } : null;
  }

  return {
    root,
    feed: feedPush,
    subtitle(who: string, text: string, ms = 3500) {
      if (!ctx.settings.subtitles) return;
      sub.textContent = "";
      if (who) el("b", "", sub, `${who}: `);
      sub.append(text);
      sub.classList.add("on");
      subUntil = performance.now() + ms;
    },
    prompt(text: string | null, key: string, progress: number) {
      const k = text ? `${key}|${text}` : "";
      if (!k && !lastKey) return;
      if (k !== lastKey) {
        lastKey = k;
        prompt.classList.toggle("on", !!text);
        setText(promptKey, key);
        setText(promptText, text ?? "");
      }
      promptProg.style.display = progress >= 0 ? "" : "none";
      if (progress >= 0) promptBar.style.transform = `scaleX(${Math.max(0, Math.min(1, progress))})`;
    },
    onMessage(m: ServerMsg) {
      const net = ctx.net;
      if (!net) return;
      const nameOf = (id: string | null) => (id === net.myId ? "You" : net.state.players.find((p) => p.id === id)?.name ?? "Someone");
      if (m.t === "snap" && m.npcs) {
        const t = performance.now();
        for (const n of m.npcs) {
          if (n.full) n.full.kind === "cop" ? copIds.add(n.id) : copIds.delete(n.id);
          if (copIds.has(n.id)) cops.set(n.id, { x: n.x, z: n.z, t });
        }
        for (const [id, c] of cops) if (t - c.t > 1500) cops.delete(id);
      } else if (m.t === "wallet" && m.delta) {
        delta.textContent = formatDelta(m.delta);
        delta.className = `hm-delta on ${m.delta > 0 ? "up" : "down"}`;
        lastDeltaAt = performance.now();
        playSound(m.delta > 0 ? "coin" : "lose");
      } else if (m.t === "hand_over") {
        const to = m.to === net.myId ? "you" : nameOf(m.to);
        feedPush(`${nameOf(m.from)} handed ${to} ${formatMoney(m.amount)}`, "money");
      } else if (m.t === "feed") {
        feedPush(m.text, m.kind === "danger" || m.kind === "loss" ? "bad" : m.kind === "info" ? "info" : "money");
      } else if (m.t === "debt_cleared") {
        feedPush("The crew's debt is paid off. The shark has nothing on you.", "money");
      }
    },
    update(dt: number, now: number) {
      const net = ctx.net;
      const hidden = !net || ctx.mode === "menu" || hudFlags.off || hudFlags.overlay || (ctx.modalOpen && !hudFlags.selfie && !phoneLike());
      root.classList.toggle("off", hidden);
      root.classList.toggle("selfie", hudFlags.selfie);
      feedBox.style.display = hudFlags.off || hudFlags.selfie || hudFlags.overlay ? "none" : "";
      if (sub.classList.contains("on") && now > subUntil) sub.classList.remove("on");
      if (!net) return;
      updateRoute(now);
      const driving = ctx.mode === "driving";
      ribbon.visible = driving && !!route && !hidden;
      if (ribbon.visible && route !== ribbonFor) buildRibbon(route!);
      if (hidden) return;

      const p = me();
      const s = net.state;
      // money: cash rolls toward the real value
      const cashNow = p?.cash ?? 0;
      if (Number.isNaN(shownCash)) shownCash = cashNow;
      const diff = cashNow - shownCash;
      shownCash = Math.abs(diff) < 1 ? cashNow : shownCash + diff * Math.min(1, dt * 7) + Math.sign(diff);
      setText(cash, formatMoney(shownCash));
      if (lastDeltaAt && now - lastDeltaAt > 2200) { delta.classList.remove("on"); lastDeltaAt = 0; }
      setText(bank, formatMoney(p?.bank ?? 0));
      debtRow.style.display = s.debt > 0 ? "" : "none";
      setText(debt, formatMoney(s.debt));

      // wanted: the wanted system's setStars, else state.wanted (number or { stars, searching })
      let n = ext.stars, searching = ext.searching;
      if (n < 0) {
        const w = (s as { wanted?: unknown }).wanted;
        const mine = w && typeof w === "object" && !("stars" in w) ? (w as Record<string, unknown>)[net.myId] : w;
        n = typeof mine === "number" ? mine : (mine as { stars?: number } | undefined)?.stars ?? 0;
        searching = !!(mine as { searching?: boolean } | undefined)?.searching;
      }
      const sk = `${n}|${searching}`;
      if (sk !== lastStars) {
        lastStars = sk;
        starEls.forEach((e, i) => e.classList.toggle("on", i < n));
        stars.classList.toggle("search", searching && n > 0);
        stars.style.display = n > 0 ? "" : "none";
      }

      // clock + a shark reminder the hour before collection
      const t = timeOfDay(s.clock, net.serverNow());
      setText(clockDay, `Day ${t.day}`);
      setText(clockTime, formatClock(t.hour, t.minute));
      if (t.hour === 5 && s.debt > 0 && lastReminderDay !== t.day) {
        lastReminderDay = t.day;
        onShark?.(s.debt);
      }

      // weapon
      const w = WEAPON[ext.weapon];
      const wk = `${ext.weapon}|${ext.mag}|${ext.reserve}|${ext.reloading}`;
      if (wk !== lastWeapKey) {
        lastWeapKey = wk;
        weap.style.display = ext.weapon === "fists" ? "none" : "";
        const ni = svgIcon(WEAPON_ICON[ext.weapon], "", true);
        weapIcon.replaceWith(ni);
        weapIcon = ni;
        setText(ammoMag, w.melee ? "" : ext.reloading ? "..." : `${ext.mag}`);
        setText(ammoName, w.melee ? w.name : ext.reloading ? `Reloading ${w.name}` : `${w.name}  /  ${ext.reserve}`);
        ammo.classList.toggle("low", !w.melee && !ext.reloading && ext.mag <= 2);
      }

      // street + district (2 Hz)
      if ((streetAcc += dt) > 0.5) {
        streetAcc = 0;
        const c = nearestRoad(ctx.me.x, ctx.me.z), h = nearestHighway(ctx.me.x, ctx.me.z), r = h.dist < c.dist ? h : c;
        setText(streetName, r.dist < r.road.width / 2 + 8 ? r.road.name : "");
        setText(streetArea, districtName(districtOf(ctx.me.x, ctx.me.z)));
      }

      // minimap at 15 Hz, zoomed out while driving
      view.cx = ctx.me.x;
      view.cz = ctx.me.z;
      view.yaw = ctx.cam.yaw;
      view.scale += ((driving ? 0.62 : 1.15) - view.scale) * Math.min(1, dt * 2);
      if ((miniAcc += dt) >= 1 / 15) {
        miniAcc = 0;
        drawMini(now);
      }
    },
  };
}

let onShark: ((debt: number) => void) | null = null;
let phoneLike = () => false;
/** phone.ts hooks: is the phone up (it sets modalOpen but keeps the HUD), and the 05:00 shark reminder. */
export function hudHooks(h: { phoneOpen(): boolean; shark(debt: number): void }) {
  phoneLike = h.phoneOpen;
  onShark = h.shark;
}
