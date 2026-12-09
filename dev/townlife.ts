// Dev page for src/world/townlife.ts: ?view=exit|street|downtown|overview  &q=high  &only=1 (town life alone, for the draw-call count)
// Renders src/world/town.ts's createTown if it exists, otherwise a flat ground with the ROADS drawn on it.
import {
  AmbientLight, BoxGeometry, DirectionalLight, Fog, Group, HemisphereLight, Mesh, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CASINO_EXIT, ROADS, TOWN_BOUNDS } from "../shared/town";
import { createTownLife } from "../src/world/townlife";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "high" ? "high" : "low") as "low" | "high";
const only = params.get("only") === "1";
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = null;
scene.fog = new Fog(0x8fc8ff, 30, 95);
renderer.setClearColor(0x8fc8ff);
const camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.3, 100);
const controls = new OrbitControls(camera, renderer.domElement);
scene.add(new HemisphereLight(0xffffff, 0x445566, 1.6));
const sun = new DirectionalLight(0xffffff, 2); sun.position.set(30, 60, 20); scene.add(sun);
scene.add(new AmbientLight(0xffffff, 0.3));

// Town renderer if another agent has written it; otherwise a simple ground + road strips.
const townMods = import.meta.glob("../src/world/town.ts");
const statics = new Group(); scene.add(statics);
let townUpdate: ((t: number, dt: number) => void) | null = null;
async function buildTown() {
  const loader = townMods["../src/world/town.ts"];
  if (loader && !only) {
    const mod = (await loader()) as { createTown?: (s: Scene, q: "low" | "high") => { update?: (t: number, dt: number) => void } };
    if (mod.createTown) { const t = mod.createTown(scene, quality); townUpdate = t.update ? t.update.bind(t) : null; return; }
  }
  if (only) return;
  const w = TOWN_BOUNDS.maxX - TOWN_BOUNDS.minX, d = TOWN_BOUNDS.maxZ - TOWN_BOUNDS.minZ;
  const ground = new Mesh(new PlaneGeometry(w, d), new MeshLambertMaterial({ color: 0x7fbf6a }));
  ground.rotation.x = -Math.PI / 2; ground.position.set((TOWN_BOUNDS.minX + TOWN_BOUNDS.maxX) / 2, 0, (TOWN_BOUNDS.minZ + TOWN_BOUNDS.maxZ) / 2);
  statics.add(ground);
  const walk = new MeshLambertMaterial({ color: 0xc8c0b0 }), tar = new MeshLambertMaterial({ color: 0x3a3a44 });
  for (const r of ROADS) {
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az), yaw = Math.atan2(r.bx - r.ax, r.bz - r.az);
    const side = new Mesh(new BoxGeometry(r.width + 6, 0.04, len + r.width), walk);
    side.position.set((r.ax + r.bx) / 2, 0.02, (r.az + r.bz) / 2); side.rotation.y = yaw; statics.add(side);
    const road = new Mesh(new BoxGeometry(r.width, 0.06, len + r.width), tar);
    road.position.copy(side.position); road.rotation.y = yaw; statics.add(road);
  }
  // casino block stand-in
  const cas = new Mesh(new BoxGeometry(66, 8, 50), new MeshLambertMaterial({ color: 0x5b2a86 }));
  cas.position.set(0, 4, -2); statics.add(cas);
}
await buildTown();

const life = createTownLife(scene, quality);
const viewer = { x: CASINO_EXIT.x, z: CASINO_EXIT.z };
const views: Record<string, [number, number, number, number, number, number]> = {
  exit: [0, 1, 40, 8, 9, 22],
  street: [0, 1, 60, 18, 7, 74],
  downtown: [0, 1, 160, 16, 10, 178],
  overview: [0, 0, 80, 0, 80, 150],
};
const look = (k: string) => { const v = views[k] ?? views.exit; controls.target.set(v[0], v[1], v[2]); camera.position.set(v[3], v[4], v[5]); controls.update(); };
look(params.get("view") ?? "exit");

const ui = document.getElementById("ui")!, info = document.getElementById("info")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.appendChild(b); };
for (const k of Object.keys(views)) btn("view " + k, () => look(k));
let toastText = "";
for (const it of life.interactables) btn(it.label, () => { toastText = it.onUse(); controls.target.set(it.x, 1, it.z); });

const t0 = performance.now();
let last = t0;
const t0Offset = Number(params.get("t0") ?? 0);
// optionally pre-simulate so traffic spreads out (?warm=30 seconds)
const warm = Number(params.get("warm") ?? 0);
for (let i = 0; i < warm * 30; i++) { viewer.x = controls.target.x; viewer.z = controls.target.z; life.update(i / 30, 1 / 30, viewer); }
function frame() {
  const nowMs = performance.now(), dt = Math.min(0.05, (nowMs - last) / 1000); last = nowMs;
  const t = (nowMs - t0) / 1000 + t0Offset + warm;
  viewer.x = controls.target.x; viewer.z = controls.target.z;
  townUpdate?.(t, dt);
  life.update(t, dt, viewer);
  controls.update();
  renderer.render(scene, camera);
  const near = life.interactables.filter((i) => Math.hypot(i.x - viewer.x, i.z - viewer.z) < 40).map((i) => i.id).join(",");
  info.textContent = `${quality}${only ? " (town life only)" : ""} | draw calls: ${renderer.info.render.calls} | tris: ${renderer.info.render.triangles} | solids@target: ${life.solids(viewer.x, viewer.z, 20).length} | near: ${near} | ${toastText}`;
  requestAnimationFrame(frame);
}
frame();
(window as unknown as { townlife: typeof life }).townlife = life;
