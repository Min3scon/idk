// Dev page for the casino jobs: open /dev/jobs.html with `npx vite`. Third-person camera, fake Net for the job board.
import { AmbientLight, BoxGeometry, CapsuleGeometry, Color, DirectionalLight, Mesh, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { ARENA } from "../shared/layout";
import type { ChallengeKind } from "../shared/protocol";
import { startChallenge, type ChallengeCtx, type ChallengeRun } from "../src/challenges/index";
import { openJobBoard } from "../src/ui/job-board";
import type { Net } from "../src/net/types";
import type { ChallengeInfo } from "../shared/protocol";

const renderer = new WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
document.body.prepend(renderer.domElement);
const scene = new Scene();
scene.background = new Color(0x2a1446);
const camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 200);
scene.add(new AmbientLight(0xffffff, 1.2));
const sun = new DirectionalLight(0xffffff, 2);
sun.position.set(50, 20, 10);
scene.add(sun);
addEventListener("resize", () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// arena floor + walls
const w = ARENA.maxX - ARENA.minX;
const d = ARENA.maxZ - ARENA.minZ;
const floor = new Mesh(new PlaneGeometry(w, d), new MeshToonMaterial({ color: 0x2e7d4f }));
floor.rotation.x = -Math.PI / 2;
floor.position.set((ARENA.minX + ARENA.maxX) / 2, 0, 0);
scene.add(floor);
const wallMat = new MeshToonMaterial({ color: 0xa855f7 });
for (const [x, z, sx, sz] of [
  [ARENA.minX, 0, 0.5, d],
  [ARENA.maxX, 0, 0.5, d],
  [(ARENA.minX + ARENA.maxX) / 2, ARENA.minZ, w, 0.5],
  [(ARENA.minX + ARENA.maxX) / 2, ARENA.maxZ, w, 0.5],
]) {
  const m = new Mesh(new BoxGeometry(sx, 1.2, sz), wallMat);
  m.position.set(x, 0.6, z);
  scene.add(m);
}

const avatar = new Mesh(new CapsuleGeometry(0.4, 0.8, 4, 10), new MeshToonMaterial({ color: 0x5ad1ff }));
scene.add(avatar);

const keys = new Set<string>();
addEventListener("keydown", (e) => keys.add(e.code));
addEventListener("keyup", (e) => keys.delete(e.code));
const input = { x: 0, y: 0 };
const player = { x: ARENA.spawn.x, z: ARENA.spawn.z, ry: 0, speed: 0 };
let flopT = 0;
const hud = document.getElementById("hud")!;
const out = document.getElementById("out")!;
let run: ChallengeRun | null = null;

function start(kind: ChallengeKind) {
  run?.dispose();
  const ctx: ChallengeCtx = {
    scene, player, input, hud,
    seed: (Math.random() * 2 ** 31) | 0,
    emergency: (document.getElementById("emg") as HTMLInputElement).checked,
    onFlop: () => (flopT = 0.8),
  };
  run = startChallenge(kind, ctx);
  out.textContent = "";
}
for (const b of document.querySelectorAll<HTMLButtonElement>("button[data-k]")) b.onclick = () => (b.blur(), start(b.dataset.k as ChallengeKind));
(window as unknown as { startChallenge: typeof start; devInput: typeof input }).startChallenge = start;
(window as unknown as { devInput: typeof input }).devInput = input;

let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (keys.size) {
    let x = 0, y = 0;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) x -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) x += 1;
    if (keys.has("KeyW") || keys.has("ArrowUp")) y -= 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) y += 1;
    const l = Math.hypot(x, y) || 1;
    input.x = x / l;
    input.y = y / l;
  } else if (!(window as unknown as { scripted?: boolean }).scripted) {
    input.x = input.y = 0;
  }
  if (run) {
    run.update(dt);
    out.textContent = run.objective;
    if (run.done) {
      out.textContent = `score: ${run.score.toFixed(2)}`;
      run.dispose();
      run = null;
    }
  }
  if (flopT > 0) flopT -= dt;
  avatar.position.set(player.x, 0.8, player.z);
  avatar.rotation.set(flopT > 0 ? Math.PI / 2 : 0, player.ry, flopT > 0 ? flopT * 10 : 0);
  // third-person: behind and above the player, looking ahead (fixed yaw facing -Z like the game camera)
  camera.position.set(player.x, 4.2, player.z + 6.5);
  camera.lookAt(player.x, 1.2, player.z - 2);
  renderer.render(scene, camera);
});

// ---- fake Net for the job board ----
const now = Date.now();
const challenges: ChallengeInfo[] = [
  { kind: "vault", name: "Vault Run", maxReward: 450, readyAt: now },
  { kind: "lasers", name: "Laser Grid", maxReward: 400, readyAt: now + 23_000 },
  { kind: "courier", name: "Chip Courier", maxReward: 400, readyAt: now },
  { kind: "counter", name: "Count the Shoe", maxReward: 250, readyAt: now },
];
const fakeNet = {
  myId: "me",
  state: { phase: "playing", round: 1, brokeMode: false, players: [{ id: "me", name: "You", x: 0, z: 0, connected: true }, { id: "b", name: "Bea", x: 50, z: 0, connected: true }] },
  challenges,
  serverNow: () => Date.now(),
  status: "online",
  send() {},
  on: () => () => {},
  onStatus: () => () => {},
} as unknown as Net;
let closeBoard: (() => void) | null = null;
const showBoard = () => {
  closeBoard?.();
  closeBoard = openJobBoard(document.body, fakeNet, {
    busy: () => ({ courier: "Bea" }),
    onPick: (k) => (closeBoard?.(), (closeBoard = null), start(k)),
    onClose: () => (closeBoard?.(), (closeBoard = null)),
  });
};
document.getElementById("board")!.onclick = showBoard;
(window as unknown as { showBoard: typeof showBoard }).showBoard = showBoard;
