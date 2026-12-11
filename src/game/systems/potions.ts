// The potion hustle, client side (ticket P1): the brew station panel in the Rover (base, mix-ins, live effects and
// price, name, a stir minigame), customer texts into the phone's Messages, a waypoint to the next meeting, and the
// deal panel when you walk up to a customer. The host (shared/room/potions.ts) checks everything.

import * as THREE from "three";
import { ITEMS, type ItemId } from "../../../shared/items";
import { BASES, BATCH, BOTTLES, CAULDRON_COST, EFFECTS, FANCY_COST, FANCY_PCT, MAX_MIX, MIXINS, QUALITY, autoName, brewEffects, brewQuality, effectNames, fairPrice, isPremium, recipeKey, stars, supplyPrice, type BaseId, type EffectId, type PotionData, type StreetOutcome,
  CRASH_MS, DOSE, fizzLabel, potionStrength, sideEffects, sideNames, type SideId } from "../../../shared/potions";
import type { Avatar } from "../../avatar/avatar";
import type { PotionLook } from "../../avatar/potion-look";
import { npcAvatar, npcTalkTarget } from "./npcs";
import { DEAL_R, type Order, type WelcomeFx } from "../../../shared/room/potions";
import { RV_BREW, RV_BREW_R } from "../../../shared/rv";
import { cabinPose } from "./rover";
import { inv } from "../../hud/inventory";
import { phone } from "../../hud/phone";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { brewingHook } from "./homes";
import { isLab, labPower } from "../../../shared/lab";
import { doAct } from "./acts";
import { SOBER, crashTripAt, setTrip, tripAt } from "../../fx/trip";
import { playSample } from "../../audio/samples";
import { startSiren } from "../../vehicles/sound";
import { groundY } from "../../../shared/terrain";
import { koLabel } from "./combat";
import { setWorldRate } from "../../audio/samples";

let ctx: GameCtx;
/** The home lab the brew panel is open at (H2); the Rover has none. */
let lab = labPower([]);
/** Lab pieces there (quality: 2+ a tier, 4+ two). */
let gear = 0;
let panel: HTMLElement | null = null;
let dealFor: Order | null = null;
let onReply: ((outcome: string, price: number, text: string) => void) | null = null;
let onStreet: ((outcome: StreetOutcome, price: number, text: string) => void) | null = null;
let waypoint: HTMLElement | null = null;
const _v = new THREE.Vector3();
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const orders = () => ctx.net?.state.potions?.orders ?? [];
const atStation = () => { const c = cabinPose(); return !!c && Math.hypot(c.x - RV_BREW.x, c.z - RV_BREW.z) <= RV_BREW_R - 0.2; }; // in the Rover (car-local), even on the road
const orderHere = () => orders().find((o) => Math.hypot(o.x - ctx.me.x, o.z - ctx.me.z) <= DEAL_R - 0.5) ?? null;
const potionsInHotbar = () => inv.state.slots.map((s, i) => ({ s, i })).filter(({ s, i }) => i < 8 && s?.id === "potion" && s.data);

/** EMP1: one of the crew's dealers at their corner (not in jail). */
const dealerHere = () => ctx.net.state.potions?.dealers?.find((d) => d.jail <= ctx.net.serverNow() && Math.hypot(d.x - ctx.me.x, d.z - ctx.me.z) <= DEAL_R - 0.5) ?? null;
function dealerLabel(): string {
  const d = dealerHere(), p = held();
  if (!d) return "";
  if (p) return `Hand your ${p.name} to ${d.name}${d.cash ? ` and collect ${money(d.cash)}` : ""}`;
  return d.cash ? `Collect ${money(d.cash)} from ${d.name}` : "";
}
const held = () => { const s = inv.state.slots[inv.state.selected]; return s?.id === "potion" && s.data ? (s.data as PotionData) : null; };
/** EMP1: the stranger in front of me I could offer the potion in my hand to. */
/** Strangers who gave their final answer (host's STREET_NO_MS): no Offer prompt for them. */
const answered = new Map<string, number>();
function streetTarget() {
  const t = held() ? npcTalkTarget() : null;
  return t && (t.kind === "ped" || t.kind === "customer") && !orders().some((o) => o.npc === t.id) && !((answered.get(t.id) ?? 0) > performance.now()) ? t : null;
}

/** The E prompt for interact.ts ("" = none). */
export function potionLabel(): string {
  if (!ctx || panel || ctx.myCarId()) return "";
  if (atStation()) return "Brew potions";
  const o = orderHere();
  if (o) return o.sample ? `Give ${o.name} a free sample` : `Sell to ${o.name}`;
  const dl = dealerLabel();
  if (dl) return dl;
  const t = streetTarget();
  return t ? `Offer ${held()!.name} to ${t.name}` : "";
}

/** E: open the brew station, the deal or a street offer. true = handled. */
export function usePotions(): boolean {
  if (!potionLabel()) return false;
  const d = atStation() || orderHere() || !dealerLabel() ? null : dealerHere();
  if (d) { // hand-overs need no panel
    if (d.cash) ctx.net.send({ t: "potion_dealer", action: "collect", dealer: d.id });
    if (held()) ctx.net.send({ t: "potion_dealer", action: "stock", dealer: d.id });
    playSound("click");
    return true;
  }
  const o = atStation() ? null : orderHere(), t = o || atStation() ? null : streetTarget();
  lab = labPower([]);
  gear = 0;
  open(o ? (el) => dealPanel(el, o) : t ? (el) => streetPanel(el, t) : brewPanel);
  return true;
}

function open(fill: (el: HTMLElement) => void) {
  ctx.input.reset();
  ctx.input.releaseMouse();
  playSound("click");
  panel = document.createElement("div");
  panel.className = "ll-potions";
  panel.style.cssText = "position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:30;width:min(560px,96vw);max-height:80vh;overflow:auto;pointer-events:auto;" +
    "background:#fff1d6;color:#1b0f2e;border:4px solid #1b0f2e;border-radius:10px;box-shadow:6px 6px 0 #1b0f2e;font:700 14px Nunito,system-ui,sans-serif;padding:12px 14px 14px";
  ctx.uiRoot.append(panel);
  ctx.closeBoard = close;
  fill(panel);
}

function close() {
  panel?.remove();
  panel = null;
  dealFor = null;
  onReply = null;
  onStreet = null;
  ctx.closeBoard = null;
}

const BTN = "font:900 13px Nunito,system-ui;border:3px solid #1b0f2e;border-radius:6px;padding:3px 9px;cursor:pointer;margin:2px;background:#ffd23f;color:#1b0f2e";
function button(parent: HTMLElement, html: string, fn: () => void, bg?: string) {
  const b = document.createElement("button");
  b.style.cssText = BTN + (bg ? `;background:${bg}` : "");
  b.innerHTML = html;
  b.onclick = () => { playSound("click"); fn(); };
  parent.append(b);
  return b;
}
function head(el: HTMLElement, title: string) {
  el.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center"><div style="font:900 20px 'Bowlby One',system-ui,sans-serif">${title}</div></div>`;
  button(el.firstElementChild as HTMLElement, "Close", close, "#ff6b8b");
}
const row = (el: HTMLElement, label: string) => {
  const d = document.createElement("div");
  d.style.margin = "6px 0";
  d.innerHTML = label ? `<div style="font-weight:900;font-size:12px;letter-spacing:1px">${label}</div>` : "";
  el.append(d);
  return d;
};

// ---------------------------------------------------------------- brew station

function brewPanel(el: HTMLElement) {
  let base: BaseId = "fizz";
  let mix: ItemId[] = [];
  let name = "";
  let color: string = BOTTLES[0];
  let fancy = false;
  const have = (id: ItemId) => inv.state.slots.reduce((n, s) => n + (s?.id === id ? s.n : 0), 0);
  const draw = () => {
    if (!panel) return;
    const recipes = ctx.net.state.potions?.recipes ?? [];
    head(el, "MIXING STATION");
    const b = row(el, "1. BASE");
    for (const k of Object.keys(BASES) as BaseId[]) button(b, `${BASES[k].name} <small>${money(BASES[k].cost)}</small>`, () => { base = k; draw(); }, k === base ? "#2bb3a3" : "#fff");
    const m = row(el, `2. MIX-INS (${mix.length}/${MAX_MIX}) - click to drop in, in order: each one can change what's already in; + orders one (delivery)`);
    for (const id of Object.keys(MIXINS) as ItemId[]) {
      const n = have(id) - mix.filter((x) => x === id).length;
      const wrap = document.createElement("span");
      wrap.style.cssText = "display:inline-block;white-space:nowrap";
      button(wrap, `${ITEMS[id].name}${isPremium(id) ? " ★" : ""} <small>x${n}</small>`, () => { if (n > 0 && mix.length < MAX_MIX) { mix.push(id); draw(); } }, n > 0 ? "#fff" : "#ddd");
      button(wrap, `+ ${money(supplyPrice(ITEMS[id].value))}`, () => { ctx.net.send({ t: "potion_buy", item: id, n: 1 }); setTimeout(draw, 400); }, "#c48bff");
      m.append(wrap);
    }
    const pot = row(el, "IN THE POT (click to fish one out)");
    pot.append(BASES[base].name);
    mix.forEach((id, i) => button(pot, ITEMS[id].name, () => { mix.splice(i, 1); draw(); }, "#ffe9a8"));
    const fx = brewEffects(base, mix), bottles = BATCH[ctx.net.state.potions?.cauldron ?? 0] + lab.bottles;
    const known = recipes.find((r) => recipeKey(r.base, r.mix) === recipeKey(base, mix)), auto = known?.name ?? autoName(base, mix, fx);
    const qLo = brewQuality(lab.minQ, gear, mix), qHi = brewQuality(1, gear, mix), sLo = potionStrength(qLo, fx), sHi = potionStrength(qHi, fx);
    const value = Math.round(fairPrice(base, fx) * (1 + lab.value + (fancy ? FANCY_PCT / 100 : 0)));
    const r = row(el, "");
    r.innerHTML = `<b style="font:900 17px 'Bowlby One',system-ui">${esc(auto)}</b>${!known && mix.length ? ` <span style="background:#ff4f8b;color:#fff;border-radius:4px;padding:1px 6px;font-size:11px">NEW RECIPE</span>` : ""}<br>` +
      `<b>Effects:</b> ${effectNames(fx)}<br><small>${fx.map((e) => `${EFFECTS[e].name} +${EFFECTS[e].pct}%`).join(" · ")}</small><br>` +
      `<b>Fair price:</b> ${money(value)} a bottle - ${bottles}+ bottles${lab.bottles || lab.value ? " (home lab)" : ""}<br>` +
      `<b>Quality:</b> ${QUALITY[qLo]}${qHi > qLo ? ` to ${QUALITY[qHi]}` : ""} ${stars(qHi)} <small>(stir well; home lab gear and ★ mix-ins add a tier; picky regulars pay more for better)</small><br>` +
      `<b>Fizz:</b> <span style="color:#ff4f8b;letter-spacing:1px">${fizzLabel(sLo)}</span>${sHi > sLo ? ` to <span style="color:#ff4f8b;letter-spacing:1px">${fizzLabel(sHi)}</span>` : ""}` +
      ` <small>(stronger with quality and more or wilder effects)</small><br><small><b>Side effects:</b> ${sideNames(sideEffects(sHi, fx)) || "red eyes, that's all"}</small>`;
    if (recipes.length) {
      const rb = row(el, "CREW RECIPE BOOK");
      for (const rc of recipes) button(rb, `${esc(rc.name)} <small>${rc.effects ? effectNames(rc.effects) : ""}${rc.by ? ` · ${esc(rc.by)}` : ""}</small>`, () => { base = rc.base; mix = [...rc.mix]; name = rc.name; draw(); }, "#fff");
    }
    const shelf = ctx.net.state.potions?.helper?.shelf ?? 0;
    if (shelf) button(row(el, ""), `Take ${shelf} bottles off the lab helper's shelf`, () => { ctx.net.send({ t: "potion_helper", action: "take" }); setTimeout(draw, 400); }, "#c48bff");
    const bt = row(el, "3. BOTTLES");
    for (const c of BOTTLES) {
      const sw = button(bt, "&nbsp;", () => { color = c; draw(); }, c);
      sw.style.width = "28px";
      if (c === color) sw.style.outline = "3px solid #1b0f2e";
    }
    button(bt, `${fancy ? "✔ " : ""}Fancy bottles <small>+${money(FANCY_COST)} each, +${FANCY_PCT}% value</small>`, () => { fancy = !fancy; draw(); }, fancy ? "#2bb3a3" : "#fff");
    const n = row(el, "4. NAME IT (or keep the crew name)");
    const input = document.createElement("input");
    input.maxLength = 24;
    input.placeholder = auto;
    input.value = name === auto ? "" : name;
    input.style.cssText = "font:700 14px Nunito;border:3px solid #1b0f2e;border-radius:6px;padding:3px 6px;width:220px";
    input.oninput = () => { name = input.value; };
    input.onkeydown = (e) => { if (e.key === "Escape") input.blur(); else e.stopPropagation(); }; // typing never moves you; Escape still closes the panel
    n.append(input);
    button(n, "Stir & heat!", () => stir(el, (q) => {
      ctx.net.send({ t: "potion_brew", base, mix, name: name.trim(), q, color, fancy });
      doAct("brew");
      close();
    }), "#2bb3a3");
    if ((ctx.net.state.potions?.cauldron ?? 0) < BATCH.length - 1) button(row(el, ""), `Buy a Copper Cauldron (${money(CAULDRON_COST)}): batches of ${BATCH[1]}`, () => ctx.net.send({ t: "potion_upgrade" }), "#f2b632");
  };
  draw();
}

/** The minigame: stop the needle in the green zone three times (score 0..1 = up to 2 extra bottles). */
function stir(el: HTMLElement, done: (q: number) => void) {
  head(el, "STIR IT!");
  const zone = 0.3 + Math.random() * 0.4;
  const n = lab.stirs, r = row(el, `Stir when the needle is in the green. ${n} stirs.`);
  r.insertAdjacentHTML("beforeend", `<div style="position:relative;height:26px;background:#ff8fb8;border:3px solid #1b0f2e;border-radius:6px;margin:6px 0">
    <div style="position:absolute;left:${(zone - 0.1) * 100}%;width:20%;top:0;bottom:0;background:#2bb3a3"></div><div data-n style="position:absolute;top:-4px;bottom:-4px;width:5px;background:#1b0f2e"></div></div><div data-s></div>`);
  const needle = r.querySelector("[data-n]") as HTMLElement, score = r.querySelector("[data-s]") as HTMLElement;
  let hits = 0, tries = 0, t0 = performance.now();
  const at = () => { const k = ((performance.now() - t0) / 900) % 2; return k < 1 ? k : 2 - k; };
  const spin = () => { if (!panel || tries >= n) return; needle.style.left = `${at() * 100}%`; requestAnimationFrame(spin); };
  spin();
  button(r, "Stir!", () => {
    if (tries >= n) return;
    tries++;
    if (Math.abs(at() - zone) <= 0.1) hits++;
    score.textContent = `Stirs ${tries}/${n} - perfect ${hits}`;
    t0 = performance.now() - Math.random() * 900;
    if (tries === n) setTimeout(() => done(hits / n), 500);
  }, "#2bb3a3");
}

// ---------------------------------------------------------------- deals

function dealPanel(el: HTMLElement, o: Order) {
  dealFor = o;
  let note = "";
  let counter = 0;
  const draw = () => {
    if (!panel) return;
    head(el, o.sample ? `FREE SAMPLE FOR ${esc(o.name.toUpperCase())}` : `DEAL WITH ${esc(o.name.toUpperCase())}`);
    row(el, "").innerHTML = o.sample ? "First-timers want a free taste. Pick the potion to hand over:" : `Wants <b>${o.qty}</b> bottle${o.qty > 1 ? "s" : ""}, loves <b>${EFFECTS[o.want].name}</b>. Pick a potion:`;
    const list = row(el, "");
    for (const { s, i } of potionsInHotbar()) {
      const d = s!.data as PotionData;
      button(list, `${esc(d.name)} x${s!.n} <small>${money(d.value)}${d.q !== undefined ? " " + stars(d.q) : ""} ${fizzLabel(potionStrength(d.q, d.effects))}</small>`, () => { ctx.net.send({ t: "inv_select", slot: i }); setTimeout(draw, 250); }, i === inv.state.selected ? "#2bb3a3" : "#fff");
    }
    if (!list.childElementCount) list.textContent = "No potions in your hotbar. Brew some in the Rover.";
    const hand = inv.state.slots[inv.state.selected], d = hand?.id === "potion" ? (hand.data as PotionData) : null;
    const act = row(el, "");
    if (d && o.sample) button(act, `Hand over a ${esc(d.name)}`, () => ctx.net.send({ t: "potion_deal", order: o.id, price: 0 }), "#2bb3a3");
    else if (d) {
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.value = String(Math.round(d.value * o.qty));
      input.style.cssText = "font:900 16px Nunito;border:3px solid #1b0f2e;border-radius:6px;padding:3px 6px;width:90px";
      input.onkeydown = (e) => e.stopPropagation();
      act.append(`Price for ${o.qty} (fair ${money(d.value * o.qty)}): $`, input);
      button(act, "Offer", () => ctx.net.send({ t: "potion_deal", order: o.id, price: Math.max(0, Math.round(+input.value || 0)) }), "#2bb3a3");
      if (counter) button(act, `Take ${money(counter)}`, () => ctx.net.send({ t: "potion_deal", order: o.id, price: counter }), "#f2b632");
    }
    if (note) row(el, "").innerHTML = `<i>${esc(o.name)}: "${esc(note)}"</i>`;
  };
  onReply = (outcome, price, text) => {
    note = text;
    counter = outcome === "counter" ? price : 0;
    if (outcome === "accept" || outcome === "sample") { doAct("give"); playSound(outcome === "accept" ? "coin" : "click"); }
    if (outcome !== "counter") { draw(); setTimeout(close, 1800); dealFor = null; return; }
    draw();
  };
  draw();
}

// ---------------------------------------------------------------- street offers (EMP1)

/** Offer the potion in hand to a stranger: a free sample or a price; they buy, haggle once, or say no (host decides). */
function streetPanel(el: HTMLElement, t: { id: string; name: string }) {
  let note = "", counter = 0, done = false;
  const offer = (price: number, sample: boolean) => ctx.net.send({ t: "potion_offer", npc: t.id, price, sample });
  const draw = () => {
    if (!panel) return;
    head(el, `OFFER TO ${esc(t.name.toUpperCase())}`);
    const d = held();
    const info = row(el, "");
    if (!d) info.textContent = "Hold a potion (1-8) to offer it.";
    else if (!done) {
      info.innerHTML = `<b>${esc(d.name)}</b>: ${effectNames(d.effects)}. Fair price <b>${money(d.value)}</b>. Fizz ${fizzLabel(potionStrength(d.q, d.effects))}<br><small>Strangers pay about fair: shady types more, grumpy ones less. Shady and brave ones pay extra for strong fizz; the rest may balk at 4+. Nobody likes a seller with cops around.</small>`;
      const act = row(el, "");
      button(act, "Free sample", () => offer(0, true), "#c48bff");
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.value = String(counter || d.value);
      input.style.cssText = "font:900 16px Nunito;border:3px solid #1b0f2e;border-radius:6px;padding:3px 6px;width:80px;margin-left:8px";
      input.onkeydown = (e) => e.stopPropagation();
      act.append(" $", input);
      button(act, "Sell 1", () => offer(Math.max(0, Math.round(+input.value || 0)), false), "#2bb3a3");
      if (counter) button(act, `Take ${money(counter)}`, () => offer(counter, false), "#f2b632");
    }
    if (note) row(el, "").innerHTML = `<i>${esc(t.name)}: "${esc(note)}"</i>`;
  };
  onStreet = (outcome, price, text) => {
    note = text;
    counter = outcome === "haggle" ? price : 0;
    if (outcome !== "haggle") {
      done = true;
      if (outcome === "buy" || outcome === "sample") { doAct("give"); playSound(outcome === "buy" ? "coin" : "click"); }
      setTimeout(() => { if (onStreet) close(); }, 1800);
    }
    draw();
  };
  draw();
}

function updateWaypoint() {
  const o = orders()[0];
  if (!o || ctx.me.realm || ctx.net?.state.phase !== "playing") { waypoint?.remove(); waypoint = null; return; }
  if (!waypoint) {
    waypoint = document.createElement("div");
    waypoint.className = "hm-waypoint";
    waypoint.style.marginTop = "48px";
    waypoint.innerHTML = `<i></i><b></b><span></span>`;
    ctx.uiRoot.append(waypoint);
  }
  const d = Math.hypot(o.x - ctx.me.x, o.z - ctx.me.z);
  ctx.camera.getWorldDirection(_v);
  (waypoint.firstElementChild as HTMLElement).style.transform = `rotate(${-(Math.atan2(o.x - ctx.me.x, o.z - ctx.me.z) - Math.atan2(_v.x, _v.z))}rad)`;
  waypoint.children[1].textContent = `${o.name} @ ${o.place}`;
  waypoint.lastElementChild!.textContent = d > 1000 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d)} m`;
}

// ---------------------------------------------------------------- drinking: goofy effects on the drinker, seen by everyone (potion_fx)
/** Each beat (round robin over the brew's effects and side effects) the drinker shows one: an emoji and a line. */
const BEAT: Record<EffectId, [string, string]> = {
  bouncy: ["🦘", "boing!"], glowing: ["✨", "I'm glowing!"], giggly: ["😂", "hehehehe"], squeaky: ["🐭", "*squeak squeak*"], hiccups: ["😳", "hic!"],
  burps: ["✨", "*BURP*"], moonwalk: ["🕺", "hee-hee!"], zoomies: ["💨", "nyoooom!"], cold_feet: ["🥶", "brrr, my toes!"], toast: ["🍞", "...is that toast?"],
  rainbow: ["🌈", "fabulous."], floaty: ["🎈", "wheee!"], dragon: ["🔥", "RAWR!"], grumpy: ["😠", "hmph."], sneezy: ["🤧", "ACHOO!"],
};
/** EMP2: side-effect beats (Word Soup scrambles every line), the brute's grunts, the crash's yawns, the headache. */
const SIDE_BEAT: Partial<Record<SideId, [string, string]>> = {
  giggles: ["🤭", "hehe... HAHAHA... hic!"], sweat: ["💦", "Is it hot or is it me?"], twitch: ["😜", "My eyelid's doing the cha-cha."],
  shaky: ["🥴", "Why are my hands wobbling?!"], noodle: ["🥴", "My legs are spaghetti."], dizzy: ["😵", "The world's on a spin cycle!"],
  jumble: ["🤪", "Words are hard today."], jitters: ["⚡", "CAN'T. STAND. STILL."], munchies: ["🍔", "Need... snacks... NOW."],
  creeps: ["👀", "Did anyone else hear a siren?!"],
};
const BRUTE_BEATS: [string, string][] = [["🦍", "HRRRNGH!"], ["💪", "SMASH TIME."], ["😤", "*GRUNT*"], ["🦍", "ME LIFT CAR."]];
const CRASH_BEATS: [string, string][] = [["🥱", "*yaaawn*"], ["😴", "five more minutes..."], ["🥱", "so... sleepy..."]];
const ACHE_BEATS: [string, string][] = [["🤕", "Ow. My everything."], ["🤕", "Who turned the sun up?"]];
/** on = under the potion, crash = the sleepy comedown (strength 3+), ache = waking up after passing out. */
type Phase = "on" | "crash" | "ache";
interface Drunk { fx: EffectId[]; s: number; side: SideId[]; phase: Phase; beats: [string, string][]; start: number; until: number; next: number; beat: number; look: PotionLook; av: Avatar | null; glow?: THREE.Sprite; creep: number; stomp: number }
const drunk = new Map<string, Drunk>();
/** Players who passed out (they get the headache when they wake). */
const passedOut = new Set<string>();
let glowMat: THREE.SpriteMaterial | null = null;
function glow() {
  if (glowMat) return glowMat;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,170,0.9)");
  r.addColorStop(1, "rgba(255,255,120,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return (glowMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
}
/** A player's or a street person's avatar (whoever drank it). */
const avatarFor = (id: string) => ctx.avatarOf(id) ?? npcAvatar(id) ?? null;
/** EMP2: someone in the Knuckle Dragger state right now (acts.ts: their shoves send you flying). */
export const bruteOf = (id: string) => { const d = drunk.get(id); return !!d && d.phase === "on" && d.s >= 5; };

/** How a brew shows on whoever drank it: red eyes unless an effect has its own, each effect's goofy look, and (EMP2) its
 *  side effects, bigger the stronger it is. */
export function lookFor(fx: readonly EffectId[], mine: boolean, s = 1, side: readonly SideId[] = sideEffects(s, fx)): PotionLook {
  const has = (e: EffectId) => fx.includes(e), on = (id: SideId) => (side.includes(id) ? 0.4 + 0.12 * s : 0);
  const brute = side.includes("brute");
  return {
    eyes: brute ? "red" : has("glowing") ? "glow" : has("giggly") || has("floaty") || has("moonwalk") || has("squeaky") ? "spiral" : "red",
    head: has("squeaky") ? 0.7 : has("toast") ? 1.35 : 1,
    tint: has("glowing") ? 0xfff0a0 : has("cold_feet") ? 0x9fd8ff : has("dragon") ? 0xff9a8a : has("grumpy") ? 0xb8d08a : null,
    rainbow: has("rainbow"),
    float: has("floaty") && !brute ? 0.45 : 0, // a brute keeps its knuckles on the ground
    bounce: has("bouncy") && !mine && !brute ? 0.45 : 0, // my own bounces are real jumps
    wobble: (has("giggly") || has("hiccups") ? 0.16 : 0.07) * (side.includes("noodle") ? 1.5 : 1),
    shiver: has("cold_feet") ? 0.03 : 0,
    moon: has("moonwalk"),
    sweat: on("sweat"), twitch: on("twitch"), shake: on("shaky"), jitter: on("jitters") * (brute ? 0.4 : 1), dizzy: on("dizzy"), stumble: on("noodle"),
    brute: brute ? 1 : 0, jumble: side.includes("jumble"), cheap: !!ctx?.software,
  };
}
/** The crash (strength 3+, the brute's is big) and the headache after passing out. */
const crashLook = (big: boolean): PotionLook => ({ eyes: null, head: 1, tint: null, rainbow: false, float: 0, bounce: 0, wobble: big ? 0.09 : 0.05, shiver: 0, moon: false, droop: big ? 1 : 0.7, brute: 0, cheap: !!ctx?.software });
const acheLook = (): PotionLook => ({ eyes: "spiral", head: 1, tint: null, rainbow: false, float: 0, bounce: 0, wobble: 0.12, shiver: 0, moon: false, dizzy: 0.5, droop: 0.4, cheap: !!ctx?.software });

function sober(id: string, d: Drunk) {
  drunk.delete(id);
  d.av?.setPotion?.(null);
  d.glow?.removeFromParent();
  if (id === ctx.net?.myId) { ctx.me.fx = { jump: 1, gravity: 1, run: false }; setTrip(SOBER, false); setWorldRate(1); }
}

/** The effect ran out: strength 3+ crashes (sleepy and slow; the brute deflates onto the pavement first). */
function crash(id: string, d: Drunk, now: number): boolean {
  if (d.phase !== "on" || !CRASH_MS[d.s]) return false;
  const big = d.s >= 5, mine = id === ctx.net?.myId;
  Object.assign(d, { phase: "crash", beats: CRASH_BEATS, beat: 0, start: now, until: now + CRASH_MS[d.s], next: now + 700, look: crashLook(big) });
  d.av?.setPotion?.(d.look);
  d.glow?.removeFromParent();
  d.glow = undefined;
  if (big && d.av) { d.av.flop(); d.av.emote("😵"); playSample("thud", { dist: distTo(d.av) }); }
  if (mine) { ctx.me.fx = { jump: 0.7, gravity: 1, run: false }; setWorldRate(1); ctx.toast(big ? "The Gorilla Grog wears off. You feel like a deflated bouncy castle." : "You crash. So... sleepy..."); }
  return true;
}
const distTo = (av: Avatar) => Math.hypot(av.root.position.x - ctx.me.x, av.root.position.z - ctx.me.z);

// EMP2 The Copper Creeps: the drinker hears a siren that isn't there and sees police lights that vanish.
let creepLight: THREE.Sprite | null = null, creepSiren: { setVolume(v: number): void; stop(): void } | null = null, creepUntil = 0;
function creeps(now: number) {
  if (!creepLight) {
    creepLight = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow().map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    creepLight.scale.setScalar(5);
  }
  const a = ctx.cam.yaw + Math.PI + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.6), r = 18 + Math.random() * 10; // off to one side, ahead
  creepLight.position.set(ctx.me.x + Math.sin(a) * r, groundY(ctx.me.x, ctx.me.z) + 1.4, ctx.me.z + Math.cos(a) * r);
  ctx.scene.add(creepLight);
  creepSiren?.stop();
  creepSiren = startSiren("police");
  creepSiren?.setVolume(0.55);
  creepUntil = now + 2800;
}
function creepsFx(now: number) {
  if (!creepUntil) return;
  if (now > creepUntil) {
    creepUntil = 0;
    creepLight?.removeFromParent();
    creepSiren?.stop();
    creepSiren = null;
    ctx.myAvatar.say("...huh. Nobody there.");
    return;
  }
  const red = Math.floor(now / 160) % 2 === 0;
  (creepLight!.material as THREE.SpriteMaterial).color.setHex(red ? 0xff2a4a : 0x2a6aff);
}

let swayY = 0, swayP = 0;
function drinkFx(now: number) {
  for (const [id, d] of drunk) {
    if (now > d.until && !crash(id, d, now)) { sober(id, d); continue; }
    const av = avatarFor(id), mine = id === ctx.net?.myId;
    if (av !== d.av) { d.av?.setPotion?.(null); d.av = av; av?.setPotion?.(d.look); } // NPC avatars are pooled: re-apply when one comes into view
    if (d.glow) d.glow.visible = !!av;
    if (!av) continue;
    const r = av.root, t = now / 1000;
    if (d.glow) { d.glow.position.set(r.position.x, r.position.y + 1, r.position.z); d.glow.scale.setScalar(2.4 + Math.sin(t * 4) * 0.3); }
    if (mine) {
      const age = (now - d.start) / 1000, left = (d.until - now) / 1000;
      const tp = d.phase === "on" ? tripAt(d.fx, t, age, left, d.side) : crashTripAt(t, age, left, d.phase === "ache" ? 0.6 : d.s >= 5 ? 1 : 0.7);
      setTrip(tp, ctx.lowPower || ctx.software || ctx.settings.quality === "low", ctx.settings.reduceMotion);
      setWorldRate(tp.pitch);
      ctx.me.fx.time = tp.slow;
      ctx.me.fx.steer = tp.steer;
      if (d.phase === "on") {
        // Jelly Fingers: the aim drifts (a smooth sway you correct for; half with reduced motion)
        const k = (d.look.shake ?? 0) * (ctx.settings.reduceMotion ? 0.5 : 1);
        const y = k * (0.035 * Math.sin(t * 1.7) + 0.015 * Math.sin(t * 4.3)), p = k * (0.025 * Math.sin(t * 2.3 + 1) + 0.01 * Math.sin(t * 5.1));
        if (k && ctx.combat.aim) { ctx.cam.yaw += y - swayY; ctx.cam.pitch += p - swayP; }
        swayY = y; swayP = p;
        if (d.side.includes("creeps") && now > d.creep) { d.creep = now + 9000 + Math.random() * 6000; creeps(now); }
        if (d.s >= 5 && ctx.me.speed > 1.5 && now > d.stomp) { d.stomp = now + 520; ctx.juice.shake(0.12, 0.12); } // heavy brute footfalls
      }
    }
    if (now < d.next) continue;
    d.next = now + (d.phase === "on" ? Math.max(1400, 2600 - d.s * 220) : 2600); // stronger = chattier
    const i = d.beat++ % d.beats.length, [emo, line] = d.beats[i];
    av.emote(emo);
    av.say(line);
    const e = d.phase === "on" && d.beats !== BRUTE_BEATS ? d.fx[i] ?? null : null; // the effect beats come first
    if (e === "burps" || e === "glowing" || e === "rainbow") ctx.world.effects.confetti(r.position.clone().setY(r.position.y + 1.8)); // sparkles
    if (mine && (e === "bouncy" || e === "hiccups")) ctx.me.jump();
    if (mine && e === "sneezy") { ctx.me.vx -= Math.sin(ctx.me.ry) * 5; ctx.me.vz -= Math.cos(ctx.me.ry) * 5; }
  }
  if (creepUntil) creepsFx(now);
}

/** The beats for a brew: its effects' first, then its side effects (the brute only grunts). */
function beatsFor(fx: readonly EffectId[], side: readonly SideId[]): [string, string][] {
  if (side.includes("brute")) return BRUTE_BEATS;
  const out = fx.map((e) => BEAT[e]);
  for (const s of side) { const b = SIDE_BEAT[s]; if (b) out.push(b); }
  return out;
}

function onDrink(m: { id: string; fx: EffectId[]; ms: number; s?: number; out?: number }) {
  const old = drunk.get(m.id);
  if (old) sober(m.id, old);
  const now = performance.now(), mine = m.id === ctx.net?.myId, s = Math.max(1, Math.min(5, m.s ?? 1));
  const at = avatarFor(m.id)?.root.position;
  if (m.out) return passOut(m.id, m.out, at);
  const side = sideEffects(s, m.fx);
  const d: Drunk = { fx: m.fx, s, side, phase: "on", beats: beatsFor(m.fx, side), start: now, until: now + Math.min(m.ms, 60_000), next: now + 900, beat: 0, look: lookFor(m.fx, mine, s, side), av: null, creep: now + 4000, stomp: 0 };
  if (m.fx.includes("glowing")) { d.glow = new THREE.Sprite(glow()); ctx.scene.add(d.glow); }
  if (mine) ctx.me.fx = { jump: s >= 5 ? 1.25 : m.fx.includes("bouncy") ? 1.6 : 1, gravity: m.fx.includes("floaty") && s < 5 ? 0.3 : 1, run: m.fx.includes("zoomies") };
  drunk.set(m.id, d);
  if (!at) return;
  ctx.world.effects.confetti(at.clone().setY(at.y + 1.9)); // the kick-in sparkle
  if (s >= 5) { // the hulk-out: a heavy thump everyone nearby hears, a shake for the drinker
    playSample("punch_heavy", { dist: Math.hypot(at.x - ctx.me.x, at.z - ctx.me.z) });
    if (mine) ctx.juice.shake(0.4, 0.4);
  }
}

/** Drank one too many: flat out with cartoon stars (the host wakes them; no damage), a headache after. */
function passOut(id: string, ms: number, at: THREE.Vector3 | undefined) {
  const until = ctx.net.serverNow() + ms;
  passedOut.add(id);
  if (id === ctx.net.myId) {
    ctx.myKoUntil = until;
    ctx.myAvatar.setKO(true);
    koLabel.text = "PASSED OUT";
    if (ctx.panelClose) ctx.panelClose();
    if (ctx.talking) ctx.talking.close();
  } else {
    const r = ctx.remotes.get(id);
    if (r) { r.koUntil = until; r.avatar.setKO(true); }
  }
  if (at && Math.hypot(at.x - ctx.me.x, at.z - ctx.me.z) < 30) playSound("ko");
}
function onWake(id: string) {
  if (!passedOut.delete(id)) return;
  const now = performance.now();
  drunk.set(id, { fx: [], s: 1, side: [], phase: "ache", beats: ACHE_BEATS, start: now, until: now + DOSE.headacheMs, next: now + 600, beat: 0, look: acheLook(), av: null, creep: Infinity, stomp: 0 });
  if (id === ctx.net.myId) ctx.me.fx = { jump: 0.7, gravity: 1, run: false };
}

export const potionsSystem: System = {
  name: "potions",
  init(c) { ctx = c; brewingHook.open = (l) => { const kinds = ctx.net.state.homes?.owned[l.id]?.furn.map((f) => f.kind) ?? []; lab = labPower(kinds); gear = new Set(kinds.filter(isLab)).size; open(brewPanel); }; }, // a home's brewing corner works like the Rover's
  update(_dt, now) {
    if (Math.floor(now / 250) !== Math.floor((now - 17) / 250)) updateWaypoint();
    if (drunk.size || creepUntil) drinkFx(now);
  },
  onMessage(m) {
    if (m.t === "potion_text") phone.messages.push({ from: m.from, text: m.text, kind: "customer" });
    else if (m.t === "potion_fx") onDrink(m);
    else if (m.t === "welcome") {
      for (const [id, d] of drunk) sober(id, d);
      passedOut.clear();
      for (const f of (m as { potionFx?: WelcomeFx }).potionFx ?? []) onDrink(f); // EMP2: late joiners and reloads see who's under a potion
    } else if (m.t === "wake") onWake(m.id);
    else if (m.t === "potion_reply") { if (onReply) onReply(m.outcome, m.price, m.text); else ctx.toast(m.text); }
    else if (m.t === "potion_street") { if (m.outcome !== "haggle") answered.set(m.npc, performance.now() + 90_000); if (onStreet) onStreet(m.outcome, m.price, m.text); else ctx.toast(m.text); }
  },
};
