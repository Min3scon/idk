// Uncle Buckle's Definitely-Runs Motors: a glass-front showroom on the DEALERSHIP plot with a spinning
// turntable (drop a car into `showcase`), a waving inflatable tube guy, bunting, price posters, a painted
// parking lot at DEALERSHIP.lot, and Buckle himself in a very loud suit behind his desk.
// Draw calls: static (1) + glass (1) + signs atlas (1) + turntable (1) + Buckle (1) + tube guy (1) + bubble (1 when talking) = 7.
// Layout (and the colliders) come from shared/dealership.ts. Open-topped like the casino so the camera can see in.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DoubleSide, Euler,
  Group, Matrix4, Mesh, MeshBasicMaterial, MeshToonMaterial, Object3D, PlaneGeometry, Quaternion, Scene, SphereGeometry,
  Sprite, SpriteMaterial, SRGBColorSpace, TorusGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { DEALER, dealerToLocal } from "../../shared/dealership";
import { DEALERSHIP } from "../../shared/town";
import { gradientMap, toon } from "./materials";

type Parts = BufferGeometry[];
const _m = new Matrix4(), _q = new Quaternion(), _s = new Vector3(), _p = new Vector3(), _c = new Color();

function add(parts: Parts, geo: BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute("uv");
  _m.compose(_p.set(x, y, z), _q.setFromEuler(new Euler(rx, ry, rz)), _s.set(sx, sy, sz));
  g.applyMatrix4(_m);
  const n = g.getAttribute("position").count, col = new Float32Array(n * 3);
  _c.setHex(color).convertSRGBToLinear();
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  g.setAttribute("color", new BufferAttribute(col, 3));
  parts.push(g);
}
function build(parts: Parts, parent: Object3D): Mesh {
  const m = new Mesh(mergeGeometries(parts), toon(0xffffff, { vertexColors: true }));
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// ---------------------------------------------------------------- signs atlas (one texture, one draw call)
const ATLAS = 1024;
type Rect = [number, number, number, number]; // x, y, w, h in atlas px
const R = {
  name: [0, 0, 1024, 224] as Rect,
  tag: [0, 224, 1024, 96] as Rect,
  posters: [0, 320, 256, 256] as Rect, // 4 across
  plate: [0, 576, 512, 96] as Rect,
  door: [512, 576, 512, 96] as Rect,
  nums: [0, 672, 128, 128] as Rect, // 8 across
  sale: [0, 800, 512, 224] as Rect,
  tube: [512, 800, 512, 224] as Rect,
};
const POSTERS: [string, string, string, string][] = [
  ["WAS $9,999", "NOW $9,998", "#ffc83d", "#1b0f2e"],
  ["0% APR*", "*APR is not a real thing here", "#ff6b8b", "#1b0f2e"],
  ["NO REFUNDS", "no regrets (some regrets)", "#7ef0c8", "#1b0f2e"],
  ["EVERYTHING", "MUST GO (PLEASE)", "#1b0f2e", "#ffc83d"],
];

function drawAtlas(g: CanvasRenderingContext2D) {
  const fit = (text: string, max: number, size: number, font: (s: number) => string) => {
    let s = size;
    g.font = font(s);
    while (g.measureText(text).width > max && s > 10) { s -= 2; g.font = font(s); }
  };
  const disp = (s: number) => `400 ${s}px 'Bowlby One', 'Arial Black', Impact, sans-serif`;
  const body = (s: number) => `900 ${s}px Nunito, 'Trebuchet MS', system-ui, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const panel = (r: Rect, bg: string, line = "#1b0f2e", lw = 10) => {
    g.fillStyle = bg; g.fillRect(r[0], r[1], r[2], r[3]);
    g.strokeStyle = line; g.lineWidth = lw; g.strokeRect(r[0] + lw / 2, r[1] + lw / 2, r[2] - lw, r[3] - lw);
  };
  // big name sign: mustard bulbs on ink
  { const [x, y, w, h] = R.name;
    panel(R.name, "#1b0f2e", "#ffc83d", 12);
    g.fillStyle = "#fff6c9";
    for (let i = 0; i < 26; i++) { const bx = x + 24 + i * ((w - 48) / 25); for (const by of [y + 22, y + h - 22]) { g.beginPath(); g.arc(bx, by, 6, 0, 7); g.fill(); } }
    g.fillStyle = "#ff6b8b"; fit("UNCLE BUCKLE'S", w - 80, 70, disp); g.fillText("UNCLE BUCKLE'S", x + w / 2 + 4, y + 78 + 4);
    g.fillStyle = "#ffc83d"; g.fillText("UNCLE BUCKLE'S", x + w / 2, y + 78);
    g.fillStyle = "#fff1d6"; fit("DEFINITELY-RUNS MOTORS", w - 80, 58, disp); g.fillText("DEFINITELY-RUNS MOTORS", x + w / 2, y + 150); }
  { const [x, y, w, h] = R.tag; panel(R.tag, "#ff6b8b", "#1b0f2e", 8);
    g.fillStyle = "#1b0f2e"; fit("Pre-loved • Pre-dented • Pre-owned by at least one raccoon", w - 60, 40, body);
    g.fillText("Pre-loved • Pre-dented • Pre-owned by at least one raccoon", x + w / 2, y + h / 2 + 2); }
  POSTERS.forEach(([a, b, bg, fg], i) => {
    const r: Rect = [R.posters[0] + i * 256, R.posters[1], 256, 256];
    panel(r, bg, fg === "#1b0f2e" ? "#1b0f2e" : "#ffc83d", 10);
    g.fillStyle = fg; fit(a, 220, 46, disp); g.fillText(a, r[0] + 128, r[1] + 92);
    g.font = body(24);
    const words = b.split(" "); let line = "", ly = r[1] + 160;
    for (const w of words) { const t = line ? line + " " + w : w; if (g.measureText(t).width > 210 && line) { g.fillText(line, r[0] + 128, ly); ly += 30; line = w; } else line = t; }
    g.fillText(line, r[0] + 128, ly);
  });
  { const [x, y, w, h] = R.plate; panel(R.plate, "#ffc83d", "#1b0f2e", 8); g.fillStyle = "#1b0f2e"; fit("BUCKLE • SALES WIZARD", w - 40, 44, disp); g.fillText("BUCKLE • SALES WIZARD", x + w / 2, y + h / 2 + 2); }
  { const [x, y, w, h] = R.door; panel(R.door, "#fff1d6", "#1b0f2e", 6); g.fillStyle = "#1b0f2e"; fit("COME IN, WE'RE DESPERATE", w - 40, 40, disp); g.fillText("COME IN, WE'RE DESPERATE", x + w / 2, y + h / 2 + 2); }
  for (let i = 0; i < 8; i++) {
    const x = R.nums[0] + i * 128, y = R.nums[1];
    g.clearRect(x, y, 128, 128);
    g.fillStyle = "#fff1d6"; g.font = disp(88); g.fillText(String(i + 1), x + 64, y + 70);
  }
  { const [x, y, w, h] = R.sale; panel(R.sale, "#ffc83d", "#1b0f2e", 12);
    g.fillStyle = "#b3123c"; fit("SALE!!!", w - 40, 110, disp); g.fillText("SALE!!!", x + w / 2, y + 90);
    g.fillStyle = "#1b0f2e"; fit("on everything (we think)", w - 40, 36, body); g.fillText("on everything (we think)", x + w / 2, y + 170); }
  { const [x, y, w, h] = R.tube; panel(R.tube, "#7ef0c8", "#1b0f2e", 12);
    g.fillStyle = "#1b0f2e"; fit("HONK IF YOU", w - 40, 64, disp); g.fillText("HONK IF YOU", x + w / 2, y + 74);
    fit("HAVE NO CAR YET", w - 40, 54, disp); g.fillText("HAVE NO CAR YET", x + w / 2, y + 150); }
}

/** A textured quad (from atlas rect `r`) placed in the sign parts list. Faces +Z before rotation. */
function quad(parts: Parts, r: Rect, w: number, h: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  const g = new PlaneGeometry(w, h).toNonIndexed();
  const uv = g.getAttribute("uv") as BufferAttribute;
  const u0 = r[0] / ATLAS, u1 = (r[0] + r[2]) / ATLAS, v0 = 1 - (r[1] + r[3]) / ATLAS, v1 = 1 - r[1] / ATLAS;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
  _m.compose(_p.set(x, y, z), _q.setFromEuler(new Euler(rx, ry, rz)), _s.set(1, 1, 1));
  g.applyMatrix4(_m);
  parts.push(g);
}

// ---------------------------------------------------------------- speech bubble (props.ts look)
function wrapText(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []; let line = "";
  for (const w of text.split(" ")) {
    const t = line ? line + " " + w : w;
    if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
  }
  if (line) out.push(line);
  return out.slice(0, 3);
}
function makeBubble(parent: Object3D) {
  const canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 192;
  const g = canvas.getContext("2d")!;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  sprite.visible = false; sprite.renderOrder = 10; sprite.scale.set(2.6, 2.6 * 192 / 512, 1);
  parent.add(sprite);
  let until = 0;
  return {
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
      tex.needsUpdate = true; sprite.visible = true; until = now + 4.5;
    },
    tick(now: number, x: number, y: number, z: number) {
      if (sprite.visible && now > until) sprite.visible = false;
      if (sprite.visible) sprite.position.set(x, y + Math.sin(now * 6) * 0.04, z);
    },
  };
}

/** Lines Buckle says on his own every so often. */
export const BUCKLE_IDLE = [
  "Every car comes with at least one wheel. Usually four!",
  "That smell? That's the new-car smell. It's a candle.",
  "Mileage? Let's just say it's been places.",
  "I'd buy one myself, but I'm emotionally attached to the bus.",
  "Kick the tyres! Gently. Please. They're load-bearing.",
  "The tube guy is my business partner. He does the waving.",
  "Test drives are free! Repairs are... a conversation.",
  "Go on, it's only the team's money!",
];

export interface Dealership {
  root: Group;
  update(t: number, dt: number): void;
  /** Spins with the turntable: drop a car mesh in here (origin = turntable centre, y = its top). */
  showcase: Group;
  /** Make Buckle say something now (e.g. on a buy / sell). */
  say(text: string): void;
  /** World position of Buckle's head (for prompts / facing). */
  buckle: Vector3;
}

export function createDealership(scene: Scene, quality: "low" | "high"): Dealership {
  const q = quality === "high" ? 16 : 10;
  const box = new BoxGeometry(1, 1, 1), cyl = new CylinderGeometry(1, 1, 1, q), sph = new SphereGeometry(1, q, Math.max(6, (q * 0.6) | 0));
  const cone = new ConeGeometry(1, 1, q), flag = new ConeGeometry(1, 1, 3);
  const { W, D, T, H, door, turntable: tt, desk, sales, tube, pole, coffee } = DEALER;
  const hw = W / 2, hd = D / 2;

  const root = new Group();
  root.name = "dealership";
  root.position.set(DEALER.cx, 0, DEALER.cz);
  root.rotation.y = DEALER.ry;
  scene.add(root);

  // ================================================================ static: floor, walls, desk, lot, bunting
  const p: Parts = [];
  // checkerboard showroom floor (cream / pink), a touch above the ground
  const tiles = Math.max(4, Math.round(W / 1.5)), tilesZ = Math.max(4, Math.round(D / 1.5));
  const tw = (W - 2 * T) / tiles, td = (D - 2 * T) / tilesZ;
  for (let i = 0; i < tiles; i++) for (let j = 0; j < tilesZ; j++) {
    add(p, box, (i + j) % 2 ? 0xfff1d6 : 0xffb3c6, -hw + T + tw * (i + 0.5), 0.03, -hd + T + td * (j + 0.5), 0, 0, 0, tw, 0.06, td);
  }
  // back + side walls (teal with a pink stripe), dado rail
  const wall = 0x2bb3a3, stripe = 0xff6b8b, trim = 0x1b0f2e;
  add(p, box, wall, 0, H / 2, -hd + T / 2, 0, 0, 0, W, H, T);
  add(p, box, wall, -hw + T / 2, H / 2, 0, 0, 0, 0, T, H, D);
  add(p, box, wall, hw - T / 2, H / 2, 0, 0, 0, 0, T, H, D);
  add(p, box, stripe, 0, 1.1, -hd + T + 0.01, 0, 0, 0, W - 2 * T, 0.3, 0.03);
  add(p, box, stripe, -hw + T + 0.01, 1.1, 0, 0, 0, 0, 0.03, 0.3, D - 2 * T);
  add(p, box, stripe, hw - T - 0.01, 1.1, 0, 0, 0, 0, 0.03, 0.3, D - 2 * T);
  for (const [x, z, w, d] of [[0, -hd, W + 0.1, T + 0.1], [-hw, 0, T + 0.1, D + 0.1], [hw, 0, T + 0.1, D + 0.1]] as const) {
    add(p, box, trim, x + (x === 0 ? 0 : x > 0 ? -T / 2 : T / 2), H + 0.06, z === 0 ? 0 : z + T / 2, 0, 0, 0, w, 0.12, d); // wall caps
  }
  // glass front: kick wall + mullions + header; the doorway is open
  const fz = hd - T / 2;
  for (const s of [-1, 1]) {
    const a = door, b = hw, mid = s * (a + b) / 2, len = b - a;
    add(p, box, trim, mid, 0.2, fz, 0, 0, 0, len, 0.4, T);
    const n = Math.max(2, Math.round(len / 1.6));
    for (let i = 0; i <= n; i++) add(p, box, 0xffc83d, s * (a + (len * i) / n), H / 2, fz, 0, 0, 0, 0.14, H, T + 0.04);
  }
  add(p, box, trim, 0, H - 0.2, fz, 0, 0, 0, W, 0.4, T + 0.06); // header over the glass + doorway
  // façade: a tall fascia above the front that holds the name sign, with a zig-zag crown
  const FH = 2.9, fy = H + FH / 2;
  add(p, box, 0xff6b8b, 0, fy, hd - 0.1, 0, 0, 0, W + 0.6, FH, 0.3);
  for (let i = 0; i < Math.round(W / 1.2); i++) add(p, cone, 0xffc83d, -hw + 0.6 + i * 1.2, H + FH + 0.3, hd - 0.1, 0, Math.PI / 4, 0, 0.42, 0.6, 0.42);
  // door canopy (striped awning) over the doorway
  for (let i = 0; i < 6; i++) {
    const x = -door - 0.2 + ((2 * door + 0.4) * (i + 0.5)) / 6;
    add(p, box, i % 2 ? 0xfff1d6 : 0xff6b8b, x, H - 0.55, hd + 0.55, -0.45, 0, 0, (2 * door + 0.4) / 6, 0.06, 1.2);
  }
  // red carpet out the door
  add(p, box, 0xb3123c, 0, 0.035, hd + 1.0, 0, 0, 0, door * 1.4, 0.05, 2.4);
  add(p, box, 0xb3123c, 0, 0.065, hd - 1.2, 0, 0, 0, door * 1.4, 0.05, 2.2);

  // desk (wood with a mustard top), a chair, a little computer, a bowl of "free" mints that's empty
  add(p, box, 0x7a3e1d, desk.x, 0.45, desk.z, 0, 0, 0, desk.w, 0.9, desk.d);
  add(p, box, 0xffc83d, desk.x, 0.93, desk.z, 0, 0, 0, desk.w + 0.1, 0.07, desk.d + 0.1);
  add(p, box, 0x4a230f, desk.x, 0.45, desk.z + desk.d / 2 + 0.005, 0, 0, 0, desk.w - 0.2, 0.7, 0.02);
  add(p, box, 0x3b2a52, desk.x + 0.6, 1.2, desk.z - 0.15, -0.1, 0, 0, 0.55, 0.42, 0.06); // monitor
  add(p, box, 0x5ad1ff, desk.x + 0.6, 1.2, desk.z - 0.115, -0.1, 0, 0, 0.47, 0.34, 0.01);
  add(p, box, 0x3b2a52, desk.x + 0.6, 1.0, desk.z - 0.15, 0, 0, 0, 0.08, 0.14, 0.08);
  add(p, cyl, 0xbfe9ff, desk.x - 0.7, 1.02, desk.z + 0.15, 0, 0, 0, 0.13, 0.12, 0.13);
  add(p, box, 0x3b2a52, sales.x, 0.5, sales.z - 0.05, 0, 0, 0, 0.6, 0.1, 0.6); // chair seat
  add(p, box, 0x3b2a52, sales.x, 0.95, sales.z - 0.33, 0, 0, 0, 0.6, 0.9, 0.08);
  add(p, cyl, 0x1b0f2e, sales.x, 0.25, sales.z - 0.05, 0, 0, 0, 0.05, 0.5, 0.05);
  // coffee machine ("COFFEE?" more like "COFF")
  add(p, box, 0x3b2a52, coffee.x, 0.6, coffee.z, 0, 0, 0, 0.7, 1.2, 0.6);
  add(p, box, 0xd7263d, coffee.x, 1.25, coffee.z, 0, 0, 0, 0.74, 0.12, 0.64);
  add(p, cyl, 0xfff1d6, coffee.x, 0.55, coffee.z + 0.33, 0, 0, 0, 0.07, 0.12, 0.07);
  // potted palm by the door (inside), leaves are stretched cones
  { const px = door + 1.0, pz = hd - T - 0.7;
    add(p, cyl, 0xc0582f, px, 0.3, pz, 0, 0, 0, 0.3, 0.6, 0.3);
    add(p, cyl, 0x7a3e1d, px, 1.1, pz, 0, 0, 0.08, 0.06, 1.2, 0.06);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; add(p, cone, 0x3f9b3a, px + Math.sin(a) * 0.35, 1.7, pz + Math.cos(a) * 0.35, Math.cos(a) * 1.1, 0, -Math.sin(a) * 1.1, 0.12, 0.8, 0.05); } }
  // wall poster frames (the posters themselves are in the atlas mesh)
  const posterX = (i: number) => -hw + T + 1.6 + i * ((W - 2 * T - 3.2) / 3);
  for (let i = 0; i < 4; i++) add(p, box, trim, posterX(i), 2.05, -hd + T + 0.02, 0, 0, 0, 1.3, 1.3, 0.04);

  // parking lot: asphalt pad under every slot, painted outlines, a number each (numbers in the atlas mesh)
  const lot = DEALERSHIP.lot.map((s) => { const l = dealerToLocal(DEALER, s.x, s.z); return { x: l.x, z: l.z, ry: s.ry - DEALER.ry }; });
  const SW = 3.0, SL = 6.2;
  for (const s of lot) {
    const sa = Math.sin(s.ry), ca = Math.cos(s.ry);
    const at = (lx: number, lz: number): [number, number] => [s.x + lx * ca + lz * sa, s.z - lx * sa + lz * ca];
    add(p, box, 0x3a3546, s.x, 0.012, s.z, 0, s.ry, 0, SW + 0.5, 0.024, SL + 0.5);
    for (const sx of [-1, 1]) { const [x, z] = at((sx * SW) / 2, 0); add(p, box, 0xfff1d6, x, 0.03, z, 0, s.ry, 0, 0.12, 0.02, SL); }
    { const [x, z] = at(0, -SL / 2); add(p, box, 0xfff1d6, x, 0.03, z, 0, s.ry, 0, SW + 0.12, 0.02, 0.12); }
    { const [x, z] = at(0, SL / 2 - 0.3); add(p, box, 0xffc83d, x, 0.03, z, 0, s.ry, 0, SW - 0.6, 0.02, 0.16); }
  }

  // bunting: from both front corners of the fascia to the pole, plus one along the façade
  add(p, cyl, 0xfff1d6, pole.x, 2.6, pole.z, 0, 0, 0, 0.08, 5.2, 0.08);
  add(p, sph, 0xffc83d, pole.x, 5.25, pole.z, 0, 0, 0, 0.16);
  add(p, cyl, 0x1b0f2e, pole.x, 0.08, pole.z, 0, 0, 0, 0.3, 0.16, 0.3);
  const flagCols = [0xff6b8b, 0xffc83d, 0x5ad1ff, 0x7ef0c8, 0x9b6bff];
  const bunting = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, sag: number) => {
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(3, Math.round(len / 0.55)), yaw = Math.atan2(bx - ax, bz - az);
    let px = ax, py = ay, pz = az;
    for (let i = 1; i <= n; i++) {
      const f = i / n, x = ax + (bx - ax) * f, z = az + (bz - az) * f, y = ay + (by - ay) * f - Math.sin(f * Math.PI) * sag;
      const sl = Math.hypot(x - px, y - py, z - pz);
      const g = new CylinderGeometry(0.015, 0.015, sl, 4);
      g.rotateX(Math.PI / 2);
      g.lookAt(new Vector3(x - px, y - py, z - pz));
      add(p, g, 0x1b0f2e, (x + px) / 2, (y + py) / 2, (z + pz) / 2);
      const fm = (i - 0.5) / n, fx = ax + (bx - ax) * fm, fz2 = az + (bz - az) * fm, fy2 = ay + (by - ay) * fm - Math.sin(fm * Math.PI) * sag;
      add(p, flag, flagCols[i % flagCols.length], fx, fy2 - 0.17, fz2, Math.PI, yaw + Math.PI / 2, 0, 0.17, 0.34, 0.03);
      px = x; py = y; pz = z;
    }
  };
  const top = H + FH;
  bunting(-hw - 0.3, top, hd, pole.x, 5.1, pole.z, 0.6);
  bunting(hw + 0.3, top, hd, pole.x, 5.1, pole.z, 0.6);
  bunting(-hw, H + 0.05, hd + 0.2, hw, H + 0.05, hd + 0.2, 0.35);

  // tube guy blower box (static part)
  add(p, box, 0x3b2a52, tube.x, 0.35, tube.z, 0, 0, 0, 1.0, 0.7, 1.0);
  add(p, box, 0xffc83d, tube.x, 0.72, tube.z, 0, 0, 0, 1.05, 0.06, 1.05);
  add(p, cyl, 0x1b0f2e, tube.x, 0.78, tube.z, 0, 0, 0, 0.36, 0.08, 0.36);
  // A-frame SALE sign out front next to the door
  { const sx = -door - 1.3, sz = hd + 1.4;
    add(p, box, 0x7a3e1d, sx, 0.6, sz - 0.18, 0.18, 0, 0, 1.15, 1.2, 0.05);
    add(p, box, 0x7a3e1d, sx, 0.6, sz + 0.18, -0.18, 0, 0, 1.15, 1.2, 0.05); }
  build(p, root);

  // ================================================================ glass panes (one transparent mesh)
  {
    const gp: Parts = [];
    for (const s of [-1, 1]) { const a = door, b = hw; add(gp, box, 0x9fe6ff, (s * (a + b)) / 2, (0.4 + H - 0.4) / 2, hd - T / 2, 0, 0, 0, b - a, H - 0.8, 0.05); }
    const gm = new MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: gradientMap(), transparent: true, opacity: 0.28, depthWrite: false, side: DoubleSide });
    const glass = new Mesh(mergeGeometries(gp), gm);
    glass.renderOrder = 2;
    root.add(glass);
  }

  // ================================================================ signs (atlas, one draw call)
  {
    const canvas = document.createElement("canvas"); canvas.width = ATLAS; canvas.height = ATLAS;
    const g = canvas.getContext("2d")!;
    drawAtlas(g);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    const redraw = () => { g.clearRect(0, 0, ATLAS, ATLAS); drawAtlas(g); tex.needsUpdate = true; };
    document.fonts?.ready.then(redraw).catch(() => {});
    const sp: Parts = [];
    const nameW = Math.min(W - 0.4, 9.5);
    quad(sp, R.name, nameW, nameW * (224 / 1024), 0, H + FH - 0.15 - nameW * (112 / 1024), hd + 0.06);
    quad(sp, R.tag, nameW * 0.8, nameW * 0.8 * (96 / 1024), 0, H + 0.48, hd + 0.06);
    for (let i = 0; i < 4; i++) quad(sp, [R.posters[0] + i * 256, R.posters[1], 256, 256], 1.2, 1.2, posterX(i), 2.05, -hd + T + 0.05);
    quad(sp, R.plate, 1.3, 1.3 * (96 / 512), desk.x, 0.62, desk.z + desk.d / 2 + 0.02);
    quad(sp, R.door, 2 * door * 0.9, 2 * door * 0.9 * (96 / 512), 0, H - 0.2, hd + 0.04);
    { const sx = -door - 1.3, sz = hd + 1.4;
      quad(sp, R.sale, 1.0, 1.0 * (224 / 512), sx, 0.7, sz + 0.24, -0.18);
      quad(sp, R.sale, 1.0, 1.0 * (224 / 512), sx, 0.7, sz - 0.24, 0.18, Math.PI); }
    lot.forEach((s, i) => {
      const n = i % 8, sa = Math.sin(s.ry), ca = Math.cos(s.ry), lz = SL / 2 - 1.1;
      quad(sp, [R.nums[0] + n * 128, R.nums[1], 128, 128], 1.1, 1.1, s.x + lz * sa, 0.045, s.z + lz * ca, -Math.PI / 2, 0, s.ry);
    });
    // a little "HONK IF..." card on the tube guy's blower, facing out
    quad(sp, R.tube, 0.95, 0.95 * (224 / 512), tube.x, 0.36, tube.z + 0.51);
    const signs = new Mesh(mergeGeometries(sp), new MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true, alphaTest: 0.05 }));
    root.add(signs);
  }

  // ================================================================ turntable (spins; showcase rides on it)
  const turn = new Group();
  turn.position.set(tt.x, 0, tt.z);
  root.add(turn);
  {
    const tp: Parts = [];
    const r = tt.r;
    add(tp, cyl, 0x1b0f2e, 0, 0.1, 0, 0, 0, 0, r + 0.08, 0.2, r + 0.08);
    const seg = 12;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const wedge = new CylinderGeometry(r, r, 0.06, 3, 1, false, a, (Math.PI * 2) / seg);
      add(tp, wedge, i % 2 ? 0xffc83d : 0xfff1d6, 0, 0.23, 0);
    }
    add(tp, new TorusGeometry(r, 0.06, 6, q * 3), 0xff6b8b, 0, 0.24, 0, Math.PI / 2);
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; add(tp, sph, i % 2 ? 0xfff6c9 : 0xff6b8b, Math.sin(a) * (r + 0.02), 0.14, Math.cos(a) * (r + 0.02), 0, 0, 0, 0.06); }
    build(tp, turn);
  }
  const showcase = new Group();
  showcase.name = "showcase";
  showcase.position.y = 0.26;
  turn.add(showcase);

  // ================================================================ Buckle, the salesperson (bobs, one mesh)
  const buckleG = new Group();
  buckleG.position.set(sales.x, 0, sales.z);
  root.add(buckleG);
  {
    const b: Parts = [];
    const skin = 0xf1b98a, suit = 0x9be22d, check = 0xff3fbf;
    add(b, cyl, 0x9be22d, -0.15, 0.3, 0, 0, 0, 0, 0.11, 0.6, 0.11);
    add(b, cyl, 0x9be22d, 0.15, 0.3, 0, 0, 0, 0, 0.11, 0.6, 0.11);
    add(b, sph, 0xfff1d6, -0.15, 0.04, 0.06, 0, 0, 0, 0.14, 0.08, 0.2); // white loafers
    add(b, sph, 0xfff1d6, 0.15, 0.04, 0.06, 0, 0, 0, 0.14, 0.08, 0.2);
    add(b, sph, suit, 0, 0.98, 0, 0, 0, 0, 0.42, 0.44, 0.34); // jacket (a bit tubby)
    // loud plaid: magenta bands across the jacket
    for (const y of [0.78, 0.98, 1.18]) add(b, cyl, check, 0, y, 0, 0, 0, 0, 0.4 * Math.sqrt(1 - ((y - 0.98) / 0.44) ** 2) + 0.012, 0.05, 0.33 * Math.sqrt(1 - ((y - 0.98) / 0.44) ** 2) + 0.012);
    for (const x of [-0.2, 0, 0.2]) add(b, box, check, x, 0.98, 0.25 - Math.abs(x) * 0.25, 0, x * 1.2, 0, 0.04, 0.6, 0.12);
    add(b, box, 0xfff1d6, 0, 1.2, 0.3, 0.2, 0, 0, 0.2, 0.22, 0.03); // shirt V
    add(b, cone, 0xffc83d, 0, 1.05, 0.33, Math.PI, 0, 0, 0.07, 0.4, 0.03); // giant tie
    add(b, new TorusGeometry(0.17, 0.02, 4, 12), 0xffd23f, 0, 1.25, 0.12, Math.PI / 2 - 0.3, 0, 0); // gold chain
    add(b, sph, 0xff6b8b, -0.26, 1.22, 0.22, 0, 0, 0, 0.06); // carnation
    // arms (spread in a "have I got a deal for you" pose)
    add(b, cyl, suit, -0.48, 1.05, 0.1, 0.3, 0, 0.9, 0.09, 0.55, 0.09);
    add(b, cyl, suit, 0.48, 1.05, 0.1, 0.3, 0, -0.9, 0.09, 0.55, 0.09);
    add(b, sph, skin, -0.72, 1.25, 0.2, 0, 0, 0, 0.1);
    add(b, sph, skin, 0.72, 1.25, 0.2, 0, 0, 0, 0.1);
    // head: big, shiny, slick hair, sunglasses on top, mustache, huge grin
    add(b, sph, skin, 0, 1.74, 0, 0, 0, 0, 0.46, 0.44, 0.42);
    add(b, sph, skin, 0, 1.68, 0.42, 0, 0, 0, 0.09);
    add(b, sph, 0x2a1240, 0, 1.98, -0.06, 0.2, 0, 0, 0.44, 0.2, 0.4); // slicked hair
    add(b, cone, 0x2a1240, 0, 2.08, 0.22, 1.1, 0, 0, 0.12, 0.35, 0.08); // hair swoop
    add(b, box, 0x1b0f2e, 0, 1.94, 0.3, -0.4, 0, 0, 0.5, 0.07, 0.07); // sunglasses (on his forehead)
    for (const x of [-0.16, 0.16]) {
      add(b, sph, 0xffffff, x, 1.8, 0.36, 0, 0, 0, 0.1);
      add(b, sph, 0x1a1a1a, x, 1.8, 0.45, 0, 0, 0, 0.045);
    }
    add(b, box, 0x2a1240, 0, 1.6, 0.42, 0, 0, 0, 0.32, 0.06, 0.06); // mustache
    add(b, box, 0xffffff, 0, 1.5, 0.4, 0, 0, 0, 0.24, 0.06, 0.04); // grin (all teeth)
    add(b, sph, 0xffd23f, 0.12, 1.5, 0.42, 0, 0, 0, 0.03); // gold tooth
    build(b, buckleG);
  }
  const bubble = makeBubble(root);

  // ================================================================ inflatable tube guy (CPU-bent, one mesh)
  const tubeRoot = new Group();
  tubeRoot.position.set(tube.x, 0.8, tube.z);
  root.add(tubeRoot);
  const TH = 5.2;
  const tubeMesh = (() => {
    const tp: Parts = [];
    const body = new CylinderGeometry(0.34, 0.4, TH, q, 14, false);
    add(tp, body, 0xff6b00, 0, TH / 2, 0);
    // stripes (as slightly fatter rings)
    for (const y of [1.2, 2.4]) add(tp, new CylinderGeometry(0.37, 0.39, 0.22, q), 0xffc83d, 0, y, 0);
    // head: a lumpy top, hair tuft, eyes, mouth
    add(tp, sph, 0xff6b00, 0, TH, 0, 0, 0, 0, 0.36, 0.3, 0.36);
    for (let i = 0; i < 5; i++) add(tp, cone, 0x1b0f2e, (i - 2) * 0.09, TH + 0.32, 0, 0, 0, (i - 2) * 0.35, 0.06, 0.32, 0.06);
    for (const x of [-0.13, 0.13]) { add(tp, sph, 0xffffff, x, TH - 0.35, 0.3, 0, 0, 0, 0.11); add(tp, sph, 0x1a1a1a, x, TH - 0.35, 0.4, 0, 0, 0, 0.05); }
    add(tp, sph, 0x1b0f2e, 0, TH - 0.65, 0.32, 0, 0, 0, 0.16, 0.12, 0.06);
    // arms: horizontal tubes out from the shoulders
    const arm = new CylinderGeometry(0.11, 0.13, 1.5, Math.max(6, q - 4), 8);
    add(tp, arm, 0xff6b00, -0.95, TH - 1.1, 0, 0, 0, Math.PI / 2);
    add(tp, arm, 0xff6b00, 0.95, TH - 1.1, 0, 0, 0, -Math.PI / 2);
    const geo = mergeGeometries(tp);
    const m = new Mesh(geo, toon(0xffffff, { vertexColors: true }));
    m.castShadow = true;
    tubeRoot.add(m);
    return m;
  })();
  const tpos = tubeMesh.geometry.getAttribute("position") as BufferAttribute;
  const tbase = Float32Array.from(tpos.array as Float32Array);
  const SH = TH - 1.1; // shoulder height
  // The flailing is CPU vertex work (~2 ms a frame), so do it only while he's drawn: every frame up close, 15 Hz far off.
  // One sphere that holds every pose (sway, flap, fold) replaces a per-frame computeBoundingSphere.
  tubeMesh.geometry.computeBoundingSphere();
  tubeMesh.geometry.boundingSphere!.radius += 2;
  let tubeSeen = -1, tubeFrame = 0; // camera distance when last drawn, -1 = not drawn since the last update
  tubeMesh.onBeforeRender = (_r, _s, cam) => {
    const e = tubeMesh.matrixWorld.elements;
    tubeSeen = Math.hypot(cam.position.x - e[12], cam.position.z - e[14]);
  };

  // ================================================================ animation
  const buckleWorld = new Vector3();
  const lineOrder = [...BUCKLE_IDLE].sort(() => Math.random() - 0.5);
  let now = 0, nextLine = 3 + Math.random() * 3, lineIdx = 0, hop = 0;
  let flop = 0, nextFlop = 6 + Math.random() * 6;
  const say = (text: string) => { bubble.show(text, now); hop = 0.6; nextLine = now + 12 + Math.random() * 8; };

  return {
    root,
    showcase,
    buckle: buckleWorld,
    say,
    update(t: number, dt: number) {
      now = t;
      turn.rotation.y += dt * 0.45;
      // Buckle: bob, sway, little hop when he talks
      hop = Math.max(0, hop - dt);
      const hopY = hop > 0 ? Math.abs(Math.sin(hop * Math.PI * 3)) * 0.12 : 0;
      buckleG.position.y = Math.abs(Math.sin(t * 2.4)) * 0.05 + hopY;
      buckleG.rotation.y = Math.sin(t * 0.8) * 0.3;
      buckleG.rotation.z = Math.sin(t * 2.4) * 0.04;
      if (t > nextLine) { say(lineOrder[lineIdx++ % lineOrder.length]); nextLine = t + 14 + Math.random() * 10; }
      bubble.tick(t, sales.x, 3.0, sales.z);
      buckleWorld.set(sales.x, 1.8, sales.z).applyMatrix4(root.matrixWorld);

      // tube guy: wobble, flail, and every so often collapse and re-inflate
      if (t > nextFlop) { flop = 1; nextFlop = t + 7 + Math.random() * 8; }
      flop = Math.max(0, flop - dt * 0.55);
      const seen = tubeSeen;
      tubeSeen = -1;
      if (seen < 0 || (seen > 60 && ++tubeFrame % 4 !== 0)) return;
      const droop = flop > 0 ? Math.sin(flop * Math.PI) * 0.85 : 0; // 0 standing .. 0.85 folded over
      const arr = tpos.array as Float32Array;
      for (let i = 0; i < arr.length; i += 3) {
        let x = tbase[i], y = tbase[i + 1], z = tbase[i + 2];
        if (Math.abs(x) > 0.36 && y > SH - 0.3 && y < SH + 0.3) {
          // arm: flap around the shoulder pivot (sx * 0.36, SH)
          const sx = Math.sign(x), a = Math.sin(t * 7 + sx * 1.3) * 0.8 + Math.sin(t * 3.1) * 0.3 - droop * 1.2;
          const th = sx * a, c = Math.cos(th), s = Math.sin(th), dx = x - sx * 0.36, dy = y - SH;
          x = sx * 0.36 + dx * c - dy * s;
          y = SH + dx * s + dy * c;
        }
        const h = Math.min(1, Math.max(0, y / TH));
        const bend = h * h;
        const sway = (Math.sin(t * 2.7 + y * 0.9) * 0.55 + Math.sin(t * 4.3 + y * 1.7) * 0.2) * bend;
        const swayZ = Math.sin(t * 2.1 + y * 0.7 + 1) * 0.35 * bend;
        // fold over: rotate the upper part forward around a hinge at ~40% height
        if (droop > 0 && y > TH * 0.4) {
          const hy = TH * 0.4, ang = droop * 1.9 * Math.min(1, (y - hy) / (TH * 0.3));
          const ry2 = y - hy, c = Math.cos(ang), s = Math.sin(ang);
          y = hy + ry2 * c - z * s * 0.2;
          z = z + ry2 * s;
        }
        arr[i] = x + sway;
        arr[i + 1] = y;
        arr[i + 2] = z + swayZ;
      }
      tpos.needsUpdate = true;
      tubeMesh.geometry.computeVertexNormals();
    },
  };
}
