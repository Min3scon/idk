// Dev turntable: one avatar, a button for every anim, one-shot, emote and held prop, plus a crowd-of-40 stress test.
import { AmbientLight, Color, DirectionalLight, Mesh, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { ACCESSORIES, COLORS, HATS, OUTFITS } from "../shared/cosmetics";
import { ANIMS, BODY_EMOTES, type Anim, type Look } from "../shared/protocol";
import { createAvatar, type Avatar, type FireKind } from "../src/avatar/avatar";
import { HELD_ITEMS, type HeldItem } from "../src/avatar/props";

const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = new Color("#2a1f4a");
const cam = new PerspectiveCamera(40, 1, 0.1, 200);
cam.position.set(0, 1.6, 4);
cam.lookAt(0, 0.8, 0);
scene.add(new AmbientLight(0xffffff, 1.3));
const sun = new DirectionalLight(0xffffff, 2.3);
sun.position.set(4, 8, 5);
sun.castShadow = true;
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(60, 60), new MeshToonMaterial({ color: "#7a1f2e" }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const lookAt = (i: number): Look => ({
  color: COLORS[i % COLORS.length],
  hat: HATS[i % HATS.length].id,
  outfit: OUTFITS[i % OUTFITS.length].id,
  accessory: ACCESSORIES[i % ACCESSORIES.length].id,
});
let lookI = 1;
const a = createAvatar(lookAt(lookI), "high");
scene.add(a.root);
let anim: Anim = "idle";
let spin = true;
const speedFor = (an: Anim) => (an === "walk" ? 3 : an === "run" ? 6 : 0);

const ui = document.getElementById("ui")!;
const stats = document.getElementById("stats")!;
function row(title: string) {
  const r = document.createElement("div");
  r.className = "row";
  r.innerHTML = `<b>${title}</b>`;
  ui.appendChild(r);
  return r;
}
function btn(r: HTMLElement, label: string, fn: () => void) {
  const b = document.createElement("button");
  b.textContent = label;
  b.onclick = fn;
  r.appendChild(b);
  return b;
}
const rA = row("anim");
for (const an of ANIMS) btn(rA, an, () => { anim = an; a.setAnim(an); });
const rS = row("one-shot");
for (const k of ["pistol", "smg", "rifle", "shotgun", "launcher"] as FireKind[]) btn(rS, "fire " + k, () => a.fire(k));
btn(rS, "swing", () => a.swing());
btn(rS, "throw", () => a.throwThing());
btn(rS, "reload", () => a.reload());
btn(rS, "flinch", () => a.flinch(Math.random() * Math.PI * 2));
btn(rS, "ragdoll", () => { const r = Math.random() * Math.PI * 2; a.ragdoll({ x: Math.cos(r) * 5, y: 5, z: Math.sin(r) * 5 }); });
btn(rS, "getUp", () => a.getUp());
btn(rS, "flop", () => a.flop());
btn(rS, "punch", () => a.punch());
btn(rS, "hit", () => a.hit());
const rE = row("emote");
for (const e of BODY_EMOTES) btn(rE, e.name + (e.loop ? " ↻" : ""), () => a.playEmote(e.id));
btn(rE, "stop", () => a.stopEmote());
const rH = row("held");
btn(rH, "none", () => a.setHeld(null));
for (const h of HELD_ITEMS) btn(rH, h, () => a.setHeld(h));
const rM = row("misc");
const aim = document.createElement("input");
Object.assign(aim, { type: "range", min: "-1", max: "1", step: "0.05", value: "0", title: "aim pitch" });
aim.oninput = () => a.setAim(+aim.value);
rM.appendChild(aim);
btn(rM, "spin on/off", () => { spin = !spin; });
btn(rM, "next look", () => a.setLook(lookAt(++lookI)));
btn(rM, "crowd of 40", () => toggleCrowd());

// crowd stress test: 40 low-quality avatars doing random anims / emotes / props
const crowd: { a: Avatar; speed: number }[] = [];
let measure = 0, frames = 0, updMs = 0;
function toggleCrowd() {
  if (crowd.length) {
    for (const c of crowd) c.a.dispose();
    crowd.length = 0;
    stats.textContent = "";
    return;
  }
  for (let i = 0; i < 40; i++) {
    const c = createAvatar(lookAt(i), "low");
    const ang = (i / 40) * Math.PI * 2, rad = 3 + (i % 3) * 1.6;
    c.root.position.set(Math.cos(ang) * rad, 0, Math.sin(ang) * rad);
    c.root.rotation.y = -ang - Math.PI / 2;
    const an = ANIMS[i % ANIMS.length];
    c.setAnim(an);
    if (i % 3 === 0) c.playEmote(BODY_EMOTES[i % BODY_EMOTES.length].id);
    if (i % 4 === 1) c.setHeld(HELD_ITEMS[i % HELD_ITEMS.length] as HeldItem);
    scene.add(c.root);
    crowd.push({ a: c, speed: i % 3 === 0 ? 0 : speedFor(an) });
  }
  measure = 3;
  frames = 0;
  updMs = 0;
  stats.textContent = "measuring…";
}

// console hooks: __dev.pause stops the loop, __dev.step(s) runs s seconds at 60 Hz (works in a hidden tab too)
const dev = {
  a, crowd, pause: false,
  step(secs: number) {
    for (let i = 0; i < secs * 60; i++) { a.update(1 / 60, speedFor(anim)); for (const c of crowd) c.a.update(1 / 60, c.speed); }
    renderer.render(scene, cam);
  },
};
(window as unknown as Record<string, unknown>).__dev = dev;

function resize() { renderer.setSize(innerWidth, innerHeight); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); }
addEventListener("resize", resize);
resize();
let last = performance.now();
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (dev.pause) { renderer.render(scene, cam); return; }
  if (spin) a.root.rotation.y += dt * 0.5;
  const u0 = performance.now();
  a.update(dt, speedFor(anim));
  for (const c of crowd) c.a.update(dt, c.speed);
  const u1 = performance.now();
  const far = crowd.length > 0;
  cam.position.set(0, far ? 9 : 1.6, far ? 13 : 4);
  cam.lookAt(0, far ? 0.5 : 0.8, 0);
  renderer.render(scene, cam);
  if (measure > 0) {
    frames++;
    updMs += u1 - u0;
    measure -= dt;
    if (measure <= 0) {
      const msg = `41 avatars: ${(frames / 3).toFixed(0)} fps, avatar update ${(updMs / frames).toFixed(2)} ms/frame, ${renderer.info.render.calls} draw calls`;
      stats.textContent = msg;
      console.log(msg);
    }
  }
});
