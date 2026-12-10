// 3D Casino Hold'em table: toon table, goofy dealer, and all cards in ONE mesh drawn from a shared atlas.
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group,
  InstancedMesh, Mesh, MeshBasicMaterial, Object3D, PointLight, Scene, SphereGeometry, SRGBColorSpace, TorusGeometry, BoxGeometry,
} from "three";
import type { PokerTable } from "../../shared/protocol";
import { cardRank, cardSuit } from "../../shared/protocol";
import { TABLES } from "../../shared/layout";
import { PALETTE, toon } from "./materials";

const COLS = 8;
const ROWS = 7;
const TW = 128;
const TH = 146;
const BACK = 52;
const CARD_W = 0.32;
const CARD_H = 0.45;

let atlas: CanvasTexture | null = null;
function cardAtlas(): CanvasTexture {
  if (atlas) return atlas;
  const c = document.createElement("canvas");
  c.width = COLS * TW;
  c.height = ROWS * TH;
  const g = c.getContext("2d")!;
  const rr = (x: number, y: number, w: number, h: number, r: number) => {
    g.beginPath();
    g.roundRect(x, y, w, h, r);
  };
  for (let i = 0; i <= BACK; i++) {
    const x = (i % COLS) * TW;
    const y = Math.floor(i / COLS) * TH;
    g.save();
    g.translate(x, y);
    if (i === BACK) {
      rr(4, 4, TW - 8, TH - 8, 14); g.fillStyle = "#f2c230"; g.fill();
      rr(12, 12, TW - 24, TH - 24, 10); g.fillStyle = "#1fb5a8"; g.fill(); g.clip();
      g.strokeStyle = "#0e5c57"; g.lineWidth = 6;
      for (let k = -TH; k < TW + TH; k += 18) { g.beginPath(); g.moveTo(12 + k, 12); g.lineTo(12 + k - (TH - 24), TH - 12); g.stroke(); }
      g.fillStyle = "#f2c230"; g.font = "bold 54px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText("★", TW / 2, TH / 2);
    } else {
      const suit = cardSuit(i);
      const red = suit === "♥" || suit === "♦";
      rr(4, 4, TW - 8, TH - 8, 14); g.fillStyle = "#fffdf3"; g.fill();
      g.lineWidth = 5; g.strokeStyle = "#2a1240"; g.stroke();
      g.fillStyle = red ? "#d7263d" : "#1a1a1a";
      g.textAlign = "center"; g.textBaseline = "middle";
      g.font = "900 46px sans-serif";
      g.fillText(cardRank(i), 34, 34);
      g.font = "900 70px sans-serif";
      g.fillText(suit, TW / 2 + 10, TH / 2 + 22);
    }
    g.restore();
  }
  atlas = new CanvasTexture(c);
  atlas.colorSpace = SRGBColorSpace;
  atlas.anisotropy = 4;
  return atlas;
}

interface Slot {
  x: number; z: number; yaw: number;
  /** Card id to show on the face (last known), or -1. */
  face: number;
  present: boolean;
  /** 1 = face up. */
  target: number;
  flip: number;
  /** 0..1 appear animation. */
  show: number;
}

export function createPokerTable3D(scene: Scene, quality: "low" | "high"): { root: Group; apply(table: PokerTable): void; update(t: number, dt: number): void } {
  const spot = TABLES.find((t) => t.id === "poker-1")!;
  const root = new Group();
  root.name = "poker3d"; // inside-layer.ts CASINO_SET
  root.position.set(spot.x, 0, spot.z);
  scene.add(root);
  const seg = quality === "high" ? 40 : 20;

  // Table: base, dark wood rim, felt.
  const base = new Mesh(new CylinderGeometry(0.5, 0.8, 0.8, 12), toon(PALETTE.darkWood));
  base.position.y = 0.4;
  const rim = new Mesh(new TorusGeometry(2, 0.16, 8, seg), toon(PALETTE.darkWood));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.92;
  const felt = new Mesh(new CylinderGeometry(2, 2, 0.12, seg), toon(0x15a36a));
  felt.position.y = 0.88;
  // Teal inner ring painted on the felt.
  const ring = new Mesh(new TorusGeometry(1.25, 0.025, 4, seg), toon(PALETTE.neonCyan, { emissive: 0x0a5f66 }));
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.95;
  root.add(base, rim, felt, ring);

  // Chip stacks (one InstancedMesh, instance colours).
  const chipGeo = new CylinderGeometry(0.09, 0.09, 0.035, 14);
  const stacks: [number, number, number, number][] = [[-0.55, -1.25, 6, PALETTE.red], [-0.32, -1.35, 9, PALETTE.black], [-0.1, -1.38, 4, 0x2f7fe0], [0.55, -1.25, 7, PALETTE.gold], [0.32, -1.35, 5, 0x1a9e5a]];
  const nChips = stacks.reduce((a, s) => a + s[2], 0);
  const chips = new InstancedMesh(chipGeo, toon(0xffffff), nChips);
  const dummy = new Object3D();
  let ci = 0;
  for (const [x, z, n, col] of stacks) {
    for (let k = 0; k < n; k++) {
      dummy.position.set(x + (k % 2) * 0.006, 0.96 + k * 0.037, z);
      dummy.updateMatrix();
      chips.setMatrixAt(ci, dummy.matrix);
      chips.setColorAt(ci, new Color(col));
      ci++;
    }
  }
  root.add(chips);

  // Hanging lamp.
  const cord = new Mesh(new CylinderGeometry(0.02, 0.02, 2.2, 4), toon(PALETTE.black));
  cord.position.y = 6.4;
  const shade = new Mesh(new ConeGeometry(0.6, 0.45, 16, 1, true), toon(PALETTE.teal, { key: "pk-shade" }));
  (shade.material as { side: number }).side = DoubleSide;
  shade.position.y = 5.3;
  const bulb = new Mesh(new SphereGeometry(0.18, 10, 8), new MeshBasicMaterial({ color: 0xfff1a8, toneMapped: false }));
  bulb.position.y = 5.1;
  root.add(cord, shade, bulb);
  if (quality === "high") {
    const lamp = new PointLight(0xffe2a0, 8, 8, 1.5);
    lamp.position.y = 4.1;
    root.add(lamp);
  }

  // Dealer NPC at -Z: pear body, big head, green visor, giant moustache.
  const dealer = new Group();
  dealer.position.set(0, 0, -2.55);
  const body = new Mesh(new CylinderGeometry(0.42, 0.6, 1.5, 12), toon(PALETTE.purple));
  body.position.y = 0.75;
  const vest = new Mesh(new CylinderGeometry(0.43, 0.5, 0.7, 12, 1, true, -0.9, 1.8), toon(PALETTE.gold));
  vest.position.y = 1.05;
  const head = new Mesh(new SphereGeometry(0.55, 18, 14), toon(PALETTE.skin));
  head.position.y = 1.95;
  head.scale.set(1, 1.05, 0.95);
  const visor = new Mesh(new CylinderGeometry(0.62, 0.62, 0.05, 16, 1, false, -Math.PI / 2 - 1.1, 2.2), toon(0x2fe07a, { opacity: 0.85 }));
  visor.position.set(0, 2.25, 0.05);
  const band = new Mesh(new TorusGeometry(0.53, 0.05, 6, 20), toon(0x2fe07a));
  band.rotation.x = Math.PI / 2;
  band.position.y = 2.25;
  const nose = new Mesh(new SphereGeometry(0.14, 10, 8), toon(0xff7f6a));
  nose.position.set(0, 1.92, 0.55);
  const stache = new Mesh(new TorusGeometry(0.2, 0.07, 6, 12, Math.PI), toon(0x3a1d0c));
  stache.rotation.z = Math.PI;
  stache.scale.set(1.5, 0.8, 1);
  stache.position.set(0, 1.82, 0.52);
  // Eyes + hands share one instanced sphere mesh.
  const dots = new InstancedMesh(new SphereGeometry(1, 10, 8), toon(0xffffff), 4);
  const dotDefs: [number, number, number, number, number][] = [[-0.18, 2.05, 0.48, 0.08, 0x1a1a1a], [0.18, 2.05, 0.48, 0.08, 0x1a1a1a], [-0.45, 1.0, 0.45, 0.14, 0xffffff], [0.45, 1.0, 0.45, 0.14, 0xffffff]];
  dotDefs.forEach(([x, y, z, s, col], i) => {
    dummy.position.set(x, y, z);
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    dots.setMatrixAt(i, dummy.matrix);
    dots.setColorAt(i, new Color(col));
  });
  dummy.scale.setScalar(1);
  const bowtie = new Mesh(new BoxGeometry(0.34, 0.12, 0.06), toon(PALETTE.red));
  bowtie.position.set(0, 1.45, 0.43);
  dealer.add(body, vest, head, visor, band, nose, stache, dots, bowtie);
  root.add(dealer);

  // Card slots: 5 board, 2 dealer, 2 per seat.
  const slots: Slot[] = [];
  const mk = (x: number, z: number, yaw: number): Slot => ({ x, z, yaw, face: -1, present: false, target: 0, flip: 0, show: 0 });
  for (let i = 0; i < 5; i++) slots.push(mk((i - 2) * 0.38, -0.15, 0));
  for (let i = 0; i < 2; i++) slots.push(mk((i - 0.5) * 0.36, -1.0, 0));
  for (const s of spot.seats) {
    const lx = s.x - spot.x;
    const lz = s.z - spot.z;
    const yaw = Math.atan2(lx, lz); // card bottom faces the seat
    const f = 1.45 / Math.hypot(lx, lz);
    const cx = lx * f;
    const cz = lz * f;
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);
    for (let k = 0; k < 2; k++) slots.push(mk(cx + px * (k - 0.5) * 0.36, cz + pz * (k - 0.5) * 0.36, yaw));
  }

  // One geometry: two quads (front + back, opposite winding) per slot.
  const nq = slots.length * 2;
  const pos = new Float32Array(nq * 4 * 3);
  const uv = new Float32Array(nq * 4 * 2);
  const idx: number[] = [];
  for (let q = 0; q < nq; q++) {
    const b = q * 4;
    if (q % 2 === 0) idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    else idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.setAttribute("uv", new BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const cards = new Mesh(geo, new MeshBasicMaterial({ map: cardAtlas(), toneMapped: false }));
  cards.frustumCulled = false;
  root.add(cards);

  const tileUv = (id: number, out: Float32Array, o: number, mirror: boolean) => {
    const u0 = (id % COLS) / COLS;
    const u1 = u0 + 1 / COLS;
    const v1 = 1 - Math.floor(id / COLS) / ROWS;
    const v0 = v1 - 1 / ROWS;
    // Corners: (-w,-h) (w,-h) (w,h) (-w,h) in card space; -h is toward the seat (bottom of card).
    const us = mirror ? [u1, u0, u0, u1] : [u0, u1, u1, u0];
    const vs = [v0, v0, v1, v1];
    for (let k = 0; k < 4; k++) { out[o + k * 2] = us[k]; out[o + k * 2 + 1] = vs[k]; }
  };

  function rebuild() {
    slots.forEach((s, i) => {
      const scale = s.show;
      const ang = Math.PI * (1 - s.flip); // 0 = face up
      const lift = 0.97 + Math.sin(Math.PI * s.flip) * 0.25 + 0.002 * (i % 3);
      const cy = Math.cos(s.yaw);
      const sy = Math.sin(s.yaw);
      for (let side = 0; side < 2; side++) {
        const q = i * 2 + side;
        const corners: [number, number][] = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
        corners.forEach(([cx, cz], k) => {
          // Card space: x across, z along (+z toward the seat). Flip around the card's long (z) axis.
          const lx = cx * (CARD_W / 2) * scale;
          const lz = cz * (CARD_H / 2) * scale;
          const off = side === 0 ? 0.002 : -0.002;
          const fx = lx * Math.cos(ang) - off * Math.sin(ang);
          const fy = lx * Math.sin(ang) + off * Math.cos(ang);
          const o = (q * 4 + k) * 3;
          pos[o] = s.x + fx * cy + lz * sy;
          pos[o + 1] = lift + fy;
          pos[o + 2] = s.z - fx * sy + lz * cy;
        });
        tileUv(side === 0 ? (s.face >= 0 ? s.face : BACK) : BACK, uv, q * 8, side === 1);
      }
    });
    geo.attributes.position.needsUpdate = true;
    geo.attributes.uv.needsUpdate = true;
    geo.computeBoundingSphere();
  }
  rebuild();

  function setSlot(i: number, card: number | undefined) {
    const s = slots[i];
    if (card === undefined) { s.present = false; return; }
    s.present = true;
    if (card >= 0) s.face = card;
    s.target = card >= 0 ? 1 : 0;
  }

  return {
    root,
    apply(table: PokerTable) {
      for (let i = 0; i < 5; i++) setSlot(i, table.board[i]);
      for (let i = 0; i < 2; i++) setSlot(5 + i, table.dealer[i]);
      table.seats.forEach((seat, si) => { for (let k = 0; k < 2; k++) if (7 + si * 2 + k < slots.length) setSlot(7 + si * 2 + k, seat.cards[k]); });
    },
    update(t: number, dt: number) {
      for (const s of slots) {
        const showT = s.present ? 1 : 0;
        s.show += Math.sign(showT - s.show) * Math.min(Math.abs(showT - s.show), dt * 5);
        if (!s.present && s.show === 0) { s.flip = 0; s.face = -1; }
        s.flip += Math.sign(s.target - s.flip) * Math.min(Math.abs(s.target - s.flip), dt * 3);
      }
      // Dealer bob + head wobble.
      dealer.position.y = Math.abs(Math.sin(t * 2.2)) * 0.05;
      head.rotation.z = Math.sin(t * 1.3) * 0.08;
      stache.rotation.x = Math.sin(t * 6) * 0.05;
      rebuild();
    },
  };
}
