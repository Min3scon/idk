// The opening film's casino set (ticket C1): a self-contained night-time corner of The House, built far off the
// island so it never collides with the real casino (ticket 19 rebuilds that). Only what the lens sees: a carpeted
// room with slot machines, bokeh lights and the THE HOUSE neon, the roulette table with its own wheel, ball and
// chip pile, and Big Sal's velvet booth. Lit by the casino's own lights (the film tells the world it's indoors).
// About 20 draw calls; built when the film starts and disposed when it ends.
import {
  AdditiveBlending, BoxGeometry, BackSide, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, Float32BufferAttribute,
  Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Points, PointsMaterial, RepeatWrapping, SphereGeometry, SRGBColorSpace,
  TorusGeometry, type Material,
} from "three";
import { toon } from "../world/materials";
import { createCat, type Cat } from "./cat";

/** Where the set stands in the world: off the island, past every realm (interiors sit at x 3800+). */
export const SET = { x: -6000, z: -6000 };
export const TABLE_Y = 0.86;
/** The wheel's centre (set-local) and the radii the ball runs on. */
export const WHEEL = { x: -1.35, y: TABLE_Y + 0.14, z: 0, r: 0.5, rim: 0.43, pocket: 0.33 };
/** European wheel order; the film's ball lands on 0, The House's pocket. */
const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
/** Wheel-local angle of pocket 0's centre (the texture puts pocket k at k * 2PI/37 from +x, counter-clockwise from above). */
export const ZERO_ANGLE = Math.PI / 37;
/** Big Sal's velvet sofa (set-local), turned to face the roulette table. */
export const BOOTH = { x: -4.4, z: -5.0, ry: Math.atan2(4.4, 5.0) };

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const wheelTex = () => canvas(1024, 1024, (g) => {
  g.scale(2, 2); // drawn at 512, stored at 1024 so the numbers read in the zero insert
  const c = 256, n = ORDER.length, step = (Math.PI * 2) / n;
  g.fillStyle = "#3a1f14"; g.fillRect(0, 0, 512, 512);
  for (let k = 0; k < n; k++) {
    const v = ORDER[k], a0 = -k * step, a1 = a0 - step; // canvas y is down: negate so the wheel reads counter-clockwise from above
    g.beginPath(); g.moveTo(c, c); g.arc(c, c, 250, a1, a0); g.closePath();
    g.fillStyle = v === 0 ? "#1f9a4a" : RED.has(v) ? "#c8202e" : "#15121a"; g.fill();
    g.strokeStyle = "#d9b45a"; g.lineWidth = 3; g.stroke();
    g.save(); g.translate(c, c); g.rotate(a0 - step / 2 + Math.PI / 2);
    g.fillStyle = "#fff4dc"; g.font = `bold ${v ? 22 : 30}px sans-serif`; g.textAlign = "center"; g.fillText(String(v), 0, -220);
    g.restore();
  }
  g.beginPath(); g.arc(c, c, 150, 0, Math.PI * 2); g.fillStyle = "#6b3a1e"; g.fill();
  g.lineWidth = 10; g.strokeStyle = "#e6c26a"; g.stroke();
  for (let i = 0; i < 4; i++) { g.save(); g.translate(c, c); g.rotate((i * Math.PI) / 2); g.fillStyle = "#e6c26a"; g.fillRect(-8, -140, 16, 110); g.restore(); }
});

const feltTex = () => canvas(1024, 512, (g) => {
  g.fillStyle = "#13704a"; g.fillRect(0, 0, 1024, 512);
  g.strokeStyle = "#f3e7c4"; g.lineWidth = 5; g.fillStyle = "#f3e7c4"; g.textAlign = "center"; g.textBaseline = "middle";
  // the number grid on the right two thirds, 3 rows x 12; then RED / BLACK boxes below it
  const x0 = 340, y0 = 70, w = 52, h = 86;
  g.fillStyle = "#1f9a4a"; g.fillRect(x0 - 60, y0, 56, h * 3); g.strokeRect(x0 - 60, y0, 56, h * 3);
  g.fillStyle = "#f3e7c4"; g.font = "bold 34px sans-serif"; g.fillText("0", x0 - 32, y0 + h * 1.5);
  for (let col = 0; col < 12; col++) for (let row = 0; row < 3; row++) {
    const v = col * 3 + (3 - row), x = x0 + col * w, y = y0 + row * h;
    g.fillStyle = RED.has(v) ? "#c8202e" : "#15121a"; g.fillRect(x + 6, y + 14, w - 12, h - 28);
    g.strokeRect(x, y, w, h);
    g.fillStyle = "#fff4dc"; g.font = "bold 24px sans-serif"; g.fillText(String(v), x + w / 2, y + h / 2);
  }
  const by = y0 + h * 3 + 14;
  g.strokeRect(x0, by, w * 6, 90); g.strokeRect(x0 + w * 6, by, w * 6, 90);
  g.fillStyle = "#c8202e"; g.beginPath(); g.moveTo(x0 + w * 3, by + 14); g.lineTo(x0 + w * 4.4, by + 45); g.lineTo(x0 + w * 3, by + 76); g.lineTo(x0 + w * 1.6, by + 45); g.fill();
  g.fillStyle = "#15121a"; g.beginPath(); g.moveTo(x0 + w * 9, by + 14); g.lineTo(x0 + w * 10.4, by + 45); g.lineTo(x0 + w * 9, by + 76); g.lineTo(x0 + w * 7.6, by + 45); g.fill();
  g.fillStyle = "rgba(243,231,196,0.85)"; g.font = "bold 40px sans-serif"; g.fillText("THE HOUSE", 150, 120); g.font = "bold 22px sans-serif"; g.fillText("ALWAYS WINS", 150, 165);
});

const carpetTex = () => {
  const t = canvas(256, 256, (g) => {
    g.fillStyle = "#4a1430"; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = "#c99a3a"; g.lineWidth = 6;
    for (const [x, y] of [[0, 0], [128, 128], [256, 0], [0, 256], [256, 256]]) { g.beginPath(); g.moveTo(x, y - 60); g.lineTo(x + 60, y); g.lineTo(x, y + 60); g.lineTo(x - 60, y); g.closePath(); g.stroke(); }
    g.fillStyle = "#2b6f6a"; for (const [x, y] of [[128, 0], [0, 128], [256, 128], [128, 256]]) { g.beginPath(); g.arc(x, y, 16, 0, Math.PI * 2); g.fill(); }
  });
  t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(7, 7);
  return t;
};

const wallTex = () => {
  const t = canvas(256, 256, (g) => {
    g.fillStyle = "#2a1236"; g.fillRect(0, 0, 256, 256);
    g.fillStyle = "#351846"; for (let x = 0; x < 256; x += 64) g.fillRect(x, 0, 30, 256);
    g.fillStyle = "#b8862e"; g.fillRect(0, 196, 256, 8); // the wainscot rail
    g.fillStyle = "#1a0a22"; g.fillRect(0, 204, 256, 52);
  });
  t.wrapS = RepeatWrapping; t.repeat.set(10, 1);
  return t;
};

const signTex = () => canvas(1024, 256, (g) => {
  g.textAlign = "center"; g.textBaseline = "middle"; g.font = "bold 150px 'Bowlby One', Impact, sans-serif";
  g.shadowColor = "#ff4fa0"; g.shadowBlur = 40; g.fillStyle = "#ffd8ec";
  for (let i = 0; i < 3; i++) g.fillText("THE HOUSE", 512, 136);
  g.shadowBlur = 0; g.fillStyle = "#fff4fa"; g.fillText("THE HOUSE", 512, 136);
});

const dotTex = () => canvas(64, 64, (g) => {
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.45, "rgba(255,255,255,0.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
});

export interface CasinoSet {
  root: Group;
  /** Spins about its centre (rotation.y); the ball is placed in set space by the film. */
  wheel: Group;
  ball: Mesh;
  /** The crew's whole stack, pushed forward on the bet and raked away on the loss. */
  pile: Group;
  /** Sal's own pile in the booth (the crew's chips, later). */
  salPile: Group;
  /** Mr. Whiskers on the sofa beside Sal. */
  cat: Cat;
  dispose(): void;
}

export function createCasinoSet(): CasinoSet {
  const root = new Group();
  root.name = "film-set";
  root.position.set(SET.x, 0, SET.z);
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => (owned.push(x), x);
  const basic = (color: number, extra: ConstructorParameters<typeof MeshBasicMaterial>[0] = {}) => own(new MeshBasicMaterial({ color, toneMapped: false, ...extra }));
  const mesh = (geo: BufferGeometry, mat: Material, x = 0, y = 0, z = 0) => { const m = new Mesh(own(geo), mat); m.position.set(x, y, z); root.add(m); return m; };

  // ---- the room: 18 x 15 m, carpet, striped walls, a dark ceiling
  const floor = mesh(new PlaneGeometry(18, 15), toon(0xffffff, { map: own(carpetTex()), key: "film-carpet" }), 0, 0, 0.5);
  floor.rotation.x = -Math.PI / 2;
  const wallMat = own(toon(0xffffff, { map: own(wallTex()), key: "film-wall" }).clone());
  wallMat.side = BackSide;
  mesh(new BoxGeometry(18, 5.2, 15), wallMat, 0, 2.55, 0.5); // the floor face sits just under the carpet

  // ---- the neon on the back wall, a marquee frame of bulbs round it
  const sign = mesh(new PlaneGeometry(5.2, 1.3), basic(0xffffff, { map: own(signTex()), transparent: true }), 0, 3.5, -6.9);
  void sign;

  // ---- slot machines along the back and front walls (one instanced body, one instanced glowing screen)
  const spots: [number, number, number][] = [];
  for (let x = -8; x <= 8; x += 1.3) { if (Math.abs(x) > 3) spots.push([x, -6.45, 0]); spots.push([x, 7.45, Math.PI]); }
  for (let z = -5; z <= 6; z += 1.3) { spots.push([-8.45, z, Math.PI / 2]); spots.push([8.45, z, -Math.PI / 2]); }
  const bodies = new InstancedMesh(own(new BoxGeometry(0.9, 1.75, 0.75)), toon(0x5a2a6e), spots.length);
  const screens = new InstancedMesh(own(new PlaneGeometry(0.62, 0.5)), basic(0xffffff), spots.length);
  const o = new Object3D(), tint = new Color(), glowCols = [0xffc94a, 0xff5fa8, 0x4fe0d0, 0x9a7bff];
  spots.forEach(([x, z, ry], i) => {
    o.position.set(x, 0.875, z); o.rotation.set(0, ry, 0); o.updateMatrix(); bodies.setMatrixAt(i, o.matrix);
    o.position.set(x + Math.sin(ry) * 0.38, 1.22, z + Math.cos(ry) * 0.38); o.updateMatrix(); screens.setMatrixAt(i, o.matrix);
    screens.setColorAt(i, tint.setHex(glowCols[i % 4]));
  });
  root.add(bodies, screens);

  // ---- bokeh: soft out-of-focus lights round the room (one Points draw)
  const pts: number[] = [], cols: number[] = [];
  for (let i = 0; i < 90; i++) {
    const a = (i * 2.399963) % (Math.PI * 2), side = i % 4;
    const x = side === 0 ? -8 + (i * 0.37) % 16 : side === 1 ? 8.2 : side === 2 ? -8.2 : -8 + (i * 0.53) % 16;
    const z = side === 0 ? -6.6 : side === 3 ? 7.6 : -6 + ((i * 0.71) % 13);
    pts.push(x, 1.6 + ((Math.sin(a * 3) + 1) * 1.6), z);
    tint.setHex([0xffc060, 0xff6fb0, 0x6fe8ff, 0xfff0c8][i % 4]);
    cols.push(tint.r, tint.g, tint.b);
  }
  const bokehGeo = own(new BufferGeometry());
  bokehGeo.setAttribute("position", new Float32BufferAttribute(pts, 3));
  bokehGeo.setAttribute("color", new Float32BufferAttribute(cols, 3));
  root.add(new Points(bokehGeo, own(new PointsMaterial({ size: 0.55, map: own(dotTex()), vertexColors: true, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0.8 }))));

  // ---- chandeliers over the table: rings of glowing bulbs, and a warm pool of light on the felt
  const bulbs = new InstancedMesh(own(new SphereGeometry(0.07, 8, 6)), basic(0xffe2a0), 48);
  let b = 0;
  for (const [cx, cz] of [[-1.6, 0], [1.4, 0], [-4.4, -4.6]] as const) for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    o.position.set(cx + Math.cos(a) * 0.6, 4.1 + (k % 2) * 0.12, cz + Math.sin(a) * 0.6); o.rotation.set(0, 0, 0); o.updateMatrix(); bulbs.setMatrixAt(b++, o.matrix);
  }
  root.add(bulbs);
  for (const [cx, cz] of [[-1.6, 0], [1.4, 0], [-4.4, -4.6]] as const) mesh(new TorusGeometry(0.62, 0.04, 6, 24), toon(0xd9a740), cx, 4.15, cz).rotation.x = Math.PI / 2;
  const pool = mesh(new CircleGeometry(3.2, 32), basic(0xffb860, { transparent: true, opacity: 0.16, blending: AdditiveBlending, depthWrite: false }), 0, TABLE_Y + 0.02, 0);
  pool.rotation.x = -Math.PI / 2; pool.scale.set(1.25, 0.75, 1);

  // ---- the roulette table: a rounded wooden body, the felt, a padded rail, the wheel bowl at the left end
  const wood = toon(0x5a2c18), rail = toon(0x2a1410), gold = toon(0xe0b450);
  const body = mesh(new CylinderGeometry(1, 1, TABLE_Y - 0.06, 28), wood, 0, (TABLE_Y - 0.06) / 2, 0); body.scale.set(2.35, 1, 1.1);
  const top = mesh(new CylinderGeometry(1, 1, 0.06, 32), toon(0xffffff, { map: own(feltTex()), key: "film-felt" }), 0, TABLE_Y - 0.03, 0); top.scale.set(2.2, 1, 0.98);
  top.rotation.y = 0;
  const pad = mesh(new TorusGeometry(1, 0.07, 8, 40), rail, 0, TABLE_Y + 0.01, 0); pad.rotation.x = Math.PI / 2; pad.scale.set(2.25, 1.02, 1);
  mesh(new CylinderGeometry(WHEEL.r + 0.1, WHEEL.r + 0.06, 0.16, 32), wood, WHEEL.x, TABLE_Y + 0.05, WHEEL.z);
  const bowl = mesh(new TorusGeometry(WHEEL.r + 0.04, 0.045, 8, 40), gold, WHEEL.x, WHEEL.y + 0.02, WHEEL.z); bowl.rotation.x = Math.PI / 2;
  const wheel = new Group();
  wheel.position.set(WHEEL.x, WHEEL.y, WHEEL.z); // just above the wooden bowl's rim
  const disc = new Mesh(own(new CircleGeometry(WHEEL.r, 48)), toon(0xffffff, { map: own(wheelTex()), key: "film-wheel" }));
  disc.rotation.x = -Math.PI / 2;
  const cone = new Mesh(own(new CylinderGeometry(0.02, 0.09, 0.12, 12)), gold); cone.position.y = 0.06;
  const handle = new Mesh(own(new BoxGeometry(0.26, 0.025, 0.025)), gold); handle.position.y = 0.11;
  const handle2 = handle.clone(); handle2.rotation.y = Math.PI / 2;
  wheel.add(disc, cone, handle, handle2);
  root.add(wheel);
  const ball = mesh(new SphereGeometry(0.017, 12, 8), basic(0xfffdf4));

  // ---- chips: one instanced cylinder per pile, stacked in towers of red, black, gold and teal
  const chipGeo = own(new CylinderGeometry(0.055, 0.055, 0.022, 14));
  const pile = (towers: [number, number, number][], colours: number[]) => {
    const n = towers.reduce((s, t) => s + t[2], 0), g = new Group(), m = new InstancedMesh(chipGeo, toon(0xffffff), n);
    let i = 0;
    towers.forEach(([x, z, h], k) => { for (let j = 0; j < h; j++, i++) { o.position.set(x, j * 0.023 + 0.011, z); o.rotation.set(0, j, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, tint.setHex(colours[k % colours.length])); } });
    g.add(m);
    return g;
  };
  const towers: [number, number, number][] = [];
  for (let k = 0; k < 14; k++) towers.push([(k % 5) * 0.12 - 0.24, Math.floor(k / 5) * 0.12 - 0.12, 3 + ((k * 5) % 6)]); // low enough to see faces over
  const crewPile = pile(towers, [0xc8202e, 0x15121a, 0xe6c26a, 0x2fa79b, 0xf4f4f4]);
  crewPile.position.set(-0.3, TABLE_Y, 0.7);
  root.add(crewPile);

  // ---- Big Sal's booth: a velvet half-ring sofa, a little gold table with his own tall pile and a lamp
  // (sofa-local: +z faces the roulette table; Sal sits at BOOTH)
  const velvet = toon(0x8a1430), sofa = new Group();
  sofa.position.set(BOOTH.x, 0, BOOTH.z); sofa.rotation.y = BOOTH.ry;
  root.add(sofa);
  const part = (geo: BufferGeometry, mat: Material, x: number, y: number, z: number) => { const m = new Mesh(own(geo), mat); m.position.set(x, y, z); sofa.add(m); return m; };
  part(new BoxGeometry(2.4, 0.42, 0.8), velvet, 0, 0.21, -0.1);
  part(new BoxGeometry(2.4, 1.15, 0.3), velvet, 0, 0.58, -0.6);
  for (const x of [-1.3, 1.3]) part(new BoxGeometry(0.28, 0.66, 1.0), velvet, x, 0.33, -0.2);
  part(new CylinderGeometry(0.42, 0.14, 0.6, 16), gold, 0, 0.3, 0.85);
  part(new CylinderGeometry(0.03, 0.03, 0.4, 8), gold, 0.28, 0.8, 0.9);
  part(new SphereGeometry(0.11, 12, 8), basic(0xffd890), 0.28, 1.02, 0.9);
  const salPile = pile([[0, 0, 22], [0.12, 0, 18], [0.06, 0.1, 25], [-0.1, 0.08, 14]], [0xe6c26a, 0xc8202e, 0x15121a]);
  salPile.position.set(0.72, 0.42, -0.1); // the crew's chips, piled on the sofa beside him
  salPile.visible = false;
  sofa.add(salPile);
  // Mr. Whiskers curled up on Sal's other side: the cat whose name tag says OWNER (the story's villain, docs/spec/story.md)
  const cat = createCat();
  cat.root.position.set(-0.92, 0.42, -0.05);
  cat.root.rotation.y = 0.25; // lies along the seat, head by Sal, face to the table
  cat.root.scale.setScalar(0.8);
  sofa.add(cat.root);

  return {
    root, wheel, ball, pile: crewPile, salPile, cat,
    dispose() {
      root.removeFromParent();
      for (const x of owned) x.dispose();
      for (const m of [bodies, screens, bulbs]) m.dispose();
      cat.dispose();
    },
  };
}
