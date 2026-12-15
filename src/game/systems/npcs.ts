// Networked NPCs (host: shared/room/npcs.ts). The ones in my snapshots get a pooled avatar, drawn ~130 ms
// in the past like remote players (far ones animate at 15 Hz). Hits puff, KOs show stars, deaths ragdoll
// and poof away after 8 s (no blood). Punching an ambient pedestrian promotes them (npc_promote); "panic"
// makes my local crowd run. combat.ts asks npcTarget() / punchNpc() when throwing a punch.

import type { Object3D } from "three";
import type { Anim, Look, ServerMsg } from "../../../shared/protocol";
import { rayCircle, wallSafePush } from "../../../shared/combat/weapons";
import type { NpcState } from "../../../shared/npc/sim";
import type { PromoteReason } from "../../../shared/room/npcs";
import { TRAFFIC_DELAY } from "../../../shared/room/traffic";
import { createAvatar, type Avatar } from "../../avatar/avatar";
import { createPuffs } from "../../npc/net/puffs";
import { createTrack, pushSample, sampleAt } from "../../npc/net/interp";
import type { PedInfo } from "../../world/townlife-peds";
import { oof, yelp } from "../../audio/voices";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import { TABLES } from "../../../shared/layout";
import { wantedStars } from "./wanted";
import type { System } from "../system";
import { soft } from "../../world/soft";

// Weak PCs draw fewer, closer people (each avatar is a handful of draw calls); the host sends up to 160 m.
const LOD_DIST = 45, LOD_STEP = 1 / 15, STALE_MS = 1500, POOF_MS = 8000, RENDER_DELAY = 130;
const HAT_IDS = ["cap", "beanie", "cowboy", "tophat", "none"] as const;

interface View { info: NpcState; track: Float64Array; av: Avatar | null; lastSnap: number; lastX: number; lastZ: number; acc: number; deadAt: number; anim: Anim | ""; y: number }

let ctx: GameCtx;
let puffs: ReturnType<typeof createPuffs>;
const views = new Map<string, View>();
/** A networked NPC's avatar, when one is drawn (host-driven acts: the held-up clerk filling the bag). */
export const npcAvatar = (id: string) => views.get(id)?.av ?? undefined;
/** The nearest networked NPC of a kind within r of (x, z) (shops: whoever is behind the till). */
export function npcNear(x: number, z: number, r: number, kind: string): { id: string; mood: string } | null {
  let best: { id: string; mood: string } | null = null, bd = r;
  for (const [id, v] of views) {
    const d = Math.hypot(v.lastX - x, v.lastZ - z);
    if (v.info.kind === kind && d < bd) { bd = d; best = { id, mood: v.info.mood }; }
  }
  return best;
}
const pool: Avatar[] = [];
let active = 0, maxAvatars = 26, drawR = 70;
let talkId: string | null = null;
function nearATable(x: number, z: number) { for (const t of TABLES) if (Math.hypot(t.x - x, t.z - z) < t.reach + 2) return true; return false; }

/** "Talk to <name>" when someone networked is right in front of me, else "". */
export function npcTalkLabel(): string { return talkId ? `Talk to ${views.get(talkId)?.info.name ?? "them"}` : ""; }
/** The networked person right in front of me (E range), or null (potions: offer them a bottle). */
export function npcTalkTarget(): { id: string; name: string; kind: string; x: number; z: number; seated: boolean } | null {
  const v = talkId ? views.get(talkId) : undefined;
  return v ? { id: talkId!, name: v.info.name, kind: v.info.kind, x: v.lastX, z: v.lastZ, seated: !!v.info.y } : null;
}
/** E on them: they stop, face you and answer (host: shared/room/life.ts). true = there was someone. */
export function talkNpc(): boolean {
  if (!talkId) return false;
  ctx.net.send({ t: "npc_talk", id: talkId });
  return true;
}
/** ROB1: the person I could rob from where I stand (x, z, facing fx, fz): someone knocked out within r (search their
 *  pockets), else someone on their feet I'm right behind (outside their view cone, dot < behind). */
export function npcToRob(x: number, z: number, fx: number, fz: number, r: number, behind: number): typeof robT | null {
  let bd = r, found = false;
  for (const [id, v] of views) {
    if (!v.av || v.info.mood === "dead") continue;
    const p = v.av.root.position, dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz), ko = v.info.mood === "ko";
    if (d > bd) continue;
    if (!ko && (!inFront(dx, dz, d, fx, fz) || (Math.sin(v.av.root.rotation.y) * -dx + Math.cos(v.av.root.rotation.y) * -dz) / (d || 1) >= behind)) continue;
    bd = d; found = true; robT.id = id; robT.name = v.info.name; robT.kind = v.info.kind; robT.ko = ko;
  }
  return found ? robT : null;
}
const robT = { id: "", name: "", kind: "", ko: false };
/** Z13: every NPC avatar in the scene (world.ts hides the ones inside the casino the camera can't see). */
export function eachNpcAvatar(f: (root: Object3D) => void) { for (const v of views.values()) if (v.av) f(v.av.root); }
/** A cop or soldier on their feet within r of (x, z): the host's street buyers won't buy then (shared COP_NEAR). */
export function copNear(x: number, z: number, r: number): boolean {
  for (const v of views.values()) if ((v.info.kind === "cop" || v.info.kind === "army") && v.info.mood !== "ko" && v.info.mood !== "dead" && Math.hypot(v.lastX - x, v.lastZ - z) < r) return true;
  return false;
}
/** A networked NPC's kind ("ped", "cop"...), if I have them. */
export const npcKind = (id: string) => views.get(id)?.info.kind;
const pos = { x: 0, z: 0, ry: 0 };
const ped: PedInfo = { x: 0, z: 0, ry: 0, shirt: 0, hat: 0 };

function acquire(v: View) {
  if (v.av || active >= maxAvatars) return;
  const pooled = pool.pop();
  const av = pooled ?? createAvatar(v.info.look, ctx.quality);
  if (pooled) av.setLook(v.info.look);
  if (v.info.mood === "ko") av.setKO(true);
  if (v.info.mood === "dead") av.ragdoll({ x: 0, y: 1, z: 0 });
  ctx.scene.add(av.root);
  v.av = av; v.anim = ""; active++;
}

function release(v: View) {
  if (!v.av) return;
  v.av.setKO(false);
  v.av.setHeld(null);
  v.av.getUp();
  v.av.setPotion?.(null); // pooled: the next person is sober
  ctx.scene.remove(v.av.root);
  pool.push(v.av);
  v.av = null; active--;
}

const ray = { id: "", t: 0 };
/** First networked NPC on a shot's line (2D, body radius 0.45) closer than maxT, or null. Shared object. */
export function npcOnRay(ox: number, oz: number, dx: number, dz: number, maxT: number): { id: string; t: number } | null {
  let best = maxT, found = false;
  for (const [id, v] of views) {
    if (!v.av || v.info.mood === "dead") continue;
    const p = v.av.root.position;
    const t = rayCircle(ox, oz, dx, dz, p.x, p.z, 0.45);
    if (t < 0 || t >= best) continue;
    best = t; ray.id = id; found = true;
  }
  ray.t = best;
  return found ? ray : null;
}

/** CO1 pings: the networked NPC nearest the camera's line (o + t*dir, dir unit) within maxD m: about 3 degrees, or
 *  0.8 m off the line up close; aimed at the chest. */
export function npcInSight(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxD: number): string | null {
  let best: string | null = null, bestOff = Infinity;
  for (const [id, v] of views) {
    if (!v.av || v.info.mood === "dead") continue;
    const p = v.av.root.position, x = p.x - ox, y = p.y + 1.1 - oy, z = p.z - oz, t = x * dx + y * dy + z * dz;
    if (t < 1 || t > maxD) continue;
    const off = Math.hypot(x - dx * t, y - dy * t, z - dz * t) / Math.max(0.8, t * 0.05);
    if (off < 1 && off < bestOff) { bestOff = off; best = id; }
  }
  return best;
}

export interface NpcTarget { id: string | null; local: number; d: number; dx: number; dz: number }
const tgt: NpcTarget = { id: null, local: -1, d: 0, dx: 0, dz: 0 };
const inFront = (dx: number, dz: number, d: number, fx: number, fz: number) => d <= 0.9 || (dx * fx + dz * fz) / d >= 0.2;

/** Closest punchable NPC in front of (x, z) facing (fx, fz): a networked one (id) or an ambient pedestrian (local). Shared object. */
export function npcTarget(x: number, z: number, fx: number, fz: number, range: number): NpcTarget | null {
  let best = Infinity;
  for (const [id, v] of views) {
    if (!v.av || v.info.mood === "ko" || v.info.mood === "dead") continue;
    const p = v.av.root.position, dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
    if (d > range || d >= best || !inFront(dx, dz, d, fx, fz)) continue;
    best = d; tgt.id = id; tgt.local = -1; tgt.d = d; tgt.dx = dx; tgt.dz = dz;
  }
  const i = ctx.world.townLife.peds.nearestPed(x, z, Math.min(range, best), ped);
  if (i >= 0) {
    const dx = ped.x - x, dz = ped.z - z, d = Math.hypot(dx, dz);
    if (inFront(dx, dz, d, fx, fz)) { best = d; tgt.id = null; tgt.local = i; tgt.d = d; tgt.dx = dx; tgt.dz = dz; }
  }
  return best <= range ? tgt : null;
}

/** Shove an ambient pedestrian from npcTarget() (a networked one is shoved by the act's target): promote, the host lands it. */
export function shoveNpc(t: NpcTarget) {
  if (!t.id && t.local >= 0) promote(t.local, "shove");
}

/** Punch a target from npcTarget(): networked through the scuffle rules; an ambient one gets promoted (the host lands the punch). */
export function punchNpc(t: NpcTarget) {
  if (t.id) ctx.net.send({ t: "punch", target: t.id });
  else promote(t.local, "punch");
}

/** My car is touching ambient pedestrians near (x, z): promote the nearest one it `touches` (reason "car": the host runs them over). */
export function bumpPed(x: number, z: number, reach: number, touches: (px: number, pz: number) => boolean): boolean {
  const i = ctx.world.townLife.peds.nearestPed(x, z, reach, ped);
  if (i < 0 || !touches(ped.x, ped.z)) return false;
  promote(i, "car");
  return true;
}

/** People standing within r of (x, z) as circles (networked NPCs on their feet, ambient walkers): you can't walk
 *  through them and the camera stops in front of them. */
export function peopleNear(x: number, z: number, r: number, add: (x: number, z: number, r: number) => void) {
  for (const v of views.values()) {
    if (!v.av || v.info.mood === "ko" || v.info.mood === "dead") continue;
    const p = v.av.root.position;
    if (Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) add(p.x, p.z, 0.4);
  }
  ctx.world.townLife.peds.near(x, z, r, (px, pz) => add(px, pz, 0.35));
}

/** Networked NPCs (alive) that `touches` says yes to: ids into `out`. For cars running people over. */
export function npcsTouching(touches: (x: number, z: number) => boolean, out: string[]): number {
  out.length = 0;
  for (const [id, v] of views) {
    if (!v.av || v.info.mood === "dead") continue;
    const p = v.av.root.position;
    if (touches(p.x, p.z)) out.push(id);
  }
  return out.length;
}

/** Make ambient pedestrian i (last found by npcTarget) a networked NPC, so every friend sees what happens to them. */
function promote(i: number, reason: PromoteReason) {
  const look: Look = { color: "#" + ped.shirt.toString(16).padStart(6, "0"), hat: HAT_IDS[i % HAT_IDS.length], outfit: "tee", accessory: "none" };
  ctx.net.send({ t: "npc_promote", local: i, x: ped.x, z: ped.z, ry: ped.ry, look, seed: i * 7919 + ped.hat, reason });
}

function onEvent(m: Extract<ServerMsg, { t: "npc" }>) {
  if (m.ev === "promoted") return ctx.world.townLife.peds.hidePed(m.local);
  const v = views.get(m.id);
  if (m.ev === "gone") { if (v) release(v); views.delete(m.id); return; }
  if (!v) return;
  const av = v.av, at = av?.root.position;
  switch (m.ev) {
    case "hit":
      v.info.hp = m.hp;
      if (m.by !== ctx.net.myId) ctx.avatarOf(m.by)?.punch();
      if (!av || !at) return;
      if (m.kind === "car") { // run over: thrown along the car's path, back up after a beat unless it put them down
        const imp = { x: m.dx * 6, y: 4 + Math.hypot(m.dx, m.dz) * 2, z: m.dz * 6 };
        av.ragdoll(imp, 0, wallSafePush(at.x, at.z, imp));
        setTimeout(() => { if (v.info.mood !== "ko" && v.info.mood !== "dead") av.getUp(); }, 1600);
        playSound("punch");
        return;
      }
      av.flinch(Math.atan2(-m.dx, -m.dz) - av.root.rotation.y);
      puffs.puff(at.x - m.dx * 0.3, 1.3, at.z - m.dz * 0.3, 0.25, 5);
      if (Math.hypot(at.x - ctx.me.x, at.z - ctx.me.z) < 14) { playSound("punch"); yelp(Math.hypot(at.x - ctx.me.x, at.z - ctx.me.z)); }
      return;
    case "ko":
      v.info.mood = "ko";
      av?.setKO(true);
      if (at && Math.hypot(at.x - ctx.me.x, at.z - ctx.me.z) < 14) { playSound("ko"); oof(Math.hypot(at.x - ctx.me.x, at.z - ctx.me.z)); }
      return;
    case "wake": v.info.mood = "flee"; v.anim = ""; av?.setKO(false); av?.getUp(); return;
    case "die":
      v.info.mood = "dead"; v.deadAt = performance.now();
      if (av && at) { const imp = { x: m.dx * 6, y: 5, z: m.dz * 6 }; av.ragdoll(imp, 0, wallSafePush(at.x, at.z, imp)); }
      if (at) puffs.puff(at.x, 1, at.z, 0.35, 6);
      return;
    case "say": av?.say(m.text); return;
    case "swing": av?.punch(); ctx.avatarOf(m.target)?.hit(); return;
  }
}

function onSnap(m: Extract<ServerMsg, { t: "snap" }>) {
  if (!m.npcs) return;
  for (const e of m.npcs) {
    let v = views.get(e.id);
    if (!v) {
      if (!e.full) continue;
      v = { info: e.full, track: createTrack(), av: null, lastSnap: 0, lastX: e.x, lastZ: e.z, acc: 0, deadAt: e.full.mood === "dead" ? performance.now() : 0, anim: "", y: 0 };
      views.set(e.id, v);
    } else if (e.full) v.info = e.full;
    pushSample(v.track, m.serverTime, e.x, e.z, e.ry);
    v.info.anim = e.anim;
    v.y = e.y ?? 0;
    v.lastSnap = m.serverTime;
  }
}

export const npcsSystem: System = {
  name: "npcs",
  init(c) {
    ctx = c;
    puffs = createPuffs(c.scene);
    if (c.quality === "high") { maxAvatars = 40; drawR = 95; }
    if (soft.on) { maxAvatars = 8; drawR = 40; } // software tier: at most 8 people drawn, within 40 m
  },
  update(dt, now) {
    puffs.update(dt);
    if (!ctx.net) return;
    const st = ctx.net.serverNow(), renderTime = st - RENDER_DELAY, me = ctx.me;
    ctx.world.townLife.traffic.renderAt = st - TRAFFIC_DELAY; // traffic samples are host steps: they need a deeper buffer
    const fx = Math.sin(me.ry), fz = Math.cos(me.ry);
    // Nobody to chat to while you're knocked out, tased or carried; the police don't chat while they're after you;
    // and next to a table, the seat beats the waiters and gamblers walking past (Q5 #6, #7).
    let talkD = ctx.knockedOut() || ctx.carriedBy() ? 0 : 2.6;
    const atTable = nearATable(me.x, me.z), wanted = wantedStars() > 0;
    talkId = null;
    for (const [id, v] of views) {
      if (st - v.lastSnap > STALE_MS) { release(v); continue; } // out of my view
      if (v.deadAt && now - v.deadAt > POOF_MS) {
        if (v.av) { const p = v.av.root.position; puffs.puff(p.x, 0.6, p.z, 0.6, 10); release(v); }
        continue; // poofed; the host sends "gone" a little later
      }
      v.acc += dt;
      sampleAt(v.track, renderTime, pos);
      const d = Math.hypot(pos.x - me.x, pos.z - me.z);
      if (d > drawR) { release(v); continue; } // beyond the fog: no avatar
      acquire(v);
      const av = v.av;
      if (!av) continue;
      const mood = v.info.mood;
      if (d < talkD && mood !== "ko" && mood !== "dead" && mood !== "fight" && !atTable && !(wanted && (v.info.kind === "cop" || v.info.kind === "army")) && !ctx.myCarId() && inFront(pos.x - me.x, pos.z - me.z, d, fx, fz)) { talkD = d; talkId = id; }
      if (d > LOD_DIST && v.acc < LOD_STEP) continue;
      const speed = Math.hypot(pos.x - v.lastX, pos.z - v.lastZ) / Math.max(v.acc, 0.001);
      v.lastX = pos.x; v.lastZ = pos.z;
      if (mood !== "ko" && mood !== "dead" && v.info.anim !== v.anim) {
        v.anim = v.info.anim;
        av.setAnim(v.info.anim);
        if (v.anim === "run") v.info.held = undefined; // a scared waiter drops the drink for good (held only comes with the first full state, Z10)
        av.setHeld(v.anim === "aimPistol" ? "pistol" : v.anim === "phone" ? "phone" : v.info.held ?? null); // drawn gun / phone out / a waiter's drink
      }
      // A body stays where it fell (placed once if it was already down when it came into view).
      if (mood !== "dead" || !v.anim) { av.root.position.set(pos.x, v.y, pos.z); av.root.rotation.y = pos.ry; if (mood === "dead") v.anim = "dead"; }
      av.update(v.acc, speed);
      v.acc = 0;
    }
  },
  onMessage(m) {
    if (m.t === "snap") { onSnap(m); if (m.traffic) ctx.world.townLife.traffic.sync(m.serverTime, m.traffic, m.tinfo, m.ttime); }
    else if (m.t === "traffic") ctx.world.townLife.traffic.honk(m.id);
    else if (m.t === "npc") onEvent(m);
    else if (m.t === "panic") { ctx.world.townLife.peds.panic(m.x, m.z, m.r); ctx.world.townLife.traffic.panic(m.x, m.z, m.r); }
    else if (m.t === "welcome") { for (const v of views.values()) release(v); views.clear(); } // fresh host: start over
  },
};
