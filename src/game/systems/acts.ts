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
import { npcAvatar } from "./npcs";

let ctx: GameCtx | null = null;
const inCar = new Map<string, string | null>();
const _p = new Vector3();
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
    case "act": if (m.id !== c.net.myId) c.avatarOf(m.id)?.playAct(m.kind); return;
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

export const actsSystem: System = {
  name: "acts",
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
