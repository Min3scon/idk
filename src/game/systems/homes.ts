// Homes (client): the estate agent's listings (by district and price), the FOR SALE sign card with a peek inside,
// and living in a crew home: stash, furniture, garage, wardrobe, bed (the crew sleep vote), the telly (Rocket Rover
// live from The House) and the brewing corner. The host (shared/room/homes.ts) decides; this only asks and shows.

import "./homes.css";
import { BoxGeometry, Mesh, MeshBasicMaterial } from "three";
import { carSpec } from "../../../shared/cars";
import { AGENCY_BUILDING, AGENCY_NAME, AGENT_NAME, HOME_LOCKS, LOCK_NAMES, CATALOGUE, CATALOGUE_BY, GARAGE_MAX, GARAGE_R, LISTINGS, LISTING_AT, LISTING_BY, agentSpot, canPlace, decorate, frontOf, homeSpots, pieceOf, snap, type HomeKind, type Listing, type SpotKind } from "../../../shared/homes";
import { rrMultiplier } from "../../../shared/house";
import { interiorFor } from "../../../shared/interiors";
import { BOTTOMS, GLASSES, SHOES, TOPS } from "../../../shared/look";
import type { HomePub, HomesState } from "../../../shared/room/homes";
import { timeOfDay } from "../../../shared/room/clock";
import { RV_ID } from "../../../shared/rv";
import { formatMoney } from "../../hud/format";
import { setWaypoint } from "../../hud/hud";
import { homeBlips } from "../../hud/icons";
import { districtName } from "../../hud/maplayer";
import { playSound } from "../../ui/sounds";
import { keyOf } from "../../ui/settings-logic";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { doAct } from "./acts";
import { interactHooks } from "./interact";
import { interiorHooks, interiorStats } from "./interiors";
import { changeClothes } from "./wanted";
import { LAB, LAB_KINDS, isLab, labPower } from "../../../shared/lab";
import type { FurnitureKind } from "../../../shared/interiors";
import { inv } from "../../hud/inventory";

/** P1 (potions) plugs the brewing corner in here; until then it's a pot on a cupboard. */
export const brewingHook: { open: ((l: Listing) => void) | null } = { open: null };

const KIND: Record<HomeKind, string> = { house: "House", mansion: "Mansion", trailer: "Trailer", apartment: "Apartment", flat: "Flat" };
const VERB: Record<SpotKind, string> = { bed: "Sleep till morning", wardrobe: "Change clothes", stash: "Stash and furniture", tv: "Watch Rocket Rover", brew: "Brewing corner" };
type View = { kind: "agency" } | { kind: "card"; l: Listing } | { kind: "home"; l: Listing; tab: "stash" | "furnish" } | { kind: "tv" };

let ctx: GameCtx;
let st: HomesState = { owned: {}, sleep: [] };
let mine: (() => void) | null = null;
let view: View | null = null;
let panel: HTMLDivElement, banner: HTMLDivElement, tvText: HTMLElement | null = null;
let filter: HomeKind | "all" = "all", district = "all", cheapFirst = true, chip = 500;
/** What the room I'm standing in was last drawn with (re-dressed when its furniture changes). */
let dressed = "";
/** Placing a piece (H2): a see-through box in front of you, green where it fits. R turns it, E places, Esc cancels. */
let ghost: { l: Listing; kind: FurnitureKind; q: number; mesh: Mesh; ok: boolean } | null = null;
const ghostMat = new MeshBasicMaterial({ color: 0x2bd36b, transparent: true, opacity: 0.45, depthWrite: false });

const money = (n: number) => formatMoney(n);
const myCash = () => ctx.net.state.players.find((p) => p.id === ctx.net.myId)?.cash ?? 0;
const send = (m: Parameters<GameCtx["net"]["send"]>[0]) => ctx.net.send(m);
const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: Element, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent.append(e);
  return e;
}
function btn(parent: Element, text: string, fn: () => void, cls = "") {
  const b = el("button", cls, parent, text);
  b.addEventListener("click", (e) => { e.stopPropagation(); playSound("click"); fn(); });
  return b;
}

function label(text: string, act: () => void) {
  const b = ctx.promptBtn;
  const k = keyOf(ctx.input.bindings, "interact");
  if (b.dataset.label !== text + k) { b.dataset.label = text + k; b.innerHTML = `${text} <kbd>${k}</kbd>`; }
  b.classList.add("on");
  mine = act;
}

function show(v: View) {
  view = v;
  ctx.modalOpen = true;
  document.exitPointerLock?.();
  panel.classList.add("on");
  render();
}
function hide() {
  view = null;
  tvText = null;
  ctx.modalOpen = false;
  panel.classList.remove("on");
}

// ---------------------------------------------------------------- panels

function head(root: Element, title: string, sub: string) {
  const h = el("div", "hh-head", root);
  el("h2", "", h, title);
  el("small", "", h, sub);
  btn(h, "×", hide, "hh-x").setAttribute("aria-label", "Close");
}

function listingRow(parent: Element, l: Listing, atAgency: boolean) {
  const o = st.owned[l.id];
  const r = el("div", o ? "hh-row sold" : "hh-row", parent);
  const d = el("div", "hh-info", r);
  el("b", "", d, l.name);
  el("small", "", d, `${KIND[l.kind]} · ${districtName(l.district)}${o ? ` · owned by ${o.name}` : ""}`);
  el("span", "hh-price", r, money(l.price));
  const a = el("div", "hh-acts", r);
  if (!o) {
    if (atAgency) btn(a, "View", () => { send({ t: "home_view", listing: l.id }); hide(); });
    btn(a, "Buy", () => send({ t: "home_buy", listing: l.id }), "go");
    btn(a, `Chip in ${money(chip)}`, () => send({ t: "home_chip", listing: l.id, amount: Math.min(chip, myCash()) }));
  }
  btn(a, "GPS", () => { setWaypoint(l.door); ctx.toast(`GPS set: ${l.name}`); });
}

function chipInput(root: Element) {
  const f = el("label", "hh-chip", root, "Chip in for a crewmate: ");
  const i = el("input", "", f);
  Object.assign(i, { type: "number", min: "0", step: "100", value: String(chip) });
  i.addEventListener("change", () => { chip = Math.max(0, Math.floor(Number(i.value) || 0)); render(); });
  el("small", "", root, "Pledges are paid only if the sale goes through. Cash on you: " + money(myCash()));
}

function renderAgency(root: Element) {
  head(root, AGENCY_NAME, `${AGENT_NAME}: "Every home a bargain. Mostly. Book a viewing, I'll take you there."`);
  const bar = el("div", "hh-filters", root);
  for (const k of ["all", "house", "flat", "apartment", "trailer", "mansion"] as const) btn(bar, k === "all" ? "All" : `${KIND[k]}s`, () => { filter = k; render(); }, filter === k ? "on" : "");
  const sel = el("select", "", bar);
  for (const d of ["all", ...new Set(LISTINGS.map((l) => l.district))]) {
    const o = el("option", "", sel, d === "all" ? "Every district" : districtName(d as Listing["district"]));
    o.value = d;
    o.selected = d === district;
  }
  sel.addEventListener("change", () => { district = sel.value; render(); });
  btn(bar, cheapFirst ? "Price: low to high" : "Price: high to low", () => { cheapFirst = !cheapFirst; render(); });
  chipInput(root);
  const list = el("div", "hh-list", root);
  const ls = LISTINGS.filter((l) => (filter === "all" || l.kind === filter) && (district === "all" || l.district === district)).sort((a, b) => (cheapFirst ? a.price - b.price : b.price - a.price));
  for (const l of ls) listingRow(list, l, true);
}

function renderCard(root: Element, l: Listing) {
  const o = st.owned[l.id];
  head(root, l.name, `${KIND[l.kind]} in ${districtName(l.district)}`);
  el("div", "hh-big", root, o ? `Owned by ${o.name}` : `FOR SALE ${money(l.price)}`);
  if (o) return;
  const a = el("div", "hh-acts wide", root);
  btn(a, "Peek inside", () => { send({ t: "home_view", listing: l.id }); hide(); });
  btn(a, `Buy for ${money(l.price)}`, () => send({ t: "home_buy", listing: l.id }), "go");
  btn(a, `Chip in ${money(chip)}`, () => send({ t: "home_chip", listing: l.id, amount: Math.min(chip, myCash()) }));
  chipInput(root);
}

function renderHome(root: Element, l: Listing, tab: "stash" | "furnish") {
  const o = st.owned[l.id];
  if (!o) return hide();
  const owner = o.by === ctx.net.myId;
  head(root, l.name, owner ? "Your place" : `${o.name}'s place. The crew's always welcome`);
  const tabs = el("div", "hh-filters", root);
  btn(tabs, "Stash", () => show({ kind: "home", l, tab: "stash" }), tab === "stash" ? "on" : "");
  btn(tabs, "Furniture", () => show({ kind: "home", l, tab: "furnish" }), tab === "furnish" ? "on" : "");
  // Z20: the door lock (GTA Online): the owner picks, everyone sees it
  const door = el("div", "hh-filters hh-lock", root), lock = o.lock ?? "crew";
  if (owner) for (const k of HOME_LOCKS) btn(door, `Door: ${LOCK_NAMES[k]}`, () => send({ t: "home_lock", listing: l.id, lock: k }), k === lock ? "on" : "");
  else el("small", "", door, `Door: ${LOCK_NAMES[lock]}`);
  if (tab === "stash") {
    el("div", "hh-big", root, `Stash ${money(o.stash)}`);
    el("small", "", root, `Safe from death and busts. On you: ${money(myCash())}.${owner ? "" : ` Only ${o.name} takes things out.`}`);
    const f = el("div", "hh-acts wide", root);
    const i = el("input", "", f);
    Object.assign(i, { type: "number", min: "1", step: "100", value: "100" });
    const amt = () => Math.max(1, Math.floor(Number(i.value) || 0));
    btn(f, "Put in", () => send({ t: "home_stash", listing: l.id, cash: amt() }), "go");
    if (owner) btn(f, "Take out", () => send({ t: "home_stash", listing: l.id, cash: -amt() }));
    btn(f, "Stash what's in my hands", () => send({ t: "home_stash", listing: l.id, put: true }));
    const list = el("div", "hh-list", root);
    o.items.forEach((it, k) => {
      const r = el("div", "hh-row", list);
      el("b", "hh-info", r, `${it.id} x${it.n}`);
      if (owner) btn(el("div", "hh-acts", r), "Take", () => send({ t: "home_stash", listing: l.id, take: k }));
    });
    return;
  }
  if (!owner) { el("small", "", root, `Only ${o.name} can move the furniture.`); return; }
  el("small", "", root, "Pick a piece: a ghost shows where it goes (green fits). R turns it, E places it, Esc cancels.");
  const cat = el("div", "hh-cat", root);
  for (const c of CATALOGUE) btn(cat, `${c.name} ${money(c.price)}`, () => place(l, c.kind));
  // H2: potion lab gear bought at the hardware store waits in your bag
  const gear = LAB_KINDS.filter((k) => inv.state.slots.some((s) => s?.id === k));
  const pw = labPower(o.furn.map((f) => f.kind));
  el("b", "", root, pw.bottles || pw.value || pw.stirs < 3 ? `Potion lab: +${pw.bottles} bottles, +${Math.round(pw.value * 100)}% value, ${pw.stirs} stirs` : "Potion lab: buy gear at the hardware store");
  if (gear.length) {
    const g = el("div", "hh-cat", root);
    for (const k of gear) btn(g, `Place ${LAB[k].name}: ${LAB[k].adds}`, () => place(l, k), "go");
  }
  const list = el("div", "hh-list", root);
  o.furn.forEach((f, k) => {
    const r = el("div", "hh-row", list);
    el("b", "hh-info", r, CATALOGUE_BY.get(f.kind)?.name ?? f.kind);
    btn(el("div", "hh-acts", r), isLab(f.kind) ? "Pick up" : `Remove (+${money(Math.floor((CATALOGUE_BY.get(f.kind)?.price ?? 0) / 2))})`, () => send({ t: "home_furn", listing: l.id, remove: k }));
  });
}

function renderTv(root: Element) {
  head(root, "ROCKET ROVER", "Live from The House. Bets are placed at The House.");
  tvText = el("div", "hh-big tv", root, "");
  tickTv();
}
function tickTv() {
  const rr = ctx.net.state.house?.rr;
  if (!tvText) return;
  if (!rr) { tvText.textContent = "No signal"; return; }
  const ms = ctx.net.serverNow() - rr.at;
  tvText.textContent = rr.phase === "flying" ? `${rrMultiplier(ms).toFixed(2)}x and climbing` : rr.phase === "popped" ? `POP! at ${rr.crash.toFixed(2)}x` : `Bets open: ${rr.bets.length} riding`;
}

function render() {
  if (!view) return;
  panel.textContent = "";
  const root = el("div", "hh-card", panel);
  if (view.kind === "agency") renderAgency(root);
  else if (view.kind === "card") renderCard(root, view.l);
  else if (view.kind === "home") renderHome(root, view.l, view.tab);
  else renderTv(root);
}

/** Start placing: the ghost follows the floor in front of me, facing me. */
function place(l: Listing, kind: FurnitureKind) {
  hide();
  endGhost();
  const q = (((Math.round((ctx.me.ry + Math.PI) / (Math.PI / 2)) % 4) + 4) % 4);
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), ghostMat);
  mesh.renderOrder = 10;
  ctx.scene.add(mesh);
  ghost = { l, kind, q, mesh, ok: false };
}
function endGhost() {
  if (!ghost) return;
  ghost.mesh.removeFromParent();
  ghost.mesh.geometry.dispose();
  ghost = null;
}
function ghostUpdate() {
  const g = ghost!, { me } = ctx, o = st.owned[g.l.id];
  if (!o || o.by !== ctx.net.myId || interiorStats.inside !== g.l.building) return endGhost();
  const f = pieceOf({ kind: g.kind, x: 0, z: 0, q: g.q })!, dist = Math.max(f.w, f.d) / 2 + 0.8;
  const p = { kind: g.kind, x: snap(me.x + Math.sin(me.ry) * dist), z: snap(me.z + Math.cos(me.ry) * dist), q: g.q };
  g.ok = canPlace(interiorFor(g.l.building), o.furn, p);
  g.mesh.position.set(p.x, f.h / 2, p.z);
  g.mesh.scale.set(f.w, Math.max(0.05, f.h), f.d); // w / d are already the turned footprint
  ghostMat.color.setHex(g.ok ? 0x2bd36b : 0xff5a5a);
  const name = CATALOGUE_BY.get(g.kind)?.name ?? g.kind;
  label(g.ok ? `Place the ${name} (R turns, Esc cancels)` : "Doesn't fit here (R turns, Esc cancels)", () => {
    if (!g.ok) return ctx.toast("It won't fit there. Turn it (R) or try another spot.");
    send({ t: "home_furn", listing: g.l.id, ...p });
    playSound("click");
    endGhost();
  });
}

function use(k: SpotKind, l: Listing) {
  switch (k) {
    case "bed": send({ t: "home_sleep", on: true }); doAct("stop"); ctx.toast("You get into bed. The whole crew has to agree to sleep."); break;
    case "wardrobe": {
      const look = ctx.profile.look;
      changeClothes({ ...look, top: pick(TOPS.slice(1)), bottom: pick(BOTTOMS.slice(1)), shoes: pick(SHOES.slice(1)), glasses: pick(GLASSES) });
      ctx.toast("New outfit. The police are looking for someone else now.");
      break;
    }
    case "stash": show({ kind: "home", l, tab: "stash" }); break;
    case "tv": show({ kind: "tv" }); break;
    case "brew":
      if (brewingHook.open) brewingHook.open(l);
      else { doAct("brew"); ctx.toast("The brewing corner is set up and waiting for potion recipes."); }
      break;
  }
}

// ---------------------------------------------------------------- world

function night() {
  const c = ctx.net?.state.clock;
  return c ? timeOfDay(c, ctx.net.serverNow()).night >= 0.5 : false;
}

/** The room I'm in, dressed with its home pieces and the crew's furniture (again when they change). */
function redress() {
  const b = interiorStats.inside, l = LISTING_AT.get(b), o = l && st.owned[l.id];
  const key = o ? `${b}:${JSON.stringify(o.furn)}` : "";
  if (key === dressed) return;
  dressed = key;
  if (b < 0 || !ctx.world.interior.active) return;
  const it = interiorHooks.decorate(interiorFor(b));
  ctx.world.interior.show(it, night());
  ctx.me.realm = { bounds: it.bounds, solids: it.solids };
}

function onState(s: HomesState | undefined) {
  if (!s) return;
  const was = st.sleep.length;
  st = s;
  homeBlips.length = 0;
  ctx.world.town.setSold(Object.keys(st.owned)); // the FOR SALE signs of owned homes come down
  for (const id of Object.keys(st.owned)) { const l = LISTING_BY.get(id); if (l) homeBlips.push(l.door); }
  if (was && !st.sleep.length) banner.classList.remove("on");
  redress();
  if (view && view.kind !== "tv") render();
}

function update() {
  mine = null;
  interactHooks.first = null;
  if (view?.kind === "tv") tickTv();
  const { me, input } = ctx;
  if (ghost && !view && !ctx.modalOpen) {
    ghostUpdate();
    if (mine && input.pressed("interact")) (mine as () => void)();
    return;
  }
  if (view || ctx.myCarId() || ctx.challenge || ctx.panelTable || ctx.modalOpen || ctx.talking || ctx.knockedOut()) return;
  const it = ctx.world.interior.active, b = interiorStats.inside;
  if (!it) garage();
  if (ctx.promptBtn.classList.contains("on")) return; // something nearer (a person, a car...) owns E
  if (it && b >= 0) {
    const l = LISTING_AT.get(b);
    if (l && st.owned[l.id]) {
      const s = homeSpots(interiorFor(b));
      { // the nearest spot wins (bed and stash can stand within 1.3 m of each other)
        let best: SpotKind | null = null, bd = 1.3;
        for (const k of Object.keys(VERB) as SpotKind[]) { const d = Math.hypot(s[k].at.x - me.x, s[k].at.z - me.z); if (d < bd) { bd = d; best = k; } }
        let piece = ""; // H2: any lab piece is a brew spot too
        for (const f of st.owned[l.id].furn) if (isLab(f.kind)) { const a = frontOf(pieceOf(f)!), d = Math.hypot(a.x - me.x, a.z - me.z); if (d < bd) { bd = d; best = "brew"; piece = LAB[f.kind].name; } }
        if (best) { const k = best; label(piece ? `Brew at the ${piece}` : VERB[k], () => use(k, l)); }
      }
    } else if (b === AGENCY_BUILDING) {
      // the agent's own "Talk to" prompt opens the listings; this is the desk itself, should she be off sick
      const a = agentSpot(), x = a.x + Math.sin(a.ry) * 1.1, z = a.z + Math.cos(a.ry) * 1.1;
      if (Math.hypot(x - me.x, z - me.z) < 1.2) label("Browse the listings", () => show({ kind: "agency" }));
    }
  } else if (!it) {
    for (const l of LISTINGS) {
      const o = st.owned[l.id];
      if (!o) {
        if (Math.hypot(l.door.x - me.x, l.door.z - me.z) < 2.6) { label(`${l.name}: for sale, ${money(l.price)}`, () => show({ kind: "card", l })); break; }
      }
    }
  } else if (b >= 0 && LISTING_AT.get(b) && !st.owned[LISTING_AT.get(b)!.id] && Math.hypot(it.exit.x - me.x, it.exit.z - me.z) > 2) {
    const l = LISTING_AT.get(b)!; // a viewing: the card's here too
    label(`${l.name}: for sale, ${money(l.price)}`, () => show({ kind: "card", l }));
  }
  if (mine && input.pressed("interact")) (mine as () => void)();
}

/** At a crew home's garage spot: put away the empty car parked there, or take one out. Beats "Drive" (interact.ts). */
function garage() {
  const { me } = ctx;
  for (const l of LISTINGS) {
    const o = st.owned[l.id];
    if (!o || Math.hypot(l.garage.x - me.x, l.garage.z - me.z) > 6) continue;
    const v = ctx.world.vehicles, near = v.nearestCar(l.garage.x, l.garage.z), c = near && near.d < GARAGE_R ? v.state(near.id) : null;
    const car = c && c.id !== RV_ID && !c.driver && !c.passengers.length && !c.wreck ? c : null;
    if (car) {
      const id = car.id;
      interactHooks.first = { label: `Put the ${carSpec(car.model)?.name ?? "car"} in the garage`, use: () => send({ t: "home_garage", listing: l.id, store: id }) };
      return;
    }
    const k = o.garage.findIndex((g) => !g.out);
    if (k >= 0) interactHooks.first = { label: `Take the ${carSpec(o.garage[k].model)?.name ?? "car"} out (${o.garage.length}/${GARAGE_MAX})`, use: () => send({ t: "home_garage", listing: l.id, take: k }) };
    return;
  }
}

export const homesSystem: System = {
  name: "homes",
  init(c) {
    ctx = c;
    panel = document.createElement("div");
    panel.className = "hh-panel";
    banner = document.createElement("div");
    banner.className = "hh-banner";
    document.body.append(panel, banner);
    panel.addEventListener("click", (e) => { if (e.target === panel) hide(); });
    window.addEventListener("keydown", (e) => {
      if (view && e.key === "Escape") { e.stopImmediatePropagation(); hide(); }
      else if (ghost && !view && (e.key === "Escape" || e.key === "r" || e.key === "R")) {
        e.stopImmediatePropagation();
        if (e.key === "Escape") endGhost(); else ghost.q = (ghost.q + 1) % 4;
      }
    }, true);
    ctx.promptBtn.addEventListener("click", () => mine?.());
    interiorHooks.decorate = (it) => {
      const l = LISTING_AT.get(it.building), o = l && st.owned[l.id];
      dressed = o ? `${it.building}:${JSON.stringify(o.furn)}` : "";
      return o ? decorate(it, o.furn) : it;
    };
  },
  update() {
    if (ctx.net) update();
  },
  onMessage(m) {
    if (m.t === "welcome") onState(m.state.homes);
    else if (m.t === "state") onState(m.state.homes);
    else if (m.t !== "home") return;
    else if (m.ev === "agent") { show({ kind: "agency" }); playSound("click"); }
    else if (m.ev === "sleep") {
      banner.textContent = "";
      if (!m.votes.length) { banner.classList.remove("on"); return; }
      el("span", "", banner, `${m.votes.join(", ")} ${m.votes.length > 1 ? "want" : "wants"} to sleep till morning (${m.votes.length}/${m.need})`);
      if (!m.ids.includes(ctx.net.myId)) btn(banner, "Sleep too", () => send({ t: "home_sleep", on: true }), "go");
      banner.classList.add("on");
    } else if (m.ev === "morning") {
      banner.classList.remove("on");
      ctx.toast("Good morning! Everyone's rested and patched up.");
      playSound("whoosh");
    }
  },
};
