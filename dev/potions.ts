// Dev line-up (EMP2): one avatar per potion strength 1..5, then the crash and the headache, side by side so the side
// effects can be compared. ?view=front|side|back|three, ?walk=1 walks them in place. Open /dev/potions.html on the dev server.
import { AmbientLight, Color, DirectionalLight, Mesh, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { COLORS, HATS, OUTFITS } from "../shared/cosmetics";
import { STRENGTH, sideEffects, sideNames, type EffectId } from "../shared/potions";
import { createAvatar } from "../src/avatar/avatar";
import { acheLook, crashLook, lookFor, type PotionLook } from "../src/avatar/potion-look";

const q = new URLSearchParams(location.search);
const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = new Color("#8fc8ff");
const cam = new PerspectiveCamera(35, 1, 0.1, 200);
scene.add(new AmbientLight(0xffffff, 1.4));
const sun = new DirectionalLight(0xffffff, 2.2);
sun.position.set(4, 8, 6);
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(80, 80), new MeshToonMaterial({ color: "#4a4458" }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const FX: EffectId[][] = [["burps"], ["burps", "glowing", "zoomies"], ["bouncy", "glowing", "moonwalk", "giggly"], ["burps", "toast", "zoomies", "giggly"], ["glowing", "zoomies", "dragon"]];
const looks: [string, PotionLook][] = [
  ["sober", null as unknown as PotionLook],
  ...FX.map((fx, i): [string, PotionLook] => [`${i + 1} ${STRENGTH[i + 1]}`, lookFor(fx, false, i + 1)]),
  ["crash", crashLook(false)], ["big crash", crashLook(true)], ["headache", acheLook()],
];
const GAP = 1.25, x0 = -((looks.length - 1) * GAP) / 2;
const avs = looks.map(([, l], i) => {
  const a = createAvatar({ color: COLORS[(i * 3 + 1) % COLORS.length], hat: HATS[(i + 2) % HATS.length].id, outfit: OUTFITS[i % OUTFITS.length].id, accessory: "none" }, "high");
  a.root.position.x = x0 + i * GAP;
  scene.add(a.root);
  return a;
});
const labels = document.getElementById("labels")!;
labels.innerHTML = looks.map(([n]) => `<span style="position:absolute;transform:translateX(-50%)">${n}</span>`).join("");
console.log(FX.map((fx, i) => `${i + 1}: ${sideNames(sideEffects(i + 1, fx))}`).join("\n"));

let walk = q.get("walk") === "1", view = q.get("view") ?? "three";
const ui = document.getElementById("ui")!;
for (const v of ["front", "three", "side", "back"]) { const b = document.createElement("button"); b.textContent = v; b.onclick = () => { view = v; }; ui.append(b); }
const wb = document.createElement("button"); wb.textContent = "walk / stand"; wb.onclick = () => { walk = !walk; }; ui.append(wb);
setTimeout(() => avs.forEach((a, i) => { a.setPotion?.(looks[i][1]); a.setAnim(walk ? "walk" : "idle"); }), 1500); // after the character kit loads

function resize() { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener("resize", resize);
resize();
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const yaw = view === "front" ? 0 : view === "side" ? Math.PI / 2 : view === "back" ? Math.PI : 0.6;
  const zi = q.get("zoom"), zx = zi !== null ? avs[Number(zi)].root.position.x : 0, d = zi !== null ? 4.5 : 9; // ?zoom=i frames one avatar
  cam.position.set(zx, zi !== null ? 1.5 : 2.2, d); // the line-up turns, the camera stays: a side view is a row of profiles
  cam.lookAt(zx, 0.8, 0);
  for (const a of avs) {
    a.root.rotation.y = yaw;
    a.setAnim(walk ? "walk" : "idle");
    a.update(dt, walk ? 3 : 0);
  }
  avs.forEach((a, i) => { const v = a.root.position.clone().project(cam); (labels.children[i] as HTMLElement).style.left = `${(v.x + 1) * 50}%`; });
  renderer.render(scene, cam);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
