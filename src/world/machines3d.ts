// Quick-game machines: slots, prize wheel, coin flip, high-low, dice, plonko, rocket cashout, shell shuffle. Built from chunky toon primitives.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, CircleGeometry, ConeGeometry, CylinderGeometry, Group, InstancedMesh,
  Material, Matrix4, Mesh, MeshBasicMaterial, MeshToonMaterial, Object3D, PlaneGeometry, Scene, SphereGeometry, SRGBColorSpace, TorusGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TABLES } from "../../shared/layout";
import { CUPS_SWAPS, PLINKO_ROWS, PLINKO_SLOTS, WHEEL_SEGMENTS, type MachineDetail, type MachineTable } from "../../shared/protocol";
import { ANIM_MS, crashFlightMs, crashShown } from "../../shared/tables/machines";
import { glow, PALETTE, toon } from "./materials";

export interface Machines3D {
  root: Group;
  update(t: number, dt: number, serverNow: number): void;
  apply(table: MachineTable, serverNow: number): void;
}

const DUR: Record<MachineDetail["game"], number> = ANIM_MS;
const TAU = Math.PI * 2;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (p: number) => 1 - Math.pow(1 - p, 3);
const easeOutBack = (p: number) => { const c = 1.4; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function mesh(geo: BufferGeometry, mat: Material | Material[], x = 0, y = 0, z = 0, parent?: Object3D): Mesh {
  const m = new Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  if (parent) parent.add(m);
  return m;
}

// ---------- slot symbol icons (drawn, so no emoji font needed) ----------
function drawSymbol(g: CanvasRenderingContext2D, i: number, s: number) {
  // drawn centred at 0,0 in a box of size s
  const r = s * 0.32;
  g.lineWidth = s * 0.06; g.strokeStyle = "#222"; g.lineJoin = "round";
  const circle = (x: number, y: number, rr: number, fill: string) => { g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fillStyle = fill; g.fill(); g.stroke(); };
  switch (i) {
    case 0: // cherries
      g.beginPath(); g.moveTo(-r * 0.5, r * 0.2); g.quadraticCurveTo(0, -r * 1.2, r * 0.6, -r); g.moveTo(r * 0.5, r * 0.2); g.lineTo(r * 0.6, -r); g.strokeStyle = "#2a7a1a"; g.stroke();
      g.strokeStyle = "#222"; circle(-r * 0.5, r * 0.45, r * 0.5, "#e8202f"); circle(r * 0.5, r * 0.45, r * 0.5, "#e8202f"); break;
    case 1: // lemon
      g.beginPath(); g.ellipse(0, 0, r * 1.1, r * 0.75, -0.3, 0, TAU); g.fillStyle = "#ffe030"; g.fill(); g.stroke(); break;
    case 2: // bell
      g.beginPath(); g.moveTo(-r, r * 0.6); g.quadraticCurveTo(-r * 0.8, -r * 1.1, 0, -r); g.quadraticCurveTo(r * 0.8, -r * 1.1, r, r * 0.6); g.closePath();
      g.fillStyle = "#ffb820"; g.fill(); g.stroke(); circle(0, r * 0.75, r * 0.25, "#c77800"); break;
    case 3: // clover
      for (let k = 0; k < 4; k++) circle(Math.cos(k * TAU / 4) * r * 0.5, Math.sin(k * TAU / 4) * r * 0.5 - r * 0.1, r * 0.45, "#2ecc40"); break;
    case 4: { // star
      g.beginPath();
      for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5; const rr = k % 2 ? r * 0.45 : r * 1.05; g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      g.closePath(); g.fillStyle = "#ffd700"; g.fill(); g.stroke(); break;
    }
    case 5: // diamond
      g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.9, -r * 0.2); g.lineTo(0, r * 1.05); g.lineTo(-r * 0.9, -r * 0.2); g.closePath(); g.fillStyle = "#40e0ff"; g.fill(); g.stroke(); break;
    default: // 7
      g.font = `900 ${s * 0.8}px Impact, Arial Black, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillStyle = "#e8202f"; g.strokeStyle = "#222"; g.lineWidth = s * 0.05; g.strokeText("7", 0, s * 0.03); g.fillText("7", 0, s * 0.03);
  }
}

let reelTex: CanvasTexture | null = null;
function reelTexture(): CanvasTexture {
  if (reelTex) return reelTex;
  const S = 128;
  reelTex = tex(S * 7, S, (g) => {
    g.fillStyle = "#fffaf0"; g.fillRect(0, 0, S * 7, S);
    for (let i = 0; i < 7; i++) {
      g.strokeStyle = "#ddd"; g.lineWidth = 3; g.strokeRect(i * S, 0, S, S);
      g.save(); g.translate(i * S + S / 2, S / 2); g.rotate(Math.PI / 2); drawSymbol(g, i, S); g.restore();
    }
  });
  return reelTex;
}

const cardTex = new Map<number, CanvasTexture>();
function cardTexture(card: number): CanvasTexture {
  let t = cardTex.get(card);
  if (t) return t;
  const rank = card <= 0 ? "?" : "A,2,3,4,5,6,7,8,9,10,J,Q,K".split(",")[(card - 1) % 13];
  const suit = "♠♥♦♣"[card % 4];
  const red = card % 4 === 1 || card % 4 === 2;
  t = tex(256, 360, (g) => {
    g.fillStyle = "#fffdf5"; g.fillRect(0, 0, 256, 360);
    g.strokeStyle = "#e8202f"; g.lineWidth = 10; g.strokeRect(10, 10, 236, 340);
    g.fillStyle = red ? "#d7263d" : "#1a1a1a"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "900 150px Arial Black, Impact, sans-serif"; g.fillText(rank, 128, 150);
    g.font = "100px serif"; g.fillText(suit, 128, 280);
    g.font = "900 44px Arial Black, sans-serif"; g.fillText(rank, 40, 44);
  });
  cardTex.set(card, t);
  return t;
}

function pipTexture(n: number): CanvasTexture {
  return tex(128, 128, (g) => {
    g.fillStyle = "#fffdf5"; g.fillRect(0, 0, 128, 128);
    g.fillStyle = n === 1 ? "#e8202f" : "#1a1a1a";
    const P: Record<number, [number, number][]> = {
      1: [[64, 64]], 2: [[34, 34], [94, 94]], 3: [[30, 30], [64, 64], [98, 98]], 4: [[34, 34], [94, 34], [34, 94], [94, 94]],
      5: [[30, 30], [98, 30], [64, 64], [30, 98], [98, 98]], 6: [[34, 28], [94, 28], [34, 64], [94, 64], [34, 100], [94, 100]],
    };
    for (const [x, y] of P[n]) { g.beginPath(); g.arc(x, y, n === 1 ? 22 : 13, 0, TAU); g.fill(); }
  });
}

/** Box materials with the label only on the +Z face. */
function labelMats(text: string, bg: string, fg: string, side: number): Material[] {
  const s = toon(side), f = glow(0xffffff, { map: labelTex(text, bg, fg) });
  return [s, s, s, s, f, s];
}

const labelCache = new Map<string, CanvasTexture>();
function labelTex(text: string, bg: string, fg: string, w = 512, h = 128): CanvasTexture {
  const key = `${text}|${bg}|${fg}|${w}|${h}`;
  let t = labelCache.get(key);
  if (!t) { t = drawLabel(text, bg, fg, w, h); labelCache.set(key, t); }
  return t;
}
function drawLabel(text: string, bg: string, fg: string, w: number, h: number): CanvasTexture {
  return tex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.font = `900 ${h * 0.62}px Arial Black, Impact, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = h * 0.08; g.strokeStyle = "#2a1240"; g.strokeText(text, w / 2, h / 2 + 4); g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + 4);
  });
}

// ---------- merge helpers ----------
const _col = new Color();
/** Clone geo (or a vertex range of it), bake a transform, keep position/normal(/uv), add a flat vertex colour. */
function bake(src: BufferGeometry, m: Matrix4, color: Color | null, keepUv: boolean, range?: { start: number; count: number }): BufferGeometry {
  let geo = src.index ? src.toNonIndexed() : src.clone();
  if (range) {
    const g2 = new BufferGeometry();
    for (const name of ["position", "normal", "uv"]) {
      const a = geo.getAttribute(name) as BufferAttribute | undefined;
      if (!a) continue;
      g2.setAttribute(name, new BufferAttribute((a.array as Float32Array).slice(range.start * a.itemSize, (range.start + range.count) * a.itemSize), a.itemSize));
    }
    geo = g2;
  }
  for (const name of Object.keys(geo.attributes)) if (name !== "position" && name !== "normal" && !(keepUv && name === "uv")) geo.deleteAttribute(name);
  geo.clearGroups();
  geo.applyMatrix4(m);
  if (color) {
    const n = geo.getAttribute("position").count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = color.r; arr[i * 3 + 1] = color.g; arr[i * 3 + 2] = color.b; }
    geo.setAttribute("color", new BufferAttribute(arr, 3));
  }
  return geo;
}

/** Sort a mesh's geometry (per material group) into merge buckets. Returns false if any part can't be merged. */
function routeMesh(mesh: Mesh, m: Matrix4, toonParts: BufferGeometry[], glowParts: BufferGeometry[],
  atlasParts: { geo: BufferGeometry; tex: CanvasTexture }[], toonOnly = false): boolean {
  const geo = mesh.geometry, mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const pieces: { mat: Material; range?: { start: number; count: number } }[] = [];
  if (Array.isArray(mesh.material) && geo.groups.length) {
    // ranges refer to index positions; toNonIndexed keeps that ordering so they become vertex ranges
    for (const gr of geo.groups) pieces.push({ mat: mats[gr.materialIndex ?? 0], range: { start: gr.start, count: gr.count } });
  } else pieces.push({ mat: mats[0] });
  const ok = (mat: Material) => {
    if (mat instanceof MeshToonMaterial) return !mat.map && !mat.transparent && !mat.vertexColors && mat.emissive.getHex() === 0;
    if (toonOnly) return false;
    if (mat instanceof MeshBasicMaterial) return mat.map ? mat.map instanceof CanvasTexture && mat.color.getHex() === 0xffffff : !mat.transparent && !mat.vertexColors;
    return false;
  };
  if (!pieces.every((p) => ok(p.mat))) return false;
  for (const p of pieces) {
    const mat = p.mat as MeshToonMaterial | MeshBasicMaterial;
    if (mat instanceof MeshBasicMaterial && mat.map) atlasParts.push({ geo: bake(geo, m, null, true, p.range), tex: mat.map as CanvasTexture });
    else (mat instanceof MeshToonMaterial ? toonParts : glowParts).push(bake(geo, m, _col.copy(mat.color), false, p.range));
  }
  return true;
}

let atlasTexture: CanvasTexture | null = null;
/** Pack every sign canvas into one atlas (shelf packing) and remap the parts' UVs into it. */
function buildAtlas(parts: { geo: BufferGeometry; tex: CanvasTexture }[]): BufferGeometry {
  const W = 1024, PAD = 4;
  const rects = new Map<CanvasTexture, { x: number; y: number; w: number; h: number }>();
  let x = 0, y = 0, rowH = 0;
  for (const { tex: t } of parts) {
    if (rects.has(t)) continue;
    const img = t.image as HTMLCanvasElement, w = img.width, h = img.height;
    if (x + w > W) { x = 0; y += rowH + PAD; rowH = 0; }
    rects.set(t, { x, y, w, h });
    x += w + PAD; rowH = Math.max(rowH, h);
  }
  const H = y + rowH;
  atlasTexture = tex(W, H, (g) => { for (const [t, r] of rects) g.drawImage(t.image as HTMLCanvasElement, r.x, r.y); });
  for (const { geo, tex: t } of parts) {
    const r = rects.get(t)!, uv = geo.getAttribute("uv") as BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (r.x + uv.getX(i) * r.w) / W, 1 - (r.y + (1 - uv.getY(i)) * r.h) / H);
    }
  }
  return mergeGeometries(parts.map((p) => p.geo));
}

const PIP_ORDER = [3, 4, 1, 6, 2, 5]; // box face order +X,-X,+Y,-Y,+Z,-Z
let dieAtlas: CanvasTexture | null = null;
function dieAtlasTexture(): CanvasTexture {
  if (!dieAtlas) dieAtlas = tex(128 * 6, 128, (g) => PIP_ORDER.forEach((n, k) => g.drawImage(pipTexture(n).image as HTMLCanvasElement, k * 128, 0)));
  return dieAtlas;
}
/** Die box with each face's UVs pointed at its tile of the pip atlas (single material). */
function dieAtlasGeometry(box: BufferGeometry): BufferGeometry {
  const geo = box.clone(), uv = geo.getAttribute("uv") as BufferAttribute, idx = geo.index!;
  const done = new Set<number>();
  for (const gr of geo.groups) {
    for (let k = gr.start; k < gr.start + gr.count; k++) {
      const v = idx.getX(k);
      if (done.has(v)) continue; done.add(v);
      uv.setX(v, ((gr.materialIndex ?? 0) + uv.getX(v)) / 6);
    }
  }
  geo.clearGroups();
  return geo;
}

// ---------- per-machine state ----------
interface Anim { at: number; detail: MachineDetail }
interface Machine {
  id: string;
  game: MachineDetail["game"];
  group: Group;
  anim: Anim | null;
  prev: MachineDetail | null;
  card: number;
  /** anim.at whose final pose has been applied (so idle frames can skip instance updates) */
  settledAt: number;
  /** returns false when nothing moved this frame */
  tick(t: number, now: number): boolean | void;
}

/** Rotation (Euler xyz) that puts face value v on top for a die with +Y=1, -Y=6, +Z=2, -Z=5, +X=3, -X=4. */
const DIE_ROT: Record<number, [number, number, number]> = {
  1: [0, 0, 0], 6: [Math.PI, 0, 0], 2: [-Math.PI / 2, 0, 0], 5: [Math.PI / 2, 0, 0], 3: [0, 0, Math.PI / 2], 4: [0, 0, -Math.PI / 2],
};

export function createMachines3D(scene: Scene, quality: "low" | "high"): Machines3D {
  const root = new Group();
  root.name = "machines3d";
  scene.add(root);
  const machines = new Map<string, Machine>();
  // objects that move / change: excluded from the static merge
  const dynamic = new Set<Object3D>();
  // per-machine groups whose toon children get collapsed into one vertex-coloured mesh
  const collapse: Group[] = [];
  // instanced moving parts: proxy objects (hidden) drive the instance matrices
  const inst = { reel: [] as Object3D[], lever: [] as Object3D[], die: [] as Object3D[], cup: [] as Object3D[] };
  const instOwner = new Map<Object3D, Machine>();
  let reelGeoShared: BufferGeometry | null = null, dieGeoShared: BufferGeometry | null = null, cupGeoShared: BufferGeometry | null = null;
  let reelMatShared: Material | null = null;
  // bulbs per machine type, collected in world coords then turned into one InstancedMesh each
  const bulbSpots = new Map<string, { x: number; y: number; z: number }[]>();
  const addBulb = (type: string, g: Group, x: number, y: number, z: number) => {
    const list = bulbSpots.get(type) ?? []; bulbSpots.set(type, list);
    list.push({ x: g.position.x + x, y: g.position.y + y, z: g.position.z + z });
  };

  const seg = quality === "high" ? 24 : 14;
  const gold = toon(PALETTE.gold), purple = toon(PALETTE.purple), deep = toon(PALETTE.deepPurple), red = toon(PALETTE.red);
  const black = toon(PALETTE.black), white = toon(PALETTE.white), teal = toon(PALETTE.teal), felt = toon(PALETTE.felt), wood = toon(PALETTE.wood);
  const pink = toon(PALETTE.pink);

  for (const spot of TABLES) {
    if (spot.kind !== "machine" || !spot.game) continue;
    const g = new Group();
    g.position.set(spot.x, 0, spot.z);
    g.name = spot.id;
    root.add(g);
    const m: Machine = { id: spot.id, game: spot.game, group: g, anim: null, prev: null, card: 7, settledAt: -1, tick: () => {} };
    const dyn = (...o: Object3D[]) => { for (const x of o) dynamic.add(x); };
    machines.set(spot.id, m);

    if (spot.game === "slots") {
      const idx = Number(spot.id.split("-")[1] ?? 1);
      const bodyCol = [PALETTE.red, PALETTE.teal, PALETTE.purple, PALETTE.orange][(idx - 1) % 4];
      const body = toon(bodyCol);
      mesh(new BoxGeometry(1.3, 0.5, 1.0), deep, 0, 0.25, 0, g);              // base
      mesh(new BoxGeometry(1.4, 1.5, 0.95), body, 0, 1.2, -0.02, g);           // cabinet
      mesh(new BoxGeometry(1.5, 0.12, 1.05), gold, 0, 1.98, -0.02, g);         // top trim
      mesh(new BoxGeometry(1.2, 0.18, 0.5), gold, 0, 0.6, 0.6, g);             // button ledge
      mesh(new BoxGeometry(1.14, 0.62, 0.1), black, 0, 1.3, 0.42, g);          // reel window frame
      const marquee = mesh(new BoxGeometry(1.25, 0.42, 0.3), labelMats(["LUCKY 7", "BIG $$$", "CHERRY!", "JACKPOT"][(idx - 1) % 4], "#ff3fbf", "#fff35c", PALETTE.gold), 0, 2.3, 0.05, g);
      marquee.castShadow = false;
      mesh(new BoxGeometry(1.35, 0.08, 0.35), gold, 0, 2.06, 0.05, g);
      for (const bx of [-0.35, 0, 0.35]) mesh(new CylinderGeometry(0.09, 0.09, 0.06, 10).rotateX(Math.PI / 2), [red, teal, toon(PALETTE.yellow)][Math.round(bx / 0.35) + 1], bx, 0.7, 0.8, g);
      // reels
      const reelGeo = new CylinderGeometry(0.42, 0.42, 0.32, 28, 1, true).rotateZ(Math.PI / 2);
      const reelMat = toon(0xffffff, { map: reelTexture(), key: "reel" });
      const reels: Mesh[] = [];
      for (let i = 0; i < 3; i++) {
        const r = mesh(reelGeo, reelMat, (i - 1) * 0.35, 1.3, 0.14, g);
        reels.push(r);
      }
      // lever
      const lever = new Group(); lever.position.set(0.78, 1.15, 0); g.add(lever);
      mesh(new CylinderGeometry(0.12, 0.12, 0.2, 12).rotateZ(Math.PI / 2), gold, 0, 0, 0, lever);
      mesh(new CylinderGeometry(0.04, 0.04, 0.8, 8), toon(0xcccccc), 0.08, 0.4, 0, lever);
      mesh(new SphereGeometry(0.13, 12, 8), red, 0.08, 0.82, 0, lever);
      for (let k = 0; k < 7; k++) addBulb("slots", g, -0.6 + k * 0.2, 2.56, 0.1);
      for (let k = 0; k < 5; k++) { addBulb("slots", g, -0.72, 0.65 + k * 0.28, 0.48); addBulb("slots", g, 0.72, 0.65 + k * 0.28, 0.48); }
      const symAngle = (s: number) => TAU * (s + 0.5) / 7;
      for (let i = 0; i < 3; i++) reels[i].rotation.x = symAngle(i * 2);
      dyn(lever, ...reels);
      reelGeoShared = reelGeo; reelMatShared = reelMat;
      inst.reel.push(...reels); inst.lever.push(lever);
      for (const o of [...reels, lever]) instOwner.set(o, m);
      m.tick = (_t, now) => {
        const a = m.anim;
        if (!a || a.detail.game !== "slots") return false;
        const el = now - a.at;
        if (el > DUR.slots + 500) { if (m.settledAt === a.at) return false; m.settledAt = a.at; }
        const prev = m.prev?.game === "slots" ? m.prev.reels : [0, 2, 4];
        for (let i = 0; i < 3; i++) {
          const stop = DUR.slots * (0.55 + 0.225 * i);
          const p = clamp01(el / stop);
          const from = symAngle(prev[i]);
          let to = symAngle(a.detail.reels[i]);
          while (to <= from) to += TAU;
          to += TAU * (3 + i * 2);
          reels[i].rotation.x = from + (to - from) * easeOutBack(p);
        }
        const lp = clamp01(el / 450);
        lever.rotation.x = Math.sin(lp * Math.PI) * 1.2;
      };
    } else if (spot.game === "wheel") {
      const H = 2.5, R = 1.7;
      mesh(new BoxGeometry(2.6, 0.3, 1.2), deep, 0, 0.15, 0, g);
      mesh(new BoxGeometry(0.3, H, 0.3), purple, -1.1, H / 2 + 0.2, -0.25, g).rotation.z = -0.25;
      mesh(new BoxGeometry(0.3, H, 0.3), purple, 1.1, H / 2 + 0.2, -0.25, g).rotation.z = 0.25;
      mesh(new CylinderGeometry(0.25, 0.25, 0.5, 12).rotateX(Math.PI / 2), gold, 0, H, -0.25, g);
      const wheel = new Group(); wheel.position.set(0, H, 0.05); g.add(wheel);
      const colors = ["#d7263d", "#ffd23f", "#1fb5a8", "#ff8c1a", "#5b2a86", "#ff4fa3"];
      const wt = tex(512, 512, (c) => {
        c.fillStyle = "#2a1240"; c.fillRect(0, 0, 512, 512);
        for (let i = 0; i < 12; i++) {
          const a0 = -Math.PI / 2 + (i - 0.5) * TAU / 12, a1 = a0 + TAU / 12;
          c.beginPath(); c.moveTo(256, 256); c.arc(256, 256, 250, a0, a1); c.closePath();
          c.fillStyle = WHEEL_SEGMENTS[i] === 0 ? "#333" : WHEEL_SEGMENTS[i] >= 10 ? "#ffd700" : colors[i % colors.length]; c.fill();
          c.strokeStyle = "#fff"; c.lineWidth = 5; c.stroke();
          c.save(); c.translate(256, 256); c.rotate(a0 + TAU / 24 + Math.PI / 2);
          const v = WHEEL_SEGMENTS[i]; const label = v === 0 ? "LOSE" : `×${v}`;
          c.font = `900 ${v === 0 ? 30 : 40}px Arial Black, Impact, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
          c.lineWidth = 6; c.strokeStyle = "#2a1240"; c.strokeText(label, 0, -185); c.fillStyle = v >= 10 ? "#d7263d" : "#fff"; c.fillText(label, 0, -185);
          c.restore();
        }
        c.beginPath(); c.arc(256, 256, 50, 0, TAU); c.fillStyle = "#f2c230"; c.fill(); c.strokeStyle = "#2a1240"; c.lineWidth = 6; c.stroke();
        c.font = "900 44px Arial Black"; c.fillStyle = "#d7263d"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("$", 256, 258);
      });
      const face = mesh(new CircleGeometry(R, 48), toon(0xffffff, { map: wt, key: "wheelface" }), 0, 0, 0.13, wheel);
      face.castShadow = false;
      mesh(new CylinderGeometry(R + 0.08, R + 0.08, 0.24, 48).rotateX(Math.PI / 2), gold, 0, 0, 0, wheel);
      mesh(new TorusGeometry(R + 0.08, 0.08, 8, 48), red, 0, 0, 0.13, wheel);
      const pegs: BufferGeometry[] = [];
      for (let i = 0; i < 12; i++) {
        const a = Math.PI / 2 + (i + 0.5) * TAU / 12;
        pegs.push(new CylinderGeometry(0.05, 0.05, 0.22, 8).rotateX(Math.PI / 2).translate(Math.cos(a) * (R - 0.06), Math.sin(a) * (R - 0.06), 0.22));
      }
      mesh(mergeGeometries(pegs), white, 0, 0, 0, wheel);
      // pointer at the top
      const pointer = new Group(); pointer.position.set(0, H + R + 0.2, 0.35); g.add(pointer);
      mesh(new ConeGeometry(0.2, 0.55, 4).rotateZ(Math.PI), red, 0, 0, 0, pointer);
      mesh(new SphereGeometry(0.14, 12, 8), gold, 0, 0.25, 0, pointer);
      mesh(new BoxGeometry(2.4, 0.5, 0.2), labelMats("SPIN-O-RAMA", "#1fb5a8", "#fff35c", PALETTE.gold), 0, 0.6, 0.62, g).castShadow = false;
      for (let k = 0; k < 20; k++) { const a = k * TAU / 20; addBulb("wheel", g, Math.cos(a) * (R + 0.3), H + Math.sin(a) * (R + 0.3), 0.1); }
      const segAngle = (s: number) => s * TAU / 12;
      wheel.rotation.z = 0;
      dyn(wheel, pointer, face); collapse.push(wheel, pointer);
      m.tick = (t, now) => {
        const a = m.anim;
        if (!a || a.detail.game !== "wheel") { if (!a) wheel.rotation.z = Math.sin(t * 0.5) * 0.04; return; }
        const p = clamp01((now - a.at) / DUR.wheel);
        const from = m.prev?.game === "wheel" ? segAngle(m.prev.segment) : 0;
        let to = segAngle(a.detail.segment); while (to <= from) to += TAU; to += TAU * 4;
        wheel.rotation.z = from + (to - from) * (1 - Math.pow(1 - p, 4));
        // pointer flicks as pegs pass
        const sp = (wheel.rotation.z * 12) / TAU;
        pointer.rotation.z = p < 1 ? -Math.max(0, 0.5 - (sp % 1)) * 0.8 * (1 - p) : 0;
      };
    } else if (spot.game === "coinflip") {
      mesh(new CylinderGeometry(0.8, 0.95, 0.3, seg), deep, 0, 0.15, 0, g);
      mesh(new CylinderGeometry(0.45, 0.55, 0.9, seg), purple, 0, 0.75, 0, g);
      mesh(new CylinderGeometry(0.75, 0.6, 0.18, seg), gold, 0, 1.28, 0, g);
      const faceTex = (txt: string, bg: string) => tex(256, 256, (c) => {
        c.fillStyle = bg; c.fillRect(0, 0, 256, 256);
        c.strokeStyle = "#b8860b"; c.lineWidth = 14; c.beginPath(); c.arc(128, 128, 104, 0, TAU); c.stroke();
        c.font = "900 140px Arial Black, Impact"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#8a5a00"; c.fillText(txt, 128, 136);
      });
      const coin = new Group(); coin.position.set(0, 2.2, 0); g.add(coin);
      const coinMats = [toon(0xd4a017), toon(0xffffff, { map: faceTex("H", "#ffd84a"), key: "coinH" }), toon(0xffffff, { map: faceTex("T", "#f2c230"), key: "coinT" })];
      const coinMesh = mesh(new CylinderGeometry(0.75, 0.75, 0.14, 32).rotateX(Math.PI / 2), coinMats, 0, 0, 0, coin);
      coinMesh.rotation.z = 0;
      for (let k = 0; k < 10; k++) { const a = k * TAU / 10; addBulb("coinflip", g, Math.cos(a) * 0.85, 0.32, Math.sin(a) * 0.85); }
      dyn(coin);
      let side = 0; // 0 heads facing +Z, PI tails
      m.tick = (t, now) => {
        const a = m.anim;
        if (!a || a.detail.game !== "coinflip") { coin.position.y = 2.2 + Math.sin(t * 2) * 0.08; coin.rotation.x = side; return; }
        const p = clamp01((now - a.at) / DUR.coinflip);
        const target = a.detail.side === "heads" ? 0 : Math.PI;
        side = target;
        coin.position.y = 2.2 + 4 * 2.6 * p * (1 - p);
        coin.rotation.x = target + (1 - easeOut(p)) * TAU * 7;
      };
    } else if (spot.game === "highlow") {
      mesh(new CylinderGeometry(0.9, 0.9, 0.12, seg), felt, 0, 0.85, 0, g);
      mesh(new TorusGeometry(0.9, 0.06, 6, seg).rotateX(Math.PI / 2), wood, 0, 0.88, 0, g);
      mesh(new CylinderGeometry(0.15, 0.3, 0.85, 10), wood, 0, 0.42, 0, g);
      mesh(new CylinderGeometry(0.5, 0.6, 0.08, 12), toon(PALETTE.darkWood), 0, 0.04, 0, g);
      const cardG = new Group(); cardG.position.set(0, 1.85, -0.3); g.add(cardG);
      const frontMat = toon(0xffffff, { map: cardTexture(7), key: "hlfront" }).clone();
      const front = mesh(new PlaneGeometry(1.0, 1.4), frontMat, 0, 0, 0.01, cardG);
      const backTex = tex(128, 180, (c) => {
        c.fillStyle = "#d7263d"; c.fillRect(0, 0, 128, 180); c.strokeStyle = "#fff"; c.lineWidth = 6; c.strokeRect(8, 8, 112, 164);
        c.fillStyle = "#fff35c"; c.font = "900 60px Arial Black"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("?", 64, 92);
      });
      mesh(new PlaneGeometry(1.0, 1.4), toon(0xffffff, { map: backTex, key: "hlback" }), 0, 0, -0.01, cardG).rotation.y = Math.PI;
      mesh(new BoxGeometry(1.08, 1.48, 0.015), white, 0, 0, 0, cardG);
      mesh(new BoxGeometry(0.12, 0.95, 0.12), gold, 0, 1.4, -0.42, g);
      mesh(new BoxGeometry(1.6, 0.35, 0.12), labelMats("HIGH or LOW?", "#2a1240", "#3ff6ff", PALETTE.gold), 0, 2.85, -0.3, g).castShadow = false;
      for (let k = 0; k < 9; k++) addBulb("highlow", g, -0.85 + k * 0.2125, 3.1, -0.25);
      const setCard = (c: number) => { const tx = cardTexture(c); if (frontMat.map !== tx) { frontMat.map = tx; frontMat.needsUpdate = true; } };
      void front;
      dyn(cardG);
      m.tick = (t, now) => {
        const a = m.anim;
        if (a && a.detail.game === "highlow" && now < a.at + DUR.highlow) {
          const p = clamp01((now - a.at) / DUR.highlow);
          setCard(p < 0.5 ? a.detail.from : a.detail.to);
          cardG.rotation.y = p < 0.5 ? p * 2 * (Math.PI / 2) : -(1 - p) * 2 * (Math.PI / 2);
          cardG.position.y = 1.85 + Math.sin(p * Math.PI) * 0.6;
        } else {
          setCard(m.card);
          cardG.rotation.y = Math.sin(t * 1.3) * 0.12;
          cardG.position.y = 1.85;
        }
      };
    } else if (spot.game === "plinko") {
      // Upright peg board facing +Z. Static parts merged per material.
      const DX = 0.22, DY = 0.22, TOP = 2.75, W = DX * 9 + 0.2;
      const rowY = (i: number) => TOP - i * DY;
      mesh(mergeGeometries([new BoxGeometry(W + 0.3, 0.5, 1.0).translate(0, 0.25, 0), new BoxGeometry(W + 0.3, 0.14, 0.5).translate(0, TOP + 0.35, 0)]), deep, 0, 0, 0, g);
      mesh(mergeGeometries([
        new BoxGeometry(0.14, TOP + 0.2, 0.36).translate(-W / 2 - 0.07, (TOP + 0.2) / 2 + 0.3, 0),
        new BoxGeometry(0.14, TOP + 0.2, 0.36).translate(W / 2 + 0.07, (TOP + 0.2) / 2 + 0.3, 0),
      ]), gold, 0, 0, 0, g);
      mesh(new BoxGeometry(W, TOP - 0.1, 0.08), purple, 0, (TOP - 0.1) / 2 + 0.5, -0.14, g);
      const pegGeos: BufferGeometry[] = [];
      for (let i = 0; i < PLINKO_ROWS; i++) for (let j = 0; j <= i + 2; j++) {
        const x = (j - (i + 2) / 2) * DX;
        if (Math.abs(x) < W / 2 - 0.05) pegGeos.push(new CylinderGeometry(0.035, 0.035, 0.2, 6).rotateX(Math.PI / 2).translate(x, rowY(i) - 0.11, 0));
      }
      const divGeos: BufferGeometry[] = [];
      for (let k = 0; k <= 9; k++) divGeos.push(new BoxGeometry(0.03, 0.3, 0.2).translate((k - 4.5) * DX, rowY(PLINKO_ROWS) + 0.02, 0));
      mesh(mergeGeometries(pegGeos), white, 0, 0, 0, g);
      mesh(mergeGeometries(divGeos), gold, 0, 0, 0, g);
      const slotTex = tex(576, 64, (c) => {
        PLINKO_SLOTS.forEach((v, k) => {
          c.fillStyle = v >= 2 ? "#f2b632" : v < 1 ? "#1b0f2e" : "#fff1d6"; c.fillRect(k * 64, 0, 64, 64);
          c.strokeStyle = "#1b0f2e"; c.lineWidth = 6; c.strokeRect(k * 64 + 3, 3, 58, 58);
          c.font = "900 24px Arial Black, Impact, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
          c.fillStyle = v < 1 ? "#fff1d6" : "#1b0f2e"; c.fillText(`×${v}`, k * 64 + 32, 34);
        });
      });
      mesh(new PlaneGeometry(DX * 9, DX), glow(0xffffff, { map: slotTex }), 0, rowY(PLINKO_ROWS) - 0.24, 0.12, g).castShadow = false;
      mesh(new BoxGeometry(W + 0.3, 0.4, 0.12), labelMats("PLONKO", "#ff3fbf", "#fff35c", PALETTE.gold), 0, TOP + 0.62, 0.05, g).castShadow = false;
      const chip = mesh(new CylinderGeometry(0.09, 0.09, 0.06, 16).rotateX(Math.PI / 2), pink, 0, rowY(0) + 0.22, 0.02, g);
      const slotGlow = mesh(new PlaneGeometry(DX, DX), glow(0xffffff, { opacity: 0.5 }), 0, rowY(PLINKO_ROWS) - 0.24, 0.13, g);
      slotGlow.visible = false;
      dyn(chip, slotGlow);
      for (let k = 0; k < 8; k++) { addBulb("plinko", g, -W / 2 - 0.07, 0.7 + k * 0.32, 0.2); addBulb("plinko", g, W / 2 + 0.07, 0.7 + k * 0.32, 0.2); }
      const xAt = (path: number[], i: number) => (path.slice(0, i).reduce((a, b) => a + b, 0) - i / 2) * DX;
      m.tick = (t, now) => {
        const a = m.anim;
        if (!a || a.detail.game !== "plinko") { chip.position.set(Math.sin(t * 1.5) * 0.05, rowY(0) + 0.22, 0.02); return; }
        const path = a.detail.path, n = path.length;
        const f = clamp01((now - a.at) / (DUR.plinko * 0.85)) * (n + 0.999);
        if (f < 1) { // drop onto the first peg
          chip.position.set(0, rowY(0) + 0.22 - f * f * 0.22, 0.02);
        } else {
          const i = Math.min(n, Math.floor(f) - 1), p = Math.min(1, f - 1 - i);
          const x0 = xAt(path, i), x1 = xAt(path, Math.min(n, i + 1));
          const y0 = rowY(i), y1 = i + 1 >= n ? rowY(n) - 0.12 : rowY(i + 1);
          chip.position.set(x0 + (x1 - x0) * p, y0 + (y1 - y0) * p * p + Math.sin(p * Math.PI) * 0.08, 0.02);
          chip.rotation.z = -(x1 - x0) * p * 12;
        }
        const done = now - a.at >= DUR.plinko * 0.85;
        slotGlow.visible = done && Math.floor(t * 8) % 2 === 0;
        slotGlow.position.x = (a.detail.slot - 4) * DX;
      };
    } else if (spot.game === "crash") {
      // Launch pad + a hot dog strapped to a rocket, with a pilot. Big multiplier sign behind.
      mesh(mergeGeometries([new CylinderGeometry(0.95, 1.05, 0.3, seg).translate(0, 0.15, 0), new CylinderGeometry(0.5, 0.6, 0.12, seg).translate(0, 0.36, 0)]), deep, 0, 0, 0, g);
      mesh(mergeGeometries([new BoxGeometry(0.12, 4.4, 0.12).translate(-0.7, 2.2, -0.5), new BoxGeometry(0.12, 4.4, 0.12).translate(0.7, 2.2, -0.5), new BoxGeometry(1.6, 0.12, 0.12).translate(0, 4.4, -0.5)]), purple, 0, 0, 0, g);
      const signCanvas = document.createElement("canvas"); signCanvas.width = 256; signCanvas.height = 96;
      const signTex = new CanvasTexture(signCanvas); signTex.colorSpace = SRGBColorSpace;
      let signText = "";
      const drawSign = (txt: string, boom: boolean) => {
        if (txt === signText) return; signText = txt;
        const c = signCanvas.getContext("2d")!;
        c.fillStyle = boom ? "#ff7a2f" : "#1b0f2e"; c.fillRect(0, 0, 256, 96);
        c.strokeStyle = "#f2b632"; c.lineWidth = 8; c.strokeRect(4, 4, 248, 88);
        c.font = "900 56px Arial Black, Impact, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
        c.fillStyle = boom ? "#1b0f2e" : "#fff1d6"; c.fillText(txt, 128, 52);
        signTex.needsUpdate = true;
      };
      drawSign("×1.00", false);
      const sign = mesh(new PlaneGeometry(1.3, 0.49), glow(0xffffff, { map: signTex }), 0, 4.05, -0.43, g);
      sign.castShadow = false;
      mesh(new BoxGeometry(1.9, 0.38, 0.12), labelMats("BLAST OFF", "#1fb5a8", "#fff35c", PALETTE.gold), 0, 0.6, 1.0, g).castShadow = false;
      const rocket = new Group(); rocket.position.set(0, 0.45, 0); g.add(rocket);
      const bun = toon(0xe0a050), dog = toon(0xc0442a), mustard = toon(PALETTE.yellow);
      mesh(mergeGeometries([new CylinderGeometry(0.17, 0.17, 0.9, 12).translate(0.2, 0.75, 0), new CylinderGeometry(0.17, 0.17, 0.9, 12).translate(-0.2, 0.75, 0)]), bun, 0, 0, 0, rocket);
      mesh(mergeGeometries([new CylinderGeometry(0.13, 0.13, 1.1, 12).translate(0, 0.75, 0), new SphereGeometry(0.13, 12, 8).translate(0, 1.3, 0), new SphereGeometry(0.13, 12, 8).translate(0, 0.2, 0)]), dog, 0, 0, 0, rocket);
      mesh(new TorusGeometry(0.06, 0.025, 6, 12).rotateY(Math.PI / 2).scale(1, 4, 1).translate(0, 0.75, 0.13), mustard, 0, 0, 0, rocket);
      mesh(mergeGeometries([0, 1, 2].map((k) => new ConeGeometry(0.12, 0.3, 4).rotateZ(Math.PI / 2).translate(0.3, 0.3, 0).rotateY(k * TAU / 3))), red, 0, 0, 0, rocket);
      mesh(mergeGeometries([new BoxGeometry(0.5, 0.06, 0.06).translate(0, 0.55, 0.16), new BoxGeometry(0.5, 0.06, 0.06).translate(0, 1.0, 0.16)]), black, 0, 0, 0, rocket); // straps
      // pilot riding on top
      mesh(new SphereGeometry(0.17, 12, 10), toon(PALETTE.skin), 0, 1.58, 0, rocket);
      mesh(new SphereGeometry(0.18, 12, 8, 0, TAU, 0, Math.PI / 2), red, 0, 1.6, 0, rocket);
      mesh(mergeGeometries([new TorusGeometry(0.05, 0.02, 6, 10).translate(-0.06, 1.6, 0.15), new TorusGeometry(0.05, 0.02, 6, 10).translate(0.06, 1.6, 0.15)]), black, 0, 0, 0, rocket);
      const flame = mesh(new ConeGeometry(0.14, 0.5, 10).rotateZ(Math.PI).translate(0, -0.2, 0), glow(0xff8c1a), 0, 0.1, 0, rocket);
      flame.castShadow = false;
      const boomMat = glow(0xffd23f).clone(); boomMat.transparent = true; boomMat.depthWrite = false;
      const boom = mesh(new SphereGeometry(0.6, 12, 8), boomMat, 0, 0, 0, g);
      boom.visible = false; boom.castShadow = false;
      dyn(sign, rocket, flame, boom); collapse.push(rocket);
      for (let k = 0; k < 10; k++) { const a = k * TAU / 10; addBulb("crash", g, Math.cos(a) * 1.0, 0.32, Math.sin(a) * 1.0); }
      m.tick = (t, now) => {
        const a = m.anim;
        const idle = () => { rocket.visible = true; rocket.position.set(0, 0.45, 0); rocket.rotation.set(0, Math.sin(t) * 0.2, 0); flame.scale.setScalar(0.4 + Math.sin(t * 20) * 0.1); boom.visible = false; };
        if (!a || a.detail.game !== "crash") { idle(); drawSign("×1.00", false); return; }
        const el = now - a.at, crash = a.detail.crash, fl = crashFlightMs(crash);
        if (el >= DUR.crash) { idle(); drawSign(`×${crash.toFixed(2)}`, true); return; }
        const shown = crashShown(el, crash);
        if (el < fl) {
          rocket.visible = true; boom.visible = false;
          const h = el < 500 ? Math.sin(el / 500 * Math.PI * 6) * 0.03 : Math.log(shown) / Math.log(10) * 3.2 + (el - 500) / 3000 * 0.4;
          rocket.position.set(Math.sin(el / 90) * 0.04, 0.45 + Math.max(0, h), 0);
          rocket.rotation.set(0, el / 300, Math.sin(el / 140) * 0.08);
          flame.scale.set(1, 0.8 + Math.sin(el / 30) * 0.4 + Math.min(1.5, shown / 4), 1);
          drawSign(`×${shown.toFixed(2)}`, false);
        } else {
          const p = clamp01((el - fl) / 900);
          rocket.visible = p < 0.25; // a beat of tumbling, then gone
          rocket.rotation.z += 0.3;
          boom.visible = p < 1;
          boom.position.copy(rocket.position).y += 0.75;
          boom.scale.setScalar(0.3 + easeOut(p) * 2.2);
          boomMat.opacity = 1 - p; boomMat.color.setHex(p < 0.3 ? 0xffd23f : 0xff8c1a);
          drawSign(`×${crash.toFixed(2)}`, true);
        }
      };
    } else if (spot.game === "cups") {
      mesh(mergeGeometries([new CylinderGeometry(0.15, 0.3, 0.85, 10).translate(0, 0.42, 0), new CylinderGeometry(0.5, 0.6, 0.08, 12).translate(0, 0.04, 0), new TorusGeometry(0.95, 0.06, 6, seg).rotateX(Math.PI / 2).translate(0, 0.88, 0)]), wood, 0, 0, 0, g);
      mesh(new CylinderGeometry(0.95, 0.95, 0.12, seg), felt, 0, 0.85, 0, g);
      mesh(mergeGeometries([new BoxGeometry(0.12, 1.2, 0.12).translate(0, 1.5, -0.8)]), gold, 0, 0, 0, g);
      mesh(new BoxGeometry(1.7, 0.38, 0.12), labelMats("SHELLS", "#2a1240", "#fff35c", PALETTE.gold), 0, 2.2, -0.8, g).castShadow = false;
      const cupGeo = mergeGeometries([new CylinderGeometry(0.17, 0.24, 0.4, 14).translate(0, 0.2, 0), new TorusGeometry(0.235, 0.03, 6, 14).rotateX(Math.PI / 2).translate(0, 0.02, 0)]);
      const cupMats = [red, red, red];
      const cups = [0, 1, 2].map((i) => mesh(cupGeo, cupMats[i], 0, 0.91, 0, g));
      const ball = mesh(new SphereGeometry(0.08, 12, 8), toon(PALETTE.neonYellow), 0, 0.99, 0, g);
      dyn(ball, ...cups); cupGeoShared = cupGeo;
      inst.cup.push(...cups); for (const c of cups) instOwner.set(c, m);
      const px = (p: number) => (p - 1) * 0.58;
      for (let k = 0; k < 9; k++) addBulb("cups", g, -0.85 + k * 0.2125, 2.45, -0.75);
      const rest = () => { cups.forEach((c, i) => c.position.set(px(i), 0.91, 0)); ball.visible = false; };
      rest();
      m.tick = (t, now) => {
        const a = m.anim;
        if (!a || a.detail.game !== "cups" || now >= a.at + DUR.cups + 1500) { rest(); cups.forEach((c, i) => { c.rotation.z = Math.sin(t * 2 + i) * 0.04; }); return; }
        const d = a.detail, el = now - a.at, D = DUR.cups;
        const at = [0, 1, 2]; // at[cup] = position; cup 0 starts at 0 etc. The ball starts under the cup at d.start.
        const ballCup = d.start;
        const showStart = clamp01(el / (D * 0.15)); // lift the start cup to show the ball
        const shufStart = D * 0.15, shufEnd = D * 0.8;
        const f = clamp01((el - shufStart) / (shufEnd - shufStart)) * d.swaps.length;
        const done = Math.floor(f);
        for (let s = 0; s < Math.min(done, d.swaps.length); s++) {
          const [pa, pb] = CUPS_SWAPS[d.swaps[s]];
          for (let c = 0; c < 3; c++) at[c] = at[c] === pa ? pb : at[c] === pb ? pa : at[c];
        }
        cups.forEach((c, i) => { c.position.set(px(at[i]), 0.91, 0); c.rotation.z = 0; });
        if (done < d.swaps.length && el > shufStart) {
          const [pa, pb] = CUPS_SWAPS[d.swaps[done]], p = f - done, q = (1 - Math.cos(p * Math.PI)) / 2;
          for (let c = 0; c < 3; c++) {
            if (at[c] !== pa && at[c] !== pb) continue;
            const from = at[c], to = from === pa ? pb : pa;
            cups[c].position.x = px(from) + (px(to) - px(from)) * q;
            cups[c].position.z = Math.sin(p * Math.PI) * 0.3 * (from === pa ? 1 : -1);
          }
        }
        ball.visible = true;
        ball.position.set(cups[ballCup].position.x, 0.99, cups[ballCup].position.z);
        const lift = (c: number, p: number) => { cups[c].position.y = 0.91 + Math.sin(p * Math.PI) * 0.45; cups[c].rotation.z = Math.sin(p * Math.PI) * -0.3; };
        if (el < shufStart) lift(ballCup, showStart);
        if (el >= shufEnd) {
          const p = clamp01((el - shufEnd) / (D * 0.2));
          const pickCup = at.indexOf(d.pick);
          if (pickCup !== ballCup) cups[pickCup].position.y = 0.91 + Math.min(p * 2, 1) * 0.35;
          cups[ballCup].position.y = 0.91 + easeOutBack(clamp01(p * 1.5)) * 0.45;
          cups[ballCup].rotation.z = -0.3 * clamp01(p * 1.5);
        }
      };
    } else if (spot.game === "dice") {
      mesh(new BoxGeometry(2.0, 0.7, 1.4), wood, 0, 0.35, 0, g);
      mesh(new BoxGeometry(1.8, 0.06, 1.2), felt, 0, 0.72, 0, g);
      mesh(new BoxGeometry(2.0, 0.25, 0.12), toon(PALETTE.darkWood), 0, 0.82, -0.66, g);
      mesh(new BoxGeometry(0.12, 0.25, 1.4), toon(PALETTE.darkWood), -0.96, 0.82, 0, g);
      mesh(new BoxGeometry(0.12, 0.25, 1.4), toon(PALETTE.darkWood), 0.96, 0.82, 0, g);
      mesh(new BoxGeometry(1.6, 0.35, 0.12), labelMats("DICEY DAVE'S", "#ff8c1a", "#fff", PALETTE.gold), 0, 1.15, -0.72, g).castShadow = false;
      // face order +X,-X,+Y,-Y,+Z,-Z = 3,4,1,6,2,5
      const pip = [3, 4, 1, 6, 2, 5].map((n) => toon(0xffffff, { map: pipTexture(n), key: `pip${n}` }));
      const dieGeo = new BoxGeometry(0.42, 0.42, 0.42);
      const dice = [mesh(dieGeo, pip, -0.3, 0.96, 0.1, g), mesh(dieGeo, pip, 0.3, 0.96, 0.05, g)];
      for (let k = 0; k < 8; k++) { addBulb("dice", g, -0.9 + k * (1.8 / 7), 0.98, -0.66); }
      const restPos = [[-0.32, 0.1], [0.3, -0.05]];
      const setRest = (d: Mesh, v: number, yaw: number) => { const r = DIE_ROT[v]; d.rotation.set(r[0], r[1], r[2]); d.rotation.y += yaw; };
      setRest(dice[0], 5, 0.2); setRest(dice[1], 2, -0.3);
      dyn(...dice); dieGeoShared = dieGeo;
      inst.die.push(...dice); for (const d of dice) instOwner.set(d, m);
      m.tick = (_t, now) => {
        const a = m.anim;
        if (!a || a.detail.game !== "dice") return false;
        if (now - a.at > DUR.dice + 500) { if (m.settledAt === a.at) return false; m.settledAt = a.at; }
        const p = clamp01((now - a.at) / DUR.dice);
        for (let i = 0; i < 2; i++) {
          const d = dice[i], r = DIE_ROT[a.detail.dice[i]];
          const q = easeOut(p);
          const bounce = Math.abs(Math.sin(p * Math.PI * 3)) * (1 - p) * 1.6;
          d.position.set(restPos[i][0] + (1 - q) * (i ? 0.6 : -0.6), 0.93 + bounce, restPos[i][1] + (1 - q) * 0.6);
          const s = (1 - q) * TAU * 3;
          // spin around X/Z so the final orientation (with r applied when s=0) is exact
          d.rotation.set(r[0] + s * (i ? 1 : -1), (i ? -0.3 : 0.2) + s * 0.5, r[2] + s * 0.7);
        }
      };
    }
  }

  // ---------- static merge: every non-moving machine part -> one mesh per material kind ----------
  root.updateMatrixWorld(true);
  const rootInv = new Matrix4().copy(root.matrixWorld).invert();
  const rel = new Matrix4();
  const toonParts: BufferGeometry[] = [], glowParts: BufferGeometry[] = [];
  const atlasParts: { geo: BufferGeometry; tex: CanvasTexture }[] = [];
  const removeList: Mesh[] = [];
  for (const m of machines.values()) {
    for (const child of m.group.children) {
      if (!(child instanceof Mesh) || dynamic.has(child)) continue;
      rel.multiplyMatrices(rootInv, child.matrixWorld);
      if (!routeMesh(child, rel, toonParts, glowParts, atlasParts)) continue;
      removeList.push(child);
    }
  }
  for (const c of removeList) c.removeFromParent();
  if (toonParts.length) {
    const sm = new Mesh(mergeGeometries(toonParts), toon(0xffffff, { vertexColors: true }));
    sm.name = "machines-static"; sm.castShadow = quality === "high";
    root.add(sm);
  }
  if (glowParts.length) { const gm = new Mesh(mergeGeometries(glowParts), glow(0xffffff, { vertexColors: true })); gm.name = "machines-static-glow"; root.add(gm); }
  if (atlasParts.length) {
    const am = new Mesh(buildAtlas(atlasParts), glow(0xffffff, { map: atlasTexture! }));
    am.name = "machines-signs"; root.add(am);
  }

  // ---------- collapse moving groups (wheel, pointer, rocket) into one vertex-coloured mesh each ----------
  for (const grp of collapse) {
    const parts: BufferGeometry[] = [], gl: BufferGeometry[] = [], at: { geo: BufferGeometry; tex: CanvasTexture }[] = [];
    const used: Mesh[] = [];
    for (const child of grp.children) {
      if (!(child instanceof Mesh) || dynamic.has(child)) continue;
      child.updateMatrix();
      if (routeMesh(child, child.matrix, parts, gl, at, true)) used.push(child);
    }
    if (!parts.length) continue;
    for (const c of used) c.removeFromParent();
    const cm = new Mesh(mergeGeometries(parts), toon(0xffffff, { vertexColors: true }));
    cm.castShadow = false;
    grp.add(cm);
  }

  // ---------- instanced moving parts ----------
  interface InstSet { mesh: InstancedMesh; proxies: Object3D[] }
  const instSets: InstSet[] = [];
  const perMachine = new Map<Machine, { set: InstSet; i: number }[]>();
  const makeInst = (name: string, geo: BufferGeometry, mat: Material, proxies: Object3D[]) => {
    if (!proxies.length) return;
    const im = new InstancedMesh(geo, mat, proxies.length);
    im.name = `machines-${name}`; im.castShadow = false; im.frustumCulled = false;
    const set: InstSet = { mesh: im, proxies };
    proxies.forEach((p, i) => {
      p.visible = false; // hidden transform proxy
      p.updateWorldMatrix(true, false);
      im.setMatrixAt(i, rel.multiplyMatrices(rootInv, p.matrixWorld));
      const owner = instOwner.get(p)!;
      const list = perMachine.get(owner) ?? []; perMachine.set(owner, list); list.push({ set, i });
    });
    im.instanceMatrix.needsUpdate = true;
    root.add(im); instSets.push(set);
  };
  if (reelGeoShared && reelMatShared) makeInst("reels", reelGeoShared, reelMatShared, inst.reel);
  if (inst.lever.length) {
    const parts: BufferGeometry[] = [], gl: BufferGeometry[] = [], at: { geo: BufferGeometry; tex: CanvasTexture }[] = [];
    for (const child of inst.lever[0].children) { if (child instanceof Mesh) { child.updateMatrix(); routeMesh(child, child.matrix, parts, gl, at, true); } }
    for (const l of inst.lever) for (const c of [...l.children]) c.removeFromParent();
    makeInst("levers", mergeGeometries(parts), toon(0xffffff, { vertexColors: true }), inst.lever);
  }
  if (dieGeoShared) makeInst("dice", dieAtlasGeometry(dieGeoShared), toon(0xffffff, { map: dieAtlasTexture(), key: "dieatlas" }), inst.die);
  if (cupGeoShared) makeInst("cups", cupGeoShared, red, inst.cup);

  // bulbs: one InstancedMesh for every machine, with a contiguous range per machine type
  const bulbGeo = new SphereGeometry(0.07, 8, 6);
  let bulbTotal = 0;
  for (const list of bulbSpots.values()) bulbTotal += list.length;
  const bulbMesh = new InstancedMesh(bulbGeo, glow(0xffffff), bulbTotal);
  bulbMesh.name = "bulbs-machines";
  const bulbs: { start: number; n: number; type: string; busy: boolean }[] = [];
  const mtx = new Matrix4(), white0 = new Color(0xffffff);
  let bi = 0;
  for (const [type, list] of bulbSpots) {
    bulbs.push({ start: bi, n: list.length, type, busy: false });
    for (const p of list) { mtx.makeTranslation(p.x, p.y, p.z); bulbMesh.setMatrixAt(bi, mtx); bulbMesh.setColorAt(bi, white0); bi++; }
  }
  bulbMesh.instanceMatrix.needsUpdate = true;
  root.add(bulbMesh);
  const bulbOn = new Color(0xfff35c), bulbAlt = new Color(0xff3fbf), bulbOff = new Color(0x5a3a20), tmp = new Color();
  const busyTypes = new Set<string>();

  return {
    root,
    update(t, _dt, serverNow) {
      busyTypes.clear();
      for (const m of machines.values()) {
        const moved = m.tick(t, serverNow) !== false;
        if (m.anim && serverNow < m.anim.at + DUR[m.game]) busyTypes.add(m.game);
        if (!moved) continue;
        const list = perMachine.get(m);
        if (!list) continue;
        for (const { set, i } of list) {
          const p = set.proxies[i];
          p.updateWorldMatrix(true, false);
          set.mesh.setMatrixAt(i, rel.multiplyMatrices(rootInv, p.matrixWorld));
          set.mesh.instanceMatrix.needsUpdate = true;
        }
      }
      for (const b of bulbs) {
        const busy = busyTypes.has(b.type);
        const speed = busy ? 22 : 6;
        const step = Math.floor(t * speed);
        for (let i = 0; i < b.n; i++) {
          const on = (i + step) % 3 === 0;
          tmp.copy(on ? (busy && step % 2 ? bulbAlt : bulbOn) : bulbOff);
          if (!on && !busy) tmp.lerp(bulbOn, 0.25);
          bulbMesh.setColorAt(b.start + i, tmp);
        }
      }
      if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;
    },
    apply(table, _serverNow) {
      const m = machines.get(table.id);
      if (!m) return;
      m.card = table.card;
      const last = table.last;
      if (last && last.detail.game === m.game && (!m.anim || m.anim.at !== last.at)) {
        if (m.anim) m.prev = m.anim.detail;
        m.anim = { at: last.at, detail: last.detail };
      }
    },
  };
}

