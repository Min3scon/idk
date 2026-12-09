// Dev page for src/world/extras.ts: ?view=secret|lobby|north|janitor|overview  &q=high  &open=1  &only=1 (extras alone, for draw-call count)
import { PerspectiveCamera, Scene, WebGLRenderer, PCFSoftShadowMap, ACESFilmicToneMapping, AmbientLight, DirectionalLight } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createCasino } from "../src/world/casino";
import { createProps } from "../src/world/props";
import { createMachines3D } from "../src/world/machines3d";
import { createExtras } from "../src/world/extras";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "high" ? "high" : "low") as "low" | "high";
const only = params.get("only") === "1";
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = quality === "high";
renderer.shadowMap.type = PCFSoftShadowMap;
renderer.toneMapping = ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
const camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 200);
const controls = new OrbitControls(camera, renderer.domElement);
const casino = only ? null : createCasino(scene, quality);
const props = only ? null : createProps(scene, quality);
const machines = only ? null : createMachines3D(scene, quality);
if (only) { scene.add(new AmbientLight(0xffffff, 1.5)); const d = new DirectionalLight(0xffffff, 2); d.position.set(5, 10, 5); scene.add(d); }
const extras = createExtras(scene, quality);

const views: Record<string, [number, number, number, number, number, number]> = {
  secret: [30.2, 0.6, -16.5, 26.5, 4.2, -9.2],
  lobby: [-5, 0.5, 15, -3, 4, 21.5],
  inside: [30, 0.6, -17, 30.4, 4.6, -12.4],
  patrons: [21, 0.6, 18.3, 13, 3.6, 13],
  north: [2, 1.2, -22, 10.5, 3.6, -13],
  janitor: [-23.5, 1, -23.5, -21, 3.8, -17.5],
  overview: [0, 0, -4, 0, 34, 24],
};
const look = (k: string) => { const v = views[k] ?? views.secret; controls.target.set(v[0], v[1], v[2]); camera.position.set(v[3], v[4], v[5]); controls.update(); };
look(params.get("view") ?? "secret");

const ui = document.getElementById("ui")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.appendChild(b); };
for (const k of Object.keys(views)) btn("view " + k, () => look(k));
const info = document.getElementById("info")!;
let toastText = "";
for (const it of extras.interactables) btn(it.label, () => { toastText = it.onUse(); });
if (params.get("open")) { extras.interactables.find((i) => i.id === "secret-lever")!.onUse(); }
if (params.get("use")) for (const id of params.get("use")!.split(",")) { const it = extras.interactables.find((i) => i.id === id); if (it) toastText = it.onUse(); }

const t0 = performance.now();
let last = t0;
function frame() {
  const nowMs = performance.now(), dt = Math.min(0.05, (nowMs - last) / 1000); last = nowMs;
  const t = (nowMs - t0) / 1000 + Number(params.get("t0") ?? 0);
  casino?.update(t, dt); props?.update(t, dt); machines?.update(t, dt, nowMs);
  extras.update(t, dt); controls.update();
  renderer.render(scene, camera);
  info.textContent = `${quality}${only ? " (extras only)" : ""} | draw calls: ${renderer.info.render.calls} | tris: ${renderer.info.render.triangles} | ${toastText}`;
  requestAnimationFrame(frame);
}
frame();
