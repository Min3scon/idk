// CO1: the crew, client side (host rules in shared/room/crew.ts). Z / middle mouse pings what's under the crosshair
// ("Cop!", "Customer", a car, a shop, "Here") on everyone's screen and minimap; B opens the emote wheel (body emotes
// everyone sees, a high five, quick lines); a crew bonus / lookout cut pops when you earn with a crewmate close by;
// E helps a knocked-out or tased crewmate up; a late joiner gets a catch-up card.

import { Vector3 } from "three";
import { BODY_EMOTES, type EmoteId, type ServerMsg } from "../../../shared/protocol";
import { PING_LIFE_MS, HELP_R, type PingKind } from "../../../shared/room/crew";
import { placeAt } from "../../../shared/town";
import { groundY } from "../../../shared/terrain";
import { formatMoney } from "../../hud/format";
import { mapMarks } from "../../hud/hud";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { crewDown } from "./combat";
import { interactHooks } from "./interact";
import { npcAvatar, npcInSight, npcKind } from "./npcs";
import { lateRecapCard, recapHooks } from "./story";
import "./crew.css";

let ctx: GameCtx;
const COLOR: Record<PingKind, string> = { here: "#f2b632", go: "#3fd07a", cop: "#4f7dff", person: "#ff8a3d", car: "#2bb3a3", shop: "#c77dff", danger: "#ff3d7f", loot: "#ffe25c" };
const WORD: Record<PingKind, string> = { here: "Here", go: "Go here", cop: "Cop!", person: "Target", car: "Car", shop: "Shop", danger: "Danger!", loot: "Loot" };

interface Mark { id: string; by: string; x: number; z: number; target?: string; until: number; el: HTMLElement; dist: HTMLElement; map: { x: number; z: number; color: string } }
const marks: Mark[] = [];
let layer: HTMLElement | null = null;
const _v = new Vector3(), _d = new Vector3();
/** Screen x, y of the labels drawn so far this frame (reused): pings on one spot stack instead of overlapping. */
const placed: number[] = [];

// ---------------------------------------------------------------- pings

/** What the crosshair is on: an NPC (cop / customer / anyone), a car, a shop's lot, else the ground. */
function aimPing(): { x: number; z: number; kind: PingKind; label: string; target?: string } | null {
  const cam = ctx.camera;
  cam.getWorldDirection(_d);
  const o = cam.position, flat = Math.hypot(_d.x, _d.z) || 1, fx = _d.x / flat, fz = _d.z / flat;
  // the ground under the crosshair (flat city: the height at my feet), 6..150 m out
  const gy = groundY(ctx.me.x, ctx.me.z);
  let t = _d.y < -0.02 ? (o.y - gy) / -_d.y : 150 / flat;
  t = Math.min(t, 150 / flat);
  let dist = Math.max(6, t * flat);
  const hit = npcInSight(o.x, o.y, o.z, _d.x, _d.y, _d.z, Math.min(90, dist / flat + 25)); // just past the ground spot still counts
  if (hit) {
    const kind = npcKind(hit), av = npcAvatar(hit), p = av?.root.position;
    if (p) {
      const cop = kind === "cop" || kind === "army";
      return { x: p.x, z: p.z, kind: cop ? "cop" : "person", label: cop ? "Cop!" : kind === "customer" ? "Customer" : "Target", target: hit };
    }
  }
  // crew / world cars on the line
  let car: { id: string; x: number; z: number } | null = null;
  for (const c of ctx.net.state.cars) {
    const dx = c.x - o.x, dz = c.z - o.z, along = dx * fx + dz * fz;
    if (along < 0 || along > dist + 3) continue;
    if (Math.abs(dx * fz - dz * fx) < 1.6) { dist = along; car = c; }
  }
  if (car) return { x: car.x, z: car.z, kind: "car", label: car.id === "rv" ? "Rover" : "Car", target: `car:${car.id}` };
  const x = o.x + fx * dist, z = o.z + fz * dist, place = placeAt(x, z);
  if (place && place.kind !== "house") return { x: place.door.x, z: place.door.z, kind: "shop", label: place.name.slice(0, 24) };
  return { x, z, kind: "here", label: "Here" };
}

function ping() {
  const p = aimPing();
  if (!p) return;
  ctx.net.send({ t: "mark", x: p.x, z: p.z, kind: p.kind, label: p.label, ...(p.target ? { target: p.target } : {}) });
}

function addMark(m: Extract<ServerMsg, { t: "mark" }>) {
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "crew-marks";
    document.body.append(layer);
  }
  // one live ping per player: a new one replaces the old
  const old = marks.findIndex((k) => k.by === m.id);
  if (old >= 0) dropMark(old);
  const who = m.id === ctx.net.myId ? "You" : ctx.net.state.players.find((q) => q.id === m.id)?.name ?? "Crew";
  const el = document.createElement("div");
  el.className = `crew-mark k-${m.kind}`;
  el.style.setProperty("--c", COLOR[m.kind]);
  el.innerHTML = `<b></b><span></span><small></small><i></i>`;
  (el.children[0] as HTMLElement).textContent = m.label ?? WORD[m.kind];
  (el.children[1] as HTMLElement).textContent = who;
  layer.append(el);
  const map = { x: m.x, z: m.z, color: COLOR[m.kind] };
  mapMarks.push(map);
  marks.push({ id: `${m.id}:${performance.now()}`, by: m.id, x: m.x, z: m.z, target: m.target, until: performance.now() + PING_LIFE_MS, el, dist: el.children[2] as HTMLElement, map });
  playSound(m.kind === "cop" || m.kind === "danger" ? "alarm" : "tick");
  if (m.id !== ctx.net.myId) ctx.avatarOf(m.id)?.emote("👉");
}

function dropMark(i: number) {
  const m = marks[i];
  m.el.remove();
  const k = mapMarks.indexOf(m.map);
  if (k >= 0) mapMarks.splice(k, 1);
  marks.splice(i, 1);
}

function drawMarks(now: number) {
  if (!marks.length) return;
  const w = innerWidth, h = innerHeight, cam = ctx.camera;
  let np = 0;
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i];
    if (now > m.until) { dropMark(i); continue; }
    // follow the pinged NPC / car while it's drawn
    const av = m.target && !m.target.startsWith("car:") ? npcAvatar(m.target) : undefined;
    const car = m.target?.startsWith("car:") ? ctx.world.vehicles.carObject(m.target.slice(4)) : undefined;
    const at = av?.root.position ?? car?.position;
    if (at) { m.x = at.x; m.z = at.z; m.map.x = at.x; m.map.z = at.z; }
    _v.set(m.x, (at ? at.y : groundY(m.x, m.z)) + 2.3, m.z).project(cam);
    let sx = (_v.x * 0.5 + 0.5) * w, sy = (-_v.y * 0.5 + 0.5) * h;
    const behind = _v.z > 1;
    if (behind) { sx = w - sx; sy = h - 40; }
    const edge = behind || sx < 30 || sx > w - 30 || sy < 60 || sy > h - 40;
    sx = Math.min(w - 30, Math.max(30, sx));
    sy = Math.min(h - 40, Math.max(60, sy));
    // a label already drawn here: this one goes on top of it, pin and distance dropped (8 pings on one spot, Z10)
    let stacked = false;
    const sy0 = sy;
    for (let j = 0; j < np; j += 2) if (Math.abs(placed[j] - sx) < 100 && Math.abs(placed[j + 1] - sy) < 38) {
      sy = placed[j + 1] - 38; stacked = true; j = -2;
      if (sy < 40) { sx += 104; sy = sy0; } // up to the top of the screen: a new column beside it
    }
    placed[np++] = sx; placed[np++] = sy;
    m.el.classList.toggle("stack", stacked);
    m.el.style.transform = `translate(${sx.toFixed(0)}px, ${sy.toFixed(0)}px)`;
    m.el.classList.toggle("edge", edge);
    m.el.classList.toggle("fade", m.until - now < 1200);
    const d = Math.round(Math.hypot(m.x - ctx.me.x, m.z - ctx.me.z));
    if (m.dist.dataset.d !== String(d)) { m.dist.dataset.d = String(d); m.dist.textContent = `${d} m`; }
  }
}

// ---------------------------------------------------------------- emote wheel (B)

const LINES = ["Follow me!", "Wait up!", "Get in!", "Cops! Split up!", "Nice one!", "Help!"];
const WHEEL: { id: EmoteId; label: string }[] = [
  { id: "wave", label: "Wave" }, { id: "cheer", label: "Cheer" }, { id: "laugh", label: "Laugh" }, { id: "point", label: "Point" },
  { id: "dance1", label: "Noodle Arms" }, { id: "thumbsUp", label: "Thumbs Up" }, { id: "facepalm", label: "Facepalm" }, { id: "makeItRain", label: "Make It Rain" },
];
let wheel: HTMLElement | null = null;

/** My avatar strikes a body emote and everyone sees it (phone selfies use this too). */
export function crewPose(id: EmoteId) {
  if (!ctx?.net) return;
  ctx.myAvatar.playEmote(id);
  ctx.reactUntil = performance.now() + (BODY_EMOTES.find((e) => e.id === id)?.loop ? 6000 : 2500);
  ctx.net.send({ t: "pose", pose: id });
}

function closeWheel() {
  if (!wheel?.classList.contains("on")) return;
  wheel.classList.remove("on");
  ctx.modalOpen = false;
}

function openWheel() {
  if (!wheel) {
    wheel = document.createElement("div");
    wheel.className = "crew-wheel";
    const ring = document.createElement("div");
    ring.className = "crew-ring";
    type Slot = { label: string; cls: string; go(): void };
    const outer: Slot[] = [
      { label: "High five!", cls: "hi", go: () => ctx.net.send({ t: "high_five" }) },
      ...WHEEL.map((e) => ({ label: e.label, cls: "em", go: () => crewPose(e.id) })),
    ];
    const inner: Slot[] = LINES.map((l) => ({ label: `"${l}"`, cls: "say", go: () => ctx.net.send({ t: "chat", text: l }) }));
    // emotes round the rim, quick lines on an inner ring (one ring of 15 overlapped)
    for (const [slots, r] of [[outer, 41], [inner, 21]] as const) slots.forEach((it, i) => {
      const a = (i / slots.length) * Math.PI * 2 - Math.PI / 2, b = document.createElement("button");
      b.className = `crew-slot ${it.cls}`;
      b.textContent = it.label;
      b.style.left = `${(50 + Math.cos(a) * r).toFixed(1)}%`;
      b.style.top = `${(50 + Math.sin(a) * r).toFixed(1)}%`;
      b.onclick = () => { it.go(); playSound("click"); closeWheel(); };
      ring.append(b);
    });
    const hint = document.createElement("div");
    hint.className = "crew-mid";
    hint.innerHTML = "<small><kbd>B</kbd> close<br><kbd>Z</kbd> ping</small>";
    ring.append(hint);
    wheel.append(ring);
    wheel.onclick = (e) => { if (e.target === wheel) closeWheel(); };
    document.body.append(wheel);
  }
  wheel.classList.add("on");
  ctx.modalOpen = true;
  ctx.input.releaseMouse();
}

// ---------------------------------------------------------------- help up, catch-up card

let helpId: string | null = null;
/** The connection whose welcome we last took in (story.ts keeps the same). */
let welcomedOn: unknown = null;
function updateHelp() {
  helpId = null;
  const c = ctx, now = c.net.serverNow();
  if (c.mode !== "onFoot" || c.knockedOut() || c.modalOpen || interactHooks.first) return;
  for (const [id, r] of c.remotes) {
    if (r.koUntil <= now || crewDown(id)) continue;
    const p = r.avatar.root.position;
    if (Math.hypot(p.x - c.me.x, p.z - c.me.z) > HELP_R - 0.2) continue;
    helpId = id;
    const name = c.net.state.players.find((q) => q.id === id)?.name ?? "them";
    interactHooks.first = { label: `Help ${name} up`, use: () => c.net.send({ t: "help_up", target: id }) };
    return;
  }
}

/** Who's here and the money, from the room as it is now ([] alone or not playing). */
function catchUpLines(): string[] {
  const st = ctx.net?.state;
  if (st?.phase !== "playing") return [];
  const crew = st.players.filter((p) => p.connected && p.id !== ctx.net.myId);
  if (!crew.length) return [];
  // "right here" from where everyone is drawn now: a rider put back in the van has a stale spot in the welcome
  const here = (id: string) => { const p = ctx.avatarOf(id)?.root.position; return !!p && Math.hypot(p.x - ctx.me.x, p.z - ctx.me.z) < 30; };
  return [`With ${crew.map((p) => `${p.name}${here(p.id) ? " (right here)" : ""}`).join(", ")}`, `Crew bank ${formatMoney(st.crewBank)} · Sal wants ${formatMoney(st.debt)}`];
}

function catchUp() {
  if (lateRecapCard()) return; // the story's recap card carries these lines
  const lines = catchUpLines();
  if (!lines.length) return;
  const el = document.createElement("div");
  el.className = "crew-card";
  el.innerHTML = `<h3>You're in the crew!</h3><p class="who"></p><p class="money"></p><p class="tips"><kbd>Z</kbd> ping &nbsp; <kbd>B</kbd> emotes &nbsp; work near a crewmate for a <b>crew bonus</b></p>`;
  (el.querySelector(".who") as HTMLElement).textContent = lines[0];
  (el.querySelector(".money") as HTMLElement).textContent = lines[1];
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add("on"));
  setTimeout(() => { el.classList.remove("on"); setTimeout(() => el.remove(), 600); }, 9000);
}

// ---------------------------------------------------------------- messages

function onMessage(m: ServerMsg) {
  if (!ctx?.net) return;
  const name = (id: string) => (id === ctx.net.myId ? "You" : ctx.net.state.players.find((q) => q.id === id)?.name ?? "Crew");
  switch (m.t) {
    case "welcome":
      while (marks.length) dropMark(0);
      // After the first snapshots (and a ride back into the van). Only on this connection's first welcome: a second one
      // is a host move or reconnect, and the crew was here all along (Z15).
      if (m.serverTime && welcomedOn !== ctx.net) setTimeout(catchUp, 1200);
      welcomedOn = ctx.net;
      return;
    case "mark": return addMark(m);
    case "pose":
      if (m.id !== ctx.net.myId) ctx.avatarOf(m.id)?.playEmote(m.pose);
      return;
    case "high_five": {
      const a = ctx.avatarOf(m.a) ?? npcAvatar(m.a); // CAS2: an NPC gambler can high-five you
      if (!m.b) { // a raised hand waiting for a slap
        if (m.a !== ctx.net.myId) a?.playEmote("wave");
        else { ctx.myAvatar.playEmote("wave"); ctx.reactUntil = performance.now() + 2500; }
        a?.emote("✋");
        return;
      }
      const b = ctx.avatarOf(m.b) ?? (m.b ? npcAvatar(m.b) : undefined);
      for (const [av, id] of [[a, m.a], [b, m.b]] as const) {
        if (!av) continue;
        av.playEmote("cheer");
        av.emote("🙌");
        if (id === ctx.net.myId) ctx.reactUntil = performance.now() + 2500;
      }
      if (a && b) { a.glance(b.root.position.x, b.root.position.z, 1.5); b.glance(a.root.position.x, a.root.position.z, 1.5); }
      if (m.a === ctx.net.myId || m.b === ctx.net.myId) playSound("win");
      return;
    }
    case "crew_bonus":
      playSound("coin");
      ctx.toast(m.role === "crew" ? `+${formatMoney(m.cash)} crew bonus (with ${m.with})` : `+${formatMoney(m.cash)} lookout cut (${m.with}'s job)`);
      return;
    case "helped_up":
      ctx.avatarOf(m.by)?.emote("🤝");
      // everyone gets a line: the helper a confirmation, the crew a feed line (Q6 R5: only the one helped did)
      ctx.toast(m.id === ctx.net.myId ? `${name(m.by)} helped you up!` : m.by === ctx.net.myId ? `You helped ${name(m.id)} up` : `${name(m.by)} helped ${name(m.id)} up`);
      return;
  }
}

export const crewSystem: System = {
  name: "crew",
  init(c) {
    ctx = c;
    recapHooks.lines = () => { const l = catchUpLines(); return l.length ? [...l, "Z ping · B emotes"] : l; };
    addEventListener("keydown", (e) => {
      if (wheel?.classList.contains("on") && (e.code === "Escape" || e.code === "KeyB")) { e.stopImmediatePropagation(); closeWheel(); }
    }, true);
  },
  update(_dt, now) {
    const c = ctx;
    if (!c.net) return;
    if (c.input.pressed("ping") && !c.modalOpen && !c.talking && !c.challenge) ping();
    if (c.input.pressed("emoteWheel") && !c.modalOpen && !c.talking && !c.challenge && !c.myCarId() && !c.knockedOut()) openWheel();
    updateHelp();
    drawMarks(now);
    // A crewmate right by the lens had a name tag filling the screen (crowding round): fade it under 4.5 m. Measured
    // to the tag, not the feet: from a camera 2.8 m up, feet 4.4 m away put a tag 3.4 m from the lens at full opacity
    // (Q4 R6). Its size on screen is capped too (players.ts screenClamp).
    const cp = c.camera.position;
    for (const r of c.remotes.values()) {
      const at = r.avatar.root.position, d = Math.hypot(at.x - cp.x, at.y + r.plate.sprite.position.y - cp.y, at.z - cp.z), m = r.plate.sprite.material;
      const o = Math.min(1, Math.max(0, (d - 2.5) / 2));
      if (m.opacity !== o) m.opacity = o;
    }
  },
  onMessage,
};
