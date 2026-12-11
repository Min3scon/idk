// Casino flavour: goofy NPCs and visual jokes. Everything is vertex-coloured and merged so the
// whole file costs ~10 draw calls: one merged static mesh plus one or two meshes per animated NPC.
import { screenClamp } from "../avatar/screen-clamp";
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Group, Matrix4, Mesh,
  Object3D, Quaternion, Scene, SphereGeometry, TorusGeometry, Vector3, Euler, CanvasTexture, Sprite, SpriteMaterial,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { PALETTE, toon } from "./materials";

type Parts = BufferGeometry[];
const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _p = new Vector3(), _c = new Color();

/** Add a coloured, transformed copy of `geo` to `parts`. */
function add(parts: Parts, geo: BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone());
  g.deleteAttribute("uv");
  _m.compose(_p.set(x, y, z), _q.setFromEuler(new Euler(rx, ry, rz)), _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  const n = g.getAttribute("position").count, col = new Float32Array(n * 3);
  _c.setHex(color).convertSRGBToLinear();
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute("color", new BufferAttribute(col, 3));
  parts.push(g);
}

const vc = () => toon(0xffffff, { vertexColors: true });
function build(parts: Parts, parent?: Object3D): Mesh {
  const m = new Mesh(mergeGeometries(parts), vc());
  m.castShadow = true; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

const sph = (q: number) => new SphereGeometry(1, q, Math.max(6, q * 0.6 | 0));
const cyl = (q: number) => new CylinderGeometry(1, 1, 1, q);
const box = new BoxGeometry(1, 1, 1);

/** A big-headed goofy humanoid at the origin (feet at y=0), facing +Z. Returns parts for body (+ head). */
function humanoid(parts: Parts, q: number, o: { skin: number; shirt: number; pants: number; hair?: number; scale?: number; belly?: number }) {
  const s = o.scale ?? 1, S = sph(q), C = cyl(q);
  add(parts, C, o.pants, -0.15 * s, 0.3 * s, 0, 0, 0, 0, 0.11 * s, 0.6 * s, 0.11 * s);
  add(parts, C, o.pants, 0.15 * s, 0.3 * s, 0, 0, 0, 0, 0.11 * s, 0.6 * s, 0.11 * s);
  add(parts, S, PALETTE.black, -0.15 * s, 0.04 * s, 0.06 * s, 0, 0, 0, 0.14 * s, 0.08 * s, 0.2 * s);
  add(parts, S, PALETTE.black, 0.15 * s, 0.04 * s, 0.06 * s, 0, 0, 0, 0.14 * s, 0.08 * s, 0.2 * s);
  const b = o.belly ?? 1;
  add(parts, S, o.shirt, 0, 0.95 * s, 0, 0, 0, 0, 0.36 * s * b, 0.42 * s, 0.3 * s * b);
  add(parts, C, o.shirt, -0.42 * s * b, 0.9 * s, 0, 0, 0, 0.35, 0.09 * s, 0.5 * s, 0.09 * s);
  add(parts, C, o.shirt, 0.42 * s * b, 0.9 * s, 0, 0, 0, -0.35, 0.09 * s, 0.5 * s, 0.09 * s);
  add(parts, S, o.skin, -0.5 * s * b, 0.66 * s, 0, 0, 0, 0, 0.1 * s);
  add(parts, S, o.skin, 0.5 * s * b, 0.66 * s, 0, 0, 0, 0, 0.1 * s);
  // giant head
  add(parts, S, o.skin, 0, 1.72 * s, 0, 0, 0, 0, 0.48 * s, 0.46 * s, 0.44 * s);
  add(parts, S, o.skin, 0, 1.66 * s, 0.44 * s, 0, 0, 0, 0.09 * s);             // nose
  if (o.hair !== undefined) add(parts, S, o.hair, 0, 1.95 * s, -0.05 * s, 0, 0, 0, 0.44 * s, 0.24 * s, 0.4 * s);
}
function eyes(parts: Parts, q: number, s: number, y = 1.78) {
  const S = sph(q);
  for (const x of [-0.16, 0.16]) {
    add(parts, S, 0xffffff, x * s, y * s, 0.38 * s, 0, 0, 0, 0.11 * s);
    add(parts, S, PALETTE.black, x * s, y * s, 0.47 * s, 0, 0, 0, 0.05 * s);
  }
}

/** A talkable casino worker. Position is live (some NPCs walk around). */
export interface Npc {
  id: string;
  name: string;
  role: string;
  get x(): number;
  get z(): number;
  /** Speech bubble sprite above the NPC for ~4 s. */
  say(text: string): void;
  /** Turn towards a point (the player) and pause any patrol for a few seconds. Call again to extend. */
  face(x: number, z: number): void;
}

function wrapText(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []; let line = "";
  for (const w of text.split(" ")) {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out.slice(0, 3);
}

/** Speech bubble sprite (same look as the avatars'). */
function makeBubble(parent: Object3D) {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 192;
  const g = canvas.getContext("2d")!;
  const tex = new CanvasTexture(canvas);
  const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  sprite.visible = false; sprite.renderOrder = 10; sprite.scale.set(2.2, 2.2 * 192 / 512, 1);
  screenClamp(sprite, 110); // like the avatars': capped, and kept off the screen edges and the top HUD (Q4 R29)
  parent.add(sprite);
  let until = 0;
  return {
    sprite,
    show(text: string, now: number) {
      let s = text.trim().replace(/\s+/g, " ");
      if (s.length > 90) s = s.slice(0, 89) + "…";
      g.clearRect(0, 0, 512, 192);
      g.font = "bold 34px system-ui, sans-serif";
      const lines = wrapText(g, s, 450);
      let w = 0; for (const l of lines) w = Math.max(w, g.measureText(l).width);
      const bw = Math.min(500, w + 44), bh = lines.length * 38 + 26, x = (512 - bw) / 2, y = 192 - bh - 26;
      g.fillStyle = "#ffffff"; g.strokeStyle = "#1a1a2a"; g.lineWidth = 6;
      g.beginPath(); g.roundRect(x, y, bw, bh, 24);
      g.moveTo(256 - 18, y + bh); g.lineTo(256, 188); g.lineTo(256 + 18, y + bh);
      g.fill(); g.stroke(); g.fillRect(256 - 15, y + bh - 6, 30, 8);
      g.fillStyle = "#1a1a2a"; g.textAlign = "center"; g.textBaseline = "middle";
      lines.forEach((l, i) => g.fillText(l, 256, y + 13 + 19 + i * 38));
      tex.needsUpdate = true; sprite.visible = true; until = now + 4;
    },
    tick(now: number, x: number, y: number, z: number) {
      if (sprite.visible && now > until) sprite.visible = false;
      if (sprite.visible) sprite.position.set(x, y + Math.sin(now * 6) * 0.04, z);
    },
  };
}

/** Physical gags on NPCs (picked up, thrown, punched). Positions while held are set by the caller. */
export interface NpcPhysics {
  obj(id: string): Object3D | undefined;
  setHeld(id: string, held: boolean): void;
  /** Land at (x, z) after a throw / drop; dazed for a bit, then waddle home. */
  drop(id: string, x: number, z: number, thrown: boolean): void;
  hit(id: string): void;
  knockOut(id: string, seconds: number): void;
}

export function createProps(scene: Scene, quality: "low" | "high"): { root: Group; update(t: number, dt: number): void; npcs: Npc[]; physics: NpcPhysics } {
  const root = new Group(); root.name = "props"; scene.add(root);
  const q = quality === "high" ? 16 : 10;
  const S = sph(q), C = cyl(q);
  const stat: Parts = [];

  // --- velvet rope posts along the entrance corridor ---
  const posts: [number, number][] = [[-2.6, 14.6], [-2.6, 16.3], [-2.6, 18], [2.6, 14.6], [2.6, 16.3]];
  for (const [x, z] of posts) {
    add(stat, C, PALETTE.gold, x, 0.05, z, 0, 0, 0, 0.25, 0.1, 0.25);
    add(stat, C, PALETTE.gold, x, 0.5, z, 0, 0, 0, 0.06, 0.95, 0.06);
    add(stat, S, PALETTE.gold, x, 1.02, z, 0, 0, 0, 0.11);
  }
  for (let i = 0; i < posts.length - 1; i++) {
    const [x0, z0] = posts[i], [x1, z1] = posts[i + 1];
    if (x0 !== x1) continue;
    for (let k = 0; k < 6; k++) { // sagging rope from beads
      const f = (k + 0.5) / 6, z = z0 + (z1 - z0) * f, y = 0.92 - Math.sin(f * Math.PI) * 0.22;
      add(stat, C, PALETTE.red, x0, y, z, Math.PI / 2, 0, 0, 0.05, Math.abs(z1 - z0) / 6 + 0.04, 0.05);
    }
  }

  // --- pile of oversized chips (two corners) ---
  const chipCols = [PALETTE.red, PALETTE.white, PALETTE.teal, PALETTE.purple, PALETTE.gold, PALETTE.black];
  const chipPile = (cx: number, cz: number, seed: number) => {
    let r = seed;
    const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    for (let st = 0; st < 7; st++) {
      const a = st * 2.4, d = st === 0 ? 0 : 0.5 + rnd() * 0.5;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, h = 3 + Math.floor(rnd() * 6);
      for (let k = 0; k < h; k++) {
        const col = chipCols[(st + k) % chipCols.length];
        add(stat, C, col, x + (rnd() - 0.5) * 0.05, 0.09 + k * 0.17, z, 0, 0, 0, 0.42, 0.16, 0.42);
        add(stat, C, PALETTE.white, x, 0.09 + k * 0.17, z, 0, 0, 0, 0.3, 0.165, 0.3);
      }
    }
    add(stat, C, PALETTE.gold, cx + 1.1, 0.25, cz + 0.6, 1.3, 0.3, 0.2, 0.42, 0.16, 0.42); // fallen chip
  };
  chipPile(30, 20, 7);
  chipPile(-30, -24, 3);

  // --- giant inflatable chicken in the corner (chicken challenge teaser) ---
  {
    const cx = -29.5, cz = 13;
    add(stat, C, PALETTE.red, cx, 0.1, cz, 0, 0, 0, 1.0, 0.2, 1.0);                         // inflation base
  }
  const chicken = new Group(); chicken.position.set(-29.5, 0.2, 13); chicken.rotation.y = 0.6; root.add(chicken);
  {
    const p: Parts = [];
    add(p, S, 0xfff8e8, 0, 1.4, 0, 0, 0, 0, 1.05, 1.15, 1.2);            // body
    add(p, S, 0xfff8e8, 0, 2.7, 0.55, 0, 0, 0, 0.62);                     // head
    add(p, new ConeGeometry(1, 1, q), PALETTE.orange, 0, 2.65, 1.25, Math.PI / 2, 0, 0, 0.18, 0.4, 0.18); // beak
    for (let k = 0; k < 3; k++) add(p, S, PALETTE.red, 0, 3.3 + (k === 1 ? 0.08 : 0), 0.4 + (k - 1) * 0.22, 0, 0, 0, 0.15);  // comb
    add(p, S, PALETTE.red, 0, 2.3, 1.08, 0, 0, 0, 0.12, 0.22, 0.1);       // wattle
    for (const x of [-0.25, 0.25]) { add(p, S, 0xffffff, x, 2.9, 1.04, 0, 0, 0, 0.16); add(p, S, PALETTE.black, x * 1.1, 2.92, 1.17, 0, 0, 0, 0.07); }
    // angry brows
    add(p, box, PALETTE.black, -0.25, 3.1, 1.12, 0, 0, -0.5, 0.3, 0.06, 0.05);
    add(p, box, PALETTE.black, 0.25, 3.1, 1.12, 0, 0, 0.5, 0.3, 0.06, 0.05);
    add(p, S, 0xf0e6d0, -1.0, 1.5, 0, 0, 0, 0.4, 0.3, 0.7, 0.8);          // wings
    add(p, S, 0xf0e6d0, 1.0, 1.5, 0, 0, 0, -0.4, 0.3, 0.7, 0.8);
    add(p, S, 0xf0e6d0, 0, 1.8, -1.1, -0.6, 0, 0, 0.5, 0.7, 0.3);          // tail
    add(p, C, PALETTE.orange, -0.35, 0.15, 0.1, 0, 0, 0, 0.1, 0.4, 0.1);
    add(p, C, PALETTE.orange, 0.35, 0.15, 0.1, 0, 0, 0, 0.1, 0.4, 0.1);
    build(p, chicken);
  }

  // --- cat in a tiny tuxedo sleeping on a stool ---
  const catPos = { x: -30.5, z: 4 };
  add(stat, C, PALETTE.darkWood, catPos.x, 0.45, catPos.z, 0, 0, 0, 0.08, 0.9, 0.08);
  add(stat, C, PALETTE.darkWood, catPos.x, 0.05, catPos.z, 0, 0, 0, 0.35, 0.1, 0.35);
  add(stat, C, PALETTE.red, catPos.x, 0.95, catPos.z, 0, 0, 0, 0.42, 0.14, 0.42);
  const cat = new Group(); cat.position.set(catPos.x, 1.02, catPos.z); cat.rotation.y = 0.8; root.add(cat);
  {
    const p: Parts = [];
    add(p, S, 0x1a1a1a, 0, 0.2, 0, 0, 0, 0, 0.36, 0.22, 0.26);           // tux body
    add(p, S, 0xffffff, 0, 0.2, 0.18, 0, 0, 0, 0.14, 0.15, 0.1);          // shirt front
    add(p, box, PALETTE.red, 0, 0.33, 0.25, 0, 0, 0, 0.14, 0.06, 0.04);   // bow tie
    add(p, S, 0xff9a3c, 0.32, 0.28, 0.06, 0, 0, 0, 0.2);                  // head (ginger)
    add(p, new ConeGeometry(1, 1, 4), 0xff9a3c, 0.26, 0.48, 0.04, 0, 0, 0.3, 0.07, 0.14, 0.07);
    add(p, new ConeGeometry(1, 1, 4), 0xff9a3c, 0.42, 0.46, 0.08, 0, 0, -0.3, 0.07, 0.14, 0.07);
    add(p, box, PALETTE.black, 0.3, 0.3, 0.24, 0, 0, 0.1, 0.07, 0.015, 0.02); // sleepy eyes
    add(p, box, PALETTE.black, 0.42, 0.3, 0.2, 0, 0, -0.1, 0.07, 0.015, 0.02);
    add(p, C, 0xff9a3c, -0.35, 0.1, 0.15, 0, 0, 1.2, 0.05, 0.45, 0.05);   // tail
    build(p, cat);
  }

  // --- bouncer in shades by the entrance ---
  const bouncer = new Group(); bouncer.position.set(3.7, 0, 18.2); bouncer.rotation.y = -0.4; root.add(bouncer);
  {
    const p: Parts = [];
    // charcoal, not black, and no shadow on him: by the door he read as an unlit silhouette (Q4 R29)
    humanoid(p, q, { skin: 0x9a6230, shirt: 0x4a4d7c, pants: 0x3a3c63, scale: 1.25, belly: 1.35 });
    add(p, box, PALETTE.black, 0, 2.25, 0.42, 0, 0, 0, 0.7, 0.14, 0.08);   // shades
    add(p, box, PALETTE.white, 0, 1.42, 0.37, 0, 0, 0, 0.12, 0.25, 0.04);   // shirt v
    add(p, box, PALETTE.red, 0, 1.42, 0.39, 0, 0, 0, 0.08, 0.2, 0.03);      // tie
    add(p, box, PALETTE.gold, 0.35, 1.45, 0.35, 0, 0, 0, 0.18, 0.06, 0.03); // badge
    add(p, box, 0x3a2a1a, 0, 1.8, 0.5, 0, 0, 0, 0.3, 0.04, 0.04);           // stern mouth
    add(p, S, PALETTE.black, 0.6, 2.25, 0, 0, 0, 0, 0.06);                   // earpiece
    build(p, bouncer).receiveShadow = false;
  }

  // --- waiter robot gliding on a loop with a tray ---
  const waiter = new Group(); root.add(waiter);
  const waiterPath = { cx: 0, cz: 8, rx: 4.2, rz: 3.2 };
  const waiterHead = new Group(); waiterHead.position.y = 1.55; waiter.add(waiterHead);
  {
    const p: Parts = [];
    add(p, C, 0x9aa5b1, 0, 0.12, 0, 0, 0, 0, 0.45, 0.24, 0.45);            // hover base
    add(p, C, PALETTE.neonCyan, 0, 0.0, 0, 0, 0, 0, 0.4, 0.04, 0.4);
    add(p, C, 0xc9d2dc, 0, 0.75, 0, 0, 0, 0, 0.32, 1.0, 0.32);              // body
    add(p, box, PALETTE.white, 0, 0.95, 0.28, 0, 0, 0, 0.3, 0.4, 0.08);     // shirt
    add(p, box, PALETTE.black, 0, 1.1, 0.33, 0, 0, 0, 0.18, 0.08, 0.04);    // bow tie
    add(p, C, 0x9aa5b1, 0.42, 1.05, 0.15, 0.4, 0, -1.2, 0.06, 0.55, 0.06);  // arm to tray
    add(p, C, 0x9aa5b1, -0.38, 0.8, 0, 0, 0, 0.3, 0.06, 0.5, 0.06);
    add(p, C, 0xd0d0d0, 0.75, 1.22, 0.3, 0, 0, 0, 0.42, 0.04, 0.42);        // tray
    add(p, C, 0xa0e8ff, 0.6, 1.4, 0.25, 0, 0, 0, 0.07, 0.3, 0.07);          // glasses
    add(p, C, 0xffb3e0, 0.85, 1.4, 0.4, 0, 0, 0, 0.07, 0.3, 0.07);
    add(p, S, PALETTE.cactus, 0.85, 1.6, 0.4, 0, 0, 0, 0.04);
    add(p, C, 0xffd23f, 0.8, 1.38, 0.12, 0, 0, 0, 0.08, 0.26, 0.08);
    build(p, waiter);
    const h: Parts = [];
    add(h, box, 0xc9d2dc, 0, 0.25, 0, 0, 0, 0, 0.8, 0.55, 0.6);             // tv head
    add(h, box, 0x1a1a40, 0, 0.25, 0.3, 0, 0, 0, 0.66, 0.42, 0.04);
    add(h, S, PALETTE.neonCyan, -0.16, 0.3, 0.33, 0, 0, 0, 0.08);
    add(h, S, PALETTE.neonCyan, 0.16, 0.3, 0.33, 0, 0, 0, 0.08);
    add(h, box, PALETTE.neonCyan, 0, 0.12, 0.33, 0, 0, 0, 0.22, 0.04, 0.02);
    add(h, C, 0x9aa5b1, 0, 0.65, 0, 0, 0, 0, 0.02, 0.3, 0.02);
    add(h, S, PALETTE.red, 0, 0.82, 0, 0, 0, 0, 0.07);
    build(h, waiterHead);
  }

  // --- nervous accountant pacing with a calculator ---
  const acct = new Group(); root.add(acct);
  const acctPath = { x0: -8, x1: -3, z: -6 };
  {
    const p: Parts = [];
    humanoid(p, q, { skin: PALETTE.skin, shirt: 0xb0c4de, pants: 0x4a4a5a, hair: 0x6b4423, scale: 0.9 });
    eyes(p, q, 0.9);
    for (const x of [-0.16, 0.16]) add(p, new TorusGeometry(1, 0.15, 6, q), PALETTE.black, x * 0.9, 1.78 * 0.9, 0.44 * 0.9, 0, 0, 0, 0.13);
    add(p, box, PALETTE.red, 0, 1.0, 0.27, 0, 0, 0, 0.06, 0.3, 0.03);         // tie
    add(p, box, 0x333333, 0.25, 0.85, 0.35, -0.6, 0, 0, 0.22, 0.32, 0.06);    // calculator
    add(p, box, 0x7dff5c, 0.25, 0.93, 0.39, -0.6, 0, 0, 0.16, 0.08, 0.02);
    add(p, S, 0x9ad8ff, 0.36, 1.86, 0.3, 0, 0, 0, 0.06, 0.09, 0.05);           // sweat drop
    add(p, box, 0x3a2a1a, 0, 1.43, 0.38, 0, 0, 0, 0.16, 0.03, 0.03);          // worried mouth
    build(p, acct);
  }

  build(stat, root).name = "props-static";

  // --- talkable NPCs: bubbles, facing, patrol pause ---
  let now = 0, waiterT = 0, acctT = 0;
  const yawTo = (o: Object3D, x: number, z: number) => Math.atan2(x - o.position.x, z - o.position.z);
  interface NpcState { obj: Object3D; h: number; talkUntil: number; yaw: number; bub: ReturnType<typeof makeBubble> }
  const st: Record<string, NpcState> = {};
  const mk = (id: string, name: string, role: string, obj: Object3D, h: number): Npc => {
    const s: NpcState = { obj, h, talkUntil: -1, yaw: 0, bub: makeBubble(root) };
    st[id] = s;
    return {
      id, name, role,
      get x() { return obj.position.x; },
      get z() { return obj.position.z; },
      say(text) { s.bub.show(text, now); },
      face(x, z) { s.yaw = yawTo(obj, x, z); s.talkUntil = now + 5; },
    };
  };
  const npcs: Npc[] = [
    mk("bouncer", "Big Doug", "Bouncer", bouncer, 3.5),
    mk("waiter", "W-8R", "Waiter robot", waiter, 2.9),
    mk("cat", "Mr. Whiskers", "Cat in a tuxedo", cat, 2.1),
    mk("accountant", "Gary Pennyworth", "Accountant", acct, 2.5),
    mk("chicken", "The Chicken", "Inflatable chicken", chicken, 4.0),
  ];
  const talking = (id: string) => now < st[id].talkUntil;
  // ---- gags: held / dropped / punched / knocked out ----
  interface Gag { home: Vector3; homeRy: number; held: boolean; drop: Vector3 | null; dazedUntil: number; backT: number; hitT: number; koUntil: number }
  const gag: Record<string, Gag> = {};
  for (const id of Object.keys(st)) {
    const o = st[id].obj;
    gag[id] = { home: o.position.clone(), homeRy: o.rotation.y, held: false, drop: null, dazedUntil: 0, backT: 0, hitT: -1, koUntil: 0 };
  }
  const PATROL = new Set(["waiter", "accountant"]);
  const _v = new Vector3();
  const physics: NpcPhysics = {
    obj: (id) => st[id]?.obj,
    setHeld(id, held) {
      const g = gag[id];
      if (!g) return;
      g.held = held;
      if (held) { g.drop = null; g.koUntil = 0; }
    },
    drop(id, x, z, thrown) {
      const g = gag[id];
      if (!g) return;
      g.held = false;
      g.drop = new Vector3(x, 0, z);
      g.dazedUntil = now + (thrown ? 5 : 3);
      g.backT = 0;
      st[id].obj.rotation.set(0, st[id].obj.rotation.y, 0);
    },
    hit(id) { const g = gag[id]; if (g) g.hitT = 0; },
    knockOut(id, seconds) {
      const g = gag[id];
      if (!g) return;
      g.koUntil = now + seconds;
      if (!g.drop) { g.drop = st[id].obj.position.clone(); g.drop.y = 0; }
      g.dazedUntil = Math.max(g.dazedUntil, now + seconds + 1);
      g.backT = 0;
    },
  };
  /** After the normal animation: apply held / dropped / hit / KO overrides. */
  function applyGags(dt: number) {
    for (const id of Object.keys(gag)) {
      const g = gag[id], o = st[id].obj;
      if (g.held) continue; // main.ts places it over the carrier's head
      if (g.drop) {
        const normal = PATROL.has(id) ? _v.copy(o.position) : _v.copy(g.home);
        const away = now < g.dazedUntil;
        if (!away) g.backT = Math.min(1, g.backT + dt / 2);
        const k = g.backT * g.backT * (3 - 2 * g.backT);
        o.position.set(g.drop.x + (normal.x - g.drop.x) * k, normal.y * k, g.drop.z + (normal.z - g.drop.z) * k);
        if (now < g.koUntil) o.rotation.set(-Math.PI / 2 + Math.sin(now * 2) * 0.05, o.rotation.y, 0);
        else if (away) o.rotation.set(0, o.rotation.y + dt * 3, Math.sin(now * 7) * 0.15); // dizzy spin
        else o.rotation.x = o.rotation.z = 0;
        if (g.backT >= 1) { g.drop = null; if (!PATROL.has(id)) { o.position.copy(g.home); o.rotation.set(0, g.homeRy, 0); } }
      }
      if (g.hitT >= 0) {
        g.hitT += dt;
        const u = g.hitT / 0.4;
        if (u >= 1) g.hitT = -1;
        else { o.rotation.z += Math.sin(g.hitT * 45) * 0.25 * (1 - u); o.position.y += Math.sin(u * Math.PI) * 0.15; }
      }
    }
  }
  /** Smoothly turn `o` to yaw `a`. */
  const turn = (o: Object3D, a: number, dt: number) => {
    let d = a - o.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
    o.rotation.y += d * Math.min(1, dt * 8);
  };

  return {
    root,
    npcs,
    physics,
    update(t, dt) {
      now = t;
      bouncer.position.y = Math.abs(Math.sin(t * 1.2)) * 0.03;
      if (talking("bouncer")) turn(bouncer, st.bouncer.yaw, dt);
      else bouncer.rotation.y = -0.4 + Math.sin(t * 0.4) * 0.35;
      // waiter on an ellipse, facing travel direction (pauses while talking)
      if (!talking("waiter")) waiterT += dt;
      const a = waiterT * 0.35;
      waiter.position.set(waiterPath.cx + Math.cos(a) * waiterPath.rx, 0.12 + Math.sin(t * 3) * 0.05, waiterPath.cz + Math.sin(a) * waiterPath.rz);
      if (talking("waiter")) turn(waiter, st.waiter.yaw, dt);
      else waiter.rotation.y = Math.atan2(-Math.sin(a) * waiterPath.rx, Math.cos(a) * waiterPath.rz);
      waiterHead.rotation.z = Math.sin(t * 2) * 0.1;
      // accountant pacing back and forth (stops to talk, still jittery)
      if (!talking("accountant")) acctT += dt;
      const period = 7, ph = (acctT % period) / period, fwd = ph < 0.5, f = fwd ? ph * 2 : 2 - ph * 2;
      acct.position.set(acctPath.x0 + (acctPath.x1 - acctPath.x0) * (0.5 - Math.cos(f * Math.PI) / 2), Math.abs(Math.sin(t * 9)) * 0.08, acctPath.z);
      if (talking("accountant")) turn(acct, st.accountant.yaw, dt);
      else acct.rotation.y = (fwd ? Math.PI / 2 : -Math.PI / 2) + Math.sin(t * 9) * 0.12;
      acct.rotation.z = Math.sin(t * 18) * 0.03; // jittery
      // sleeping cat breathing (one eye open when spoken to: it just turns a bit)
      cat.scale.set(1, 1 + Math.sin(t * 1.5) * 0.06, 1 + Math.sin(t * 1.5) * 0.03);
      if (talking("cat")) turn(cat, st.cat.yaw - Math.PI / 2, dt);
      // inflatable chicken sways
      chicken.rotation.z = Math.sin(t * 0.9) * 0.06;
      chicken.rotation.x = Math.sin(t * 0.7 + 1) * 0.04;
      chicken.scale.setScalar(1 + Math.sin(t * 2.1) * 0.015);
      if (talking("chicken")) turn(chicken, st.chicken.yaw, dt);
      applyGags(dt);
      for (const [id, s] of Object.entries(st)) s.bub.tick(t, s.obj.position.x, s.h + Math.max(0, s.obj.position.y - gag[id].home.y), s.obj.position.z);
    },
  };
}
