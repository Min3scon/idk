// Dev page: the 3D roulette wheel driven through betting -> spinning -> result with a fake server clock.
// ?manual=1 stops the auto loop; Playwright then drives window.rl.step(ms) and reads window.rl.sample().
import { Mesh, PerspectiveCamera, Scene, SphereGeometry, Vector3, WebGLRenderer } from "three";
import { createCasino } from "../src/world/casino";
import { TABLES } from "../shared/layout";
import { RL_BET_MS, RL_RESULT_MS, RL_SPIN_MS } from "../shared/tables/roulette";

const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const params = new URLSearchParams(location.search);
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new Scene();
const camera = new PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 200);
const casino = createCasino(scene, "low");
const spot = TABLES.find((t) => t.id === "roulette-1")!;
camera.position.set(spot.x, 4.2, spot.z + 2.2);
camera.lookAt(spot.x, 0.9, spot.z);

// Find this table's ball: the 0.06-radius sphere whose parent is the wheel group centred on the table.
let ball: Mesh | null = null;
scene.traverse((o) => {
  if (o instanceof Mesh && o.geometry instanceof SphereGeometry && o.geometry.parameters.radius === 0.06 && o.parent && Math.hypot(o.parent.position.x - spot.x, o.parent.position.z - spot.z) < 0.01) ball = o;
});

// Fake server: a cycle of betting -> spinning -> result, with a fixed result sequence.
let server = 0;                // fake server ms
let local = 0;                 // local seconds passed to casino.update
const results = [17, 0, 32, 26, 5, 36];
function tableAt(ms: number) {
  const cycle = RL_BET_MS + RL_SPIN_MS + RL_RESULT_MS;
  const k = Math.floor(ms / cycle), into = ms - k * cycle;
  const result = results[k % results.length];
  const prev = k > 0 ? results[(k - 1) % results.length] : null;
  if (into < RL_BET_MS) return { phase: "betting" as const, result: prev, deadline: k * cycle + RL_BET_MS };
  if (into < RL_BET_MS + RL_SPIN_MS) return { phase: "spinning" as const, result, deadline: k * cycle + RL_BET_MS + RL_SPIN_MS };
  return { phase: "result" as const, result, deadline: (k + 1) * cycle };
}
function step(ms: number, skew = 0) {
  server += ms; local += ms / 1000;
  const t = tableAt(server);
  casino.setRoulette("roulette-1", t.phase, t.result, t.deadline, server + skew); // called every frame, like main.ts
  casino.update(local, ms / 1000);
  renderer.render(scene, camera);
  return t;
}
function sample() {
  const b = ball!;
  const rel = Math.atan2(-b.position.z, b.position.x);
  const idx = ((Math.floor((rel / (Math.PI * 2)) * 37) % 37) + 37) % 37;
  const w = b.getWorldPosition(new Vector3());
  const t = tableAt(server);
  return {
    server, phase: t.phase, result: t.result, deadline: t.deadline, remMs: t.deadline - server,
    visible: b.visible, pocket: WHEEL[idx], relAngle: rel, r: Math.hypot(b.position.x, b.position.z), y: b.position.y,
    worldAngle: Math.atan2(-(w.z - spot.z), w.x - spot.x), wheelRot: b.parent!.rotation.y,
  };
}
// Jump the clock without rendering in between (a late joiner arriving at time ms).
function jump(ms: number) { server = ms; }
(window as unknown as { rl: unknown }).rl = { step, sample, jump, RL_BET_MS, RL_SPIN_MS, RL_RESULT_MS };

const info = document.getElementById("info")!;
const ui = document.getElementById("ui")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.appendChild(b); };
btn("skip to spin", () => { const c = RL_BET_MS + RL_SPIN_MS + RL_RESULT_MS; server = Math.floor(server / c) * c + RL_BET_MS - 1000; });
if (!params.get("manual")) {
  let last = performance.now();
  const frame = () => {
    const n = performance.now(); const dt = Math.min(50, n - last); last = n;
    step(dt);
    const s = sample();
    info.textContent = `${s.phase} ${Math.ceil(s.remMs / 1000)}s  result=${s.result}  ball pocket=${s.pocket}`;
    requestAnimationFrame(frame);
  };
  frame();
}
