import { AmbientLight, DirectionalLight, HemisphereLight, Mesh, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer, Color, ACESFilmicToneMapping } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createMachines3D } from "../src/world/machines3d";
import { createProps } from "../src/world/props";
import { toon } from "../src/world/materials";
import { FLOOR, TABLES } from "../shared/layout";
import type { MachineDetail, MachineTable } from "../shared/protocol";
import { crashPoint, cupsFinal } from "../shared/tables/machines";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "high" ? "high" : "low") as "low" | "high";
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = new Color(0x1a0d2a);
scene.add(new HemisphereLight(0xffffff, 0x553366, 1.4), new AmbientLight(0xffffff, 0.4));
const sun = new DirectionalLight(0xffffff, 2); sun.position.set(5, 12, 8); scene.add(sun);
const floor = new Mesh(new PlaneGeometry(FLOOR.maxX - FLOOR.minX, FLOOR.maxZ - FLOOR.minZ), toon(0x5b2a86));
floor.rotation.x = -Math.PI / 2; scene.add(floor);

const camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 200);
const controls = new OrbitControls(camera, renderer.domElement);
const look = (x: number, z: number) => { controls.target.set(x, 1, z); camera.position.set(x, 9, z + 8.5); controls.update(); };

const machines = createMachines3D(scene, quality);
const props = createProps(scene, quality);
const ui = document.getElementById("ui")!, info = document.getElementById("info")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.appendChild(b); };

const t0 = performance.now();
const now = () => performance.now() - t0;
const cards: Record<string, number> = {};
const rnd = (n: number) => Math.floor(Math.random() * n);
function fake(id: string, game: MachineDetail["game"]) {
  let detail: MachineDetail;
  const card = cards[id] ?? 7;
  if (game === "slots") detail = { game, reels: [rnd(7), rnd(7), rnd(7)] };
  else if (game === "coinflip") detail = { game, side: Math.random() < 0.5 ? "heads" : "tails", pick: "heads" };
  else if (game === "wheel") { const s = rnd(12); detail = { game, segment: s, multiplier: 0 }; }
  else if (game === "highlow") { const to = 1 + rnd(13); detail = { game, from: card, to, guess: "higher" }; cards[id] = to; }
  else if (game === "plinko") { const path = Array.from({ length: 8 }, () => rnd(2)); const slot = path.reduce((a, b) => a + b, 0); detail = { game, path, slot, multiplier: 0 }; }
  else if (game === "crash") detail = { game, crash: crashPoint(Math.random()), target: 2 };
  else if (game === "cups") { const start = rnd(3), swaps = Array.from({ length: 8 }, () => rnd(3)); detail = { game, start, swaps, ball: cupsFinal(start, swaps), pick: rnd(3) }; }
  else detail = { game, dice: [1 + rnd(6), 1 + rnd(6)], over: 7 };
  const table: MachineTable = { kind: "machine", id, game, seats: [null], last: { playerId: "p", amount: 10, payout: 0, detail, at: now() }, card: cards[id] ?? card, busyUntil: 0 };
  machines.apply(table, now());
  info.dataset.last = `${id}: ${JSON.stringify(detail)}`;
}
const views: Record<string, [number, number]> = { overview: [0, 0], slots: [13, -12.6], wheel: [0, -12.4], coinflip: [15, 3], highlow: [-15, -5], dice: [15, -4], plinko: [-14, -22], crash: [11, 13], cups: [-28, 4], entrance: [0, 11], chicken: [-14, 11], waiter: [6, 8], cat: [-15.5, 1.5] };
for (const [k, v] of Object.entries(views)) btn("view " + k, () => { look(...v); if (k === "overview") camera.position.set(0, 30, 26); });
for (const s of TABLES) if (s.kind === "machine" && s.game) { const g = s.game; btn(`play ${s.id}`, () => fake(s.id, g)); }
btn("play all", () => { for (const s of TABLES) if (s.kind === "machine" && s.game) fake(s.id, s.game); });
const v = params.get("view") ?? "overview";
look(...(views[v] ?? views.overview));
if (v === "overview") camera.position.set(0, 30, 26);
Object.assign(window, { fake });
(window as unknown as { fake: typeof fake; playAll: () => void }).playAll = () => { for (const s of TABLES) if (s.kind === "machine" && s.game) fake(s.id, s.game); };

let last = performance.now();
renderer.setAnimationLoop(() => {
  const n = performance.now(), dt = (n - last) / 1000; last = n;
  const t = (n - t0) / 1000;
  machines.update(t, dt, now());
  props.update(t, dt);
  renderer.render(scene, camera);
  info.textContent = `calls ${renderer.info.render.calls} tris ${renderer.info.render.triangles} ${info.dataset.last ?? ""}`;
});
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
