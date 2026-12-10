// Potion looks (EMP1): what a drink does to an avatar, players and street people alike, seen by everyone. Eye stickers
// (red, spiral, glow) on the eyes, a tiny or big head, a body tint (the character kit only), and float / bounce / wobble /
// shiver / moonwalk layered on the body after the pose. Shared geometry and cached materials: no per-frame allocations.
import { CanvasTexture, CircleGeometry, Mesh, MeshBasicMaterial, type BufferGeometry, type Group, type Material, type Mesh as M, type SkinnedMesh } from "three";
import { toon } from "../world/materials";

export type PotionEyes = "red" | "spiral" | "glow";
export interface PotionLook {
  eyes: PotionEyes | null;
  /** Head scale (1 = normal). */
  head: number;
  /** Body tint (0xRRGGBB) or null; rainbow cycles it. */
  tint: number | null;
  rainbow: boolean;
  /** Metres: hover height, bounce height, sideways sway (radians), shiver (metres). */
  float: number;
  bounce: number;
  wobble: number;
  shiver: number;
  /** Walk facing backwards. */
  moon: boolean;
}

const disc = new CircleGeometry(1, 18);
const mats = new Map<PotionEyes, MeshBasicMaterial>();
function eyeMat(k: PotionEyes): MeshBasicMaterial {
  let m = mats.get(k);
  if (m) return m;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.beginPath(); g.arc(32, 32, 31, 0, Math.PI * 2); g.clip();
  if (k === "spiral") {
    g.fillStyle = "#fff"; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = "#7a2bd6"; g.lineWidth = 5; g.beginPath();
    for (let a = 0; a < Math.PI * 7; a += 0.2) { const r = a * 1.35; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
    g.stroke();
  } else {
    const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    if (k === "red") { r.addColorStop(0, "#ff9a9a"); r.addColorStop(0.45, "#ff2030"); r.addColorStop(1, "#a0001a"); }
    else { r.addColorStop(0, "#ffffff"); r.addColorStop(0.5, "#fff27a"); r.addColorStop(1, "#ffc21a"); }
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    if (k === "red") { g.fillStyle = "#2a0008"; g.beginPath(); g.arc(32, 32, 9, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "rgba(255,255,255,0.9)"; g.beginPath(); g.arc(22, 21, 6, 0, Math.PI * 2); g.fill();
  }
  m = new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true });
  mats.set(k, m);
  return m;
}
const RAINBOW = [0xff8a8a, 0xffc37a, 0xfff27a, 0x9cff8a, 0x8affe6, 0x8ab8ff, 0xc08aff, 0xff8ae0];

/** Hooks one avatar's parts: set() a look (null = sober), apply() each update after the pose. */
export function createPotionLook(parts: { body: Group; headG: Group; eyes: M; skin: () => SkinnedMesh | null }) {
  let cur: PotionLook | null = null;
  let stickers: Mesh[] | null = null;
  let hue = -1;
  const base = () => toon(0xffffff, { vertexColors: true });
  function tint(c: number | null) {
    const s = parts.skin();
    // shortcut: tint only shows on the character kit (one skinned mesh); the procedural fallback keeps its colours
    if (s) (s as { material: Material }).material = c === null ? base() : toon(c, { vertexColors: true });
  }
  function place(g: BufferGeometry) {
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox!, w = b.max.x - b.min.x, h = b.max.y - b.min.y, cx = (b.max.x + b.min.x) / 2, cy = (b.max.y + b.min.y) / 2;
    const r = Math.min(w / 4, h / 2) * 0.9;
    stickers!.forEach((m, i) => { m.position.set(cx + (i ? 1 : -1) * w / 4, cy, b.max.z + 0.004); m.scale.setScalar(r); });
  }
  return {
    set(p: PotionLook | null) {
      cur = p;
      hue = -1;
      parts.headG.scale.setScalar(p?.head ?? 1);
      tint(p && !p.rainbow ? p.tint : null);
      if (p?.eyes) {
        if (!stickers) stickers = [new Mesh(disc), new Mesh(disc)];
        for (const m of stickers) { m.material = eyeMat(p.eyes); m.rotation.z = 0; parts.eyes.add(m); }
        if (parts.eyes.geometry) place(parts.eyes.geometry);
      } else if (stickers) for (const m of stickers) m.removeFromParent();
    },
    apply(t: number, speed: number) {
      if (!cur) return;
      const b = parts.body;
      b.position.y += cur.float * (1 + 0.3 * Math.sin(t * 3)) + cur.bounce * Math.abs(Math.sin(t * 6));
      b.position.x += cur.shiver * Math.sin(t * 70);
      b.rotation.z += cur.wobble * Math.sin(t * 2.3);
      if (cur.moon && speed > 0.6) b.rotation.y += Math.PI;
      if (stickers && cur.eyes === "spiral") { stickers[0].rotation.z = t * 5; stickers[1].rotation.z = -t * 5; }
      if (cur.rainbow) { const k = Math.floor(t * 4) % RAINBOW.length; if (k !== hue) { hue = k; tint(RAINBOW[k]); } }
    },
  };
}
