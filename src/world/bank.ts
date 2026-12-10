// The Piggy Bank & Trust booth: a counter run by a raccoon teller, with a giant piggy bank behind it
// that swells as the team's savings grow. Two draw calls for the static booth, one for the piggy,
// one for the sign. Faces -Z (towards the casino floor); players stand on the -Z side.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, Group, Matrix4, Mesh,
  MeshBasicMaterial, PlaneGeometry, Quaternion, Scene, SphereGeometry, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BANK } from "../../shared/layout";
import { canvasTex, toon } from "./materials";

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
function build(parts: Parts): Mesh {
  const m = new Mesh(mergeGeometries(parts), toon(0xffffff, { vertexColors: true }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export interface Bank {
  root: Group;
  update(t: number, savings: number): void;
  /** Make the raccoon do a little hop (on a deposit / withdrawal). */
  poke(): void;
}

export function createBank(scene: Scene, quality: "low" | "high"): Bank {
  const q = quality === "high" ? 16 : 10;
  const box = new BoxGeometry(1, 1, 1), cyl = new CylinderGeometry(1, 1, 1, q), sph = new SphereGeometry(1, q, Math.max(6, (q * 0.6) | 0));
  const root = new Group();
  root.name = "casino-bank"; // inside-layer.ts CASINO_SET
  root.position.set(BANK.x, 0, BANK.z);
  scene.add(root);

  // ---- booth (static) ----
  const p: Parts = [];
  add(p, box, 0x7a3b1f, 0, 0.55, -0.2, 0, 0, 0, 2.4, 1.1, 0.7); // counter
  add(p, box, 0xffc83d, 0, 1.12, -0.2, 0, 0, 0, 2.5, 0.06, 0.8); // brass top
  add(p, box, 0x5a2a14, 0, 0.3, -0.56, 0, 0, 0, 2.3, 0.08, 0.02); // kick plate
  for (const x of [-1.2, 1.2]) add(p, box, 0xffc83d, x, 1.6, -0.2, 0, 0, 0, 0.08, 1.0, 0.08); // bars posts
  for (let i = 0; i < 9; i++) add(p, cyl, 0xd9b44a, -0.95 + i * 0.24, 1.62, -0.45, 0, 0, 0, 0.018, 0.9, 0.018); // teller bars
  add(p, box, 0xffc83d, 0, 2.1, -0.2, 0, 0, 0, 2.5, 0.08, 0.1);
  add(p, box, 0x3b2a52, 0, 1.4, 0.75, 0, 0, 0, 2.6, 2.8, 0.2); // back wall
  // raccoon teller (body on a stool behind the counter)
  add(p, cyl, 0x8a8f98, 0, 1.3, 0.2, 0, 0, 0, 0.26, 0.5, 0.24); // body
  add(p, box, 0x2a3a6a, 0, 1.45, -0.02, 0, 0, 0, 0.36, 0.3, 0.04); // tiny waistcoat
  add(p, box, 0xffc83d, 0, 1.52, -0.05, 0, 0, 0, 0.05, 0.05, 0.02); // name badge
  // stacks of coins and a "TAKE A LOLLIPOP" jar that's empty
  for (let i = 0; i < 4; i++) add(p, cyl, 0xffd65a, 0.75, 1.17 + i * 0.05, -0.15, 0, 0, 0, 0.1, 0.04, 0.1);
  add(p, cyl, 0xbfe9ff, -0.8, 1.3, -0.15, 0, 0, 0, 0.12, 0.3, 0.12);
  add(p, box, 0xffffff, -0.8, 1.3, -0.28, 0, 0, 0, 0.18, 0.1, 0.005);
  // velvet rope queue that nobody uses
  for (const x of [-1.6, -0.6, 0.6, 1.6]) add(p, cyl, 0xffc83d, x, 0.45, -1.4, 0, 0, 0, 0.05, 0.9, 0.05);
  add(p, cyl, 0xb3123c, -1.1, 0.8, -1.4, 0, 0, Math.PI / 2, 0.03, 1, 0.03);
  add(p, cyl, 0xb3123c, 1.1, 0.8, -1.4, 0, 0, Math.PI / 2, 0.03, 1, 0.03);
  root.add(build(p));

  // ---- raccoon head (bobs) ----
  const h: Parts = [];
  add(h, sph, 0x8a8f98, 0, 0, 0, 0, 0, 0, 0.26, 0.24, 0.24);
  add(h, box, 0x1b1b24, 0, 0.02, -0.2, 0, 0, 0, 0.36, 0.09, 0.06); // bandit mask
  add(h, sph, 0xffffff, -0.08, 0.03, -0.23, 0, 0, 0, 0.045);
  add(h, sph, 0xffffff, 0.08, 0.03, -0.23, 0, 0, 0, 0.045);
  add(h, sph, 0x111111, -0.08, 0.03, -0.27, 0, 0, 0, 0.022);
  add(h, sph, 0x111111, 0.08, 0.03, -0.27, 0, 0, 0, 0.022);
  add(h, sph, 0x222222, 0, -0.06, -0.26, 0, 0, 0, 0.04);
  add(h, new ConeGeometry(1, 1, 6), 0x6b707a, -0.17, 0.22, 0, 0, 0, 0.3, 0.08, 0.14, 0.08);
  add(h, new ConeGeometry(1, 1, 6), 0x6b707a, 0.17, 0.22, 0, 0, 0, -0.3, 0.08, 0.14, 0.08);
  add(h, cyl, 0x1b0f2e, 0, 0.27, 0, 0, 0, 0, 0.14, 0.04, 0.14); // green-eyeshade visor brim
  add(h, cyl, 0x2fa56a, 0, 0.3, -0.06, -0.4, 0, 0, 0.13, 0.02, 0.1);
  const head = build(h);
  head.position.set(0, 1.86, 0.2);
  root.add(head);

  // ---- giant piggy bank (scales with savings) ----
  const g: Parts = [];
  add(g, sph, 0xff8fb8, 0, 0, 0, 0, 0, 0, 0.7, 0.58, 0.58);
  add(g, cyl, 0xff7aa8, -0.68, 0.02, 0, 0, 0, Math.PI / 2, 0.22, 0.14, 0.22); // snout
  add(g, sph, 0xc94f7c, -0.76, 0.06, -0.08, 0, 0, 0, 0.04);
  add(g, sph, 0xc94f7c, -0.76, 0.06, 0.08, 0, 0, 0, 0.04);
  add(g, new ConeGeometry(1, 1, 6), 0xff7aa8, -0.35, 0.55, -0.22, 0, 0, 0.4, 0.12, 0.22, 0.08);
  add(g, new ConeGeometry(1, 1, 6), 0xff7aa8, -0.35, 0.55, 0.22, 0, 0, 0.4, 0.12, 0.22, 0.08);
  for (const [x, z] of [[-0.35, -0.3], [-0.35, 0.3], [0.35, -0.3], [0.35, 0.3]]) add(g, cyl, 0xff7aa8, x, -0.55, z, 0, 0, 0, 0.1, 0.3, 0.1);
  add(g, box, 0x1b0f2e, 0, 0.58, 0, 0, 0, 0, 0.3, 0.02, 0.05); // coin slot
  add(g, sph, 0x111111, -0.55, 0.22, -0.22, 0, 0, 0, 0.05);
  add(g, sph, 0x111111, -0.55, 0.22, 0.22, 0, 0, 0, 0.05);
  const piggy = build(g);
  piggy.rotation.y = -Math.PI / 2; // snout faces the casino floor
  const piggyRoot = new Group();
  piggyRoot.position.set(1.9, 0, 0.3);
  piggyRoot.add(piggy);
  root.add(piggyRoot);

  // ---- sign ----
  const tex = canvasTex(512, 128, (c) => {
    c.fillStyle = "#1b0f2e";
    c.fillRect(0, 0, 512, 128);
    c.strokeStyle = "#ffc83d";
    c.lineWidth = 8;
    c.strokeRect(6, 6, 500, 116);
    c.fillStyle = "#ffc83d";
    c.font = "900 46px 'Bowlby One', system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText("PIGGY BANK & TRUST", 256, 52);
    c.fillStyle = "#fff1d6";
    c.font = "700 22px Nunito, system-ui, sans-serif";
    c.fillText("Est. last Tuesday · Mostly trustworthy", 256, 98);
  });
  const sign = new Mesh(new PlaneGeometry(2.6, 0.65), new MeshBasicMaterial({ map: tex, toneMapped: false }));
  sign.position.set(0, 2.6, -0.32);
  sign.rotation.y = Math.PI;
  root.add(sign);

  let hop = 0;
  let shown = -1;
  return {
    root,
    poke() { hop = 0.5; },
    update(t: number, savings: number) {
      hop = Math.max(0, hop - 1 / 60);
      head.position.y = 1.86 + Math.sin(t * 2.3) * 0.02 + Math.sin(hop * Math.PI * 2) * 0.12 * (hop > 0 ? 1 : 0);
      head.rotation.y = Math.sin(t * 0.7) * 0.4;
      head.rotation.z = Math.sin(t * 1.9) * 0.05;
      if (savings !== shown) shown = savings;
      const goal = 0.55 + Math.min(1.25, Math.log10(1 + Math.max(0, shown)) / 3);
      const s = piggyRoot.scale.x + (goal - piggyRoot.scale.x) * 0.05;
      piggyRoot.scale.setScalar(s);
      piggyRoot.position.y = 0.55 * s + 0.05;
      piggy.rotation.z = Math.sin(t * 1.4) * 0.03;
    },
  };
}
