import {
  AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, CircleGeometry, Color, ConeGeometry,
  CylinderGeometry, DirectionalLight, DoubleSide, Euler, Fog, Group, HemisphereLight, Material, Matrix4, Mesh,
  MeshBasicMaterial, PlaneGeometry, PointLight, Quaternion, Scene, SphereGeometry, Sprite, SpriteMaterial,
  TorusGeometry, Vector3, CanvasTexture, InstancedMesh,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ARENA, FLOOR, JOB_BOARD, OBSTACLES, SPAWN, TABLES, type TableSpot } from "../../shared/layout";
import { RED_NUMBERS, cardRank, cardSuit, isRed } from "../../shared/protocol";
import { CASINO_SHELL } from "../../shared/town";
import { RL_SPIN_MS } from "../../shared/tables/roulette";
import { PALETTE as P, canvasTex, glow, toon } from "./materials";

export interface Casino {
  root: Group;
  update(t: number, dt: number): void;
  highlight(id: string | null): void;
  setRoulette(tableId: string, phase: "betting" | "spinning" | "result", result: number | null, deadline: number, serverNow: number): void;
  setBlackjackCards(tableId: string, seats: number[][], dealer: number[]): void;
  dealerSay(tableId: string, text: string): void;
}

// ---------------------------------------------------------------- geometry batching
const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _s = new Vector3(), _p = new Vector3(), _c = new Color();

/** Collects transformed, vertex-coloured primitives per material and merges them into one mesh per material. */
class Batch {
  private buckets = new Map<Material, BufferGeometry[]>();
  /** Parts wholly inside the shell (the room's walls, floor and ceiling too) get their own meshes, so inside-layer.ts can hide
   *  them from outdoors; the rest (the challenge arena next door) stays drawn. */
  private inner = new Map<Material, BufferGeometry[]>();
  add(geo: BufferGeometry, mat: Material, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): void {
    const g = geo.index ? geo.clone() : geo.clone();
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    g.applyMatrix4(_m);
    const n = g.getAttribute("position").count;
    const col = new Float32Array(n * 3);
    _c.setHex(color).convertSRGBToLinear();
    for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
    g.setAttribute("color", new BufferAttribute(col, 3));
    if (!g.index) {
      const idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new BufferAttribute(idx, 1));
    }
    g.computeBoundingBox(); const bb = g.boundingBox!;
    const S = CASINO_SHELL, map = bb.min.x > S.minX && bb.max.x < S.maxX && bb.min.z > S.minZ && bb.max.z < S.maxZ ? this.inner : this.buckets;
    let b = map.get(mat);
    if (!b) map.set(mat, (b = []));
    b.push(g);
  }
  build(parent: Group, shadows: boolean): Mesh[] {
    const out: Mesh[] = [];
    for (const [mat, geos] of [...this.buckets, ...this.inner]) {
      const merged = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const mesh = new Mesh(merged, mat);
      mesh.castShadow = shadows && !(mat instanceof MeshBasicMaterial);
      mesh.receiveShadow = shadows;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      out.push(mesh);
    }
    this.buckets.clear(); this.inner.clear();
    return out;
  }
}

// shared unit primitives
const G = {
  box: new BoxGeometry(1, 1, 1),
  cyl: new CylinderGeometry(1, 1, 1, 24),
  cyl8: new CylinderGeometry(1, 1, 1, 8),
  cone: new ConeGeometry(1, 1, 16),
  sph: new SphereGeometry(1, 16, 12),
  cap: new CapsuleGeometry(0.5, 1, 6, 12),
  torus: new TorusGeometry(1, 0.08, 8, 32),
  disc: new CircleGeometry(1, 40),
  plane: new PlaneGeometry(1, 1),
};

// ---------------------------------------------------------------- textures
function carpetTex() {
  return canvasTex(512, 512, (g) => {
    g.fillStyle = "#121c4a"; g.fillRect(0, 0, 512, 512);
    const blob = (x: number, y: number, r: number, rot: number, c: string, c2: string, c3: string) => {
      for (const [dx, dy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
        g.save(); g.translate(x + dx, y + dy); g.rotate(rot);
        g.fillStyle = c; g.beginPath(); g.ellipse(0, 0, r, r * 0.62, 0, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.moveTo(r * 0.7, -r * 0.3); g.quadraticCurveTo(r * 1.6, -r * 0.2, r * 1.3, r * 0.6); g.lineTo(r * 0.6, r * 0.3); g.fill();
        g.fillStyle = c2; g.beginPath(); g.ellipse(-r * 0.1, 0, r * 0.55, r * 0.34, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = c3; g.beginPath(); g.arc(-r * 0.1, 0, r * 0.2, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    };
    const pal: [string, string, string][] = [["#ff7a1a", "#d7263d", "#0b1640"], ["#1fc8b8", "#0b1640", "#ffd23f"], ["#d7263d", "#ff9f3a", "#1fc8b8"], ["#2c3f9a", "#1fc8b8", "#ff7a1a"]];
    let k = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const p = pal[k++ % 4];
      blob(x * 128 + (y % 2) * 64 + 40, y * 128 + 50, 38, (x * 1.7 + y * 2.3) % 6.28, p[0], p[1], p[2]);
    }
    g.fillStyle = "#e0b43a";
    for (let i = 0; i < 40; i++) { g.beginPath(); g.arc((i * 97) % 512, (i * 211) % 512, 4, 0, Math.PI * 2); g.fill(); }
  }, [18, 14]);
}

function wallTex() {
  // 256 px tall = 6 m of wall. Bottom ~1.2 m is wood wainscot, then a brass chair rail, then wallpaper.
  return canvasTex(256, 256, (g) => {
    g.fillStyle = "#5a1430"; g.fillRect(0, 0, 256, 256);
    // diamond lattice with little gold "fleur" dots: reads as wallpaper, not a gradient
    g.strokeStyle = "#7a2440"; g.lineWidth = 6;
    for (let k = -256; k <= 512; k += 64) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 205, 205); g.stroke();
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k - 205, 205); g.stroke();
    }
    g.fillStyle = "#c99a3a";
    for (let y = 0; y < 205; y += 64) for (let x = 0; x < 256; x += 64) {
      g.beginPath(); g.ellipse(x + 32, y + 32, 5, 9, 0, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(x + 32, y + 18, 3, 0, Math.PI * 2); g.fill();
    }
    // faded patch where a poster used to hang
    g.fillStyle = "rgba(255,220,200,0.08)"; g.fillRect(150, 60, 60, 80);
    // chair rail
    g.fillStyle = "#e0a92a"; g.fillRect(0, 200, 256, 7);
    g.fillStyle = "#7a5212"; g.fillRect(0, 207, 256, 3);
    // wainscot panels
    g.fillStyle = "#3a1a10"; g.fillRect(0, 210, 256, 46);
    for (let x = 6; x < 256; x += 64) {
      g.fillStyle = "#53281a"; g.fillRect(x, 216, 52, 32);
      g.fillStyle = "#2a120a"; g.fillRect(x, 246, 52, 2);
    }
    g.fillStyle = "#1a0a06"; g.fillRect(0, 250, 256, 6);
  }, [14, 1]);
}

function feltTex(kind: "blackjack" | "roulette") {
  return canvasTex(512, 512, (g) => {
    g.fillStyle = "#1e8a3c"; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = "#f2c230"; g.lineWidth = 6;
    g.beginPath(); g.arc(256, 256, 236, 0, Math.PI * 2); g.stroke();
    g.fillStyle = "#f2c230"; g.textAlign = "center"; g.font = "bold 34px sans-serif";
    if (kind === "blackjack") {
      g.save(); g.translate(256, 256);
      g.fillText("BLACKJACK PAYS 3:2", 0, -40);
      g.font = "bold 22px sans-serif"; g.fillText("(dealer pays in exposure)", 0, -8);
      // seat boxes along the +Z (bottom of texture after rotation) arc
      for (let i = 0; i < 5; i++) {
        const a = Math.PI * (0.15 + 0.7 * i / 4);
        g.save(); g.translate(Math.cos(a) * 170, Math.sin(a) * 170); g.rotate(a - Math.PI / 2);
        g.strokeRect(-30, -40, 60, 80); g.restore();
      }
      g.restore();
    } else {
      g.font = "bold 30px sans-serif"; g.fillText("NO MORE BETS (probably)", 256, 470);
    }
    g.fillStyle = "rgba(0,0,0,0.15)"; g.beginPath(); g.ellipse(330, 330, 40, 22, 0.5, 0, Math.PI * 2); g.fill();
  });
}

function checkerTex() {
  return canvasTex(128, 128, (g) => {
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { g.fillStyle = (x + y) % 2 ? "#ff4fa3" : "#fff2c0"; g.fillRect(x * 64, y * 64, 64, 64); }
  }, [15, 15]);
}

function signTex(text: string, color: string, w = 512, h = 128, font = 72) {
  return canvasTex(w, h, (g) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "rgba(20,5,30,0.85)";
    roundRect(g, 4, 4, w - 8, h - 8, 24); g.fill();
    g.strokeStyle = color; g.lineWidth = 8; roundRect(g, 10, 10, w - 20, h - 20, 20); g.stroke();
    let fs = font; g.font = `bold ${fs}px "Arial Black", sans-serif`;
    while (g.measureText(text).width > w - 50 && fs > 12) { fs -= 2; g.font = `bold ${fs}px "Arial Black", sans-serif`; }
    g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = color; g.shadowBlur = 18; g.fillStyle = "#ffffff"; g.fillText(text, w / 2, h / 2 + 4);
    g.shadowBlur = 0; g.lineWidth = 3; g.strokeStyle = color; g.strokeText(text, w / 2, h / 2 + 4);
  });
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// card atlas: 10 x 6 cells, 52 cards + back at index 52
const ATLAS_COLS = 10, ATLAS_ROWS = 6;
let cardAtlas: CanvasTexture | null = null;
function getCardAtlas(): CanvasTexture {
  if (cardAtlas) return cardAtlas;
  const cw = 512 / ATLAS_COLS, ch = 512 / ATLAS_ROWS;
  cardAtlas = canvasTex(512, 512, (g) => {
    for (let i = 0; i < 53; i++) {
      const x = (i % ATLAS_COLS) * cw, y = Math.floor(i / ATLAS_COLS) * ch;
      g.fillStyle = "#fffaf0"; roundRect(g, x + 2, y + 2, cw - 4, ch - 4, 6); g.fill();
      if (i === 52) {
        g.fillStyle = "#b0203a"; roundRect(g, x + 6, y + 6, cw - 12, ch - 12, 4); g.fill();
        g.fillStyle = "#f2c230"; g.font = "bold 30px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("?", x + cw / 2, y + ch / 2);
        continue;
      }
      g.fillStyle = isRed(i) ? "#d7263d" : "#1a1a1a"; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = "bold 24px sans-serif"; g.fillText(cardRank(i), x + cw / 2, y + ch * 0.32);
      g.font = "bold 30px sans-serif"; g.fillText(cardSuit(i), x + cw / 2, y + ch * 0.68);
    }
  });
  return cardAtlas;
}
const CARD_W = 0.34, CARD_H = 0.48;
function cardGeometry(card: number): PlaneGeometry {
  const g = new PlaneGeometry(CARD_W, CARD_H);
  g.rotateX(-Math.PI / 2);
  setCardUV(g, card);
  return g;
}
function setCardUV(g: BufferGeometry, card: number) {
  const i = card < 0 ? 52 : card;
  const u0 = (i % ATLAS_COLS) / ATLAS_COLS, u1 = u0 + 1 / ATLAS_COLS;
  const v1 = 1 - Math.floor(i / ATLAS_COLS) / ATLAS_ROWS, v0 = v1 - 1 / ATLAS_ROWS;
  const uv = g.getAttribute("uv") as BufferAttribute;
  // PlaneGeometry uv order: (0,1),(1,1),(0,0),(1,0)
  uv.setXY(0, u0, v1); uv.setXY(1, u1, v1); uv.setXY(2, u0, v0); uv.setXY(3, u1, v0);
  uv.needsUpdate = true;
}

// European wheel order
const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const pocketAngle = (n: number) => ((WHEEL.indexOf(n) + 0.5) / 37) * Math.PI * 2;

// Roulette motion. Everything is a pure function of the time left in the spin, so a late joiner
// or a re-sent table state lands on exactly the same frame as everyone else.
const RL_SPIN_S = RL_SPIN_MS / 1000;
const RL_IDLE = 0.35;          // wheel rad/s while betting / showing the result
const RL_PEAK = 3.2;           // wheel rad/s right after the croupier's flick
const RL_RIM = 1.0, RL_POCKET = 0.8, RL_BALL_Y = 0.09; // ball track radius, pocket radius, resting height (wheel-local)
const RL_DROP = 2.4, RL_SETTLE = 1.3;                    // seconds left when the ball leaves the rim / hits the pockets
const RL_BALL_K = 1.4;         // ball travel vs. the wheel: K * rem^2 rad (starts ~17 rad/s against it, eases to 0)

/** Wheel speed (rad/s) with `rem` seconds of spin left: a quick flick up, then a long ease-out to idle. */
function rouletteWheelSpeed(rem: number): number {
  const k = Math.min(1, rem / RL_SPIN_S), up = Math.min(1, (RL_SPIN_S - rem) / 0.35);
  return RL_IDLE + (RL_PEAK - RL_IDLE) * k * k * up;
}

/** Ball pose relative to the wheel with `rem` seconds of spin left; lands exactly on `pa` (the pocket) at rem = 0. */
function rouletteBall(pa: number, rem: number): { a: number; r: number; y: number } {
  rem = Math.max(0, Math.min(RL_SPIN_S, rem));
  // Relative angle eases into the pocket with zero speed (K*rem^2): fast against the wheel, then caught by it.
  let a = pa + RL_BALL_K * rem * rem;
  let r = RL_RIM, y = RL_BALL_Y;
  if (rem > RL_DROP) {
    y += Math.abs(Math.sin(rem * 23)) * 0.008;                       // rattling along the track
  } else if (rem > RL_SETTLE) {
    const k = (RL_DROP - rem) / (RL_DROP - RL_SETTLE), e = k * k * (3 - 2 * k);
    r = RL_RIM - (RL_RIM - RL_POCKET) * e;                              // spirals down the cone
  } else {
    const v = rem / RL_SETTLE;                                          // 1 -> 0 while settling
    const hop = Math.abs(Math.sin(v * v * Math.PI * 3)) * 0.07 * v;     // three shrinking bounces off the frets
    r = RL_POCKET + hop * 0.9;
    y += hop;
    a += Math.sin(v * Math.PI * 4) * 0.09 * v * v;                      // a little sideways skitter, gone by the end
  }
  return { a, r, y };
}

function wheelTex() {
  return canvasTex(512, 512, (g) => {
    const c = 256;
    g.fillStyle = "#4a230f"; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 37; i++) {
      const n = WHEEL[i];
      const a0 = (i / 37) * Math.PI * 2, a1 = ((i + 1) / 37) * Math.PI * 2;
      g.fillStyle = n === 0 ? "#1e8a3c" : RED_NUMBERS.includes(n) ? "#d7263d" : "#1a1a1a";
      g.beginPath(); g.moveTo(c, c); g.arc(c, c, 250, -a1, -a0); g.closePath(); g.fill();
      g.strokeStyle = "#f2c230"; g.lineWidth = 2; g.stroke();
      const am = (a0 + a1) / 2;
      g.save(); g.translate(c + Math.cos(am) * 215, c - Math.sin(am) * 215); g.rotate(-am + Math.PI / 2);
      g.fillStyle = "#fff"; g.font = "bold 22px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), 0, 0); g.restore();
    }
    g.fillStyle = "#7a3e1d"; g.beginPath(); g.arc(c, c, 150, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#f2c230"; g.beginPath(); g.arc(c, c, 40, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 4; i++) { g.save(); g.translate(c, c); g.rotate(i * Math.PI / 2); g.fillRect(-8, -140, 16, 100); g.restore(); }
  });
}

// ---------------------------------------------------------------- funny lines helper for speech bubbles
function bubbleTex(text: string, tex?: CanvasTexture): CanvasTexture {
  const draw = (g: CanvasRenderingContext2D) => {
    g.clearRect(0, 0, 512, 160);
    g.fillStyle = "#fffaf0"; g.strokeStyle = "#1a1a1a"; g.lineWidth = 6;
    roundRect(g, 6, 6, 500, 118, 36); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(230, 122); g.lineTo(256, 154); g.lineTo(282, 122); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(230, 124); g.lineTo(256, 154); g.lineTo(282, 124); g.stroke();
    g.fillStyle = "#1a1a1a"; g.textAlign = "center"; g.textBaseline = "middle";
    let size = 44; g.font = `bold ${size}px sans-serif`;
    while (g.measureText(text).width > 470 && size > 18) { size -= 2; g.font = `bold ${size}px sans-serif`; }
    g.fillText(text, 256, 66);
  };
  if (tex) { const g = (tex.image as HTMLCanvasElement).getContext("2d")!; draw(g); tex.needsUpdate = true; return tex; }
  return canvasTex(512, 160, draw);
}

// ---------------------------------------------------------------- main
interface CardSprite { mesh: Mesh; card: number; from: Vector3; to: Vector3; t0: number }
interface Dealer {
  mesh: Mesh; x: number; z: number; table: TableSpot; bubble: Sprite; bubbleTex: CanvasTexture | null; bubbleUntil: number;
  lookAt: number; yaw: number; phase: number;
}
interface Roulette {
  wheel: Group; ball: Mesh; label: Sprite; labelTex: CanvasTexture; phase: "betting" | "spinning" | "result";
  result: number | null; deadline: number; shownLabel: string;
}

export function createCasino(scene: Scene, quality: "low" | "high"): Casino {
  const high = quality === "high";
  const root = new Group();
  root.name = "casino";
  scene.add(root);
  // Dark, warm-ish room: the ceiling and far corners fall off so lit tables and neon pop.
  scene.background = new Color(0x140c1e);
  scene.fog = new Fog(0x1a1024, 30, 95);

  const vc = toon(0xffffff, { vertexColors: true });
  const vcGlow = glow(0xffffff, { vertexColors: true });
  const batch = new Batch();
  let bulbsMesh: InstancedMesh | null = null;
  const W = FLOOR, H = 6;

  // ---- lights
  // Tungsten key from above, plum bounce from the carpet.
  root.add(new HemisphereLight(0xffe2c4, 0x4a3266, high ? 2.0 : 2.5));
  const sun = new DirectionalLight(0xffdcb0, high ? 2.0 : 1.7);
  sun.position.set(8, 20, 12);
  sun.target.position.set(0, 0, 0);
  root.add(sun, sun.target);
  if (high) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -36; sc.right = 36; sc.top = 32; sc.bottom = -32; sc.near = 1; sc.far = 80;
    sun.shadow.bias = -0.0005;
    for (const [x, z, c] of [[0, -12, 0xff3fbf], [-9, -12, 0x3ff6ff], [8, -12, 0xfff35c]] as const) {
      const pl = new PointLight(c, 18, 14, 1.6); pl.position.set(x, 4, z); root.add(pl);
    }
    // warm pools under the two busiest pendant lamps
    for (const [x, z] of [[-14, 6], [14, 6]] as const) {
      const pl = new PointLight(0xffb060, 14, 7, 1.8); pl.position.set(x, 3.0, z); root.add(pl);
    }
  } else {
    root.add(new AmbientLight(0xffe8d0, 0.35));
  }

  // ---- floor + walls (textured)
  const carpetMat = toon(0xffffff, { map: carpetTex(), key: "carpet" });
  batch.add(G.plane, carpetMat, 0xffffff, 0, 0, 0, -Math.PI / 2, 0, 0, W.maxX - W.minX, W.maxZ - W.minZ, 1);
  const wallMat = toon(0xffffff, { map: wallTex(), key: "wall" });
  const wallT = 0.5;
  batch.add(G.box, wallMat, 0xffffff, 0, H / 2, W.minZ - wallT / 2, 0, 0, 0, W.maxX - W.minX + 1, H, wallT);
  batch.add(G.box, wallMat, 0xffffff, W.minX - wallT / 2, H / 2, 0, 0, 0, 0, wallT, H, W.maxZ - W.minZ);
  batch.add(G.box, wallMat, 0xffffff, W.maxX + wallT / 2, H / 2, 0, 0, 0, 0, wallT, H, W.maxZ - W.minZ);
  // low front rail with an entrance gap at spawn
  for (const [a, b] of [[W.minX, SPAWN.x - 2.5], [SPAWN.x + 2.5, W.maxX]]) {
    batch.add(G.box, vc, P.darkTeal, (a + b) / 2, 0.35, W.maxZ + 0.2, 0, 0, 0, b - a, 0.7, 0.4);
    batch.add(G.box, vc, P.gold, (a + b) / 2, 0.75, W.maxZ + 0.2, 0, 0, 0, b - a, 0.1, 0.5);
  }
  // South wall with the entrance doors, set back behind the rail so a third-person camera fits inside.
  {
    const SZ = W.maxZ + 2.4, gap = 3; // walkable doorway x -3..3 (the town is outside)
    batch.add(G.plane, carpetMat, 0xffffff, 0, 0.001, (W.maxZ + SZ) / 2, -Math.PI / 2, 0, 0, W.maxX - W.minX, SZ - W.maxZ, 1);
    for (const [a, b] of [[W.minX - 0.5, SPAWN.x - gap], [SPAWN.x + gap, W.maxX + 0.5]]) {
      batch.add(G.box, wallMat, 0xffffff, (a + b) / 2, H / 2, SZ + wallT / 2, 0, 0, 0, b - a, H, wallT);
    }
    batch.add(G.box, wallMat, 0xffffff, SPAWN.x, (H + 3.2) / 2, SZ + wallT / 2, 0, 0, 0, gap * 2, H - 3.2, wallT);
    // glass doors swung wide open outwards, flat against the jambs (one leaf per side, gold-framed)
    for (const sx of [-1, 1]) {
      const lx = SPAWN.x + sx * (gap - 0.25), lz = SZ + wallT + gap / 2;
      batch.add(G.box, vc, 0x9fd8e8, lx, 1.6, lz, 0, 0, 0, 0.06, 3.0, gap - 0.1);
      batch.add(G.box, vc, P.gold, lx, 1.6, lz, 0, 0, 0, 0.1, 3.2, 0.1);
      batch.add(G.box, vc, P.gold, lx, 1.6, lz + gap / 2 - 0.05, 0, 0, 0, 0.1, 3.2, 0.1);
      batch.add(G.box, vc, P.gold, lx, 3.15, lz, 0, 0, 0, 0.1, 0.1, gap);
      batch.add(G.box, vc, P.gold, lx, 0.05, lz, 0, 0, 0, 0.1, 0.1, gap);
      batch.add(G.box, vc, P.gold, lx + sx * -0.06, 1.1, lz + gap / 2 - 0.5, 0, 0, 0, 0.06, 0.06, 0.6); // push bar
    }
    batch.add(G.box, vc, P.gold, SPAWN.x, 3.25, SZ + wallT / 2, 0, 0, 0, gap * 2 + 0.3, 0.12, wallT + 0.1);
    batch.add(G.box, vc, P.gold, SPAWN.x - gap, 1.6, SZ + wallT / 2, 0, 0, 0, 0.14, 3.2, wallT + 0.1);
    batch.add(G.box, vc, P.gold, SPAWN.x + gap, 1.6, SZ + wallT / 2, 0, 0, 0, 0.14, 3.2, wallT + 0.1);
    // side walls continue to meet it
    batch.add(G.box, wallMat, 0xffffff, W.minX - wallT / 2, H / 2, (W.maxZ + SZ) / 2, 0, 0, 0, wallT, H, SZ - W.maxZ);
    batch.add(G.box, wallMat, 0xffffff, W.maxX + wallT / 2, H / 2, (W.maxZ + SZ) / 2, 0, 0, 0, wallT, H, SZ - W.maxZ);
  }
  // Ceiling: dark coffered panels so the neon has something to glow against.
  {
    const SZ = W.maxZ + 2.4;
    batch.add(G.plane, vc, 0x120b1a, 0, H, (W.minZ + SZ) / 2, Math.PI / 2, 0, 0, W.maxX - W.minX + 1, SZ - W.minZ + 1, 1);
    for (let x = W.minX + 4; x < W.maxX; x += 8) {
      batch.add(G.box, vc, 0x24182e, x, H - 0.15, (W.minZ + SZ) / 2, 0, 0, 0, 0.3, 0.3, SZ - W.minZ);
    }
    for (let z = W.minZ + 4; z < SZ; z += 7) {
      batch.add(G.box, vc, 0x24182e, 0, H - 0.15, z, 0, 0, 0, W.maxX - W.minX, 0.3, 0.3);
    }
  }
  // entrance arch + welcome mat
  for (const sx of [-2.6, 2.6]) batch.add(G.cyl, vc, P.gold, SPAWN.x + sx, 1.6, W.maxZ + 0.2, 0, 0, 0, 0.25, 3.2, 0.25);
  batch.add(G.box, vc, P.purple, SPAWN.x, 3.3, W.maxZ + 0.2, 0, 0, 0, 5.8, 0.4, 0.4);
  batch.add(G.box, vc, P.red, SPAWN.x, 0.01, SPAWN.z + 1.5, 0, 0, 0, 3, 0.02, 2);
  // baseboard neon strip
  batch.add(G.box, vcGlow, P.neonCyan, 0, 0.12, W.minZ + 0.02, 0, 0, 0, W.maxX - W.minX, 0.08, 0.06);
  batch.add(G.box, vcGlow, P.neonPink, 0, 4.6, W.minZ + 0.02, 0, 0, 0, W.maxX - W.minX, 0.1, 0.06);
  batch.add(G.box, vcGlow, P.neonPink, W.minX + 0.02, 4.6, 0, 0, 0, 0, 0.06, 0.1, W.maxZ - W.minZ);
  batch.add(G.box, vcGlow, P.neonPink, W.maxX - 0.02, 4.6, 0, 0, 0, 0, 0.06, 0.1, W.maxZ - W.minZ);

  // ---- tables
  const feltBJ = toon(0xffffff, { map: feltTex("blackjack"), key: "feltbj" });
  const feltRL = toon(0xffffff, { map: feltTex("roulette"), key: "feltrl" });
  const TABLE_H = 0.95;
  const dealers: Dealer[] = [];
  const roulettes = new Map<string, Roulette>();
  const highlightRings = new Map<string, Mesh>();
  const ringMat = glow(P.neonYellow, { opacity: 0.85 });
  const ringGeo = new TorusGeometry(1, 0.07, 8, 48);
  ringGeo.rotateX(Math.PI / 2);

  const addRing = (id: string, x: number, z: number, r: number) => {
    const ring = new Mesh(ringGeo, ringMat);
    ring.position.set(x, 0.06, z); ring.scale.setScalar(r); ring.visible = false;
    root.add(ring); highlightRings.set(id, ring);
  };

  for (const t of TABLES) {
    if (t.kind !== "blackjack" && t.kind !== "roulette") { addRing(t.id, t.x, t.z, Math.max(1, t.r + 0.4)); continue; } // machines/other games are modelled by other modules
    const r = t.r;
    batch.add(G.cyl, vc, P.darkWood, t.x, 0.35, t.z, 0, 0, 0, 0.5, 0.7, 0.5);
    batch.add(G.cyl, vc, P.gold, t.x, 0.04, t.z, 0, 0, 0, 0.9, 0.08, 0.9);
    batch.add(G.cyl, vc, P.wood, t.x, TABLE_H - 0.12, t.z, 0, 0, 0, r, 0.24, r);
    batch.add(G.torus, vc, P.gold, t.x, TABLE_H, t.z, Math.PI / 2, 0, 0, r, r, 1.5);
    batch.add(G.disc, t.kind === "blackjack" ? feltBJ : feltRL, 0xffffff, t.x, TABLE_H + 0.005, t.z, -Math.PI / 2, 0, 0, r - 0.05, r - 0.05, 1);
    // stools at seats
    for (const s of t.seats) {
      batch.add(G.cyl8, vc, P.gold, s.x, 0.3, s.z, 0, 0, 0, 0.06, 0.6, 0.06);
      batch.add(G.cyl, vc, P.red, s.x, 0.62, s.z, 0, 0, 0, 0.32, 0.14, 0.32);
    }
    addRing(t.id, t.x, t.z, t.reach);

    // dealer behind the table (-Z side)
    const dx = t.x, dz = t.z - r - 0.45;
    const dealerMesh = buildDealer(vc, t.id);
    dealerMesh.position.set(dx, 0, dz);
    dealerMesh.castShadow = high;
    root.add(dealerMesh);
    const bubble = new Sprite(new SpriteMaterial({ transparent: true, depthTest: false, toneMapped: false }));
    bubble.position.set(dx, 3.7, dz); bubble.scale.set(3.2, 1, 1); bubble.visible = false; bubble.renderOrder = 10;
    root.add(bubble);
    dealers.push({ mesh: dealerMesh, x: dx, z: dz, table: t, bubble, bubbleTex: null, bubbleUntil: 0, lookAt: 2, yaw: 0, phase: Math.random() * 6 });

    if (t.kind === "roulette") {
      const wheel = new Group();
      wheel.position.set(t.x, TABLE_H + 0.12, t.z);
      // bowl (static)
      batch.add(G.cyl, vc, P.darkWood, t.x, TABLE_H + 0.06, t.z, 0, 0, 0, 1.25, 0.14, 1.25);
      batch.add(G.torus, vc, P.gold, t.x, TABLE_H + 0.14, t.z, Math.PI / 2, 0, 0, 1.25, 1.25, 1.2);
      const disc = new Mesh(new CircleGeometry(1.1, 48), toon(0xffffff, { map: wheelTex(), key: "wheel" }));
      disc.rotation.x = -Math.PI / 2; disc.position.y = 0.03; // clear of the bowl's top face (TABLE_H + 0.13), no z-fighting
      const spindle = new Mesh(new ConeGeometry(0.12, 0.35, 8), toon(P.gold));
      spindle.position.y = 0.17;
      const ball = new Mesh(new SphereGeometry(0.06, 10, 8), toon(P.white));
      wheel.add(disc, spindle, ball);
      root.add(wheel);
      const labelTex = signTex("PLACE BETS", "#fff35c", 512, 128, 56);
      const label = new Sprite(new SpriteMaterial({ map: labelTex, transparent: true, toneMapped: false }));
      label.position.set(t.x, 3.2, t.z); label.scale.set(3, 0.75, 1);
      root.add(label);
      roulettes.set(t.id, { wheel, ball, label, labelTex, phase: "betting", result: null, deadline: 0, shownLabel: "PLACE BETS" });
    } else {
      // card shoe
      batch.add(G.box, vc, P.red, t.x + 0.9, TABLE_H + 0.1, t.z - 1.1, 0, 0.3, 0, 0.35, 0.2, 0.5);
      // chip racks
      for (let i = 0; i < 5; i++) batch.add(G.cyl, vc, [P.red, P.teal, P.yellow, P.black, P.pink][i], t.x - 0.5 + i * 0.2, TABLE_H + 0.06, t.z - 1.3, 0, 0, 0, 0.08, 0.12, 0.08);
    }
  }

  // ---- portals
  const portalSpin: Mesh[] = [];
  // Job board kiosk: walk up and press E to pick a job (the old walk-in portals are gone).
  {
    const J = JOB_BOARD;
    batch.add(G.box, vc, P.darkTeal, J.x, 0.6, J.z, 0, 0, 0, 2.2, 1.2, 0.5);
    batch.add(G.box, vc, P.gold, J.x, 1.22, J.z, 0, 0, 0, 2.3, 0.06, 0.6);
    batch.add(G.box, vc, 0x3b2414, J.x, 2.1, J.z - 0.05, 0, 0, 0, 2.4, 1.7, 0.12);
    batch.add(G.box, vc, 0xfff1d6, J.x, 2.1, J.z + 0.02, 0, 0, 0, 2.1, 1.4, 0.04);
    for (let i = 0; i < 4; i++) batch.add(G.box, vc, [P.pink, P.yellow, P.teal, P.red][i], J.x - 0.7 + (i % 2) * 1.2, 2.5 - Math.floor(i / 2) * 0.6, J.z + 0.06, 0, 0, (i - 1.5) * 0.06, 0.8, 0.45, 0.02);
    const sign = new Sprite(new SpriteMaterial({ map: signTex("JOB BOARD", "#f2b632", 512, 96, 44), transparent: true, toneMapped: false }));
    sign.position.set(J.x, 3.4, J.z); sign.scale.set(2.8, 0.53, 1);
    root.add(sign);
    addRing("jobs", J.x, J.z, J.r + 1.4);
  }

  // ---- neon signs
  const signs: { mesh: Mesh; base: number; seed: number }[] = [];
  const addSign = (text: string, color: string, x: number, y: number, z: number, ry: number, w: number, h: number, font = 72) => {
    const mat = new MeshBasicMaterial({ map: signTex(text, color, 512, 128, font), transparent: true, toneMapped: false });
    const m = new Mesh(G.plane, mat);
    m.position.set(x, y, z); m.rotation.y = ry; m.scale.set(w, h, 1);
    root.add(m); signs.push({ mesh: m, base: 1, seed: Math.random() * 10 });
  };
  addSign("THE HOUSE", "#ff3fbf", 0, 3.6, W.minZ + 0.05, 0, 9, 2.25, 64);
  addSign("NO REFUNDS", "#ff4040", W.minX + 0.05, 2.8, 2, Math.PI / 2, 4, 1);
  addSign("← CHALLENGES →", "#7dff5c", 0, 4.3, 14.5, 0, 4.4, 1.0, 60);
  for (const dx of [-1.8, 1.8]) batch.add(G.cyl8, vc, 0x2a2230, dx, (4.8 + H) / 2, 14.5, 0, 0, 0, 0.02, H - 4.8, 0.02);
  addSign("ARENA THIS WAY ↑", "#3ff6ff", W.maxX - 0.05, 2.8, 2, -Math.PI / 2, 4, 1, 52);

  // ---- decor
  // chunky pillars (OBSTACLES 0-5): plinth, faceted shaft, brass bands, a neon collar, a flared capital into the ceiling
  OBSTACLES.slice(0, 6).forEach((o, i) => {
    const r = o.r, neon = [P.neonPink, P.neonCyan, P.neonCyan, P.neonPink, 0xffb35a, 0xffb35a][i];
    batch.add(G.box, vc, 0x2a1220, o.x, 0.3, o.z, 0, Math.PI / 4, 0, r * 2.1, 0.6, r * 2.1);
    batch.add(G.box, vc, P.gold, o.x, 0.63, o.z, 0, Math.PI / 4, 0, r * 2.15, 0.06, r * 2.15);
    batch.add(G.cyl8, vc, 0x6a1e3a, o.x, H / 2, o.z, 0, 0, 0, r * 0.85, H, r * 0.85);
    for (const y of [1.2, 1.32]) batch.add(G.cyl8, vc, P.gold, o.x, y, o.z, 0, 0, 0, r * 0.9, 0.05, r * 0.9);
    batch.add(G.cyl8, vcGlow, neon, o.x, 3.4, o.z, 0, 0, 0, r * 0.9, 0.12, r * 0.9);
    batch.add(G.cone, vc, 0x4a1428, o.x, H - 0.45, o.z, Math.PI, 0, 0, r * 1.8, 0.9, r * 1.8);
    batch.add(G.cyl8, vc, P.gold, o.x, H - 0.92, o.z, 0, 0, 0, r * 0.95, 0.06, r * 0.95);
    // brass up-light sconces on two faces
    for (const a of [0.4, 0.4 + Math.PI]) batch.add(G.sph, vcGlow, 0xffc070, o.x + Math.sin(a) * r * 0.9, 2.5, o.z + Math.cos(a) * r * 0.9, 0, 0, 0, 0.12, 0.2, 0.12);
    if (i === 2) { // chipped plaster, the patch someone painted the wrong red
      batch.add(G.box, vc, 0x8a2a3a, o.x, 2.0, o.z + r * 0.8, 0, 0, 0.3, 0.35, 0.28, 0.06);
    }
  });
  // lobby centrepiece (OBSTACLES 6): giant golden chip standing in a fountain, a rubber duck riding on top
  {
    const o = OBSTACLES[6], R = o.r;
    batch.add(G.cyl, vc, 0x1a6a70, o.x, 0.3, o.z, 0, 0, 0, R, 0.6, R);
    batch.add(G.torus, vc, P.gold, o.x, 0.6, o.z, Math.PI / 2, 0, 0, R, R, 1.6);
    batch.add(G.disc, vcGlow, 0x2fb8d0, o.x, 0.62, o.z, -Math.PI / 2, 0, 0, R - 0.08, R - 0.08, 1);
    batch.add(G.cyl8, vc, 0x7a4a1a, o.x, 0.9, o.z, 0, 0, 0, 0.35, 0.8, 0.35);
    const cy = 2.5, cr = 1.35;
    batch.add(G.cyl, vc, P.gold, o.x, cy, o.z, Math.PI / 2, 0, 0, cr, 0.36, cr);
    batch.add(G.cyl, vc, 0xffe07a, o.x, cy, o.z, Math.PI / 2, 0, 0, cr * 0.62, 0.38, cr * 0.62);
    batch.add(G.torus, vc, 0xb8861a, o.x, cy, o.z, 0, 0, 0, cr * 0.7, cr * 0.7, 2);
    for (let i = 0; i < 8; i++) { // red edge inserts
      const a = (i / 8) * Math.PI * 2;
      batch.add(G.box, vc, P.red, o.x + Math.cos(a) * cr, cy + Math.sin(a) * cr, o.z, 0, 0, a, 0.08, 0.32, 0.4);
    }
    // water arcs: glowing jets into the basin
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      batch.add(G.cyl8, vcGlow, 0x9fe8ff, o.x + Math.cos(a) * R * 0.55, 1.0, o.z + Math.sin(a) * R * 0.55, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5, 0.035, 0.9, 0.035);
    }
    // the duck
    const dy = cy + cr + 0.35;
    batch.add(G.sph, vc, P.yellow, o.x, dy, o.z, 0, 0, 0, 0.5, 0.4, 0.4);
    batch.add(G.sph, vc, P.yellow, o.x + 0.25, dy + 0.45, o.z, 0, 0, 0, 0.28, 0.28, 0.28);
    batch.add(G.cone, vc, P.orange, o.x + 0.58, dy + 0.42, o.z, 0, 0, -Math.PI / 2, 0.1, 0.24, 0.07);
    for (const dz of [-0.13, 0.13]) batch.add(G.sph, vc, P.black, o.x + 0.45, dy + 0.53, o.z + dz, 0, 0, 0, 0.045, 0.045, 0.045);
    batch.add(G.cyl, vc, P.black, o.x + 0.22, dy + 0.75, o.z, 0, 0, 0.1, 0.18, 0.04, 0.18); // tiny hat brim
    batch.add(G.cyl, vc, P.black, o.x + 0.22, dy + 0.88, o.z, 0, 0, 0.1, 0.11, 0.26, 0.11);
    // coins people threw in
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, rr = 0.6 + (i % 3) * 0.35;
      batch.add(G.cyl8, vc, P.gold, o.x + Math.cos(a) * rr, 0.64, o.z + Math.sin(a) * rr, 0, 0, 0, 0.08, 0.02, 0.08);
    }
  }
  // potted cactus by the pit
  {
    const x = -9, z = 17;
    batch.add(G.cyl, vc, P.terracotta, x, 0.35, z, 0, 0, 0, 0.5, 0.7, 0.5);
    batch.add(G.cap, vc, P.cactus, x, 1.4, z, 0, 0, 0, 0.6, 1.4, 0.6);
    batch.add(G.cap, vc, P.cactus, x + 0.45, 1.6, z, 0, 0, -0.2, 0.3, 0.5, 0.3);
    batch.add(G.cap, vc, P.cactus, x - 0.45, 1.3, z, 0, 0, 0.3, 0.28, 0.45, 0.28);
    batch.add(G.sph, vc, P.pink, x, 2.25, z, 0, 0, 0, 0.15, 0.12, 0.15);
  }
  // broken slot machine row along the east wall (front part, clear of the real machines)
  for (let i = 0; i < 4; i++) {
    const z = 5.5 + i * 1.6, x = W.maxX - 0.7;
    const tilt = i === 3 ? 0.25 : 0;
    batch.add(G.box, vc, i % 2 ? P.red : P.purple, x, 0.9, z, 0, -Math.PI / 2, tilt, 1, 1.8, 0.9);
    batch.add(G.box, vcGlow, i === 1 ? 0x333333 : [P.neonCyan, P.neonPink][i % 2], x - 0.46, 1.25, z, 0, 0, tilt, 0.02, 0.4, 0.6);
    batch.add(G.cyl8, vc, P.gold, x - 0.2, 1.4, z + 0.5, 0, 0, 0, 0.04, 0.6, 0.04);
    batch.add(G.sph, vc, P.red, x - 0.2, 1.75, z + 0.5, 0, 0, 0, 0.1, 0.1, 0.1);
  }
  // tilted chandelier above the centre
  {
    const cx = OBSTACLES[6].x, cy = 5.2, cz = OBSTACLES[6].z;
    batch.add(G.cyl8, vc, P.gold, cx, cy + 0.4, cz, 0, 0, 0, 0.03, 1, 0.03);
    batch.add(G.torus, vc, P.gold, cx, cy, cz, Math.PI / 2 + 0.3, 0, 0.15, 1.2, 1.2, 1.5);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const y = cy + Math.sin(a) * 1.2 * Math.sin(0.3);
      batch.add(G.sph, vcGlow, P.cream, cx + Math.cos(a) * 1.2, y - 0.1, cz + Math.sin(a) * 1.2 * Math.cos(0.3), 0, 0, 0, 0.12, 0.16, 0.12);
    }
  }
  // velvet ropes near entrance
  for (const sx of [-4, 4]) for (const dz of [0, 2]) {
    batch.add(G.cyl8, vc, P.gold, sx, 0.5, SPAWN.z - 3 + dz, 0, 0, 0, 0.06, 1, 0.06);
    batch.add(G.sph, vc, P.gold, sx, 1.02, SPAWN.z - 3 + dz, 0, 0, 0, 0.1, 0.1, 0.1);
  }
  for (const sx of [-4, 4]) batch.add(G.cyl8, vc, P.red, sx, 0.85, SPAWN.z - 2, Math.PI / 2, 0, 0, 0.04, 2, 0.04);

  // ---- cove glow strips (purple -> blue) along the wall tops
  for (let i = 0; i < 12; i++) {
    const c = i === 7 ? 0x5a3a20 : 0xffb35a; // one dead tube
    const seg = (W.maxX - W.minX) / 12;
    batch.add(G.box, vcGlow, c, W.minX + seg * (i + 0.5), H - 0.15, W.minZ + 0.1, 0, 0, 0, seg, 0.3, 0.1);
  }
  for (const wx of [W.minX + 0.1, W.maxX - 0.1]) for (let i = 0; i < 8; i++) {
    const c = i % 4 === 3 ? 0x3ff6e0 : 0xffb35a;
    const seg = (W.maxZ - W.minZ) / 8;
    batch.add(G.box, vcGlow, c, wx, H - 0.15, W.minZ + seg * (i + 0.5), 0, 0, 0, 0.1, 0.3, seg);
  }
  // neon outline icons on the back wall (horseshoe, cherry, lightning)
  {
    const z = W.minZ + 0.12;
    const hs = new TorusGeometry(0.8, 0.07, 6, 24, Math.PI * 1.4);
    batch.add(hs, vcGlow, P.neonCyan, -14, 3.4, z, 0, 0, -Math.PI * 0.2 - Math.PI / 2 + Math.PI);
    batch.add(G.torus, vcGlow, P.neonPink, 13.4, 2.9, z, 0, 0, 0, 0.35, 0.35, 0.9);
    batch.add(G.torus, vcGlow, P.neonPink, 14.3, 3.0, z, 0, 0, 0, 0.35, 0.35, 0.9);
    batch.add(G.cyl8, vcGlow, P.neonGreen, 13.9, 3.6, z, 0, 0, 0.5, 0.05, 1.0, 0.05);
    batch.add(G.cyl8, vcGlow, P.neonGreen, 14.25, 3.65, z, 0, 0, -0.4, 0.05, 0.9, 0.05);
    for (const [x, y, rz] of [[4.6, 3.9, -0.5], [4.4, 3.4, 1.3], [4.3, 2.9, -0.5]] as const) batch.add(G.cyl8, vcGlow, P.neonYellow, x, y, z, 0, 0, rz, 0.07, 0.75, 0.07);
    batch.add(hs, vcGlow, P.neonYellow, -4.6, 3.4, z, 0, 0, Math.PI / 2 + 0.3 + Math.PI);
  }
  // wall screens, bins, potted plants, chairs, booth with striped awning
  for (const x of [-13]) {
    batch.add(G.box, vc, P.black, x, 2.4, W.minZ + 0.1, 0, 0, 0, 2.2, 1.3, 0.1);
    batch.add(G.box, vcGlow, x < 0 ? 0x3fd0ff : 0x7dff5c, x, 2.4, W.minZ + 0.16, 0, 0, 0, 2.0, 1.1, 0.02);
  }
  for (const [x, z] of [[W.minX + 1, W.maxZ - 1.5], [W.maxX - 1, W.maxZ - 1.5], [-10, W.minZ + 0.8], [10.5, W.minZ + 0.8]]) {
    batch.add(G.cyl, vc, P.terracotta, x, 0.35, z, 0, 0, 0, 0.4, 0.7, 0.4);
    for (let i = 0; i < 5; i++) batch.add(G.sph, vc, P.cactus, x + Math.cos(i * 1.3) * 0.25, 1.0 + (i % 2) * 0.3, z + Math.sin(i * 1.3) * 0.25, 0, 0, 0, 0.35, 0.45, 0.35);
  }
  for (const [x, z] of [[-6, SPAWN.z + 1.6], [6, SPAWN.z + 1.6]]) {
    batch.add(G.cyl, vc, P.teal, x, 0.4, z, 0, 0, 0, 0.3, 0.8, 0.3);
    batch.add(G.cyl, vc, P.gold, x, 0.82, z, 0, 0, 0, 0.32, 0.06, 0.32);
  }
  {
    // "refunds" booth against the west wall (local +z faces into the room)
    const bx = W.minX + 1.1, bz = 0.5, ry = Math.PI / 2;
    const L = (lx: number, lz: number): [number, number] => [bx + lz, bz - lx];
    const put = (c: number, lx: number, y: number, lz: number, rx: number, sx: number, sy: number, sz: number, geo: BufferGeometry = G.box) => {
      const [x, z] = L(lx, lz); batch.add(geo, vc, c, x, y, z, rx, ry, 0, sx, sy, sz);
    };
    put(P.teal, 0, 0.6, 0, 0, 3, 1.2, 1.2);
    put(P.gold, 0, 1.25, 0, 0, 3.1, 0.1, 1.3);
    for (const sx of [-1.4, 1.4]) put(P.gold, sx, 1.9, 0.5, 0, 0.06, 1.3, 0.06, G.cyl8);
    for (let i = 0; i < 6; i++) put(i % 2 ? P.white : P.red, -1.25 + i * 0.5, 2.6, 0.3, -0.35, 0.5, 0.08, 1.3);
  }
  // chairs along the west wall
  // (mismatched: someone bought them at three different auctions, and one has lost a leg)
  for (let i = 0; i < 3; i++) {
    const z = 5 + i * 1.6, x = W.minX + 0.6;
    const col = [P.red, P.darkTeal, 0xc9962a][i], tilt = i === 2 ? 0.12 : 0, ry = [0, 0.18, -0.1][i];
    const seatY = [0.45, 0.5, 0.42][i];
    batch.add(G.box, vc, col, x, seatY, z, tilt, ry, tilt, 0.8, 0.2, 0.8);
    batch.add(G.box, vc, col, x - 0.35, seatY + 0.45 + i * 0.1, z, 0, ry, tilt, 0.12, 0.9 + i * 0.2, 0.8);
    batch.add(G.cyl8, vc, i === 1 ? P.black : P.gold, x, seatY / 2, z, 0, 0, tilt, 0.06, seatY - 0.05, 0.06);
  }

  // ---- arena
  {
    const A = ARENA, cx = (A.minX + A.maxX) / 2, cz = (A.minZ + A.maxZ) / 2, aw = A.maxX - A.minX, ad = A.maxZ - A.minZ;
    batch.add(G.plane, toon(0xffffff, { map: checkerTex(), key: "checker" }), 0xffffff, cx, 0, cz, -Math.PI / 2, 0, 0, aw, ad, 1);
    const wh = 3;
    const stripes = [P.teal, P.yellow, P.pink, P.purple];
    // back + sides, low front wall
    for (let i = 0; i < 6; i++) {
      const seg = aw / 6;
      batch.add(G.box, vc, stripes[i % 4], A.minX + seg * (i + 0.5), wh / 2, A.minZ - 0.25, 0, 0, 0, seg, wh, 0.5);
      batch.add(G.box, vc, stripes[(i + 2) % 4], A.minX + seg * (i + 0.5), 0.4, A.maxZ + 0.25, 0, 0, 0, seg, 0.8, 0.5);
    }
    for (let i = 0; i < 5; i++) {
      const seg = ad / 5;
      batch.add(G.box, vc, stripes[(i + 1) % 4], A.minX - 0.25, wh / 2, A.minZ + seg * (i + 0.5), 0, 0, 0, 0.5, wh, seg);
      batch.add(G.box, vc, stripes[(i + 3) % 4], A.maxX + 0.25, wh / 2, A.minZ + seg * (i + 0.5), 0, 0, 0, 0.5, wh, seg);
    }
    // light bulbs along the top of the walls
    for (let x = A.minX; x <= A.maxX; x += 1.5) batch.add(G.sph, vcGlow, P.cream, x, wh + 0.1, A.minZ - 0.25, 0, 0, 0, 0.14, 0.14, 0.14);
    for (let z = A.minZ; z <= A.maxZ; z += 1.5) {
      batch.add(G.sph, vcGlow, P.cream, A.minX - 0.25, wh + 0.1, z, 0, 0, 0, 0.14, 0.14, 0.14);
      batch.add(G.sph, vcGlow, P.cream, A.maxX + 0.25, wh + 0.1, z, 0, 0, 0, 0.14, 0.14, 0.14);
    }
    // gameshow arch over spawn
    batch.add(G.torus, vc, P.gold, A.spawn.x, 0, A.spawn.z, 0, Math.PI / 2, 0, 2.6, 2.6, 3);
    batch.add(G.disc, glow(P.neonGreen, { opacity: 0.35 }), 0xffffff, A.spawn.x, 0.02, A.spawn.z, -Math.PI / 2, 0, 0, 1.2, 1.2, 1);
    addSign("CHALLENGE ARENA", "#ff3fbf", cx, 4.4, A.minZ - 0.0, 0, 10, 2.5, 60);
    // corner podiums
    for (const [x, z] of [[A.minX + 1.5, A.minZ + 1.5], [A.maxX - 1.5, A.minZ + 1.5], [A.minX + 1.5, A.maxZ - 1.5], [A.maxX - 1.5, A.maxZ - 1.5]]) {
      batch.add(G.cyl, vc, P.purple, x, 0.3, z, 0, 0, 0, 0.8, 0.6, 0.8);
      batch.add(G.sph, vcGlow, P.neonCyan, x, 0.9, z, 0, 0, 0, 0.35, 0.35, 0.35);
    }
  }

  // ---- wayfinding signs, pendant lamps and hand-made clutter (all batched)
  // One 512x512 atlas holds every small sign: 2 columns x 8 rows of 256x64 slots.
  // Neon slots are drawn on a dark backing (used with an unlit material), paper slots are opaque (used with toon).
  const ATLAS: [string, string, "neon" | "paper"][] = [
    ["BLACKJACK", "#3ff6ff", "neon"], ["ROULETTE", "#fff35c", "neon"],
    ["POKER", "#ff3fbf", "neon"], ["SLOTS", "#ff3fbf", "neon"],
    ["HIGH / LOW", "#7dff5c", "neon"], ["COIN FLIP", "#3ff6ff", "neon"],
    ["EXIT", "#3fff7a", "neon"], ["DICE", "#ff8c1a", "neon"],
    ["OUT OF ORDER", "#c0202a", "paper"], ["SNAX", "#ffd23f", "neon"],
    ["NO REFUNDS", "#1a3a8a", "paper"], ["WET FLOOR", "#1a1a1a", "paper"],
    ["CASH ONLY*", "#c0202a", "paper"], ["*no cash", "#555555", "paper"],
  ];
  const atlasTex = canvasTex(512, 512, (g) => {
    g.clearRect(0, 0, 512, 512);
    ATLAS.forEach(([text, col, kind], i) => {
      const x = (i % 2) * 256, y = Math.floor(i / 2) * 64;
      g.save(); g.translate(x, y);
      if (kind === "neon") {
        g.fillStyle = "#170c1e"; roundRect(g, 3, 3, 250, 58, 10); g.fill();
        g.strokeStyle = col; g.lineWidth = 3; roundRect(g, 7, 7, 242, 50, 8); g.stroke();
      } else {
        g.fillStyle = text === "WET FLOOR" ? "#ffd23f" : "#f4ecd6"; g.fillRect(4, 4, 248, 56);
        g.fillStyle = "rgba(120,90,40,0.18)"; g.fillRect(4, 44, 248, 16); // grubby bottom edge
      }
      let fs = 40; g.font = `bold ${fs}px "Arial Black", sans-serif`;
      while (g.measureText(text).width > 220 && fs > 10) { fs -= 2; g.font = `bold ${fs}px "Arial Black", sans-serif`; }
      g.textAlign = "center"; g.textBaseline = "middle";
      if (kind === "neon") { g.shadowColor = col; g.shadowBlur = 12; g.fillStyle = "#ffffff"; } else g.fillStyle = col;
      if (text === "SLOTS") {
        // the last S burnt out years ago
        const wAll = g.measureText("SLOTS").width, wS = g.measureText("S").width;
        g.textAlign = "left"; g.fillText("SLOT", 128 - wAll / 2, 34);
        g.shadowBlur = 0; g.fillStyle = "#3a2a40"; g.fillText("S", 128 + wAll / 2 - wS, 34);
      } else g.fillText(text, 128, 34);
      g.restore();
    });
  });
  const slotGeo = (i: number): PlaneGeometry => {
    const g = new PlaneGeometry(1, 1);
    const u0 = (i % 2) / 2, u1 = u0 + 0.5, v1 = 1 - Math.floor(i / 2) / 8, v0 = v1 - 1 / 8;
    const uv = g.getAttribute("uv") as BufferAttribute;
    uv.setXY(0, u0 + 0.004, v1 - 0.004); uv.setXY(1, u1 - 0.004, v1 - 0.004); uv.setXY(2, u0 + 0.004, v0 + 0.004); uv.setXY(3, u1 - 0.004, v0 + 0.004);
    return g;
  };
  const neonAtlas = new MeshBasicMaterial({ map: atlasTex, toneMapped: false, vertexColors: true });
  const flickerAtlas = new MeshBasicMaterial({ map: atlasTex, toneMapped: false, vertexColors: true });
  const paperAtlas = toon(0xffffff, { map: atlasTex, key: "sign-atlas-paper", vertexColors: true });
  const slot = (name: string) => ATLAS.findIndex((a) => a[0] === name);
  /** Double-sided hanging sign: dark backing box, two faces, two suspension rods to the ceiling. */
  const hang = (name: string, x: number, y: number, z: number, w: number, ry = 0, mat: Material = neonAtlas) => {
    const h = w / 4, geo = slotGeo(slot(name));
    const cs = Math.cos(ry), sn = Math.sin(ry);
    batch.add(G.box, vc, 0x1a1020, x, y, z, 0, ry, 0, w + 0.1, h + 0.1, 0.06);
    batch.add(geo, mat, 0xffffff, x + sn * 0.035, y, z + cs * 0.035, 0, ry, 0, w, h, 1);
    batch.add(geo, mat, 0xffffff, x - sn * 0.035, y, z - cs * 0.035, 0, ry + Math.PI, 0, w, h, 1);
    for (const d of [-w * 0.4, w * 0.4]) batch.add(G.cyl8, vc, 0x3a3040, x + cs * d, (y + h / 2 + H) / 2, z - sn * d, 0, 0, 0, 0.018, H - y - h / 2, 0.018);
    geo.dispose();
  };
  for (const t of TABLES) {
    if (t.kind === "blackjack") hang("BLACKJACK", t.x, 4.0, t.z - 0.6, 3.0);
    else if (t.kind === "roulette") hang("ROULETTE", t.x, 4.0, t.z - 0.8, 3.4);
    else if (t.kind === "poker") hang("POKER", t.x, 3.95, t.z + 2.0, 2.6, 0, flickerAtlas);
    else if (t.game === "highlow") hang("HIGH / LOW", t.x, 3.6, t.z - 0.3, 2.2, t.x < 0 ? Math.PI / 2 : -Math.PI / 2);
    else if (t.game === "coinflip") hang("COIN FLIP", t.x, 3.4, t.z - 0.2, 2.0);
    else if (t.game === "dice") hang("DICE", t.x, 3.4, t.z - 0.2, 1.6);
  }
  hang("SLOTS", 20, 3.9, -19.8, 3.6);

  // wing signs: big, double-sided, hung high and turned towards the lobby so you can steer by them
  {
    const WINGS: [string, string, number, number][] = [
      ["THE PIT", "#3ff6ff", -19, 3.6], ["ROULETTE TERRACE", "#fff35c", 19, 2.4], ["POKER ROOM", "#ff3fbf", -6, -9.8],
      ["SLOTS HALL", "#ff8c1a", 20, -12.2], ["TRACK LOUNGE", "#7dff5c", -24, -11.6], ["WHEEL STAGE", "#ffd23f", 4, -12.4],
    ];
    const wingTex = canvasTex(512, 512, (g) => {
      g.clearRect(0, 0, 512, 512);
      WINGS.forEach(([text, col], i) => {
        const y = i * 64;
        g.fillStyle = "#170c1e"; roundRect(g, 3, y + 3, 506, 58, 12); g.fill();
        g.strokeStyle = col; g.lineWidth = 4; roundRect(g, 8, y + 8, 496, 48, 9); g.stroke();
        g.fillStyle = col; for (const x of [22, 490]) { g.beginPath(); g.arc(x, y + 32, 5, 0, Math.PI * 2); g.fill(); }
        let fs = 40; g.font = `bold ${fs}px "Arial Black", sans-serif`;
        while (g.measureText(text).width > 430 && fs > 10) { fs -= 2; g.font = `bold ${fs}px "Arial Black", sans-serif`; }
        g.textAlign = "center"; g.textBaseline = "middle"; g.shadowColor = col; g.shadowBlur = 14; g.fillStyle = "#ffffff";
        g.fillText(text, 256, y + 34); g.shadowBlur = 0;
      });
    });
    const wingMat = new MeshBasicMaterial({ map: wingTex, toneMapped: false, vertexColors: true });
    WINGS.forEach(([, , x, z], i) => {
      const geo = new PlaneGeometry(1, 1), uv = geo.getAttribute("uv") as BufferAttribute;
      const v1 = 1 - i / 8 - 0.002, v0 = v1 - 1 / 8 + 0.004;
      uv.setXY(0, 0, v1); uv.setXY(1, 1, v1); uv.setXY(2, 0, v0); uv.setXY(3, 1, v0);
      const ry = Math.atan2(0 - x, 12 - z), w = 6.4, h = 0.8, y = 5.05;
      const cs = Math.cos(ry), sn = Math.sin(ry);
      batch.add(G.box, vc, 0x1a1020, x, y, z, 0, ry, 0, w + 0.14, h + 0.14, 0.08);
      batch.add(geo, wingMat, 0xffffff, x + sn * 0.045, y, z + cs * 0.045, 0, ry, 0, w, h, 1);
      batch.add(geo, wingMat, 0xffffff, x - sn * 0.045, y, z - cs * 0.045, 0, ry + Math.PI, 0, w, h, 1);
      for (const d of [-w * 0.42, w * 0.42]) batch.add(G.cyl8, vc, 0x3a3040, x + cs * d, (y + h / 2 + H) / 2, z - sn * d, 0, 0, 0, 0.02, H - y - h / 2, 0.02);
      geo.dispose();
    });
  }

  // floor zoning: one patterned rug texture, tinted per wing by vertex colour (one draw call)
  {
    const rugTex = canvasTex(256, 256, (g) => {
      g.fillStyle = "#9a9a9a"; g.fillRect(0, 0, 256, 256);
      g.strokeStyle = "#b8b8b8"; g.lineWidth = 10;
      for (let k = -256; k <= 512; k += 48) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 256, 256); g.stroke(); g.beginPath(); g.moveTo(k, 0); g.lineTo(k - 256, 256); g.stroke(); }
      g.fillStyle = "#e8e8e8";
      for (let y = 0; y < 256; y += 48) for (let x = 0; x < 256; x += 48) { g.beginPath(); g.arc(x + 24, y, 5, 0, Math.PI * 2); g.fill(); }
    }, [1, 1]);
    const rugMat = toon(0xffffff, { map: rugTex, vertexColors: true, key: "rug" });
    const rug = (x0: number, x1: number, z0: number, z1: number, col: number, border: number) => {
      const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      batch.add(G.box, vc, border, cx, 0.012, cz, 0, 0, 0, w + 0.5, 0.02, d + 0.5);
      const geo = new PlaneGeometry(1, 1), uv = geo.getAttribute("uv") as BufferAttribute;
      for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * w / 3, uv.getY(i) * d / 3);
      batch.add(geo, rugMat, col, cx, 0.024, cz, -Math.PI / 2, 0, 0, w, d, 1);
      geo.dispose();
    };
    rug(-28.5, -10, -4.5, 13, 0x1f6a46, P.gold);      // the pit: card-room green
    rug(9.5, 29, -3.5, 10.5, 0x8a1e34, P.gold);       // roulette terrace: oxblood
    rug(-11, -1, -19.5, -9.5, 0x22306e, 0xb8b8c8);    // poker room: navy with a silver border
    rug(12, 28.5, -22, -12.5, 0x6a2a7a, P.neonPink);  // slots hall: loud plum
    rug(-30.5, -18, -21, -12, 0x1f6a6a, P.gold);      // track lounge: teal
    // wheel stage: a round raised dais with a lit edge
    batch.add(G.cyl, vc, 0x3a1430, 4, 0.06, -16, 0, 0, 0, 3.2, 0.12, 3.2);
    batch.add(G.torus, vcGlow, P.neonYellow, 4, 0.13, -16, Math.PI / 2, 0, 0, 3.2, 3.2, 0.7);
  }
  {
    // green EXIT box over the doors, inside face
    const SZ = W.maxZ + 2.4, g = slotGeo(slot("EXIT"));
    batch.add(G.box, vc, 0x1a1020, SPAWN.x, 3.75, SZ - 0.04, 0, 0, 0, 1.5, 0.42, 0.08);
    batch.add(g, neonAtlas, 0xffffff, SPAWN.x, 3.75, SZ - 0.09, 0, Math.PI, 0, 1.4, 0.35, 1);
    g.dispose();
  }

  // pendant lamps: brass-rimmed green shades with a soft cone of light and a warm pool on the carpet
  const beamMat = glow(0xffc070, { opacity: 0.07 });
  const poolMat = glow(0xffa848, { opacity: 0.14 });
  const beamGeo = new ConeGeometry(1, 1, 20, 1, true);
  const LAMP_Y = 3.25;
  for (const t of TABLES) {
    if (t.kind === "machine") continue;
    const big = t.kind === "roulette" ? 1.3 : 1;
    const lampY = t.kind === "roulette" ? 3.95 : LAMP_Y; // hung above the roulette's PLACE BETS sign (3.2 m), not over it (Z10)
    batch.add(G.cyl8, vc, 0x2a2230, t.x, (lampY + H) / 2, t.z, 0, 0, 0, 0.02, H - lampY, 0.02);
    batch.add(G.cone, vc, 0x1f5a40, t.x, lampY, t.z, 0, 0, 0, 0.55 * big, 0.4, 0.55 * big);
    batch.add(G.torus, vc, P.gold, t.x, lampY - 0.2, t.z, Math.PI / 2, 0, 0, 0.55 * big, 0.55 * big, 0.8);
    batch.add(G.sph, vcGlow, 0xffe2a0, t.x, lampY - 0.22, t.z, 0, 0, 0, 0.16, 0.1, 0.16);
    batch.add(beamGeo, beamMat, 0xffffff, t.x, (lampY - 0.2) / 2 + 0.5, t.z, 0, 0, 0, t.r * 0.9 * big, lampY - 1.2, t.r * 0.9 * big);
    batch.add(G.disc, poolMat, 0xffffff, t.x, 0.015, t.z, -Math.PI / 2, 0, 0, t.r + 1.4, t.r + 1.4, 1);
  }
  beamGeo.dispose();

  // brass sconces on pilasters around the entrance end (the walls you see when you turn around)
  {
    const SZ = W.maxZ + 2.4;
    for (const x of [-28, -20, -12, -4.2, 4.2, 12, 20, 28]) {
      batch.add(G.box, vc, 0x3a1a10, x, H / 2, SZ - 0.15, 0, 0, 0, 0.5, H, 0.3);
      batch.add(G.box, vc, P.gold, x, 0.1, SZ - 0.2, 0, 0, 0, 0.6, 0.2, 0.4);
      batch.add(G.sph, vcGlow, 0xffc070, x, 2.7, SZ - 0.38, 0, 0, 0, 0.18, 0.26, 0.12);
      batch.add(G.cone, vc, P.gold, x, 2.45, SZ - 0.36, Math.PI, 0, 0, 0.14, 0.2, 0.1);
    }
    for (const wx of [W.minX + 0.15, W.maxX - 0.15]) for (const z of [W.maxZ - 3, W.maxZ + 1]) {
      batch.add(G.box, vc, 0x3a1a10, wx, H / 2, z, 0, 0, 0, 0.3, H, 0.5);
      batch.add(G.sph, vcGlow, 0xffc070, wx + Math.sign(-wx) * 0.22, 2.7, z, 0, 0, 0, 0.12, 0.26, 0.18);
    }
    // cove strip on the south wall too
    batch.add(G.box, vcGlow, 0xffb35a, 0, H - 0.15, SZ - 0.1, 0, 0, 0, W.maxX - W.minX, 0.3, 0.1);
  }

  // carpet stains (cola, mystery, more cola)
  for (const [x, z, r, rot] of [[-4.5, 4.5, 0.7, 0.3], [9.5, 12.5, 0.5, 1.2], [-5, -6.5, 0.9, 2.1], [3.5, 2.6, 0.45, 0.7], [-1.8, 16.4, 0.6, 1.9], [24, -9, 0.7, 0.4]] as const) {
    batch.add(G.disc, vc, 0x26305e, x, 0.006, z, -Math.PI / 2, 0, rot, r, r * 0.65, 1);
  }

  // roof leak: ceiling stain, bucket, puddle, yellow wet-floor sign
  const leak = { x: 7, z: 15 };
  {
    batch.add(G.disc, vc, 0x3a2a1a, leak.x, H - 0.02, leak.z, Math.PI / 2, 0, 0, 0.8, 0.6, 1);
    batch.add(G.cyl, vc, 0x8aa0b0, leak.x, 0.2, leak.z, 0, 0, 0, 0.26, 0.4, 0.26);
    batch.add(G.torus, vc, 0x6a8090, leak.x, 0.4, leak.z, Math.PI / 2, 0, 0, 0.26, 0.26, 0.6);
    batch.add(G.disc, vcGlow, 0x4a8ab0, leak.x, 0.38, leak.z, -Math.PI / 2, 0, 0, 0.23, 0.23, 1);
    batch.add(G.disc, vc, 0x3a6a9a, leak.x + 0.4, 0.008, leak.z + 0.2, -Math.PI / 2, 0, 0.4, 0.7, 0.4, 1);
    const wx = leak.x - 0.9, wz = leak.z + 0.5;
    for (const s of [-1, 1]) batch.add(G.box, vc, P.yellow, wx, 0.42, wz + s * 0.12, s * 0.28, 0.3, 0, 0.5, 0.85, 0.03);
    const ws = slotGeo(slot("WET FLOOR"));
    batch.add(ws, paperAtlas, 0xffffff, wx + 0.07, 0.5, wz + 0.26, -0.28, 0.3, 0, 0.44, 0.11, 1);
    ws.dispose();
  }
  const drip = new Mesh(new SphereGeometry(0.04, 6, 4), glow(0x9fd6ff));
  drip.position.set(leak.x, H, leak.z);
  root.add(drip);

  // "SNAX" vending machine + overflowing bin against the back wall
  {
    const vx = -14.5, vz = W.minZ + 0.45;
    batch.add(G.box, vc, 0xb81f2c, vx, 1.0, vz, 0, 0, 0, 1.1, 2.0, 0.8);
    batch.add(G.box, vc, 0x1a2a44, vx - 0.12, 1.05, vz + 0.41, 0, 0, 0, 0.7, 1.3, 0.02);
    const snacks = [P.yellow, P.orange, P.neonGreen, P.pink, P.teal];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      if (r === 2 && c === 1) continue; // sold out
      const stuck = r === 1 && c === 2; // the one that never drops
      batch.add(G.box, vc, snacks[(r * 3 + c) % 5], vx - 0.36 + c * 0.16, 1.5 - r * 0.3, vz + 0.36, stuck ? 0.5 : 0, 0, stuck ? 0.3 : 0, 0.11, 0.18, 0.06);
    }
    batch.add(G.box, vc, P.black, vx + 0.4, 1.1, vz + 0.41, 0, 0, 0, 0.16, 0.5, 0.02);
    batch.add(G.box, vc, P.black, vx - 0.12, 0.25, vz + 0.41, 0, 0, 0, 0.7, 0.22, 0.02);
    const sg = slotGeo(slot("SNAX"));
    batch.add(sg, neonAtlas, 0xffffff, vx, 1.86, vz + 0.42, 0, 0, 0, 1.0, 0.25, 1);
    sg.dispose();
    // bin
    batch.add(G.cyl, vc, 0x3a4048, vx + 1.05, 0.42, vz + 0.1, 0, 0, 0, 0.28, 0.84, 0.28);
    for (const [dx, dy, dz] of [[0, 0.88, 0], [0.1, 0.95, 0.06], [-0.08, 0.92, -0.05], [0.42, 0.06, 0.35], [0.25, 0.06, 0.55]] as const)
      batch.add(G.sph, vc, P.white, vx + 1.05 + dx, dy, vz + 0.1 + dz, 0.4, dx * 3, 0, 0.1, 0.08, 0.09);
  }

  // ATM: "NO REFUNDS"
  {
    const ax = 8.6, az = W.minZ + 0.35;
    batch.add(G.box, vc, 0x55606e, ax, 0.85, az, 0, 0, 0, 0.9, 1.7, 0.6);
    batch.add(G.box, vc, 0x3a424c, ax, 1.05, az + 0.32, -0.35, 0, 0, 0.8, 0.12, 0.2);
    batch.add(G.box, vcGlow, 0x2fd8b8, ax, 1.32, az + 0.31, 0, 0, 0, 0.5, 0.32, 0.02);
    for (let i = 0; i < 9; i++) batch.add(G.box, vc, 0xd8d8d0, ax - 0.12 + (i % 3) * 0.12, 0.96 + 0.0 * i, az + 0.33 + Math.floor(i / 3) * 0.06, -0.35, 0, 0, 0.08, 0.02, 0.04);
    const ng = slotGeo(slot("NO REFUNDS"));
    batch.add(ng, paperAtlas, 0xffffff, ax, 1.62, az + 0.31, 0, 0, 0.04, 0.8, 0.2, 1);
    ng.dispose();
    const co = slotGeo(slot("CASH ONLY*")), nc = slotGeo(slot("*no cash"));
    batch.add(co, paperAtlas, 0xffffff, ax - 0.9, 2.2, W.minZ + 0.03, 0, 0, -0.05, 0.7, 0.175, 1);
    batch.add(nc, paperAtlas, 0xffffff, ax - 0.85, 2.0, W.minZ + 0.03, 0, 0, 0.03, 0.4, 0.1, 1);
    co.dispose(); nc.dispose();
  }

  // taped "OUT OF ORDER" on the dead slot machine by the east wall
  {
    const og = slotGeo(slot("OUT OF ORDER")), x = W.maxX - 0.7 - 0.47, z = 5.5 + 1.6;
    batch.add(og, paperAtlas, 0xffffff, x, 0.95, z, 0, -Math.PI / 2, 0.07, 0.8, 0.2, 1);
    for (const dz of [-0.38, 0.38]) batch.add(G.box, vc, 0xe8dcb0, x - 0.005, 0.97 + dz * 0.07, z + dz, 0, 0, 0.6, 0.01, 0.05, 0.14);
    og.dispose();
  }

  // a knocked-over velvet rope post
  batch.add(G.cyl8, vc, P.gold, 4.7, 0.08, SPAWN.z + 1, 0, 0.6, Math.PI / 2, 0.06, 1, 0.06);
  batch.add(G.sph, vc, P.gold, 5.15, 0.1, SPAWN.z + 0.7, 0, 0, 0, 0.1, 0.1, 0.1);

  batch.build(root, high);

  // ---- instanced bulb rows around the big signs (one draw call)
  {
    const spots: [number, number, number][] = [];
    const frame = (cx: number, cy: number, z: number, w: number, h: number, step: number) => {
      for (let x = -w / 2; x <= w / 2 + 1e-3; x += step) { spots.push([cx + x, cy + h / 2, z]); spots.push([cx + x, cy - h / 2, z]); }
      for (let y = -h / 2 + step; y < h / 2 - 1e-3; y += step) { spots.push([cx - w / 2, cy + y, z]); spots.push([cx + w / 2, cy + y, z]); }
    };
    frame(0, 3.6, W.minZ + 0.15, 9.6, 2.7, 0.45);
    const bulbs = new InstancedMesh(new SphereGeometry(0.08, 8, 6), glow(0xffffff), spots.length);
    const m = new Matrix4();
    spots.forEach(([x, y, z], i) => { bulbs.setMatrixAt(i, m.makeTranslation(x, y, z)); bulbs.setColorAt(i, new Color(i % 3 ? 0xfff2a0 : 0xff8fd0)); });
    root.add(bulbs);
    bulbsMesh = bulbs;
  }

  // ---- blackjack card state
  const cardMat = toon(0xffffff, { map: getCardAtlas(), key: "cards" });
  const tableCards = new Map<string, CardSprite[]>();
  let now = 0;
  // server ms = local seconds * 1000 + clockOffset. Smoothed so per-frame jitter between the
  // caller's serverNow() and our frame time can't make the ball stutter; big jumps (resync) snap.
  let clockOffset: number | null = null;

  function cardSpot(t: TableSpot, seat: number, j: number, n: number): Vector3 {
    let ox: number, oz: number, ax: number, az: number;
    if (seat < 0) { ox = t.x; oz = t.z - 1.0; ax = 1; az = 0; }
    else {
      const s = t.seats[seat];
      const dx = s.x - t.x, dz = s.z - t.z, l = Math.hypot(dx, dz) || 1;
      ox = t.x + (dx / l) * 1.35; oz = t.z + (dz / l) * 1.35; ax = -dz / l; az = dx / l;
    }
    const off = (j - (n - 1) / 2) * 0.24;
    return new Vector3(ox + ax * off, TABLE_H + 0.012 + j * 0.002, oz + az * off);
  }

  // ---- animation state
  let highlighted: Mesh | null = null;

  return {
    root,
    update(t, dt) {
      now = t;
      if (bulbsMesh) (bulbsMesh.material as MeshBasicMaterial).color.setScalar(0.8 + 0.2 * Math.sin(t * 8));
      // one shared material flickers (the POKER sign's ballast is dying); stutters in bursts, never strobes
      flickerAtlas.color.setScalar(Math.sin(t * 0.9) > 0.6 && Math.sin(t * 31) > 0.2 ? 0.25 : 1);
      { const k = (t * 0.55) % 1; drip.position.y = H - k * k * H; drip.visible = k < 0.97; }
      for (const s of signs) {
        const flick = Math.sin(t * 37 + s.seed * 13) > 0.985 || (s.seed > 8 && Math.sin(t * 3 + s.seed) > 0.93) ? 0.35 : 1;
        (s.mesh.material as MeshBasicMaterial).color.setScalar(flick);
      }
      for (let i = 0; i < portalSpin.length; i += 2) {
        const ring = portalSpin[i];
        ring.rotation.z = t * 1.5 + i;
        ring.position.y = 0.5 + Math.sin(t * 2 + i) * 0.2;
        portalSpin[i + 1].position.y = 3.1 + Math.sin(t * 1.5 + i) * 0.1;
      }
      for (const d of dealers) {
        d.mesh.position.y = Math.abs(Math.sin(t * 2.2 + d.phase)) * 0.08;
        d.mesh.scale.y = 1 + Math.sin(t * 4.4 + d.phase) * 0.02;
        const s = d.table.seats[d.lookAt];
        const target = Math.atan2(s.x - d.x, s.z - d.z);
        d.yaw += (target - d.yaw) * Math.min(1, dt * 3);
        d.mesh.rotation.y = d.yaw + Math.sin(t * 0.7 + d.phase) * 0.05;
        if (Math.sin(t * 0.3 + d.phase) > 0.995) d.lookAt = Math.floor(Math.random() * d.table.seats.length);
        if (d.bubble.visible && t > d.bubbleUntil) d.bubble.visible = false;
        if (d.bubble.visible) d.bubble.position.y = 3.7 + Math.sin(t * 6) * 0.04;
      }
      if (highlighted) highlighted.scale.setScalar(highlighted.userData.r * (1 + Math.sin(t * 6) * 0.04));
      const srv = t * 1000 + (clockOffset ?? 0);
      for (const r of roulettes.values()) {
        let label = "PLACE BETS";
        const rem = r.phase === "spinning" ? Math.max(0, Math.min(RL_SPIN_S, (r.deadline - srv) / 1000)) : 0;
        const pose = r.result === null ? null : r.phase === "spinning" ? rouletteBall(pocketAngle(r.result), rem) : { a: pocketAngle(r.result), r: RL_POCKET, y: RL_BALL_Y };
        if (r.phase === "spinning") label = rem > 0 ? "NO MORE BETS!" : String(r.result ?? "?");
        else if (r.phase === "result") label = r.result === null ? "???" : `${r.result} ${r.result === 0 ? "GREEN" : RED_NUMBERS.includes(r.result) ? "RED" : "BLACK"}!`;
        // During betting the ball keeps resting in the last winning pocket until the next spin.
        r.ball.visible = pose !== null;
        if (pose) r.ball.position.set(Math.cos(pose.a) * pose.r, pose.y, -Math.sin(pose.a) * pose.r);
        r.wheel.rotation.y = (r.wheel.rotation.y + (r.phase === "spinning" ? rouletteWheelSpeed(rem) : RL_IDLE) * dt) % (Math.PI * 2);
        if (label !== r.shownLabel) {
          r.shownLabel = label;
          const fresh = signTex(label, r.phase === "result" ? "#7dff5c" : "#fff35c", 512, 128, 56);
          (r.label.material as SpriteMaterial).map?.dispose();
          (r.label.material as SpriteMaterial).map = fresh;
          (r.label.material as SpriteMaterial).needsUpdate = true;
        }
      }
      for (const cards of tableCards.values()) for (const c of cards) {
        const k = Math.min(1, (t - c.t0) / 0.35);
        if (k <= 1) {
          const e = 1 - (1 - k) * (1 - k);
          c.mesh.position.lerpVectors(c.from, c.to, e);
          c.mesh.position.y += Math.sin(e * Math.PI) * 0.25;
          c.mesh.rotation.y = (1 - e) * 2;
        }
      }
    },
    highlight(id) {
      if (highlighted) highlighted.visible = false;
      highlighted = id ? highlightRings.get(id) ?? null : null;
      if (highlighted) {
        highlighted.userData.r ??= highlighted.scale.x;
        highlighted.visible = true;
      }
    },
    setRoulette(tableId, phase, result, deadline, serverNow) {
      const r = roulettes.get(tableId);
      if (!r) return;
      // Idempotent: just records the server state; update() derives every pose from it.
      r.phase = phase; r.result = result; r.deadline = deadline;
      const off = serverNow - now * 1000;
      if (clockOffset === null || Math.abs(off - clockOffset) > 250) clockOffset = off;
      else clockOffset += (off - clockOffset) * 0.05;
    },
    setBlackjackCards(tableId, seats, dealer) {
      const t = TABLES.find((x) => x.id === tableId);
      if (!t) return;
      const old = tableCards.get(tableId) ?? [];
      const next: CardSprite[] = [];
      const want: { seat: number; j: number; n: number; card: number }[] = [];
      seats.forEach((hand, si) => hand.forEach((card, j) => want.push({ seat: si, j, n: hand.length, card })));
      dealer.forEach((card, j) => want.push({ seat: -1, j, n: dealer.length, card }));
      // reuse old cards by (seat, j) key
      const oldByKey = new Map<string, CardSprite>();
      old.forEach((c) => oldByKey.set(c.mesh.userData.key as string, c));
      const shoe = new Vector3(t.x + 0.9, TABLE_H + 0.2, t.z - 1.1);
      let newest = -1;
      for (const w of want) {
        const key = `${w.seat}:${w.j}`;
        const to = cardSpot(t, w.seat, w.j, w.n);
        let c = oldByKey.get(key);
        if (c) {
          oldByKey.delete(key);
          if (c.card !== w.card) { setCardUV(c.mesh.geometry, w.card); c.card = w.card; }
          if (!c.to.equals(to)) { c.from.copy(c.mesh.position); c.to.copy(to); c.t0 = now; }
        } else {
          const mesh = new Mesh(cardGeometry(w.card), cardMat);
          mesh.userData.key = key;
          mesh.position.copy(shoe);
          mesh.castShadow = false;
          root.add(mesh);
          c = { mesh, card: w.card, from: shoe.clone(), to, t0: now + next.length * 0.0 };
          if (w.seat >= 0) newest = w.seat;
        }
        next.push(c);
      }
      for (const c of oldByKey.values()) { root.remove(c.mesh); c.mesh.geometry.dispose(); }
      tableCards.set(tableId, next);
      const d = dealers.find((x) => x.table.id === tableId);
      if (d && newest >= 0 && newest < t.seats.length) d.lookAt = newest;
    },
    dealerSay(tableId, text) {
      const d = dealers.find((x) => x.table.id === tableId);
      if (!d) return;
      d.bubbleTex = bubbleTex(text, d.bubbleTex ?? undefined);
      const m = d.bubble.material as SpriteMaterial;
      if (m.map !== d.bubbleTex) { m.map = d.bubbleTex; m.needsUpdate = true; }
      d.bubble.visible = true;
      d.bubbleUntil = now + 2.5;
    },
  };
}

/** Per-table dealer looks, so every table has its own regular. */
const DEALER_LOOKS: Record<string, { body: number; skin: number; hat: "visor" | "tophat" | "fez" | "beehive" | "bowler"; tache: "handlebar" | "pencil" | "bushy" | "none" | "curly"; extra?: "monocle" | "shades" | "bow" | "lipstick" }> = {
  "bj-1": { body: P.red, skin: P.skin, hat: "visor", tache: "handlebar" },
  "bj-2": { body: 0x5b2a86, skin: 0xe8a878, hat: "tophat", tache: "pencil", extra: "monocle" },
  "bj-3": { body: 0x1a7a70, skin: 0xc98a5a, hat: "fez", tache: "bushy" },
  "roulette-1": { body: 0xff4fa3, skin: 0xf5c8a0, hat: "beehive", tache: "none", extra: "lipstick" },
  "roulette-2": { body: 0xd9a21a, skin: 0x9a6440, hat: "bowler", tache: "curly", extra: "shades" },
};

/** Big-headed suspicious dealer: one vertex-coloured mesh, faces +Z. Looks are keyed by table id. */
function buildDealer(mat: Material, id = "bj-1"): Mesh {
  const L = DEALER_LOOKS[id] ?? DEALER_LOOKS["bj-1"];
  const b = new Batch();
  b.add(G.cap, mat, L.body, 0, 1.0, 0, 0, 0, 0, 1.1, 0.9, 0.9);          // vest body
  b.add(G.box, mat, P.white, 0, 1.25, 0.42, 0, 0, 0, 0.3, 0.5, 0.05);     // shirt
  if (L.extra === "bow") b.add(G.box, mat, P.black, 0, 1.45, 0.46, 0, 0, 0, 0.25, 0.1, 0.05);
  else b.add(G.box, mat, id === "bj-3" ? P.gold : P.black, 0, 1.45, 0.46, 0, 0, 0, 0.25, 0.1, 0.05); // bow tie
  b.add(G.sph, mat, L.skin, 0, 2.15, 0, 0, 0, 0, 0.62, 0.6, 0.58);        // big head
  b.add(G.sph, mat, L.skin, 0, 2.08, 0.58, 0, 0, 0, 0.13, 0.13, 0.13);    // nose
  if (L.extra === "shades") {
    for (const x of [-0.2, 0.2]) b.add(G.box, mat, P.black, x, 2.3, 0.53, 0, 0, 0, 0.26, 0.13, 0.05);
    b.add(G.box, mat, P.black, 0, 2.32, 0.55, 0, 0, 0, 0.2, 0.03, 0.03);
  } else {
    b.add(G.sph, mat, P.white, -0.2, 2.3, 0.5, 0, 0, 0, 0.12, 0.08, 0.06);  // squinty eyes
    b.add(G.sph, mat, P.white, 0.2, 2.3, 0.5, 0, 0, 0, 0.12, 0.08, 0.06);
    b.add(G.sph, mat, P.black, -0.18, 2.3, 0.55, 0, 0, 0, 0.05, 0.05, 0.03);
    b.add(G.sph, mat, P.black, 0.22, 2.3, 0.55, 0, 0, 0, 0.05, 0.05, 0.03);
  }
  if (L.extra === "monocle") { b.add(G.torus, mat, P.gold, 0.21, 2.3, 0.56, 0, 0, 0, 0.12, 0.12, 0.6); b.add(G.cyl8, mat, P.gold, 0.3, 2.05, 0.55, 0, 0, 0.2, 0.01, 0.45, 0.01); }
  if (L.extra === "lipstick") b.add(G.sph, mat, P.red, 0, 1.92, 0.52, 0, 0, 0, 0.14, 0.06, 0.06);
  const hair = id === "roulette-2" ? 0x2a1a10 : P.black;
  if (L.tache === "handlebar") {
    b.add(G.cap, mat, hair, -0.2, 1.93, 0.56, 0, 0, Math.PI / 2 + 0.3, 0.13, 0.22, 0.13);
    b.add(G.cap, mat, hair, 0.2, 1.93, 0.56, 0, 0, Math.PI / 2 - 0.3, 0.13, 0.22, 0.13);
  } else if (L.tache === "pencil") {
    b.add(G.box, mat, hair, 0, 1.96, 0.57, 0, 0, 0, 0.36, 0.03, 0.04);
  } else if (L.tache === "bushy") {
    b.add(G.sph, mat, 0x3a2414, 0, 1.94, 0.55, 0, 0, 0, 0.34, 0.12, 0.12);
    b.add(G.sph, mat, 0x3a2414, 0, 2.45, 0.48, 0, 0, 0, 0.36, 0.06, 0.06); // monobrow
  } else if (L.tache === "curly") {
    for (const s of [-1, 1]) {
      b.add(G.cap, mat, hair, s * 0.15, 1.94, 0.57, 0, 0, Math.PI / 2, 0.08, 0.18, 0.08);
      b.add(G.torus, mat, hair, s * 0.3, 1.99, 0.55, 0, 0, 0, 0.07, 0.07, 1.6);
    }
  }
  if (L.hat === "visor") {
    b.add(G.cyl, mat, P.teal, 0, 2.55, 0.05, 0, 0, 0, 0.6, 0.12, 0.6);     // visor band
    b.add(G.cyl, mat, P.teal, 0, 2.52, 0.45, 0.25, 0, 0, 0.45, 0.04, 0.4); // brim
  } else if (L.hat === "tophat") {
    b.add(G.cyl, mat, P.black, 0, 2.68, 0, -0.08, 0, 0.06, 0.62, 0.05, 0.62);
    b.add(G.cyl, mat, P.black, 0, 3.05, -0.03, -0.08, 0, 0.06, 0.4, 0.75, 0.4);
    b.add(G.cyl, mat, P.red, 0, 2.78, -0.01, -0.08, 0, 0.06, 0.41, 0.1, 0.41);
  } else if (L.hat === "fez") {
    b.add(G.cyl, mat, 0xb81f2c, 0.05, 2.82, 0, 0, 0, -0.12, 0.3, 0.45, 0.3);
    b.add(G.cyl8, mat, P.black, 0.24, 2.85, 0.05, 0, 0, 0.3, 0.015, 0.4, 0.015);
    b.add(G.sph, mat, P.gold, 0.3, 2.63, 0.06, 0, 0, 0, 0.06, 0.08, 0.06);
  } else if (L.hat === "beehive") {
    b.add(G.sph, mat, 0xe0761a, 0, 2.6, -0.05, 0, 0, 0, 0.62, 0.42, 0.6);
    b.add(G.sph, mat, 0xe0761a, 0, 3.0, -0.08, 0, 0, 0, 0.48, 0.5, 0.48);
    b.add(G.sph, mat, 0xe0761a, 0.03, 3.4, -0.1, 0, 0, 0, 0.32, 0.36, 0.32);
    b.add(G.sph, mat, P.neonPink, 0.3, 3.0, 0.3, 0, 0, 0, 0.14, 0.1, 0.08); // bow
    b.add(G.sph, mat, P.neonPink, 0.1, 3.0, 0.4, 0, 0, 0, 0.14, 0.1, 0.08);
  } else if (L.hat === "bowler") {
    b.add(G.cyl, mat, 0x1f4a2a, 0, 2.66, 0, 0, 0, 0, 0.6, 0.04, 0.6);
    b.add(G.sph, mat, 0x1f4a2a, 0, 2.7, 0, 0, 0, 0, 0.44, 0.34, 0.44);
  }
  b.add(G.cap, mat, L.skin, -0.65, 1.15, 0.2, 0.6, 0, 0.3, 0.2, 0.5, 0.2); // arms
  b.add(G.cap, mat, L.skin, 0.65, 1.15, 0.2, 0.6, 0, -0.3, 0.2, 0.5, 0.2);
  const g = new Group();
  const [mesh] = b.build(g, false);
  g.remove(mesh);
  mesh.matrixAutoUpdate = true;
  return mesh;
}

export { DoubleSide };
