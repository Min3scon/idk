// Full-screen character customiser with a live 3D preview.

import "./customize.css";
import { AmbientLight, DirectionalLight, PerspectiveCamera, Scene, WebGLRenderer, Mesh, CircleGeometry, MeshBasicMaterial } from "three";
import { COLORS, HATS } from "../../shared/cosmetics";
import { BODIES, BOTTOMS, CLOTH_COLORS, EYES, GLASSES, HAIRS, HAIR_COLORS, MOUTHS, SHOES, SKINS, TOPS, randomLook, resolveLook } from "../../shared/look";
import type { Look } from "../../shared/protocol";
import { createAvatar } from "../avatar/avatar";
import { achievementName, type AchievementsStore } from "../progress/achievements";
import { isItemAvailable, priceOf, unlockHint } from "../progress/unlocks";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const ICONS: Record<string, string> = {
  none: "🚫", cap: "🧢", beanie: "🧶", party: "🥳", tophat: "🎩", cowboy: "🤠", visor: "🃏", crown: "👑",
  tee: "👕", hoodie: "🧥", vest: "🦺", jacket: "🛩️", suit: "👔", tux: "🤵",
  shades: "🕶️", bowtie: "🎀", chain: "📿", monocle: "🧐",
};

// Creator tabs: slot pickers (shared/look.ts) plus an optional colour row; "hat" keeps the unlockable HATS.
type Slot = "body" | "eyes" | "mouth" | "hair" | "top" | "bottom" | "shoes" | "glasses";
type ColorKey = "skin" | "top" | "bottom" | "hair";
const SLOT_IDS: Record<Slot, readonly string[]> = { body: BODIES, eyes: EYES, mouth: MOUTHS, hair: HAIRS, top: TOPS, bottom: BOTTOMS, shoes: SHOES, glasses: GLASSES };
const TABS = {
  body: { label: "Body", slots: ["body"], color: "skin", colors: SKINS },
  face: { label: "Face", slots: ["eyes", "mouth"] },
  hair: { label: "Hair", slots: ["hair"], color: "hair", colors: HAIR_COLORS },
  hat: { label: "Hat", slots: [] },
  top: { label: "Top", slots: ["top"], color: "top", colors: CLOTH_COLORS },
  bottom: { label: "Bottom", slots: ["bottom"], color: "bottom", colors: CLOTH_COLORS },
  shoes: { label: "Shoes", slots: ["shoes", "glasses"] },
} as const satisfies Record<string, { label: string; slots: readonly Slot[]; color?: ColorKey; colors?: readonly string[] }>;
type Tab = keyof typeof TABS;
const NAMES: Record<string, string> = { shiny: "Big shiny", gap: "Gap tooth", shirt: "Shirt + tie", flipflops: "Flip-flops", dress: "Dress shoes", heels: "Stiletto heels", suit: "Suit", none: "None" };
const label = (id: string) => NAMES[id] ?? id[0].toUpperCase() + id.slice(1);

export function openCustomizer(opts: {
  root: HTMLElement;
  name: string;
  look: Look;
  /** Owned cosmetics: locked items show how to unlock them (chips or an achievement). */
  ach: AchievementsStore;
  title?: string;
  doneLabel?: string;
  onDone(name: string, look: Look): void;
  onCancel?(): void;
}): () => void {
  const look: Look = { ...opts.look };
  let tab: Tab = "body";
  const el = document.createElement("div");
  el.className = "cz-overlay";
  el.innerHTML = `
    <div class="cz-panel">
      <div class="cz-preview"><canvas class="cz-canvas"></canvas><div class="cz-hint">drag to spin</div></div>
      <div class="cz-side">
        <h2 class="cz-title">${esc(opts.title ?? "Make your character")}</h2>
        <label class="cz-name-label">Name
          <input class="cz-name" maxlength="16" autocomplete="off" spellcheck="false" value="${esc(opts.name.slice(0, 16))}" />
        </label>
        <div class="cz-tabs">
          ${Object.entries(TABS).map(([k, t]) => `<button data-tab="${k}">${t.label}</button>`).join("")}
        </div>
        <div class="cz-grid"></div>
        <div class="cz-actions">
          <button class="cz-rand">🎲 Randomise</button>
          ${opts.onCancel ? `<button class="cz-cancel">Cancel</button>` : ""}
          <button class="cz-done">${esc(opts.doneLabel ?? "Done")}</button>
        </div>
      </div>
    </div>`;
  opts.root.appendChild(el);

  const canvas = el.querySelector<HTMLCanvasElement>(".cz-canvas")!;
  const nameInput = el.querySelector<HTMLInputElement>(".cz-name")!;
  const grid = el.querySelector<HTMLDivElement>(".cz-grid")!;
  const doneBtn = el.querySelector<HTMLButtonElement>(".cz-done")!;

  // ---- 3D preview ----
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  const scene = new Scene();
  const cam = new PerspectiveCamera(30, 1, 0.1, 50);
  cam.position.set(0, 1.6, 6.2);
  cam.lookAt(0, 0.95, 0);
  scene.add(new AmbientLight(0xffffff, 1.4));
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const floor = new Mesh(new CircleGeometry(0.9, 32), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const avatar = createAvatar(look, "high");
  scene.add(avatar.root);

  let rotY = 0; // facing the camera; drag to spin
  let sway = 0; // idle: turn a little either side of where you left it, never round to the back (Q3: it "faced away")
  let dragging = false;
  let lastX = 0;
  let cheerT = 0;
  canvas.addEventListener("pointerdown", (e) => { dragging = true; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    rotY += (e.clientX - lastX) * 0.012;
    lastX = e.clientX;
  });
  const stopDrag = () => { dragging = false; };
  canvas.addEventListener("pointerup", stopDrag);
  canvas.addEventListener("pointercancel", stopDrag);

  function resize() {
    const r = canvas.parentElement!.getBoundingClientRect();
    const w = Math.max(1, Math.floor(r.width));
    const h = Math.max(1, Math.floor(r.height));
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas.parentElement!);
  resize();

  let raf = 0;
  let last = performance.now();
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!dragging) sway += dt;
    avatar.root.rotation.y = rotY + Math.sin(sway * 0.8) * 0.45;
    if (cheerT > 0) {
      cheerT -= dt;
      if (cheerT <= 0) avatar.setAnim("idle");
    }
    avatar.update(dt, 0);
    renderer.render(scene, cam);
  }
  raf = requestAnimationFrame(frame);

  function changed() {
    avatar.setLook(look);
    avatar.setAnim("cheer");
    cheerT = 1.1;
    renderGrid();
  }

  // ---- options ----
  function renderGrid() {
    el.querySelectorAll<HTMLButtonElement>(".cz-tabs button").forEach((b) => b.classList.toggle("cz-on", b.dataset.tab === tab));
    if (tab !== "hat") {
      const t: { slots: readonly Slot[]; color?: ColorKey; colors?: readonly string[] } = TABS[tab];
      const o = resolveLook(look);
      const cur: Record<ColorKey, string> = { skin: o.skin, top: o.topColor, bottom: o.bottomColor, hair: o.hairColor };
      const head = (h: string) => `<div class="cz-lbl" style="grid-column:1/-1;opacity:.7">${h}</div>`;
      grid.className = "cz-grid";
      grid.innerHTML = t.slots.map((s) => (t.slots.length > 1 ? head(label(s)) : "") + SLOT_IDS[s].map((id) =>
        `<button class="cz-tile${o[s] === id ? " cz-sel" : ""}" data-slot="${s}" data-v="${id}"><span class="cz-lbl">${esc(label(id))}</span></button>`).join("")).join("")
        + (t.color && t.colors ? head("Colour") + t.colors.map((c) => {
          const locked = t.color === "skin" && (COLORS as readonly string[]).includes(c) && !isItemAvailable(c, opts.ach);
          return `<button class="cz-tile cz-swatch${cur[t.color!] === c ? " cz-sel" : ""}${locked ? " cz-locked" : ""}" data-color="${t.color}" data-v="${c}" style="background:${c}" aria-label="colour ${c}" ${locked ? `disabled title="${esc(unlockHint(c, achievementName))}"` : ""}></button>`;
        }).join("") : "");
      return;
    }
    const list = HATS;
    const cur = look.hat;
    grid.className = "cz-grid";
    grid.innerHTML = list
      .map((it) => {
        const locked = !isItemAvailable(it.id, opts.ach);
        const price = priceOf(it.id);
        return `<button class="cz-tile${cur === it.id ? " cz-sel" : ""}${locked ? " cz-locked" : ""}" data-v="${it.id}" ${locked ? `disabled title="${esc(unlockHint(it.id, achievementName))}"` : ""}>
          <span class="cz-ico">${ICONS[it.id] ?? "❔"}</span>
          <span class="cz-lbl">${esc(it.name)}</span>
          ${locked ? `<span class="cz-lock">🔒 ${price !== undefined ? `${price} chips` : "Achievement"}</span>` : ""}
        </button>`;
      })
      .join("");
  }

  el.querySelector(".cz-tabs")!.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b?.dataset.tab) return;
    tab = b.dataset.tab as Tab;
    renderGrid();
  });
  grid.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button.cz-tile");
    if (!b || b.disabled || !b.dataset.v) return;
    const v = b.dataset.v;
    if (b.dataset.color) {
      const o = resolveLook(look);
      look.colors = { skin: o.skin, top: o.topColor, bottom: o.bottomColor, hair: o.hairColor, [b.dataset.color]: v };
      if (b.dataset.color === "skin") look.color = v; // the old body colour still drives HUD dots
    } else if (b.dataset.slot) (look as unknown as Record<string, string>)[b.dataset.slot] = v;
    else look.hat = v as Look["hat"];
    changed();
  });

  el.querySelector(".cz-rand")!.addEventListener("click", () => {
    Object.assign(look, randomLook());
    if ((COLORS as readonly string[]).includes(look.color) && !isItemAvailable(look.color, opts.ach)) look.color = look.colors!.skin = COLORS[0];
    avatar.emote("🎲");
    changed();
  });

  function validate() {
    const ok = nameInput.value.trim().length > 0;
    doneBtn.disabled = !ok;
    nameInput.classList.toggle("cz-bad", !ok);
    return ok;
  }
  nameInput.addEventListener("input", validate);
  nameInput.addEventListener("keydown", (e) => { if (e.key === "Enter") finish(); });

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    ro.disconnect();
    window.removeEventListener("keydown", onKey);
    avatar.dispose();
    floor.geometry.dispose();
    floor.material.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    el.remove();
  }
  function finish() {
    if (!validate()) { nameInput.focus(); return; }
    const n = nameInput.value.trim().slice(0, 16);
    const l = { ...look };
    close();
    opts.onDone(n, l);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && opts.onCancel) { e.preventDefault(); close(); opts.onCancel(); } // handled: no pause menu too
  }
  window.addEventListener("keydown", onKey);
  doneBtn.addEventListener("click", finish);
  el.querySelector(".cz-cancel")?.addEventListener("click", () => { close(); opts.onCancel?.(); });

  renderGrid();
  validate();
  return close;
}
