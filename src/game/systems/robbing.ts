// Street robbing, client side (ticket ROB1; host rules in shared/room/robbing.ts). Hold C to sneak (tiptoe, slow);
// right behind someone E pickpockets them: a bar with one green zone per thing in their pockets and an arrow sweeping
// across it; Space / E / click stops it (green takes that item, red and they notice), moving walks away. Aiming a
// weapon at a passer-by mugs them. E on someone knocked out searches their pockets. Everyone sees the results: the
// thief's crouch and grab, hands up, the wallet or the pockets spilling onto the ground, speech bubbles.

import { ITEMS } from "../../../shared/items";
import { BEHIND_DOT, MUG_R, PINCH_R, ROUND_MS, sweep, type Loot } from "../../../shared/robbing";
import type { ServerMsg } from "../../../shared/protocol";
import { inv } from "../../hud/inventory";
import { ITEM_ICON, svgIcon } from "../../hud/icons";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { interactHooks } from "./interact";
import { npcAvatar, npcKind, npcOnRay, npcToRob } from "./npcs";
import { roverAboard } from "./rover";
import "./robbing.css";

/** Sneaking walks at this share of your speed. */
export const SNEAK_SPEED = 0.45;
const BAR_W = 420;

let ctx: GameCtx;
let round: { npc: string; t0: number; loot: Loot[]; zones: [number, number][] } | null = null;
let el: HTMLElement | null = null;
let arrow: HTMLElement | null = null;
let mugAt = 0;
const label = (l: Loot) => (l.id === "cash" ? `$${l.n}` : ITEMS[l.id].name + (l.n > 1 ? ` x${l.n}` : ""));
const avatar = (id: string) => (id === ctx.net.myId ? ctx.myAvatar : ctx.avatarOf(id));

/** Tiptoeing: the sneak key held on foot (not aiming), or in the middle of a pinch. */
export function sneaking(): boolean {
  if (!ctx?.net || ctx.mode !== "onFoot" || ctx.combat.aim || ctx.knockedOut()) return false;
  return !!round || ctx.input.down("sneak");
}

function heldWeapon(): boolean {
  const s = inv.state.slots[inv.state.selected];
  return !!s && ITEMS[s.id].kind === "weapon";
}

// ---------------------------------------------------------------- the minigame bar

function open(m: Extract<ServerMsg, { t: "rob"; ev: "round" }>) {
  round = { npc: m.npc, t0: performance.now(), loot: m.loot, zones: m.zones };
  ctx.modalOpen = true;
  if (!el) {
    el = document.createElement("div");
    el.className = "rob-pinch";
    document.body.append(el);
  }
  el.innerHTML = `<div class="rob-items"></div><div class="rob-bar"><i class="rob-arrow"></i></div><div class="rob-hint"><kbd>Space</kbd> grab &nbsp; <kbd>W</kbd> walk away</div>`;
  const items = el.firstElementChild as HTMLElement, bar = items.nextElementSibling as HTMLElement;
  m.zones.forEach(([c, w], i) => {
    const z = document.createElement("b");
    z.className = "rob-zone" + (m.loot[i].r ? ` r${m.loot[i].r}` : "");
    z.style.left = `${(c - w / 2) * BAR_W}px`;
    z.style.width = `${w * BAR_W}px`;
    bar.append(z);
    const it = document.createElement("span");
    it.className = "rob-item";
    it.style.left = `${c * BAR_W}px`;
    it.style.width = `${BAR_W / m.zones.length - 6}px`;
    const l = m.loot[i], path = l.id === "cash" ? null : ITEM_ICON[ITEMS[l.id].icon];
    if (path) it.append(svgIcon(path, "rob-ico"));
    it.append(label(l));
    items.append(it);
  });
  arrow = bar.querySelector(".rob-arrow");
  el.classList.remove("hit", "miss");
  el.classList.add("on");
}

function close(how?: "hit" | "miss") {
  round = null;
  arrow = null;
  if (ctx.modalOpen) ctx.modalOpen = false;
  if (!el) return;
  if (how) el.classList.add(how);
  const e = el;
  setTimeout(() => { if (!round) e.classList.remove("on"); }, how ? 450 : 0);
}

function grab() {
  if (!round) return;
  ctx.net.send({ t: "rob_grab", ms: Math.round(performance.now() - round.t0) });
}

function walkAway() {
  if (!round) return;
  ctx.net.send({ t: "rob_quit" });
  close();
}

function onKey(e: KeyboardEvent) {
  if (!round || e.repeat) return;
  if (e.code === "Space" || e.code === "KeyE" || e.code === "Enter") { e.preventDefault(); grab(); }
  else if (["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Escape"].includes(e.code)) walkAway();
}

// ---------------------------------------------------------------- what everyone sees

function onRob(m: Extract<ServerMsg, { t: "rob" }>) {
  const mine = m.by === ctx.net.myId, thief = avatar(m.by), npc = npcAvatar(m.npc);
  switch (m.ev) {
    case "round": if (mine) open(m); return;
    case "end": if (mine) close(); return;
    case "pinched":
      thief?.playAct("take");
      if (mine) {
        playSound("coin");
        ctx.toast(`Pinched ${label(m.loot)}`);
        el?.classList.add("hit");
        setTimeout(() => el?.classList.remove("hit"), 250);
      } else thief?.say(`*yoink* ${label(m.loot)}`);
      return;
    case "caught":
      thief?.say(m.outcome === "spotted" ? "Uh oh..." : "Whoops!");
      if (!mine) return;
      close("miss");
      playSound("trombone");
      ctx.juice.shake(0.12, 0.2);
      ctx.toast(m.outcome === "call" ? "They felt it! They're phoning the police - stop them or run!" : m.outcome === "fight" ? "They felt it - and they want a slap fight!" : m.outcome === "spotted" ? "Someone saw you! They're calling the police!" : "They felt it! Walk away...");
      return;
    case "mug":
      if (!mine) thief?.say("Hands up! Wallet!");
      if (mine && m.reply !== "comply") ctx.toast(m.reply === "draw" ? "They're armed! Run!" : m.reply === "fight" ? "They're fighting back!" : m.reply === "scream" ? "They're screaming for the police!" : "They legged it!");
      return;
    case "mugged":
      npc?.playAct("give");
      thief?.playAct("take");
      if (mine) { playSound("bigwin"); ctx.toast(`They threw down $${m.cash}. Grab it and go!`); }
      return;
    case "searched":
      thief?.playAct("rummage");
      if (mine) { playSound("coin"); ctx.toast(m.cash || m.items ? `Their pockets spill out${m.cash ? `: $${m.cash}` : ""}${m.items ? ` and ${m.items} thing${m.items > 1 ? "s" : ""}` : ""}. Grab it!` : "Nothing in there."); }
      return;
  }
}

// ---------------------------------------------------------------- each frame: prompts, the arrow, mugging

function update(now: number) {
  if (round && arrow) {
    const ms = now - round.t0;
    arrow.style.transform = `translateX(${(sweep(ms) * BAR_W).toFixed(1)}px)`;
    if (ms > ROUND_MS + 500 || ctx.knockedOut() || ctx.myCarId()) walkAway();
  }
  if (round || ctx.mode !== "onFoot" || ctx.knockedOut() || ctx.talking || roverAboard()) return;
  const me = ctx.me;
  // Aiming a weapon at a passer-by: a mugging (the host decides how they take it).
  if (ctx.combat.aim && heldWeapon() && now > mugAt) {
    const t = npcOnRay(me.x, me.z, Math.sin(me.ry), Math.cos(me.ry), MUG_R);
    const k = t && npcKind(t.id);
    if (t && (k === "ped" || k === "customer")) { mugAt = now + 500; ctx.net.send({ t: "rob_mug", npc: t.id }); }
  }
  if (interactHooks.first || ctx.modalOpen) return;
  const t = npcToRob(me.x, me.z, Math.sin(me.ry), Math.cos(me.ry), sneaking() ? PINCH_R : 2, BEHIND_DOT);
  if (!t) return;
  const id = t.id;
  if (t.ko && t.kind !== "cop") interactHooks.first = { label: `Search ${t.name}'s pockets`, use: () => ctx.net.send({ t: "rob_search", npc: id }) };
  else if (!t.ko && sneaking() && (t.kind === "ped" || t.kind === "customer" || t.kind === "cop")) interactHooks.first = { label: `Pickpocket ${t.name}`, use: () => ctx.net.send({ t: "rob_pinch", npc: id }) };
}

export const robbingSystem: System = {
  name: "robbing",
  init(c) {
    ctx = c;
    addEventListener("keydown", onKey);
    addEventListener("mousedown", () => { if (round) grab(); });
  },
  update(_dt, now) { if (ctx.net) update(now); },
  onMessage(m) {
    if (m.t === "rob") onRob(m);
    else if (m.t === "welcome" && round) close();
  },
};
