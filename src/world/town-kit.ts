// Building kit assembly (ticket A5): every town building is put together at load from the Blender kit
// (assets-src/building/kit.py, public/models/building/*). Pieces are instances in the town's shared pools (one
// InstancedMesh per piece and material for the whole town), so the streets cost a fixed ~40 draw calls however many
// buildings are in view. Footprint, height, door (the middle of the front face, where shared/town.ts puts the Place
// door) and the PH1 colliders (mansion porch and bank columns) are unchanged: only the look is new.
// Tall buildings (towers, offices, hotels, the bank) get a modelled lobby, corners, parapet and roof gear; their upper
// floors keep the textured window walls (they are seen from far away and would cost thousands of instances each).
import { Color } from "three";
import { TOWN_PROPS, type TownBuilding } from "../../shared/town";
import { P, type VB } from "./town-geo";

export const KIT = [
  "win", "win_house", "door", "door_house", "shop", "shopdoor", "blank", "garage", "corner", "parapet_cap", "parapet", "awning",
  "porch", "gable", "hip", "chimney", "ac", "tank", "fire_escape", "balcony", "column", "portico", "rollup", "steeple",
  "canopy", "trailer", "cross", "lightbar", "forsale", "fire_escape_lod",
] as const;
export type KitPiece = (typeof KIT)[number];

/** One piece instance: origin at (x, y, z), turned ry about Y, scaled; tint colours its tint parts, glass is its window
 *  colour at night (lit or dark). */
export type KitPut = (p: KitPiece, tint: number, x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number, glass?: number) => void;
/** The chunk layers the kit still draws into: walls/roofs (B, window-textured), details (D), glow (G). */
type Sink = Pick<VB, "add" | "boxMM" | "quad">;

const ST = 3.3; // one storey of the kit
const FACE: [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const RY = [0, Math.PI / 2, Math.PI, -Math.PI / 2];
const LIT = [0xffe9b8, 0xffe9b8, 0xffd27a, 0xffd27a, 0xffd27a, 0x7fe8ff, 0xff9fe0];
const DARK = 0x1c2238;
const AWNING = [0xd7263d, 0x1fb5a8, 0xffd23f, 0x3b7dd8, 0xff6fb0];
const TRIM = 0xf5f0e6;
const SHOPS = new Set(["shop", "diner", "pawn", "gas", "tower", "office", "hotel", "bank"]);

const isTall = (b: TownBuilding) => b.h > 18 && (b.style === "tower" || b.style === "office" || b.style === "hotel" || b.style === "bank");

/** Columns along a face of length L with an optional middle piece of width cw (the door), each { u (centre), w }. */
export function columns(L: number, cw: number): { u: number; w: number }[] {
  const even = (n: number, from: number, len: number) => Array.from({ length: n }, (_, k) => ({ u: from + (len / n) * (k + 0.5), w: len / n }));
  if (cw <= 0 || L < cw + 2) return cw > 0 && L < cw + 2 ? [{ u: 0, w: L }] : even(Math.max(1, Math.round(L / 3)), -L / 2, L);
  const side = (L - cw) / 2, m = Math.max(1, Math.round(side / 3));
  return [...even(m, -L / 2, side), { u: 0, w: cw }, ...even(m, cw / 2, side)];
}

/** Storeys the kit covers: count, height of one, and the top of the kit walls (the rest up to b.h is frieze/texture). */
export function storeys(b: TownBuilding): { n: number; sh: number; top: number } {
  if (b.style === "warehouse") return { n: 1, sh: b.h, top: b.h };
  if (isTall(b)) return { n: 1, sh: ST * 1.3, top: ST * 1.3 };
  const n = Math.max(1, Math.floor(b.h / ST + 0.25)), sh = ST * Math.min(1.15, b.h / (n * ST));
  return { n, sh, top: n * sh };
}

/** Assemble one building from kit pieces (K) plus its roof/frieze/hidden shadow walls (B) and extras (D, G).
 *  Returns false for styles the kit does not cover (the stadium: the caller draws it the old way). */
export function kitBuilding(K: KitPut, B: Sink, D: Sink, G: Sink, b: TownBuilding, lit: number): boolean {
  if (b.style === "stadium") return false;
  let seed = (b.seed * 7919 + 13) % 2147483647 || 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const glass = (p: number) => (rnd() < p ? LIT[Math.floor(rnd() * LIT.length)] : DARK);
  const litP = 0.2 + 0.55 * lit;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, h = b.h, f0 = b.front;
  const ry0 = RY[f0], fw = f0 % 2 === 0 ? b.w : b.d, fd = f0 % 2 === 0 ? b.d : b.w;

  if (b.style === "trailer") { // one whole model, its long side (door) or its -X end (second door) to the street
    const long = fw >= fd;
    K("trailer", b.color, b.x, 0, b.z, long ? ry0 : ry0 + Math.PI / 2, (long ? fw : fd) / 13, h / 3.2, (long ? fd : fw) / 5, glass(litP + 0.2));
    shadowBox(B, b, 0.6, h);
    return true;
  }

  const S = storeys(b), tall = isTall(b), style = b.style;
  const house = style === "house" || style === "mansion" || style === "shack";
  const pitched = house || style === "chapel";
  const shopish = SHOPS.has(style);
  const syS = S.sh / ST;
  /** World point on face f: lateral u along the piece's +X, o out from the face. */
  const pt = (f: number, u: number, o: number) => {
    const [nx, nz] = FACE[f], half = f % 2 === 0 ? b.d / 2 : b.w / 2, tx = Math.cos(RY[f]), tz = -Math.sin(RY[f]);
    return { x: b.x + nx * (half + o) + tx * u, z: b.z + nz * (half + o) + tz * u };
  };
  const midW = style === "warehouse" ? 6 : 3;

  // ---- walls: every face, every storey
  for (let f = 0; f < 4; f++) {
    const L = f % 2 === 0 ? b.w : b.d, front = f === f0;
    const cols = columns(L, front ? midW : 0), mid = front ? cols.findIndex((c) => c.u === 0 && c.w === midW || cols.length === 1) : -1;
    const crossCol = style === "hospital" && front ? cols.reduce((bi, c, i) => (Math.abs(c.u - L * 0.3) < Math.abs(cols[bi].u - L * 0.3) ? i : bi), 0) : -1;
    cols.forEach((c, k) => {
      const p = pt(f, c.u, 0), sx = c.w / 3;
      if (style === "warehouse") {
        if (k === mid) {
          K("rollup", b.color, p.x, 0, p.z, RY[f], c.w / 6, 1, 1);
          K("blank", b.color, p.x, 6, p.z, RY[f], sx, (h - 6) / ST, 1);
        } else K("blank", b.color, p.x, 0, p.z, RY[f], sx, h / ST, 1);
        return;
      }
      for (let s = 0; s < S.n; s++) {
        let piece: KitPiece;
        if (s === 0 && front && k === mid) piece = house ? "door_house" : shopish ? "shopdoor" : "door";
        else if (s === 0 && front && style === "motel") piece = (k - mid) % 2 === 0 ? "door" : "win";
        else if (s === 0 && front && style === "house" && (b.seed & 1) && cols.length >= 4 && k === 0) piece = "garage";
        else if (s === 0 && shopish) piece = front ? "shop" : k % 2 ? "blank" : "win";
        else if (k === crossCol && s > 0) piece = "blank";
        else piece = house ? "win_house" : "win";
        const shop = piece === "shop" || piece === "shopdoor";
        K(piece, b.color, p.x, s * S.sh, p.z, RY[f], sx, syS, 1, glass(shop ? 0.85 : litP));
      }
      if (front && (style === "shop" || style === "diner" || style === "pawn")) K("awning", AWNING[b.seed % AWNING.length], p.x, 0, p.z, RY[f], sx, syS, 1);
      if (front && style === "apartment" && S.n >= 2 && k !== mid) {
        const fire = (b.seed & 1) === 0 && k === 0 && cols.length >= 3;
        for (let s = 1; s < S.n; s++) {
          if (fire) K("fire_escape", 0xffffff, p.x, s * S.sh, p.z, RY[f], sx, syS, 1);
          else if ((b.seed & 1) && k % 2 === 1) K("balcony", 0xffffff, p.x, s * S.sh, p.z, RY[f], sx, syS, 1);
        }
      }
      if (k === crossCol) K("cross", 0xffffff, p.x, Math.max(3, h - 2.5), p.z, RY[f], 1, 1, 1);
    });
    // frieze (kit top to the roof) or, on tall buildings, the textured window walls above the lobby
    const a = pt(f, -L / 2, 0), e = pt(f, L / 2, 0);
    if (S.top < h - 0.02) {
      if (tall) {
        const ou = (b.seed % 4) / 4, ov = ((b.seed >> 2) % 4) / 4, U = (m: number) => ou + m / 12, V = (y: number) => ov + y / 12.8;
        B.quad(b.color, [[a.x, S.top, a.z], [e.x, S.top, e.z], [e.x, h, e.z], [a.x, h, a.z]], [[U(0), V(S.top)], [U(L), V(S.top)], [U(L), V(h)], [U(0), V(h)]]);
      } else B.quad(new Color(b.color).multiplyScalar(0.86).getHex(), [[a.x, S.top, a.z], [e.x, S.top, e.z], [e.x, h, e.z], [a.x, h, a.z]]);
    }
  }
  shadowBox(B, b, 0.2, S.top);

  // ---- corners (white trim boards on houses), stacked to the roof
  const cTint = house ? TRIM : b.color;
  for (const cx of [x0, x1]) for (const cz of [z0, z1]) {
    for (let s = 0; s < S.n; s++) K("corner", cTint, cx, s * S.sh, cz, 0, 1, syS, 1);
    for (let y = S.top; y < h - 0.05;) { const step = Math.min(ST, h - y); K("corner", cTint, cx, y, cz, 0, 1, step / ST, 1); y += step; }
    if (!pitched) K("parapet_cap", cTint, cx, h, cz, 0, 1, 1, 1);
  }

  // ---- roof
  if (pitched) {
    const rise = style === "shack" ? 1.2 : style === "chapel" ? 4 : style === "mansion" ? 3 : 2.6;
    K(style === "mansion" ? "hip" : "gable", b.trim, b.x, h, b.z, ry0, fw, rise, fd);
    if (style === "house" || style === "mansion") {
      const c = pt(f0, fw * (b.seed % 2 ? 0.3 : -0.3), -fd / 2);
      if (style === "mansion" || b.seed % 3 !== 0) K("chimney", 0xffffff, c.x, h, c.z, ry0, 1, 1, 1);
    }
    if (style === "chapel") { const s = pt(f0, 0, -2); K("steeple", b.trim, s.x, h, s.z, ry0, 1, 1, 1); }
  } else {
    B.quad(new Color(b.color).multiplyScalar(0.55).getHex(), [[x0, h + 0.05, z1], [x1, h + 0.05, z1], [x1, h + 0.05, z0], [x0, h + 0.05, z0]]);
    for (let f = 0; f < 4; f++) {
      const L = f % 2 === 0 ? b.w : b.d;
      for (const c of columns(L, 0)) { const p = pt(f, c.u, 0); K("parapet", b.color, p.x, h, p.z, RY[f], c.w / 3, 1, 1); }
    }
    roofGear(K, D, G, b, rnd);
  }

  // ---- style extras
  const door = pt(f0, 0, 0);
  if (style === "house") K("porch", b.trim, door.x, 0, door.z, ry0, 1, 1, 1);
  if (style === "mansion" || style === "bank") {
    const bank = style === "bank", ph = bank ? 5.2 : Math.min(h, 6), out = bank ? 1.2 : 2.4, deep = bank ? 2.6 : 3;
    const us = bank ? [0, 1, 2, 3].map((i) => (i / 3 - 0.5) * fw * 0.65) : [-0.27, -0.09, 0.09, 0.27].map((u) => u * fw);
    const pw = fw * (bank ? 0.8 : 0.6), base = pt(f0, 0, deep / 2);
    D.add(P.box, 0xd8d0bc, base.x, 0.12, base.z, 0, ry0, 0, pw, 0.24, deep);
    // shared/town.ts puts the colliders at the same spots (at() there runs along +X/+Z: the sets are symmetric)
    for (const u of us) { const q = pt(f0, u, out); K("column", 0xffffff, q.x, 0, q.z, 0, bank ? 1 : 0.857, ph / 5.2, bank ? 1 : 0.857); }
    K("portico", 0xffffff, door.x, ph, door.z, ry0, pw, Math.min(2, Math.max(1, pw * 0.12)), deep);
  }
  if (style === "police") K("lightbar", 0xffffff, b.x, h + 0.05, b.z, ry0, 1, 1, 1);
  if (style === "gas") {
    let cx = 0, cz = 0, n = 0;
    for (const p of TOWN_PROPS) if (p.kind === "canopyPost" && Math.abs(p.x - b.x) < 45 && Math.abs(p.z - b.z) < 45) { cx += p.x; cz += p.z; n++; }
    if (n === 4) K("canopy", 0xffffff, cx / n, 0, cz / n, 0, 1, 1, 1);
  }
  // neon outline on strip buildings: tubes on the corner pilasters' outer edges and along the parapet coping
  if (b.neon && (b.district === "strip" || style === "hotel" || b.district === "plaza")) {
    const col = new Color(b.signColor ?? "#ff3fbf").getHex();
    for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) G.add(P.box, col, cx + Math.sign(cx - b.x) * 0.27, h / 2, cz + Math.sign(cz - b.z) * 0.27, 0, 0, 0, 0.1, h, 0.1);
    G.boxMM(col, x0, h + 1.07, z1 - 0.04, x1, h + 1.19, z1 + 0.06);
    G.boxMM(col, x0, h + 1.07, z0 - 0.06, x1, h + 1.19, z0 + 0.04);
  }
  return true;
}

/** Hidden walls just inside the kit walls (inset by `inset`): they cast the building's shadow (kit pools don't). */
function shadowBox(B: Sink, b: TownBuilding, inset: number, top: number) {
  const x0 = b.x - b.w / 2 + inset, x1 = b.x + b.w / 2 - inset, z0 = b.z - b.d / 2 + inset, z1 = b.z + b.d / 2 - inset, c = 0x808080;
  B.quad(c, [[x0, 0, z1], [x1, 0, z1], [x1, top, z1], [x0, top, z1]]);
  B.quad(c, [[x1, 0, z1], [x1, 0, z0], [x1, top, z0], [x1, top, z1]]);
  B.quad(c, [[x1, 0, z0], [x0, 0, z0], [x0, top, z0], [x1, top, z0]]);
  B.quad(c, [[x0, 0, z0], [x0, 0, z1], [x0, top, z1], [x0, top, z0]]);
}

/** AC units and a water tank on flat roofs (kept 1.8 m clear of the parapet), a mast on towers. */
function roofGear(K: KitPut, D: Sink, G: Sink, b: TownBuilding, rnd: () => number) {
  const y = b.h + 0.05, mx = b.w / 2 - 1.8, mz = b.d / 2 - 1.8;
  if (mx <= 0 || mz <= 0) return;
  const at = (fx: number, fz: number) => ({ x: b.x + Math.max(-mx, Math.min(mx, fx * b.w)), z: b.z + Math.max(-mz, Math.min(mz, fz * b.d)) });
  const area = b.w * b.d, nAc = area > 150 ? 2 + (b.seed % 2) : area > 40 ? 1 : 0;
  ([[-0.25, 0.2], [0.2, -0.25], [0.25, 0.25]] as const).slice(0, nAc).forEach(([fx, fz]) => { const p = at(fx, fz); K("ac", 0xffffff, p.x, y, p.z, rnd() < 0.5 ? 0 : Math.PI / 2, 1, 1, 1); });
  const tank = b.style === "apartment" ? b.seed % 2 === 0 : (b.style === "tower" || b.style === "hotel" || b.style === "office") && b.seed % 3 === 0;
  if (tank && b.w >= 8 && b.d >= 8) { const p = at(-0.22, -0.22); K("tank", 0xffffff, p.x, y, p.z, 0, 1, 1, 1); }
  if (b.style === "tower" && b.h > 14) {
    D.add(P.cyl6, 0xb0b0b8, b.x, b.h + 6, b.z, 0, 0, 0, 0.12, 12, 0.12);
    G.add(P.sph, 0xff2040, b.x, b.h + 12.2, b.z, 0, 0, 0, 0.35);
  }
}

