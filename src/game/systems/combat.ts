// Combat-lite: punching (attack while unarmed), picking people up and throwing them (grab), KO, wriggling free.

import { GRAB_RANGE, PUNCH_COOLDOWN_MS, PUNCH_RANGE, type ServerMsg } from "../../../shared/protocol";
import type { Action } from "../../input";
import { npcLine, type NpcGag } from "../../npc/reactions";
import { playSound } from "../../ui/sounds";
import { npcTarget, punchNpc } from "./npcs";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let lastPunch = 0;
let lastStruggle = 0;
let koOverlay: HTMLDivElement;
const npcKo = new Map<string, number>(); // npc id -> server time it wakes
/** Holding any of these while carried wriggles you free. */
const STRUGGLE: Action[] = ["jump", "moveForward", "moveBack", "moveLeft", "moveRight"];
const isNpc = (id: string) => id.startsWith("npc:");
const npcOf = (target: string) => ctx.world.props.npcs.find((n) => `npc:${n.id}` === target);

/** Whether someone is carrying this NPC. */
export function npcHeld(id: string): boolean {
  const key = `npc:${id}`;
  for (const v of ctx.carries.values()) if (v === key) return true;
  return false;
}

function npcSay(target: string, gag: NpcGag) {
  const n = npcOf(target);
  const line = n && npcLine(n.id, gag);
  if (n && line) n.say(line);
}

/** Closest NPC in reach that isn't being held (and optionally isn't knocked out). */
function nearNpc(range: number, awakeOnly: boolean) {
  const me = ctx.me;
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const n of ctx.world.props.npcs) {
    if (npcHeld(n.id) || (awakeOnly && (npcKo.get(n.id) ?? 0) > ctx.net.serverNow())) continue;
    const dx = n.x - me.x, dz = n.z - me.z, d = Math.hypot(dx, dz);
    if (d <= range && (!best || d < best.d)) best = { id: `npc:${n.id}`, d, dx, dz };
  }
  return best;
}

function throwPunch() {
  const { net, me } = ctx;
  if (!net || ctx.knockedOut() || ctx.challenge || ctx.mySeat() || ctx.panelTable || ctx.modalOpen || ctx.talking || ctx.closeBoard) return;
  const now = performance.now();
  if (now - lastPunch < PUNCH_COOLDOWN_MS) return;
  lastPunch = now;
  // Pick the closest awake player in front of you (generous cone), and turn to face them.
  const fx = Math.sin(me.ry), fz = Math.cos(me.ry);
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const [id, r] of ctx.remotes) {
    if (r.koUntil > 0) continue;
    const dx = r.avatar.root.position.x - me.x, dz = r.avatar.root.position.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d > PUNCH_RANGE + 0.2 || d < 0.01) continue;
    if ((dx * fx + dz * fz) / d < 0.2 && d > 0.9) continue;
    if (!best || d < best.d) best = { id, d, dx, dz };
  }
  const npc = nearNpc(PUNCH_RANGE + 0.3, true);
  if (npc && (!best || npc.d < best.d)) best = npc;
  const town = npcTarget(me.x, me.z, fx, fz, PUNCH_RANGE + 0.3); // networked NPCs and ambient pedestrians
  if (town && (!best || town.d < best.d)) {
    ctx.myAvatar.punch();
    me.ry = Math.atan2(town.dx, town.dz);
    return punchNpc(town);
  }
  ctx.myAvatar.punch();
  if (!best) return playSound("whoosh");
  me.ry = Math.atan2(best.dx, best.dz);
  net.send({ t: "punch", target: best.id });
}

function grabOrThrow() {
  const { net, me } = ctx;
  if (!net || ctx.knockedOut() || ctx.challenge || ctx.mySeat() || ctx.panelTable || ctx.modalOpen || ctx.talking || ctx.closeBoard || ctx.carriedBy()) return;
  if (ctx.carries.has(net.myId)) {
    net.send({ t: "grab" }); // throw
    return;
  }
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const [id, r] of ctx.remotes) {
    if (ctx.carriedBy(id) || ctx.carries.has(id)) continue;
    const dx = r.avatar.root.position.x - me.x, dz = r.avatar.root.position.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d <= GRAB_RANGE + 0.2 && (!best || d < best.d)) best = { id, d, dx, dz };
  }
  const npc = nearNpc(GRAB_RANGE + 0.3, false);
  if (npc && (!best || npc.d < best.d)) best = npc;
  if (!best) return ctx.toast("Nobody close enough to pick up.");
  me.ry = Math.atan2(best.dx, best.dz);
  net.send({ t: "grab", target: best.id });
}

function struggle() {
  const now = performance.now();
  if (now - lastStruggle < 130) return;
  lastStruggle = now;
  ctx.net.send({ t: "struggle" });
  ctx.myAvatar.hit();
}

function onGrab(m: Extract<ServerMsg, { t: "grab" }>) {
  const { net, carries } = ctx;
  carries.set(m.by, m.target);
  ctx.avatarOf(m.by)?.setCarrying?.(true);
  playSound("whoosh");
  if (isNpc(m.target)) {
    ctx.world.props.physics.setHeld(m.target.slice(4), true);
    npcKo.delete(m.target.slice(4));
    npcSay(m.target, "grab");
    if (m.by === net.myId) ctx.toast("Press G to throw them.");
    return;
  }
  ctx.avatarOf(m.target)?.setCarried?.(true);
  if (m.target === net.myId) {
    if (ctx.panelClose) ctx.panelClose();
    if (ctx.talking) ctx.talking.close();
    ctx.toast("You've been picked up! Mash SPACE or WASD to wriggle free.");
  } else if (m.by === net.myId) ctx.toast("Press G to throw them.");
}

function onRelease(m: Extract<ServerMsg, { t: "release" }>) {
  const { net, me, carries } = ctx;
  for (const [c, v] of carries) if (v === m.target) { carries.delete(c); ctx.avatarOf(c)?.setCarrying?.(false); }
  if (isNpc(m.target)) {
    ctx.world.props.physics.drop(m.target.slice(4), m.x, m.z, m.thrown);
    if (m.thrown) playSound("flop");
    npcSay(m.target, m.thrown ? "thrown" : "dropped");
    return;
  }
  const a = ctx.avatarOf(m.target);
  a?.setCarried?.(false);
  if (m.thrown) { a?.flop(); playSound("flop"); }
  if (m.target === net.myId) {
    me.x = m.x;
    me.z = m.z;
    me.vx = me.vz = 0;
  } else {
    const r = ctx.remotes.get(m.target);
    if (r) {
      r.buf = [[net.serverNow(), m.x, m.z, r.buf[r.buf.length - 1]?.[3] ?? 0]];
      r.avatar.root.position.set(m.x, 0, m.z);
    }
  }
}

/** Stick carried players over their carrier's head (runs after everyone is positioned). */
function placeCarried() {
  for (const [c, v] of ctx.carries) {
    const ca = ctx.avatarOf(c);
    if (ca && isNpc(v)) {
      const o = ctx.world.props.physics.obj(v.slice(4));
      if (o) {
        o.position.set(ca.root.position.x, ca.root.position.y + ca.height + 0.1, ca.root.position.z);
        o.rotation.set(Math.sin(performance.now() / 90) * 0.15, ca.root.rotation.y + Math.PI / 2, Math.PI / 2);
      }
      continue;
    }
    const va = ctx.avatarOf(v);
    if (!ca || !va) continue;
    va.root.position.set(ca.root.position.x, ca.root.position.y + ca.height + 0.15, ca.root.position.z);
    va.root.rotation.y = ca.root.rotation.y + Math.PI / 2;
    if (v === ctx.net.myId) {
      ctx.me.x = ca.root.position.x;
      ctx.me.z = ca.root.position.z;
    }
  }
}

function onPunch(m: Extract<ServerMsg, { t: "punch" }>) {
  const { net, me } = ctx;
  if (m.by === net.myId) ctx.achieve({ type: "punched", ko: m.ko });
  if (m.target === net.myId) ctx.achieve({ type: "got_punched", ko: m.ko });
  ctx.avatarOf(m.by)?.punch();
  const victim = ctx.avatarOf(m.target);
  victim?.hit();
  const nearMe = m.by === net.myId || m.target === net.myId || (victim && Math.hypot(victim.root.position.x - me.x, victim.root.position.z - me.z) < 14);
  if (nearMe) playSound(m.ko ? "ko" : "punch");
  if (m.target === net.myId) {
    me.vx += m.dx * 7;
    me.vz += m.dz * 7;
    ctx.juice.shake(m.ko ? 0.6 : 0.3, m.ko ? 0.5 : 0.25);
    if (m.ko) {
      ctx.myKoUntil = m.koUntil;
      ctx.myAvatar.setKO(true);
      if (ctx.panelClose) ctx.panelClose();
      if (ctx.talking) ctx.talking.close();
    }
  } else {
    const r = ctx.remotes.get(m.target);
    if (r && m.ko) {
      r.koUntil = m.koUntil;
      r.avatar.setKO(true);
    }
  }
}

function onWake(m: Extract<ServerMsg, { t: "wake" }>) {
  const { net, me } = ctx;
  if (isNpc(m.id)) {
    npcKo.delete(m.id.slice(4));
    npcSay(m.id, "wake");
    return;
  }
  if (m.id === net.myId) {
    ctx.myKoUntil = 0;
    ctx.myAvatar.setKO(false);
    me.x = m.x;
    me.z = m.z;
    me.vx = me.vz = 0;
    koOverlay.style.display = "none";
    ctx.toast("You wake up at the entrance with a headache.");
    return;
  }
  const r = ctx.remotes.get(m.id);
  if (!r) return;
  r.koUntil = 0;
  r.avatar.setKO(false);
  r.buf = [[net.serverNow(), m.x, m.z, Math.PI]];
}

function updateKO() {
  if (!ctx.knockedOut()) return;
  const left = Math.max(0, Math.ceil((ctx.myKoUntil - ctx.net.serverNow()) / 1000));
  koOverlay.style.display = "grid";
  koOverlay.innerHTML = `<div>KNOCKED OUT<div style="font:800 18px Nunito,system-ui,sans-serif;margin-top:8px;text-shadow:2px 2px 0 #1b0f2e">Waking up at the entrance in ${left}…</div></div>`;
}

export const combatSystem: System = {
  name: "combat",
  init(c) {
    ctx = c;
    koOverlay = document.createElement("div");
    koOverlay.className = "ll-ko";
    koOverlay.style.cssText = "position:fixed;inset:0;display:none;place-items:center;z-index:15;pointer-events:none;background:radial-gradient(ellipse at center, rgba(27,15,46,0.15) 30%, rgba(27,15,46,0.75));font:900 44px 'Bowlby One',system-ui,sans-serif;color:#fff1d6;text-shadow:4px 4px 0 #1b0f2e;text-align:center;letter-spacing:1px";
    document.body.append(koOverlay);
  },
  update() {
    if (!ctx.net) return;
    const input = ctx.input;
    if (ctx.mode === "onFoot") updateKO();
    if (input.pressed("attack")) throwPunch(); // no weapons yet: attack is always a punch
    if (input.pressed("grab")) grabOrThrow();
    if (ctx.carriedBy()) for (const a of STRUGGLE) if (input.down(a)) { struggle(); break; }
    placeCarried();
  },
  onMessage(m) {
    if (m.t === "punch") onPunch(m);
    else if (m.t === "wake") onWake(m);
    else if (m.t === "grab") onGrab(m);
    else if (m.t === "release") onRelease(m);
  },
};
