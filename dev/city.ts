// City streaming dev page: casino + chunk-streamed town + town life with a fly camera, and streaming numbers.
// ?q=high|low  &dd=250|400|600 (draw distance)  &view=exit|downtown|overview|strip|park  &fly=1 (auto fly-through)
// &density=0.5|1|1.5. Keys: WASD move, Q/E down/up, drag to look, shift = fast. window.stats has the numbers.
import { ACESFilmicToneMapping, Euler, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { createCasino } from "../src/world/casino";
import { createTown } from "../src/world/town";
import { createTownLife } from "../src/world/townlife";
import { isIndoors } from "../shared/town";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "low" ? "low" : "high") as "low" | "high";
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.toneMapping = ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
const camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 320);
const casino = createCasino(scene, quality);
const town = createTown(scene, quality);
const life = createTownLife(scene, quality, 7, Number(params.get("density") ?? 1));
if (params.get("dd")) town.setDrawDistance(Number(params.get("dd")));

// [x, y, z, yaw, pitch]
const views: Record<string, [number, number, number, number, number]> = {
  exit: [0, 4, 44, 0, -0.08],
  downtown: [100, 2.5, 30, 0, 0.12],
  overview: [0, 150, 250, 0, -0.75],
  strip: [0, 3, 230, 0, 0.0],
  park: [-110, 8, 230, -1.3, -0.2],
};
const cam = { p: new Vector3(), yaw: 0, pitch: 0 };
let fly = params.get("fly") === "1", flyT = 0;
function go(v: string) { const a = views[v] ?? views.exit; cam.p.set(a[0], a[1], a[2]); cam.yaw = a[3]; cam.pitch = a[4]; fly = false; }
go(params.get("view") ?? "exit");
fly = params.get("fly") === "1";

let worstFrame = 0, worstUpdate = 0, warmUntil = performance.now() + 2000;
const reset = () => { worstFrame = worstUpdate = 0; town.stats.worstBuildMs = 0; warmUntil = performance.now() + 500; };
const ui = document.getElementById("ui")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.appendChild(b); };
for (const k of Object.keys(views)) btn(k, () => go(k));
btn("fly", () => { fly = !fly; reset(); });
for (const d of [250, 400, 600]) btn(`dd ${d}`, () => { town.setDrawDistance(d); reset(); });
let night = 1;
btn("night", () => { night = night > 0.5 ? 0 : 1; town.setNight(night); });
btn("reset worst", reset);

const keys = new Set<string>();
addEventListener("keydown", (e) => keys.add(e.key.toLowerCase()));
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
let drag = false;
addEventListener("pointerdown", (e) => (drag = e.target === renderer.domElement)); addEventListener("pointerup", () => (drag = false));
addEventListener("pointermove", (e) => { if (drag) { cam.yaw -= e.movementX * 0.004; cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch - e.movementY * 0.004)); } });
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

const info = document.getElementById("info")!;
const f = new Vector3(), r = new Vector3(), eul = new Euler(0, 0, 0, "YXZ"), viewer = { x: 0, z: 0 };
const stats = { fps: 0, calls: 0, tris: 0, built: 0, lastBuildMs: 0, worstBuildMs: 0, worstFrameMs: 0, worstUpdateMs: 0, drawDistance: 0 };
(window as unknown as { stats: typeof stats }).stats = stats;
let last = performance.now(), fpsN = 0, fpsT = last, infoT = 0;
/** A fast lissajous loop over the town and out past its edges (~80 m/s at 60 fps), looking where it goes. */
function flyStep(dt: number) {
  flyT += dt * 0.16;
  const x = 420 * Math.sin(flyT), z = 60 + 360 * Math.sin(flyT * 2);
  cam.yaw = Math.atan2(-(x - cam.p.x), -(z - cam.p.z)) || cam.yaw; cam.pitch = -0.12;
  cam.p.set(x, 18, z);
}
/** One frame of world update + render; returns the town.update ms. */
function step(now: number, dt: number) {
  camera.position.copy(cam.p); camera.quaternion.setFromEuler(eul.set(cam.pitch, cam.yaw, 0));
  camera.updateMatrixWorld();
  viewer.x = cam.p.x; viewer.z = cam.p.z;
  town.setOutside(!isIndoors(viewer.x, viewer.z));
  casino.update(now / 1000, dt);
  const u0 = performance.now();
  town.update(now / 1000, dt, viewer, camera);
  const u = performance.now() - u0;
  life.update(now / 1000, dt, viewer);
  renderer.render(scene, camera);
  return u;
}
/** Synchronous fly-through at a simulated 60 fps (works in a hidden tab): CPU + GPU (1-pixel read sync) ms per frame. */
function bench(frames = 1200) {
  const gl = renderer.getContext(), px = new Uint8Array(4), was = fly;
  fly = false; town.stats.worstBuildMs = 0;
  let worst = 0, sum = 0, worstUpdate = 0, maxCalls = 0, t = performance.now(), worstAt = { frame: 0, stepMs: 0, gpuSyncMs: 0, chunkDone: false };
  for (let i = 0; i < frames; i++) {
    const t0 = performance.now();
    flyStep(1 / 60); t += 1000 / 60;
    const built0 = town.stats.lastBuildMs;
    worstUpdate = Math.max(worstUpdate, step(t, 1 / 60));
    const t1 = performance.now();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const ms = performance.now() - t0;
    if (ms > worst) worstAt = { frame: i, stepMs: +(t1 - t0).toFixed(1), gpuSyncMs: +(performance.now() - t1).toFixed(1), chunkDone: town.stats.lastBuildMs !== built0 };
    worst = Math.max(worst, ms); sum += ms; maxCalls = Math.max(maxCalls, renderer.info.render.calls);
  }
  fly = was;
  return { frames, avgMs: +(sum / frames).toFixed(2), worstFrameMs: +worst.toFixed(1), worstTownUpdateMs: +worstUpdate.toFixed(1),
    worstChunkBuildMs: +town.stats.worstBuildMs.toFixed(1), maxCalls, worstAt, chunks: town.stats.built, drawDistance: town.stats.drawDistance };
}
(window as unknown as { bench: typeof bench; town: typeof town }).bench = bench;
(window as unknown as { town: typeof town }).town = town;
let compiled = false;
function frame() {
  const now = performance.now(), raw = now - last, dt = Math.min(0.05, raw / 1000); last = now;
  if (now > warmUntil) worstFrame = Math.max(worstFrame, raw);
  if (fly) flyStep(dt);
  else {
    const sp = (keys.has("shift") ? 90 : 15) * dt;
    f.set(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)); r.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
    if (keys.has("w")) cam.p.addScaledVector(f, sp); if (keys.has("s")) cam.p.addScaledVector(f, -sp);
    if (keys.has("d")) cam.p.addScaledVector(r, sp); if (keys.has("a")) cam.p.addScaledVector(r, -sp);
    if (keys.has("e")) cam.p.y += sp; if (keys.has("q")) cam.p.y = Math.max(0.5, cam.p.y - sp);
  }
  const u = step(now, dt);
  if (!compiled) { compiled = true; renderer.compile(scene, camera); } // shaders for everything built, not on first sight
  if (now > warmUntil) worstUpdate = Math.max(worstUpdate, u);
  fpsN++; if (now - fpsT > 1000) { stats.fps = Math.round((fpsN * 1000) / (now - fpsT)); fpsN = 0; fpsT = now; }
  Object.assign(stats, town.stats);
  stats.calls = renderer.info.render.calls; stats.tris = renderer.info.render.triangles;
  stats.worstFrameMs = +worstFrame.toFixed(1); stats.worstUpdateMs = +worstUpdate.toFixed(1); stats.worstBuildMs = +town.stats.worstBuildMs.toFixed(1);
  if (now - infoT > 250) {
    infoT = now;
    info.textContent = `${quality} dd ${stats.drawDistance}${fly ? " FLY" : ""} | ${stats.fps} fps | calls ${stats.calls} | tris ${stats.tris} | chunks ${stats.built} | build ${stats.lastBuildMs.toFixed(1)} ms/chunk (worst ${stats.worstBuildMs}) | worst frame ${stats.worstFrameMs} ms, town.update ${stats.worstUpdateMs} ms | ${cam.p.x.toFixed(0)},${cam.p.z.toFixed(0)}`;
  }
  requestAnimationFrame(frame);
}
frame();
