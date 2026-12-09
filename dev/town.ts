// Town dev page: casino + town with a fly camera. ?view=exit|downtown|overview|dealer|strip|suburb|park|inside, ?q=high
// Keys: WASD move, Q/E down/up, drag to look, shift = fast.
import { ACESFilmicToneMapping, Euler, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from "three";
import { createCasino } from "../src/world/casino";
import { createTown } from "../src/world/town";
import { DEALERSHIP, isIndoors } from "../shared/town";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "high" ? "high" : "low") as "low" | "high";
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.toneMapping = ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
const camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.3, 320);
const casino = createCasino(scene, quality);
const town = createTown(scene, quality);

// [x, y, z, yaw, pitch]
const views: Record<string, [number, number, number, number, number]> = {
  exit: [0, 4, 44, 0, -0.08],
  downtown: [100, 2.5, 30, 0, 0.12],
  overview: [0, 150, 250, 0, -0.75],
  dealer: [60, 12, 50, 3.14, -0.35],
  strip: [0, 3, 230, 0, 0.0],
  suburb: [-100, 3, 120, -1.1, -0.05],
  park: [-110, 8, 230, -1.3, -0.2],
  inside: [0, 3, 12, 3.14, 0],
};
const cam = { p: new Vector3(), yaw: 0, pitch: 0 };
function go(v: string) { const a = views[v] ?? views.exit; cam.p.set(a[0], a[1], a[2]); cam.yaw = a[3]; cam.pitch = a[4]; }
go(params.get("view") ?? "exit");

const ui = document.getElementById("ui")!;
for (const k of Object.keys(views)) { const b = document.createElement("button"); b.textContent = k; b.onclick = () => go(k); ui.appendChild(b); }
const keys = new Set<string>();
addEventListener("keydown", (e) => keys.add(e.key.toLowerCase()));
addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
let drag = false;
addEventListener("pointerdown", () => (drag = true)); addEventListener("pointerup", () => (drag = false));
addEventListener("pointermove", (e) => { if (drag) { cam.yaw -= e.movementX * 0.004; cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch - e.movementY * 0.004)); } });
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

const info = document.getElementById("info")!;
let last = performance.now();
function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  const sp = (keys.has("shift") ? 60 : 15) * dt;
  const f = new Vector3(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)), r = new Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  if (keys.has("w")) cam.p.addScaledVector(f, sp); if (keys.has("s")) cam.p.addScaledVector(f, -sp);
  if (keys.has("d")) cam.p.addScaledVector(r, sp); if (keys.has("a")) cam.p.addScaledVector(r, -sp);
  if (keys.has("e")) cam.p.y += sp; if (keys.has("q")) cam.p.y = Math.max(0.5, cam.p.y - sp);
  camera.position.copy(cam.p); camera.quaternion.setFromEuler(new Euler(cam.pitch, cam.yaw, 0, "YXZ"));
  // the "viewer" is the spot on the ground the camera hovers over (in the game: the player)
  const viewer = { x: cam.p.x, z: cam.p.z };
  town.setOutside(!isIndoors(viewer.x, viewer.z));
  casino.update(now / 1000, dt);
  town.update(now / 1000, dt, viewer);
  renderer.render(scene, camera);
  info.textContent = `${quality} | calls ${renderer.info.render.calls} | tris ${renderer.info.render.triangles} | ${cam.p.x.toFixed(0)},${cam.p.z.toFixed(0)}`;
  (window as unknown as { stats: unknown }).stats = { calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
  requestAnimationFrame(frame);
}
frame();
void DEALERSHIP;
