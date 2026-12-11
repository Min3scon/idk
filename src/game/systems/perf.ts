// Performance: dynamic resolution, the optional FPS readout, and the window.__ll test hook (?debug=1, and in dev).

import { interiorStats } from "./interiors";
import { wantedDebug } from "./wanted";
import type { Action } from "../../input";
import type { GameCtx } from "../context";
import { SOFT_RATIO } from "../software";
import type { System } from "../system";
import { setTime, setTimeScale } from "./world";
import { PANELS, findOverlaps } from "../../hud/layout";
import { getHud, hudDemo } from "../../hud/hud";
import { prof, profAdd } from "../prof";
import { storyJump } from "./story";
import { roverDebug, roverTo } from "./rover";

/** Median ms per profiled bucket (systems, "js" = all systems + messages, "render", "room" = host tick), biggest first. */
function profile() {
  const room = (window as unknown as { __llRoom?: { tick(): void; __prof?: boolean } }).__llRoom;
  if (room && !room.__prof) {
    // time the host tick (snapshot cloning included) without touching the shared Room
    const tick = room.tick.bind(room);
    room.__prof = true;
    room.tick = () => { const t = performance.now(); tick(); profAdd("room", performance.now() - t); };
  }
  // performance.now() is coarsened to 0.1 ms here, so small buckets need the mean too
  const stat = (a: number[]) => ({ med: +[...a].sort((x, y) => x - y)[a.length >> 1].toFixed(2), avg: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(3) });
  return Object.fromEntries([...(prof ?? [])].map(([k, a]) => [k, stat(a)] as const).sort((a, b) => b[1].avg - a[1].avg));
}

/** Every HUD widget carries data-zone; menus, shop and table panels are listed by class. */
const ZONES = `[data-zone], .ll-screen > *, ${PANELS}`;
/** Pairs of visible HUD / UI boxes that intersect (must be empty at every size and state). */
function uiOverlaps() {
  const boxes = [...document.querySelectorAll<HTMLElement>(ZONES)]
    .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
    .map((e) => {
      const r = e.getBoundingClientRect();
      return { name: e.dataset.zone ?? e.className.split(" ")[0], left: r.left, top: r.top, right: r.right, bottom: r.bottom, e };
    })
    .filter((b) => b.right > b.left && b.bottom > b.top && b.right > 0 && b.bottom > 0 && b.left < innerWidth && b.top < innerHeight);
  // a box inside another (phone inside the HUD root, card inside a screen) is nesting, not overlap
  return findOverlaps(boxes).filter(([a, b]) => {
    const ea = boxes.find((x) => x.name === a)!.e, eb = boxes.find((x) => x.name === b)!.e;
    return !ea.contains(eb) && !eb.contains(ea);
  });
}

let ctx: GameCtx;
let debug = false;
let pixelRatio = 1;
let fps = 0;
const perfState = { frames: 0, since: performance.now(), slow: 0, fast: 0 };
let fpsEl: HTMLDivElement;

/** Highest pixel ratio this device/quality allows; dynamic resolution works below it. */
const maxRatio = () => (ctx.software ? SOFT_RATIO : Math.min(devicePixelRatio, ctx.settings.quality === "low" || ctx.lowPower ? 1 : 1.5)) * ctx.settings.renderScale;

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
  if (ctx.software) p.slow = p.fast = 0; // CPU WebGL: fixed internal resolution (SOFT_RATIO), CSS-upscaled under the native-res UI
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
    /** The Lucky Rover: my car-local spot, aboard, action; roverTo(x, z) steps inside it (RV3 tests). */
    rover: roverDebug,
    roverTo,
    /** Median main-thread ms per system, "render", "msgs" and "room" (host tick) over the last 240 samples; prof(true) clears. */
    prof: (reset?: boolean) => (reset && prof?.clear(), profile()),
    uiOverlaps,
    /** Dev: drive the hotbar / backpack with a fake inventory until the host inventory (I1) exists. */
    fakeInventory: () => getHud()?.inv.fake(),
    hudDemo,
    setTime,
    timeScale: setTimeScale,
    /** Story (host): story(2) jumps to chapter 2, story(3, 4) to its 5th mission. */
    story: storyJump,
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
    give(item: string, n?: number) { ctx.net.send({ t: "debug_give", item: item as never, n }); },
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
    fpsEl.className = "hm-fps"; // under the minimap, the one spot no HUD zone uses (hud.css)
    fpsEl.dataset.zone = "fps";
    fpsEl.style.display = "none";
    document.body.append(fpsEl);
    applySettings();
    ctx.bus.on("settings", applySettings);
    if (debug || import.meta.env.DEV) installTestHook();
  },
  update(_dt, now) {
    perf(now);
  },
};
