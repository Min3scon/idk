// The House (ticket 19): the new zones and the shared screens. High-limit room behind a velvet rope, the bar with a
// lounge stage, the cashier cage and its (locked) vault, coin pushers, the scratch kiosk, the progressive jackpot sign,
// the Rocket Rover screen over the lobby, the Wheel of Fortune Bay on the east wall, and outside a neon arch and
// night searchlights. Static parts are merged per material (a dozen draw calls); screens redraw only when they change.
// Furniture swap point (A4 props): replace the box furniture built in createHouseFloor() with the prop models.

import { BoxGeometry, CanvasTexture, CircleGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Euler, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3, type BufferGeometry, type Material, type Scene } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BAR, CAGE, FLOOR, HIGH_LIMIT, JACKPOT_SIGN, ROPE_GATE, RR_SCREEN, STAGE, TABLES, VAULT, WOFB_WHEEL } from "../../shared/layout";
import { RR_BET_MS, rrMultiplier, WOFB_BET_MS, WOFB_COLOURS, WOFB_PAYS, WOFB_SEGMENTS, WOFB_SPIN_MS } from "../../shared/house";
import type { HouseState } from "../../shared/room/house";
import { glow, PALETTE as P, toon } from "./materials";

export interface HouseFloor {
  /** Every frame (no allocations): wheel, pusher plates, rope gate, searchlights; screens redraw when they change. */
  update(dt: number, now: number, h: HouseState | null, night: number, ropeOpen: boolean, cam: Vector3): void;
  /** Light up the jackpot sign (someone hit it). */
  flash(): void;
}

/** Height (m) of the HIGH LIMIT sign over the rope gate. */
const HL_SIGN_Y = 4.3;
const WHEEL_HEX = ["#d7263d", "#2f6fdc", "#1fb55a", "#ffd23f"];
const money = (n: number) => "$" + Math.floor(n).toLocaleString("en-US");

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return { c, g: c.getContext("2d")!, tex };
}

/** A neon text sign (static). */
function signMat(text: string, color: string, w = 512, h = 128, font = 64): MeshBasicMaterial {
  const { g, tex } = canvas(w, h);
  g.fillStyle = "#120818"; g.fillRect(0, 0, w, h);
  g.strokeStyle = color; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10);
  g.font = `900 ${font}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = color; g.shadowBlur = 18; g.fillStyle = color; g.fillText(text, w / 2, h / 2 + 3);
  g.shadowBlur = 0; g.fillStyle = "#fff"; g.globalAlpha = 0.55; g.fillText(text, w / 2, h / 2 + 3);
  return new MeshBasicMaterial({ map: tex, toneMapped: false });
}

export function createHouseFloor(scene: Scene, quality: "low" | "high"): HouseFloor {
  const root = new Group();
  root.name = "house-floor";
  scene.add(root);
  const seg = quality === "high" ? 16 : 10;
  const box = new BoxGeometry(1, 1, 1), cyl = new CylinderGeometry(1, 1, 1, seg), sph = new SphereGeometry(1, seg, Math.ceil(seg * 0.6));

  // ---- static batch: every part baked into one mesh per material
  const parts = new Map<Material, BufferGeometry[]>();
  const m4 = new Matrix4(), q = new Quaternion(), e = new Euler(), pv = new Vector3(), sv = new Vector3();
  const put = (geo: BufferGeometry, mat: Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
    m4.compose(pv.set(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), sv.set(sx, sy, sz));
    const list = parts.get(mat) ?? [];
    parts.set(mat, list);
    list.push(geo.clone().applyMatrix4(m4));
  };
  const gold = toon(P.gold), black = toon(P.black), red = toon(P.red), wood = toon(P.wood), darkWood = toon(P.darkWood), steel = toon(0x9aa3ad), purple = toon(P.purple), carpet = toon(0x221030);
  const gPink = glow(P.neonPink), gCyan = glow(P.neonCyan), gCream = glow(P.cream), gYellow = glow(P.neonYellow);
  /** A thin rope / bar between two points on the XZ plane at height y. */
  const rope = (x0: number, z0: number, x1: number, z1: number, y: number, r: number, mat: Material) =>
    put(cyl, mat, (x0 + x1) / 2, y, (z0 + z1) / 2, r, Math.hypot(x1 - x0, z1 - z0), r, 0, -Math.atan2(z1 - z0, x1 - x0), Math.PI / 2);
  const plane = (mat: Material, x: number, y: number, z: number, w: number, h: number, ry = 0, both = false) => {
    const g = new PlaneGeometry(w, h);
    const mesh = new Mesh(both ? mergeGeometries([g, g.clone().rotateY(Math.PI)]) : g, mat);
    mesh.position.set(x, y, z); mesh.rotation.y = ry;
    root.add(mesh);
    return mesh;
  };

  // ---- high-limit room: dark carpet with a gold border, gold rails, brass posts and a red velvet rope
  const H = HIGH_LIMIT, cx = (H.minX + H.maxX) / 2, cz = (H.minZ + H.maxZ) / 2, w = H.maxX - H.minX, d = H.maxZ - H.minZ;
  put(box, carpet, cx, 0.012, cz, w, 0.02, d);
  for (const [x, z, sx, sz] of [[cx, H.maxZ - 0.1, w, 0.2], [H.minX + 0.1, cz, 0.2, d], [H.maxX - 0.1, cz, 0.2, d]]) put(box, gold, x, 0.03, z, sx, 0.02, sz);
  for (const x of [H.minX, H.maxX]) {
    put(box, gold, x, 1.0, cz, 0.12, 0.08, d);
    for (let z = H.minZ + 0.5; z <= H.maxZ; z += 1.4) put(cyl, gold, x, 0.5, z, 0.05, 1, 0.05);
  }
  const posts = [H.minX, -0.4, 1.6, ROPE_GATE.minX, ROPE_GATE.maxX, 7.2, 9.2, H.maxX];
  for (const x of posts) { put(cyl, gold, x, 0.5, H.maxZ, 0.07, 1, 0.07); put(sph, gold, x, 1.04, H.maxZ, 0.1, 0.1, 0.1); put(cyl, gold, x, 0.03, H.maxZ, 0.2, 0.06, 0.2); }
  for (let i = 0; i < posts.length - 1; i++) if (posts[i] !== ROPE_GATE.minX) rope(posts[i], H.maxZ, posts[i + 1], H.maxZ, 0.86, 0.045, red);
  const gate = new Mesh(new CylinderGeometry(0.045, 0.045, ROPE_GATE.maxX - ROPE_GATE.minX, 8).rotateZ(Math.PI / 2), red);
  gate.position.set((ROPE_GATE.minX + ROPE_GATE.maxX) / 2, 0.86, H.maxZ);
  root.add(gate);
  // high over the gate, out of the lens: at 2.9 m the camera behind you went through it and it filled the top third (Q4 R34)
  const hlSign = plane(signMat("HIGH LIMIT · $50K CASH", "#ffd23f", 768, 128, 62), (ROPE_GATE.minX + ROPE_GATE.maxX) / 2, HL_SIGN_Y, H.maxZ, 4.2, 0.7, 0, true);
  const chandelier = new TorusGeometry(0.9, 0.06, 6, 24);
  for (const t of TABLES) if (t.zone === "high") { // crystal chandeliers over the high-limit tables
    put(chandelier, gold, t.x, 4.7, t.z, 1, 1, 1, Math.PI / 2);
    for (let k = 0; k < 8; k++) put(sph, gCream, t.x + Math.cos((k / 8) * Math.PI * 2) * 0.9, 4.45, t.z + Math.sin((k / 8) * Math.PI * 2) * 0.9, 0.12, 0.18, 0.12);
    put(cyl, gold, t.x, 5.4, t.z, 0.03, 1.3, 0.03);
  }

  // ---- the bar: counter, back shelf of glowing bottles, stools, neon sign; the lounge stage beside it
  const bx = (BAR.minX + BAR.maxX) / 2, bw = BAR.maxX - BAR.minX;
  put(box, wood, bx, 0.52, BAR.z, bw, 1.04, 1);
  put(box, gold, bx, 1.08, BAR.z, bw + 0.2, 0.08, 1.15);
  put(box, gPink, bx, 0.25, BAR.z - 0.51, bw, 0.06, 0.02);
  put(box, darkWood, bx, 1.2, FLOOR.maxZ - 0.25, bw - 1, 2.4, 0.4);
  for (let i = 0; i < 22; i++) put(box, i % 3 ? gCyan : gYellow, BAR.minX + 0.9 + (i % 11) * 0.8, i < 11 ? 1.45 : 1.95, FLOOR.maxZ - 0.5, 0.12, 0.34, 0.12);
  for (let i = 0; i < 6; i++) { const x = BAR.minX + 1.2 + i * 1.5; if (Math.abs(x - 20.4) < 0.6) continue; put(cyl, red, x, 0.78, BAR.z - 1.05, 0.28, 0.1, 0.28); put(cyl, gold, x, 0.39, BAR.z - 1.05, 0.05, 0.78, 0.05); }
  plane(signMat("THE BAR", "#3ff6ff", 512, 128, 72), bx, 3.25, FLOOR.maxZ - 0.06, 3.6, 0.9, Math.PI);
  put(cyl, darkWood, STAGE.x, 0.12, STAGE.z, STAGE.r, 0.24, STAGE.r);
  put(new TorusGeometry(1, 0.05, 6, 32), gYellow, STAGE.x, 0.25, STAGE.z, STAGE.r, STAGE.r, 1, Math.PI / 2);
  put(box, red, FLOOR.maxX - 0.06, 2.2, STAGE.z, 0.1, 4.4, 4.4);
  put(cyl, black, STAGE.x - 0.7, 0.75, STAGE.z, 0.02, 1.5, 0.02); put(sph, steel, STAGE.x - 0.7, 1.52, STAGE.z, 0.07, 0.09, 0.07);
  plane(signMat("♪ LOUNGE ♪", "#ff3fbf", 512, 128, 64), FLOOR.maxX - 0.15, 4.0, STAGE.z, 3.2, 0.8, -Math.PI / 2);
  const spot = new Mesh(new ConeGeometry(1.7, 5.6, seg, 1, true), glow(P.neonPink, { opacity: 0.13 }));
  spot.position.set(STAGE.x, 2.9, STAGE.z); (spot.material as Material).depthWrite = false;
  root.add(spot);

  // ---- cashier cage with brass bars; the vault door in the wall behind it (locked: the heist ticket opens it)
  const kx = (CAGE.minX + CAGE.maxX) / 2, kw = CAGE.maxX - CAGE.minX;
  put(box, wood, kx, 0.52, CAGE.z, kw, 1.04, 0.5);
  put(box, gold, kx, 2.65, CAGE.z, kw, 0.1, 0.12);
  for (let x = CAGE.minX + 0.2; x < CAGE.maxX; x += 0.3) put(cyl, gold, x, 1.85, CAGE.z, 0.025, 1.6, 0.025);
  put(box, darkWood, CAGE.maxX, 1.35, (CAGE.z + FLOOR.maxZ) / 2, 0.2, 2.7, FLOOR.maxZ - CAGE.z);
  plane(signMat("CASHIER", "#7dff5c", 512, 128, 72), kx, 3.1, CAGE.z, 3, 0.75, 0, true);
  put(cyl, steel, VAULT.x, 1.5, VAULT.z - 0.12, VAULT.r, 0.2, VAULT.r, Math.PI / 2);
  put(new TorusGeometry(1, 0.08, 6, 28), gold, VAULT.x, 1.5, VAULT.z - 0.24, VAULT.r, VAULT.r, 1);
  for (let k = 0; k < 3; k++) put(box, gold, VAULT.x, 1.5, VAULT.z - 0.26, 0.12, 1.5, 0.06, 0, 0, (k * Math.PI) / 3);
  put(sph, gold, VAULT.x, 1.5, VAULT.z - 0.28, 0.2, 0.2, 0.1);
  plane(signMat("VAULT · STAFF ONLY", "#ff3d3d", 768, 128, 56), VAULT.x, 3.2, VAULT.z - 0.08, 3, 0.5, Math.PI);

  // ---- coin pushers and the scratch kiosk
  const plates: Mesh[] = [], plateZ: number[] = [];
  const plateGeo = new BoxGeometry(1.3, 0.12, 0.35);
  const pusherSign = signMat("COIN PUSHER", "#fff35c", 512, 128, 66);
  for (const t of TABLES) {
    if (t.game === "pusher") {
      put(box, purple, t.x, 0.5, t.z, 1.6, 1.0, 1.4);
      put(box, gold, t.x, 1.02, t.z, 1.66, 0.06, 1.46);
      put(box, gold, t.x, 1.06, t.z + 0.1, 1.3, 0.04, 0.9);
      for (let k = 0; k < 26; k++) put(cyl, gold, t.x - 0.55 + ((k * 37) % 11) * 0.11, 1.1 + (k % 3) * 0.02, t.z - 0.1 + ((k * 53) % 9) * 0.1, 0.08, 0.025, 0.08);
      put(box, glow(P.neonCyan, { opacity: 0.22 }), t.x, 1.55, t.z, 1.5, 0.95, 1.3);
      put(box, black, t.x, 2.05, t.z - 0.55, 1.6, 0.1, 0.3);
      const sign = plane(pusherSign, t.x, 2.3, t.z - 0.4, 1.5, 0.38);
      sign.rotation.x = -0.15;
      const plate = new Mesh(plateGeo, steel);
      plate.position.set(t.x, 1.14, t.z - 0.45);
      root.add(plate); plates.push(plate); plateZ.push(plate.position.z);
    } else if (t.game === "scratch") {
      put(box, black, t.x, 1.38, t.z, 0.7, 0.5, 0.25);
      plane(signMat("SCRATCHERS", "#ff3fbf", 512, 128, 70), t.x, 1.4, t.z - 0.13, 0.66, 0.42, Math.PI);
    }
  }

  // ---- Rocket Rover screen hanging over the lobby (both faces), progressive jackpot sign over the slots hall
  const R = RR_SCREEN;
  put(box, black, R.x, R.y, R.z, R.w + 0.3, R.h + 0.3, 0.16);
  for (const sx of [-1, 1]) put(cyl, steel, R.x + sx * (R.w / 2 - 0.3), (6 + R.y + R.h / 2) / 2, R.z, 0.03, 6 - R.y - R.h / 2, 0.03);
  const rr = canvas(512, 280);
  const rrMat = new MeshBasicMaterial({ map: rr.tex, toneMapped: false });
  const rrGeo = new PlaneGeometry(R.w, R.h);
  const rrMesh = new Mesh(mergeGeometries([rrGeo.clone().translate(0, 0, 0.09), rrGeo.clone().rotateY(Math.PI).translate(0, 0, -0.09)]), rrMat);
  rrMesh.position.set(R.x, R.y, R.z);
  root.add(rrMesh);
  const J = JACKPOT_SIGN;
  put(box, gold, J.x, J.y, J.z + 0.04, J.w + 0.3, J.h + 0.3, 0.08);
  const jp = canvas(1024, 240);
  const jpMesh = plane(new MeshBasicMaterial({ map: jp.tex, toneMapped: false }), J.x, J.y, J.z + 0.1, J.w, J.h);

  // ---- Wheel of Fortune Bay on the east wall (faces -X), with a pointer, rim bulbs and a status sign
  const W = WOFB_WHEEL;
  const wheelGroup = new Group();
  wheelGroup.position.set(W.x, W.y, W.z); wheelGroup.rotation.y = -Math.PI / 2;
  root.add(wheelGroup);
  const wt = canvas(512, 512);
  { // segment i spans local angles [i, i+1] * a counter-clockwise; canvas y points down, so draw at -angle
    const g = wt.g, a = (Math.PI * 2) / WOFB_SEGMENTS.length;
    for (let i = 0; i < WOFB_SEGMENTS.length; i++) {
      g.beginPath(); g.moveTo(256, 256); g.arc(256, 256, 254, -(i + 1) * a, -i * a); g.closePath();
      g.fillStyle = WHEEL_HEX[WOFB_SEGMENTS[i]]; g.fill(); g.strokeStyle = "#fff6"; g.lineWidth = 3; g.stroke();
      g.save(); g.translate(256, 256); g.rotate(-(i + 0.5) * a); g.fillStyle = WOFB_SEGMENTS[i] === 3 ? "#3a2400" : "#fff";
      g.font = "900 30px sans-serif"; g.textAlign = "right"; g.textBaseline = "middle"; g.fillText(`×${WOFB_PAYS[WOFB_SEGMENTS[i]]}`, 238, 0); g.restore();
    }
    g.beginPath(); g.arc(256, 256, 48, 0, Math.PI * 2); g.fillStyle = "#1a1a1a"; g.fill(); g.fillStyle = "#ffd23f"; g.font = "900 26px sans-serif"; g.textAlign = "center"; g.fillText("FBay", 256, 266);
  }
  const disc = new Mesh(new CircleGeometry(W.r, 48), new MeshBasicMaterial({ map: wt.tex, toneMapped: false }));
  disc.position.z = 0.12;
  wheelGroup.add(disc);
  const rimGeo = new TorusGeometry(W.r + 0.08, 0.12, 6, 48), rim = new Mesh(rimGeo, gold);
  rim.position.z = 0.1; wheelGroup.add(rim);
  const pointer = new Mesh(new ConeGeometry(0.22, 0.5, 4).rotateZ(Math.PI), gYellow);
  pointer.position.set(0, W.r + 0.25, 0.2); wheelGroup.add(pointer);
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; put(sph, k % 2 ? gYellow : gPink, W.x - 0.1, W.y + Math.sin(a) * (W.r + 0.35), W.z - Math.cos(a) * (W.r + 0.35), 0.08, 0.08, 0.08); }
  put(box, black, W.x - 0.02, W.y, W.z, 0.1, W.r * 2 + 1.1, W.r * 2 + 1.1);
  const ws = canvas(1024, 160);
  plane(new MeshBasicMaterial({ map: ws.tex, toneMapped: false }), W.x - 0.1, 5.64, W.z, 4.2, 0.62, -Math.PI / 2);

  // ---- outside: a neon arch over the red carpet and two searchlights that sweep the sky at night
  const archZ = FLOOR.maxZ + 9;
  put(new TorusGeometry(3.8, 0.14, 8, 40, Math.PI), gPink, 0, 0, archZ);
  put(new TorusGeometry(4.15, 0.09, 8, 40, Math.PI), gCyan, 0, 0, archZ);
  for (let k = 0; k <= 12; k++) { const a = (k / 12) * Math.PI; put(sph, gYellow, Math.cos(a) * 3.98, Math.sin(a) * 3.98, archZ, 0.1, 0.1, 0.1); }
  const beams: Group[] = [];
  const beamMat = new MeshBasicMaterial({ color: 0xfff2c4, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide, toneMapped: false });
  const beamGeo = new ConeGeometry(3, 60, 12, 1, true).translate(0, -30, 0).rotateX(Math.PI); // apex at the lamp, opening upwards
  for (const x of [-11, 11]) {
    put(cyl, black, x, 0.4, archZ + 1, 0.6, 0.8, 0.6);
    const pivot = new Group(); pivot.position.set(x, 0.9, archZ + 1);
    pivot.add(new Mesh(beamGeo, beamMat));
    root.add(pivot); beams.push(pivot);
  }

  for (const [mat, list] of parts) {
    const mesh = new Mesh(mergeGeometries(list, false), mat);
    mesh.matrixAutoUpdate = false; mesh.updateMatrix();
    root.add(mesh);
  }

  // ---- dynamic state (no allocations per frame)
  let shownPot = -1, potTarget = 0, jpDrawAt = 0, flashUntil = 0, rrDrawAt = 0, rrKey = -1, wsKey = -1;
  const drawJackpot = (v: number, now: number) => {
    const g = jp.g, hot = now < flashUntil && Math.floor(now / 150) % 2 === 0;
    g.fillStyle = hot ? "#ffd23f" : "#120818"; g.fillRect(0, 0, 1024, 240);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = hot ? "#120818" : "#ff3fbf"; g.font = "900 44px sans-serif"; g.fillText("★ PROGRESSIVE JACKPOT ★", 512, 48);
    g.shadowColor = "#ffd23f"; g.shadowBlur = hot ? 0 : 24; g.fillStyle = hot ? "#120818" : "#ffd23f"; g.font = "900 120px sans-serif"; g.fillText(money(v), 512, 150);
    g.shadowBlur = 0; g.fillStyle = hot ? "#120818" : "#fff"; g.font = "700 26px sans-serif"; g.fillText("every spin feeds it · $100 spins win it all", 512, 218);
    jp.tex.needsUpdate = true;
  };
  const drawRocket = (h: HouseState, now: number) => {
    const g = rr.g, r = h.rr, Wc = 512, Hc = 280;
    g.fillStyle = "#140a24"; g.fillRect(0, 0, Wc, Hc);
    g.strokeStyle = "#2b1d47"; g.lineWidth = 1;
    for (let x = 0; x < Wc; x += 32) { g.beginPath(); g.moveTo(x, 40); g.lineTo(x, Hc); g.stroke(); }
    g.textBaseline = "middle"; g.textAlign = "left"; g.fillStyle = "#3ff6ff"; g.font = "900 26px sans-serif"; g.fillText("ROCKET ROVER", 14, 22);
    const el = now - r.at, m = r.phase === "flying" ? rrMultiplier(el) : r.phase === "popped" ? r.crash : 1;
    if (r.phase !== "betting") { // the climb: x = time, y = log multiplier
      const span = Math.max(8000, r.phase === "flying" ? el : 0), top = Math.max(2, m * 1.3);
      g.strokeStyle = r.phase === "popped" ? "#ff3d3d" : "#7dff5c"; g.lineWidth = 4; g.beginPath();
      const T = r.phase === "flying" ? el : Math.log2(Math.max(1, r.crash)) * 6000;
      for (let i = 0; i <= 40; i++) { const t = (T * i) / 40, x = 20 + (t / Math.max(span, T)) * 360, y = Hc - 24 - (Math.log(rrMultiplier(t)) / Math.log(top)) * (Hc - 90); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
      const tipX = 20 + (T / Math.max(span, T)) * 360, tipY = Hc - 24 - (Math.log(m) / Math.log(top)) * (Hc - 90);
      g.font = "34px sans-serif"; g.textAlign = "center"; g.fillText(r.phase === "popped" ? "💥" : "🚀", tipX, tipY);
    }
    g.textAlign = "center"; g.font = "900 64px sans-serif";
    if (r.phase === "betting") { g.fillStyle = "#ffd23f"; g.fillText(`LAUNCH IN ${Math.max(0, Math.ceil((RR_BET_MS - el) / 1000))}`, 200, 150); g.font = "700 22px sans-serif"; g.fillStyle = "#fff"; g.fillText("bet now · cash out before it pops", 200, 205); }
    else { g.fillStyle = r.phase === "popped" ? "#ff3d3d" : "#7dff5c"; g.fillText(`×${m.toFixed(2)}`, 200, 120); if (r.phase === "popped") { g.font = "900 30px sans-serif"; g.fillText("POPPED!", 200, 170); } }
    g.textAlign = "left"; g.font = "700 17px sans-serif";
    r.bets.slice(0, 9).forEach((b, i) => { g.fillStyle = b.cashed ? "#7dff5c" : r.phase === "popped" ? "#ff6b6b" : "#ddd"; g.fillText(`${b.name.slice(0, 9)} ${b.cashed ? "×" + b.cashed.toFixed(2) : money(b.amount)}`, 392, 56 + i * 24); });
    rr.tex.needsUpdate = true;
  };
  const drawWheelSign = (h: HouseState, now: number) => {
    const g = ws.g, wf = h.wofb;
    const left = wf.phase === "idle" ? Math.max(0, wf.next - now) : wf.phase === "betting" ? Math.max(0, WOFB_BET_MS - (now - wf.at)) : 0;
    const secs = Math.ceil(left / 1000);
    const text = wf.phase === "idle" ? `NEXT SPIN ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : wf.phase === "betting" ? `BETS OPEN · ${secs}s` : wf.phase === "spinning" ? "SPINNING!" : `${WOFB_COLOURS[WOFB_SEGMENTS[wf.seg]].toUpperCase()} WINS!`;
    g.fillStyle = "#120818"; g.fillRect(0, 0, 1024, 160); g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#ffd23f"; g.font = "900 50px sans-serif"; g.fillText("WHEEL OF FORTUNE BAY", 512, 48);
    g.fillStyle = wf.phase === "result" ? WHEEL_HEX[WOFB_SEGMENTS[wf.seg]] : "#fff"; g.font = "900 54px sans-serif"; g.fillText(text, 512, 116);
    ws.tex.needsUpdate = true;
  };
  const A = (Math.PI * 2) / WOFB_SEGMENTS.length, IDLE = 0.0003;
  const ease = (k: number) => 1 - Math.pow(1 - k, 3);

  return {
    flash() { flashUntil = performance.now() + 4000; },
    update(dt, now, h, night, ropeOpen, cam) {
      gate.visible = !ropeOpen;
      // pitched up, the lens can still reach the sign: hidden while the camera is right at it
      hlSign.visible = Math.abs(cam.z - HIGH_LIMIT.maxZ) > 1.2 || Math.abs(cam.y - HL_SIGN_Y) > 1 || Math.abs(cam.x - hlSign.position.x) > 3;
      const t = now / 1000;
      for (let i = 0; i < plates.length; i++) plates[i].position.z = plateZ[i] + Math.sin(t * 2 + i) * 0.15;
      beamMat.opacity = Math.max(0, (night - 0.2) * 0.22);
      for (let i = 0; i < beams.length; i++) { beams[i].visible = night > 0.2; beams[i].rotation.z = Math.sin(t * 0.4 + i * 2) * 0.45; beams[i].rotation.x = Math.cos(t * 0.31 + i) * 0.25; }
      spot.rotation.y += dt * 0.5;
      if (!h) return;
      // jackpot counts up towards the real pot, redrawn at most ~6 Hz
      potTarget = h.pot;
      const pnow = performance.now();
      if ((shownPot !== potTarget || pnow < flashUntil + 200) && pnow - jpDrawAt > 160) {
        jpDrawAt = pnow;
        shownPot = shownPot < 0 || Math.abs(potTarget - shownPot) > 50_000 ? potTarget : shownPot + Math.ceil((potTarget - shownPot) * 0.35);
        drawJackpot(shownPot, pnow);
      }
      // the rocket screen: 12 Hz while it flies, otherwise when something changes (numbers compared, no strings built)
      const r = h.rr;
      let cashed = 0;
      for (let i = 0; i < r.bets.length; i++) cashed += r.bets[i].cashed;
      const key = r.at + r.bets.length * 1e-3 + cashed * 7e-3 + (r.phase === "betting" ? Math.ceil((now - r.at) / 1000) * 0.5 : 0);
      if ((r.phase === "flying" && pnow - rrDrawAt > 80) || key !== rrKey) { rrDrawAt = pnow; rrKey = key; drawRocket(h, now); }
      // the wheel: deterministic angle from server time, so every player sees the same spin
      const wf = h.wofb;
      let ang = now * IDLE;
      if (wf.phase === "spinning" || wf.phase === "result") {
        const start = wf.at * IDLE, final = Math.PI / 2 - (wf.seg + 0.5) * A;
        const total = ((((final - start) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) + Math.PI * 12;
        ang = wf.phase === "result" ? start + total : start + total * ease(Math.min(1, (now - wf.at) / WOFB_SPIN_MS));
      }
      disc.rotation.z = ang;
      const left = wf.phase === "idle" ? wf.next - now : wf.phase === "betting" ? WOFB_BET_MS - (now - wf.at) : 0;
      const wkey = wf.at + Math.ceil(Math.max(0, left) / 1000) * 0.25 + (wf.phase === "result" ? 0.125 : 0);
      if (wkey !== wsKey) { wsKey = wkey; drawWheelSign(h, now); }
    },
  };
}
