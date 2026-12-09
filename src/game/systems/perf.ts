// Performance: dynamic resolution, the optional FPS readout, and the window.__ll test hook (?debug=1, and in dev).

import { interiorStats } from "./interiors";
import { wantedDebug } from "./wanted";
import type { Action } from "../../input";
import type { GameCtx } from "../context";
import type { System } from "../system";
import { setTime, setTimeScale } from "./world";

let ctx: GameCtx;
let debug = false;
let pixelRatio = 1;
let fps = 0;
const perfState = { frames: 0, since: performance.now(), slow: 0, fast: 0 };
let fpsEl: HTMLDivElement;

/** Highest pixel ratio this device/quality allows; dynamic resolution works below it. */
const maxRatio = () => Math.min(devicePixelRatio, ctx.settings.quality === "low" || ctx.lowPower ? 1 : 1.5) * ctx.settings.renderScale;

let shadowsOn: boolean | null = null;
function applySettings() {
  const s = ctx.settings;
  fpsEl.style.display = s.showFps || s.showDrawCalls || debug ? "block" : "none";
  pixelRatio = maxRatio(); // the slider is the ceiling; dynamic resolution works below it
  ctx.renderer.setPixelRatio(pixelRatio);
  const on = s.shadows !== "off" && !ctx.lowPower;
  if (on !== shadowsOn) {
    shadowsOn = on;
    ctx.renderer.shadowMap.enabled = on;
    ctx.scene.traverse((o) => {
      const m = (o as { material?: { needsUpdate: boolean } | { needsUpdate: boolean }[] }).material;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) x.needsUpdate = true;
    });
  }
}

function perf(now: number) {
  const p = perfState;
  const renderer = ctx.renderer;
  p.frames++;
  const span = now - p.since;
  if (span < 1000) return;
  fps = (p.frames * 1000) / span;
  p.frames = 0;
  p.since = now;
  // Drop resolution after 2 slow seconds, raise it again after 5 smooth ones.
  if (fps < 45) {
    p.slow++;
    p.fast = 0;
  } else if (fps > 58) {
    p.fast++;
    p.slow = 0;
  }
  if (p.slow >= 2 && pixelRatio > 0.6) {
    pixelRatio = Math.max(0.6, pixelRatio - 0.15);
    renderer.setPixelRatio(pixelRatio);
    p.slow = 0;
  } else if (p.fast >= 5 && pixelRatio < maxRatio()) {
    pixelRatio = Math.min(maxRatio(), pixelRatio + 0.1);
    renderer.setPixelRatio(pixelRatio);
    p.fast = 0;
  }
  if (fpsEl.style.display !== "none") {
    const i = renderer.info.render;
    const calls = ctx.settings.showDrawCalls || debug;
    fpsEl.textContent = `${fps.toFixed(0)} fps` + (calls ? ` · ${i.calls} draws · ${(i.triangles / 1000).toFixed(0)}k tris · res ${pixelRatio.toFixed(2)}` : "");
  }
}

/** Renderer numbers from the last drawn frame, fps over the last second, and the scene's object count. */
function stats() {
  const { render, memory } = ctx.renderer.info;
  let entities = 0;
  ctx.scene.traverse(() => void entities++);
  return { swapMs: interiorStats.lastSwapMs, fps: Math.round(fps), drawCalls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, entities };
}

/** "move" means moveForward, so a test can say hold("move", 2000). */
const codeFor = (action: Action | "move") => ctx.input.bindings[action === "move" ? "moveForward" : action][0];

function installTestHook() {
  const input = ctx.input;
  (window as unknown as { __ll: unknown }).__ll = {
    ctx,
    get net() { return ctx.net; },
    teleport(x: number, z: number) {
      ctx.me.x = x;
      ctx.me.z = z;
      ctx.me.vx = ctx.me.vz = 0;
      ctx.cam.snap = true;
      // Hosting (?debug=1): move me on the host too, or it refuses the jump and sends me back.
      const host = (window as unknown as { __llRoom?: { players: Map<string, { x: number; z: number; lastMoveAt: number }> } }).__llRoom?.players.get(ctx.net?.myId);
      if (host) Object.assign(host, { x, z });
    },
    hold(action: Action | "move", ms: number) {
      const code = codeFor(action);
      input.keyDown(code);
      setTimeout(() => input.keyUp(code), ms);
    },
    press(action: Action | "move") {
      const code = codeFor(action);
      input.keyDown(code);
      input.keyUp(code);
    },
    stats,
    setTime,
    timeScale: setTimeScale,
    // Names older browser checks used.
    me: ctx.me,
    remotes: ctx.remotes,
    extras: ctx.world.extras,
    props: ctx.world.props,
    vehicles: ctx.world.vehicles,
    get carries() { return ctx.carries; },
    get cam() { return ctx.cam; },
    get ko() { return ctx.myKoUntil; },
    /** Debug weapon grant (host must have ?debug=1): give("pistol"), give("armour"). */
    give(item: string) { ctx.net.send({ t: "debug_give", item: item as never }); },
    /** Wanted (host ?debug=1 for stars): stars(6), strip() to boxers, outfit({top: "suit"}) or outfit() for my own clothes. */
    ...wantedDebug,
  };
}

export const perfSystem: System = {
  name: "perf",
  init(c) {
    ctx = c;
    debug = ctx.params.has("debug");
    pixelRatio = maxRatio();
    ctx.renderer.setPixelRatio(pixelRatio);
    fpsEl = document.createElement("div");
    fpsEl.style.cssText = "position:fixed;left:8px;bottom:56px;z-index:30;font:700 12px ui-monospace,monospace;color:#fff1d6;background:#1b0f2ecc;padding:3px 6px;pointer-events:none;display:none";
    document.body.append(fpsEl);
    applySettings();
    ctx.bus.on("settings", applySettings);
    if (debug || import.meta.env.DEV) installTestHook();
  },
  update(_dt, now) {
    perf(now);
  },
};
