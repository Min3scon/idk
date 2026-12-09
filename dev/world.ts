import { PerspectiveCamera, Scene, Vector3, WebGLRenderer, PCFSoftShadowMap, ACESFilmicToneMapping } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createCasino } from "../src/world/casino";
import { createEffects } from "../src/world/effects";
import { TABLES, PORTALS, SPAWN, ARENA } from "../shared/layout";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "high" ? "high" : "low") as "low" | "high";
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = quality === "high";
renderer.shadowMap.type = PCFSoftShadowMap;
renderer.toneMapping = ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
const camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 200);
const controls = new OrbitControls(camera, renderer.domElement);
const casino = createCasino(scene, quality);
const fx = createEffects(scene, quality);

function look(x: number, z: number) { controls.target.set(x, 0, z); camera.position.set(x, 9, z + 8.5); controls.update(); }
const views: Record<string, [number, number]> = { blackjack: [-8, -2], roulette: [7, -4], entrance: [SPAWN.x, SPAWN.z - 2], arena: [ARENA.spawn.x + 8, 0], overview: [0, -2] };
const v = params.get("view") ?? "blackjack";
look(...(views[v] ?? views.blackjack));
if (v === "overview") camera.position.set(0, 30, 26);

const ui = document.getElementById("ui")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.appendChild(b); };
for (const k of Object.keys(views)) btn("view " + k, () => look(...views[k]));
let serverNow = 0;
btn("roulette spin", () => { const r = Math.floor(Math.random() * 37); casino.setRoulette("roulette-1", "spinning", r, serverNow + 5000, serverNow); setTimeout(() => casino.setRoulette("roulette-1", "result", r, 0, 0), 5000); });
btn("roulette betting", () => casino.setRoulette("roulette-1", "betting", null, 0, 0));
const deal = () => casino.setBlackjackCards("bj-1", [[0, 22], [], [51, 13, 7], [-1, -1], [12]], [26, -1]);
btn("deal cards", deal);
btn("clear cards", () => casino.setBlackjackCards("bj-1", [[], [], [], [], []], []));
btn("dealer say", () => casino.dealerSay("bj-1", "Hit me? No, YOU hit."));
btn("highlight bj-1", () => casino.highlight("bj-1"));
btn("highlight chicken", () => casino.highlight("chicken"));
btn("highlight none", () => casino.highlight(null));
btn("coins", () => fx.coinBurst(new Vector3(-8, 1.2, 0), 40));
btn("confetti", () => fx.confetti(new Vector3(7, 2, -2)));

const info = document.getElementById("info")!;
let last = performance.now();
function frame() {
  const nowMs = performance.now(); const dt = Math.min(0.05, (nowMs - last) / 1000); last = nowMs; serverNow += dt * 1000;
  casino.update(nowMs / 1000, dt); fx.update(dt); controls.update();
  renderer.render(scene, camera);
  info.textContent = `${quality} | draw calls: ${renderer.info.render.calls} | tris: ${renderer.info.render.triangles}`;
  requestAnimationFrame(frame);
}
frame();
if (params.get("demo")) {
  deal(); casino.dealerSay("bj-1", "Hit me? No, YOU hit."); casino.highlight(v === "roulette" ? "roulette-1" : v === "entrance" ? "meatball" : "bj-1");
  casino.setRoulette("roulette-1", "spinning", 17, 2500, 0);
  setTimeout(() => casino.setRoulette("roulette-1", "result", 17, 0, 0), 2600);
  fx.coinBurst(new Vector3(views[v][0], 1.2, views[v][1] + 2), 40); fx.confetti(new Vector3(views[v][0], 2, views[v][1] + 2));
}
(window as unknown as { PORTALS: unknown; TABLES: unknown }).PORTALS = PORTALS; void TABLES;
