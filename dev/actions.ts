// Dev contact sheet (AN1): every action anim on its own avatar, each in its own viewport cell, with its props and
// FX. "Play" loops them all; "Key beats" freezes each at its big moment (screenshot this). Click a cell to replay it.
import { AmbientLight, BoxGeometry, Color, DirectionalLight, Mesh, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer } from "three";
import { ACCESSORIES, COLORS, HATS, OUTFITS } from "../shared/cosmetics";
import { ACTS, type ActKind } from "../shared/acts";
import { createAvatar, ACT_HOOKS } from "../src/avatar/avatar";
import { ACT_TRACKS } from "../src/avatar/actions";

type Kind = Exclude<ActKind, "stop">;
const Q = new URLSearchParams(location.search), ONLY = Q.get("only")?.split(",");
// ?only=smash,carjack shows just those (bigger cells); ?t=0.4 freezes them all at that second instead of their key beat
const KINDS = ACTS.filter((k): k is Kind => k !== "stop" && (!ONLY || ONLY.includes(k)));
const SEATED = new Set<Kind>(["enterCar", "hotwire"]);
/** What the act is aimed at, as a plain box in front: [w, h, d, z, colour] */
const TARGET: Partial<Record<Kind, [number, number, number, number, string]>> = {
  smash: [2.2, 1.3, 0.3, 0.75, "#3d7bd9"], pry: [2.2, 1.3, 0.3, 0.75, "#3d7bd9"], carjack: [2.2, 1.3, 0.3, 0.85, "#d94a3d"],
  safeCrack: [0.7, 0.8, 0.6, 0.75, "#5b6270"], safeOpen: [0.7, 0.8, 0.6, 0.75, "#5b6270"], register: [1.2, 0.9, 0.5, 0.65, "#8a5a2b"],
  jewelSmash: [1.2, 0.85, 0.5, 0.65, "#bfe9ff"], atm: [0.7, 1.6, 0.4, 0.6, "#2b6e4f"], clerkFill: [1.2, 0.9, 0.5, 0.65, "#8a5a2b"],
  rummage: [0.9, 0.8, 0.5, 0.6, "#a8743a"], knock: [1.1, 2.2, 0.15, 0.55, "#7a3e1d"], openDoor: [1.1, 2.2, 0.15, 0.6, "#7a3e1d"],
  vault: [1.6, 0.9, 0.3, 0.6, "#9aa0a8"], cpr: [0.5, 0.3, 1.4, 0.75, "#e8b07a"], brew: [0.6, 0.9, 0.6, 0.55, "#4f6b3a"],
};

const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.setScissorTest(true);
document.body.appendChild(renderer.domElement);
const scene = new Scene();
scene.background = new Color("#2a1f4a");
scene.add(new AmbientLight(0xffffff, 1.3));
const sun = new DirectionalLight(0xffffff, 2.3);
sun.position.set(4, 8, 5);
scene.add(sun);
const floor = new Mesh(new PlaneGeometry(1800, 40), new MeshToonMaterial({ color: "#3b2d5e" }));
floor.rotation.x = -Math.PI / 2;
floor.position.x = 800;
scene.add(floor);
const cam = new PerspectiveCamera(34, 1, 0.1, 100);

const GAP = 30; // far apart so neighbours stay out of shot
const cells = KINDS.map((kind, i) => {
  const av = createAvatar({ color: COLORS[i % COLORS.length], hat: HATS[i % HATS.length].id, outfit: OUTFITS[i % OUTFITS.length].id, accessory: ACCESSORIES[i % ACCESSORIES.length].id }, "high");
  av.root.position.x = i * GAP;
  if (SEATED.has(kind)) av.setAnim("drive");
  scene.add(av.root);
  const t = TARGET[kind];
  if (t) { const m = new Mesh(new BoxGeometry(t[0], t[1], t[2]), new MeshToonMaterial({ color: t[4] })); m.position.set(i * GAP, t[1] / 2, t[3] + t[2] / 2); scene.add(m); }
  return { kind, av, t: 0 };
});

// key beat: just after the first burst / impact (FX in the air), else 55% through (loops: into the loop)
function beat(kind: Kind) {
  if (Q.has("t")) return +Q.get("t")!;
  const tr = ACT_TRACKS[kind], ev = tr.def.ev ?? [];
  const big = ev.find((e) => e[1] === "glass" || e[1] === "sparks" || e[1] === "cash" || e[1] === "junk") ?? ev.find((e) => e[1] === "impact");
  return big ? big[0] + 0.12 : tr.loop ? tr.from + (tr.len - tr.from) * 0.45 : tr.len * 0.55;
}

let mode: "play" | "freeze" = new URLSearchParams(location.search).has("freeze") ? "freeze" : "play";
function start(c: (typeof cells)[number]) { c.av.playAct(c.kind); c.t = 0; }
function freezeAll() {
  for (const c of cells) {
    start(c);
    const until = beat(c.kind);
    for (let t = 0; t < until; t += 1 / 60) c.av.update(1 / 60, 0);
  }
}
const ui = document.getElementById("ui")!;
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = fn; ui.append(b); };
btn("Play all", () => { mode = "play"; for (const c of cells) start(c); });
btn("Key beats (contact sheet)", () => { mode = "freeze"; freezeAll(); });
let events = 0;
ACT_HOOKS.add(() => { events++; });
(window as unknown as { __acts: unknown }).__acts = { cells, events: () => events, KINDS };

const labels = document.getElementById("labels")!;
const COLS = Math.min(cells.length <= 8 ? 4 : 7, cells.length), ROWS = Math.ceil(cells.length / COLS);
let cw = 0, ch = 0;
function layout() {
  renderer.setSize(innerWidth, innerHeight);
  cw = Math.floor(innerWidth / COLS); ch = Math.floor((innerHeight - 34) / ROWS);
  cam.aspect = cw / ch;
  cam.fov = cam.aspect < 1 ? (2 * Math.atan(Math.tan((17 * Math.PI) / 180) / cam.aspect) * 180) / Math.PI : 34; // keep the width framed in tall cells
  cam.updateProjectionMatrix();
  labels.innerHTML = cells.map((c, i) => `<div style="left:${(i % COLS) * cw + 6}px;top:${34 + Math.floor(i / COLS) * ch + 4}px">${c.kind}</div>`).join("");
}
addEventListener("resize", layout);
layout();
renderer.domElement.addEventListener("click", (e) => {
  const i = Math.floor((e.clientY - 34) / ch) * COLS + Math.floor(e.clientX / cw);
  if (cells[i]) { mode = "play"; start(cells[i]); }
});

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  cells.forEach((c, i) => {
    if (mode === "play") {
      c.t += dt;
      const tr = ACT_TRACKS[c.kind];
      if (c.t > (tr.loop ? 4.5 : tr.len + 0.7)) { if (tr.loop) c.av.playAct("stop"); if (c.t > (tr.loop ? 5.2 : tr.len + 0.7)) start(c); }
      c.av.update(dt, 0);
    }
    const x = i * GAP, col = i % COLS, row = Math.floor(i / COLS);
    cam.position.set(x + 3.6, 1.45, 0.3); // side-front from the avatar's left: pose, face, props and target all read
    cam.lookAt(x, 0.8, 0.5);
    const y = innerHeight - (34 + (row + 1) * ch);
    renderer.setViewport(col * cw, y, cw - 2, ch - 2);
    renderer.setScissor(col * cw, y, cw - 2, ch - 2);
    renderer.render(scene, cam);
  });
  requestAnimationFrame(frame);
}
if (mode === "freeze") freezeAll(); else for (const c of cells) start(c);
requestAnimationFrame(frame);
