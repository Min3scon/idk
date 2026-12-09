// Dev page for src/fx/juice.ts. Open /dev/juice.html (?rm=1 for reduce motion, ?fire=bigwin|huge|unhinged|loss|pops|streak|danger).
import { BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { createJuice } from "../src/fx/juice";

const q = new URLSearchParams(location.search);
const canvas = document.getElementById("view") as HTMLCanvasElement;
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new Scene();
scene.background = new Color(0x2a1640);
const camera = new PerspectiveCamera(55, 1, 0.1, 100);
scene.add(new HemisphereLight(0xfff1d6, 0x1b0f2e, 1.2));
const sun = new DirectionalLight(0xffffff, 1.5); sun.position.set(3, 6, 4); scene.add(sun);
const floor = new Mesh(new PlaneGeometry(30, 30), new MeshToonMaterial({ color: 0x1f6b3a }));
floor.rotation.x = -Math.PI / 2; scene.add(floor);
const cubes: Mesh[] = [];
for (let i = 0; i < 7; i++) {
  const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshToonMaterial({ color: [0xf2b632, 0x7a1730, 0x2bb3a3, 0xff3d7f][i % 4] }));
  m.position.set((i - 3) * 1.8, 0.5, -2 - (i % 2) * 2); scene.add(m); cubes.push(m);
}
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener("resize", resize); resize();

const juice = createJuice({ camera, root: document.getElementById("ui")!, reduceMotion: () => q.get("rm") === "1" });
let danger = false, streakN = 1, gameT = 0, last = performance.now();
const actions: Record<string, () => void> = {
  "+$40": () => juice.moneyPop(40),
  "+$1,250": () => juice.moneyPop(1250),
  "-$300": () => { juice.moneyPop(-300); juice.shake(0.3, 0.3); },
  "pops x5": () => [80, 120, -50, 300, 25].forEach((a, i) => setTimeout(() => juice.moneyPop(a), i * 90)),
  "shake": () => juice.shake(0.8, 0.8),
  "punch": () => juice.punch(-10, 0.5),
  "hitstop": () => juice.hitStop(250),
  "BIG $650": () => juice.bigWin(650, "Blackjack!"),
  "HUGE $2,400": () => juice.bigWin(2400, "Roulette: 17 black"),
  "UNHINGED $9,999": () => juice.bigWin(9999, "Mia hit the jackpot"),
  "OOF -$800": () => juice.bigLoss(800),
  "streak+": () => juice.streak(++streakN),
  "danger": () => { danger = !danger; juice.vignette(danger ? "danger" : "none"); },
};
const dev = document.getElementById("dev")!;
for (const [k, fn] of Object.entries(actions)) {
  const b = document.createElement("button"); b.textContent = k; b.onclick = fn; dev.appendChild(b);
}
const fire = q.get("fire");
const presets: Record<string, string[]> = {
  bigwin: ["BIG $650"], huge: ["HUGE $2,400"], unhinged: ["UNHINGED $9,999"], loss: ["OOF -$800"],
  pops: ["pops x5", "+$1,250"], streak: ["streak+", "streak+"], danger: ["danger", "-$300"],
};
if (fire) setTimeout(() => (presets[fire] ?? []).forEach((a) => actions[a]()), 300);

function loop(now: number) {
  const raw = Math.min(0.05, (now - last) / 1000); last = now;
  const dt = raw * juice.timeScale; gameT += dt;
  // "game" positions the camera every frame (slow orbit), then juice applies on top
  camera.position.set(Math.sin(gameT * 0.2) * 9, 4.5, Math.cos(gameT * 0.2) * 9);
  camera.lookAt(0, 0.5, -2);
  for (const c of cubes) c.rotation.y += dt;
  juice.update(raw);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
