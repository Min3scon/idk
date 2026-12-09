// Dev page: the dealership on its own. ?view=exterior|interior|ui  &q=high
import { AmbientLight, BoxGeometry, Color, DirectionalLight, Mesh, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { createDealership } from "../src/world/dealership";
import { openDealership } from "../src/ui/dealership";
import { DEALER, DEALERSHIP_COLLIDERS, dealerToWorld } from "../shared/dealership";
import { CARS } from "../shared/cars";
import type { Net } from "../src/net/types";
import type { RoomState, ServerMsg } from "../shared/protocol";

const params = new URLSearchParams(location.search);
const quality = (params.get("q") === "high" ? "high" : "low") as "low" | "high";
const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = quality === "high";
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = new Color(0x87c9ff);
scene.add(new AmbientLight(0xffffff, 1.2));
const sun = new DirectionalLight(0xffffff, 2.2); sun.position.set(40, 80, 30); scene.add(sun);
const ground = new Mesh(new PlaneGeometry(400, 400), new MeshToonMaterial({ color: 0x8fd16a }));
ground.rotation.x = -Math.PI / 2; ground.position.set(DEALER.cx, 0, DEALER.cz); scene.add(ground);
const camera = new PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);
const controls = new OrbitControls(camera, renderer.domElement);
const d = createDealership(scene, quality);
// stand-in car on the turntable
const car = new Mesh(new BoxGeometry(1.9, 1.1, 4.2), new MeshToonMaterial({ color: 0xff3b3b }));
car.position.y = 0.55; d.showcase.add(car);
if (params.get("colliders")) for (const c of DEALERSHIP_COLLIDERS) {
  const m = new Mesh(c.kind === "box" ? new BoxGeometry(c.maxX - c.minX, 0.3, c.maxZ - c.minZ) : new BoxGeometry(c.r * 2, 0.3, c.r * 2), new MeshToonMaterial({ color: 0xff00ff }));
  m.position.set(c.kind === "box" ? (c.minX + c.maxX) / 2 : c.x, 4, c.kind === "box" ? (c.minZ + c.maxZ) / 2 : c.z); scene.add(m);
}
const view = params.get("view") ?? "exterior";
const at = (lx: number, ly: number, lz: number) => { const p = dealerToWorld(DEALER, lx, lz); return [p.x, ly, p.z] as const; };
if (view === "interior") { camera.position.set(...at(4, 17, DEALER.D / 2 + 6)); controls.target.set(...at(0, 0, -3)); }
else if (view === "lot") { camera.position.set(DEALER.cx - 10, 40, DEALER.cz - 40); controls.target.set(DEALER.cx - 14, 0, DEALER.cz); }
else { camera.position.set(...at(-14, 10, DEALER.D / 2 + 20)); controls.target.set(...at(-4, 2, 0)); }
controls.update();

// fake Net: money 2500, one parked car
const state = { code: "DEV", phase: "playing", money: 2500, target: 6000, round: 2, roundEndsAt: 0, savings: 0, event: null, brokeMode: false,
  stats: { won: 0, lost: 0, peak: 0, challenges: 0 }, bestRound: 0, endReason: "", hostId: "me",
  players: [{ id: "me", name: "Dev" }], tables: [],
  cars: [{ id: "c1", model: "sedan", color: "#5ad1ff", x: 0, z: 0, ry: 0, driver: null, passengers: [] }] } as unknown as RoomState;
const subs: Record<string, ((m: ServerMsg) => void)[]> = {};
const emit = (m: ServerMsg) => (subs[m.t] ?? []).forEach((f) => f(m));
let n = 2;
const net: Net = {
  myId: "me", state, challenges: [], status: "online", serverNow: () => Date.now(),
  send(msg) {
    console.log("send", msg);
    if (msg.t === "buy_car") {
      const spec = CARS.find((c) => c.model === msg.model)!;
      if (state.money < spec.price) return emit({ t: "error", msg: "Not enough money." });
      state.money -= spec.price;
      const car = { id: "c" + n++, model: msg.model, color: msg.color, x: 0, z: 0, ry: 0, driver: null, passengers: [] };
      state.cars.push(car); emit({ t: "car", car });
    } else if (msg.t === "sell_car") {
      const i = state.cars.findIndex((c) => c.id === msg.car); if (i < 0) return;
      const [car] = state.cars.splice(i, 1); state.money += Math.floor(CARS.find((c) => c.model === car.model)!.price / 2); emit({ t: "car", car, gone: true });
    }
  },
  on(t, cb) { (subs[t] ??= []).push(cb as (m: ServerMsg) => void); return () => { subs[t] = subs[t].filter((f) => f !== cb); }; },
  onStatus: () => () => {},
};
let ui: ReturnType<typeof openDealership> | null = null;
const open = () => { ui ??= openDealership(document.getElementById("hud")!, net, () => { ui = null; }, {
  onPreview: (model, color) => { (car.material as MeshToonMaterial).color.set(color); car.scale.z = model === "limo" ? 1.7 : 1; },
  onSay: (t) => d.say(t) }); };
if (view === "ui") open();
const bar = document.getElementById("ui")!;
const btn = (l: string, f: () => void) => { const b = document.createElement("button"); b.textContent = l; b.onclick = f; bar.append(b); };
btn("open UI", open);
btn("say", () => d.say("Every car comes with at least one wheel!"));
const info = document.getElementById("info")!;
function frame() {
  const t = performance.now() / 1000;
  d.update(t, 1 / 60); ui?.update(); controls.update();
  renderer.render(scene, camera);
  info.textContent = `${quality} | draw calls: ${renderer.info.render.calls} | tris: ${renderer.info.render.triangles}`;
  requestAnimationFrame(frame);
}
frame();
if (params.get("talk")) setTimeout(() => d.say("Kick the tyres! Gently. They're load-bearing."), 200);
