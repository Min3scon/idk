// The frame loop and the ordered system list. Adding a feature = one import + one entry in SYSTEMS.

import { renderTrip } from "../fx/trip";
import type { ServerMsg } from "../../shared/protocol";
import type { GameCtx, Mode } from "./context";
import type { System } from "./system";
import { prof, profAdd, profStart } from "./prof";
import { audioSystem } from "./systems/audio";
import { cameraSystem } from "./systems/camera";
import { challengesSystem } from "./systems/challenges";
import { carjackSystem } from "./systems/carjack";
import { combatSystem } from "./systems/combat";
import { controlsSystem } from "./systems/controls";
import { interactSystem } from "./systems/interact";
import { interiorsSystem } from "./systems/interiors";
import { homesSystem } from "./systems/homes";
import { curfewSystem } from "./systems/curfew";
import { shopsSystem } from "./systems/shops";
import { menusSystem } from "./systems/menus";
import { npcSystem } from "./systems/npc";
import { npcsSystem } from "./systems/npcs";
import { perfSystem } from "./systems/perf";
import { playersSystem } from "./systems/players";
import { tablesSystem } from "./systems/tables";
import { vehiclesSystem } from "./systems/vehicles";
import { wantedSystem } from "./systems/wanted";
import { worldSystem } from "./systems/world";
import { hudSystem } from "./systems/hud";
import { roverSystem } from "./systems/rover";
import { houseSystem } from "./systems/house";
import { actsSystem } from "./systems/acts";
import { pickupsSystem } from "./systems/pickups";
import { cutsceneSplitSystem, cutsceneSystem } from "./systems/cutscene";
import { potionsSystem } from "./systems/potions";
import { storySystem } from "./systems/story";
import { robbingSystem } from "./systems/robbing";
import { crewSystem } from "./systems/crew";
import { tankSystem } from "./systems/tank";

/** Run order each frame. Movement owners (challenges, vehicles, players) before the camera; world modules after it. */
export const SYSTEMS: System[] = [
  controlsSystem,
  challengesSystem,
  vehiclesSystem,
  playersSystem,
  combatSystem,
  tankSystem, // after combat (its effects) and vehicles; the camera reads tankAim()
  npcSystem,
  npcsSystem,
  wantedSystem,
  carjackSystem,
  pickupsSystem,
  potionsSystem,
  interactSystem,
  homesSystem, // before interiors: the FOR SALE sign takes E at a door that's for sale
  curfewSystem, // H2: HUD curfew tag + stop banner; after homes (it clears interactHooks.first): E bribes a curfew cop
  robbingSystem, // after homes (it clears interactHooks.first each frame): "Pickpocket" / "Search pockets" take it when free
  crewSystem, // CO1: after robbing (it clears interactHooks.first), before story: "Help Ben up" takes E first; pings, emote wheel
  storySystem, // ST1: after homes and robbing (it offers E through interactHooks.first when they don't), the goal panel, scenes
  shopsSystem, // before interiors: at a staffed counter, E is "Shop" / "Rob", not "Empty the till"
  interiorsSystem,
  tablesSystem,
  houseSystem,
  menusSystem,
  hudSystem,
  audioSystem,
  cameraSystem,
  roverSystem,
  cutsceneSystem,
  worldSystem,
  cutsceneSplitSystem,
  perfSystem,
  actsSystem,
];

/** Server messages fanned out to every system. */
const MESSAGES: ServerMsg["t"][] = ["welcome", "rv_door", "join", "leave", "player", "snap", "table", "wallet", "challenge_go", "challenge_result", "chat", "emote", "state", "error", "punch", "wake", "event", "grab", "release", "interact", "car", "car_promoted", "car_fx", "honk", "npc", "panic", "traffic", "shot", "hurt", "boom", "tank", "revived", "wasted", "held", "arsenal", "interior", "feed", "hand_over", "debt_cleared", "wanted", "busted", "escaped", "radio", "inventory", "act", "house", "shop", "potion_text", "potion_reply", "potion_fx", "potion_street", "home", "story", "curfew", "rob", "mark", "pose", "high_five", "crew_bonus", "helped_up"];

function modeOf(ctx: GameCtx): Mode {
  if (!ctx.net) return "menu";
  if (ctx.challenge) return "challenge";
  if (ctx.myCarId()) return "driving";
  if (ctx.mySeat()) return "seated";
  return "onFoot";
}

export function startGame(ctx: GameCtx): void {
  for (const s of SYSTEMS) s.init?.(ctx);
  const fanOut = (m: ServerMsg) => {
    const t = prof && performance.now();
    for (const s of SYSTEMS) {
      try { s.onMessage?.(m); } catch (e) { console.error(`[${s.name}] ${m.t} failed`, e); } // one broken handler must not kill the rest (or the net.on subscriptions after a welcome)
    }
    if (prof) msgMs += performance.now() - t!;
  };
  let msgMs = 0;
  ctx.bus.on("net", (net) => {
    // The starting state takes the same path as a reconnect's fresh welcome.
    fanOut({ t: "welcome", you: net.myId, state: net.state, challenges: net.challenges, serverTime: net.serverNow() });
    for (const type of MESSAGES) net.on(type, (m) => fanOut(m as ServerMsg));
  });

  let last = performance.now();
  let shadowFrame = 0;
  const frame = (now: number) => {
    const cap = ctx.settings.maxFps;
    if (cap && now - last < 1000 / cap - 2) return void requestAnimationFrame(frame); // 2 ms slack for rAF jitter
    const rawDt = Math.min(0.05, (now - last) / 1000);
    const dt = rawDt * ctx.juice.timeScale;
    last = now;
    ctx.input.update();
    ctx.mode = modeOf(ctx);
    if (prof) {
      let t = performance.now();
      const t0 = t;
      for (const s of SYSTEMS) {
        profStart(t);
        s.update?.(dt, now);
        const t2 = performance.now();
        profAdd(s.name, t2 - t);
        t = t2;
      }
      profAdd("msgs", msgMs);
      profAdd("js", t - t0 + msgMs);
      msgMs = 0;
    } else for (const s of SYSTEMS) s.update?.(dt, now);
    ctx.juice.update(rawDt);
    if (++shadowFrame % (ctx.settings.shadows === "low" ? 6 : 3) === 0) ctx.renderer.shadowMap.needsUpdate = true;
    const tr = prof && performance.now();
    renderTrip(ctx.renderer, ctx.scene, ctx.camera); // plain render when sober
    if (prof) profAdd("render", performance.now() - tr!);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
