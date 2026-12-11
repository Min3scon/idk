// Action anims in game (AN1). My actions: play on my avatar + one `act` event so everyone plays it too.
// Host-driven ones need no extra traffic: everyone derives them from the host's own messages (a search started or
// looted, cash handed over, busted, getting in / out of a car, explosions to glance at).
import { Vector3 } from "three";
import type { ActKind } from "../../../shared/acts";
import type { ServerMsg } from "../../../shared/protocol";
import { ACT_HOOKS, type ActEv } from "../../avatar/avatar";
import { playSample } from "../../audio/samples";
import { playSound, type SoundName } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { npcAvatar, npcTarget, shoveNpc } from "./npcs";
import { bruteOf } from "./potions";

let ctx: GameCtx | null = null;
const inCar = new Map<string, string | null>();
const _p = new Vector3();
/** Being shoved: held velocity for a moment (a single kick dies in the controller's 0.08 s stop). */
let push = { x: 0, z: 0, until: 0 };
const SEARCH_ACT: Record<string, ActKind> = { drawer: "rummage", locker: "rummage", register: "register", safe: "safeCrack", jewels: "jewelSmash" };
/** Placeholder sounds until S1 attaches real ones through ACT_HOOKS. */
const SOUND: Record<ActEv, SoundName> = { impact: "punch", glass: "ko", sparks: "tick", cash: "coin", click: "tick", door: "whoosh", whoosh: "whoosh", junk: "card" };

/** Play an act on my avatar and tell everyone. target: the player / NPC / container it's aimed at. */
export function doAct(kind: ActKind, target?: string) {
  if (!ctx) return;
  ctx.myAvatar.playAct(kind);
  ctx.net?.send({ t: "act", kind, ...(target ? { target } : {}) });
}
/** 0..1: how hard the camera should frame my current act. */
export const actFrame = () => ctx?.myAvatar.actCam() ?? 0;

function carChange(id: string, now: string | null) {
  const was = inCar.get(id);
  inCar.set(id, now);
  if (was === undefined || was === now || !ctx) return;
  const av = ctx.avatarOf(id);
  if (!av) return;
  const car = now ?? was;
  // far-side seats (front passenger, right rear) climb in and out of their own door: seats with local x < 0 are mirrored
  const o = car ? ctx.world.vehicles.carObject(car) : undefined, s = now ? ctx.world.vehicles.seatPosition(now, id) : null;
  const side = o ? o.worldToLocal(_p.set(s?.x ?? av.root.position.x, s?.y ?? av.root.position.y, s?.z ?? av.root.position.z)).x : 1;
  if (now && !av.actKind()) av.playAct("enterCar", side < 0); // a carjack already shows the hop-in
  else if (!now) av.playAct("exitCar", side < 0);
  if (car) ctx.world.vehicles.fx(car, "jack"); // the door swings and the car dips
}

function onMessage(m: ServerMsg) {
  const c = ctx!;
  switch (m.t) {
    case "welcome":
      inCar.clear();
      for (const p of m.state.players) inCar.set(p.id, p.inCar ?? null);
      return;
    case "player": return carChange(m.player.id, m.player.inCar ?? null);
    case "leave": inCar.delete(m.id); return;
    case "act": {
      const who = c.avatarOf(m.id) ?? npcAvatar(m.id); // an NPC shoving back is host-sent
      if (m.id !== c.net.myId) who?.playAct(m.kind);
      const npc = m.kind === "shove" && m.target ? npcAvatar(m.target) : undefined;
      const brute = m.kind === "shove" && bruteOf(m.id); // EMP2: a Knuckle Dragger's shove bowls people over
      if (npc && who) { // a shoved NPC stumbles (the host moves them a step back)
        const p = npc.root.position, q = who.root.position;
        if (brute) npc.flop(); else npc.flinch(Math.atan2(q.x - p.x, q.z - p.z) - npc.root.rotation.y);
      }
      if (brute && m.target && m.target !== c.net.myId) c.avatarOf(m.target)?.flop();
      if (m.kind === "shove" && m.target === c.net.myId && !c.myCarId()) {
        // Shoved: a push away from the shover on my own controller (the host only checks I stay under top speed).
        const by = who?.root.position, dx = by ? c.me.x - by.x : 0, dz = by ? c.me.z - by.z : 0, d = Math.hypot(dx, dz), v = brute ? 6.2 : 5.5, ms = brute ? 750 : 350; // under the host's 6.5 m/s move check
        if (d > 0.01 && d < 3) { push = { x: (dx / d) * v, z: (dz / d) * v, until: performance.now() + ms }; if (brute) c.myAvatar.flop(); else c.myAvatar.flinch(0); }
      }
      return;
    }
    case "interior": {
      if (m.ev === "enter" || m.ev === "exit") c.myAvatar.playAct("stop"); // never carry a search out the door
      if (m.ev !== "search" && m.ev !== "looted") return;
      const box = c.world.interior.active?.containers.find((k) => k.id === m.id);
      const av = c.avatarOf(m.by);
      if (!box || !av) return;
      if (m.ev === "search") av.playAct(SEARCH_ACT[box.kind] ?? "rummage");
      else av.playAct(box.kind === "safe" ? "safeOpen" : "stop");
      return;
    }
    case "hand_over": {
      const a = c.avatarOf(m.from), b = c.avatarOf(m.to);
      a?.playAct("give");
      b?.playAct("take");
      if (a && b) { a.glance(b.root.position.x, b.root.position.z, 1.5); b.glance(a.root.position.x, a.root.position.z, 1.5); }
      return;
    }
    case "busted": c.avatarOf(m.id)?.playAct("busted"); return;
    case "shop": // a held-up clerk stuffs the bag until it's done or the robber gives up
      if (m.ev === "rob" && m.k === 0) npcAvatar(m.clerk)?.playAct("clerkFill");
      else if (m.ev === "robbed" || m.ev === "rob_stop") npcAvatar(m.clerk)?.playAct("stop");
      return;
    case "boom": {
      const near = (x: number, z: number) => Math.hypot(x - m.x, z - m.z) < 45;
      if (near(c.me.x, c.me.z)) c.myAvatar.glance(m.x, m.z, 2.2);
      for (const r of c.remotes.values()) if (near(r.avatar.root.position.x, r.avatar.root.position.z)) r.avatar.glance(m.x, m.z, 2.2);
      return;
    }
  }
}

/** V: shove whoever is right in front of you (a crewmate or a passer-by), or just the air. */
function shove() {
  const c = ctx!, fx = Math.sin(c.me.ry), fz = Math.cos(c.me.ry);
  let best: string | undefined, bd = 2;
  const look = (id: string, x: number, z: number) => {
    const dx = x - c.me.x, dz = z - c.me.z, d = Math.hypot(dx, dz);
    if (d < bd && dx * fx + dz * fz > d * 0.5) { bd = d; best = id; }
  };
  for (const [id, r] of c.remotes) look(id, r.avatar.root.position.x, r.avatar.root.position.z);
  const t = npcTarget(c.me.x, c.me.z, fx, fz, bd); // a passer-by closer than any crewmate
  if (t?.id) best = t.id;
  doAct("shove", best);
  if (t && !t.id) shoveNpc(t);
}

export const actsSystem: System = {
  name: "acts",
  update() {
    if (performance.now() < push.until) { ctx!.me.vx = push.x; ctx!.me.vz = push.z; }
    const c = ctx!;
    if (c.input.pressed("shove") && c.net && !c.myCarId() && !c.modalOpen && !c.panelTable && !c.talking && !c.challenge && !c.knockedOut()) shove();
  },
  init(c) {
    ctx = c;
    ACT_HOOKS.add((e, _kind, av) => {
      const p = av.root.position;
      if (Math.hypot(p.x - c.me.x, p.z - c.me.z) > 14) return;
      // S1 samples where they exist, the old synth for the rest (S1 can take these over through ACT_HOOKS)
      if (e === "impact") playSample("punch", { vol: 0.4, rate: 1.3 });
      else if (e === "glass") playSample("glass_smash");
      else if (e === "door") playSample("car_door");
      else playSound(SOUND[e]);
    });
  },
  onMessage,
};
