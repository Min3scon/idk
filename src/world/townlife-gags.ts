// Street gags (cosmetic only, no money): hot-dog cart, fortune machine, payphone with eternal hold music, an ATM
// that says "lol", a wishing fountain, a busker, a bus stop where the bus never comes, a newspaper box.
// Draw calls: statics are merged by the caller (toon + glow); one atlas mesh for signs (the bus-stop timer is
// redrawn into the atlas once a second) and one InstancedMesh of fountain droplets + the tossed coin.
import { BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from "three";
import { PALETTE as P, canvasTex, glow, toon } from "./materials";
import { addAt, lines, merged, type Parts } from "./townlife-geo";
import { flat, type ModelName } from "../assets/models";
import type { Spot } from "./townlife-peds";
import { addOverhead } from "./camera-collide";

const B = new BoxGeometry(1, 1, 1), S = new SphereGeometry(1, 12, 8), C = new CylinderGeometry(1, 1, 1, 16), CO = new ConeGeometry(1, 1, 12), TO = new TorusGeometry(1, 0.18, 8, 24);

export type GagKind = "hotdog" | "fortune" | "payphone" | "atm" | "fountain" | "busker" | "busstop" | "news";
export interface Interactable { id: string; x: number; z: number; r: number; label: string; onUse(): string }

const AT = 512;
type Rect = [number, number, number, number];
const R: Record<string, Rect> = {
  hotdog: [0, 0, 256, 64], fortune: [256, 0, 256, 64], bus: [0, 64, 256, 64], timer: [256, 64, 256, 64],
  atm: [0, 128, 128, 64], lol: [128, 128, 128, 64], phone: [256, 128, 128, 64], news: [384, 128, 128, 64],
  fountain: [0, 192, 512, 64], tips: [0, 256, 128, 64],
};

/** A plane (w x h, facing +Z of the prop) textured with atlas rect `r`, placed in prop-local coords. */
function quad(parts: Parts, r: Rect, sp: Spot, x: number, y: number, z: number, w: number, h: number, ry = 0, rx = 0) { // rx: tilt after the turn
  const g = new PlaneGeometry(w, h).toNonIndexed();
  const uv = g.getAttribute("uv") as BufferAttribute, i = 1.5 / AT;
  const u0 = r[0] / AT + i, u1 = (r[0] + r[2]) / AT - i, v1 = 1 - r[1] / AT - i, v0 = 1 - (r[1] + r[3]) / AT + i;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
  const c = Math.cos(sp.ry), s = Math.sin(sp.ry);
  g.applyMatrix4(new Matrix4().compose(new Vector3(sp.x + x * c + z * s, y, sp.z - x * s + z * c), new Quaternion().setFromEuler(new Euler(rx, sp.ry + ry, 0, "YXZ")), new Vector3(1, 1, 1)));
  g.deleteAttribute("normal"); g.computeVertexNormals();
  parts.push(g);
}

export function createGags(spots: Partial<Record<GagKind, Spot>>, stat: Parts, glowP: Parts) {
  const group = new Group(); group.name = "town-gags";
  const interactables: Interactable[] = [];
  const signs: Parts = [];
  const t0 = { now: 0 };
  const sit = (k: GagKind, f: (sp: Spot) => void) => { const sp = spots[k]; if (sp) f(sp); };
  const put = (sp: Spot, parts: Parts, geo: BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
    addAt(parts, geo, color, sp.x, sp.z, sp.ry, x, y, z, rx, ry, rz, sx, sy, sz);
  const inter = (id: string, sp: Spot, label: string, r: number, say: () => string, extra?: () => void) =>
    interactables.push({ id, x: sp.x, z: sp.z, r, label, onUse() { extra?.(); return say(); } });
  const glassP: Parts = [];
  /** A gag's Blender model (assets-src/prop/<name>.py, ticket A6) merged into the statics at the spot; false until it loads. */
  const glb = (sp: Spot, name: ModelName) => {
    const f = flat(name);
    if (!f) return false;
    const m = new Matrix4().compose(new Vector3(sp.x, 0, sp.z), new Quaternion().setFromEuler(new Euler(0, sp.ry, 0)), new Vector3(1, 1, 1));
    for (const [g, out] of [[f.toon, stat], [f.glow, glowP], [f.glass, glassP]] as const) if (g) out.push(g.clone().applyMatrix4(m));
    return true;
  };

  // ---- hot-dog cart
  sit("hotdog", (sp) => {
    if (!glb(sp, "prop/hotdog")) { // the Blender model; these primitives until it loads
      put(sp, stat, B, 0xd8d8e0, 0, 0.75, 0, 0, 0, 0, 1.8, 0.8, 0.9);
      put(sp, stat, B, P.red, 0, 0.75, 0.46, 0, 0, 0, 1.82, 0.3, 0.02);
      for (const s of [-1, 1]) put(sp, stat, C, 0x222222, s * 0.6, 0.25, 0, 0, 0, Math.PI / 2, 0.25, 0.95, 0.25);
      put(sp, stat, C, 0x888888, 0, 1.9, 0, 0, 0, 0, 0.04, 2.1, 0.04);
      for (let k = 0; k < 8; k++) put(sp, stat, CO, k % 2 ? P.yellow : P.red, 0, 2.9, 0, 0, (k / 8) * Math.PI * 2, 0, 1.3, 0.5, 1.3); // striped-ish umbrella
      put(sp, stat, CO, P.red, 0, 2.9, 0, 0, 0, 0, 1.31, 0.5, 1.31);
      // the giant hot dog mascot on top of the cart
      put(sp, stat, C, 0xe8b060, 0, 1.3, 0, 0, 0, Math.PI / 2, 0.22, 1.2, 0.22);
      put(sp, stat, C, 0xc0482a, 0, 1.42, 0, 0, 0, Math.PI / 2, 0.14, 1.5, 0.14);
      put(sp, stat, B, P.yellow, 0, 1.58, 0, 0, 0, 0.2, 1.0, 0.03, 0.06);
    }
    quad(signs, R.hotdog, sp, 0, 0.8, 0.475, 1.6, 0.4);
    const say = lines([
      "One hot dog. It is warm. It is a dog-shaped mystery. Delicious.",
      "The vendor hands you a hot dog and whispers: \"don't ask what's in it.\"",
      "Extra mustard! The mustard is also hot. You regret nothing.",
      "Sold out. Of buns. Here's a sausage in a napkin.",
      "The hot dog winks at you. Probably steam.",
    ]);
    inter("town-hotdog", sp, "Buy a hot dog", 2.6, say);
  });

  // ---- fortune machine
  sit("fortune", (sp) => {
    if (!glb(sp, "prop/fortune")) { // the Blender model; these primitives until it loads
      put(sp, stat, B, P.purple, 0, 1.0, 0, 0, 0, 0, 1.0, 2.0, 0.8);
      put(sp, stat, B, P.gold, 0, 2.05, 0, 0, 0, 0, 1.1, 0.12, 0.9);
      put(sp, stat, B, P.deepPurple, 0, 1.55, 0.3, 0, 0, 0, 0.8, 0.7, 0.25);
      put(sp, glowP, S, 0x9ad8ff, 0, 1.45, 0.3, 0, 0, 0, 0.22);
      put(sp, stat, S, P.skin, 0, 1.78, 0.25, 0, 0, 0, 0.16); // the fortune teller's head
      put(sp, stat, S, P.red, 0, 1.93, 0.25, 0, 0, 0, 0.17, 0.12, 0.17); // turban
    }
    quad(signs, R.fortune, sp, 0, 0.9, 0.41, 0.9, 0.24);
    const say = lines([
      "Your fortune: \"You will walk somewhere. Possibly here.\"",
      "Your fortune: \"Luck is just skill that forgot to show up.\"",
      "Your fortune: \"Beware of pigeons wearing sunglasses.\"",
      "Your fortune: \"A bus is coming.\" (It is not.)",
      "Your fortune: \"Error 404: future not found. Try again tomorrow.\"",
      "Your fortune: \"You will meet a tall dark stranger. It's a lamppost.\"",
    ]);
    inter("town-fortune", sp, "Ask the Fortune-O-Tron", 2.2, say);
  });

  // ---- payphone
  sit("payphone", (sp) => {
    if (!glb(sp, "prop/payphone")) { // the Blender model; these primitives until it loads
      put(sp, stat, C, 0x777777, 0, 1.0, 0, 0, 0, 0, 0.06, 2.0, 0.06);
      put(sp, stat, B, 0x2a6ad0, 0, 1.5, 0.12, 0, 0, 0, 0.5, 0.8, 0.25);
      put(sp, stat, B, 0x111111, -0.18, 1.5, 0.27, 0, 0, 0.2, 0.08, 0.36, 0.08);
      put(sp, stat, B, 0xbbbbbb, 0.06, 1.5, 0.26, 0, 0, 0, 0.22, 0.3, 0.02);
      put(sp, stat, B, 0x2a6ad0, 0, 2.05, 0.12, 0, 0, 0, 0.7, 0.1, 0.5);
    }
    quad(signs, R.phone, sp, 0, 1.97, 0.38, 0.6, 0.18);
    const say = lines([
      "♪ Dee-doo-dee-doo... Your call is important to us. ♪",
      "♪ Hold music intensifies. ♪ \"You are caller number... 9,000.\"",
      "♪ The same 4 seconds of saxophone, forever. ♪",
      "\"Please hold.\" ♪ ...you have been holding for longer than this phone has existed.",
      "♪ A tiny voice: \"is this the pizza place?\" Click. More hold music. ♪",
    ]);
    inter("town-payphone", sp, "Use the payphone", 2, say);
  });

  // ---- ATM
  sit("atm", (sp) => {
    if (!glb(sp, "prop/gagatm")) { // the Blender model (ticket A7); these primitives until it loads
      put(sp, stat, B, 0x5a6070, 0, 0.95, 0, 0, 0, 0, 0.9, 1.9, 0.7);
      put(sp, stat, B, 0x3a3f4a, 0, 1.25, 0.33, -0.3, 0, 0, 0.7, 0.5, 0.1);
      put(sp, stat, B, 0x22252c, 0, 0.9, 0.36, 0, 0, 0, 0.5, 0.05, 0.03);
    }
    quad(signs, R.lol, sp, 0, 1.27, 0.378, 0.5, 0.28); // inside the screen's neon rim
    quad(signs, R.atm, sp, 0, 1.79, 0.364, 0.62, 0.22); // on the teal header
    const say = lines(["lol", "lmao even", "Insufficient funds. Also insufficient vibes.", "ha. no.", "Card declined. Card also judged.", "Have you tried winning?"]);
    inter("town-atm", sp, "Use the ATM", 1.8, say);
  });

  // ---- fountain (wishing coin + droplets)
  const drops = new InstancedMesh(new SphereGeometry(0.07, 6, 4), glow(0xffffff), 25);
  drops.instanceMatrix.setUsage(DynamicDrawUsage); drops.frustumCulled = false;
  const dc = new Color();
  for (let k = 0; k < 25; k++) drops.setColorAt(k, dc.setHex(k === 0 ? P.gold : 0x9ae8ff));
  const coin = { t: -10 };
  let fx = 0, fz = 0, hasFountain = false;
  sit("fountain", (sp) => {
    hasFountain = true; fx = sp.x; fz = sp.z;
    if (!glb(sp, "prop/wishfountain")) { // the Blender model; these primitives until it loads
      put(sp, stat, C, 0xb8b0a0, 0, 0.3, 0, 0, 0, 0, 2.4, 0.6, 2.4);
      put(sp, stat, C, 0x3aa8d8, 0, 0.58, 0, 0, 0, 0, 2.2, 0.04, 2.2);
      put(sp, stat, TO, 0xd0c8b8, 0, 0.6, 0, Math.PI / 2, 0, 0, 2.3, 2.3, 1.2);
      put(sp, stat, C, 0xb8b0a0, 0, 1.1, 0, 0, 0, 0, 0.3, 1.2, 0.3);
      // statue: the Unknown Gambler, pockets turned out
      put(sp, stat, S, P.gold, 0, 2.05, 0, 0, 0, 0, 0.35, 0.5, 0.3);
      put(sp, stat, S, P.gold, 0, 2.72, 0, 0, 0, 0, 0.22);
      for (const s of [-1, 1]) {
        put(sp, stat, S, P.gold, s * 0.42, 2.25, 0, 0, 0, s * 0.9, 0.08, 0.28, 0.08);           // shrugging arms
        put(sp, stat, B, 0xf5f0e6, s * 0.34, 1.85, 0.05, 0, 0, 0, 0.14, 0.18, 0.05);            // empty pockets
      }
    }
    quad(signs, R.fountain, sp, 0, 0.35, 2.42, 2.4, 0.3);
    const say = lines([
      "Plink. You wish for luck. The fountain gurgles noncommittally.",
      "Plink. A pigeon immediately wishes for your coin.",
      "Plink. Wish registered. Processing time: 6 to 8 business years.",
      "Plink. The statue's empty pockets seem to judge you.",
      "Plink. Somewhere, a duck becomes slightly luckier.",
    ]);
    inter("town-fountain", sp, "Toss a coin in the fountain", 3.6, say, () => { coin.t = t0.now; });
  });
  if (hasFountain) group.add(drops); else drops.count = 0;

  // ---- busker (the person is a townsfolk special; here: guitar on its strap, open case, tent card)
  sit("busker", (sp) => {
    if (!glb(sp, "prop/busker")) { // the Blender model (ticket A7); these primitives until it loads
      put(sp, stat, S, 0xc07a3a, 0.05, 0.62, 0.3, 0, 0, 0.6, 0.2, 0.26, 0.08);
      put(sp, stat, B, 0x6a4020, 0.32, 0.86, 0.3, 0, 0, 0.6, 0.05, 0.6, 0.04);
      put(sp, stat, B, 0x2a1a10, 0, 0.06, 0.9, 0, 0.2, 0, 0.9, 0.12, 0.4);
      put(sp, stat, B, 0x9a2040, 0, 0.1, 0.9, 0, 0.2, 0, 0.8, 0.04, 0.32);
      for (let k = 0; k < 3; k++) put(sp, stat, C, P.gold, -0.2 + k * 0.17, 0.13, 0.88 + (k % 2) * 0.08, 0, 0, 0, 0.05, 0.01, 0.05);
    }
    quad(signs, R.tips, sp, 0.067, 0.131, 0.998, 0.28, 0.14, -0.2094, -0.2618); // the tent card's front (busker.py result["tips"])
    const say = lines([
      "He plays a song about a man who bet his hat. He is not wearing a hat.",
      "You tip a button. He plays the button song. It's surprisingly good.",
      "He takes requests. He plays the same song regardless.",
      "\"This one's called 'Rent Is Due'.\" It's a sad one.",
      "Wonderful! He bows. The pigeons applaud.",
    ]);
    inter("town-busker", sp, "Tip the busker", 2.4, say);
  });

  // ---- bus stop: the bus never comes, and a timer proves it
  sit("busstop", (sp) => {
    addOverhead(sp.x, sp.z, sp.ry, -1.56, 1.56, 2.37, 2.47, -0.7, 0.41); // its roof: the camera dips under it
    if (!glb(sp, "prop/busstop")) { // the Blender model; these primitives until it loads
      for (const s of [-1, 1]) put(sp, stat, C, 0x777777, s * 1.4, 1.2, -0.5, 0, 0, 0, 0.05, 2.4, 0.05);
      put(sp, stat, B, 0x9ad8ff, 0, 1.3, -0.55, 0, 0, 0, 2.9, 2.0, 0.04);
      put(sp, stat, B, 0x5a6070, 0, 2.42, -0.2, 0, 0, 0, 3.1, 0.1, 1.0);
      put(sp, stat, B, 0x8a5a2a, 0, 0.48, -0.25, 0, 0, 0, 2.4, 0.08, 0.45);
      put(sp, stat, C, 0x777777, 1.9, 1.3, 0.3, 0, 0, 0, 0.04, 2.6, 0.04);
    }
    quad(signs, R.bus, sp, 1.9, 2.55, 0.33, 0.9, 0.28);
    quad(signs, R.timer, sp, 0, 2.0, -0.52, 1.6, 0.42);
    const say = lines([
      "You wait. The timer goes up. That's how you know it's working.",
      "The schedule says \"SOON\". It has always said \"SOON\".",
      "A bus appears in the distance! ...it's a cardboard cutout of a bus.",
      "You check the app. The app is also waiting.",
      "Some say the bus was the friends we made along the way.",
    ]);
    inter("town-busstop", sp, "Wait for the bus", 2.6, say);
  });

  // ---- newspaper box
  sit("news", (sp) => {
    if (!glb(sp, "prop/news")) { // the Blender model; these primitives until it loads
      put(sp, stat, B, 0xd7263d, 0, 0.55, 0, 0, 0, 0, 0.55, 1.1, 0.45);
      put(sp, stat, B, 0xf5f0e6, 0, 0.8, 0.23, 0, 0, 0, 0.4, 0.3, 0.02);
    }
    quad(signs, R.news, sp, 0, 1.0, 0.24, 0.5, 0.18);
    const say = lines([
      "HEADLINE: \"Local Bus Still Not Here\" (Day 9,000)",
      "HEADLINE: \"Pigeons Form Union, Demand Bigger Crumbs\"",
      "HEADLINE: \"Man Wins Big At Casino\" (Page 2: \"Man Loses Big At Casino\")",
      "HEADLINE: \"Mime Trapped In Box, Refuses Help\"",
      "HEADLINE: \"Dog Walks Man, Experts Baffled\"",
      "HEADLINE: \"ATM Laughs At Customer\" — the ATM declined to comment. lol.",
    ]);
    inter("town-news", sp, "Read the paper", 1.8, say);
  });

  // ---- atlas (signs + the bus timer, redrawn once a second)
  let g2d: CanvasRenderingContext2D | null = null;
  const tex = canvasTex(AT, AT, (g) => { g2d = g; drawAtlas(g); });
  const busStart = 3 * 86400 + 4 * 3600 + 17 * 60; // the town has been waiting a while
  let lastSec = -1;
  function drawTimer(sec: number) {
    if (!g2d) return;
    const g = g2d, [x, y, w, h] = R.timer;
    g.fillStyle = "#111"; g.fillRect(x, y, w, h);
    g.fillStyle = "#ffb020"; g.font = "bold 18px monospace"; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("NEXT BUS: SOON", x + w / 2, y + 16);
    const d = Math.floor(sec / 86400), hh = Math.floor(sec / 3600) % 24, mm = Math.floor(sec / 60) % 60, ss = sec % 60;
    const p2 = (v: number) => (v < 10 ? "0" : "") + v;
    g.font = "bold 24px monospace"; g.fillStyle = "#ff5030";
    g.fillText(`WAITING ${d}d ${p2(hh)}:${p2(mm)}:${p2(ss)}`, x + w / 2, y + 44);
    tex.needsUpdate = true;
  }
  const signMesh = signs.length ? new Mesh(merged(signs), toon(0xffffff, { map: tex, key: "townlife-atlas" })) : null;
  if (signMesh) group.add(signMesh);
  if (glassP.length) group.add(new Mesh(merged(glassP), toon(0xffffff, { vertexColors: true, opacity: 0.45 })));

  const _m = new Matrix4(), _p = new Vector3(), _q = new Quaternion(), _s = new Vector3(), _zero = new Matrix4().makeScale(0, 0, 0);
  function update(t: number, _dt: number, vx: number, vz: number) {
    t0.now = t;
    const sec = busStart + Math.floor(t);
    if (sec !== lastSec && spots.busstop && Math.hypot(spots.busstop.x - vx, spots.busstop.z - vz) < 60) { lastSec = sec; drawTimer(sec); }
    if (!hasFountain) return;
    if (Math.hypot(fx - vx, fz - vz) > 70) { drops.visible = false; return; }
    drops.visible = true;
    for (let k = 1; k < 25; k++) { // arcs from the statue's head
      const u = ((t * 0.8 + k / 24) % 1), a = k * 2.39996, r = u * 1.9;
      _m.compose(_p.set(fx + Math.cos(a) * r, 2.9 + u * 2.2 - u * u * 4.4 * 1.05, fz + Math.sin(a) * r), _q.identity(), _s.set(1, 1.4, 1));
      if (_p.y < 0.55) _m.copy(_zero);
      drops.setMatrixAt(k, _m);
    }
    const cu = (t - coin.t) / 1.2;
    if (cu >= 0 && cu <= 1) {
      _m.compose(_p.set(fx + 1.8 * (1 - cu), 1.0 + Math.sin(cu * Math.PI) * 2.2, fz + 0.6 * (1 - cu)), _q.identity(), _s.set(1.4, 0.4, 1.4));
      drops.setMatrixAt(0, _m);
    } else drops.setMatrixAt(0, _zero);
    drops.instanceMatrix.needsUpdate = true;
  }
  return { group, interactables, update };
}

function drawAtlas(g: CanvasRenderingContext2D) {
  const panel = ([x, y, w, h]: Rect, bg: string, border: string, text: string, col: string, px: number, font = "sans-serif") => {
    g.fillStyle = border; g.fillRect(x, y, w, h); g.fillStyle = bg; g.fillRect(x + 4, y + 4, w - 8, h - 8);
    g.font = `bold ${px}px ${font}`; g.fillStyle = col; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, x + w / 2, y + h / 2 + 1);
  };
  panel(R.hotdog, "#ffd23f", "#d7263d", "HOT DOGS  ½ PRICE*", "#d7263d", 26);
  panel(R.fortune, "#2a1240", "#f2c230", "FORTUNE-O-TRON", "#fff35c", 30);
  panel(R.bus, "#2a6ad0", "#ffffff", "BUS STOP", "#ffffff", 32);
  panel(R.timer, "#111", "#333", "NEXT BUS: SOON", "#ffb020", 22, "monospace");
  panel(R.atm, "#1fb5a8", "#0e5c57", "ATM", "#ffffff", 36);
  panel(R.lol, "#0a2a12", "#222", "lol", "#7dff5c", 40, "monospace");
  panel(R.phone, "#2a6ad0", "#ffffff", "PHONE", "#ffffff", 30);
  panel(R.news, "#f5f0e6", "#d7263d", "DAILY NONSENSE", "#1a1a1a", 15);
  panel(R.fountain, "#d0c8b8", "#8a8070", "FOUNTAIN OF SLIGHTLY BETTER LUCK  ·  1 WISH PER COIN  ·  NO REFUNDS", "#4a3a2a", 20);
  panel(R.tips, "#f5f0e6", "#1a1a1a", "TIPS :)", "#1a1a1a", 28);
}
