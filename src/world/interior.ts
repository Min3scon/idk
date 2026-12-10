// Building interiors (client): builds the interior you are in from shared/interiors, merged per material (one toon
// mesh with vertex colours, one glow mesh for lamps, screens, windows and neon), moves two warm point lights into it,
// and disposes it all when you leave. The lights are made once at boot with intensity 0: changing the light count
// would recompile every shader at the door. Furniture is a Blender GLB furniture/<kind> (src/assets/models.ts MODELS)
// scaled to the piece's w x h x d and merged into the same batches; its moving nodes (safe door + dial, drawers) stay
// separate objects in a group named furniture:<kind> for the animations. Bevelled shapes are the fallback.
// Dollhouse cut-away: each outer wall (with its door, windows and stripe) is its own pair of meshes, hidden while the
// camera is outside it, so the wall you walked in through never hides you; a low stub keeps the room's outline.

import { Box3, BoxGeometry, BufferGeometry, CylinderGeometry, Euler, Group, Matrix4, Mesh, PointLight, Quaternion, SphereGeometry, Vector3, type Scene } from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { WALL_T, type Furniture, type Interior, type RoomKind } from "../../shared/interiors";
import type { Rect } from "../../shared/town";
import { MODELS, anchor, flat, movers, type ModelName } from "../assets/models";
import { glow, toon } from "./materials";
import { addAt, merged, rng, type Parts } from "./townlife-geo";

const plain = (g: BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute("uv"); return n; };
const RB = plain(new RoundedBoxGeometry(1, 1, 1, 1, 0.14));
const BX = plain(new BoxGeometry(1, 1, 1));
const CY = plain(new CylinderGeometry(0.5, 0.5, 1, 10));
const SP = plain(new SphereGeometry(0.5, 8, 6));

const WALLS = [0xffe3c2, 0xf7d6e0, 0xd8f0e0, 0xdfe4ff, 0xfff1b8, 0xf2d2b6, 0xcfe9f2];
const WOOD = [0xb8743a, 0x9c5a2c, 0xc98d4f, 0x8a4a28];
const ACCENT = [0xff6fb0, 0x3fc6c0, 0xffb020, 0x7a5cff, 0xff6b4a, 0x4ab0ff, 0x7dd35a];
// I2: a few colourways per kind (and per kind of shop), picked by the building's seed, so neighbours don't match
const KIND_WALL: Partial<Record<Interior["kind"], number[]>> = { warehouse: [0xb8c4d0, 0xc8c0b0, 0xa8b8c8, 0xd0c8a8], bank: [0xf2ead8, 0xe6eef2, 0xf2e2e6], police: [0xc8d4e8, 0xd4dcc8, 0xd8d0e8], hospital: [0xe4f4f2, 0xf4f0e2, 0xe8eef8], office: [0xe8ecf4, 0xf4ece0, 0xe0f0ea, 0xf0e4f0, 0xdfe8d8] };
const KIND_FLOOR: Partial<Record<Interior["kind"], number[]>> = { warehouse: [0x8f9098, 0x9a9080, 0x7f8a90], bank: [0xd8cfc0, 0xc8b8a8, 0xe0d8d0], police: [0xa8b0c0, 0xb0a8a0], hospital: [0xcfe2de, 0xdde4ea], office: [0x7c8aa0, 0x8a7a6a, 0x6a8a7a, 0x9a8aa8], shop: [0xe0d8c8, 0xd8e4e0, 0xf0dcd0, 0xc8b8a0, 0xe8e0f0, 0xb0c8b8], diner: [0xf0e6d8, 0xf5d8d8, 0xd8e8f5], bar: [0x8a5a3a, 0x6a4a5a, 0x5a6a5a] };
const SUB_WALL: Record<string, number[]> = { garden: [0xdcf0c8, 0xe8f4d0], hardware: [0xd0d4d8, 0xe8dcc0], jeweller: [0xf4e8f8, 0xe8f0ff], barber: [0xf0f4f8, 0xe0f0f8] };
const SUB_FLOOR: Record<string, number[]> = { garden: [0x9a8a68, 0x8a9a6a], hardware: [0x9a9a9a, 0x8a8478], jeweller: [0xf0e8f8, 0xe0d8f0], barber: [0xf5f5f5, 0xe8e0d8], gun: [0x6a4a30, 0x7a6a58] };
const ROOM_FLOOR: Partial<Record<RoomKind, number>> = { bath: 0xe6eef5, kitchen: 0xf0e0c8, vault: 0x6a6a74, cells: 0x9a9aa4, stock: 0x9a8f86, breakroom: 0xe8dcc8 };
const NEON = [0xff3fbf, 0x3ff6ff, 0xfff35c, 0x7dff5c];

export interface InteriorView {
  /** The interior you are in, or null (the city). */
  active: Interior | null;
  /** Camera box: around the interior, above its open top. */
  box: { minX: number; maxX: number; minZ: number; maxZ: number; top: number };
  /** What the camera boom stops at: inner walls and every inner doorway's lintel (outer walls are cut away). */
  camWalls: Rect[];
  /** Hide the outer walls the camera at (x, z) is outside of. Call each frame while inside. */
  cutaway(x: number, z: number): void;
  /** Build and light it (night: windows dark, lamps brighter). Returns main-thread ms. */
  show(it: Interior, night: boolean): number;
  hide(): void;
}

export function createInteriorView(scene: Scene): InteriorView {
  const root = new Group();
  root.name = "interior";
  scene.add(root);
  const lights = [new PointLight(0xffb86b, 0, 16, 1), new PointLight(0xffd29a, 0, 12, 1)];
  for (const l of lights) scene.add(l);
  const toonMat = toon(0xffffff, { vertexColors: true }), glowMat = glow(0xffffff, { vertexColors: true });
  const glassMat = toon(0xffffff, { vertexColors: true, opacity: 0.45 }); // models.ts "glass"
  let meshes: Mesh[] = [];
  /** Outer walls N (minZ), E (maxX), S (maxZ), W (minX): [toon, glow] meshes each. */
  let sides: Mesh[][] = [];

  const view: InteriorView = {
    active: null,
    box: { minX: 0, maxX: 0, minZ: 0, maxZ: 0, top: 0 },
    camWalls: [],
    cutaway(x, z) {
      const b = view.active?.bounds;
      if (!b) return;
      const out = [z < b.minZ, x > b.maxX, z > b.maxZ, x < b.minX];
      sides.forEach((ms, k) => { for (const m of ms) m.visible = !out[k]; });
    },
    show(it, night) {
      const t0 = performance.now();
      view.hide();
      const tp: Parts = [], gp: Parts = [], sp: Parts = [];
      const r = rng(it.seed + it.building);
      const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
      const wallCol = pick(SUB_WALL[it.sub ?? ""] ?? KIND_WALL[it.kind] ?? WALLS), wood = pick(WOOD), accent = pick(ACCENT), accent2 = pick(ACCENT), trim = 0xfff6e6;
      const floorCol = pick(SUB_FLOOR[it.sub ?? ""] ?? KIND_FLOOR[it.kind] ?? [wood, wood, 0xd8c8e0, 0xc8dce8, 0xe8d0b8]);
      const H = it.height, b = it.bounds, T = WALL_T;
      const sp4: Parts[][] = [0, 1, 2, 3].map(() => [[], []]);
      /** Which outer wall (x, z) sits in, or -1 (inside). */
      const sideOf = (x: number, z: number) => Math.abs(z - b.minZ) < 0.2 ? 0 : Math.abs(x - b.maxX) < 0.2 ? 1 : Math.abs(z - b.maxZ) < 0.2 ? 2 : Math.abs(x - b.minX) < 0.2 ? 3 : -1;
      let side = -1; // set while drawing an outer wall's parts
      const box = (g: BufferGeometry, col: number, x: number, y0: number, z: number, sx: number, sy: number, sz: number, lit = false) =>
        addAt(side >= 0 ? sp4[side][lit ? 1 : 0] : lit ? gp : tp, g, col, x, z, 0, 0, y0 + sy / 2, 0, 0, 0, 0, sx, sy, sz);

      // shell: floors per room, ceiling, walls with skirting, lintels and frames over every doorway
      for (const room of it.rooms) {
        const col = ROOM_FLOOR[room.kind] ?? floorCol;
        box(BX, col, (room.minX + room.maxX) / 2, -0.1, (room.minZ + room.maxZ) / 2, room.maxX - room.minX, 0.1, room.maxZ - room.minZ);
      }
      // no ceiling: a dollhouse cut-away on a dark base plate, seen from above (camera.ts)
      box(BX, 0x2a1a3a, (b.minX + b.maxX) / 2, -0.4, (b.minZ + b.maxZ) / 2, b.maxX - b.minX + 8, 0.28, b.maxZ - b.minZ + 8);
      for (const w of it.walls) {
        const x = (w.minX + w.maxX) / 2, z = (w.minZ + w.maxZ) / 2, sx = w.maxX - w.minX, sz = w.maxZ - w.minZ;
        box(BX, trim, x, 0, z, sx + 0.04, 0.14, sz + 0.04);
        side = sideOf(x, z);
        if (side >= 0) { // the stub left when this wall is cut away, just inside the full wall
          const along = sx > sz;
          addAt(tp, BX, wallCol, x, z, 0, 0, 0.25, 0, 0, 0, 0, along ? sx : sx - 0.02, 0.5, along ? sz - 0.02 : sz);
          addAt(tp, BX, trim, x, z, 0, 0, 0.52, 0, 0, 0, 0, along ? sx : sx - 0.02, 0.04, along ? sz - 0.02 : sz);
        }
        box(BX, wallCol, x, 0, z, sx, H, sz);
        box(BX, 0x3a2a4a, x, H - 0.02, z, sx + 0.02, 0.05, sz + 0.02);
        box(BX, accent2, x, 1.0, z, sx + 0.02, 0.06, sz + 0.02);
        side = -1;
      }
      it.doors.forEach((d, k) => {
        side = sideOf(d.x, d.z);
        const along = d.axis === "x", gw = d.w;
        box(BX, wallCol, d.x, 2.3, d.z, along ? gw : T, H - 2.3, along ? T : gw);
        for (const s of [-1, 1]) box(BX, trim, d.x + (along ? s * (gw / 2 - 0.05) : 0), 0, d.z + (along ? 0 : s * (gw / 2 - 0.05)), along ? 0.1 : T + 0.06, 2.3, along ? T + 0.06 : 0.1);
        box(BX, trim, d.x, 2.25, d.z, along ? gw : T + 0.06, 0.1, along ? T + 0.06 : gw);
        if (k === 0) { // the front door, shut behind you, and a glowing EXIT plate above it
          box(RB, wood, d.x, 0, d.z + T / 2 + 0.06, gw, 2.25, 0.1);
          box(BX, night ? 0x2a3a7a : 0xbfe6ff, d.x, 1.4, d.z + T / 2 + 0.0, 0.5, 0.6, 0.06, true);
          box(BX, 0x7dff5c, d.x, 2.45, d.z - T / 2 - 0.05, 0.6, 0.2, 0.05, true);
        }
        side = -1;
      });
      for (const w of it.windows) {
        const along = w.axis === "x";
        side = sideOf(w.x, w.z);
        box(BX, trim, w.x, 0.95, w.z, along ? w.w + 0.2 : T + 0.12, 1.3, along ? T + 0.12 : w.w + 0.2);
        box(BX, night ? 0x2a3a7a : 0xbfe6ff, w.x, 1.05, w.z, along ? w.w : T + 0.14, 1.1, along ? T + 0.14 : w.w, true);
        box(BX, trim, w.x, 1.58, w.z, along ? w.w : T + 0.16, 0.05, along ? T + 0.16 : w.w);
      }
      side = -1;
      const main = it.rooms[0];
      if (it.kind === "shop" || it.kind === "diner" || it.kind === "bar" || it.kind === "bank") {
        box(RB, pick(NEON), (main.minX + main.maxX) / 2, H - 0.9, main.minZ + T / 2 + 0.06, Math.min(6, (b.maxX - b.minX) * 0.4), 0.32, 0.08, true);
      }

      // furniture
      for (const f of it.furniture) if (!place(f, tp, gp, sp, root)) furnish(f, tp, gp, { wood, accent, accent2, r, night });
      meshes = [new Mesh(merged(tp), toonMat), new Mesh(merged(gp), glowMat)];
      if (sp.length) meshes.push(new Mesh(merged(sp), glassMat));
      for (const g of [...tp, ...gp, ...sp]) g.dispose();
      sides = sp4.map(([t, g]) => [new Mesh(merged(t), toonMat), new Mesh(merged(g), glowMat)].filter((m) => m.geometry.getAttribute("position")?.count));
      for (const ps of sp4) for (const p of ps) for (const g of p) g.dispose();
      for (const m of [...meshes, ...sides.flat()]) { m.matrixAutoUpdate = false; root.add(m); }
      view.camWalls = [...it.walls.filter((w) => sideOf((w.minX + w.maxX) / 2, (w.minZ + w.maxZ) / 2) < 0),
        ...it.doors.slice(1).map((d) => d.axis === "x" ? { minX: d.x - d.w / 2, maxX: d.x + d.w / 2, minZ: d.z - T / 2, maxZ: d.z + T / 2 } : { minX: d.x - T / 2, maxX: d.x + T / 2, minZ: d.z - d.w / 2, maxZ: d.z + d.w / 2 })];

      // two warm lamps: the main room and the biggest other room
      const other = it.rooms.slice(1).sort((p, q) => (q.maxX - q.minX) * (q.maxZ - q.minZ) - (p.maxX - p.minX) * (p.maxZ - p.minZ))[0] ?? main;
      [main, other].forEach((m, k) => {
        lights[k].position.set((m.minX + m.maxX) / 2, H - 0.5, (m.minZ + m.maxZ) / 2);
        lights[k].distance = Math.max(12, Math.hypot(m.maxX - m.minX, m.maxZ - m.minZ));
        lights[k].intensity = (k ? 2.5 : 3.5) * (night ? 1.3 : 1);
      });
      view.box = { minX: b.minX - 4, maxX: b.maxX + 4, minZ: b.minZ - 4, maxZ: b.maxZ + 4, top: 14 };
      view.active = it;
      return performance.now() - t0;
    },
    hide() {
      for (const m of [...meshes, ...sides.flat()]) { root.remove(m); m.geometry.dispose(); }
      sides = [];
      for (const o of [...root.children]) root.remove(o); // GLB copies share the cached geometry: just drop them
      meshes = [];
      for (const l of lights) l.intensity = 0;
      view.active = null;
    },
  };
  return view;
}

const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3();
const sizes = new Map<ModelName, Vector3>();

/** The model for a piece (two kinds have a second look by size), if it exists. */
function modelOf(f: Furniture): ModelName | undefined {
  const v = f.kind === "fridge" && Math.max(f.w, f.d) > 1.2 ? "fridge_shop" : f.kind === "longtable" && Math.min(f.w, f.d) < 1.2 ? "altar" : f.kind;
  const n = `furniture/${v}`;
  return (MODELS as readonly string[]).includes(n) ? (n as ModelName) : undefined;
}

/** Blender furniture: the static part scaled to w x d (and to h by the model's "top" empty) merged into the room's
 *  batches, moving nodes in a group. False when there is no model or it has not loaded (draw the fallback). */
function place(f: Furniture, tp: Parts, gp: Parts, sp: Parts, root: Group): boolean {
  const name = modelOf(f), geo = name && flat(name);
  if (!name || !geo) return false;
  let size = sizes.get(name);
  if (!size) { // a "size" empty at the footprint's corner (x, h, z) when the model is smaller than its footprint
    const ref = anchor(name, "size"), b = new Box3();
    for (const g of Object.values(geo)) { g.computeBoundingBox(); b.union(g.boundingBox!); }
    sizes.set(name, size = ref ? new Vector3(2 * Math.abs(ref.x), ref.y, 2 * Math.abs(ref.z)) : b.getSize(new Vector3()));
  }
  const q = Math.abs(Math.sin(f.ry)) > 0.5, w = q ? f.d : f.w, d = q ? f.w : f.d;
  _s.set(w / size.x, f.h / (anchor(name, "top")?.y ?? size.y), d / size.z);
  _m.compose(_p.set(f.x, 0, f.z), _q.setFromEuler(_e.set(0, f.ry, 0)), _s);
  for (const [k, g] of Object.entries(geo)) (k === "glow" ? gp : k === "glass" ? sp : tp).push(g.clone().applyMatrix4(_m));
  const mv = movers(name);
  if (mv.length) {
    const grp = new Group();
    grp.name = `furniture:${f.kind}`;
    grp.position.copy(_p); grp.rotation.y = f.ry; grp.scale.copy(_s);
    grp.add(...mv);
    const door = grp.getObjectByName("door"), dial = grp.getObjectByName("dial");
    if (door && dial) { grp.updateMatrixWorld(true); door.attach(dial); } // the dial swings open with the door
    root.add(grp);
  }
  return true;
}

interface Style { wood: number; accent: number; accent2: number; r: () => number; night: boolean }

/** One piece of furniture in local space (front = +Z, size w x d, height h), rotated into place. */
function furnish(f: Furniture, tp: Parts, gp: Parts, s: Style) {
  const q = Math.abs(Math.sin(f.ry)) > 0.5, w = q ? f.d : f.w, d = q ? f.w : f.d, h = f.h;
  const P = (g: BufferGeometry, col: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, lit = false) =>
    addAt(lit ? gp : tp, g, col, f.x, f.z, f.ry, x, y + sy / 2, z, 0, 0, 0, sx, sy, sz);
  const legs = (top: number, col: number, iw = w, id = d) => { for (const a of [-1, 1]) for (const c of [-1, 1]) P(BX, col, a * (iw / 2 - 0.08), 0, c * (id / 2 - 0.08), 0.08, top, 0.08); };
  const chair = (x: number, z: number, face: number, col: number) => { P(RB, col, x, 0.42, z, 0.45, 0.1, 0.45); P(RB, col, x, 0.42, z - face * 0.2, 0.45, 0.5, 0.08); for (const a of [-1, 1]) for (const c of [-1, 1]) P(BX, 0x5a3a2a, x + a * 0.18, 0, z + c * 0.18, 0.05, 0.42, 0.05); };
  const { wood, accent, accent2, r } = s;
  const bright = () => ACCENT[Math.floor(r() * ACCENT.length)];
  switch (f.kind) {
    case "rug": P(BX, accent, 0, 0, 0, w, 0.02, d); P(BX, 0xfff1d6, 0, 0.002, 0, w - 0.3, 0.02, d - 0.3); P(BX, accent2, 0, 0.004, 0, w - 0.6, 0.02, d - 0.6); break;
    case "sofa": case "armchair":
      P(RB, accent, 0, 0.1, 0, w, 0.35, d); P(RB, accent, 0, 0.1, -d / 2 + 0.14, w, h - 0.1, 0.28);
      for (const a of [-1, 1]) P(RB, accent, a * (w / 2 - 0.12), 0.1, 0, 0.24, 0.55, d);
      P(RB, 0xfff1d6, 0, 0.45, 0.05, w - 0.5, 0.12, d - 0.35);
      if (f.kind === "sofa") P(RB, accent2, -w / 4, 0.55, -d / 2 + 0.35, 0.4, 0.35, 0.15);
      P(BX, 0x4a2a1a, 0, 0, 0, w - 0.1, 0.1, d - 0.1); break;
    case "tv": P(RB, wood, 0, 0, 0, w, 0.5, d); P(RB, 0x22222a, 0, 0.55, -0.05, w * 0.85, 0.62, 0.08); P(BX, s.night ? 0x5ad1ff : 0x8fe0ff, 0, 0.6, -0.005, w * 0.78, 0.52, 0.02, true); break;
    case "shelf": case "bookshelf": case "rack":
      if (f.kind === "rack") { P(BX, 0x888890, 0, 0, 0, w, 0.06, d); P(BX, 0x888890, 0, h - 0.06, 0, w, 0.06, 0.06); for (const a of [-1, 1]) P(BX, 0x888890, a * (w / 2 - 0.03), 0, 0, 0.05, h, 0.05); for (let x = -w / 2 + 0.2; x < w / 2 - 0.1; x += 0.22) P(RB, bright(), x, h * 0.35, 0, 0.16, h * 0.55, d * 0.8); break; }
      P(RB, wood, 0, 0, 0, w, h, d * 0.3 + 0.02); // back
      for (let y = 0.05; y < h - 0.2; y += 0.48) {
        P(BX, wood, 0, y, 0.02, w, 0.05, d);
        for (let x = -w / 2 + 0.12; x < w / 2 - 0.1; x += 0.13 + r() * 0.08) P(BX, f.kind === "bookshelf" ? bright() : r() < 0.5 ? 0xfff1d6 : bright(), x, y + 0.05, 0.05, 0.1, 0.22 + r() * 0.15, d * 0.7);
      }
      break;
    case "plant": P(CY, 0xc0582f, 0, 0, 0, w * 0.6, 0.45, d * 0.6); P(SP, 0x3f9b3a, 0, 0.4, 0, w, h - 0.35, d); P(SP, 0x5cc04a, 0.1, h * 0.55, 0.05, w * 0.6, h * 0.45, d * 0.6); break;
    case "lamp": P(CY, 0x3a2a2a, 0, 0, 0, 0.3, 0.06, 0.3); P(CY, 0x3a2a2a, 0, 0, 0, 0.05, h - 0.35, 0.05); P(CY, 0xffd27a, 0, h - 0.4, 0, w, 0.4, d, true); break;
    case "dresser": case "cabinet":
      P(RB, wood, 0, 0.05, 0, w, h - 0.05, d);
      for (let y = 0.2; y < h - 0.15; y += 0.3) { P(BX, 0xf5e0c0, 0, y, d / 2, w - 0.12, 0.22, 0.03); P(SP, 0xf2c230, 0, y + 0.08, d / 2 + 0.03, 0.07, 0.07, 0.05); }
      if (f.kind === "dresser") P(SP, accent, w / 4, h, 0, 0.25, 0.2, 0.25);
      break;
    case "coffee": P(RB, wood, 0, 0.32, 0, w, 0.1, d); legs(0.32, wood); P(CY, accent2, -0.2, 0.42, 0, 0.12, 0.12, 0.12); break;
    case "kitchen": P(RB, 0xfff6e6, 0, 0, 0, w, h - 0.06, d); P(BX, 0x5a6a7a, 0, h - 0.06, 0, w + 0.02, 0.06, d + 0.02); P(BX, 0x9ab0c0, w / 4, h - 0.05, 0.05, 0.5, 0.06, 0.35); P(BX, accent, 0, 1.45, -d / 2 + 0.17, w, 0.6, 0.34); break;
    case "stove": P(RB, 0xf5f5f5, 0, 0, 0, w, h - 0.04, d); P(BX, 0x222228, 0, h - 0.04, 0, w, 0.04, d); for (const a of [-1, 1]) for (const c of [-1, 1]) P(CY, 0xff6a20, a * 0.18, h, c * 0.15, 0.18, 0.01, 0.18, true); P(BX, 0x222228, 0, 0.25, d / 2, w - 0.15, 0.35, 0.02); break;
    case "fridge": P(RB, w > 1.2 ? 0xdff4ff : 0xe8f6f0, 0, 0, 0, w, h, d); if (w > 1.2) P(BX, 0xbfe6ff, 0, 0.25, d / 2 + 0.01, w - 0.15, h - 0.4, 0.02, true); else { P(BX, 0xb0c0c0, 0, h * 0.62, d / 2, w - 0.04, 0.02, 0.02); P(BX, 0x888890, w / 2 - 0.12, 0.4, d / 2 + 0.03, 0.04, 0.8, 0.04); } break;
    case "dinette": case "longtable": {
      const tw = f.kind === "longtable" ? w - 0.2 : w - 1.0, td = f.kind === "longtable" ? d - 1.0 : d - 0.9;
      P(RB, wood, 0, 0.7, 0, tw, 0.08, td); legs(0.7, wood, tw, td);
      P(CY, s.night ? 0xffd27a : 0xfff1d6, 0, 0.78, 0, 0.12, 0.2, 0.12, true);
      const n = Math.max(1, Math.floor(tw / 0.7));
      for (let k = 0; k < n; k++) { const x = -tw / 2 + (k + 0.5) * (tw / n); chair(x, td / 2 + 0.3, -1, accent); chair(x, -td / 2 - 0.3, 1, accent); }
      break;
    }
    case "bed": case "hbed": {
      const frame = f.kind === "hbed" ? 0xdde4ea : wood;
      P(RB, frame, 0, 0.1, 0, w, 0.25, d); P(RB, 0xfffaf0, 0, 0.32, 0, w - 0.1, 0.2, d - 0.1);
      P(RB, f.kind === "hbed" ? 0x9ad8e8 : accent, 0, 0.42, 0.25, w - 0.05, 0.14, d * 0.6); P(RB, 0xffffff, 0, 0.48, -d / 2 + 0.3, w * 0.7, 0.14, 0.35);
      P(RB, frame, 0, 0, -d / 2 + 0.05, w, f.kind === "hbed" ? 0.9 : 1.1, 0.1);
      if (f.kind === "hbed") { P(CY, 0xb0b8c0, w / 2 + 0.05, 0, -d / 2 + 0.3, 0.04, 1.8, 0.04); P(RB, 0xbfe6ff, w / 2 + 0.05, 1.5, -d / 2 + 0.3, 0.15, 0.25, 0.08, true); }
      legs(0.1, frame);
      break;
    }
    case "wardrobe": case "locker": case "mailbox": {
      const col = f.kind === "wardrobe" ? wood : f.kind === "locker" ? 0x6a8aa8 : 0xc8a050;
      P(RB, col, 0, 0, 0, w, h, d);
      const n = f.kind === "wardrobe" ? 2 : Math.max(2, Math.round(w / 0.4));
      for (let k = 0; k < n; k++) { const x = -w / 2 + (k + 0.5) * (w / n); P(BX, 0x2a2a30, x - w / n / 2, 0.1, d / 2, 0.02, h - 0.2, 0.02); P(BX, 0xf2c230, x + w / n / 4, h * 0.55, d / 2 + 0.02, 0.05, 0.12, 0.03); if (f.kind !== "wardrobe") for (let y = 0.3; y < h - 0.2; y += 0.45) P(BX, 0x2a2a30, x, y, d / 2 + 0.005, w / n - 0.1, 0.02, 0.02); }
      break;
    }
    case "tub": P(RB, 0xffffff, 0, 0, 0, w, h, d); P(BX, 0x7fd8ff, 0, h - 0.12, 0, w - 0.2, 0.06, d - 0.2, true); P(CY, 0xc0c8d0, -w / 2 + 0.12, h, 0, 0.06, 0.3, 0.06); break;
    case "toilet": P(RB, 0xffffff, 0, 0, 0.05, w * 0.8, 0.42, d * 0.7); P(RB, 0xffffff, 0, 0.3, -d / 2 + 0.1, w, 0.5, 0.2); P(CY, accent, 0, 0.42, 0.05, w * 0.75, 0.04, d * 0.6); break;
    case "sink": P(CY, 0xffffff, 0, 0, 0, 0.18, 0.75, 0.18); P(RB, 0xffffff, 0, 0.75, 0, w, 0.18, d); P(BX, 0xbfe6ff, 0, 1.2, -d / 2 + 0.03, w * 0.9, 0.6, 0.03, true); break;
    case "bench": P(RB, wood, 0, 0.38, 0, w, 0.1, d); legs(0.38, 0x3a2a2a); break;
    case "desk": case "bigdesk": {
      const dd = f.kind === "desk" ? 0.75 : 0.95, zc = d / 2 - dd / 2;
      P(RB, f.kind === "bigdesk" ? 0x6a3a1a : wood, 0, 0.7, zc, w, 0.07, dd); P(RB, f.kind === "bigdesk" ? 0x6a3a1a : wood, 0, 0, zc + dd / 2 - 0.05, w - 0.1, 0.7, 0.06);
      if (f.kind === "bigdesk") P(RB, 0x6a3a1a, w / 2 - 0.3, 0, zc, 0.5, 0.7, dd - 0.1); else legs(0.7, 0x3a3a44, w, dd);
      P(RB, 0x22222a, 0, 0.77, zc + 0.15, 0.6, 0.4, 0.05); P(BX, s.night ? 0x5ad1ff : 0x9ae8ff, 0, 0.82, zc + 0.12, 0.54, 0.32, 0.02, true);
      P(BX, 0xfff6e6, -w / 2 + 0.3, 0.77, zc - 0.05, 0.3, 0.03, 0.22);
      chair(0, -d / 2 + 0.35, 1, f.kind === "bigdesk" ? 0x7a2a2a : accent);
      break;
    }
    case "safe": P(RB, 0x4a4e58, 0, 0, 0, w, h, d); P(BX, 0x3a3e48, 0, 0.1, d / 2, w - 0.15, h - 0.2, 0.03); P(CY, 0xf2c230, 0, h * 0.55, d / 2 + 0.04, 0.22, 0.06, 0.22); P(BX, 0xd0d0d8, w * 0.25, h * 0.35, d / 2 + 0.05, 0.05, 0.2, 0.05); break;
    case "counter": {
      P(RB, accent, 0, 0, 0, w, h - 0.06, d); P(RB, 0xfff6e6, 0, h - 0.06, 0, w + 0.06, 0.08, d + 0.06); P(BX, accent2, 0, 0.2, d / 2 + 0.01, w - 0.2, 0.12, 0.02);
      P(RB, 0x2a2a30, -w / 4, h, -0.05, 0.45, 0.25, 0.35); P(BX, 0x7dff5c, -w / 4, h + 0.25, -0.12, 0.3, 0.12, 0.03, true);
      P(RB, 0xf2c230, w / 4, h, 0, 0.3, 0.2, 0.25);
      break;
    }
    case "gondola": P(RB, 0xf5f0e6, 0, 0, 0, w, 0.12, d); P(BX, 0xd8d0c0, 0, 0, 0, w - 0.1, h, 0.08); for (let y = 0.15; y < h - 0.1; y += 0.45) for (const side of [-1, 1]) { P(BX, 0xf5f0e6, 0, y, side * d / 4, w, 0.04, d / 2 - 0.04); for (let x = -w / 2 + 0.15; x < w / 2 - 0.1; x += 0.22) P(BX, bright(), x, y + 0.04, side * d / 4, 0.16, 0.24, d / 2 - 0.15); } break;
    case "display": P(RB, 0x2a2a3a, 0, 0, 0, w, 0.8, d); P(BX, 0xbfe6ff, 0, 0.8, 0, w - 0.06, 0.22, d - 0.06, true); for (let k = 0; k < 4; k++) P(SP, k % 2 ? 0xf2c230 : 0x3ff6ff, -w / 2 + 0.25 + k * (w - 0.5) / 3, 0.82, 0, 0.12, 0.08, 0.12, true); break;
    case "crate": P(RB, 0xc89050, 0, 0, 0, w, h, d); for (const y of [0.25, 0.65]) P(BX, 0x8a5a2a, 0, y * h, 0, w + 0.02, 0.08, d + 0.02); break;
    case "pallet": {
      for (const a of [-1, 1]) for (const c of [-1, 1]) P(BX, 0xff8c1a, a * (w / 2 - 0.05), 0, c * (d / 2 - 0.05), 0.1, h, 0.1);
      for (const y of [0.05, 1.1, 2.15]) { P(BX, 0x3a6aff, 0, y, 0, w, 0.1, d); let x = -w / 2 + 0.2; while (x < w / 2 - 0.6) { const cw = 0.7 + r() * 0.5; if (x + cw > w / 2 - 0.1) break; P(BX, r() < 0.6 ? 0xc89050 : bright(), x + cw / 2, y + 0.1, 0, cw - 0.05, 0.5 + r() * 0.35, d - 0.2); x += cw; } }
      break;
    }
    case "booth": P(RB, 0xd7263d, 0, 0, -d / 2 + 0.25, w, 1.0, 0.5); P(RB, 0xd7263d, 0, 0, d / 2 - 0.25, w, 1.0, 0.5); P(RB, 0xfff6e6, 0, 0.72, 0, w - 0.2, 0.06, d - 1.1); P(CY, 0x888890, 0, 0, 0, 0.1, 0.72, 0.1); break;
    case "jukebox": P(RB, 0x7a3e1d, 0, 0, 0, w, h - 0.3, d); P(SP, 0xff3fbf, 0, h - 0.6, 0, w, 0.6, d * 0.9, true); P(BX, 0xfff35c, 0, 0.5, d / 2, w - 0.2, 0.5, 0.03, true); break;
    case "pool": P(RB, 0x7a3e1d, 0, 0.55, 0, w, 0.25, d); P(BX, 0x1e8a3c, 0, 0.8, 0, w - 0.2, 0.03, d - 0.2); legs(0.55, 0x4a230f); P(SP, 0xffffff, 0.4, 0.83, 0.1, 0.06, 0.06, 0.06); P(SP, 0xd7263d, -0.3, 0.83, -0.2, 0.06, 0.06, 0.06); break;
    case "cell": P(BX, 0x5a5e68, 0, 0, d / 2 - 0.05, w, 0.1, 0.1); P(BX, 0x5a5e68, 0, h - 0.1, d / 2 - 0.05, w, 0.1, 0.1); for (let x = -w / 2 + 0.05; x <= w / 2; x += 0.2) P(CY, 0x7a7e88, x, 0, d / 2 - 0.05, 0.05, h, 0.05); P(RB, 0x9aa0a8, 0, 0, -d / 2 + 0.3, w - 0.3, 0.45, 0.5); break;
    case "stairs": for (let k = 0; k < 10; k++) P(RB, k % 2 ? wood : 0xd8a070, -w / 2 + (k + 0.5) * (w / 10), 0, 0, w / 10 + 0.02, (k + 1) * (h / 10), d); P(BX, 0x4a230f, 0, h, d / 2 - 0.05, w, 0.06, 0.06); break;
    case "barberchair": P(CY, 0xc0c8d0, 0, 0, 0, 0.5, 0.35, 0.5); P(RB, 0xd7263d, 0, 0.35, 0, 0.6, 0.18, 0.6); P(RB, 0xd7263d, 0, 0.5, -0.25, 0.6, 0.55, 0.12); P(BX, 0xbfe6ff, 0, 1.1, -d / 2, 0.8, 0.9, 0.03, true); break;
    case "water": P(RB, 0xf5f5f5, 0, 0, 0, w, h - 0.35, d); P(CY, 0x7fd8ff, 0, h - 0.35, 0, w * 0.6, 0.35, d * 0.6, true); break;
    case "piano": P(RB, 0x1a1a1a, 0, 0, 0, w, h, d); P(BX, 0xffffff, 0, 0.72, d / 2 + 0.05, w - 0.1, 0.05, 0.15); P(RB, 0x1a1a1a, 0, 0, d / 2 + 0.5, 0.9, 0.45, 0.35); break;
    // H2 home potion lab gear (shared/lab.ts): goofy, bright, glowing fizz
    case "lab_cauldron": for (const a of [0, 2.1, 4.2]) P(BX, 0x3a3a44, Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3, 0.07, 0.3, 0.07); P(SP, 0x2a2a33, 0, 0.2, 0, w * 0.9, h * 0.7, d * 0.9); P(CY, 0x6dff8a, 0, h * 0.82, 0, w * 0.7, 0.04, d * 0.7, true); for (const [x, z] of [[-0.12, 0.05], [0.1, -0.1], [0.02, 0.14]]) P(SP, 0xb8ffc4, x, h * 0.86, z, 0.12, 0.12, 0.12, true); break;
    case "lab_bottler": P(BX, 0xc89050, 0, h - 0.06, 0, w, 0.06, d); legs(h - 0.06, 0x8a5a2a); for (let i = 0; i < 6; i++) P(CY, [0xff7ad9, 0x7fd8ff, 0xffe066][i % 3], -w / 2 + 0.2 + i * (w - 0.4) / 5, h, 0, 0.09, 0.26, 0.09, true); break;
    case "lab_mixer": P(RB, 0x6a4bc4, 0, 0, 0, w, h - 0.1, d); P(BX, 0xe8e8f0, 0, h - 0.1, 0, w, 0.04, d); P(CY, 0xbfe6ff, -w / 4, h - 0.06, 0, 0.3, 0.35, 0.3); P(CY, 0xff9a3c, w / 4, h - 0.06, 0, 0.12, 0.5, 0.12); P(SP, 0xff5ab0, w / 4, h + 0.44, 0, 0.22, 0.22, 0.22, true); break;
    case "lab_rack": for (const a of [-1, 1]) P(BX, 0x8a5a2a, a * (w / 2 - 0.04), 0, 0, 0.06, h, d); for (const y of [0.45, 0.9, 1.35]) { P(BX, 0xc89050, 0, y, 0, w - 0.08, 0.03, d); for (let i = 0; i < 3; i++) P(SP, [0x8bd96b, 0xffb3e0, 0xc48bff][i], -w / 3 + i * (w / 3), y + 0.03, 0, 0.16, 0.1, 0.16); } break;
    case "lab_fridge": P(RB, 0xb8f0ff, 0, 0, 0, w, h, d); P(BX, 0x7fd8ff, 0, 0.25, d / 2 + 0.01, w - 0.15, h - 0.5, 0.02, true); P(BX, 0xffffff, w / 2 - 0.12, 0.6, d / 2 + 0.03, 0.04, 0.7, 0.04); P(SP, 0xff5ab0, 0, h + 0.08, 0, 0.18, 0.16, 0.18, true); break;
    default: P(RB, accent, 0, 0, 0, w, h, d);
  }
}
