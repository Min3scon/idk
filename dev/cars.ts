// Dev page for cars: every model parked on a lot (orbit with the mouse), toggles for head / brake / reverse lights,
// siren, damage, broken windows and night, and a drivable test car with the chase camera (pick a model, press Drive).
// Driving: WASD/arrows, Space handbrake (gas + Space at a standstill = burnout), H honk. Crash into the lot for damage.
// URL: ?q=high, ?car=<model> (start driving), ?night=1&head=1&brake=1&reverse=1&siren=1&damage=0.9 (start toggles).
import { ACESFilmicToneMapping, AmbientLight, BoxGeometry, Color, DirectionalLight, HemisphereLight, Mesh, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CARS, carSpec, type CarModel, type CarSpec } from "../shared/cars";
import type { Collider } from "../shared/colliders";
import { toon } from "../src/world/materials";
import { createCarMesh, type CarMesh } from "../src/vehicles/models";
import { createCarSim, type CarSim } from "../src/vehicles/physics";
import { readDrive } from "../src/vehicles/drive-input";
import { ActionMap } from "../src/input";
import { chaseCamera } from "../src/vehicles/camera";
import { playBonk, playHonk, startEngine, startSiren, startSkid, type Engine } from "../src/vehicles/sound";

const params = new URLSearchParams(location.search);
const quality = params.get("q") === "high" ? "high" : "low";
const flag = (k: string) => params.get(k) === "1";
const opts = { head: flag("head"), brake: flag("brake"), reverse: flag("reverse"), siren: flag("siren"), night: flag("night"), damage: Number(params.get("damage") ?? 0) };

const keys = new ActionMap();
addEventListener("keydown", (e) => { if (!e.repeat) keys.keyDown(e.code); });
addEventListener("keyup", (e) => keys.keyUp(e.code));
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
const hemi = new HemisphereLight(0xffffff, 0x557744, 1.4), amb = new AmbientLight(0xffffff, 0.4), sun = new DirectionalLight(0xffffff, 2.2);
sun.position.set(20, 40, 15); sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40 });
sun.shadow.mapSize.set(2048, 2048);
scene.add(hemi, amb, sun);
const ground = new Mesh(new PlaneGeometry(400, 400), toon(0x6fbf5a));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const lotPad = new Mesh(new PlaneGeometry(48, 30), toon(0x5a5466));
lotPad.rotation.x = -Math.PI / 2; lotPad.position.set(0, 0.01, -5); lotPad.receiveShadow = true; scene.add(lotPad);

// the lot: two rows, colliders so the test car can crash into them
const colliders: Collider[] = [{ kind: "box", minX: -60, maxX: 60, minZ: 40, maxZ: 41 }, { kind: "circle", x: 8, z: 22, r: 0.4 }];
const lot: { spec: CarSpec; mesh: CarMesh }[] = [];
const rows = [CARS.slice(0, 10), CARS.slice(10)];
rows.forEach((row, ri) => {
  const gap = 1.3, total = row.reduce((s, c) => s + c.width, 0) + gap * (row.length - 1);
  let x = -total / 2;
  const z = ri === 0 ? 0 : -13;
  for (const spec of row) {
    const mesh = createCarMesh(spec.model, spec.colors[0], quality);
    mesh.root.position.set(x + spec.width / 2, 0, z);
    scene.add(mesh.root);
    lot.push({ spec, mesh });
    colliders.push({ kind: "box", minX: x, maxX: x + spec.width, minZ: z - spec.length / 2, maxZ: z + spec.length / 2 });
    x += spec.width + gap;
  }
});
for (const c of colliders) if (c.kind === "circle") { const m = new Mesh(new BoxGeometry(0.8, 2.5, 0.8), toon(0xffc83d)); m.position.set(c.x, 1.25, c.z); scene.add(m); }
const wall = new Mesh(new BoxGeometry(120, 1.5, 1), toon(0xff8fb8)); wall.position.set(0, 0.75, 40.5); scene.add(wall);

const camera = new PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 500);
addEventListener("resize", () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 1, -6); camera.position.set(0, 16, 26); controls.update();

// --- test car
let drive: { spec: CarSpec; sim: CarSim; mesh: CarMesh; engine: Engine | null } | null = null;
const skid = { s: null as ReturnType<typeof startSkid>, siren: null as ReturnType<typeof startSiren> };
function startDrive(model: CarModel) {
  stopDrive();
  const spec = carSpec(model)!, mesh = createCarMesh(model, spec.colors[0], quality);
  const sim = createCarSim(spec, { x: 0, z: 16, ry: Math.PI, bounds: { minX: -150, maxX: 150, minZ: -150, maxZ: 150 } });
  scene.add(mesh.root);
  drive = { spec, sim, mesh, engine: startEngine(model) };
  skid.s ??= startSkid();
  controls.enabled = false;
}
function stopDrive() {
  if (!drive) return;
  scene.remove(drive.mesh.root); drive.mesh.dispose(); drive.engine?.stop();
  skid.siren?.stop(); skid.siren = null;
  drive = null; controls.enabled = true;
}

// --- UI
const ui = document.getElementById("ui")!, info = document.getElementById("info")!;
const button = (label: string, on: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = on; ui.appendChild(b); return b; };
const toggles: [keyof typeof opts, string][] = [["head", "Headlights"], ["brake", "Brake"], ["reverse", "Reverse"], ["siren", "Siren"], ["night", "Night"]];
for (const [k, label] of toggles) {
  const b = button(label, () => { (opts[k] as boolean) = !opts[k]; b.classList.toggle("on", !!opts[k]); applyLot(); });
  b.classList.toggle("on", !!opts[k]);
}
const dmg = document.createElement("input");
Object.assign(dmg, { type: "range", min: "0", max: "1", step: "0.05", value: String(opts.damage), title: "damage" });
dmg.oninput = () => { opts.damage = Number(dmg.value); applyLot(); };
ui.append(" damage ", dmg);
button("Break a window", () => { for (const { mesh } of lot) mesh.setWindowBroken(Math.floor(Math.random() * mesh.windowCount)); });
button("Fix all", () => { opts.damage = 0; dmg.value = "0"; for (const { mesh } of lot) for (let i = 0; i < mesh.windowCount; i++) mesh.setWindowBroken(i, false); applyLot(); });
const pick = document.createElement("select");
for (const c of CARS) pick.add(new Option(`${c.name} (${c.model})`, c.model));
ui.append(pick);
button("Drive", () => { startDrive(pick.value as CarModel); pick.blur(); });
button("Back to lot", stopDrive);

function applyLot() {
  scene.background = new Color(opts.night ? 0x141432 : 0x8fd3ff);
  hemi.intensity = opts.night ? 0.25 : 1.4; amb.intensity = opts.night ? 0.1 : 0.4; sun.intensity = opts.night ? 0.15 : 2.2;
  for (const { mesh } of lot) {
    mesh.setLights({ head: opts.head || opts.night, brake: opts.brake, reverse: opts.reverse, siren: opts.siren });
    mesh.setDamage(opts.damage);
  }
}
applyLot();
const startCar = params.get("car");
if (startCar && carSpec(startCar)) startDrive(startCar as CarModel);
addEventListener("keydown", (e) => { if (e.code === "KeyH" && drive) playHonk(drive.spec.model); });

const drawCalls = (m: CarMesh) => { let n = 0; m.root.traverseVisible((o) => { if ((o as Mesh).isMesh) n++; }); return n; };
let last = performance.now();
function frame() {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
  for (const { mesh } of lot) mesh.setWheelSpin(opts.reverse ? -2 : 0, dt);
  if (drive) {
    keys.update();
    const { sim, mesh, spec } = drive, input = readDrive(keys);
    if (sim.step(dt, input, () => colliders) > 0) playBonk(sim.impact);
    mesh.root.position.set(sim.x, 0, sim.z);
    mesh.root.rotation.y = sim.ry;
    mesh.bodyRoll.rotation.set(-Math.max(-0.08, Math.min(0.08, (input.throttle * spec.accel) / 200)), 0, Math.max(-0.1, Math.min(0.1, sim.yawRate * sim.speed * 0.006)));
    mesh.setWheelSpin(sim.wheelSpeed, dt);
    mesh.setSteer(sim.steerAngle);
    mesh.setDamage(sim.damage);
    mesh.setLights({ head: opts.head || opts.night, brake: sim.braking, reverse: sim.reversing, siren: opts.siren });
    drive.engine?.set(sim.speed, spec.topSpeed, Math.max(0, input.throttle));
    skid.s?.set(sim.skidding ? Math.min(1, Math.abs(sim.slip) / 6 + (sim.burnout ? 0.6 : 0.2)) : 0);
    if (opts.siren && spec.class === "emergency" && !skid.siren) { skid.siren = startSiren(spec.model); skid.siren?.setVolume(1); }
    if (!opts.siren && skid.siren) { skid.siren.stop(); skid.siren = null; }
    chaseCamera(camera, sim, dt, 0, spec.length);
    info.textContent = `${spec.model} v ${sim.speed.toFixed(1)} m/s slip ${sim.slip.toFixed(1)} dmg ${sim.damage.toFixed(2)}${sim.burnout ? " BURNOUT" : ""}  draw calls: this car ${drawCalls(mesh)}, frame ${renderer.info.render.calls}`;
  } else {
    controls.update();
    info.textContent = `${lot.length} models  draw calls: max per car ${Math.max(...lot.map((l) => drawCalls(l.mesh)))}, frame ${renderer.info.render.calls}`;
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
frame();
(window as unknown as { ready: boolean }).ready = true;
