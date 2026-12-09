// Miniature 3D horse race track along the left wall + the betting counter with its sign.
import {
  BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, Object3D, PlaneGeometry, Scene, SphereGeometry,
} from "three";
import type { HorseTable } from "../../shared/protocol";
import { TABLES } from "../../shared/layout";
import { horsePositions, HORSE_FINISH } from "../../shared/tables/horses";
import { canvasTex, glow, PALETTE, toon } from "./materials";

const N = 6;
const X0 = -17.5, X1 = -15.5; // track width (lanes across x)
const Z_START = -3.4, Z_END = -13.2; // horses run towards -z
const DECK = 1.1; // platform height
const laneX = (i: number) => X0 + ((i + 0.5) / N) * (X1 - X0);
const progZ = (p: number) => Z_START + (Z_END - Z_START) * (0.03 + p * 0.95);
const COATS = [0x8b4a22, 0xf5f0e6, 0x2b1a10, 0xc98a4b, 0x6b6b6b, 0xe8c07a];

export function createHorseTrack(scene: Scene, quality: "low" | "high"): {
  root: Group;
  apply(table: HorseTable): void;
  update(t: number, dt: number, serverNow: number): void;
} {
  const root = new Group();
  root.name = "horse-track";
  scene.add(root);
  const add = (m: Mesh) => (root.add(m), m);

  // --- platform + track surface ---
  const midZ = (Z_START + Z_END) / 2, len = Math.abs(Z_END - Z_START) + 0.6;
  const plat = add(new Mesh(new BoxGeometry(X1 - X0 + 0.5, DECK, len + 0.3), toon(PALETTE.purple)));
  plat.position.set((X0 + X1) / 2, DECK / 2, midZ);
  const turf = canvasTex(64, 256, (g) => {
    for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? "#2fae4c" : "#25923e"; g.fillRect(0, i * 16, 64, 16); }
    g.fillStyle = "#ffffffaa";
    for (let l = 1; l < N; l++) g.fillRect((l * 64) / N - 1, 0, 2, 256);
  });
  const track = add(new Mesh(new PlaneGeometry(X1 - X0, len), toon(0xffffff, { map: turf, key: "hr-turf" })));
  track.rotation.x = -Math.PI / 2;
  track.position.set((X0 + X1) / 2, DECK + 0.01, midZ);
  // finish line (checkered)
  const checker = canvasTex(64, 16, (g) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) { g.fillStyle = (x + y) % 2 ? "#111" : "#fff"; g.fillRect(x * 4, y * 4, 4, 4); } });
  const finishZ = progZ(HORSE_FINISH);
  const fin = add(new Mesh(new PlaneGeometry(X1 - X0, 0.3), toon(0xffffff, { map: checker, key: "hr-check" })));
  fin.rotation.x = -Math.PI / 2;
  fin.position.set((X0 + X1) / 2, DECK + 0.02, finishZ);

  // --- rails + finish arch posts (one InstancedMesh of boxes) ---
  const railGeo = new BoxGeometry(1, 1, 1);
  const rails = new InstancedMesh(railGeo, toon(PALETTE.white), 5);
  const m = new Matrix4();
  const setBox = (im: InstancedMesh, i: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => im.setMatrixAt(i, m.makeScale(sx, sy, sz).setPosition(x, y, z));
  setBox(rails, 0, X0 - 0.1, DECK + 0.15, midZ, 0.08, 0.12, len);
  setBox(rails, 1, X1 + 0.1, DECK + 0.15, midZ, 0.08, 0.12, len);
  setBox(rails, 2, X0 - 0.15, DECK + 0.6, finishZ, 0.12, 1.2, 0.12);
  setBox(rails, 3, X1 + 0.15, DECK + 0.6, finishZ, 0.12, 1.2, 0.12);
  setBox(rails, 4, (X0 + X1) / 2, DECK + 1.25, finishZ, X1 - X0 + 0.5, 0.25, 0.14);
  root.add(rails);
  const flag = add(new Mesh(new PlaneGeometry(X1 - X0 + 0.4, 0.22), toon(0xffffff, { map: checker, key: "hr-check" })));
  flag.position.set((X0 + X1) / 2, DECK + 1.25, finishZ + 0.08);

  // --- bulb rows along the platform edges ---
  const perSide = quality === "high" ? 22 : 12;
  const bulbs = new InstancedMesh(new SphereGeometry(0.07, 8, 6), glow(0xffffff), perSide * 2 + 8);
  const bulbCols = [PALETTE.neonYellow, PALETTE.neonPink, PALETTE.neonCyan].map((c) => new Color(c));
  let bi = 0;
  for (const x of [X0 - 0.25, X1 + 0.25]) for (let i = 0; i < perSide; i++) {
    bulbs.setMatrixAt(bi, m.makeTranslation(x, DECK + 0.02, Z_START + 0.4 + ((Z_END - Z_START - 0.6) * i) / (perSide - 1)));
    bulbs.setColorAt(bi, bulbCols[bi % 3]); bi++;
  }
  for (let i = 0; i < 8; i++) { // bulbs on the finish arch
    bulbs.setMatrixAt(bi, m.makeTranslation(X0 - 0.1 + ((X1 - X0 + 0.2) * i) / 7, DECK + 1.42, finishZ + 0.08));
    bulbs.setColorAt(bi, bulbCols[i % 3]); bi++;
  }
  root.add(bulbs);

  // --- betting counter + sign at the table spot ---
  const spot = TABLES.find((s) => s.kind === "horses") ?? { x: -14.5, z: -11.5, r: 1.4 };
  const counter = add(new Mesh(new CylinderGeometry(spot.r, spot.r + 0.1, 1.05, 20, 1, false, -Math.PI / 2, Math.PI), toon(PALETTE.teal)));
  counter.position.set(spot.x, 0.525, spot.z);
  const top = add(new Mesh(new CylinderGeometry(spot.r + 0.15, spot.r + 0.15, 0.1, 20, 1, false, -Math.PI / 2, Math.PI), toon(PALETTE.gold)));
  top.position.set(spot.x, 1.1, spot.z);
  const signTex = canvasTex(512, 160, (g) => {
    g.fillStyle = "#2a1240"; g.fillRect(0, 0, 512, 160);
    g.strokeStyle = "#ffd23f"; g.lineWidth = 10; g.strokeRect(8, 8, 496, 144);
    g.font = "900 68px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.shadowColor = "#ff3fbf"; g.shadowBlur = 24; g.fillStyle = "#ff8fd8"; g.fillText("HORSE RACE", 256, 66);
    g.shadowColor = "#3ff6ff"; g.font = "800 30px system-ui, sans-serif"; g.fillStyle = "#bff9ff"; g.fillText("🐎 bet • cheer • neigh 🐎", 256, 124);
  });
  const sign = add(new Mesh(new PlaneGeometry(2.6, 0.81), glow(0xffffff, { map: signTex })));
  sign.position.set(spot.x, 2.6, spot.z - 0.4);
  const post = add(new Mesh(new BoxGeometry(0.12, 1.5, 0.12), toon(PALETTE.gold)));
  post.position.set(spot.x, 1.85, spot.z - 0.45);

  // --- horses (instanced parts) ---
  const bodyI = new InstancedMesh(new BoxGeometry(0.22, 0.2, 0.5), toon(0xffffff), N);
  const headI = new InstancedMesh(new BoxGeometry(0.14, 0.32, 0.14), toon(0xffffff), N * 2); // neck+head
  const legI = new InstancedMesh(new BoxGeometry(0.06, 0.24, 0.06), toon(PALETTE.darkWood), N * 4);
  const jockI = new InstancedMesh(new SphereGeometry(0.1, 10, 8), toon(0xffffff), N * 2); // body + helmet
  root.add(bodyI, headI, legI, jockI);
  const coat = (i: number) => new Color(COATS[i % COATS.length]);
  for (let i = 0; i < N; i++) { bodyI.setColorAt(i, coat(i)); headI.setColorAt(i * 2, coat(i)); headI.setColorAt(i * 2 + 1, coat(i)); }

  const pivot = new Object3D();
  const part = new Object3D();
  pivot.add(part);
  let table: HorseTable | null = null;
  const pos = new Array<number>(N).fill(0);
  const shown = new Array<number>(N).fill(0);

  function placeHorse(i: number, z: number, t: number, running: boolean) {
    const ph = t * (running ? 14 : 2) + i * 1.3;
    const bob = running ? Math.abs(Math.sin(ph)) * 0.08 : Math.sin(ph) * 0.01;
    pivot.position.set(laneX(i), DECK + 0.28 + bob, z);
    pivot.rotation.set(running ? Math.sin(ph * 2) * 0.08 : 0, Math.PI, 0); // nose towards -z
    pivot.updateMatrix();
    const P = (x: number, y: number, zz: number, rx = 0) => { part.position.set(x, y, zz); part.rotation.set(rx, 0, 0); part.updateMatrix(); return m.multiplyMatrices(pivot.matrix, part.matrix); };
    bodyI.setMatrixAt(i, P(0, 0, 0));
    headI.setMatrixAt(i * 2, P(0, 0.17, 0.25, 0.5)); // neck
    headI.setMatrixAt(i * 2 + 1, P(0, 0.3, 0.36, 1.35)); // head (snout forward)
    const sw = running ? Math.sin(ph * 2) * 0.7 : 0;
    legI.setMatrixAt(i * 4, P(-0.07, -0.18, 0.18, sw));
    legI.setMatrixAt(i * 4 + 1, P(0.07, -0.18, 0.18, -sw));
    legI.setMatrixAt(i * 4 + 2, P(-0.07, -0.18, -0.18, -sw));
    legI.setMatrixAt(i * 4 + 3, P(0.07, -0.18, -0.18, sw));
    jockI.setMatrixAt(i * 2, P(0, 0.17, 0.02));
    jockI.setMatrixAt(i * 2 + 1, P(0, 0.3, 0.06));
  }

  function apply(t: HorseTable) {
    const changed = !table || table.horses.map((h) => h.color).join() !== t.horses.map((h) => h.color).join();
    table = t;
    if (changed) {
      t.horses.forEach((h, i) => {
        if (i >= N) return;
        const c = new Color(h.color);
        jockI.setColorAt(i * 2, c);
        jockI.setColorAt(i * 2 + 1, c.clone().lerp(new Color(0xffffff), 0.35));
      });
      if (jockI.instanceColor) jockI.instanceColor.needsUpdate = true;
    }
  }

  function update(t: number, dt: number, serverNow: number) {
    let running = false;
    pos.fill(0);
    if (table?.race && table.phase !== "betting") {
      const u = table.phase === "result" ? 1 : (serverNow - table.race.startAt) / table.race.durationMs;
      const p = horsePositions(table.race, u);
      for (let i = 0; i < N; i++) pos[i] = p[i] ?? 0;
      running = table.phase === "racing" && u < 1;
    }
    const k = 1 - Math.exp(-dt * 12);
    for (let i = 0; i < N; i++) {
      shown[i] += (pos[i] - shown[i]) * (Math.abs(pos[i] - shown[i]) > 0.3 ? 1 : k);
      placeHorse(i, progZ(shown[i]), t, running && pos[i] < 0.999);
    }
    for (const im of [bodyI, headI, legI, jockI]) im.instanceMatrix.needsUpdate = true;
    // chasing bulbs
    const step = Math.floor(t * (running ? 12 : 4));
    for (let i = 0; i < bi; i++) bulbs.setColorAt(i, bulbCols[(i + step) % 3]);
    if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
  }

  update(0, 1, 0);
  return { root, apply, update };
}
