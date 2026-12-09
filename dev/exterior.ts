// Dev page: casino + its outside shell. ?view=outside|inside|roof  &q=high
import { Color, Fog, Mesh, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createCasino } from "../src/world/casino";
import { createCasinoExterior } from "../src/world/town-exterior";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "high" ? "high" : "low") as "low" | "high";
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = quality === "high";
document.body.appendChild(renderer.domElement);
const scene = new Scene();
createCasino(scene, quality);
const ext = createCasinoExterior(scene, quality);
const view = params.get("view") ?? "outside";
if (view !== "inside") { scene.fog = new Fog(0x1a1030, 60, 220); scene.background = new Color(0x1a1030); }
const ground = new Mesh(new PlaneGeometry(400, 400), new MeshToonMaterial({ color: 0x3a3a48 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.01; scene.add(ground);
const camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 500);
const controls = new OrbitControls(camera, renderer.domElement);
if (view === "inside") { camera.position.set(0, 3, 14); controls.target.set(0, 1.8, 26); }
else if (view === "roof") { camera.position.set(45, 40, 60); controls.target.set(0, 5, 0); }
else { camera.position.set(-14, 6, 52); controls.target.set(0, 6, 26); }
controls.update();
const info = document.getElementById("info")!;
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = (now - last) / 1000; last = now;
  ext.update(now / 1000, dt);
  controls.update();
  renderer.render(scene, camera);
  info.textContent = `calls ${renderer.info.render.calls}  ext meshes ${ext.root.children.length}`;
});
