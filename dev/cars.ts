// Dev page for vehicles: ?view=lineup (orbit the 7 cars) or default drive mode (WASD/arrows, Space, H, L lights, 1-7 pick car).
// ?shot=turn scripts a hard right turn for screenshots. Uses the real manager with a fake "server" (local echo).
import { ACESFilmicToneMapping, AmbientLight, BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CARS } from "../shared/cars";
import type { Collider } from "../shared/colliders";
import type { CarState, ClientMsg } from "../shared/protocol";
import { toon } from "../src/world/materials";
import { createVehicles } from "../src/vehicles/manager";
import { readDrive } from "../src/vehicles/drive-input";
import { ActionMap } from "../src/input";

// Keys -> actions for this page (the game uses src/input.ts Input, which also needs the touch DOM).
const keys = new ActionMap();
addEventListener("keydown", (e) => { if (!e.repeat) keys.keyDown(e.code); });
addEventListener("keyup", (e) => keys.keyUp(e.code));
import { chaseCamera } from "../src/vehicles/camera";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "high" ? "high" : "low") as "low" | "high";
const view = params.get("view") ?? "drive";
const shot = params.get("shot");
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = new Color(0x8fd3ff);
scene.add(new HemisphereLight(0xffffff, 0x557744, 1.4), new AmbientLight(0xffffff, 0.4));
const sun = new DirectionalLight(0xffffff, 2.2);
sun.position.set(20, 40, 15); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40 });
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun);
const ground = new Mesh(new PlaneGeometry(400, 400), toon(0x6fbf5a));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

// obstacles
const boxes: Collider[] = [
  { kind: "box", minX: -30, maxX: 30, minZ: 40, maxZ: 41 },
  { kind: "box", minX: 20, maxX: 22, minZ: -10, maxZ: 30 },
  { kind: "box", minX: -14, maxX: -10, minZ: 15, maxZ: 19 },
  { kind: "circle", x: 6, z: 22, r: 0.4 },
];
for (const b of boxes) {
  const m = b.kind === "box"
    ? new Mesh(new BoxGeometry(b.maxX - b.minX, 1.5, b.maxZ - b.minZ), toon(0xff8fb8))
    : new Mesh(new BoxGeometry(b.r * 2, 2.5, b.r * 2), toon(0xffc83d));
  if (b.kind === "box") m.position.set((b.minX + b.maxX) / 2, 0.75, (b.minZ + b.maxZ) / 2); else m.position.set(b.x, 1.25, b.z);
  m.castShadow = true; scene.add(m);
}

const camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 500);
const t0 = performance.now();
const sent: ClientMsg[] = [];
const vehicles = createVehicles(scene, quality, {
  send: (m) => { sent.push(m); if (m.t === "honk" && driving) vehicles.honk(driving); },
  myId: () => "me", serverNow: () => performance.now() - t0,
  collide: () => boxes, bounds: { minX: -150, maxX: 150, minZ: -150, maxZ: 150 },
});
const states: CarState[] = CARS.map((c, i) => ({ id: `car${i}`, model: c.model, color: c.colors[0], x: -15 + i * 5, z: 0, ry: 0, driver: null, passengers: [] }));
for (const s of states) vehicles.apply(s);
let driving: string | null = null;
function drive(i: number) {
  if (driving) { const s = states.find((x) => x.id === driving)!; const me = vehicles.myCar()!; Object.assign(s, { driver: null, x: me.x, z: me.z, ry: me.ry }); vehicles.apply({ ...s }); }
  driving = states[i].id; states[i].driver = "me"; vehicles.apply({ ...states[i] });
}
const ui = document.getElementById("ui")!, info = document.getElementById("info")!;
CARS.forEach((c, i) => { const b = document.createElement("button"); b.textContent = `${i + 1} ${c.name}`; b.onclick = () => drive(i); ui.appendChild(b); });
let lights = false;
addEventListener("keydown", (e) => {
  if (e.code === "KeyL") vehicles.setLights((lights = !lights));
  const n = Number(e.key); if (n >= 1 && n <= 7) drive(n - 1);
});

let controls: OrbitControls | null = null;
if (view === "lineup") {
  controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 1, 0); camera.position.set(2, 10, 24); controls.update(); vehicles.setLights(lights = true);
} else drive(Number(params.get("car") ?? 4));

let last = performance.now(), simT = 0;
function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; simT += dt;
  keys.update();
  let input = readDrive(keys);
  if (shot === "turn") input = { throttle: 1, steer: simT > 2 ? 1 : 0, brake: simT > 2.6 && simT < 3.0, honk: false };
  vehicles.update(dt, driving ? input : undefined);
  const me = vehicles.myCar();
  if (me && !controls) {
    const len = CARS.find((c) => c.model === vehicles.state(me.id)!.model)!.length;
    chaseCamera(camera, me, dt, 0, len);
  }
  controls?.update();
  if (me) info.textContent = `${me.id} x ${me.x.toFixed(1)} z ${me.z.toFixed(1)} v ${me.speed.toFixed(1)} m/s  impact ${vehicles.takeImpact().toFixed(1)}  sent ${sent.length}`;
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
(window as unknown as { ready: boolean }).ready = true;
