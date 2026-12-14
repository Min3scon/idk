// The game HUD (DOM + one minimap canvas): wanted stars, cash / bank / crew debt, clock, minimap with the health and
// armour ring, street name, weapon + ammo, the one interaction prompt, the feed, subtitles. Owns the waypoint + GPS
// route (minimap, big map and a ribbon on the road while driving). Phone in phone.ts, big map in bigmap.ts.
// Other code talks to it through the exported functions; the hud system (src/game/systems/hud.ts) drives it.

import "./hud.css";
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, type Scene } from "three";
import { WEAPON, type WeaponId } from "../../shared/combat/weapons";
import { timeOfDay } from "../../shared/room/clock";
import { nearestHighway } from "../../shared/terrain";
import { PLACES, districtOf, isIndoors, nearestRoad } from "../../shared/town";
import { slotOf, street as outside } from "../../shared/interiors";
import { roverAboard, roverAt } from "../game/systems/rover";
import type { ServerMsg } from "../../shared/protocol";
import type { GameCtx } from "../game/context";
import { CHALLENGE_NAMES } from "../../shared/layout";
import { announce, playSound } from "../ui/sounds";
import { formatClock, formatDelta, formatMoney } from "./format";
import { createInventory, inv } from "./inventory";
import { HEALTH_LOW, PANELS, healthShown, weaponShown } from "./layout";
import { findRoute, roadGraph, type RoadGraph, type Route } from "./gps";
import { BLIP, GUN_BLIP, HOME_BG, ICON, WEAPON_ICON, drawBlip, homeBlips, icon, svgIcon, type IconName } from "./icons";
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
/** CO1: crew pings on the minimap (src/game/systems/crew.ts keeps this list). */
export const mapMarks: { x: number; z: number; color: string }[] = [];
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
/** The running job's objective, top-left under the stars (null = no job). */
export const setObjective = (text: string | null) => api?.objective(text);
export type Goal = { n: number; of: number; text: string; key: string; hint: string; /** Replaces "GOAL n/of" (the story: "CHAPTER 2 · 3/6"). */ head?: string };
/** The starter goal panel under the stars (null = all done); done = the last one was just ticked off. */
export const setGoal = (g: Goal | null, done = false) => api?.goal(g, done);
/** A money moment big enough to notice: title, signed amount and why (Lucky Penny, the Tax Man...). */
export const moneyMoment = (title: string, amount: number, why: string) => api?.moment(title, amount, why);
/** Esc closes the backpack before the pause menu opens. */
export const closeBackpack = () => (inv.open ? (api?.inv.close(), true) : false);
/** F1, selfie mode and the big map hide the HUD. */
export const hudFlags = { off: false, selfie: false, overlay: false };

export const getHud = () => api;
/** Dev (__ll.hudDemo): every on-foot widget at once, for screenshots and the overlap check. */
export function hudDemo() {
  setStars(3);
  setVitals(ext.hp === 62 ? 58 : 62, 40); // a fresh hit each call, so the health bar shows
  setWeapon("pistol", ext.mag === 9 ? 8 : 9, 48, false);
  setObjective("Get the vault code from the manager's office");
  feed("Charlie handed you $120", "money");
  feed("A cop saw that. Lie low.", "crime");
  api?.chat("Lucas", "meet at the Rover, bring the crowbar");
  subtitle("Sal", "Tick tock. Collection's at five.", 8000);
  setPrompt("Rob the till", "E", 0.4);
}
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

  // top left: wanted stars, the job objective, connection trouble
  const tl = el("div", "hm-tl", world);
  const stars = el("div", "hm-stars", tl);
  stars.dataset.zone = "stars";
  const starEls = Array.from({ length: 5 }, () => { const s = icon("star"); stars.append(s); return s; });
  const objective = el("div", "hm-obj", tl);
  objective.dataset.zone = "objective";
  const reconnect = el("div", "hm-obj hm-warn", tl, "Lost you for a sec. Reconnecting...");
  reconnect.dataset.zone = "reconnect";
  const goal = el("div", "hm-goal", tl);
  goal.dataset.zone = "goal";
  const goalHead = el("small", "", goal);
  const goalRow = el("div", "", goal);
  const goalKey = el("span", "hm-key", goalRow);
  const goalText = el("b", "", goalRow);
  const goalHint = el("span", "", goal);
  let goalOn = false;
  let panelCheckAt = 0, goalBottom = -1;
  // top centre: money moments (Lucky Penny, the Tax Man)
  const moment = el("div", "hm-moment", world);
  moment.dataset.zone = "moment";
  let momentUntil = 0, lastEvent: { name: string; blurb: string } | null = null;
  let laterMoment: [string, number, string] | null = null;

  // top right
  const tr = el("div", "hm-tr", world);
  tr.dataset.zone = "money";
  const cashRow = el("div", "hm-cash", tr);
  const delta = el("span", "hm-delta", cashRow);
  const cash = el("span", "", cashRow, "$0");
  const bankRow = el("div", "hm-line", tr);
  el("span", "", bankRow, "Crew bank");
  const bank = el("b", "", bankRow);
  const debtRow = el("div", "hm-line hm-debt", tr);
  el("span", "", debtRow, "Crew debt");
  const debt = el("b", "", debtRow);

  // bottom left
  const box = el("div", "hm-mapbox", world);
  box.dataset.zone = "minimap";
  const mini = el("canvas", "hm-mini", box);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  mini.width = mini.height = 200 * dpr;
  const g = mini.getContext("2d")!;
  const clock = el("div", "hm-clock", box);
  const clockDay = el("span", "", clock);
  const clockTime = el("b", "", clock);
  const street = el("div", "hm-street", world);
  street.dataset.zone = "street";
  const streetName = el("b", "", street);
  const streetArea = el("span", "", street);

  // bottom centre: hotbar, then the health bar above it (hidden until it matters)
  const invUi = createInventory(ctx, world, root);
  const health = el("div", "hm-health", world);
  health.dataset.zone = "health";
  const hpTrack = el("div", "hm-hp", health);
  const hpGhost = el("i", "ghost", hpTrack);
  const hpFill = el("i", "fill", hpTrack);
  const hpArmour = el("i", "armour", hpTrack);
  const hpLabel = el("span", "", health);
  let shownHp = 100, shownArmour = -1, hurtAt = -1e9, weapActiveAt = -1e9;

  // bottom right
  const weap = el("div", "hm-weapon", world);
  weap.dataset.zone = "weapon";
  let weapIcon: SVGSVGElement = svgIcon(WEAPON_ICON.fists, "", true);
  weap.append(weapIcon);
  const ammo = el("div", "hm-ammo", weap);
  const ammoMag = el("b", "", ammo);
  const ammoName = el("span", "", ammo);

  // prompt, feed, subtitles
  const prompt = el("div", "hm-prompt", root);
  prompt.dataset.zone = "prompt";
  const promptKey = el("span", "hm-key", prompt);
  const promptText = el("span", "", prompt);
  const promptProg = el("div", "hm-prog", prompt);
  const promptBar = el("i", "", promptProg);
  // left column above the minimap: the feed, then crew chat (Enter / T opens a line that fades)
  const left = el("div", "hm-left", root);
  left.dataset.zone = "feed";
  const feedBox = el("div", "hm-feed", left);
  const chatLog = el("div", "hm-chat", left);
  const chatIn = el("input", "hm-chat-in", left);
  chatIn.maxLength = 120;
  chatIn.placeholder = "Say something to the crew...";
  const stop = (e: Event) => e.stopPropagation();
  chatIn.addEventListener("keyup", stop);
  chatIn.addEventListener("keypress", stop);
  const closeChat = () => { chatIn.value = ""; chatIn.blur(); left.classList.remove("typing"); };
  chatIn.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      const text = chatIn.value.trim();
      if (text) ctx.net?.send({ t: "chat", text });
      closeChat();
    } else if (e.key === "Escape") closeChat();
  });
  chatIn.addEventListener("blur", () => left.classList.remove("typing"));
  const sub = el("div", "hm-sub", root);
  sub.dataset.zone = "subtitles";
  let subUntil = 0, objText = "";

  const view: MapView = { cx: 0, cz: 0, scale: 1.15, yaw: 0 };

  const cops = new Map<string, { x: number; z: number; ry: number; t: number }>();
  /** POL4: while the police search for me, their search area (GTA IV's circle) and the cops' view cones. */
  let search: { x: number; z: number; r: number } | null = null;
  const copIds = new Set<string>();
  let lastRealm: unknown = null;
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

  function chatPush(name: string, text: string) {
    const d = el("div", "", chatLog);
    el("b", "", d, `${name}: `);
    d.append(text.replace(EMOJI, ""));
    while (chatLog.children.length > 5) chatLog.firstElementChild?.remove();
    setTimeout(() => d.classList.add("gone"), 12000);
    setTimeout(() => d.remove(), 12500);
  }

  function me() {
    return ctx.net?.state.players.find((p) => p.id === ctx.net.myId);
  }

  // ---- minimap (15 Hz) ----
  const R = 84, C = 100;
  function drawMini(now: number) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, 200, 200);
    // ink rim (health moved to the bar above the hotbar: hidden until it matters)
    g.beginPath();
    g.arc(C, C, 92, 0, Math.PI * 2);
    g.fillStyle = "#1b0f2e";
    g.fill();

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
    if (search && ctx.net) {
      // the search area, flashing red/blue, and where each cop is looking (stay out of the cones)
      const flash = Math.floor(now / 400) % 2;
      g.beginPath();
      g.arc(search.x, search.z, search.r, 0, Math.PI * 2);
      g.fillStyle = flash ? "rgba(255,61,127,0.16)" : "rgba(79,125,255,0.16)";
      g.fill();
      g.lineWidth = 2.5 / view.scale;
      g.setLineDash([6 / view.scale, 4 / view.scale]);
      g.strokeStyle = flash ? "#ff3d7f" : "#4f7dff";
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = "rgba(255,226,92,0.22)";
      for (const [, c] of cops) {
        const a = Math.PI / 2 - c.ry;
        g.beginPath();
        g.moveTo(c.x, c.z);
        g.arc(c.x, c.z, 40, a - 1.05, a + 1.05);
        g.closePath();
        g.fill();
      }
    }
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
    for (const p of homeBlips) {
      const s = at(p.x, p.z, true);
      if (s) drawBlip(g, s[0], s[1], 9, ICON.house, HOME_BG, "#1b0f2e");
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
        const w = p && slotOf(p.x, p.z) >= 0 ? outside(p.x, p.z) : r.avatar.root.position, s = at(w.x, w.z, true); // inside (their avatar may be out of view): at their door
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
    const rvAt = roverAt(), rv = at(rvAt.x, rvAt.z, true);
    if (rv) drawBlip(g, rv[0], rv[1], 9, ICON.rover, "#f2b632", "#1b0f2e");
    if (waypoint) {
      const s = at(waypoint.x, waypoint.z, true);
      if (s) drawBlip(g, s[0], s[1], 9, ICON.pin, "#fff1d6", "#ff3d7f");
    }
    for (const m of mapMarks) {
      const s = at(m.x, m.z, true);
      if (s) drawBlip(g, s[0], s[1], 8, ICON.pin, m.color, "#1b0f2e");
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

  let arrivedKey = "", arrivedAt = 0;
  function updateRoute(now: number) {
    if (!waypoint) { route = null; return; }
    const me = outside(ctx.me.x, ctx.me.z); // inside a building: from its door
    const d = Math.hypot(waypoint.x - me.x, waypoint.z - me.z);
    if (d < 14) {
      // missions re-pin the same spot every frame while you stand there: say it once per spot
      const key = `${Math.round(waypoint.x)},${Math.round(waypoint.z)}`;
      if (key !== arrivedKey || now - arrivedAt > 60_000) feedPush("You've arrived.", "info");
      arrivedKey = key; arrivedAt = now;
      setWaypoint(null);
      return;
    }
    if (route && now - routeAt < 1200) return;
    routeAt = now;
    graph ??= roadGraph();
    const r = findRoute(graph, me.x, me.z, waypoint.x, waypoint.z);
    // GPS line: from me to the road, the route, then off the road to the pin
    route = r ? { points: [[me.x, me.z], ...r.points, [waypoint.x, waypoint.z]], length: r.length } : null;
  }

  return {
    root,
    inv: invUi,
    chat: chatPush,
    objective(text: string | null) {
      objText = text ?? "";
      if (text) setText(objective, text);
      objective.classList.toggle("on", !!text);
    },
    goal(g: Goal | null, done: boolean) {
      goalOn = !!g;
      if (g) {
        setText(goalHead, g.head ?? `GOAL ${g.n}/${g.of}`);
        setText(goalKey, g.key);
        goalKey.style.display = g.key ? "" : "none";
        setText(goalText, g.text);
        setText(goalHint, g.hint);
      }
      if (done) { goal.classList.remove("ding"); void goal.offsetWidth; goal.classList.add("ding"); }
    },
    moment(title: string, amount: number, why: string) {
      if (ctx.modalOpen || ctx.panelTable) return void (laterMoment = [title, amount, why]); // never over a menu or panel
      moment.textContent = "";
      el("small", "", moment, title);
      el("b", amount >= 0 ? "up" : "down", moment, formatDelta(amount));
      el("span", "", moment, why);
      moment.classList.add("on");
      momentUntil = performance.now() + 5500;
      playSound(amount >= 0 ? "bigwin" : "trombone");
    },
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
      invUi.onMessage(m);
      if (m.t === "chat") chatPush(m.name, m.text);
      if (m.t === "event" && m.event) lastEvent = { name: m.event.name, blurb: m.event.blurb };
      if (m.t === "wallet" && m.delta && lastEvent && m.reason === lastEvent.name) api?.moment(lastEvent.name, m.delta, lastEvent.blurb);
      else if (m.t === "challenge_result") feedPush(`${m.by ? nameOf(m.by) : "The house"}: ${CHALLENGE_NAMES[m.kind]} ${Math.round(m.score * 100)}%, ${m.reward > 0 ? "+" : ""}${formatMoney(m.reward)}`, m.reward > 0 ? "money" : "bad");
      if (m.t === "wallet" && m.delta >= 1000 && !/bank/i.test(m.reason)) { // a withdrawal is no jackpot
        playSound("bigwin");
        announce(["Jackpot, baby!", "Big money!", "The house is weeping!"][Math.floor(Math.random() * 3)]);
      }
      if (m.t === "wanted" && m.id === net.myId) search = m.searching && m.r && m.cx !== undefined && m.cz !== undefined ? { x: m.cx, z: m.cz, r: m.r } : null;
      if (m.t === "snap" && m.npcs) {
        const t = performance.now();
        for (const n of m.npcs) {
          if (n.full) n.full.kind === "cop" ? copIds.add(n.id) : copIds.delete(n.id);
          if (!copIds.has(n.id)) continue;
          const c = cops.get(n.id);
          if (c) { c.x = n.x; c.z = n.z; c.ry = n.ry; c.t = t; } else cops.set(n.id, { x: n.x, z: n.z, ry: n.ry, t });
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
      const typing = document.activeElement === chatIn;
      const hidden = !net || ctx.mode === "menu" || net.state.phase !== "playing" || hudFlags.off || hudFlags.overlay || (ctx.modalOpen && !hudFlags.selfie && !phoneLike() && !inv.open && !typing);
      root.classList.toggle("off", hidden);
      root.classList.toggle("selfie", hudFlags.selfie);
      root.classList.toggle("phone-open", phoneLike());
      root.classList.toggle("driving", ctx.mode === "driving" || ctx.mode === "seated");
      root.classList.toggle("aboard", roverAboard());
      if (now > panelCheckAt) { // the hotbar is the bottom layer: hidden under any open panel or menu (the backpack keeps it)
        panelCheckAt = now + 200;
        // the feed's top stops under the goal card, however many lines its title and hint wrap to (Q7: ch4 at 960x540)
        const gb = goal.classList.contains("on") ? Math.round(goal.getBoundingClientRect().bottom) : 60;
        if (gb !== goalBottom) { goalBottom = gb; root.style.setProperty("--goal-b", `${gb}px`); }
        const feedTop = left.getBoundingClientRect().top - 1; // a line cut by the feed's top hides whole, not half a line
        for (const d of feedBox.children) (d as HTMLElement).style.visibility = d.getBoundingClientRect().top < feedTop ? "hidden" : "";
        let open = ctx.modalOpen || !!ctx.closeBoard || !!ctx.panelTable || !!ctx.talking;
        // visibility and opacity count: the homes panel sits in the page, hidden, from the start (it kept this on)
        const shown = (e: HTMLElement) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        if (!open) for (const e of document.querySelectorAll<HTMLElement>(PANELS)) if (shown(e)) { open = true; break; }
        root.classList.toggle("panel-open", open && !inv.open);
        // the HUD is a layer above every panel: a zone that would draw over an open one hides until it closes (Q5 R2,
        // R18: the minimap over the mission card and the OFFER TO panel at 640x360; the goal card and cash over the
        // brew station at 960x540). visibility keeps the layout, so the boxes measure the same either way.
        const panels = open ? [...document.querySelectorAll<HTMLElement>(PANELS)].filter(shown) : [];
        for (const z of [...world.children, left, prompt, sub] as HTMLElement[]) {
          const r = z.getBoundingClientRect();
          z.classList.toggle("hm-under", !!r.width && !!r.height && panels.some((e) => {
            if (z.contains(e)) return false; // a panel that lives in the HUD (the big map) doesn't hide itself
            const p = e.getBoundingClientRect();
            return r.right > p.left && r.left < p.right && r.bottom > p.top && r.top < p.bottom;
          }));
        }
      }
      left.classList.toggle("off", hudFlags.off || hudFlags.selfie || hudFlags.overlay || hidden);
      if (sub.classList.contains("on") && now > subUntil) sub.classList.remove("on");
      if (lastDeltaAt && now - lastDeltaAt > 2200) { delta.classList.remove("on"); lastDeltaAt = 0; } // also while the HUD is hidden
      if (!net) return;
      reconnect.classList.toggle("on", net.status === "reconnecting");
      objective.classList.toggle("on", !!objText && !hidden);
      goal.classList.toggle("on", goalOn && !hidden);
      if (moment.classList.contains("on") && now > momentUntil) moment.classList.remove("on");
      if (laterMoment && !ctx.modalOpen && !ctx.panelTable) { const [t, a, w] = laterMoment; laterMoment = null; api?.moment(t, a, w); }
      if (!hidden && !typing && !ctx.modalOpen && ctx.input.pressed("chat")) {
        left.classList.add("typing");
        ctx.input.releaseMouse();
        chatIn.focus();
      }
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
      setText(bank, formatMoney(s.crewBank ?? 0));
      const debtShow = s.debt > 0 ? "" : "none";
      if (debtRow.style.display !== debtShow) debtRow.style.display = debtShow;
      setText(debt, s.debt > 0 ? `${formatMoney(s.debt)} · Sal collects 06:00` : formatMoney(s.debt));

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
        stars.classList.toggle("on", n > 0);
      }

      // health: Schedule 1 bar above the hotbar, only when it matters; the fill eases, a ghost trails behind
      const hp = Math.max(0, Math.min(100, ext.hp));
      if (hp < shownHp) { hurtAt = now; health.classList.remove("hit"); void health.offsetWidth; health.classList.add("hit"); }
      if (hp !== shownHp) {
        shownHp = hp;
        hpFill.style.transform = hpGhost.style.transform = `scaleX(${hp / 100})`;
        setText(hpLabel, `${Math.ceil(hp)} / 100`);
      }
      const armour = Math.max(0, Math.min(100, ext.armour));
      if (armour !== shownArmour) hpArmour.style.transform = `scaleX(${(shownArmour = armour) / 100})`;
      health.classList.toggle("on", healthShown({ hp, hurtAt, now, open: inv.open, always: false }));
      health.classList.toggle("low", hp < HEALTH_LOW);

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
      if (ctx.combat?.aim) weapActiveAt = now;
      weap.classList.toggle("on", weaponShown({ armed: ext.weapon !== "fists", activeAt: weapActiveAt, now }));
      if (wk !== lastWeapKey) {
        if (lastWeapKey) weapActiveAt = now; // drew, fired or reloaded
        lastWeapKey = wk;
        const ni = svgIcon(WEAPON_ICON[ext.weapon], "", true);
        weapIcon.replaceWith(ni);
        weapIcon = ni;
        setText(ammoMag, w.melee ? "" : ext.reloading ? "..." : `${ext.mag}`);
        setText(ammoName, w.melee ? w.name : ext.reloading ? `Reloading ${w.name}` : `${w.name}  /  ${ext.reserve}`);
        ammo.classList.toggle("low", !w.melee && !ext.reloading && ext.mag <= 2);
      }

      // street + district (2 Hz)
      if (ctx.me.realm !== lastRealm) { lastRealm = ctx.me.realm; streetAcc = 1; } // arriving somewhere: say so at once
      if ((streetAcc += dt) > 0.5) {
        streetAcc = 0;
        const { x, z, realm } = ctx.me, inside = roverAboard() ? "Lucky Rover" : realm ? ctx.world.interior.active?.name ?? "Indoors" : isIndoors(x, z) ? "The House" : "";
        const c = nearestRoad(x, z), h = nearestHighway(x, z), r = h.dist < c.dist ? h : c, d = districtOf(x, z);
        setText(streetName, inside || (r.dist < r.road.width / 2 + 8 ? r.road.name : ""));
        setText(streetArea, inside ? "" : districtName(d === "casino" ? "strip" : d)); // "Casino" only inside its doors
      }

      // minimap at 15 Hz, zoomed out while driving
      const mid = outside(ctx.me.x, ctx.me.z); // Z19: inside a building the map shows you at its door, not its far-off slot
      view.cx = mid.x;
      view.cz = mid.z;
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
