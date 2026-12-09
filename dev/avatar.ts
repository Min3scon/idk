// Dev demo: a row of characters wearing everything, all anims.
import { AmbientLight, Color, DirectionalLight, Mesh, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { ACCESSORIES, COLORS, HATS, OUTFITS } from "../shared/cosmetics";
import type { Anim, Look } from "../shared/protocol";
import { createAvatar, type Avatar } from "../src/avatar/avatar";
import { createNameplate } from "../src/avatar/nameplate";
import { openCustomizer } from "../src/ui/customize";

const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = new Color("#2a1f4a");
const cam = new PerspectiveCamera(45, 1, 0.1, 100);
const high = location.hash.includes("high");
if (high) { cam.position.set(0, 9, 9); cam.lookAt(0, 0.5, 0); }
else { cam.position.set(0, 3.2, 9.5); cam.lookAt(0, 1, 0); }
scene.add(new AmbientLight(0xffffff, 1.3));
const sun = new DirectionalLight(0xffffff, 2.3);
sun.position.set(4, 8, 5);
sun.castShadow = true;
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(40, 40), new MeshToonMaterial({ color: "#7a1f2e" }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const anims: Anim[] = ["idle", "walk", "sit", "cheer", "sad"];
const names = ["Mia", "Bob", "Zed", "Lou", "Pip", "Gus", "Dee", "Kit"];
const N = 8;
const chars: { a: Avatar; anim: Anim; speed: number }[] = [];
for (let i = 0; i < N; i++) {
  const look: Look = {
    color: COLORS[i % COLORS.length],
    hat: HATS[i % HATS.length].id,
    outfit: OUTFITS[i % OUTFITS.length].id,
    accessory: ACCESSORIES[i % ACCESSORIES.length].id,
  };
  const a = createAvatar(look, "high");
  a.root.position.x = (i - (N - 1) / 2) * 1.35;
  scene.add(a.root);
  const np = createNameplate(names[i], i + 1);
  np.sprite.position.y = a.height + 0.4;
  if (i === 7) np.setDim(true);
  a.root.add(np.sprite);
  chars.push({ a, anim: anims[i % anims.length], speed: i % 5 === 1 ? 3 : 0 });
  a.setAnim(chars[i].anim);
}
chars[0].a.say("Hello! I am a very silly little guy and I love the lobby");
chars[3].a.emote("🎉");

const ui = document.getElementById("ui")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.appendChild(b); };
for (const an of anims) btn(an, () => chars.forEach((c) => { c.anim = an; c.speed = an === "walk" ? 3 : 0; c.a.setAnim(an); }));
btn("flop", () => chars.forEach((c, i) => setTimeout(() => c.a.flop(), i * 80)));
btn("emote", () => chars.forEach((c, i) => c.a.emote(["😂", "🎰", "💀", "🤑", "😭", "🔥", "🍀", "👀"][i])));
btn("say", () => chars.forEach((c) => c.a.say("Lucky lobby! Who wants to spin?")));
btn("customise", () => openCustomizer({
  root: document.body, name: "Mia", look: { color: COLORS[1], hat: "tophat", outfit: "suit", accessory: "monocle" }, level: 4,
  onDone: (n, l) => { console.log("done", n, l); chars[0].a.setLook(l); }, onCancel: () => console.log("cancel"),
}));
(window as unknown as Record<string, unknown>).__dev = { chars, renderer, openCustomizer };

function resize() { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener("resize", resize);
resize();
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const c of chars) c.a.update(dt, c.speed);
  renderer.render(scene, cam);
});
