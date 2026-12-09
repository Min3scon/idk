// Dev page: every Blender model (src/assets/models.ts) in game lighting. ?night=1 starts at night.
import { Color, DirectionalLight, HemisphereLight, Mesh, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer, type Object3D } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { instance, MODELS, preload, type ModelName } from "../src/assets/models";
import { toon } from "../src/world/materials";

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new Scene();
const hemi = new HemisphereLight(0xffe2c4, 0x4a3266, 2.2);
const sun = new DirectionalLight(0xffdcb0, 2.0);
sun.position.set(6, 10, 8);
scene.add(hemi, sun);
const ground = new Mesh(new PlaneGeometry(60, 60), toon(0x7c8a3a));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const camera = new PerspectiveCamera(45, innerWidth / innerHeight, 0.05, 300);
const controls = new OrbitControls(camera, renderer.domElement);
const ui = document.getElementById("ui")!, info = document.getElementById("info")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.appendChild(b); };

let night = new URLSearchParams(location.search).get("night") === "1";
function light() {
  // Toybox Neon: warm golden-hour days, purple/teal neon nights
  scene.background = new Color(night ? 0x1a0d2a : 0xf3c58c);
  hemi.color.set(night ? 0x8a7cff : 0xffe2c4); hemi.groundColor.set(night ? 0x1c4a52 : 0x4a3266); hemi.intensity = night ? 1.1 : 2.2;
  sun.color.set(night ? 0x7fe0ff : 0xffdcb0); sun.intensity = night ? 0.6 : 2.0;
}

const placed = new Map<ModelName, Object3D>();
const spots: Record<string, [number, number, number]> = { "rv/rv": [0, 0, 0], "rv/rv_interior": [7, 0, 0] };
const look = (name: ModelName) => {
  const o = placed.get(name)!;
  const big = name.startsWith("rv/");
  controls.target.set(o.position.x, big ? 1.6 : 0.6, o.position.z);
  camera.position.set(o.position.x + (big ? 7 : 1.2), big ? 6 : 1.3, o.position.z + (big ? 9 : 1.6));
  controls.update();
};

info.textContent = "loading…";
await preload(MODELS, (done, total) => { info.textContent = `loading ${done}/${total}`; });
MODELS.forEach((name) => {
  const o = instance(name);
  const hand = name.startsWith("handheld/");
  const i = MODELS.indexOf(name) - 2;
  o.position.set(...(spots[name] ?? [-2.2 + i * 0.75, 0.7, 6]));
  if (hand) o.rotation.y = Math.PI / 2; // barrels point +Z; turn them side-on to the camera
  scene.add(o);
  placed.set(name, o);
  btn(name.split("/")[1], () => look(name));
});
btn("day / night", () => { night = !night; light(); });
btn("door", () => { const d = placed.get("rv/rv")!.getObjectByName("door")!; d.rotation.y = d.rotation.y ? 0 : -1.6; });
light();
look("rv/rv");

renderer.setAnimationLoop((t) => {
  const rv = placed.get("rv/rv");
  for (const k of ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"]) rv?.getObjectByName(k)?.rotation.set(t / 600, 0, 0);
  renderer.render(scene, camera);
  info.textContent = `calls ${renderer.info.render.calls} tris ${renderer.info.render.triangles}`;
});
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
