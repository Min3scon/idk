// The penthouse and the city around it: the game's renderer settings, sky (src/world/sky.ts) and day/night curve
// (daylight.ts) on the viewer's local clock; the apartment drawn by the game's interior builder (src/world/interior.ts,
// Blender furniture) plus a glass north wall, a glass meeting corner, the kitchen island, test bench, whiteboard and
// screens; and an instanced city far below with lit windows at night. About 40 draw calls before the people.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, Fog, Group, HemisphereLight,
  InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshToonMaterial, NeutralToneMapping, Object3D, PerspectiveCamera, PlaneGeometry,
  Quaternion, RepeatWrapping, SRGBColorSpace, Scene, Vector3, WebGLRenderer, type Texture,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { anchor, flat, preload, type ModelName } from "../assets/models";
import { loadAvatarModels } from "../avatar/look-parts";
import { SOFT_RATIO, cheapRendering, softwareGpu } from "../game/software";
import { daylightAt } from "../world/daylight";
import { createInteriorView } from "../world/interior";
import { canvasTex, glow, gradientMap, toon } from "../world/materials";
import { createSky } from "../world/sky";
import { add, merged, rng, type Parts } from "../world/townlife-geo";
import { WALL_T } from "../../shared/interiors";
import { B, BENCH, BOARD, DESKS, H, ISLAND, MEET, SCREEN, STOVE, TV, studioInterior } from "./room";
import { ATLAS, screen, type Screen } from "./screens";

const FURNITURE: ModelName[] = ["furniture/desk", "furniture/longtable", "furniture/tv", "furniture/sofa", "furniture/coffee", "furniture/armchair",
  "furniture/kitchen", "furniture/stove", "furniture/fridge", "furniture/bookshelf", "furniture/plant", "furniture/lamp", "furniture/pool", "furniture/jukebox"];
/** Street level, far below the penthouse floor (y 0). */
const GROUND = -80;
const BX = new BoxGeometry(1, 1, 1), CY = new CylinderGeometry(0.5, 0.5, 1, 10);

export interface World {
  renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera; soft: boolean;
  monitors: Screen; tv: Screen; board: Screen; testWall: Screen; meeting: Screen;
  /** The pan on the stove (shown while someone cooks). */
  pan: Object3D;
  /** Hide the outer walls between the camera and the room (camera position). */
  cutaway(x: number, z: number): void;
  /** Sky, lights and city windows for this local hour; t = seconds (stars twinkle, clouds drift). */
  daylight(hour: number, t: number): void;
}

export async function createWorld(canvas: HTMLCanvasElement): Promise<World> {
  const soft = softwareGpu();
  if (soft) cheapRendering();
  const renderer = new WebGLRenderer({ canvas, antialias: !soft, powerPreference: "high-performance" });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = NeutralToneMapping;
  renderer.setPixelRatio(soft ? SOFT_RATIO : Math.min(devicePixelRatio, 1.5));
  const scene = new Scene();
  const bg = new Color(0xb4dcf6), fog = new Fog(0xb4dcf6, 160, 760);
  scene.background = bg; scene.fog = fog;
  const camera = new PerspectiveCamera(50, 1, 0.1, 1600);
  const hemi = new HemisphereLight(0xd4eaff, 0x9a8462, 2), sun = new DirectionalLight(0xfff6e6, 2.4);
  scene.add(hemi, sun, sun.target);
  const sky = createSky(scene, "low", { hemi, sun, fog, bg });

  await Promise.all([preload(FURNITURE), loadAvatarModels()]);

  // ---- the apartment, by the game's interior builder (re-shown when night falls: windows and lamps change)
  const view = createInteriorView(scene), it = studioInterior();
  let night = daylightAt(localHour()).lamps > 0.5;
  view.show(it, night);

  const tp: Parts = [], gp: Parts = [], glass: Parts = [];
  const box = (p: Parts, col: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
    add(p, BX, col, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, 0, x1 - x0, y1 - y0, z1 - z0);
  const FRAME = 0x2a2634, T = WALL_T;

  // north: floor-to-ceiling glass in a dark frame, mullions every 2 m
  box(glass, 0xcfe8ff, B.minX, B.maxX, 0, H, B.minZ - 0.01, B.minZ + 0.01);
  box(tp, FRAME, B.minX - T / 2, B.maxX + T / 2, -0.02, 0.1, B.minZ - 0.07, B.minZ + 0.07);
  box(tp, FRAME, B.minX - T / 2, B.maxX + T / 2, H - 0.12, H, B.minZ - 0.07, B.minZ + 0.07);
  for (let x = B.minX; x <= B.maxX + 0.01; x += 2) box(tp, FRAME, x - 0.05, x + 0.05, 0, H, B.minZ - 0.06, B.minZ + 0.06);

  // the meeting corner: low glass screens (2.1 m) with a frosted band and a doorway
  const GH = 2.1, GX = MEET.glassX, GZ = MEET.glassZ;
  const pane = (x0: number, x1: number, z0: number, z1: number) => {
    box(glass, 0xd8f0ff, x0, x1, 0.06, GH, z0, z1);
    box(glass, 0xf2b632, x0, x1, 1.0, 1.16, z0 - 0.004, z1 + 0.004);
    box(tp, FRAME, x0 - 0.03, x1 + 0.03, GH, GH + 0.06, z0 - 0.025, z1 + 0.025);
    box(tp, FRAME, x0 - 0.03, x1 + 0.03, 0, 0.06, z0 - 0.025, z1 + 0.025);
  };
  pane(GX - 0.015, GX + 0.015, B.minZ + T / 2, GZ);
  pane(GX, MEET.doorX[0], GZ - 0.015, GZ + 0.015);
  pane(MEET.doorX[1], B.maxX - T / 2, GZ - 0.015, GZ + 0.015);
  for (const [x, z] of [[GX, GZ], [MEET.doorX[0], GZ], [MEET.doorX[1], GZ], [GX, B.minZ + T / 2]]) box(tp, FRAME, x - 0.04, x + 0.04, 0, GH + 0.06, z - 0.04, z + 0.04);

  // kitchen island with a coffee machine, cups and a fruit bowl
  const I = ISLAND;
  box(tp, 0xfff6e6, I.minX + 0.04, I.maxX - 0.04, 0, 0.88, I.minZ + 0.04, I.maxZ - 0.04);
  box(tp, 0x2fa79b, I.maxX - 0.03, I.maxX - 0.02, 0.1, 0.8, I.minZ + 0.1, I.maxZ - 0.1);
  box(tp, 0xf4f0e8, I.minX - 0.04, I.maxX + 0.04, 0.88, 0.95, I.minZ - 0.04, I.maxZ + 0.04);
  const mx = (I.minX + I.maxX) / 2, mz = I.minZ + 0.25;
  box(tp, 0x2a2a30, mx - 0.16, mx + 0.16, 0.95, 1.32, mz - 0.14, mz + 0.14);
  box(tp, 0xc0c8d0, mx - 0.12, mx + 0.12, 1.32, 1.36, mz - 0.1, mz + 0.1);
  box(tp, 0x5a3a2a, mx - 0.05, mx + 0.05, 1.12, 1.16, mz + 0.1, mz + 0.18);
  add(tp, CY, 0xd7263d, mx, 1.0, mz + 0.2, 0, 0, 0, 0.08, 0.1, 0.08);
  add(gp, CY, 0x7dff5c, mx + 0.1, 1.27, mz + 0.145, Math.PI / 2, 0, 0, 0.03, 0.01, 0.03);
  add(tp, CY, 0xfff1d6, mx, 0.99, I.maxZ - 0.45, 0, 0, 0, 0.32, 0.08, 0.32);
  for (const [dx, dz, c] of [[-0.05, -0.05, 0xff6b4a], [0.06, 0.0, 0xffd23f], [0.0, 0.07, 0x7dd35a]] as const) add(tp, CY, c, mx + dx, 1.06, I.maxZ - 0.45 + dz, 0, 0, 0, 0.1, 0.1, 0.1);
  for (const [dz, c] of [[0.9, 0xffffff], [1.1, 0x2fa79b]] as const) add(tp, CY, c, mx + 0.2, 0.99, I.minZ + dz, 0, 0, 0, 0.08, 0.09, 0.08);

  // test bench: a long desk under the wall of screens, laptops open, pads and a router
  const Bn = BENCH;
  box(tp, 0xc98d4f, Bn.minX, Bn.maxX, 0.85, 0.9, Bn.minZ, Bn.maxZ);
  for (const z of [Bn.minZ + 0.06, Bn.maxZ - 0.06]) for (const x of [Bn.minX + 0.06, Bn.maxX - 0.06]) box(tp, 0x3a3a44, x - 0.03, x + 0.03, 0, 0.85, z - 0.03, z + 0.03);
  for (const z of [0.55, 1.65, 2.75, 3.85]) {
    box(tp, 0x3a3742, Bn.minX + 0.08, Bn.minX + 0.38, 0.9, 0.92, z - 0.2, z + 0.2);
    add(tp, BX, 0x3a3742, Bn.minX + 0.4, 1.06, z, 0, 0, -0.25, 0.02, 0.28, 0.4);
    add(gp, BX, 0x9ae8ff, Bn.minX + 0.385, 1.06, z, 0, 0, -0.25, 0.005, 0.24, 0.36);
  }
  for (const z of [1.1, 3.3]) box(tp, 0x26346b, Bn.minX + 0.1, Bn.minX + 0.3, 0.9, 0.95, z - 0.08, z + 0.08);
  box(tp, 0xf4f4f4, Bn.maxX - 0.25, Bn.maxX - 0.05, 0.9, 0.96, 2.1, 2.4);
  for (let k = 0; k < 4; k++) add(gp, BX, k % 2 ? 0x7dff5c : 0x3ff6ff, Bn.maxX - 0.26, 0.93, 2.14 + k * 0.07, 0, 0, 0, 0.01, 0.015, 0.03);

  // wall screens and the whiteboard: dark frames, the pictures on their own canvases
  const wallFrame = (z: number, w: number, y0: number, h: number) => box(tp, FRAME, SCREEN.x - 0.05, SCREEN.x, y0 - 0.06, y0 + h + 0.06, z - w / 2 - 0.06, z + w / 2 + 0.06);
  wallFrame(SCREEN.z, SCREEN.w, SCREEN.y0, SCREEN.h);
  wallFrame((Bn.minZ + Bn.maxZ) / 2, Bn.maxZ - Bn.minZ, 1.1, 1.3);
  box(tp, 0xd0d4d8, BOARD.x, BOARD.x + 0.04, BOARD.y0 - 0.05, BOARD.y0 + BOARD.h + 0.05, BOARD.z - BOARD.w / 2 - 0.05, BOARD.z + BOARD.w / 2 + 0.05);
  box(tp, 0xb0b4b8, BOARD.x, BOARD.x + 0.12, BOARD.y0 - 0.08, BOARD.y0 - 0.03, BOARD.z - BOARD.w / 2 + 0.2, BOARD.z + BOARD.w / 2 - 0.2);
  for (const [dz, c] of [[-0.3, 0xd7263d], [-0.2, 0x3b7dd8], [-0.1, 0x1f6b3a]] as const) add(tp, CY, c, BOARD.x + 0.08, BOARD.y0 - 0.01, BOARD.z + dz, Math.PI / 2, 0, 0, 0.03, 0.12, 0.03);

  // the roof terrace around the apartment, with a glass balustrade, and the tower below
  const P = { minX: B.minX - 4, maxX: B.maxX + 4, minZ: B.minZ - 4, maxZ: B.maxZ + 4 };
  box(tp, 0xbfb2a2, P.minX, P.maxX, -0.13, -0.1, P.minZ, B.minZ - T / 2);
  box(tp, 0xbfb2a2, P.minX, B.minX - T / 2, -0.13, -0.1, B.minZ - T / 2, P.maxZ);
  box(tp, 0xbfb2a2, B.maxX + T / 2, P.maxX, -0.13, -0.1, B.minZ - T / 2, P.maxZ);
  box(tp, 0xbfb2a2, B.minX - T / 2, B.maxX + T / 2, -0.13, -0.1, B.maxZ + T / 2, P.maxZ);
  for (const [x0, x1, z0, z1] of [[P.minX, P.maxX, P.minZ, P.minZ], [P.minX, P.maxX, P.maxZ, P.maxZ], [P.minX, P.minX, P.minZ, P.maxZ], [P.maxX, P.maxX, P.minZ, P.maxZ]]) {
    box(glass, 0xd8f0ff, x0 - 0.02, x1 + 0.02, -0.1, 1.0, z0 - 0.02, z1 + 0.02);
    box(tp, FRAME, x0 - 0.05, x1 + 0.05, 1.0, 1.06, z0 - 0.05, z1 + 0.05);
  }
  for (const [x, z] of [[-12.5, -9], [12.5, -9], [-12.5, 9], [12.5, 9], [0, -9.2]]) {
    add(tp, BX, 0xc0582f, x, 0.25, z, 0, 0, 0, 0.9, 0.5, 0.9);
    add(tp, CY, 0x3f9b3a, x, 0.85, z, 0, 0.4, 0, 0.9, 0.8, 0.9);
  }
  const custom = [new Mesh(merged(tp), toon(0xffffff, { vertexColors: true })), new Mesh(merged(gp), glow(0xffffff, { vertexColors: true })),
    new Mesh(merged(glass), glow(0xffffff, { vertexColors: true, opacity: 0.16 }))];
  for (const p of [...tp, ...gp, ...glass]) p.dispose();
  for (const m of custom) { m.matrixAutoUpdate = false; scene.add(m); }

  // ---- the pan (shown while someone cooks): on the front-right ring of the stove
  const pp: Parts = [];
  add(pp, CY, 0x2a2a30, 0, 0.03, 0, 0, 0, 0, 0.3, 0.06, 0.3);
  add(pp, CY, 0xe0a040, 0, 0.055, 0, 0, 0, 0, 0.24, 0.02, 0.24);
  add(pp, BX, 0x2a2a30, 0, 0.05, 0.24, 0, 0, 0, 0.04, 0.03, 0.22);
  const pan = new Mesh(merged(pp), toon(0xffffff, { vertexColors: true }));
  pan.position.set(STOVE.x + 0.15, 0.96, STOVE.z - 0.15);
  pan.visible = false;
  scene.add(pan);

  // ---- screens: the ten monitors share one atlas texture and one draw call
  const monitors = screen(ATLAS.cols * ATLAS.tw, ATLAS.rows * ATLAS.th), deskS = scaleOf("furniture/desk", 1.5, 0.75, 1.5);
  const quads = DESKS.map((d, i) => {
    const g = new PlaneGeometry(0.54 * deskS.x, 0.32 * deskS.y), uv = g.getAttribute("uv") as BufferAttribute;
    const c = i % ATLAS.cols, r = Math.floor(i / ATLAS.cols);
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (c + uv.getX(k)) / ATLAS.cols, 1 - (r + 1 - uv.getY(k)) / ATLAS.rows);
    // the GLB's screen faces the chair (-Z) at local (0, 1.0, 0.588)
    g.applyMatrix4(new Matrix4().compose(new Vector3(d.x, 1.0 * deskS.y, d.z).add(new Vector3(0, 0, 0.583 * deskS.z).applyAxisAngle(UP, d.ry)), new Quaternion().setFromAxisAngle(UP, d.ry + Math.PI), new Vector3(1, 1, 1)));
    return g;
  });
  addScreen(scene, mergeGeometries(quads)!, monitors.tex);
  const tvS = scaleOf("furniture/tv", TV.w, TV.h, TV.d), tv = screen(256, 136);
  addScreen(scene, plane(0.98 * tvS.x, 0.52 * tvS.y, TV.x, 0.88 * tvS.y, TV.z + 0.02 * tvS.z, 0), tv.tex);
  const board = screen(1024, Math.round(1024 * BOARD.h / BOARD.w));
  addScreen(scene, plane(BOARD.w, BOARD.h, BOARD.x + 0.045, BOARD.y0 + BOARD.h / 2, BOARD.z, Math.PI / 2), board.tex);
  const meeting = screen(512, 284);
  addScreen(scene, plane(SCREEN.w, SCREEN.h, SCREEN.x - 0.055, SCREEN.y0 + SCREEN.h / 2, SCREEN.z, -Math.PI / 2), meeting.tex);
  const testWall = screen(1024, 304);
  addScreen(scene, plane(Bn.maxZ - Bn.minZ, 1.3, SCREEN.x - 0.055, 1.1 + 0.65, (Bn.minZ + Bn.maxZ) / 2, -Math.PI / 2), testWall.tex);

  // ---- the city: instanced blocks with lit windows, roads with street lights, our own tower
  const cityMat = cityMaterial();
  scene.add(city(cityMat), tower(cityMat), ground());

  let lastHour = -1, d = daylightAt(0);
  return {
    renderer, scene, camera, soft, monitors, tv, board, testWall, meeting, pan,
    cutaway: (x, z) => view.cutaway(x, z),
    daylight(hour, t) {
      if (Math.abs(hour - lastHour) > 0.01) { lastHour = hour; d = daylightAt(hour); }
      sky.update(d, camera, VIEWER, t);
      cityMat.emissiveIntensity = d.lamps;
      groundMat.emissiveIntensity = d.lamps;
      const n = d.lamps > 0.5;
      if (n !== night) { night = n; view.show(it, night); }
    },
  };
}

const UP = new Vector3(0, 1, 0), VIEWER = { x: 0, z: 0 };
export const localHour = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };

/** The scale interior.ts gives a Blender furniture model for a w x h x d piece (same "size" / "top" rules). */
function scaleOf(name: ModelName, w: number, h: number, d: number): Vector3 {
  const geo = flat(name)!, ref = anchor(name, "size");
  let sx: number, sy: number, sz: number;
  if (ref) { sx = 2 * Math.abs(ref.x); sy = ref.y; sz = 2 * Math.abs(ref.z); }
  else {
    let x0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const g of Object.values(geo)) { g.computeBoundingBox(); const b = g.boundingBox!; x0 = Math.min(x0, b.min.x); x1 = Math.max(x1, b.max.x); y1 = Math.max(y1, b.max.y); z0 = Math.min(z0, b.min.z); z1 = Math.max(z1, b.max.z); }
    sx = x1 - x0; sy = y1; sz = z1 - z0;
  }
  return new Vector3(w / sx, h / (anchor(name, "top")?.y ?? sy), d / sz);
}

function plane(w: number, h: number, x: number, y: number, z: number, ry: number): BufferGeometry {
  return new PlaneGeometry(w, h).rotateY(ry).translate(x, y, z);
}
function addScreen(scene: Scene, g: BufferGeometry, map: Texture) {
  const m = new Mesh(g, new MeshBasicMaterial({ map, toneMapped: false }));
  m.matrixAutoUpdate = false;
  scene.add(m);
}

// ---- city
function cityMaterial(): MeshToonMaterial {
  const r = rng(7);
  const cell = (g: CanvasRenderingContext2D, lit: boolean) => {
    g.fillStyle = lit ? "#000" : "#fff"; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const on = r() < 0.45;
      g.fillStyle = lit ? (on ? (r() < 0.8 ? "#ffd27a" : "#9ae8ff") : "#000") : "#8fa8c8";
      g.fillRect(i * 64 + 14, j * 64 + 14, 36, 40);
    }
  };
  const day = canvasTex(256, 256, (g) => cell(g, false), [1, 1]), lit = canvasTex(256, 256, (g) => cell(g, true), [1, 1]);
  return new MeshToonMaterial({ color: 0xffffff, map: day, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0, gradientMap: gradientMap() });
}
/** A box w x h x d standing on y = 0 whose side faces repeat 4 x 4 windows every 12 m x 14 m; roofs take a wall texel. */
function block(w: number, h: number, d: number): BoxGeometry {
  const g = new BoxGeometry(w, h, d).translate(0, h / 2, 0), uv = g.getAttribute("uv") as BufferAttribute;
  const faces = [[d, h], [d, h], [0, 0], [0, 0], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let k = f * 4; k < f * 4 + 4; k++) {
    const [fw, fh] = faces[f];
    uv.setXY(k, fw ? uv.getX(k) * fw / 12 : 0.02, fh ? uv.getY(k) * fh / 14 : 0.02);
  }
  return g;
}
const TINTS = [0xffe3c2, 0xf7d6e0, 0xd8f0e0, 0xdfe4ff, 0xfff1b8, 0xcfe9f2, 0xe8d8ff, 0xd8ccbc, 0xb8c8d8];
function city(mat: MeshToonMaterial): Group {
  const root = new Group(), r = rng(1234), STEP = 34;
  const kinds = [block(16, 40, 16), block(22, 26, 18), block(12, 64, 12), block(20, 52, 24), block(14, 104, 14)];
  const lots: [number, number, number, number][][] = kinds.map(() => []);
  for (let x = -12 * STEP; x <= 12 * STEP; x += STEP) for (let z = -12 * STEP; z <= 12 * STEP; z += STEP) {
    if (Math.abs(x) < 30 && Math.abs(z) < 30) continue; // our tower's block
    const dist = Math.hypot(x, z), n = r() < 0.4 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      // near: low enough to look over; far: a few towers taller than ours for a skyline
      const kind = dist > 230 && r() < 0.14 ? 4 : dist < 120 ? (r() < 0.5 ? 1 : 0) : Math.floor(r() * 4);
      const off = n === 2 ? (k ? 7 : -7) : 0;
      lots[kind].push([x + off + (r() - 0.5) * 4, z + (r() - 0.5) * 4, r() < 0.5 ? 0 : Math.PI / 2, 0.8 + r() * 0.35]);
    }
  }
  const m4 = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), c = new Color();
  kinds.forEach((g, i) => {
    const im = new InstancedMesh(g, mat, lots[i].length);
    lots[i].forEach(([x, z, ry, k], j) => {
      im.setMatrixAt(j, m4.compose(p.set(x, GROUND, z), q.setFromAxisAngle(UP, ry), s.set(k, k, k * 0.9)));
      im.setColorAt(j, c.setHex(TINTS[Math.floor(r() * TINTS.length)]));
    });
    im.computeBoundingSphere();
    root.add(im);
  });
  return root;
}
function tower(mat: MeshToonMaterial): Mesh {
  const m = new Mesh(block(B.maxX - B.minX + 6, -GROUND - 0.4, B.maxZ - B.minZ + 6), mat);
  m.position.y = GROUND;
  m.updateMatrix(); m.matrixAutoUpdate = false;
  return m;
}
let groundMat: MeshToonMaterial;
function ground(): Mesh {
  const draw = (lit: boolean) => (g: CanvasRenderingContext2D) => { // one 34 m block: road round the edge, a lot in the middle
    g.fillStyle = lit ? "#000" : "#4a4458"; g.fillRect(0, 0, 128, 128);
    if (!lit) { g.fillStyle = "#8a8898"; g.fillRect(16, 16, 96, 96); g.fillStyle = "#6a9a5a"; g.fillRect(22, 22, 84, 84); g.fillStyle = "#fff1d6"; for (let k = 0; k < 128; k += 16) { g.fillRect(k, 1, 8, 2); g.fillRect(1, k, 2, 8); } }
    else { g.fillStyle = "#ffd27a"; for (let k = 8; k < 128; k += 30) { g.fillRect(k, 12, 4, 4); g.fillRect(12, k, 4, 4); g.fillRect(k, 112, 4, 4); g.fillRect(112, k, 4, 4); } }
  };
  const N = 53, size = 34 * N;
  const day = canvasTex(128, 128, draw(false), [N, N]), lit = canvasTex(128, 128, draw(true), [N, N]);
  day.wrapS = day.wrapT = lit.wrapS = lit.wrapT = RepeatWrapping;
  groundMat = new MeshToonMaterial({ color: 0xffffff, map: day, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0, gradientMap: gradientMap(), side: DoubleSide });
  const m = new Mesh(new PlaneGeometry(size, size).rotateX(-Math.PI / 2), groundMat);
  m.position.y = GROUND;
  m.updateMatrix(); m.matrixAutoUpdate = false;
  return m;
}
