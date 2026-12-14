// Big map (M): the whole of Fortune Bay, north up. Drag to pan, wheel to zoom, click to set a waypoint (on a place
// icon: that place's door), right click to clear it. Redrawn only when something changes.

import { PLACES, ROADS, TOWN_BOUNDS as B, type PlaceKind } from "../../shared/town";
import { slotOf, street } from "../../shared/interiors";
import type { GameCtx } from "../game/context";
import { getRoute, getWaypoint, hudFlags, setWaypoint } from "./hud";
import { roverAt } from "../game/systems/rover";
import { BLIP, GUN_BLIP, HOME_BG, ICON, drawBlip, homeBlips, svgIcon } from "./icons";
import { MAP_COL, districtLabels, drawWorld } from "./maplayer";
import { project, unproject, type MapView } from "./mapview";

const MIN = 0.12, MAX = 3;
// Everyday places show at any zoom; houses for sale and ATMs once you zoom in.
const MINOR = new Set(["atm", "house"]);
/** What each place is, for the hover label. */
const KIND: Record<PlaceKind, string> = {
  casino: "Casino", convenience: "Shop: rob the till", clothes: "Clothes shop", shoes: "Shoe shop", jeweller: "Jeweller", barber: "Barber",
  pawn: "Pawn shop", hardware: "Hardware store", garden: "Garden centre", house: "Home for sale", realestate: "Estate agent: homes for sale",
  atm: "ATM", bank: "Bank", gun: "Gun shop", sharkOffice: "Sal's office: pay the debt", hospital: "Hospital", police: "Police",
  gas: "Gas station", dealership: "Car dealer", chop: "Chop shop", spray: "Spray shop", diner: "Diner", bar: "Bar",
};
/** The legend: one line per look of blip. */
const LEGEND: [PlaceKind, string][] = [
  ["casino", "The House (casino)"], ["convenience", "Shops (hover to see which)"], ["realestate", "Estate agent"], ["house", "Home for sale (zoom in)"],
  ["atm", "ATM and bank (zoom in for ATMs)"], ["gun", "Gun shop"], ["sharkOffice", "Sal's office"], ["hospital", "Hospital"], ["police", "Police"],
  ["gas", "Gas station"], ["dealership", "Cars: dealer, chop, spray"], ["diner", "Food and drink"],
];

export function createBigMap(ctx: GameCtx, onClose: () => void) {
  const root = document.createElement("div");
  root.className = "hm hm-big-map";
  root.innerHTML = `<canvas></canvas><div class="hm-bm-title">Fortune Bay<small></small></div>
<div class="hm-bm-legend" data-zone="legend"></div><div class="hm-bm-tip"></div>
<div class="hm-bm-keys"><span><i class="hm-key">LMB</i>Set waypoint</span><span><i class="hm-key">RMB</i>Clear</span><span><i class="hm-key">Wheel</i>Zoom</span><span><i class="hm-key">M</i>Close</span></div>`;
  document.body.append(root);
  const canvas = root.querySelector("canvas")!;
  const info = root.querySelector("small")!;
  const tip = root.querySelector<HTMLElement>(".hm-bm-tip")!;
  const legend = root.querySelector<HTMLElement>(".hm-bm-legend")!;
  const dot = (path: string, bg: string, fg: string, label: string, wide = false) => {
    const row = document.createElement("span"), d = document.createElement("i");
    d.style.cssText = `background:${bg};color:${fg}`;
    d.append(svgIcon(path, "", wide));
    row.append(d, label);
    legend.append(row);
  };
  for (const [k, label] of LEGEND) dot(k === "gun" ? GUN_BLIP : ICON[BLIP[k].icon], BLIP[k].bg, BLIP[k].fg, label, k === "gun");
  dot(ICON.rover, "#f2b632", "#1b0f2e", "Lucky Rover");
  dot(ICON.house, HOME_BG, "#1b0f2e", "Your crew's home");
  dot(ICON.pin, "#fff1d6", "#ff3d7f", "Waypoint / goal");
  const g = canvas.getContext("2d")!;
  const view: MapView = { cx: 0, cz: 0, scale: 0.4, yaw: 0 };
  let open = false, dirty = true, w = 0, h = 0, dpr = 1;
  let drag: { x: number; y: number; cx: number; cz: number; moved: boolean } | null = null;


  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    w = root.clientWidth; h = root.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    dirty = true;
  }
  const toScreen = (x: number, z: number) => { const [sx, sy] = project(view, x, z); return [w / 2 + sx, h / 2 + sy] as const; };
  const placeAtPx = (mx: number, my: number) => {
    for (const p of PLACES) {
      if (!shows(p.kind, p.price)) continue;
      const [x, y] = toScreen(p.door.x, p.door.z);
      if (Math.hypot(x - mx, y - my) < 12) return p;
    }
    return null;
  };
  const shows = (kind: string, price?: number) => (kind === "house" && !price ? false : !MINOR.has(kind) || view.scale >= 1.1);

  function draw() {
    dirty = false;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = MAP_COL.sea;
    g.fillRect(0, 0, w, h);
    g.save();
    g.translate(w / 2, h / 2);
    g.scale(view.scale, view.scale);
    g.translate(-view.cx, -view.cz);
    drawWorld(g);
    if (view.scale > 1) {
      // crisp roads over the 1 px/m layer when zoomed in
      g.lineCap = "square";
      for (const r of ROADS) {
        g.strokeStyle = r.width >= 20 ? MAP_COL.highway : MAP_COL.road;
        g.lineWidth = r.width * 0.6;
        g.beginPath(); g.moveTo(r.ax, r.az); g.lineTo(r.bx, r.bz); g.stroke();
      }
    }
    const route = getRoute();
    if (route) {
      g.beginPath();
      route.points.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z)));
      g.lineJoin = "round";
      g.lineWidth = 8 / view.scale; g.strokeStyle = "#1b0f2e"; g.stroke();
      g.lineWidth = 4.5 / view.scale; g.strokeStyle = "#f2b632"; g.stroke();
    }
    g.restore();

    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    const label = (text: string, x: number, y: number, font: string, fill: string) => {
      g.font = font;
      g.lineWidth = 4; g.strokeStyle = "#1b0f2e"; g.strokeText(text, x, y);
      g.fillStyle = fill; g.fillText(text, x, y);
    };
    if (view.scale < 1.6) for (const d of districtLabels()) {
      const [x, y] = toScreen(d.x, d.z);
      label(d.name, x, y, "400 20px 'Bowlby One', sans-serif", "rgba(255,241,214,.9)");
    }
    for (const p of PLACES) {
      if (!shows(p.kind, p.price)) continue;
      const [x, y] = toScreen(p.door.x, p.door.z);
      if (x < -20 || y < -20 || x > w + 20 || y > h + 20) continue;
      const b = BLIP[p.kind];
      drawBlip(g, x, y, 9, p.kind === "gun" ? GUN_BLIP : ICON[b.icon], b.bg, b.fg, p.kind === "gun");
      if (view.scale >= 1.4) label(p.name, x, y + 19, "800 12px Nunito, sans-serif", "#fff1d6");
    }
    for (const p of homeBlips) {
      const [x, y] = toScreen(p.x, p.z);
      drawBlip(g, x, y, 11, ICON.house, HOME_BG, "#1b0f2e");
    }
    const rvAt = roverAt(), [rx, ry] = toScreen(rvAt.x, rvAt.z);
    drawBlip(g, rx, ry, 11, ICON.rover, "#f2b632", "#1b0f2e");
    if (view.scale >= 0.6) label("Lucky Rover", rx, ry + 21, "800 12px Nunito, sans-serif", "#f2b632");
    for (const [id, r] of ctx.remotes) {
      const p = ctx.net?.state.players.find((q) => q.id === id);
      if (!p) continue;
      const w = slotOf(p.x, p.z) >= 0 ? street(p.x, p.z) : r.avatar.root.position, [x, y] = toScreen(w.x, w.z); // inside: their door
      g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fillStyle = p.look.color; g.fill();
      g.lineWidth = 2; g.strokeStyle = "#fff1d6"; g.stroke();
      label(p.name, x, y - 15, "800 12px Nunito, sans-serif", "#fff1d6");
    }
    const wp = getWaypoint();
    if (wp) { const [x, y] = toScreen(wp.x, wp.z); drawBlip(g, x, y, 11, ICON.pin, "#fff1d6", "#ff3d7f"); }
    // me
    const mw = street(ctx.me.x, ctx.me.z), [mx, my] = toScreen(mw.x, mw.z); // Z19: inside a building, at its door
    g.save();
    g.translate(mx, my);
    g.rotate(Math.atan2(Math.cos(ctx.me.ry), Math.sin(ctx.me.ry)) + Math.PI / 2);
    g.beginPath(); g.moveTo(0, -11); g.lineTo(8.5, 8.5); g.lineTo(0, 4); g.lineTo(-8.5, 8.5); g.closePath();
    g.fillStyle = "#fff1d6"; g.fill(); g.lineWidth = 2.5; g.strokeStyle = "#1b0f2e"; g.stroke();
    g.restore();
    info.textContent = route ? `Route ${(route.length / 1000).toFixed(1)} km` : "Click a place or a road to set a waypoint";
  }

  root.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, cx: view.cx, cz: view.cz, moved: false };
    root.classList.add("drag");
  });
  window.addEventListener("mousemove", (e) => {
    if (!drag && open) {
      // hover a blip: what and where it is
      const p = placeAtPx(e.clientX, e.clientY);
      tip.classList.toggle("on", !!p);
      if (p) {
        tip.textContent = `${p.name} · ${KIND[p.kind]}${p.price ? ` · $${p.price.toLocaleString()}` : ""}`;
        tip.style.transform = `translate(${Math.min(e.clientX + 16, w - tip.offsetWidth - 8)}px, ${e.clientY + 14}px)`;
      }
      root.style.cursor = p ? "pointer" : "";
    }
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    view.cx = Math.max(B.minX, Math.min(B.maxX, drag.cx - dx / view.scale));
    view.cz = Math.max(B.minZ, Math.min(B.maxZ, drag.cz - dy / view.scale));
    dirty = true;
  });
  window.addEventListener("mouseup", (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    root.classList.remove("drag");
    if (d.moved || !open) return;
    const p = placeAtPx(e.clientX, e.clientY);
    const [x, z] = p ? [p.door.x, p.door.z] : unproject(view, e.clientX - w / 2, e.clientY - h / 2);
    setWaypoint({ x, z });
    dirty = true;
  });
  root.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    setWaypoint(null);
    dirty = true;
  });
  root.addEventListener("wheel", (e) => {
    e.preventDefault();
    const [wx, wz] = unproject(view, e.clientX - w / 2, e.clientY - h / 2);
    view.scale = Math.max(MIN, Math.min(MAX, view.scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
    // keep the point under the cursor still
    const [sx, sy] = project(view, wx, wz);
    view.cx += (sx - (e.clientX - w / 2)) / view.scale;
    view.cz += (sy - (e.clientY - h / 2)) / view.scale;
    dirty = true;
  }, { passive: false });
  window.addEventListener("resize", () => open && resize());

  let routeSeen: unknown = null;
  return {
    get open() { return open; },
    show() {
      if (open) return;
      open = true;
      hudFlags.overlay = true;
      root.classList.add("on");
      const at = street(ctx.me.x, ctx.me.z);
      view.cx = at.x; view.cz = at.z; view.scale = 0.75;
      ctx.input.releaseMouse();
      ctx.modalOpen = true;
      resize();
    },
    hide() {
      if (!open) return;
      open = false;
      hudFlags.overlay = false;
      root.classList.remove("on");
      tip.classList.remove("on");
      ctx.modalOpen = false;
      onClose();
    },
    /** Each frame while open: redraw when the view, the route or the crew moved (cheap check, 10 Hz). */
    update(now: number) {
      if (!open) return;
      if (getRoute() !== routeSeen) { routeSeen = getRoute(); dirty = true; }
      if (dirty || now % 100 < 17) draw();
    },
  };
}
