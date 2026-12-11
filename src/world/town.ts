// The open town outside the casino (data in shared/town.ts). Night-time, neon, cheap. Streamed in 128 m chunks: at load
// every static item is bucketed into its chunk as recorded draw ops (one pass); a chunk near the viewer replays its ops into
// a few merged vertex-colour meshes (ground, roads, markings, buildings, details, glow, signs: <= 8 draw calls), a little
// per frame within a time budget, and is freed again when far away. Props are instances in shared pools (one
// InstancedMesh per primitive + material, ~12 draw calls for the whole town); chunks take and give back slots.
import {
  Box3, BufferGeometry, CanvasTexture, Color, DirectionalLight, DoubleSide, DynamicDrawUsage, 
  Euler, Fog, Frustum, Group, HemisphereLight, InstancedBufferAttribute, InstancedMesh, Light, Material, Matrix4, Mesh,
  MeshBasicMaterial, MeshToonMaterial, PerspectiveCamera, PlaneGeometry, Quaternion, RepeatWrapping, Scene, Sphere, SRGBColorSpace,
  Texture, Vector3,
} from "three";
import {
  ROADS, SEA_Z, SIDEWALK_W, TOWN_AREAS, TOWN_BUILDINGS, TOWN_PROPS, CASINO_DOOR, type TownBuilding, type AreaKind,
} from "../../shared/town";
import { districtOf } from "../../shared/town";
import { BufferAttribute } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MODELS, flat, type ModelName } from "../assets/models";
import { gradientMap } from "./materials";
import { P, VB } from "./town-geo";
import { KIT, kitBuilding, storeys, type KitPiece, type KitPut } from "./town-kit";
import { LISTINGS } from "../../shared/homes";
import { CHUNK, CHUNK_MARGIN, chunkDist, chunkKey, chunkOf, chunkX, chunkZ, wantedChunks } from "./chunks";
import { createTerrain } from "./terrain";
import { soft } from "./soft";

export interface Town {
  root: Group;
  /** Animates, and streams chunks around the viewer. Pass the camera to build what is in view first and to keep
   *  camera.far matched to the draw distance. */
  update(t: number, dt: number, viewer: { x: number; z: number }, camera?: PerspectiveCamera): void;
  setOutside(outside: boolean): void;
  /** Build everything in range on the next update, at once (a hitch: call it under a cut or a fade). */
  prewarm(): void;
  /** Draw distance in metres (250 / 400 / 600): chunks kept, fog far and camera far follow it. */
  setDrawDistance(m: number): void;
  /** 0 = day (windows and lamps off), 1 = night (today's look). */
  setNight(v: number): void;
  /** Hide the FOR SALE signs of these listings (shared/homes.ts ids: the owned homes). */
  setSold(owned: Iterable<string>): void;
  /** Outdoor hemi light, key light (sun/moon, the one outdoor shadow caster), fog and background: sky.ts drives them. */
  atmos: { hemi: HemisphereLight; sun: DirectionalLight; fog: Fog; bg: Color };
  /** Live streaming numbers for dev pages. */
  stats: { built: number; lastBuildMs: number; worstBuildMs: number; drawDistance: number };
}

/** Anything the building/prop helpers draw into: a real VB, a chunk recorder or an instance sink. */
type Sink = Pick<VB, "add" | "boxMM" | "quad">;
const NOOP: Sink = { add() {}, boxMM() {}, quad() {} };

// layer heights (flat town): >= 2 cm apart, which the depth buffer still separates at the fog line (near plane 0.3 m);
// roads and markings also get polygon offset. Terrain under the city is at -0.14 (terrain.ts Y_BASE).
const Y_BASE = -0.14, Y_AREA = -0.115, Y_WALK = -0.065, Y_ROAD = -0.035, Y_MARK = -0.02;
const AREA_COL: Record<AreaKind, number> = {
  lawn: 0x4f9a48, park: 0x3f8a44, path: 0xd8c49a, sand: 0xe8d29a, lot: 0x7a7480, parking: 0x6a6672, plaza: 0xa88a9a,
  yard: 0x7a766e, pond: 0x1f4f8a, carpet: 0xc0202a, dirt: 0xb39a72, boardwalk: 0x9a6a3a, // dirt light enough to read at night
};
export const SHADOW_BOX = 40; // half-size (m) of the outdoor shadow camera
const FOG_OUT = { color: 0x2a1c46, near: 60, far: 290 };

// ---------------------------------------------------------------- textures
function canvas(w: number, h: number) { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; }
function tex(c: HTMLCanvasElement, repeat = false): CanvasTexture {
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
/** Window grid: 4x4 windows per tile. Returns the wall map (white walls, dark glass) and the lit-window emissive map. */
function windowTextures(): { map: Texture; lit: Texture } {
  const S = 256, cell = 64;
  const a = canvas(S, S), b = canvas(S, S), g = a.getContext("2d")!, e = b.getContext("2d")!;
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, S, S);
  e.fillStyle = "#000000"; e.fillRect(0, 0, S, S);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x = i * cell + 14, y = j * cell + 12, w = cell - 28, h = cell - 22;
    g.fillStyle = "#d8d4dc"; g.fillRect(i * cell, j * cell + cell - 6, cell, 6); // floor band
    g.fillStyle = "#1c2238"; g.fillRect(x, y, w, h);
    g.fillStyle = "#c8c4cc"; g.fillRect(x + w / 2 - 1, y, 2, h);
    const r = rnd();
    if (r < 0.42) {
      const col = r < 0.06 ? "#7fe8ff" : r < 0.1 ? "#ff9fe0" : r < 0.3 ? "#ffd27a" : "#ffe9b8";
      e.fillStyle = col; e.fillRect(x, y, w, h);
      e.fillStyle = "rgba(0,0,0,0.35)"; e.fillRect(x, y + h * 0.6, w, h * 0.4); // half-drawn blind
    }
  }
  const map = tex(a, true), lit = tex(b, true);
  return { map, lit };
}

/** One shared sign atlas: 4 slots of 256x64 per row, as many rows as needed. */
function signAtlas(texts: { text: string; color: string; neon: boolean }[]) {
  const rows = Math.max(1, Math.ceil(texts.length / 4)), c = canvas(1024, rows * 64), g = c.getContext("2d")!;
  g.fillStyle = "#000"; g.fillRect(0, 0, 1024, rows * 64);
  g.fillStyle = "#fff"; g.fillRect(0, 0, 2, 2); // white texel (outside every slot uv): the chunk glow shares the sign mesh
  const slots = new Map<string, number>();
  texts.forEach(({ text, color, neon }, i) => {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 64;
    g.save(); g.translate(x, y);
    g.fillStyle = neon ? "#140a1c" : "#f0e8d6"; g.fillRect(2, 2, 252, 60);
    if (neon) { g.strokeStyle = color; g.lineWidth = 3; g.strokeRect(6, 6, 244, 52); }
    let fs = 34; g.font = `bold ${fs}px "Arial Black", Arial, sans-serif`;
    while (g.measureText(text).width > 232 && fs > 10) { fs -= 1; g.font = `bold ${fs}px "Arial Black", Arial, sans-serif`; }
    g.textAlign = "center"; g.textBaseline = "middle";
    if (neon) { g.shadowColor = color; g.shadowBlur = 10; }
    g.fillStyle = neon ? color : "#2a2030"; g.fillText(text, 128, 33);
    g.restore();
    slots.set(text, i);
  });
  const t = tex(c);
  const uv = (i: number) => { const u0 = (i % 4) / 4, v1 = 1 - Math.floor(i / 4) / rows, e = 0.125 / rows; return { u0: u0 + 0.002, u1: u0 + 0.25 - 0.002, v0: v1 - 1 / rows + e, v1: v1 - e }; };
  return { tex: t, slots, uv, white: [1 / 1024, 1 - 1 / (rows * 64)] as const };
}


// ---------------------------------------------------------------- props
/** Prop sinks of one distance LOD: opaque (the kit material: tint parts take the instance colour), glass, glow. */
interface GlbSinks { t: Sink; gl: Sink; g: Sink }
/** A Blender street prop (models.ts prop/<kind>, origin at its foot) as instances of its flattened geometry: the full model
 *  into the near sinks (instances a chunk holds while its kit is shown) and prop/<kind>_lod into the far ones (merged into
 *  the chunk's far-box layers: no extra draw calls). Turned by ry, scaled by s
 *  (columns and pylons only across: their s is girth), lifted by y; tint colours the tint parts (umbrella canopies,
 *  containers). False when there is no model or it has not loaded (draw the primitives). */
function glbProp(near: GlbSinks, far: GlbSinks, k: (typeof TOWN_PROPS)[number], ry = k.ry, y = 0, tint = 0xffffff): boolean {
  const full = tinted(`prop/${k.kind}`), lod = tinted(`prop/${k.kind}_lod`) ?? full;
  if (!full || !lod) return false;
  const sy = k.kind === "column" || k.kind === "pylon" ? 1 : k.s;
  for (const [o, g] of [[near, full], [far, lod]] as const) {
    if (g.opaque) o.t.add(g.opaque, tint, k.x, y, k.z, 0, ry, 0, k.s, sy, k.s);
    if (g.glass) o.gl.add(g.glass, 0xffffff, k.x, y, k.z, 0, ry, 0, k.s, sy, k.s);
    if (g.glow) o.g.add(g.glow, 0xffffff, k.x, y, k.z, 0, ry, 0, k.s, sy, k.s);
  }
  return true;
}

function addProp(d: Sink, glow: Sink, pools: Sink, heads: Sink, k: (typeof TOWN_PROPS)[number], high: boolean, N: GlbSinks, F: GlbSinks) {
  const { x, z, ry, s } = k;
  const leaf = high ? P.ico1 : P.ico;
  if (k.kind === "container") { if (glbProp(N, F, { ...k, s: 1 }, 0, (k.s >= 2 ? k.s - 1 : 0) * 2.6, k.color ?? 0x8a8f96)) return; } // s = stack level
  else if (k.kind !== "lamp" && glbProp(N, F, k, ry, 0, k.color ?? 0xffffff)) return;
  switch (k.kind) {
    case "tree":
      d.add(P.cyl6, 0x5a3a22, x, 1.2 * s, z, 0, 0, 0, 0.22 * s, 2.4 * s, 0.22 * s);
      d.add(leaf, 0x2f7a3a, x, 3.2 * s, z, 0, ry, 0, 1.7 * s, 1.5 * s, 1.7 * s);
      d.add(leaf, 0x3f8f44, x + 0.5 * s, 3.9 * s, z + 0.3 * s, 0, ry, 0, 1.1 * s);
      break;
    case "pine":
      d.add(P.cyl6, 0x4a2e1a, x, 0.8 * s, z, 0, 0, 0, 0.2 * s, 1.6 * s, 0.2 * s);
      d.add(P.cone6, 0x1f5a3a, x, 2.6 * s, z, 0, ry, 0, 1.6 * s, 2.6 * s, 1.6 * s);
      d.add(P.cone6, 0x2a6a44, x, 4.0 * s, z, 0, ry, 0, 1.1 * s, 2.0 * s, 1.1 * s);
      break;
    case "palm": {
      const lean = 0.18, tx = x + Math.sin(ry) * 1.0 * s, tz = z + Math.cos(ry) * 1.0 * s;
      d.add(P.cyl6, 0x8a6a42, (x + tx) / 2, 2.6 * s, (z + tz) / 2, Math.cos(ry) * lean, 0, -Math.sin(ry) * lean, 0.2 * s, 5.4 * s, 0.2 * s);
      for (let i = 0; i < 6; i++) { const a = ry + (i / 6) * Math.PI * 2; d.add(P.cone4, i % 2 ? 0x2f9a4a : 0x3fb05a, tx + Math.sin(a) * 1.1 * s, 5.2 * s, tz + Math.cos(a) * 1.1 * s, Math.PI / 2 + 0.35, a, 0, 0.45 * s, 2.6 * s, 0.12 * s); }
      d.add(P.sph, 0x6a4a2a, tx, 5.3 * s, tz, 0, 0, 0, 0.35 * s);
      break;
    }
    case "bush": d.add(leaf, 0x2f7a3a, x, 0.4 * s, z, 0, ry, 0, 0.9 * s, 0.7 * s, 0.9 * s); break;
    case "lamp": {
      const ax = Math.sin(ry + Math.PI / 2), az = Math.cos(ry + Math.PI / 2);
      // the arm reaches out over the road: which side depends on where the road is (nearest centre line)
      let sx = 0, sz = 0, best = Infinity;
      for (const r of ROADS) {
        const dx = r.bx - r.ax, dz = r.bz - r.az, l2 = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / l2));
        const px = r.ax + dx * t - x, pz = r.az + dz * t - z, dd = Math.hypot(px, pz);
        if (dd < best) { best = dd; sx = px / dd; sz = pz / dd; }
      }
      void ax; void az;
      if (!glbProp(N, F, k, Math.atan2(sx, sz))) { // the model's arm reaches along +Z to the head at (0, 5, 1.5)
        d.add(P.cyl6, 0x2a2a38, x, 2.6, z, 0, 0, 0, 0.09, 5.2, 0.09);
        d.add(P.box, 0x2a2a38, x + sx * 0.8, 5.15, z + sz * 0.8, 0, Math.atan2(sx, sz), 0, 0.08, 0.08, 1.6);
      }
      heads.add(P.sph, 0xffe2a0, x + sx * 1.5, 5.0, z + sz * 1.5, 0, 0, 0, 0.32, 0.18, 0.32);
      pools.add(P.disc, 0xffb860, x + sx * 1.5, Y_MARK + 0.012, z + sz * 1.5, -Math.PI / 2, 0, 0, 4.2, 4.2, 1);
      break;
    }
    case "hydrant":
      d.add(P.cyl6, 0xd7263d, x, 0.35, z, 0, 0, 0, 0.18, 0.7, 0.18);
      d.add(P.sph, 0xd7263d, x, 0.72, z, 0, 0, 0, 0.17);
      d.add(P.cyl6, 0xf2c230, x, 0.45, z, 0, 0, Math.PI / 2, 0.07, 0.5, 0.07);
      break;
    case "bench":
      d.add(P.box, 0x8a5a2a, x, 0.45, z, 0, ry, 0, 1.7, 0.08, 0.55);
      d.add(P.box, 0x8a5a2a, x - Math.sin(ry) * 0.25, 0.8, z - Math.cos(ry) * 0.25, 0, ry, 0, 1.7, 0.4, 0.06);
      d.add(P.box, 0x2a2a30, x, 0.22, z, 0, ry, 0, 1.5, 0.44, 0.45);
      break;
    case "container": {
      const level = k.s >= 2 ? k.s - 1 : 0, y = 1.3 + level * 2.6, col = k.color ?? 0x8a8f96;
      d.add(P.box, col, x, y, z, 0, 0, 0, 12, 2.55, 2.45);
      for (let i = -5; i <= 5; i += 1) d.add(P.box, new Color(col).multiplyScalar(0.75).getHex(), x + i, y, z, 0, 0, 0, 0.12, 2.5, 2.52);
      break;
    }
    case "dumpster": d.add(P.box, 0x2f6a3a, x, 0.65, z, 0, ry, 0, 2, 1.3, 1.2); d.add(P.box, 0x1f4a2a, x, 1.35, z, 0.15, ry, 0, 2.05, 0.08, 1.25); break;
    case "umbrella": d.add(P.cyl6, 0xffffff, x, 1.2, z, 0, 0, 0, 0.04, 2.4, 0.04); d.add(P.cone6, k.color ?? 0xff4fa3, x, 2.4, z, 0, 0, 0, 1.4, 0.6, 1.4); break;
    case "pump": d.add(P.box, 0xff6b00, x, 0.8, z, 0, 0, 0, 0.8, 1.6, 0.5); glow.add(P.box, 0xfff35c, x, 1.3, z + 0.26, 0, 0, 0, 0.5, 0.25, 0.02); break;
    case "canopyPost": d.add(P.cyl6, 0xf5f0e6, x, 2.5, z, 0, 0, 0, 0.3, 5, 0.3); break;
    case "column": d.add(P.cyl10, 0xf2c230, x, 4.5, z, 0, 0, 0, 0.7 * s, 9, 0.7 * s); d.add(P.box, 0x3a1a4a, x, 0.2, z, 0, 0, 0, 1.8 * s, 0.4, 1.8 * s); break;
    case "pylon": {
      d.add(P.box, 0x2a1240, x, 5, z, 0, 0, 0, 1.6 * s, 10, 1.6 * s);
      glow.add(P.box, 0xff3fbf, x, 5, z, 0, 0, 0, 1.7 * s, 0.15, 1.7 * s);
      glow.add(P.box, 0x3ff6ff, x, 8, z, 0, 0, 0, 1.7 * s, 0.15, 1.7 * s);
      glow.add(P.sph, 0xfff35c, x, 10.8 * s, z, 0, 0, 0, 1.1 * s);
      break;
    }
    case "rock": d.add(P.ico, 0x6a6a72, x, 0.5 * s, z, 0.3, ry, 0.2, 1.2 * s, 0.9 * s, 1.0 * s); break;
    case "fountain":
      d.add(P.cyl10, 0xd8d0c0, x, 0.35, z, 0, 0, 0, 4.2 * s, 0.7, 4.2 * s);
      glow.add(P.disc, 0x2a8ad8, x, 0.66, z, -Math.PI / 2, 0, 0, 3.9 * s, 3.9 * s, 1);
      d.add(P.cyl10, 0xd8d0c0, x, 1.4, z, 0, 0, 0, 0.5, 2.0, 0.5);
      glow.add(P.sph, 0x7fe8ff, x, 2.7, z, 0, 0, 0, 0.6, 0.9, 0.6);
      break;
    case "bandstand":
      d.add(P.cyl10, 0xf5f0e6, x, 0.4, z, 0, 0, 0, 5 * s, 0.8, 5 * s);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; d.add(P.cyl6, 0xf5f0e6, x + Math.sin(a) * 4.4, 2.4, z + Math.cos(a) * 4.4, 0, 0, 0, 0.15, 3.2, 0.15); }
      d.add(P.cone6, 0xd7263d, x, 4.8, z, 0, 0, 0, 5.6, 1.8, 5.6);
      break;
    case "billboard": {
      const c = Math.cos(ry), sn = Math.sin(ry);
      for (const o of [-4, 4]) d.add(P.box, 0x3a3a44, x + o * c, 3, z - o * sn, 0, 0, 0, 0.3, 6, 0.3);
      d.add(P.box, 0x2a2030, x, 7.2, z, 0, ry, 0, 10.4, 4.4, 0.3);
      break;
    }
    case "valet":
      d.add(P.box, 0xd7263d, x, 0.6, z, 0, 0, 0, 0.9, 1.2, 0.7);
      d.add(P.box, 0xf2c230, x, 1.25, z, 0, 0, 0, 1.0, 0.1, 0.8);
      break;
    case "crane": { // dock gantry: four legs (the colliders), boom out over the water (+z)
      for (const a of [-4, 4]) for (const b of [-5, 5]) d.add(P.box, 0xf2a01a, x + a, 9, z + b, 0, 0, 0, 0.8, 18, 0.8);
      for (const a of [-4, 4]) d.add(P.box, 0xf2a01a, x + a, 18, z, 0, 0, 0, 0.9, 0.9, 11);
      d.add(P.box, 0xf2a01a, x, 19.2, z + 8, 0, 0, 0, 9, 1.2, 30);
      d.add(P.box, 0x2a2a38, x, 17, z + 3, 0, 0, 0, 2.4, 2, 2.4);
      d.add(P.cyl6, 0x2a2a38, x, 12, z + 18, 0, 0, 0, 0.05, 14, 0.05);
      glow.add(P.sph, 0xff2040, x, 20, z + 22.5, 0, 0, 0, 0.35);
      break;
    }
    case "watertower": // the outskirts landmark: a tank on stilts (collider r 5 * s)
      for (const [a, b] of [[-3, -3], [3, -3], [3, 3], [-3, 3]]) d.add(P.cyl6, 0x8a8f96, x + a * s, 7 * s, z + b * s, 0, 0, 0, 0.3 * s, 14 * s, 0.3 * s);
      d.add(P.cyl10, 0xb8c4cc, x, 17 * s, z, 0, 0, 0, 5 * s, 6 * s, 5 * s);
      d.add(P.cone6, 0x8a949c, x, 21 * s, z, 0, 0, 0, 5.3 * s, 2 * s, 5.3 * s);
      d.add(P.box, 0xff4fa3, x, 17 * s, z, 0, ry, 0, 10.2 * s, 1 * s, 2 * s);
      break;
    case "atm":
      d.add(P.box, 0x2a2a38, x, 0.8, z, 0, ry, 0, 0.8, 1.6, 0.6);
      glow.add(P.box, 0x3ff6ff, x + Math.sin(ry) * 0.31, 1.25, z + Math.cos(ry) * 0.31, 0, ry, 0, 0.5, 0.35, 0.02);
      glow.add(P.box, 0x7dff5c, x + Math.sin(ry) * 0.31, 1.75, z + Math.cos(ry) * 0.31, 0, ry, 0, 0.7, 0.2, 0.02);
      break;
    case "lifeguard": d.add(P.box, 0xffffff, x, 2, z, 0, 0, 0, 2.2, 0.2, 2.2); break;
  }
}

const BILLBOARDS = ["EAT MORE PIE", "LAWYER? PROBABLY.", "TRY OUR NEW GRAVY", "YOU LOOK LUCKY"];

type KitGeo = { opaque?: BufferGeometry; glass?: BufferGeometry; glow?: BufferGeometry };
const tints = new Map<string, KitGeo>();
/** A model flattened for the kit material: toon + tint parts in one geometry (aTint = 1 on tint vertices, which the kit
 *  material multiplies by the instance colour), glass and glow apart. Undefined if it is no model or has not loaded. */
function tinted(name: string): KitGeo | undefined {
  let out = tints.get(name);
  if (out) return out;
  const f = (MODELS as readonly string[]).includes(name) ? flat(name as ModelName) : undefined;
  if (!f) return undefined;
  const parts = (["toon", "tint"] as const).filter((m) => f[m]).map((m) => {
    const g = f[m]!.clone();
    g.setAttribute("aTint", new BufferAttribute(new Float32Array(g.attributes.position.count).fill(m === "tint" ? 1 : 0), 1));
    return g;
  });
  tints.set(name, out = { opaque: parts.length ? mergeGeometries(parts)! : undefined, glass: f.glass, glow: f.glow });
  return out;
}
/** The building kit flattened per piece (tinted()); undefined if a piece has not loaded. */
function kitGeometries(): Record<KitPiece, KitGeo> | undefined {
  const out = {} as Record<KitPiece, KitGeo>;
  for (const k of KIT) {
    const g = tinted(`building/${k}`);
    if (!g) return undefined;
    out[k] = g;
  }
  return out;
}

// ---------------------------------------------------------------- buildings
/** The old procedural building. far = the distance LOD behind the kit (town-kit.ts): no small proud details (they
 *  z-fight far away) and nothing the kit always draws itself (trailers, steeple, canopy, cross, light bar). */
function addBuilding(B: Sink, D: Sink, G: Sink, b: TownBuilding, high: boolean, far = false) {
  if (far && b.style === "trailer") return;
  const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
  const plainWalls = b.style === "warehouse" || b.style === "stadium" || b.style === "gas" || b.style === "shack" || b.style === "trailer";
  const h = b.h;
  // windows: 3 m wide, one floor = 3.2 m; texture tile = 4 x 4 windows; random tile offset per building
  const ou = (b.seed % 4) / 4, ov = ((b.seed >> 2) % 4) / 4;
  const U = (m: number) => ou + m / 12, V = (y: number) => ov + y / 12.8;
  const wall = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    const uv = plainWalls ? undefined : [[U(0), V(0)], [U(len), V(0)], [U(len), V(h)], [U(0), V(h)]];
    B.quad(b.color, [[ax, 0, az], [bx, 0, bz], [bx, h, bz], [ax, h, az]], uv);
  };
  wall(x0, z1, x1, z1); wall(x1, z1, x1, z0); wall(x1, z0, x0, z0); wall(x0, z0, x0, z1);
  const roofCol = new Color(b.color).multiplyScalar(0.55).getHex();
  B.quad(roofCol, [[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]]);

  // front-face helpers: point on the front at lateral offset u, height y, out by o
  const fx = [0, 1, 0, -1][b.front], fz = [1, 0, -1, 0][b.front];
  const ry = [0, Math.PI / 2, Math.PI, -Math.PI / 2][b.front];
  const half = b.front % 2 === 0 ? b.d / 2 : b.w / 2, width = b.front % 2 === 0 ? b.w : b.d;
  const at = (u: number, o: number) => ({ x: b.x + fx * (half + o) + (b.front % 2 === 0 ? u : 0), z: b.z + fz * (half + o) + (b.front % 2 === 0 ? 0 : -u * fx) });
  const door = at(0, 0.04);
  if (b.style !== "stadium" && !far) D.add(P.box, 0x2a1a14, door.x, 1.2, door.z, 0, ry, 0, Math.min(2.4, width * 0.3), 2.4, 0.08);

  switch (b.style) {
    case "house": case "mansion": {
      // gable roof: a stretched 4-sided cone reads as a hip roof and costs nothing
      const span = Math.max(b.w, b.d);
      D.add(P.cone4, b.trim, b.x, h + 1.3, b.z, 0, Math.PI / 4, 0, (b.w / 2 + 0.6) * Math.SQRT2, 2.6, (b.d / 2 + 0.6) * Math.SQRT2);
      void span;
      D.add(P.box, 0x8a3a2a, b.x + b.w * 0.25, h + 1.8, b.z, 0, 0, 0, 0.6, 1.6, 0.6);
      // lit window either side of the door
      for (const u of [-width * 0.3, width * 0.3]) { const p = at(u, 0.05); G.add(P.box, (b.seed + u) % 3 ? 0xffd27a : 0x2a3050, p.x, 1.6, p.z, 0, ry, 0, 1.2, 1.0, 0.05); }
      if (b.style === "mansion") { // a columned porch
        const p = at(0, 1.4);
        D.add(P.box, b.trim, p.x, Math.min(h, 6), p.z, 0, ry, 0, width * 0.6, 0.35, 3);
        for (const u of [-0.27, -0.09, 0.09, 0.27]) { const q = at(u * width, 2.4); D.add(P.cyl10, 0xf5f0e6, q.x, Math.min(h, 6) / 2, q.z, 0, 0, 0, 0.3, Math.min(h, 6), 0.3); }
      }
      break;
    }
    case "trailer": {
      D.boxMM(0xd8d8d8, x0 - 0.15, h, z0 - 0.15, x1 + 0.15, h + 0.2, z1 + 0.15); // tin roof
      D.boxMM(0x5a5048, x0 + 0.05, 0, z0 + 0.05, x1 - 0.05, 0.4, z1 - 0.05); // skirting
      for (const u of [-width * 0.3, width * 0.3]) { const p = at(u, 0.05); G.add(P.box, (b.seed + u) % 3 ? 0xffd27a : 0x2a3050, p.x, 1.9, p.z, 0, ry, 0, 1.0, 0.7, 0.05); }
      const st = at(0, 0.5); D.add(P.box, 0x8a6a4a, st.x, 0.15, st.z, 0, ry, 0, 1.4, 0.3, 1.0);
      break;
    }
    case "warehouse": {
      const p = at(0, 0.06);
      if (!far) D.add(P.box, 0x6a6a72, p.x, 2.2, p.z, 0, ry, 0, Math.min(6, width * 0.4), 4.4, 0.1);
      if (!far) for (let i = 0; i < 6; i++) D.add(P.box, 0x55555e, p.x, 0.4 + i * 0.7, p.z, 0, ry, 0, Math.min(6, width * 0.4) + 0.05, 0.06, 0.14);
      D.boxMM(new Color(b.color).multiplyScalar(0.7).getHex(), x0, h, z0, x1, h + 0.6, z1);
      for (let u = -width / 2 + 3; u < width / 2 - 2; u += 6) { const q = at(u, 0.05); G.add(P.box, 0xfff0b0, q.x, h - 1.4, q.z, 0, ry, 0, 2.4, 0.8, 0.04); }
      break;
    }
    case "tower": case "office": case "hotel": case "apartment": case "shop": case "pawn": case "diner": case "motel": case "bank": case "police": case "hospital": {
      // roof clutter
      D.boxMM(new Color(b.color).multiplyScalar(0.8).getHex(), x0 - 0.2, h, z0 - 0.2, x1 + 0.2, h + 0.5, z1 + 0.2);
      if (b.h > 14) {
        D.add(P.box, 0x8a8f96, b.x - b.w * 0.2, h + 1.2, b.z + b.d * 0.15, 0, 0, 0, 3, 2, 3);
        if (b.seed % 3 === 0) { D.add(P.cyl10, 0x7a5a3a, b.x + b.w * 0.2, h + 3, b.z - b.d * 0.2, 0, 0, 0, 1.6, 3, 1.6); D.add(P.cone6, 0x5a3a2a, b.x + b.w * 0.2, h + 5, b.z - b.d * 0.2, 0, 0, 0, 1.8, 1.2, 1.8); }
        if (b.style === "tower") { D.add(P.cyl6, 0xb0b0b8, b.x, h + 6, b.z, 0, 0, 0, 0.12, 12, 0.12); G.add(P.sph, 0xff2040, b.x, h + 12.2, b.z, 0, 0, 0, 0.35); }
      }
      // ground-floor awning for shops
      if (b.style === "shop" || b.style === "diner" || b.style === "pawn") {
        const p = at(0, 0.8);
        D.add(P.box, (b.seed & 1) ? 0xd7263d : 0x1fb5a8, p.x, 3.1, p.z, 0.35, ry, 0, width * 0.85, 0.12, 1.7);
      }
      if (b.style === "motel" && !far) for (let u = -width / 2 + 2.5; u < width / 2 - 1; u += 4) { const q = at(u, 0.05); D.add(P.box, b.trim, q.x, 1.1, q.z, 0, ry, 0, 1.1, 2.2, 0.06); G.add(P.box, (b.seed + u * 7) % 3 ? 0xffd27a : 0x303040, at(u + 1.4, 0.06).x, 1.6, at(u + 1.4, 0.06).z, 0, ry, 0, 1.0, 0.8, 0.04); }
      if (b.style === "bank") { // marble columns and a pediment
        const p = at(0, 1.2);
        D.add(P.box, 0xf0ead8, p.x, 5.4, p.z, 0, ry, 0, width * 0.8, 0.7, 2.6);
        D.add(P.box, 0xd8d0bc, p.x, 0.12, p.z, 0, ry, 0, width * 0.8, 0.24, 2.6);
        for (let i = 0; i < 4; i++) { const q = at((i / 3 - 0.5) * width * 0.65, 1.2); D.add(P.cyl10, 0xf0ead8, q.x, 2.6, q.z, 0, 0, 0, 0.35, 5.2, 0.35); }
      }
      if (b.style === "police") { // blue band and a light bar on the roof
        const p = at(0, 0.06);
        if (!far) D.add(P.box, 0x1f3f8a, p.x, 3.4, p.z, 0, ry, 0, width, 0.5, 0.06);
        G.add(P.box, 0xff2040, b.x - 1, h + 0.75, b.z, 0, ry, 0, 1.6, 0.4, 0.6);
        G.add(P.box, 0x2060ff, b.x + 1, h + 0.75, b.z, 0, ry, 0, 1.6, 0.4, 0.6);
      }
      if (b.style === "hospital") { // a lit red cross on the front
        const p = at(width * 0.3, 0.08), q = at(width * 0.3, 0.12), y = Math.max(3, h - 2.5);
        G.add(P.box, 0xffffff, p.x, y, p.z, 0, ry, 0, 3, 3, 0.04);
        G.add(P.box, 0xe0203a, q.x, y, q.z, 0, ry, 0, 2.2, 0.7, 0.04);
        G.add(P.box, 0xe0203a, q.x, y, q.z, 0, ry, 0, 0.7, 2.2, 0.04);
      }
      // neon outline on strip buildings
      if (b.neon && (b.district === "strip" || b.style === "hotel" || b.district === "plaza")) {
        const col = new Color(b.signColor ?? "#ff3fbf").getHex();
        for (const [cx, cz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) G.add(P.box, col, cx, h / 2, cz, 0, 0, 0, 0.25, h, 0.25);
        G.boxMM(col, x0 - 0.15, h + 0.5, z1 - 0.1, x1 + 0.15, h + 0.75, z1 + 0.15);
        G.boxMM(col, x0 - 0.15, h + 0.5, z0 - 0.15, x1 + 0.15, h + 0.75, z0 + 0.1);
      }
      break;
    }
    case "chapel": {
      D.add(P.cone4, b.trim, b.x, h + 2, b.z, 0, Math.PI / 4, 0, (b.w / 2 + 0.5) * Math.SQRT2, 4, (b.d / 2 + 0.5) * Math.SQRT2);
      const p = at(0, -2);
      if (!far) D.add(P.box, 0xfff4f8, p.x, h + 4, p.z, 0, 0, 0, 3, 8, 3);
      if (!far) D.add(P.cone4, b.trim, p.x, h + 10, p.z, 0, Math.PI / 4, 0, 2.4, 4, 2.4);
      G.add(P.torus, 0xff8fd8, p.x, h + 13.2, p.z, 0, ry, 0, 1.1, 1.1, 2);   // a giant neon heart-ish ring
      G.add(P.sph, 0xffffff, p.x, h + 14.5, p.z, 0, 0, 0, 0.4);
      break;
    }
    case "gas": {
      // the canopy over the pumps is drawn here (the pumps/posts are props)
      if (far) break; // the kit canopy (old: drawn at Gas-o-Rama for every gas building, so they z-fought)
      D.boxMM(0xf5f0e6, 38.5, 5, 127.5, 61.5, 5.8, 142.5);
      G.boxMM(0xff6b00, 38.4, 5.0, 127.4, 61.6, 5.3, 142.6);
      G.boxMM(0xfff3c0, 40, 4.96, 129, 60, 5.0, 141);
      break;
    }
    case "shack": D.add(P.cone4, 0x1fb5a8, b.x, h + 0.6, b.z, 0, Math.PI / 4, 0, (b.w / 2 + 0.5) * Math.SQRT2, 1.2, (b.d / 2 + 0.5) * Math.SQRT2); break;
    case "stadium": {
      // striped outer wall with a gold rim and a bulb line
      D.boxMM(b.trim, x0 - 0.2, h, z0 - 0.2, x1 + 0.2, h + 0.4, z1 + 0.2);
      for (let xx = x0 + 2; xx < x1; xx += 4) for (const zz of [z0 - 0.05, z1 + 0.05]) D.add(P.box, (Math.round(xx) & 4) ? 0x1fb5a8 : 0xff4fa3, xx, h / 2, zz, 0, 0, 0, 1.2, h - 1, 0.1);
      break;
    }
  }
  void high;
}

// ---------------------------------------------------------------- chunk recording
type OpName = "add" | "boxMM" | "quad" | "rect" | "strip";
interface Op { m: OpName; a: unknown[]; lit: number }
// near/far: the building kit's own walls (roofs, friezes, hidden shadow walls) and the old box buildings as its distance
// LOD; a chunk shows one of the two (and holds the kit's instances only while near)
const L_GROUND = 0, L_ROADS = 1, L_MARKS = 2, L_BLD = 3, L_DET = 4, L_GLOW = 5, L_BLINK = 6, L_SIGNS = 7, L_NEAR = 8, L_FAR = 9, LAYERS = 10;
const LAYER_NAME = ["ground", "roads", "flat", "buildings", "details", "glow", "blink", "signs", "near", "far"];
/** props: always drawn; kit: while near (the building kit, full street props and fire escapes; their far LODs are merged
 *  into the chunk's far layers). */
interface ChunkSrc { ops: Op[][]; props: Map<Pool, number[]>; kit: Map<Pool, number[]> }
type SrcOf = (key: number) => ChunkSrc;

/** Records VB draw calls into the chunk they belong to (by centre). Flat rects and axis-aligned strips are cut at chunk borders. */
class Rec {
  lit = 0;
  constructor(private layer: number, private src: SrcOf) {}
  private at(x: number, z: number, m: OpName, a: unknown[]) { this.src(chunkKey(chunkOf(x), chunkOf(z))).ops[this.layer].push({ m, a, lit: this.lit }); }
  add(g: BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    this.at(x, z, "add", [g, color, x, y, z, rx, ry, rz, sx, sy, sz]);
  }
  boxMM(color: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    this.at((x0 + x1) / 2, (z0 + z1) / 2, "boxMM", [color, x0, y0, z0, x1, y1, z1]);
  }
  quad(color: number, c: number[][], uv?: number[][]) { this.at((c[0][0] + c[2][0]) / 2, (c[0][2] + c[2][2]) / 2, "quad", [color, c, uv]); }
  rect(color: number, x0: number, z0: number, x1: number, z1: number, y: number) {
    for (let gx = chunkOf(x0); gx * CHUNK < x1; gx++) for (let gz = chunkOf(z0); gz * CHUNK < z1; gz++) {
      const a = Math.max(x0, gx * CHUNK), b = Math.min(x1, (gx + 1) * CHUNK), c = Math.max(z0, gz * CHUNK), d = Math.min(z1, (gz + 1) * CHUNK);
      if (a < b && c < d) this.src(chunkKey(gx, gz)).ops[this.layer].push({ m: "rect", a: [color, a, c, b, d, y], lit: this.lit });
    }
  }
  strip(color: number, ax: number, az: number, bx: number, bz: number, w: number, y: number, ext = 0) {
    if (az === bz) this.rect(color, Math.min(ax, bx) - ext, az - w / 2, Math.max(ax, bx) + ext, az + w / 2, y);
    else if (ax === bx) this.rect(color, ax - w / 2, Math.min(az, bz) - ext, ax + w / 2, Math.max(az, bz) + ext, y);
    else this.at((ax + bx) / 2, (az + bz) / 2, "strip", [color, ax, az, bx, bz, w, y, ext]);
  }
}

const I = 19; // floats per recorded instance: matrix (16) + linear rgb (3)
/** A chunk's instances in one pool (matrices and linear colours), and whether its chunk is drawn now. */
type Hold = { m: Float32Array; c: Float32Array; on: boolean };
/** One InstancedMesh shared by every chunk. Each built chunk holds its instances here; pack() writes only the chunks that
 *  are drawn (in view or near the camera) to the front of the buffer, so chunks behind you cost nothing (Z13). */
class Pool {
  mesh!: InstancedMesh;
  total = 0; // instances on the whole map
  /** false while only the kit LOD uses it: only near chunks hold it, so a share of the map total is enough. */
  full = false;
  private held = new Set<Hold>(); private dirty = false;
  constructor(readonly geo: BufferGeometry, readonly mat: Material) {}
  init(root: Group, name: string) {
    // shortcut: fixed capacity (prop pools: the whole map; kit-only pools: 35%, peak seen ~19% in old town at 90 m); pack warns and drops the rest if it ever runs out
    const cap = Math.ceil(this.total * (this.full ? 1 : 0.35)) + 64;
    const m = this.mesh = new InstancedMesh(this.geo, this.mat, cap);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(DynamicDrawUsage);
    m.frustumCulled = false; m.matrixAutoUpdate = false; m.name = name; m.count = 0; m.visible = false;
    root.add(m);
  }
  hold(data: number[]): Hold {
    const n = data.length / I, h: Hold = { m: new Float32Array(n * 16), c: new Float32Array(n * 3), on: true };
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 16; j++) h.m[i * 16 + j] = data[i * I + j];
      for (let j = 0; j < 3; j++) h.c[i * 3 + j] = data[i * I + 16 + j];
    }
    this.held.add(h); this.dirty = true;
    return h;
  }
  release(h: Hold) { if (this.held.delete(h) && h.on) this.dirty = true; }
  show(h: Hold, on: boolean) { if (h.on !== on) { h.on = on; this.dirty = true; } }
  /** After the chunks' show() calls of this frame: rewrite the buffer if what is drawn changed. */
  pack() {
    if (!this.dirty) return;
    this.dirty = false;
    const M = this.mesh.instanceMatrix, C = this.mesh.instanceColor!, ma = M.array as Float32Array, ca = C.array as Float32Array;
    let n = 0;
    for (const h of this.held) {
      if (!h.on) continue;
      const k = h.c.length / 3;
      if (n + k > M.count) { console.warn("town prop pool full", this.mesh.name); break; }
      ma.set(h.m, n * 16); ca.set(h.c, n * 3); n += k;
    }
    if (n) { M.clearUpdateRanges(); M.addUpdateRange(0, n * 16); M.needsUpdate = true; C.clearUpdateRanges(); C.addUpdateRange(0, n * 3); C.needsUpdate = true; }
    this.mesh.count = n; this.mesh.visible = n > 0;
  }
}

const _m = new Matrix4(), _q = new Quaternion(), _e = new Euler(), _p = new Vector3(), _s = new Vector3(), _c = new Color();
/** Records prop parts as instances of (primitive, material) pools, bucketed by chunk. */
class PropSink {
  /** which: "kit" = instances a chunk holds only while near the viewer (the building kit's LOD). */
  constructor(private mat: Material, private pools: Map<string, Pool>, private src: SrcOf, private which: "props" | "kit" = "props") {}
  add(g: BufferGeometry, color: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) {
    const id = `${this.mat.id}:${g.id}`;
    let pool = this.pools.get(id);
    if (!pool) this.pools.set(id, pool = new Pool(g, this.mat));
    pool.total++;
    if (this.which === "props") pool.full = true;
    const props = this.src(chunkKey(chunkOf(x), chunkOf(z)))[this.which];
    let arr = props.get(pool);
    if (!arr) props.set(pool, arr = []);
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    _c.setHex(color).convertSRGBToLinear(); // same (double-converted) colours the merged VBs use
    arr.push(..._m.elements, _c.r, _c.g, _c.b);
  }
  boxMM() { throw new Error("props are primitives only"); }
  quad() { throw new Error("props are primitives only"); }
}

type Slot = { pool: Pool; h: Hold; cell: number };
/** flat: ground + roads + road marks in one mesh, the marks last (from vertex marksAt) so far chunks can drop them. */
/** cellPad/cellTop: per prop cell, the biggest instance radius and the highest point, so its culling box holds every instance. */
interface Built { meshes: Mesh[]; slots: Slot[]; seen: number; near: boolean; kitSlots: Slot[]; cellPad: Float32Array; cellTop: Float32Array; nearMesh?: Mesh; farMesh?: Mesh; flat?: Mesh; marksAt: number; marksOff?: boolean }
const BUDGET_MS = 3, LRU_SPARE = 12;
/** Pooled props are culled in cells of CELL m (CN x CN per chunk): a chunk is too coarse, most of one near you is behind you. */
const CELL = 32, CN = CHUNK / CELL;
const cellOf = (d: number) => Math.min(CN - 1, Math.max(0, Math.floor(d / CELL)));
/** Chunks this close (m, to their square) show the building kit; the rest the old boxes. Out again past NEAR + 32. */
const NEAR = { high: 90, low: 40, strip: 60, soft: 12 };
/** Road marks are not drawn on chunks further than this (m): they would z-fight the road and are too thin to read. */
const MARKS_FAR = 200, MARKS_FAR_SOFT = 60;
/** Software tier: prop and kit-detail instances (lamps, palms, light bars, sills, FOR SALE signs) drawn only this close (m). Chunks are 128 m, so per instance. */
const PROPS_SOFT = 40;
/** Districts whose chunks use the shorter kit ring on high (neon-heavy shopfronts: draw calls). */
const STRIPPY = new Set(["strip", "casino"]);
/** Kit pieces drawn at every distance: big silhouettes, few of them. */
const KIT_ALWAYS = new Set<KitPiece>(["canopy", "steeple", "trailer", "cross", "lightbar", "tank"]);

// ---------------------------------------------------------------- main
export function createTown(scene: Scene, quality: "low" | "high"): Town {
  const high = quality === "high";
  const root = new Group(); root.name = "town";
  scene.add(root);
  const vcToon = (opts: { map?: Texture; emissiveMap?: Texture; polygonOffset?: number } = {}) => {
    const m = new MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: gradientMap(), map: opts.map ?? null });
    if (opts.emissiveMap) { m.emissive = new Color(0xffffff); m.emissiveMap = opts.emissiveMap; }
    if (opts.polygonOffset) { m.polygonOffset = true; m.polygonOffsetFactor = -opts.polygonOffset; m.polygonOffsetUnits = -opts.polygonOffset * 2; }
    return m;
  };
  const vcGlow = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });

  // ---- one pass over the data: every static item recorded into its chunk
  const srcs = new Map<number, ChunkSrc>();
  const src: SrcOf = (k) => {
    let s = srcs.get(k);
    if (!s) srcs.set(k, s = { ops: Array.from({ length: LAYERS }, () => []), props: new Map(), kit: new Map() });
    return s;
  };
  const rec = (layer: number) => new Rec(layer, src);

  // ---- ground: areas and sidewalks in one layer; roads and markings on top with polygon offset (base rect added per chunk)
  const ground = rec(L_GROUND), roads = rec(L_ROADS), marks = rec(L_MARKS);
  for (const a of TOWN_AREAS) {
    if (a.kind === "pond") { ground.add(P.disc, AREA_COL.pond, (a.minX + a.maxX) / 2, Y_AREA + 0.02, (a.minZ + a.maxZ) / 2, -Math.PI / 2, 0, 0, (a.maxX - a.minX) / 2, (a.maxZ - a.minZ) / 2, 1); continue; }
    const y = a.kind === "carpet" ? Y_WALK + 0.03 : a.kind === "plaza" || a.kind === "boardwalk" ? Y_WALK + 0.02 : a.kind === "path" ? Y_AREA + 0.025 : Y_AREA;
    ground.rect(AREA_COL[a.kind], a.minX, a.minZ, a.maxX, a.maxZ, y);
    if (a.kind === "parking") for (let x = a.minX + 3; x < a.maxX - 1; x += 3) marks.strip(0xe8e8e8, x, a.minZ + 1, x, a.minZ + 6, 0.15, Y_AREA + 0.02), marks.strip(0xe8e8e8, x, a.maxZ - 6, x, a.maxZ - 1, 0.15, Y_AREA + 0.02);
    if (a.kind === "boardwalk") for (let x = a.minX; x < a.maxX; x += 1.2) marks.strip(0x6a4422, x, a.minZ, x, a.maxZ, 0.08, Y_WALK + 0.03);
  }
  for (const r of ROADS) ground.strip(0x9a94a4, r.ax, r.az, r.bx, r.bz, r.width + SIDEWALK_W * 2, Y_WALK, SIDEWALK_W);
  for (const r of ROADS) {
    roads.strip(0x84828f, r.ax, r.az, r.bx, r.bz, r.width, Y_ROAD, r.width / 2);
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az), ux = (r.bx - r.ax) / len, uz = (r.bz - r.az) / len, nx = -uz, nz = ux;
    // crossings with other roads (for skipping dashes + crosswalks)
    const cross: { t: number; hw: number }[] = [];
    for (const o of ROADS) {
      if (o === r) continue;
      const dx = o.bx - o.ax, dz = o.bz - o.az, den = (r.bx - r.ax) * dz - (r.bz - r.az) * dx;
      if (Math.abs(den) < 1e-6) continue;
      const t = ((o.ax - r.ax) * dz - (o.az - r.az) * dx) / den, u = ((o.ax - r.ax) * (r.bz - r.az) - (o.az - r.az) * (r.bx - r.ax)) / den;
      if (t < -0.01 || t > 1.01 || u < -0.01 || u > 1.01) continue;
      cross.push({ t: t * len, hw: o.width / 2 });
    }
    const nearCross = (s: number, pad: number) => cross.some((c) => Math.abs(c.t - s) < c.hw + pad);
    for (let s = 0; s < len; s += 6) {
      if (nearCross(s, 4) || nearCross(s + 3, 4)) continue;
      marks.strip(0xf2c230, r.ax + ux * s, r.az + uz * s, r.ax + ux * (s + 3), r.az + uz * (s + 3), 0.22, Y_MARK);
    }
    // zebra crossings either side of each junction
    for (const c of cross) for (const sgn of [-1, 1]) {
      const s = c.t + sgn * (c.hw + 2.2);
      if (s < 0 || s > len) continue;
      for (let w = -r.width / 2 + 0.8; w < r.width / 2 - 0.5; w += 1.2) {
        const px = r.ax + ux * s + nx * w, pz = r.az + uz * s + nz * w;
        marks.strip(0xf0f0f0, px - ux * 1.4, pz - uz * 1.4, px + ux * 1.4, pz + uz * 1.4, 0.55, Y_MARK);
      }
    }
  }

  // ---- sign atlas (every unique sign + billboards + casino bits)
  const signTexts: { text: string; color: string; neon: boolean }[] = [];
  const seen = new Set<string>();
  const want = (text: string, color: string, neon: boolean) => { if (!seen.has(text)) { seen.add(text); signTexts.push({ text, color, neon }); } };
  BILLBOARDS.forEach((t, i) => want(t, ["#ff3fbf", "#3ff6ff", "#fff35c", "#7dff5c"][i], true));
  want("VALET", "#fff35c", true);
  for (const b of TOWN_BUILDINGS) if (b.sign) want(b.sign, b.signColor ?? "#ffffff", b.neon ?? true);
  const atlas = signAtlas(signTexts);
  const signs = rec(L_SIGNS);
  const signQuad = (text: string, cx: number, cy: number, cz: number, ry: number, w: number, h: number) => {
    const i = atlas.slots.get(text); if (i === undefined) return;
    const { u0, u1, v0, v1 } = atlas.uv(i), c = Math.cos(ry), s = Math.sin(ry), hw = w / 2, hh = h / 2;
    const P0 = (lx: number, ly: number) => [cx + lx * c, cy + ly, cz - lx * s];
    signs.quad(0xffffff, [P0(-hw, -hh), P0(hw, -hh), P0(hw, hh), P0(-hw, hh)], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
  };

  // ---- buildings + details + glow; props into instance pools
  const { map, lit } = windowTextures();
  const bld = rec(L_BLD), det = rec(L_DET), glw = rec(L_GLOW), blink = rec(L_BLINK), nearB = rec(L_NEAR), farB = rec(L_FAR);
  const pools = new Map<string, Pool>();
  const propToon = new MeshToonMaterial({ color: 0xffffff, gradientMap: gradientMap() });
  const propGlow = new MeshBasicMaterial({ toneMapped: false });
  const headMat = new MeshBasicMaterial({ toneMapped: false }); // lamp heads: dimmed by setNight
  const poolMat = new MeshBasicMaterial({ transparent: true, opacity: 0.18, depthWrite: false, toneMapped: false });
  poolMat.polygonOffset = true; poolMat.polygonOffsetFactor = -3; poolMat.polygonOffsetUnits = -6;
  const night = { value: 1 };
  // building kit: pools per piece (opaque with per-building tint, window glass lit per window at night, lamps)
  const kitGeo = kitGeometries();
  const kitMat = new MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: gradientMap() });
  kitMat.onBeforeCompile = (s) => {
    s.vertexShader = "attribute float aTint;\n" + s.vertexShader.replace("#include <color_vertex>", `vColor = vec4(1.0);
      vColor.rgb *= color;
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb *= mix(vec3(1.0), instanceColor.rgb, aTint);
      #endif`);
  };
  const kitGlass = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  kitGlass.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.fragmentShader = "uniform float uNight;\n" + s.fragmentShader.replace("#include <color_fragment>",
      "#include <color_fragment>\n diffuseColor.rgb = mix(vec3(0.16, 0.25, 0.36), diffuseColor.rgb, uNight);");
  };
  const kitGlow = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const kT = new PropSink(kitMat, pools, src, "kit"), kG = new PropSink(kitGlass, pools, src, "kit"), kL = new PropSink(kitGlow, pools, src, "kit");
  const aT = new PropSink(kitMat, pools, src), aG = new PropSink(kitGlass, pools, src), aL = new PropSink(kitGlow, pools, src);
  const kitPut: KitPut = (p, tint, x, y, z, ry, sx, sy, sz, glass = 0x1c2238) => {
    if (p === "fire_escape") { // 650 tris each: full close by, the far LOD beyond (on the far box buildings too, so no pop at NEAR)
      kT.add(kitGeo!.fire_escape.opaque!, tint, x, y, z, 0, ry, 0, sx, sy, sz);
      farB.add(kitGeo!.fire_escape_lod.opaque!, tint, x, y, z, 0, ry, 0, sx, sy, sz);
      return;
    }
    const g = kitGeo![p], A = KIT_ALWAYS.has(p);
    if (g.opaque) (A ? aT : kT).add(g.opaque, tint, x, y, z, 0, ry, 0, sx, sy, sz);
    if (g.glass) (A ? aG : kG).add(g.glass, glass, x, y, z, 0, ry, 0, sx, sy, sz);
    if (g.glow) (A ? aL : kL).add(g.glow, 0xffffff, x, y, z, 0, ry, 0, sx, sy, sz);
  };
  const listed = new Set(LISTINGS.map((l) => l.building));
  for (const [bi, b] of TOWN_BUILDINGS.entries()) {
    bld.lit = ((b.seed * 2654435761) >>> 0) / 4294967296; // per-building random share of windows lit at night
    const kit = !!kitGeo && kitBuilding(kitPut, nearB, det, glw, b, bld.lit);
    if (!kit) addBuilding(bld, det, glw, b, high);
    else addBuilding(farB, farB, NOOP, b, high, true);
    if (!b.sign || (kit && listed.has(bi) && b.sign === "FOR SALE")) continue; // listed homes: the yard sign (setSold) instead
    const ry = [0, Math.PI / 2, Math.PI, -Math.PI / 2][b.front], fx = [0, 1, 0, -1][b.front], fz = [1, 0, -1, 0][b.front];
    const half = b.front % 2 === 0 ? b.d / 2 : b.w / 2, width = b.front % 2 === 0 ? b.w : b.d;
    const big = b.style === "tower" || b.style === "hotel" || b.style === "office" || b.style === "stadium";
    let w = big ? Math.min(width * 0.9, 28) : Math.min(width * 0.85, b.style === "shack" ? 6 : 12), h = w / 4;
    let y = big ? b.h - h / 2 - 1 : b.style === "shack" ? b.h - 0.9 : Math.min(b.h - h / 2 - 0.2, 4.6), off = 0.12;
    if (kit) { // on a board 0.3 m out, clear of sills and cornices; small signs sit between the ground storey and the roof
      off = 0.3;
      if (!big) {
        const S = storeys(b), lo = b.style === "shack" ? 2.62 * S.sh / 3.3 : S.sh + 0.08, hi = b.style === "shack" ? b.h - 0.2 : b.h + 0.9;
        h = Math.min(h, hi - lo); w = h * 4; y = lo + h / 2;
      }
      det.add(P.box, 0x23202b, b.x + fx * (half + 0.14), y, b.z + fz * (half + 0.14), 0, ry, 0, w + 0.16, h + 0.16, 0.28);
    }
    signQuad(b.sign, b.x + fx * (half + off), y, b.z + fz * (half + off), ry, w, h);
  }
  // billboard faces
  let bi = 0;
  for (const p of TOWN_PROPS) if (p.kind === "billboard") { const t = BILLBOARDS[bi++ % BILLBOARDS.length]; signQuad(t, p.x + Math.sin(p.ry) * 0.17, 7.2, p.z + Math.cos(p.ry) * 0.17, p.ry, 10, 4); signQuad(t, p.x - Math.sin(p.ry) * 0.17, 7.2, p.z - Math.cos(p.ry) * 0.17, p.ry + Math.PI, 10, 4); }
  const sink = (m: Material) => new PropSink(m, pools, src);
  const pDet = sink(propToon), pGlow = sink(propGlow), pPools = sink(poolMat), pHeads = sink(headMat);
  // Blender props: one pool per model and material (colour in the vertices, tint parts take the instance colour); the full
  // models while a chunk shows its kit, the _lod ones in its far layers (both presets)
  const propGlass = new MeshToonMaterial({ color: 0xffffff, gradientMap: gradientMap(), vertexColors: true, transparent: true, opacity: 0.45, depthWrite: false });
  const propLit = new MeshBasicMaterial({ toneMapped: false, vertexColors: true });
  const gN: GlbSinks = { t: kT, gl: new PropSink(propGlass, pools, src, "kit"), g: new PropSink(propLit, pools, src, "kit") };
  const gF: GlbSinks = { t: farB, gl: farB, g: glw }; // far LODs: glass goes opaque, lamps into the chunk's glow layer
  for (const p of TOWN_PROPS) if (!(kitGeo && p.kind === "canopyPost")) addProp(pDet, pGlow, pPools, pHeads, p, high, gN, gF); // the kit canopy has its posts
  // boardwalk railing and a pier out to sea (beyond the walkable edge)
  {
    const z = SEA_Z, sand = TOWN_AREAS.find((a) => a.kind === "sand" && a.maxZ === SEA_Z);
    const pier = TOWN_AREAS.find((a) => a.kind === "boardwalk" && a.maxZ > SEA_Z);
    const PW = pier ? pier.maxX : 7, PEND = pier ? pier.maxZ : SEA_Z + 72;
    // in 3 m pieces so each lands in its own chunk
    if (sand) for (let x = sand.minX; x < sand.maxX; x += 3) {
      const x1 = Math.min(x + 3, sand.maxX);
      if (x1 > -PW && x < PW) continue;
      det.boxMM(0xf5f0e6, x, 0.9, z - 0.1, x1, 1.0, z + 0.05);
      det.boxMM(0xf5f0e6, x - 0.06, Y_WALK, z - 0.1, x + 0.06, 0.95, z + 0.02);
    }
    for (let zz = z + 4; zz < PEND; zz += 6) for (const x of [-PW + 0.3, PW - 0.3]) det.boxMM(0x5a3a1a, x - 0.25, -3, zz - 0.25, x + 0.25, Y_WALK, zz + 0.25);
    const fz = PEND + 6;
    det.add(P.torus, 0xff4fa3, 0, 9, fz, 0, 0, 0, 7, 7, 3); // a ferris-wheel-ish ring past the pier end
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; blink.add(P.sph, i % 2 ? 0xfff35c : 0x3ff6ff, Math.cos(a) * 7, 9 + Math.sin(a) * 7, fz, 0, 0, 0, 0.35); }
    det.boxMM(0x5a3a1a, -0.4, -1, fz - 0.2, 0.4, 9, fz + 0.2);
  }
  let pi = 0;
  for (const p of pools.values()) { p.init(root, `town-props-${pi++}`); if (p.mat === kitMat) p.mesh.receiveShadow = high; } // kit walls receive; hidden inset walls cast
  // FOR SALE signs beside every listed home (shared/homes.ts, ticket H1), one draw call; setSold hides the owned ones
  const sale = kitGeo?.forsale.opaque ? new InstancedMesh(kitGeo.forsale.opaque, kitMat, LISTINGS.length) : null;
  const saleAt = LISTINGS.map((l) => { const c = Math.cos(l.door.ry), s = Math.sin(l.door.ry); return new Matrix4().compose(_p.set(l.door.x + c * 2.6, 0, l.door.z - s * 2.6), _q.setFromEuler(_e.set(0, l.door.ry, 0)), _s.set(1, 1, 1)); });
  let sold = new Set<string>(), saleX = 0, saleZ = 0;
  const saleOn = new Uint8Array(LISTINGS.length).fill(1); // in view (cull() below)
  const placeSale = () => { // unsold signs packed first (count skips the rest); the software tier only near ones
    if (!sale) return;
    let n = 0;
    LISTINGS.forEach((l, i) => { const e = saleAt[i].elements; if (saleOn[i] && !sold.has(l.id) && (!soft.on || Math.hypot(e[12] - saleX, e[14] - saleZ) < PROPS_SOFT)) sale.setMatrixAt(n++, saleAt[i]); });
    sale.count = n; sale.instanceMatrix.needsUpdate = true;
  };
  const setSold = (owned: Iterable<string>) => { sold = new Set(owned); placeSale(); };
  if (sale) { sale.name = "town-forsale"; sale.frustumCulled = false; sale.geometry.computeBoundingSphere(); root.add(sale); setSold([]); }

  // ---- materials per chunk layer (shared by every chunk). Windows: lit share per building, all scaled by uNight.
  const bMat = vcToon({ map, emissiveMap: lit });
  bMat.onBeforeCompile = (s) => {
    s.uniforms.uNight = night;
    s.vertexShader = "attribute float aLit;\nvarying float vLit;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvLit = aLit;");
    s.fragmentShader = "uniform float uNight;\nvarying float vLit;\n" + s.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      { vec2 cell = floor(vEmissiveMapUv * 4.0);
        float h = fract(sin(dot(cell, vec2(12.9898, 78.233)) + vLit * 91.7) * 43758.5453);
        totalEmissiveRadiance *= uNight * step(h, 0.7 + 0.3 * vLit); }`);
  };
  const signMat = new MeshBasicMaterial({ map: atlas.tex, vertexColors: true, toneMapped: false, side: DoubleSide }); // + the glow layer (white texel)
  const plain = vcToon();
  // Ground, roads and road marks share one mesh per chunk (PF1). aLit holds the layer (0 ground, 1 roads, 2 marks); each
  // layer is pulled toward the camera in clip space on top of its few cm of height, as the old per-layer polygon offset did.
  const flatMat = vcToon();
  flatMat.onBeforeCompile = (s) => {
    s.vertexShader = "attribute float aLit;\n" + s.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\ngl_Position.z -= aLit * 1e-6 * gl_Position.w;");
  };
  const layerMat: Material[] = [plain, plain, flatMat, bMat, plain, vcGlow, vcGlow, signMat, bMat, bMat, plain];

  // ---- the island: terrain chunks (with scenery and highways) and the sea (src/world/terrain.ts)
  const terrain = createTerrain(root);
  let terrainWarm = true;
  // moon glitter on the water: a few flat glow streaks
  const glitter = new VB();
  for (let i = 0; i < 40; i++) glitter.strip(0xfff3c4, 40 + Math.sin(i * 2.3) * 8, SEA_Z + 20 + i * 6, 46 + Math.sin(i * 2.3) * 8, SEA_Z + 20 + i * 6, 0.3, -0.38);
  const glitterMesh = new Mesh(glitter.build(), new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, toneMapped: false }));
  glitterMesh.name = "town-glitter"; root.add(glitterMesh);

  // ---- outdoor lights (only on while outside)
  const hemi = new HemisphereLight(0x9aa4ff, 0x4a3a5a, 2.6);
  const moon = new DirectionalLight(0xc0d0ff, 1.6);
  moon.position.set(-60, 120, -40); moon.target.position.set(0, 0, 0);
  root.add(hemi, moon, moon.target);
  if (high) { // high only; sky.ts keeps the shadow box around the player
    moon.shadow.mapSize.set(1024, 1024);
    const sc = moon.shadow.camera; sc.left = sc.bottom = -SHADOW_BOX; sc.right = sc.top = SHADOW_BOX; sc.near = 1; sc.far = 300;
    moon.shadow.bias = -0.0008; moon.shadow.normalBias = 0.04;
  }

  // ---- atmosphere switching
  const sky = new Color(FOG_OUT.color); // clear colour behind sky.ts's dome
  const fogOut = new Fog(FOG_OUT.color, FOG_OUT.near, FOG_OUT.far);
  let casinoFog: Scene["fog"] = null, casinoBg: Scene["background"] = null;
  let casinoLights: { l: Light; i: number }[] | null = null, casinoSun: Light | undefined;
  const findCasinoLights = () => {
    if (casinoLights) return casinoLights;
    const c = scene.getObjectByName("casino");
    casinoLights = [];
    c?.children.forEach((o) => { if ((o as Light).isLight) casinoLights!.push({ l: o as Light, i: (o as Light).intensity }); });
    casinoSun = casinoLights.find((c) => c.l.castShadow)?.l;
    return casinoLights;
  };
  let outside: boolean | null = null;
  function setOutside(o: boolean) {
    if (o === outside) return;
    outside = o;
    if (o) {
      if (scene.fog !== fogOut) casinoFog = scene.fog;
      if (scene.background !== sky) casinoBg = scene.background;
      scene.fog = fogOut; scene.background = sky;
      for (const { l, i } of findCasinoLights()) l.intensity = i * 0.2;
      hemi.intensity = 2.6; moon.intensity = 1.6;
      // one shadow caster at a time: the count stays 1, so swapping at the door recompiles nothing
      if (casinoSun) casinoSun.castShadow = false;
      moon.castShadow = high;
    } else {
      scene.fog = casinoFog ?? new Fog(0x1a1024, 30, 95);
      scene.background = casinoBg ?? new Color(0x140c1e);
      for (const { l, i } of findCasinoLights()) l.intensity = i;
      moon.castShadow = false;
      if (casinoSun) casinoSun.castShadow = true;
      hemi.intensity = moon.intensity = 0; // not hidden: a light count change recompiles every shader
    }
  }
  setOutside(false);

  // ---------------------------------------------------------------- streaming
  const built = new Map<number, Built>();
  const blinks: Mesh[] = [];
  function* buildChunk(key: number): Generator<void, Built> {
    const s = srcs.get(key);
    const vbs: VB[] = [], flat = new VB(false, true); // ground, roads, marks: one VB, aLit = layer
    for (let l = 0; l < LAYERS; l++) { const w = l === L_BLD || l === L_NEAR || l === L_FAR; vbs.push(l <= L_MARKS ? flat : new VB(w || l === L_SIGNS, w)); }
    let marksAt = 0;
    // details go into both the near and the far layer (a chunk shows one of them), glow into the signs: two draw calls less
    // per chunk. They take a white texel of that layer's texture (constant uv: no mip blur), so their colours stay.
    if (s) for (let l = 0; l < LAYERS; l++) {
      const ops = s.ops[l], into = l === L_DET ? [vbs[L_NEAR], vbs[L_FAR]] : l === L_GLOW ? [vbs[L_SIGNS]] : [vbs[l]];
      const white = l === L_DET ? [0.01, 0.98] : l === L_GLOW ? atlas.white : null;
      if (l === L_MARKS) marksAt = flat.pos.length / 3;
      for (const vb of into) {
        if (white) { vb.defU = white[0]; vb.defV = white[1]; }
        for (let i = 0; i < ops.length; i++) {
          const o = ops[i];
          vb.lit = l <= L_MARKS ? l : o.lit;
          (vb[o.m] as unknown as (...a: unknown[]) => void).apply(vb, o.a);
          if ((i & 31) === 31) yield;
        }
        vb.defU = vb.defV = 0.01;
      }
    }
    const out: Built = { meshes: [], slots: [], seen: 0, near: false, kitSlots: [], marksAt, cellPad: new Float32Array(CN * CN), cellTop: new Float32Array(CN * CN) };
    for (let l = 0; l < LAYERS; l++) {
      if (l < L_MARKS || vbs[l].empty) continue; // the flat VB is built once, as the marks layer
      const m = new Mesh(vbs[l].build(), layerMat[l]); // build() sets the bounding box: chunks are frustum culled
      m.name = `town-${LAYER_NAME[l]}`; m.matrixAutoUpdate = false; root.add(m); out.meshes.push(m);
      if (high && (l <= L_DET || l >= L_NEAR)) { m.receiveShadow = true; m.castShadow = l >= L_BLD; } // ground..details receive; buildings + details cast
      if (l === L_MARKS) out.flat = m;
      if (l === L_NEAR) { out.nearMesh = m; m.visible = false; }
      if (l === L_FAR) out.farMesh = m;
      if (l === L_BLINK) blinks.push(m);
      yield;
    }
    holdProps(out, key);
    return out;
  }
  /** Hold a chunk's prop instances in their pools, one hold per cell (b.slots empty); the software tier only those within
   *  PROPS_SOFT of the viewer. */
  const cellData: (number[] | undefined)[] = [];
  function holdProps(b: Built, key: number, kit = false) {
    const s = srcs.get(key);
    if (!s) return;
    const x0 = chunkX(key) * CHUNK, z0 = chunkZ(key) * CHUNK;
    for (const [pool, all] of kit ? s.kit : s.props) {
      if (!pool.geo.boundingSphere) pool.geo.computeBoundingSphere();
      const gr = pool.geo.boundingSphere!.center.length() + pool.geo.boundingSphere!.radius;
      cellData.length = 0;
      for (let i = 0; i < all.length; i += I) {
        const x = all[i + 12], y = all[i + 13], z = all[i + 14];
        if (soft.on && Math.hypot(x - wx, z - wz) >= PROPS_SOFT) continue;
        const c = cellOf(x - x0) + cellOf(z - z0) * CN;
        const r = gr * Math.max(Math.hypot(all[i], all[i + 1], all[i + 2]), Math.hypot(all[i + 4], all[i + 5], all[i + 6]), Math.hypot(all[i + 8], all[i + 9], all[i + 10]));
        b.cellPad[c] = Math.max(b.cellPad[c], r); b.cellTop[c] = Math.max(b.cellTop[c], y + r);
        const d = (cellData[c] ??= []);
        for (let j = 0; j < I; j++) d.push(all[i + j]);
      }
      for (let c = 0; c < cellData.length; c++) if (cellData[c]) (kit ? b.kitSlots : b.slots).push({ pool, h: pool.hold(cellData[c]!), cell: c });
    }
  }
  const dropProps = (b: Built) => { for (const s of [...b.slots, ...b.kitSlots]) s.pool.release(s.h); b.slots.length = b.kitSlots.length = 0; };
  /** Swap a chunk between the kit (near) and the old boxes (far): kit instances are taken or given back. */
  function setNear(key: number, b: Built, near: boolean) {
    if (near === b.near) return;
    b.near = near;
    if (b.nearMesh) b.nearMesh.visible = near;
    if (b.farMesh) b.farMesh.visible = !near;
    if (!near) { for (const s of b.kitSlots) s.pool.release(s.h); b.kitSlots.length = 0; return; }
    holdProps(b, key, true);
  }
  const nearOf = (k: number) => (high && STRIPPY.has(districtOf(chunkX(k) * CHUNK + CHUNK / 2, chunkZ(k) * CHUNK + CHUNK / 2)) ? NEAR.strip : nearDist);
  const lod = (b: Built, k: number) => {
    const d = chunkDist(k, wx, wz), nd = nearOf(k);
    if (b.near ? d > nd + 32 : d <= nd) setNear(k, b, !b.near);
    const off = d > (soft.on ? MARKS_FAR_SOFT : MARKS_FAR);
    if (b.flat && off !== b.marksOff) { b.marksOff = off; b.flat.geometry.setDrawRange(0, off ? b.marksAt : Infinity); }
  };
  function free(key: number, b: Built) {
    for (const m of b.meshes) {
      root.remove(m); m.geometry.dispose();
      const i = blinks.indexOf(m); if (i >= 0) blinks.splice(i, 1);
    }
    for (const s of b.slots) s.pool.release(s.h);
    for (const s of b.kitSlots) s.pool.release(s.h);
    built.delete(key);
  }

  let drawDist = high ? 400 : 250, cam: PerspectiveCamera | undefined;
  const nearDist = soft.on ? NEAR.soft : high ? NEAR.high : NEAR.low;
  const wanted: number[] = [];
  let wx = Infinity, wz = Infinity, wd = 0, frameNo = 0, warm = true;
  let job: Generator<void, Built> | null = null, jobKey = 0, jobMs = 0;
  const frustum = new Frustum(), pv = new Matrix4(), box = new Box3();
  const stats = { built: 0, lastBuildMs: 0, worstBuildMs: 0, drawDistance: drawDist };
  const dropFar = (b: Built, k: number) => { if (chunkDist(k, wx, wz) > drawDist + CHUNK_MARGIN) free(k, b); };
  /** Nearest unbuilt wanted chunk, preferring ones in view. */
  function nextChunk(): number {
    if (cam) { pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(pv); }
    let first = -1;
    for (let i = 0; i < wanted.length; i++) {
      const k = wanted[i];
      if (built.has(k)) continue;
      if (!cam) return k;
      if (first < 0) first = k;
      box.min.set(chunkX(k) * CHUNK, -4, chunkZ(k) * CHUNK); box.max.set(box.min.x + CHUNK, 60, box.min.z + CHUNK);
      if (frustum.intersectsBox(box)) return k;
    }
    return first;
  }
  function stream(vx: number, vz: number) {
    frameNo++;
    if (Math.abs(vx - wx) > 4 || Math.abs(vz - wz) > 4 || wd !== drawDist) {
      wx = vx; wz = vz; wd = drawDist;
      wantedChunks(vx, vz, drawDist, wanted);
      built.forEach(dropFar);
      if (soft.on) { built.forEach(dropProps); built.forEach((b, k) => { holdProps(b, k); if (b.near) holdProps(b, k, true); }); saleX = vx; saleZ = vz; placeSale(); } // all dropped first: the pools pack from 0
    }
    for (let i = 0; i < wanted.length; i++) { const b = built.get(wanted[i]); if (b) b.seen = frameNo; }
    // kit LOD with hysteresis: near chunks hold the kit instances and show their kit walls, far ones the old boxes
    built.forEach(lod);
    if (built.size > wanted.length + LRU_SPARE) { // LRU: free the chunk wanted least recently
      let ok = -1, old = frameNo;
      for (const [k, b] of built) if (b.seen < old) { old = b.seen; ok = k; }
      if (ok >= 0) free(ok, built.get(ok)!);
    }
    // build: the first call builds everything in range (load); after that at most ~3 ms per frame
    const t0 = performance.now(), budget = warm ? Infinity : BUDGET_MS;
    while (performance.now() - t0 < budget) {
      if (!job) { const k = nextChunk(); if (k < 0) break; jobKey = k; jobMs = 0; job = buildChunk(k); }
      const t1 = performance.now(), r = job.next();
      jobMs += performance.now() - t1;
      if (!r.done) continue;
      r.value.seen = frameNo; built.set(jobKey, r.value); setNear(jobKey, r.value, chunkDist(jobKey, wx, wz) <= nearOf(jobKey)); job = null;
      stats.lastBuildMs = jobMs; if (!warm) stats.worstBuildMs = Math.max(stats.worstBuildMs, jobMs);
    }
    warm = false;
    stats.built = built.size;
  }
  /** Z13: a cell's pooled props are drawn only while its box (grown by its biggest instance, up to its highest point) is
   *  in view or the camera is within CULL_NEAR of it, so nothing pops; FOR SALE signs one by one. Pools rewrite only when
   *  that changes. */
  const CULL_NEAR = 8, sph = new Sphere(), cellOn = new Uint8Array(CN * CN);
  let cx = 0, cz = 0;
  const cullChunk = (b: Built, k: number) => {
    const x0 = chunkX(k) * CHUNK, z0 = chunkZ(k) * CHUNK;
    for (let c = 0; c < CN * CN; c++) {
      const p = b.cellPad[c], ax = x0 + (c % CN) * CELL, az = z0 + Math.floor(c / CN) * CELL;
      box.min.set(ax - p, -4 - p, az - p); box.max.set(ax + CELL + p, b.cellTop[c], az + CELL + p);
      cellOn[c] = Math.hypot(Math.max(ax - cx, 0, cx - ax - CELL), Math.max(az - cz, 0, cz - az - CELL)) < CULL_NEAR || frustum.intersectsBox(box) ? 1 : 0;
    }
    for (const s of b.slots) s.pool.show(s.h, cellOn[s.cell] === 1);
    for (const s of b.kitSlots) s.pool.show(s.h, cellOn[s.cell] === 1);
  };
  function cull() {
    if (!cam) return;
    cam.updateMatrixWorld();
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    cx = cam.matrixWorld.elements[12]; cz = cam.matrixWorld.elements[14];
    built.forEach(cullChunk);
    for (const p of pools.values()) p.pack();
    if (!sale) return;
    let changed = false;
    for (let i = 0; i < saleAt.length; i++) {
      const v = frustum.intersectsSphere(sph.copy(sale.geometry.boundingSphere!).applyMatrix4(saleAt[i])) ? 1 : 0;
      if (v !== saleOn[i]) { saleOn[i] = v; changed = true; }
    }
    if (changed) placeSale();
  }
  function setDrawDistance(m: number) {
    drawDist = stats.drawDistance = m;
    // until update() gets the camera (camera.far unknown, main.ts uses 320) keep today's fog so the edge stays hidden
    fogOut.near = Math.min(FOG_OUT.near, m * 0.25); fogOut.far = cam ? m - 10 : Math.min(m - 10, FOG_OUT.far);
    if (cam) { cam.far = m + 20; cam.updateProjectionMatrix(); }
  }
  setDrawDistance(drawDist);

  return {
    root,
    setOutside,
    prewarm() { warm = true; terrainWarm = true; },
    setDrawDistance,
    atmos: { hemi, sun: moon, fog: fogOut, bg: sky },
    setSold,
    setNight(v) { night.value = v; headMat.color.setScalar(0.3 + 0.7 * v); kitGlow.color.setScalar(0.55 + 0.45 * v); poolMat.opacity = 0.18 * v; },
    stats,
    update(t, dt, viewer, camera) {
      if (camera && camera !== cam) { cam = camera; setDrawDistance(drawDist); }
      stream(viewer.x, viewer.z);
      cull();
      terrain.update(viewer.x, viewer.z, drawDist, terrainWarm); terrainWarm = false;
      // from deep inside the casino nothing of the town can be seen: skip drawing it all
      root.visible = !!outside || viewer.z > CASINO_DOOR.z - 14;
      const on = Math.floor(t * 2.5) % 2 === 0;
      for (let i = 0; i < blinks.length; i++) blinks[i].visible = on;
      glitterMesh.position.x = Math.sin(t * 0.7) * 1.5;
      void dt;
    },
  };
}
