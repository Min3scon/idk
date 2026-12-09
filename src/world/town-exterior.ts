// The casino building seen from OUTSIDE: pastel (slightly tired) stucco walls with trim, a flat roof with rooftop AC units,
// and the south facade: big "LUCKY LOBBY" neon sign with chasing marquee bulbs, a canopy, red carpet and steps, a valet
// stand with a sleepy valet, potted palms and a "NO REFUNDS" plaque. The walls are skins wrapped around casino.ts's own
// walls (out to CASINO_SHELL), and the roof sits above casino.ts's ceiling, so nothing changes when seen from inside.
// Draw calls: 5 (detail, neon, sign atlas, marquee bulbs, sleepy "Zzz").
import { CanvasTexture, Group, Mesh, MeshBasicMaterial, RepeatWrapping, SRGBColorSpace, type Scene } from "three";
import { FLOOR } from "../../shared/layout";
import { canvasTex, glow, toon } from "./materials";
import { P, VB } from "./town-geo";

const SHELL = { minX: FLOOR.minX - 1.5, maxX: FLOOR.maxX + 1.5, minZ: FLOOR.minZ - 1.5, maxZ: FLOOR.maxZ + 3.4 };
const WALL_IN_Z = FLOOR.maxZ + 2.9; // outer face of casino.ts's south wall
const DOOR_HW = 3, DOOR_H = 3.2;
const TOP = 9.6, ROOF_Y = 9.0;

const C = {
  stucco: [0xf6c3b4, 0xf3bfae, 0xf8cbbb, 0xeeb8a8, 0xf5c7b9], mint: 0xbfe6cf, cream: 0xfff1d6, base: 0x6e4b63,
  crack: 0x8a5a5a, stain: 0xc99a8c, patch: 0xfbe0d2, roof: 0x6e6a7a, ac: 0xb8c7c2, acDark: 0x3a3f44,
  carpet: 0xc8102e, gold: 0xf2c230, marble: 0xeae2d6, marble2: 0xd9cfc2, red: 0xd7263d, white: 0xf5f0e6,
  pot: 0xc0582f, trunk: 0x8a5a2b, frond: 0x3f9b3a, frondDead: 0xa08a3a, skin: 0xf1b98a, dark: 0x1a1a1a,
  backing: 0x2a1240,
};

// tiny deterministic random so the "wear" is the same every load
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** Sign atlas: 512x512. Regions (px): sign 0,0,512,200 | plaque 0,256,256,128 | zzz 256,256,128,128 | fascia 0,400,512,64. */
function atlasTex(): CanvasTexture {
  return canvasTex(512, 512, (g) => {
    g.fillStyle = "#14061f"; g.fillRect(0, 0, 512, 200);
    g.textAlign = "center"; g.textBaseline = "middle";
    const neon = (txt: string, x: number, y: number, size: number, col: string, rot = 0) => {
      g.save(); g.translate(x, y); g.rotate(rot);
      g.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
      g.shadowColor = col; g.shadowBlur = 18; g.strokeStyle = col; g.lineWidth = 8; g.strokeText(txt, 0, 0);
      g.shadowBlur = 6; g.fillStyle = "#fffbe8"; g.fillText(txt, 0, 0);
      g.restore();
    };
    // LUCKY (one letter has given up and leans on its neighbour)
    const lx = [96, 176, 256, 336, 416], ly = "LUCKY";
    for (let i = 0; i < 5; i++) neon(ly[i], lx[i], 62, 92, "#ff3fbf", i === 3 ? 0.28 : 0);
    neon("LOBBY", 256, 152, 76, "#3ff6ff");
    // dice + stars
    g.shadowBlur = 0;
    for (const [x, y] of [[30, 150], [482, 150]]) {
      g.fillStyle = "#fff35c"; g.fillRect(x - 20, y - 20, 40, 40);
      g.fillStyle = "#14061f"; for (const [dx, dy] of [[-9, -9], [0, 0], [9, 9]]) { g.beginPath(); g.arc(x + dx, y + dy, 4, 0, 7); g.fill(); }
    }
    g.fillStyle = "#7dff5c"; g.font = "bold 18px sans-serif"; g.fillText("est. last tuesday", 256, 190);
    // plaque: tarnished brass
    g.fillStyle = "#b8902c"; g.fillRect(0, 256, 256, 128);
    g.strokeStyle = "#6a4a10"; g.lineWidth = 8; g.strokeRect(6, 262, 244, 116);
    g.fillStyle = "#3a2408"; g.font = "900 42px sans-serif"; g.fillText("NO", 128, 296); g.fillText("REFUNDS", 128, 336);
    g.font = "italic 16px sans-serif"; g.fillText("(or vibes)", 128, 366);
    // Zzz
    g.fillStyle = "#cfe8ff"; g.font = "900 56px sans-serif"; g.fillText("Z", 296, 350); g.font = "900 38px sans-serif"; g.fillText("z", 336, 312); g.font = "900 26px sans-serif"; g.fillText("z", 364, 284);
    // canopy fascia
    g.fillStyle = "#2a1240"; g.fillRect(0, 400, 512, 64);
    g.fillStyle = "#fff35c"; g.font = "900 40px sans-serif"; g.fillText("VALET-ISH PARKING", 256, 434);
  });
}

/** Marquee bulbs: three bulbs per tile; shifting the u offset one bulb at a time makes them chase. */
function bulbTex(): CanvasTexture {
  const t = canvasTex(96, 32, (g) => {
    g.fillStyle = "#2a1240"; g.fillRect(0, 0, 96, 32);
    ["#fff6b0", "#7a5a20", "#7a5a20"].forEach((c, i) => {
      g.fillStyle = c; g.beginPath(); g.arc(16 + i * 32, 16, 10, 0, 7); g.fill();
    });
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function createCasinoExterior(scene: Scene, quality: "low" | "high"): { root: Group; update(t: number, dt: number): void } {
  const high = quality === "high";
  const root = new Group();
  root.name = "casino-exterior";
  scene.add(root);
  seed = 7;
  const D = new VB(), N = new VB(), A = new VB(true), M = new VB(true), Zv = new VB(true);
  const S = SHELL, Z = S.maxZ;
  const box = (c: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => D.boxMM(c, x0, y0, z0, x1, y1, z1);
  const stucco = () => C.stucco[Math.floor(rnd() * C.stucco.length)];

  // ---- wall skins: panels between pilasters, each a slightly different tired pastel
  const PANEL = 4;
  // north / south faces run along x; west / east along z
  const runX = (z0: number, z1: number, face: number, skipDoor: boolean) => {
    for (let x = S.minX; x < S.maxX - 0.01; x += PANEL) {
      const x1 = Math.min(S.maxX, x + PANEL);
      if (skipDoor && x1 > -DOOR_HW && x < DOOR_HW) {
        if (x < -DOOR_HW) box(stucco(), x, 0, z0, -DOOR_HW, TOP, z1);
        if (x1 > DOOR_HW) box(stucco(), DOOR_HW, 0, z0, x1, TOP, z1);
        box(stucco(), Math.max(x, -DOOR_HW), DOOR_H, z0, Math.min(x1, DOOR_HW), TOP, z1);
      } else box(stucco(), x, 0, z0, x1, TOP, z1);
      // pilaster at each panel seam (not in the doorway)
      if (Math.abs(x) > DOOR_HW + 0.5) box(C.mint, x - 0.3, 0, face - 0.12, x + 0.3, TOP - 0.6, face + 0.12);
    }
  };
  const runZ = (x0: number, x1: number, face: number) => {
    for (let z = S.minZ; z < S.maxZ - 0.01; z += PANEL) {
      box(stucco(), x0, 0, z, x1, TOP, Math.min(S.maxZ, z + PANEL));
      box(C.mint, face - 0.12, 0, z - 0.3, face + 0.12, TOP - 0.6, z + 0.3);
    }
  };
  runX(S.minZ, FLOOR.minZ - 0.5, S.minZ, false);
  runX(WALL_IN_Z, S.maxZ, S.maxZ, true);
  runZ(S.minX, FLOOR.minX - 0.5, S.minX);
  runZ(FLOOR.maxX + 0.5, S.maxX, S.maxX);
  // base band + cornice + roof-edge trim, all four sides (thin outward boxes)
  const ring = (y0: number, y1: number, out: number, c: number) => {
    box(c, S.minX - out, y0, S.minZ - out, S.maxX + out, y1, S.minZ);
    box(c, S.minX - out, y0, S.minZ, S.minX, y1, S.maxZ + out);
    box(c, S.maxX, y0, S.minZ, S.maxX + out, y1, S.maxZ + out);
    if (y0 >= DOOR_H) box(c, S.minX - out, y0, S.maxZ, S.maxX + out, y1, S.maxZ + out);
    else for (const [a, b] of [[S.minX - out, -DOOR_HW], [DOOR_HW, S.maxX + out]]) box(c, a, y0, S.maxZ, b, y1, S.maxZ + out);
  };
  ring(0, 0.7, 0.15, C.base);
  ring(TOP - 0.6, TOP - 0.3, 0.35, C.cream);
  ring(TOP - 0.3, TOP, 0.2, C.mint);
  ring(TOP - 0.75, TOP - 0.62, 0.22, C.gold);
  // roof slab inside the parapet (sits above casino.ts's ceiling, so the interior never sees it)
  box(C.roof, S.minX + 0.3, ROOF_Y - 0.2, S.minZ + 0.3, S.maxX - 0.3, ROOF_Y, S.maxZ - 0.3);
  // wear and tear on the facades: cracks, peeling patches, drip stains under the roof edge
  for (let i = 0; i < 26; i++) {
    const side = i % 4, y = 1.5 + rnd() * 6, len = 0.8 + rnd() * 1.6, rot = (rnd() - 0.5) * 1.6;
    if (side < 2) {
      const z = side === 0 ? S.minZ - 0.02 : Z + 0.02, x = S.minX + 3 + rnd() * (S.maxX - S.minX - 6);
      if (side === 1 && Math.abs(x) < 9 && y > 4) continue; // keep the sign area clean
      if (i % 3 === 0) D.add(P.box, C.patch, x, y, z, 0, 0, rnd(), 0.9 + rnd(), 0.6 + rnd() * 0.6, 0.04);
      else D.add(P.box, C.crack, x, y, z, 0, 0, rot, 0.06, len, 0.04);
      D.add(P.box, C.stain, x + 1.3, TOP - 1.8, z, 0, 0, 0, 0.25, 1.6 + rnd() * 1.4, 0.03);
    } else {
      const x = side === 2 ? S.minX - 0.02 : S.maxX + 0.02, z = S.minZ + 3 + rnd() * (S.maxZ - S.minZ - 6);
      if (i % 3 === 0) D.add(P.box, C.patch, x, y, z, rnd(), 0, 0, 0.04, 0.6 + rnd() * 0.6, 0.9 + rnd());
      else D.add(P.box, C.crack, x, y, z, rot, 0, 0, 0.04, len, 0.06);
      D.add(P.box, C.stain, x, TOP - 1.8, z + 1.3, 0, 0, 0, 0.03, 1.6 + rnd() * 1.4, 0.25);
    }
  }
  // drainpipes at the front corners, one with a jaunty kink
  for (const sx of [-1, 1]) {
    const x = sx * (S.maxX - 0.6);
    D.add(P.cyl6, 0x9aa3a8, x, TOP / 2, Z + 0.25, 0, 0, sx > 0 ? 0 : 0.08, 0.12, TOP, 0.12);
    D.add(P.box, 0x9aa3a8, x, 0.15, Z + 0.5, 0, 0, 0, 0.3, 0.3, 0.6);
  }
  // back service door + bins hint on the north face
  box(0x5a6a72, -2, 0, S.minZ - 0.08, 0, 2.6, S.minZ); box(C.gold, -0.4, 1.2, S.minZ - 0.14, -0.2, 1.3, S.minZ - 0.08);
  N.add(P.box, 0xff3a3a, -1, 2.95, S.minZ - 0.1, 0, 0, 0, 1.2, 0.3, 0.06);

  // ---- rooftop: AC units (with drip stains), vents, a lost pigeon
  const acs: [number, number, number][] = [[-20, -10, 0], [-6, 6, 0.4], [14, -15, 0], [22, 9, 1.2], ...(high ? [[2, -20, 0.2], [-24, 14, 0]] as [number, number, number][] : [])];
  for (const [x, z, ry] of acs) {
    D.add(P.box, C.ac, x, ROOF_Y + 0.9, z, 0, ry, 0, 3, 1.8, 2.2);
    D.add(P.cyl10, C.acDark, x, ROOF_Y + 1.82, z, 0, 0, 0, 0.8, 0.05, 0.8);
    D.add(P.box, 0x6a6f74, x, ROOF_Y + 1.86, z, 0, ry + 0.5, 0, 1.5, 0.05, 0.12);
    D.add(P.box, 0x6a6f74, x, ROOF_Y + 1.86, z, 0, ry + 2.07, 0, 1.5, 0.05, 0.12);
    D.add(P.box, 0xc8c8cc, x + 0.6, ROOF_Y + 1.2, z + Math.cos(ry) * 1.12, 0, ry, 0, 0.8, 0.5, 0.03); // duct tape patch
    D.add(P.box, C.acDark, x, ROOF_Y + 0.12, z, 0, ry, 0, 3.2, 0.24, 2.4);
  }
  for (const [x, z] of [[-12, -4], [6, -8], [26, -20]]) {
    D.add(P.cyl6, 0x8c8c94, x, ROOF_Y + 0.7, z, 0, 0, 0, 0.3, 1.4, 0.3);
    D.add(P.cone6, 0x8c8c94, x, ROOF_Y + 1.6, z, 0, 0, 0, 0.5, 0.4, 0.5);
  }
  D.add(P.sph, C.white, -5.6, ROOF_Y + 2.1, 6, 0, 0, 0, 0.25, 0.22, 0.32); // pigeon on an AC
  D.add(P.sph, C.white, -5.6, ROOF_Y + 2.35, 6.2, 0, 0, 0, 0.14);
  D.add(P.cone4, 0xff8c1a, -5.6, ROOF_Y + 2.33, 6.38, Math.PI / 2, 0, 0, 0.05, 0.12, 0.05);

  // ---- south facade: door surround, steps, red carpet
  box(C.gold, -DOOR_HW - 0.25, 0, Z, -DOOR_HW, DOOR_H + 0.25, Z + 0.25);
  box(C.gold, DOOR_HW, 0, Z, DOOR_HW + 0.25, DOOR_H + 0.25, Z + 0.25);
  box(C.gold, -DOOR_HW - 0.25, DOOR_H, Z, DOOR_HW + 0.25, DOOR_H + 0.25, Z + 0.25);
  // doorway floor (between casino carpet and the steps)
  box(C.carpet, -DOOR_HW, 0, FLOOR.maxZ + 2.4, DOOR_HW, 0.012, Z);
  // three shallow marble steps (low enough to just walk over)
  const steps = [[Z, Z + 2.0, 0.09, 5.5], [Z + 2.0, Z + 2.8, 0.06, 6.0], [Z + 2.8, Z + 3.6, 0.03, 6.5]];
  steps.forEach(([z0, z1, h, hw], i) => {
    box(i % 2 ? C.marble2 : C.marble, -hw, 0, z0, hw, h, z1);
    box(C.carpet, -1.6, h, z0, 1.6, h + 0.012, z1);
    box(C.gold, -1.75, h, z0, -1.6, h + 0.014, z1); box(C.gold, 1.6, h, z0, 1.75, h + 0.014, z1);
  });
  const carpetEnd = 52;
  box(C.carpet, -1.6, 0, Z + 3.6, 1.6, 0.025, carpetEnd);
  box(C.gold, -1.75, 0, Z + 3.6, -1.6, 0.028, carpetEnd); box(C.gold, 1.6, 0, Z + 3.6, 1.75, 0.028, carpetEnd);
  D.add(P.cyl10, C.carpet, 0, 0.16, carpetEnd + 0.1, 0, 0, Math.PI / 2, 0.16, 3.2, 0.16); // rolled end
  // velvet ropes flanking the first stretch of carpet
  for (const sx of [-1, 1]) for (let z = Z + 4.5; z <= Z + 12.5; z += 4) {
    D.add(P.cyl6, C.gold, sx * 2.3, 0.5, z, 0, 0, 0, 0.06, 1.0, 0.06);
    D.add(P.sph, C.gold, sx * 2.3, 1.02, z, 0, 0, 0, 0.1);
    D.add(P.cyl10, C.gold, sx * 2.3, 0.04, z, 0, 0, 0, 0.22, 0.08, 0.22);
    if (z + 4 <= Z + 12.5) D.add(P.cyl6, 0x8a1030, sx * 2.3, 0.85, z + 2, Math.PI / 2, 0, 0, 0.04, 4, 0.04);
  }

  // ---- canopy over the doors (on the town's posts at x ±7, z 32)
  const cz0 = Z, cz1 = 33, cy = 5;
  box(C.cream, -7.6, cy - 0.2, cz0, 7.6, cy + 0.2, cz1);
  for (let i = 0; i < 8; i++) box(i % 2 ? C.white : C.red, -7.6 + i * 1.9, cy + 0.2, cz0, -7.6 + (i + 1) * 1.9, cy + 0.32, cz1); // stripes on top
  box(0x2a1240, -7.7, cy - 0.35, cz1, 7.7, cy + 0.35, cz1 + 0.12); // fascia
  for (const sx of [-1, 1]) box(0x2a1240, sx > 0 ? 7.6 : -7.7, cy - 0.35, cz0, sx > 0 ? 7.7 : -7.6, cy + 0.35, cz1);
  for (const x of [-5, -2.5, 0, 2.5, 5]) for (const z of [27.5, 30.5]) N.add(P.disc, 0xffe2a0, x, cy - 0.21, z, Math.PI / 2, 0, 0, 0.3, 0.3, 1);

  // ---- big neon sign on the facade above the canopy
  const sx0 = -7.7, sx1 = 7.7, sy0 = 6.4, sy1 = 12.4, sz = Z + 0.5;
  box(C.backing, sx0 - 0.4, sy0 - 0.3, Z, sx1 + 0.4, sy1 + 0.3, sz - 0.02);
  for (const x of [-5, 5]) box(0x4a4a52, x - 0.12, TOP, Z - 1.5, x + 0.12, sy1 + 0.2, Z - 1.2); // braces on the roof
  N.add(P.box, 0xff3fbf, 0, sy0 - 0.33, sz - 0.02, 0, 0, 0, sx1 - sx0 + 0.9, 0.08, 0.06);
  N.add(P.box, 0x3ff6ff, 0, sy1 + 0.33, sz - 0.02, 0, 0, 0, sx1 - sx0 + 0.9, 0.08, 0.06);
  const uv = (px: number, py: number, w: number, h: number) => {
    const u0 = px / 512, u1 = (px + w) / 512, v1 = 1 - py / 512, v0 = 1 - (py + h) / 512;
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  };
  const face = (V: VB, x0: number, y0: number, x1: number, y1: number, z: number, r: number[][]) =>
    V.quad(0xffffff, [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], r);
  face(A, sx0, sy0, sx1, sy1, sz, uv(0, 0, 512, 200));
  face(A, -3.6, cy - 0.3, 3.6, cy + 0.3, cz1 + 0.13, uv(0, 400, 512, 64));
  face(A, DOOR_HW + 0.55, 1.4, DOOR_HW + 1.75, 2.0, Z + 0.03, uv(0, 256, 256, 128)); // NO REFUNDS plaque

  // marquee chase bulbs around the sign and along the canopy fascia
  const BULB = 0.42; // metres per bulb
  const seg = (ax: number, ay: number, bx: number, by: number, z: number, w: number, u0: number) => {
    const len = Math.hypot(bx - ax, by - ay), nx = (-(by - ay) / len) * w / 2, ny = ((bx - ax) / len) * w / 2, u1 = u0 + len / (BULB * 3);
    M.quad(0xffffff, [[ax - nx, ay - ny, z], [bx - nx, by - ny, z], [bx + nx, by + ny, z], [ax + nx, ay + ny, z]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]]);
    return u1;
  };
  {
    const x0 = sx0 - 0.2, x1 = sx1 + 0.2, y0 = sy0 - 0.12, y1 = sy1 + 0.12, z = sz + 0.02;
    let u = 0;
    u = seg(x0, y0, x1, y0, z, 0.36, u); u = seg(x1, y0, x1, y1, z, 0.36, u);
    u = seg(x1, y1, x0, y1, z, 0.36, u); seg(x0, y1, x0, y0, z, 0.36, u);
    seg(-7.6, cy - 0.2, -3.8, cy - 0.2, cz1 + 0.13, 0.26, 0); seg(3.8, cy - 0.2, 7.6, cy - 0.2, cz1 + 0.13, 0.26, 0);
    seg(-7.6, cy + 0.2, -3.8, cy + 0.2, cz1 + 0.13, 0.26, 0); seg(3.8, cy + 0.2, 7.6, cy + 0.2, cz1 + 0.13, 0.26, 0);
  }

  // ---- valet stand + very sleepy valet (stand sits over the town's valet prop at (5, 29.5))
  {
    const vx = 5, vz = 29.5;
    box(C.red, vx - 0.5, 0, vz - 0.4, vx + 0.5, 1.25, vz + 0.4);
    box(C.gold, vx - 0.55, 1.25, vz - 0.45, vx + 0.55, 1.35, vz + 0.45);
    box(0x3a2414, vx - 0.3, 0.5, vz + 0.41, vx + 0.3, 1.0, vz + 0.44); // key board
    for (let i = 0; i < 4; i++) D.add(P.box, C.gold, vx - 0.2 + i * 0.13, 0.75, vz + 0.46, 0, 0, 0, 0.04, 0.12, 0.02);
    D.add(P.cyl6, C.gold, vx + 0.4, 1.55, vz, 0, 0, 0, 0.03, 0.4, 0.03); // lamp
    N.add(P.sph, 0xffe2a0, vx + 0.4, 1.8, vz, 0, 0, 0, 0.1);
    // valet on a stool beside it, slumped forward, cap askew
    const px = vx + 1.0, pz = vz - 0.1;
    D.add(P.cyl6, 0x3a3a44, px, 0.3, pz, 0, 0, 0, 0.25, 0.6, 0.25);
    D.add(P.cyl10, 0x6a4a2a, px, 0.62, pz, 0, 0, 0, 0.3, 0.06, 0.3);
    for (const s of [-1, 1]) {
      D.add(P.box, 0x22222a, px + s * 0.12, 0.7, pz + 0.2, 0, 0, 0, 0.16, 0.14, 0.45); // thighs
      D.add(P.box, 0x22222a, px + s * 0.12, 0.35, pz + 0.42, 0, 0, 0, 0.14, 0.6, 0.14); // shins
      D.add(P.box, C.dark, px + s * 0.12, 0.05, pz + 0.48, 0, 0, 0, 0.16, 0.1, 0.26);
    }
    D.add(P.box, C.red, px, 1.05, pz + 0.05, 0.35, 0, 0, 0.5, 0.65, 0.32); // slumped jacket
    for (let i = 0; i < 3; i++) D.add(P.sph, C.gold, px, 0.88 + i * 0.13, pz + 0.24 + i * 0.045, 0, 0, 0, 0.03);
    D.add(P.box, C.red, px, 0.95, pz + 0.3, 0, 0, 0, 0.62, 0.14, 0.16); // folded arms
    D.add(P.sph, C.skin, px + 0.06, 1.45, pz + 0.3, 0.5, 0, 0.3, 0.2, 0.22, 0.2); // head, nodding
    for (const s of [-1, 1]) D.add(P.box, C.dark, px + 0.06 + s * 0.07, 1.44, pz + 0.48, 0, 0, 0.1, 0.08, 0.015, 0.02); // shut eyes
    D.add(P.sph, 0x7a2a2a, px + 0.06, 1.34, pz + 0.47, 0, 0, 0, 0.035, 0.03, 0.02); // open mouth
    D.add(P.cyl10, C.red, px + 0.04, 1.65, pz + 0.24, 0.5, 0, 0.45, 0.17, 0.16, 0.17); // bellhop cap
    D.add(P.cyl10, C.gold, px + 0.03, 1.6, pz + 0.26, 0.5, 0, 0.45, 0.175, 0.04, 0.175);
    // Zzz (bobs above his head)
    face(Zv, -0.35, -0.35, 0.35, 0.35, 0, uv(256, 256, 128, 128));
  }

  // ---- potted palms either side of the doors (one doing noticeably worse)
  for (const sx of [-1, 1]) {
    const x = sx * 5.8, z = Z + 0.9, sad = sx > 0;
    D.add(P.cyl10, C.pot, x, 0.45, z, 0, 0, 0, 0.55, 0.9, 0.55);
    D.add(P.cyl10, 0x8a3a1f, x, 0.92, z, 0, 0, 0, 0.6, 0.1, 0.6);
    D.add(P.cyl10, 0x3a2414, x, 0.93, z, 0, 0, 0, 0.5, 0.04, 0.5);
    let tx = x, ty = 0.95;
    for (let i = 0; i < 4; i++) { const lean = sx * (sad ? 0.12 : 0.05) * i; D.add(P.cyl6, i % 2 ? C.trunk : 0x7a4a22, tx + lean * 0.5, ty + 0.35, z, 0, 0, -lean, 0.12 - i * 0.012, 0.72, 0.12 - i * 0.012); tx += lean * 0.7; ty += 0.68; }
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2, droop = sad ? 1.1 : 0.55;
      D.add(P.box, sad && i % 3 === 0 ? C.frondDead : C.frond, tx + Math.sin(a) * 0.7, ty - 0.1 - droop * 0.35, z + Math.cos(a) * 0.7, Math.cos(a) * droop, 0, -Math.sin(a) * droop, 0.35, 0.04, 1.5);
    }
  }

  // ---- meshes
  const detail = new Mesh(D.build(), toon(0xffffff, { vertexColors: true }));
  const neon = new Mesh(N.build(), glow(0xffffff, { vertexColors: true }));
  const atlas = atlasTex();
  const signMat = new MeshBasicMaterial({ map: atlas, toneMapped: false });
  const sign = new Mesh(A.build(), signMat);
  const bulbs = bulbTex();
  const marquee = new Mesh(M.build(), new MeshBasicMaterial({ map: bulbs, toneMapped: false }));
  const zzz = new Mesh(Zv.build(), new MeshBasicMaterial({ map: atlas, transparent: true, depthWrite: false, toneMapped: false }));
  zzz.position.set(6.3, 2.0, 29.8);
  detail.castShadow = high; detail.receiveShadow = high;
  root.add(detail, neon, sign, marquee, zzz);

  let step = -1, flick = 0;
  return {
    root,
    update(t: number, dt: number) {
      const s = Math.floor(t * 7) % 3;
      if (s !== step) { step = s; bulbs.offset.x = -s / 3; }
      // the neon buzzes now and then
      flick -= dt;
      if (flick < -2 - (Math.sin(t * 1.7) + 1) * 2) flick = 0.12;
      signMat.color.setScalar(flick > 0 ? (Math.sin(t * 90) > 0 ? 0.45 : 1) : 1);
      const k = (t * 0.5) % 1;
      zzz.position.y = 1.9 + k * 0.6;
      zzz.position.x = 6.3 + Math.sin(t * 2) * 0.08;
      zzz.scale.setScalar(0.6 + k * 0.6);
    },
  };
}
