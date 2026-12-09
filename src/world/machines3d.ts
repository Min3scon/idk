// Quick-game machines: slots, prize wheel, coin flip, high-low, dice. Built from chunky toon primitives.
import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CircleGeometry, ConeGeometry, CylinderGeometry, Group, InstancedMesh,
  Material, Matrix4, Mesh, Object3D, PlaneGeometry, Scene, SphereGeometry, SRGBColorSpace, TorusGeometry,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { TABLES } from "../../shared/layout";
import { WHEEL_SEGMENTS, type MachineDetail, type MachineTable } from "../../shared/protocol";
import { glow, PALETTE, toon } from "./materials";

export interface Machines3D {
  root: Group;
  update(t: number, dt: number, serverNow: number): void;
  apply(table: MachineTable, serverNow: number): void;
}

const DUR: Record<MachineDetail["game"], number> = { slots: 1800, coinflip: 1600, wheel: 4000, highlow: 1000, dice: 1400 };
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

function labelTex(text: string, bg: string, fg: string, w = 512, h = 128): CanvasTexture {
  return tex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.font = `900 ${h * 0.62}px Arial Black, Impact, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = h * 0.08; g.strokeStyle = "#2a1240"; g.strokeText(text, w / 2, h / 2 + 4); g.fillStyle = fg; g.fillText(text, w / 2, h / 2 + 4);
  });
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
  tick(t: number, now: number): void;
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
    const m: Machine = { id: spot.id, game: spot.game, group: g, anim: null, prev: null, card: 7, tick: () => {} };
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
      m.tick = (_t, now) => {
        const a = m.anim;
        if (!a || a.detail.game !== "slots") return;
        const el = now - a.at;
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
      m.tick = (_t, now) => {
        const a = m.anim;
        if (!a || a.detail.game !== "dice") return;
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

  // bulbs: one InstancedMesh per machine type
  const bulbGeo = new SphereGeometry(0.07, 8, 6);
  const bulbs: { mesh: InstancedMesh; n: number; type: string }[] = [];
  const mtx = new Matrix4();
  for (const [type, list] of bulbSpots) {
    const im = new InstancedMesh(bulbGeo, glow(0xffffff), list.length);
    list.forEach((p, i) => { mtx.makeTranslation(p.x, p.y, p.z); im.setMatrixAt(i, mtx); im.setColorAt(i, new Color(0xffffff)); });
    im.instanceMatrix.needsUpdate = true;
    im.name = `bulbs-${type}`;
    root.add(im);
    bulbs.push({ mesh: im, n: list.length, type });
  }
  const bulbOn = new Color(0xfff35c), bulbAlt = new Color(0xff3fbf), bulbOff = new Color(0x5a3a20), tmp = new Color();

  return {
    root,
    update(t, _dt, serverNow) {
      for (const m of machines.values()) m.tick(t, serverNow);
      for (const b of bulbs) {
        const busy = [...machines.values()].some((m) => m.game === b.type && m.anim && serverNow < m.anim.at + DUR[m.game]);
        const speed = busy ? 22 : 6;
        const step = Math.floor(t * speed);
        for (let i = 0; i < b.n; i++) {
          const on = (i + step) % 3 === 0;
          tmp.copy(on ? (busy && step % 2 ? bulbAlt : bulbOn) : bulbOff);
          if (!on && !busy) tmp.lerp(bulbOn, 0.25);
          b.mesh.setColorAt(i, tmp);
        }
        if (b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true;
      }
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

