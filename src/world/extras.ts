// Ambient life and visual jokes: a secret room behind a bookshelf, wandering patrons, ceiling fans, a flickering
// neon sign, a janitor and his eternal spill, a cat loafing on a slot machine, a confetti cannon, a roomba with a
// top hat, and a handful of cosmetic interactables (no money effects).
// Cheap by design: statics are merged into 4 meshes (toon, glow, paper atlas, neon atlas), crowds use InstancedMesh,
// and update() allocates nothing. Solid footprints are copied into shared/colliders.ts (see "extras.ts" there).
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Euler,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Quaternion, Scene, SphereGeometry, TorusGeometry, Vector3, Group,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { FLOOR, OBSTACLES } from "../../shared/layout";
import { RV_SPOT } from "../../shared/town";
import { PALETTE, canvasTex, glow, toon } from "./materials";

export interface Interactable {
  id: string;
  x: number;
  z: number;
  /** Use radius: the prompt shows when the player is within r of (x, z). */
  r: number;
  label: string;
  /** Plays the joke and returns a line to show as a toast. Cosmetic only. */
  onUse(): string;
}

/** Secret room in the free north-east corner (east wall at FLOOR.maxX). Copied into shared/colliders.ts. */
export const SECRET_ROOM = { minX: 28, maxX: FLOOR.maxX, minZ: -20.5, maxZ: -12, doorMinX: 29.2, doorMaxX: 30.6, wallT: 0.25, wallH: 3.2 };

type Parts = BufferGeometry[];
const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _p = new Vector3(), _c = new Color(), _e = new Euler();

/** Add a coloured, transformed, non-indexed copy of `geo` (no uv) to `parts`. */
function add(parts: Parts, geo: BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute("uv");
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  const n = g.getAttribute("position").count, col = new Float32Array(n * 3);
  _c.setHex(color).convertSRGBToLinear();
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute("color", new BufferAttribute(col, 3));
  parts.push(g);
}
const merged = (parts: Parts) => mergeGeometries(parts)!;
const vcToon = () => toon(0xffffff, { vertexColors: true });
const vcGlow = () => glow(0xffffff, { vertexColors: true });

// ---- one 512² canvas atlas for every label, poster and neon word in this file
const AT = 512;
type Rect = [number, number, number, number];
const R = {
  emp: [0, 0, 256, 128] as Rect, vend: [256, 0, 128, 192] as Rect, sugg: [384, 0, 128, 48] as Rect, claw: [384, 48, 128, 32] as Rect,
  iou: [384, 80, 128, 48] as Rect, party: [384, 128, 128, 32] as Rect, screen: [384, 160, 128, 64] as Rect,
  plaque: [0, 128, 256, 40] as Rect, praise: [0, 168, 256, 48] as Rect, duckArt: [256, 192, 96, 96] as Rect,
  neonPlay: [0, 224, 256, 72] as Rect, neonResp: [0, 296, 512, 72] as Rect,
};

function drawAtlas(g: CanvasRenderingContext2D) {
  const text = (s: string, x: number, y: number, px: number, col: string, font = "sans-serif") => {
    g.font = `bold ${px}px ${font}`; g.fillStyle = col; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(s, x, y);
  };
  const paper = ([x, y, w, h]: Rect, bg: string, border = "#1a1a1a") => { g.fillStyle = border; g.fillRect(x, y, w, h); g.fillStyle = bg; g.fillRect(x + 3, y + 3, w - 6, h - 6); };
  const catFace = (cx: number, cy: number, s: number) => {
    g.fillStyle = "#ff9a3c";
    g.beginPath(); g.moveTo(cx - s, cy - s * 0.2); g.lineTo(cx - s * 0.75, cy - s * 1.2); g.lineTo(cx - s * 0.2, cy - s * 0.8); g.fill();
    g.beginPath(); g.moveTo(cx + s, cy - s * 0.2); g.lineTo(cx + s * 0.75, cy - s * 1.2); g.lineTo(cx + s * 0.2, cy - s * 0.8); g.fill();
    g.beginPath(); g.arc(cx, cy, s, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1a1a1a"; g.fillRect(cx - s * 0.55, cy - s * 0.15, s * 0.35, s * 0.08); g.fillRect(cx + s * 0.2, cy - s * 0.15, s * 0.35, s * 0.08);
    g.fillStyle = "#ff4fa3"; g.beginPath(); g.arc(cx, cy + s * 0.2, s * 0.12, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#d7263d"; g.fillRect(cx - s * 0.35, cy + s * 0.95, s * 0.7, s * 0.22); // bow tie
  };
  // employee of the month: the same cat, every month
  { const [x, y, w] = R.emp; paper(R.emp, "#5b2a86", "#f2c230"); text("EMPLOYEE OF THE MONTH", x + w / 2, y + 16, 15, "#fff35c");
    ["JAN", "FEB", "MAR", "APR"].forEach((mo, i) => { const fx = x + 12 + i * 60, fy = y + 30;
      g.fillStyle = "#f2c230"; g.fillRect(fx, fy, 52, 70); g.fillStyle = "#ffe9b0"; g.fillRect(fx + 4, fy + 4, 44, 62);
      catFace(fx + 26, fy + 34, 13); text(mo, fx + 26, fy + 84, 12, "#ffe9b0"); });
    text("(he has never clocked in)", x + w / 2, y + 118, 10, "#ffb3e0"); }
  // regret-o-matic front
  { const [x, y, w] = R.vend; paper(R.vend, "#1e2a3a", "#3ff6ff"); text("REGRET-O-MATIC", x + w / 2, y + 16, 13, "#3ff6ff");
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) { const bx = x + 10 + c * 37, by = y + 32 + r * 36;
      g.fillStyle = "#2c3e55"; g.fillRect(bx, by, 32, 30); g.fillStyle = ["#ff4fa3", "#fff35c", "#7dff5c"][(r + c) % 3]; g.fillRect(bx + 6, by + 4, 20, 14);
      text("REGRET", bx + 16, by + 24, 7, "#ffffff"); }
    text("ALL ITEMS: REGRET", x + w / 2, y + 180, 10, "#ff4fa3"); }
  paper(R.sugg, "#ffe9b0"); text("SUGGESTIONS", R.sugg[0] + 64, R.sugg[1] + 17, 15, "#1a1a1a"); text("↓ shredder ↓", R.sugg[0] + 64, R.sugg[1] + 35, 11, "#d7263d");
  paper(R.claw, "#ff4fa3", "#fff35c"); text("CLAW OF FATE", R.claw[0] + 64, R.claw[1] + 16, 15, "#ffffff");
  paper(R.iou, "#ffe9b0"); text("EMERGENCY", R.iou[0] + 64, R.iou[1] + 16, 16, "#d7263d"); text("FUND", R.iou[0] + 64, R.iou[1] + 34, 16, "#d7263d");
  paper(R.party, "#fff35c", "#ff4fa3"); text("PARTY TIME", R.party[0] + 64, R.party[1] + 16, 16, "#d7263d");
  paper(R.screen, "#0a2a12", "#333333"); text("ALL CLEAR :)", R.screen[0] + 64, R.screen[1] + 24, 17, "#7dff5c", "monospace"); text("cam 1  zzz", R.screen[0] + 64, R.screen[1] + 46, 13, "#7dff5c", "monospace");
  paper(R.plaque, "#4a230f", "#f2c230"); text("NOTHING TO SEE HERE", R.plaque[0] + 128, R.plaque[1] + 20, 18, "#ffe9b0");
  paper(R.praise, "#d7263d", "#f2c230"); text("PRAISE THE DUCK", R.praise[0] + 128, R.praise[1] + 24, 26, "#fff35c");
  // the suspicious painting: a duck, staring
  { const [x, y] = R.duckArt; paper(R.duckArt, "#3fa0d8", "#f2c230"); g.fillStyle = "#ffd23f";
    g.beginPath(); g.ellipse(x + 50, y + 62, 28, 18, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(x + 38, y + 36, 15, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#ff8c1a"; g.fillRect(x + 14, y + 36, 14, 7);
    g.fillStyle = "#ffffff"; g.beginPath(); g.arc(x + 36, y + 32, 6, 0, Math.PI * 2); g.fill(); g.fillStyle = "#1a1a1a"; g.beginPath(); g.arc(x + 33, y + 33, 3, 0, Math.PI * 2); g.fill(); }
  // neon words on transparent background
  const neon = ([x, y, w, h]: Rect, s: string, col: string) => {
    g.clearRect(x, y, w, h); g.save(); g.shadowColor = col; g.shadowBlur = 14; g.font = `bold ${h * 0.62}px sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle"; g.strokeStyle = col; g.lineWidth = 6; g.strokeText(s, x + w / 2, y + h / 2);
    g.fillStyle = "#ffffff"; g.fillText(s, x + w / 2, y + h / 2); g.restore();
  };
  neon(R.neonPlay, "PLAY", "#ff3fbf");
  neon(R.neonResp, "RESPONSIBLY", "#3ff6ff");
}

/** A plane (w x h, facing +Z before rotation) textured with atlas rect `r`. */
function quad(parts: Parts, r: Rect, x: number, y: number, z: number, ry: number, w: number, h: number, rz = 0) {
  const g = new PlaneGeometry(w, h).toNonIndexed();
  const uv = g.getAttribute("uv") as BufferAttribute, i = 1.5 / AT;
  const u0 = r[0] / AT + i, u1 = (r[0] + r[2]) / AT - i, v1 = 1 - r[1] / AT - i, v0 = 1 - (r[1] + r[3]) / AT + i;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
  _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(0, ry, rz)), _s.set(1, 1, 1));
  g.applyMatrix4(_m);
  parts.push(g);
}

/** Polyline path helper: position along a closed loop by distance. */
function makePath(pts: [number, number][]) {
  const n = pts.length, cum = new Float32Array(n + 1);
  for (let i = 0; i < n; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n]; cum[i + 1] = cum[i] + Math.hypot(bx - ax, bz - az); }
  const len = cum[n];
  const out = { x: 0, z: 0, yaw: 0 };
  return {
    len,
    at(s: number) {
      s = ((s % len) + len) % len;
      let i = 0; while (i < n - 1 && cum[i + 1] < s) i++;
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % n], f = (s - cum[i]) / Math.max(1e-6, cum[i + 1] - cum[i]);
      out.x = ax + (bx - ax) * f; out.z = az + (bz - az) * f; out.yaw = Math.atan2(bx - ax, bz - az);
      return out;
    },
  };
}
const ellipse = (cx: number, cz: number, rx: number, rz: number, n = 20): [number, number][] =>
  Array.from({ length: n }, (_, i) => [cx + Math.cos((i / n) * Math.PI * 2) * rx, cz + Math.sin((i / n) * Math.PI * 2) * rz] as [number, number]);
/** Walk to the end and back. */
const pingPong = (a: [number, number], b: [number, number]): [number, number][] => [a, b];

/** Cycle through lines in order so repeats feel deliberate. */
function lines(list: string[]) { let i = 0; return () => list[i++ % list.length]; }

export function createExtras(scene: Scene, quality: "low" | "high"): { root: Group; update(t: number, dt: number): void; interactables: Interactable[] } {
  const hi = quality === "high";
  const q = hi ? 14 : 8;
  const root = new Group(); root.name = "extras"; scene.add(root);
  const S = new SphereGeometry(1, q, Math.max(6, (q * 0.6) | 0)), C = new CylinderGeometry(1, 1, 1, q), B = new BoxGeometry(1, 1, 1);
  const Cone = new ConeGeometry(1, 1, q), Tor = new TorusGeometry(1, 0.12, 6, q * 2);
  const stat: Parts = [], lit: Parts = [], paperP: Parts = [], neonP: Parts = [], neonFlick: Parts = [];
  const W = FLOOR, P = PALETTE;
  const atlas = canvasTex(AT, AT, drawAtlas);

  // =========================================================== 1. secret room
  const SR = SECRET_ROOM, T = SR.wallT, H = SR.wallH;
  const wallCol = 0x9a5ac0, trim = P.gold;
  const wall = (cx: number, cz: number, sx: number, sz: number) => {
    add(stat, B, wallCol, cx, H / 2, cz, 0, 0, 0, sx, H, sz);
    add(stat, B, trim, cx, H + 0.05, cz, 0, 0, 0, sx + 0.06, 0.1, sz + 0.06);
    add(stat, B, P.darkWood, cx, 0.12, cz, 0, 0, 0, sx + 0.04, 0.24, sz + 0.04); // skirting
  };
  const midZ = (SR.minZ + SR.maxZ) / 2;
  wall(SR.minX, midZ, T, SR.maxZ - SR.minZ + T);                                           // west wall
  wall((SR.minX + SR.maxX) / 2, SR.minZ, SR.maxX - SR.minX, T);                            // back wall
  wall((SR.minX + SR.doorMinX) / 2, SR.maxZ, SR.doorMinX - SR.minX, T);                    // front wall, left of door
  wall((SR.doorMaxX + SR.maxX) / 2, SR.maxZ, SR.maxX - SR.doorMaxX, T);                    // front wall, right of door
  add(stat, B, wallCol, (SR.doorMinX + SR.doorMaxX) / 2, 2.9, SR.maxZ, 0, 0, 0, SR.doorMaxX - SR.doorMinX, 0.6, T); // lintel
  add(stat, B, trim, (SR.doorMinX + SR.doorMaxX) / 2, H + 0.05, SR.maxZ, 0, 0, 0, SR.doorMaxX - SR.doorMinX, 0.1, T + 0.06);
  add(stat, B, 0x6a3a7a, (SR.minX + SR.maxX) / 2, 0.02, midZ, 0, 0, 0, SR.maxX - SR.minX, 0.04, SR.maxZ - SR.minZ); // dark floor
  // the suspicious painting outside, crooked, on the west face
  add(stat, B, P.gold, SR.minX - T / 2 - 0.03, 1.9, -16, 0.12, 0, 0, 0.05, 1.05, 1.05);
  quad(paperP, R.duckArt, SR.minX - T / 2 - 0.06, 1.9, -16, -Math.PI / 2, 0.9, 0.9, 0.12);
  // lever plate on the front wall left of the door
  const lv = { x: 28.6, y: 1.3, z: SR.maxZ + T / 2 };
  add(stat, B, 0x555566, lv.x, lv.y, lv.z + 0.02, 0, 0, 0, 0.3, 0.45, 0.04);
  const lever = new Mesh((() => { const p: Parts = []; add(p, C, 0xcccccc, 0, 0.22, 0, 0, 0, 0, 0.03, 0.44, 0.03); add(p, S, P.red, 0, 0.46, 0, 0, 0, 0, 0.07); add(p, C, 0x333333, 0, 0, 0, 0, 0, Math.PI / 2, 0.06, 0.14, 0.06); return merged(p); })(), vcToon());
  lever.position.set(lv.x, lv.y, lv.z + 0.06); lever.rotation.x = 0.4; root.add(lever);
  // the bookshelf door (slides back, then aside)
  const shelfW = SR.doorMaxX - SR.doorMinX, shelfH = 2.58;
  const shelf = new Mesh((() => {
    const p: Parts = [];
    add(p, B, P.wood, 0, shelfH / 2, 0, 0, 0, 0, shelfW, shelfH, 0.28);
    add(p, B, P.darkWood, 0, shelfH / 2, 0.08, 0, 0, 0, shelfW - 0.12, shelfH - 0.12, 0.14);
    const bookCols = [P.red, P.teal, P.yellow, P.purple, P.orange, P.cream, P.pink, 0x2a6ad0];
    let k = 0;
    for (let row = 0; row < 4; row++) {
      const y0 = 0.12 + row * 0.6;
      add(p, B, P.wood, 0, y0, 0.12, 0, 0, 0, shelfW - 0.1, 0.05, 0.22);
      let x = -shelfW / 2 + 0.1;
      while (x < shelfW / 2 - 0.16) {
        const bw = 0.07 + ((k * 37) % 5) * 0.012, bh = 0.36 + ((k * 13) % 4) * 0.04, lean = k % 9 === 4 ? 0.25 : 0;
        add(p, B, bookCols[k % bookCols.length], x + bw / 2, y0 + 0.03 + bh / 2, 0.1 + (row === 2 && k % 6 === 3 ? 0.12 : 0), 0, 0, lean, bw, bh, 0.18);
        x += bw + 0.01 + lean * 0.1; k++;
      }
    }
    return merged(p);
  })(), vcToon());
  const shelfClosed = { x: (SR.doorMinX + SR.doorMaxX) / 2, z: SR.maxZ };
  shelf.position.set(shelfClosed.x, 0, shelfClosed.z); root.add(shelf);
  quad(paperP, R.plaque, shelfClosed.x, H - 0.3, SR.maxZ + T / 2 + 0.01, 0, 1.4, 0.22); // on the lintel
  // inside: the golden duck shrine at the back
  const shrine = { x: 30.1, z: SR.minZ + 1.0 };
  add(stat, C, P.purple, shrine.x, 0.3, shrine.z, 0, 0, 0, 0.55, 0.6, 0.55);
  add(stat, C, P.gold, shrine.x, 0.62, shrine.z, 0, 0, 0, 0.6, 0.06, 0.6);
  add(stat, C, P.red, shrine.x, 0.72, shrine.z, 0, 0, 0, 0.42, 0.12, 0.42);                  // cushion
  for (let i = 0; i < 5; i++) {                                                             // candles
    const a = Math.PI * (0.1 + i * 0.2), cx = shrine.x + Math.cos(a) * 0.95, cz = shrine.z + Math.sin(a) * 0.55 + 0.1;
    add(stat, C, P.cream, cx, 0.18 + (i % 2) * 0.05, cz, 0, 0, 0, 0.06, 0.36 + (i % 2) * 0.1, 0.06);
    add(lit, S, P.orange, cx, 0.42 + (i % 2) * 0.1, cz, 0, 0, 0, 0.045, 0.08, 0.045);
  }
  add(lit, Tor, P.neonYellow, shrine.x, 1.75, shrine.z, Math.PI / 2, 0, 0, 0.35, 0.35, 0.6);  // halo
  quad(paperP, R.praise, shrine.x, 2.3, SR.minZ + T / 2 + 0.01, 0, 2.0, 0.38);
  const duck = new Mesh((() => {
    const p: Parts = [];
    add(p, S, P.gold, 0, 0.22, 0, 0, 0, 0, 0.3, 0.22, 0.24);
    add(p, S, P.gold, 0.02, 0.52, 0.12, 0, 0, 0, 0.17);
    add(p, S, 0xffe07a, -0.22, 0.32, 0, 0, 0, 0.5, 0.1, 0.14, 0.08);                         // tail
    add(p, Cone, P.orange, 0.02, 0.5, 0.33, Math.PI / 2, 0, 0, 0.08, 0.16, 0.05);
    for (const x of [-0.08, 0.1]) add(p, S, P.black, x, 0.58, 0.26, 0, 0, 0, 0.03);
    add(p, B, P.black, 0.02, 0.74, 0.1, 0, 0, 0, 0.14, 0.1, 0.14);                             // tiny top hat
    add(p, B, P.black, 0.02, 0.69, 0.1, 0, 0, 0, 0.24, 0.02, 0.24);
    return merged(p);
  })(), toon(0xffffff, { vertexColors: true, emissive: 0x3a2a00, key: "duck" }));
  duck.position.set(shrine.x, 0.78, shrine.z); root.add(duck);
  // inside: the sleeping security guard behind a desk of monitors that all say ALL CLEAR
  const guard = { x: 28.85, z: -15.9 };
  add(stat, B, P.wood, guard.x, 0.38, guard.z + 0.75, 0, 0, 0, 1.0, 0.06, 0.55);              // desk top
  for (const dx of [-0.44, 0.44]) add(stat, B, P.darkWood, guard.x + dx, 0.18, guard.z + 0.75, 0, 0, 0, 0.06, 0.36, 0.5);
  add(stat, B, 0x222222, guard.x - 0.2, 0.62, guard.z + 0.85, 0, 0, 0, 0.5, 0.36, 0.06);    // monitor
  add(stat, B, 0x222222, guard.x - 0.2, 0.44, guard.z + 0.85, 0, 0, 0, 0.06, 0.1, 0.06);
  quad(paperP, R.screen, guard.x - 0.2, 0.62, guard.z + 0.885, 0, 0.44, 0.3);
  add(stat, Tor, 0xe0a060, guard.x + 0.3, 0.43, guard.z + 0.7, Math.PI / 2, 0, 0, 0.09, 0.09, 2.5);  // donut
  add(stat, Tor, P.pink, guard.x + 0.3, 0.45, guard.z + 0.7, Math.PI / 2, 0, 0, 0.088, 0.088, 1.8);
  add(stat, B, P.darkWood, guard.x, 0.25, guard.z - 0.05, 0, 0, 0, 0.5, 0.06, 0.5);          // chair
  add(stat, B, P.darkWood, guard.x, 0.55, guard.z - 0.3, -0.25, 0, 0, 0.5, 0.6, 0.06);
  add(stat, C, 0x222233, guard.x, 0.12, guard.z - 0.05, 0, 0, 0, 0.04, 0.24, 0.04);
  {
    const gx = guard.x, gz = guard.z - 0.05;
    add(stat, S, 0x2a3a6a, gx, 0.6, gz, -0.3, 0, 0, 0.3, 0.36, 0.26);                        // body, slumped back
    for (const s of [-1, 1]) {
      add(stat, C, 0x22304f, gx + s * 0.13, 0.32, gz + 0.25, Math.PI / 2, 0, 0, 0.08, 0.45, 0.08); // thighs
      add(stat, C, 0x22304f, gx + s * 0.13, 0.15, gz + 0.48, 0, 0, 0, 0.07, 0.32, 0.07);
      add(stat, C, 0x2a3a6a, gx + s * 0.34, 0.5, gz, 0, 0, s * 0.3, 0.06, 0.4, 0.06);            // dangling arms
    }
    add(stat, B, P.gold, gx + 0.15, 0.75, gz + 0.22, 0, 0, 0, 0.08, 0.06, 0.02);              // badge
    add(stat, S, P.skin, gx, 1.07, gz - 0.12, 0, 0, 0, 0.24, 0.22, 0.22);                     // head, tipped back
    add(stat, C, 0x1a2a5a, gx, 1.26, gz - 0.16, -0.5, 0, 0, 0.21, 0.08, 0.21);               // cap
    add(stat, B, 0x1a2a5a, gx, 1.27, gz + 0.06, -0.5, 0, 0, 0.3, 0.02, 0.18);                 // peak
    add(stat, S, P.black, gx, 1.03, gz + 0.06, 0, 0, 0, 0.06, 0.05, 0.03);                    // snoring mouth
    for (const s of [-1, 1]) add(stat, B, P.black, gx + s * 0.08, 1.14, gz + 0.05, -0.5, 0, 0, 0.07, 0.012, 0.01);
    add(stat, S, 0x9ad8ff, gx + 0.1, 0.97, gz + 0.1, 0, 0, 0, 0.02, 0.05, 0.02);              // drool
  }
  const zzz = new InstancedMesh((() => { const p: Parts = []; add(p, B, 0xffffff, 0, 0.12, 0, 0, 0, 0, 0.26, 0.05, 0.03); add(p, B, 0xffffff, 0, -0.12, 0, 0, 0, 0, 0.26, 0.05, 0.03); add(p, B, 0xffffff, 0, 0, 0, 0, 0, Math.PI / 4, 0.36, 0.05, 0.03); return merged(p); })(), glow(P.neonCyan), 3);
  zzz.instanceMatrix.setUsage(DynamicDrawUsage); zzz.frustumCulled = false; root.add(zzz);
  // inside: a heap of IOUs, the "emergency fund"
  const iou = { x: 31.1, z: -13.7 };
  for (let i = 0; i < (hi ? 46 : 28); i++) {
    const a = i * 2.39996, d = Math.sqrt(i / 46) * 0.75, y = 0.02 + Math.max(0, 0.45 - d * 0.6) * ((i * 7) % 5) / 4;
    add(stat, B, i % 7 === 0 ? 0xffd9e8 : P.white, iou.x + Math.cos(a) * d, y, iou.z + Math.sin(a) * d * 0.8, ((i * 3) % 5 - 2) * 0.15, a, ((i * 5) % 3 - 1) * 0.2, 0.32, 0.012, 0.22);
  }
  for (let i = 0; i < 4; i++) add(stat, S, P.white, iou.x - 0.5 + i * 0.3, 0.07, iou.z + 0.55, 0, 0, 0, 0.08);  // crumpled ones
  quad(paperP, R.iou, SR.maxX - 0.02, 1.7, iou.z, -Math.PI / 2, 0.8, 0.3);

  // =========================================================== 2. ambient life
  // -- wandering patrons: one InstancedMesh for blobs, one for hats, sharing per-instance matrices
  const loops = [
    makePath([[-1.2, -20.5], [10, -20.5], [10, -11.3], [-1.2, -11.3]]),   // around the wheel stage
    makePath(ellipse(-21, 18, 6, 2)),                                      // west lobby
    makePath(ellipse(21, 18.3, 5.5, 1.8)),                                 // east lobby
    makePath(pingPong([0, -9.5], [0, 2.5])),                               // the long central aisle
    makePath([[-1.2, -20.5], [10, -20.5], [10, -11.3], [-1.2, -11.3]]),   // second walker on the wheel loop
    makePath(pingPong([-14, -20.7], [-3, -20.7])),                         // north corridor
  ];
  const nPat = hi ? 6 : 4;
  const pat = Array.from({ length: nPat }, (_, i) => ({ path: loops[i], speed: 0.7 + ((i * 7) % 5) * 0.08, off: i === 4 ? loops[0].len / 2 : i * 3.1, scale: 0.9 + ((i * 3) % 4) * 0.12 }));
  const blobGeo = (() => {
    const p: Parts = [];
    add(p, S, 0xffffff, 0, 0.55, 0, 0, 0, 0, 0.42, 0.5, 0.38);
    for (const s of [-1, 1]) {
      add(p, S, 0xffffff, s * 0.16, 0.06, 0.08, 0, 0, 0, 0.12, 0.07, 0.17);          // feet
      add(p, S, 0xffffff, s * 0.42, 0.55, 0.05, 0, 0, 0, 0.09);                        // nubby hands
      add(p, S, P.black, s * 0.13, 0.72, 0.34, 0, 0, 0, 0.055, 0.075, 0.04);           // eyes
    }
    add(p, B, P.black, 0, 0.56, 0.37, 0, 0, 0, 0.12, 0.03, 0.02);                      // smug mouth
    add(p, S, 0xffd2b0, 0, 0.64, 0.4, 0, 0, 0, 0.07);                                   // nose (tinted)
    return merged(p);
  })();
  const hatGeo = (() => {
    const p: Parts = [];
    add(p, C, 0xffffff, 0, 1.03, 0, -0.15, 0, 0.12, 0.3, 0.035, 0.3);
    add(p, C, 0xffffff, 0, 1.2, -0.02, -0.15, 0, 0.12, 0.19, 0.32, 0.19);
    add(p, C, 0x555555, 0, 1.08, -0.005, -0.15, 0, 0.12, 0.195, 0.07, 0.195);           // band (darker tint)
    return merged(p);
  })();
  const blobs = new InstancedMesh(blobGeo, vcToon(), nPat), hats = new InstancedMesh(hatGeo, vcToon(), nPat);
  const bodyCols = [0x9ad8ff, 0xffb3e0, 0xb6f59a, 0xffd28a, 0xd0b0ff, 0xff9a8a], hatCols = [P.black, P.red, P.purple, P.teal, P.gold, P.black];
  for (let i = 0; i < nPat; i++) { blobs.setColorAt(i, _c.setHex(bodyCols[i])); hats.setColorAt(i, _c.setHex(hatCols[i])); }
  for (const m of [blobs, hats]) { m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = false; m.castShadow = hi; root.add(m); }

  // -- ceiling fans (one InstancedMesh for both rotors; the second one wobbles alarmingly)
  const fans = [{ x: 0, z: 2.5, wobble: 0.12, speed: 3 }, { x: -13, z: -4.5, wobble: 0, speed: 2.2 }];
  const fanY = 5.0;
  for (const f of fans) {
    add(stat, C, 0x333333, f.x, (fanY + 6) / 2, f.z, 0, 0, 0, 0.04, 6 - fanY, 0.04);
  }
  const rotor = new InstancedMesh((() => {
    const p: Parts = [];
    add(p, C, P.gold, 0, 0, 0, 0, 0, 0, 0.22, 0.2, 0.22);
    add(p, S, 0xfff3c0, 0, -0.18, 0, 0, 0, 0, 0.12);
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; add(p, B, P.wood, Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75, 0.15, -a, 0, 1.2, 0.03, 0.26); }
    return merged(p);
  })(), vcToon(), fans.length);
  rotor.instanceMatrix.setUsage(DynamicDrawUsage); rotor.frustumCulled = false; root.add(rotor);

  // -- flickering neon on the west wall: "PLAY" stays on, "RESPONSIBLY" keeps cutting out
  const nx = W.minX + 0.04, nz = -19;
  add(stat, B, 0x1a1a1a, nx, 3.3, nz, 0, 0, 0, 0.04, 1.4, 3.6);
  quad(neonP, R.neonPlay, nx + 0.03, 3.7, nz, Math.PI / 2, 1.9, 0.53);
  quad(neonFlick, R.neonResp, nx + 0.03, 3.05, nz, Math.PI / 2, 3.4, 0.48);

  // -- janitor mopping a spill that never dries
  const jan = { x: -21.6, z: -21.7 }, spill = { x: -20.6, z: -21.2 };
  add(lit, C, 0x7fd8ff, spill.x, 0.012, spill.z, 0, 0, 0, 0.9, 0.01, 0.6);
  add(lit, C, 0xb8ecff, spill.x + 0.45, 0.014, spill.z + 0.3, 0, 0, 0, 0.4, 0.01, 0.3);
  add(lit, C, 0x7fd8ff, spill.x - 0.6, 0.013, spill.z - 0.2, 0, 0, 0, 0.3, 0.01, 0.22);
  add(stat, C, 0x9a9aa8, jan.x - 0.55, 0.2, jan.z - 0.35, 0, 0, 0, 0.25, 0.4, 0.25);   // bucket
  add(stat, C, 0x5fa8d8, jan.x - 0.55, 0.39, jan.z - 0.35, 0, 0, 0, 0.22, 0.02, 0.22);
  const janitor = new Mesh((() => {
    const p: Parts = [];
    for (const s of [-1, 1]) add(p, C, 0x3a5a8a, s * 0.13, 0.32, 0, 0, 0, 0, 0.1, 0.64, 0.1);
    add(p, S, 0x3a5a8a, 0, 0.95, 0, 0, 0, 0, 0.32, 0.4, 0.27);                       // overalls
    add(p, S, 0x8d5524, 0, 1.55, 0.02, 0, 0, 0, 0.27);                                 // head
    add(p, S, 0xdddddd, 0, 1.45, 0.24, 0, 0, 0, 0.17, 0.07, 0.06);                     // moustache
    add(p, B, P.black, 0, 1.6, 0.25, 0, 0, 0, 0.2, 0.03, 0.02);                        // tired eyes
    add(p, C, P.orange, 0, 1.78, 0, 0.2, 0, 0, 0.26, 0.1, 0.26);                       // cap
    add(p, C, P.wood, 0.42, 0.85, 0.45, 0.9, 0, -0.2, 0.025, 1.6, 0.025);              // mop handle
    add(p, C, 0xe8e2c8, 0.5, 0.07, 1.05, 0, 0, 0, 0.2, 0.12, 0.2);                     // mop head
    for (const s of [-1, 1]) add(p, C, 0x3a5a8a, s * 0.22, 1.0, 0.3, 1.1, 0, 0, 0.06, 0.4, 0.06); // arms forward
    return merged(p);
  })(), vcToon());
  janitor.position.set(jan.x, 0, jan.z); janitor.castShadow = hi; root.add(janitor);
  const janYaw = Math.atan2(spill.x - jan.x, spill.z - jan.z);

  // -- a cat loafing on top of slot machine 1 (static: it does not move. It's a cat.)
  {
    const cx = 14, cy = 2.52, cz = -24.35;
    add(stat, S, 0x444444, cx, cy + 0.13, cz, 0, 0, 0, 0.34, 0.16, 0.2);
    add(stat, S, 0x444444, cx + 0.3, cy + 0.22, cz + 0.04, 0, 0, 0, 0.15);
    for (const s of [-1, 1]) add(stat, Cone, 0x444444, cx + 0.3 + s * 0.08, cy + 0.38, cz + 0.04, 0, 0, -s * 0.3, 0.05, 0.12, 0.05);
    for (const s of [-1, 1]) add(stat, B, P.neonGreen, cx + 0.42, cy + 0.25, cz + 0.04 + s * 0.06, 0, 0, 0, 0.02, 0.02, 0.04);
    add(stat, C, 0x444444, cx - 0.3, cy - 0.15, cz + 0.2, 0.2, 0, 0.1, 0.04, 0.4, 0.04); // tail dangling over the front
  }

  // -- confetti cannon on the wheel stage that fires every so often
  const can = { x: 7.2, z: -19.2 }, aim = new Vector3(-0.55, 1.5, 0.6).normalize();
  {
    add(stat, C, P.darkWood, can.x, 0.15, can.z, 0, 0, 0, 0.45, 0.3, 0.45);
    for (const s of [-1, 1]) add(stat, C, P.black, can.x + s * 0.32, 0.28, can.z, 0, 0, Math.PI / 2, 0.22, 0.06, 0.22);
    _q.setFromUnitVectors(new Vector3(0, 1, 0), aim); _e.setFromQuaternion(_q);
    add(stat, C, P.pink, can.x + aim.x * 0.4, 0.4 + aim.y * 0.4, can.z + aim.z * 0.4, _e.x, _e.y, _e.z, 0.22, 0.9, 0.22);
    add(stat, Tor, P.gold, can.x + aim.x * 0.84, 0.4 + aim.y * 0.84, can.z + aim.z * 0.84, _e.x + Math.PI / 2, _e.y, _e.z, 0.22, 0.22, 1.5);
    quad(paperP, R.party, can.x, 0.18, can.z + 0.455, 0, 0.6, 0.15);
  }
  const muzzle = new Vector3(can.x + aim.x * 0.9, 0.4 + aim.y * 0.9, can.z + aim.z * 0.9);
  const nConf = hi ? 140 : 60;
  const confetti = new InstancedMesh(new PlaneGeometry(0.09, 0.14), new MeshBasicMaterial({ side: DoubleSide, toneMapped: false }), nConf);
  const cv = new Float32Array(nConf * 3), cspin = new Float32Array(nConf);
  {
    const cols = [P.neonPink, P.neonCyan, P.neonYellow, P.neonGreen, P.orange, P.white];
    const side = new Vector3(), up = new Vector3();
    side.crossVectors(aim, new Vector3(0, 1, 0)).normalize(); up.crossVectors(side, aim).normalize();
    for (let i = 0; i < nConf; i++) {
      const a = i * 2.39996, r = Math.sqrt(((i * 0.618) % 1)) * 0.45, sp = 7 + ((i * 13) % 7) * 0.6;
      const dx = aim.x + (side.x * Math.cos(a) + up.x * Math.sin(a)) * r, dy = aim.y + (side.y * Math.cos(a) + up.y * Math.sin(a)) * r, dz = aim.z + (side.z * Math.cos(a) + up.z * Math.sin(a)) * r;
      cv[i * 3] = dx * sp; cv[i * 3 + 1] = dy * sp; cv[i * 3 + 2] = dz * sp; cspin[i] = 3 + (i % 5) * 2;
      confetti.setColorAt(i, _c.setHex(cols[i % cols.length]));
    }
  }
  confetti.instanceMatrix.setUsage(DynamicDrawUsage); confetti.frustumCulled = false; confetti.visible = false; root.add(confetti);

  // -- roomba in a top hat, bonking between the cactus and the velvet rope forever
  const rb = { x0: -8.05, x1: -3.25, z: 17.3, speed: 0.9, pause: 0.6 };
  const roomba = new Mesh((() => {
    const p: Parts = [];
    add(p, C, 0x2a2a35, 0, 0.07, 0, 0, 0, 0, 0.3, 0.1, 0.3);
    add(p, C, 0x9aa5b1, 0, 0.125, 0, 0, 0, 0, 0.26, 0.02, 0.26);
    add(p, B, P.neonGreen, 0.27, 0.09, 0, 0, 0, 0, 0.04, 0.02, 0.14);
    for (const s of [-1, 1]) { add(p, S, 0xffffff, 0.2, 0.18, s * 0.08, 0, 0, 0, 0.06); add(p, S, P.black, 0.25, 0.18, s * 0.08, 0, 0, 0, 0.03); } // googly eyes
    add(p, C, P.black, -0.02, 0.15, 0, 0, 0, 0, 0.16, 0.02, 0.16);
    add(p, C, P.black, -0.02, 0.27, 0, 0, 0, 0, 0.1, 0.22, 0.1);
    add(p, C, P.red, -0.02, 0.19, 0, 0, 0, 0, 0.105, 0.04, 0.105);
    return merged(p);
  })(), vcToon());
  root.add(roomba);
  const rbTravel = (rb.x1 - rb.x0) / rb.speed, rbPeriod = 2 * (rbTravel + rb.pause);

  // =========================================================== 3. interactables (cosmetic) and their props
  // -- Regret-o-Matic vending machine on the back wall
  const vend = { x: -23.8, z: W.minZ + 0.45 };
  add(stat, B, 0x1fb5a8, vend.x, 1.0, vend.z, 0, 0, 0, 1.1, 2.0, 0.8);
  add(stat, B, 0x0e5c57, vend.x, 0.22, vend.z + 0.41, 0, 0, 0, 0.6, 0.2, 0.04);
  add(stat, B, P.black, vend.x + 0.44, 1.2, vend.z + 0.41, 0, 0, 0, 0.12, 0.3, 0.03);  // coin slot plate
  quad(paperP, R.vend, vend.x - 0.08, 1.2, vend.z + 0.405, 0, 0.82, 1.23);
  // -- employee of the month board
  const emp = { x: -26.9, z: W.minZ };
  quad(paperP, R.emp, emp.x, 2.2, emp.z + 0.04, 0, 2.4, 1.2);
  // -- claw machine (the claw grabs, lifts, drops; as is tradition)
  const claw = { x: -4, z: W.minZ + 0.6 };
  add(stat, B, P.pink, claw.x, 0.45, claw.z, 0, 0, 0, 1.2, 0.9, 1.1);
  add(stat, B, 0x2a1240, claw.x, 1.5, claw.z - 0.5, 0, 0, 0, 1.15, 1.2, 0.05);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(stat, B, P.gold, claw.x + sx * 0.57, 1.5, claw.z + sz * 0.52, 0, 0, 0, 0.06, 1.2, 0.06);
  add(stat, B, P.pink, claw.x, 2.2, claw.z, 0, 0, 0, 1.2, 0.2, 1.1);
  quad(paperP, R.claw, claw.x, 2.2, claw.z + 0.555, 0, 1.1, 0.2);
  const prizeCols = [P.yellow, P.teal, P.purple, P.orange, P.neonGreen, P.red];
  for (let i = 0; i < 9; i++) add(stat, S, prizeCols[i % 6], claw.x - 0.4 + (i % 3) * 0.4, 0.98, claw.z - 0.35 + Math.floor(i / 3) * 0.35, 0, 0, 0, 0.14);
  add(stat, S, 0xb07a4a, claw.x + 0.05, 1.15, claw.z, 0, 0, 0, 0.18);                    // the bear
  add(stat, S, 0xb07a4a, claw.x + 0.05, 1.38, claw.z, 0, 0, 0, 0.13);
  for (const s of [-1, 1]) add(stat, S, 0xb07a4a, claw.x + 0.05 + s * 0.1, 1.5, claw.z, 0, 0, 0, 0.05);
  const clawMesh = new Mesh((() => {
    const p: Parts = [];
    add(p, C, 0xcccccc, 0, 0.3, 0, 0, 0, 0, 0.015, 0.6, 0.015);
    add(p, C, 0xaaaaaa, 0, 0, 0, 0, 0, 0, 0.07, 0.08, 0.07);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; add(p, B, 0xaaaaaa, Math.cos(a) * 0.08, -0.1, Math.sin(a) * 0.08, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5, 0.025, 0.18, 0.025); }
    return merged(p);
  })(), vcToon());
  clawMesh.position.set(claw.x + 0.05, 1.85, claw.z); root.add(clawMesh);
  // -- suggestion box mounted over a shredder
  const sug = { x: -6.6, z: W.minZ + 0.35 };
  add(stat, C, 0x444444, sug.x, 0.45, sug.z, 0, 0, 0, 0.05, 0.9, 0.05);
  add(stat, B, P.wood, sug.x, 1.1, sug.z, 0, 0, 0, 0.5, 0.4, 0.35);
  add(stat, B, P.black, sug.x, 1.31, sug.z, 0, 0, 0, 0.3, 0.02, 0.05);
  add(stat, B, 0x333333, sug.x, 0.22, sug.z, 0, 0, 0, 0.5, 0.44, 0.35);                     // shredder
  for (let i = 0; i < 9; i++) add(stat, B, P.white, sug.x - 0.3 + i * 0.07, 0.01, sug.z + 0.3 + (i % 3) * 0.08, 0, i * 0.7, 0, 0.02, 0.01, 0.25);
  quad(paperP, R.sugg, sug.x, 1.62, sug.z, 0, 0.75, 0.28);
  // -- fountain wish: a coin arcs into the water and makes a ripple
  const fo = OBSTACLES[6];
  const coin = new Mesh(new CylinderGeometry(0.1, 0.1, 0.025, 12), toon(P.gold, { emissive: 0x3a2a00 }));
  const ripple = new Mesh(new TorusGeometry(1, 0.06, 4, 24), glow(0xbff6ff, { opacity: 0.8 }));
  ripple.rotation.x = Math.PI / 2;
  coin.visible = ripple.visible = false; root.add(coin, ripple);
  const coinFrom = new Vector3(fo.x - 0.4, 1.6, fo.z + 3.2), coinTo = new Vector3(fo.x + 0.9, 0.63, fo.z + 0.95);

  // ---- build the static batches
  const statMesh = new Mesh(merged(stat), vcToon()); statMesh.castShadow = hi; statMesh.receiveShadow = hi; statMesh.name = "extras-static";
  const litMesh = new Mesh(merged(lit), vcGlow()); litMesh.name = "extras-glow";
  const paperMesh = new Mesh(merged(paperP), toon(0xffffff, { map: atlas, key: "extras-atlas" })); paperMesh.name = "extras-paper";
  const neonMesh = new Mesh(merged(neonP), glow(0xffffff, { map: atlas })); neonMesh.renderOrder = 2;
  const flickMesh = new Mesh(merged(neonFlick), glow(0xffffff, { map: atlas })); flickMesh.renderOrder = 2;
  root.add(statMesh, litMesh, paperMesh, neonMesh, flickMesh);

  // ---- state
  let open = false, panelP = 0, leverRot = 0.4;
  let clawStart = -99, coinStart = -99, confStart = -99, nextConf = 8, now = 0;
  const fire = () => { confStart = now; confetti.visible = true; };

  const say = {
    vend: lines([
      "Clunk. You receive one (1) Regret. It's still warm.",
      "B4 is sold out of Second Chances. The machine dispenses Regret instead.",
      "A crumpled note drops out: \"should have stayed home\".",
      "You press every button. It's Regret. It's all Regret.",
    ]),
    emp: lines([
      "Employee of the Month: Mr. Whiskers. Again. He has never once clocked in.",
      "Every single frame is the cat. HR has stopped asking questions.",
      "Small print under the board: \"Humans need not apply.\"",
    ]),
    wish: lines([
      "Plip. You wish for better luck. The duck on top heard you and snorted.",
      "Your wish has been received. Processing time: 6 to 8 business years.",
      "You toss a pretend coin. The fountain pretends to grant it.",
    ]),
    duck: lines([
      "The Golden Duck squeaks once. You feel slightly luckier. (You aren't.)",
      "You offer a breadcrumb. The Golden Duck accepts it with quiet dignity.",
      "\"QUACK.\" That was you. The duck does not speak to mortals.",
    ]),
    guard: lines([
      "\"Zzz... five more minutes, mum... zzz\"",
      "He mumbles \"all clear\" without opening his eyes.",
      "His badge says HEAD OF SECURITY. His drool says otherwise.",
    ]),
    iou: lines([
      "\"IOU one (1) yacht. Signed, Gary.\"",
      "\"IOU 40 coins. Love, The House.\" The House owes everybody.",
      "\"IOU an apology.\" It's unsigned. Suspicious.",
    ]),
    sugg: lines([
      "You post a suggestion. The shredder purrs contentedly.",
      "Thank you for your feedback! It has been filed (shredded).",
      "Someone suggested \"less shredder\". It was shredded.",
    ]),
    claw: lines([
      "The claw grabs the bear... lifts it... and drops it. As is tradition.",
      "So close! (The claw has never won. The claw will never win.)",
      "The bear winks at you. It knows something.",
    ]),
    cannon: lines([
      "FWOOMP! Confetti everywhere. Somewhere, the janitor sighs.",
      "You light the fuse. The cannon celebrates nothing in particular.",
      "PARTY TIME. (It is always party time.)",
    ]),
    janitor: lines([
      "\"Been mopping this since opening day. It won't dry. I've stopped asking why.\"",
      "\"Don't step in it. The last guy who stepped in it still works here.\"",
      "\"It's not water. Don't ask what it is.\"",
    ]),
  };

  const interactables: Interactable[] = [
    { id: "secret-lever", x: lv.x, z: SR.maxZ + 0.9, r: 1.3, label: "Pull the suspicious lever", onUse() {
      open = !open;
      return open ? "Click. Somewhere a bookshelf sighs and slides aside." : "The bookshelf slides back. Nothing to see here. Nothing at all.";
    } },
    { id: "golden-duck", x: shrine.x, z: shrine.z + 1.1, r: 1.3, label: "Pray to the Golden Duck", onUse: say.duck },
    { id: "sleeping-guard", x: guard.x + 0.5, z: guard.z + 1.4, r: 1.1, label: "Poke the sleeping guard", onUse: say.guard },
    { id: "iou-pile", x: iou.x, z: iou.z, r: 1.2, label: "Read an IOU", onUse: say.iou },
    { id: "regret-vending", x: vend.x, z: vend.z + 1.2, r: 1.4, label: "Buy from the Regret-o-Matic", onUse: say.vend },
    { id: "employee-board", x: emp.x, z: emp.z + 1.4, r: 1.4, label: "Read Employee of the Month", onUse: say.emp },
    { id: "fountain-wish", x: fo.x, z: fo.z, r: fo.r + 1.4, label: "Make a wish", onUse() { coinStart = now; return say.wish(); } },
    { id: "claw-machine", x: claw.x, z: claw.z + 1.2, r: 1.3, label: "Try the Claw of Fate (free)", onUse() { clawStart = now; return say.claw(); } },
    { id: "suggestion-box", x: sug.x, z: sug.z + 1.0, r: 1.1, label: "Post a suggestion", onUse: say.sugg },
    { id: "confetti-cannon", x: can.x, z: can.z, r: 1.6, label: "Light the confetti cannon", onUse() { fire(); nextConf = now + 25; return say.cannon(); } },
    { id: "janitor", x: jan.x, z: jan.z + 0.6, r: 1.4, label: "Ask the janitor about the spill", onUse: say.janitor },
  ];

  // Dustbowl camp gags (Z1): two vultures circle the Rover, hopeful; a tumbleweed bowls across the pad now and then
  const camp = new Group(); camp.name = "camp-gags"; root.add(camp);
  const feather = toon(0x2b2420), vultures = [0, 1].map(() => {
    const v = new Group(), body = new Mesh(S, feather), wing = new Mesh(B, feather), head = new Mesh(S, toon(0xd98a7a));
    body.scale.set(0.35, 0.3, 0.7); wing.scale.set(3.2, 0.06, 0.7); head.scale.setScalar(0.16); head.position.z = 0.75;
    v.add(body, wing, head); camp.add(v); return v;
  });
  const weed = new Mesh(new SphereGeometry(0.55, 7, 5), toon(0xa8864f)); camp.add(weed);
  const dummy = new Object3D();
  const hash = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

  return {
    root,
    interactables,
    update(t, dt) {
      now = t;
      vultures.forEach((v, i) => {
        const a = t * 0.18 + i * Math.PI, r = 16 + i * 5;
        v.position.set(RV_SPOT.x + Math.cos(a) * r, 26 + i * 4 + Math.sin(t * 0.7 + i) * 1.2, RV_SPOT.z + Math.sin(a) * r);
        v.rotation.set(0, -a, 0.35); // nose along the circle, banked in
      });
      const k = (t % 22) / 9; // rolls for 9 s of every 22
      weed.visible = k < 1;
      if (k < 1) { weed.position.set(RV_SPOT.x - 28 + k * 56, 0.55 + Math.abs(Math.sin(k * 19)) * 0.6, RV_SPOT.z + 9 + Math.sin(k * 5) * 2); weed.rotation.set(k * 30, 0, -k * 40); }
      // secret door: back off the wall (first 30 %), then slide aside behind the right wall segment
      panelP += Math.sign((open ? 1 : 0) - panelP) * Math.min(Math.abs((open ? 1 : 0) - panelP), dt * 0.9);
      const back = Math.min(1, panelP / 0.3), side = Math.max(0, (panelP - 0.3) / 0.7);
      const ease = (k: number) => k * k * (3 - 2 * k);
      shelf.position.set(shelfClosed.x + ease(side) * shelfW, 0, shelfClosed.z - ease(back) * 0.42);
      leverRot += ((open ? 2.4 : 0.4) - leverRot) * Math.min(1, dt * 10);
      lever.rotation.x = leverRot;
      // snoring Zs
      for (let i = 0; i < 3; i++) {
        const ph = (t * 0.45 + i / 3) % 1, s = Math.sin(ph * Math.PI) * (0.4 + ph * 0.6);
        dummy.position.set(guard.x + 0.1 + ph * 0.5 + Math.sin(t * 2 + i) * 0.08, 1.3 + ph * 1.3, guard.z + 0.15);
        dummy.rotation.set(0, 0, Math.sin(t + i) * 0.2); dummy.scale.setScalar(s); dummy.updateMatrix();
        zzz.setMatrixAt(i, dummy.matrix);
      }
      zzz.instanceMatrix.needsUpdate = true;
      duck.rotation.y = t * 0.6; duck.position.y = 0.78 + Math.sin(t * 1.7) * 0.05;
      // patrons waddle along their loops
      for (let i = 0; i < nPat; i++) {
        const p = pat[i], at = p.path.at(p.off + t * p.speed), w = t * p.speed * 6 + i;
        dummy.position.set(at.x, Math.abs(Math.sin(w)) * 0.08, at.z);
        dummy.rotation.set(0, at.yaw, Math.sin(w) * 0.12);
        dummy.scale.set(p.scale, p.scale * (1 + Math.sin(w * 2) * 0.04), p.scale); dummy.updateMatrix();
        blobs.setMatrixAt(i, dummy.matrix); hats.setMatrixAt(i, dummy.matrix);
      }
      blobs.instanceMatrix.needsUpdate = true; hats.instanceMatrix.needsUpdate = true;
      // fans
      for (let i = 0; i < fans.length; i++) {
        const f = fans[i];
        dummy.position.set(f.x, fanY, f.z);
        dummy.rotation.set(Math.sin(t * 5.3) * f.wobble, t * f.speed, Math.cos(t * 4.1) * f.wobble);
        dummy.scale.setScalar(1); dummy.updateMatrix(); rotor.setMatrixAt(i, dummy.matrix);
      }
      rotor.instanceMatrix.needsUpdate = true;
      // neon: RESPONSIBLY is on for a bit, stutters, then gives up
      const ph = t % 6;
      flickMesh.visible = ph < 3.2 || (ph < 4.4 && hash(Math.floor(t * 14)) > 0.45);
      // janitor mops side to side, forever
      janitor.rotation.y = janYaw + Math.sin(t * 2.2) * 0.35;
      janitor.position.y = Math.abs(Math.sin(t * 2.2)) * 0.03;
      // roomba: drive, bonk, reverse
      {
        const k = t % rbPeriod, leg = k < rbPeriod / 2 ? 0 : 1, lk = k - leg * (rbPeriod / 2);
        const f = Math.min(1, lk / rbTravel), x = leg === 0 ? rb.x0 + (rb.x1 - rb.x0) * f : rb.x1 - (rb.x1 - rb.x0) * f;
        const bonk = lk > rbTravel ? Math.sin(((lk - rbTravel) / rb.pause) * Math.PI) : 0;
        roomba.position.set(x, bonk * 0.06, rb.z);
        roomba.rotation.set(0, leg === 0 ? 0 : Math.PI, bonk * 0.25);
      }
      // claw: idle sway, or the grab-lift-drop routine
      {
        const a = t - clawStart;
        let y = 1.85;
        if (a < 3) y = 1.85 - (a < 1 ? Math.sin(a * Math.PI / 2) : a < 2 ? 1 - (a - 1) : 0) * 0.55;
        clawMesh.position.set(claw.x + 0.05 + Math.sin(t * 0.7) * 0.15, y, claw.z + Math.cos(t * 0.5) * 0.1);
      }
      // wishing coin + ripple
      {
        const a = t - coinStart;
        coin.visible = a >= 0 && a < 0.7;
        if (coin.visible) {
          const f = a / 0.7;
          coin.position.lerpVectors(coinFrom, coinTo, f); coin.position.y += Math.sin(f * Math.PI) * 1.4;
          coin.rotation.set(t * 15, 0, t * 7);
        }
        const r = a - 0.7;
        ripple.visible = r >= 0 && r < 1.2;
        if (ripple.visible) { ripple.position.copy(coinTo); ripple.position.y += 0.01; ripple.scale.set(0.15 + r * 0.5, 0.15 + r * 0.5, 1); }
      }
      // confetti cannon: fires on a timer (and when lit)
      if (t >= nextConf) { fire(); nextConf = t + 22 + hash(t) * 12; }
      if (confetti.visible) {
        const a = t - confStart;
        if (a > 5) confetti.visible = false;
        else {
          const k = 2.2, d = (1 - Math.exp(-k * a)) / k;
          for (let i = 0; i < nConf; i++) {
            const y = muzzle.y + cv[i * 3 + 1] * d - 1.1 * a - 0.5 * 4 * Math.min(a, 0.6) * Math.min(a, 0.6);
            const landed = y <= 0.02;
            dummy.position.set(muzzle.x + cv[i * 3] * d + Math.sin(a * 3 + i) * 0.15, landed ? 0.02 : y, muzzle.z + cv[i * 3 + 2] * d);
            if (landed) dummy.rotation.set(-Math.PI / 2, 0, i);
            else dummy.rotation.set(a * cspin[i], a * cspin[i] * 0.7, i);
            dummy.scale.setScalar(a > 4 ? 5 - a : 1); dummy.updateMatrix();
            confetti.setMatrixAt(i, dummy.matrix);
          }
          confetti.instanceMatrix.needsUpdate = true;
        }
      }
    },
  };
}
