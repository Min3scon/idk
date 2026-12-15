// Avatar geometry from the Blender character kit (assets-src/character/kit.py): every piece a look wears is
// merged into one vertex-coloured geometry per animated node (torso, head, arm_l, arm_r, leg_l, leg_r) plus
// eyes and mouth (8 animated parts), then rigidly skinned into one geometry: an avatar is 1 draw call (PF1). Greyscale vertex colours are the tint
// mask (skin / top / bottom / hair colour); body shapes are a deformation applied to body and clothes alike,
// so nothing can poke through. Results are cached per look.
import { Box3, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Matrix3, Mesh as MeshClass, type Mesh, type Object3D, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { load, peek, type ModelName } from "../assets/models";
import { type BodyId, type Outfit, resolveLook } from "../../shared/look";
import type { Look } from "../../shared/protocol";

export type NodeName = "torso" | "head" | "arm_l" | "arm_r" | "leg_l" | "leg_r";
type V3 = [number, number, number];
/** Joint pivots of the bean body (three axes, feet at y = 0); must match PIV in kit.py. */
const PIVOT: Record<NodeName, V3> = {
  torso: [0, 0.25, 0], head: [0, 0.63, 0], arm_l: [-0.27, 0.6, 0], arm_r: [0.27, 0.6, 0], leg_l: [-0.11, 0.25, 0], leg_r: [0.11, 0.25, 0],
};
/** belly bulge, torso height, leg length (above the ankle) per body shape; same numbers as lineup.py. */
const SHAPES: Record<BodyId, V3> = { bean: [0, 1, 1], tall: [0, 1.12, 1.35], round: [0.2, 0.97, 0.88] };
const ANKLE = -0.17; // below this (leg space) feet and shoes keep their size

const belly = (shape: BodyId, u: number) => 1 + SHAPES[shape][0] * Math.max(0, 1 - ((u - 0.12) / 0.3) ** 2);

/** Where a node's pivot sits for a body shape (feet stay on the ground). */
export function shapePivot(node: NodeName, shape: BodyId): V3 {
  const [, ty, ly] = SHAPES[shape];
  const lift = -ANKLE * (ly - 1);
  const [x, y, z] = PIVOT[node];
  if (node === "head" || node.startsWith("arm")) {
    const k = node === "head" ? 1 : belly(shape, y - 0.25);
    return [x * k, 0.25 + (y - 0.25) * ty + lift, z];
  }
  return [x, y + lift, z];
}

/** Deform a vertex given relative to its node's bean pivot. */
function shapeVert(node: NodeName, shape: BodyId, v: Vector3) {
  const [, ty, ly] = SHAPES[shape];
  if (node === "torso") {
    const k = belly(shape, v.y);
    v.set(v.x * k, v.y * ty, v.z * k);
  } else if (node === "leg_l" || node === "leg_r") {
    v.y = v.y > ANKLE ? v.y * ly : v.y + ANKLE * (ly - 1);
  }
}

const CLOTHES = ["top_tee", "top_hoodie", "top_shirt", "top_tank", "top_puffer", "top_suit", "bottom_jeans", "bottom_shorts",
  "bottom_trackies", "bottom_skirt", "bottom_suit", "shoes_sneakers", "shoes_boots", "shoes_flipflops", "shoes_dress",
  "under_vest", "under_boxers", "glasses_shades", "glasses_round", "glasses_visor"];
/** Every GLB an avatar can need. */
export const AVATAR_MODELS = [
  "character/body", "character/eyes", "character/mouths",
  ...CLOTHES.map((c) => `clothing/${c}`),
  ...["cap", "beanie", "party", "tophat", "cowboy", "visor", "crown"].map((h) => `hat/${h}`),
  ...["buzz", "messy", "quiff", "bob", "ponytail", "afro", "mohawk"].map((h) => `hair/${h}`),
] as ModelName[];

let loading: Promise<void> | null = null;
/** Start (once) loading the character kit; resolves when every part is ready. */
export function loadAvatarModels(): Promise<void> {
  loading ??= Promise.resolve().then(() => Promise.all(AVATAR_MODELS.map((n) => load(n)))).then(() => undefined); // no loader in node tests: reject, never throw
  return loading;
}
export const avatarModelsReady = () => AVATAR_MODELS.every((n) => peek(n));

/** paint: recolour every vertex to the tint (white details stay white, dark ones go darker): police caps.
 *  lift: metres up (glasses sit on whichever eyes the look has). */
interface Piece { mesh: Mesh; tint: Color | null; paint?: boolean; lift?: number; /** recolour only vertices of this colour (shoe uppers) */ swap?: Color; /** stands on the ground: no heel lift */ flat?: boolean }
const LONG = new Set(["jeans", "trackies", "suit"]);
const CLOSED = new Set(["sneakers", "boots", "dress", "heels"]);
/** Heels are the dress shoes with the heel raised this high (m) and a stiletto under it (no GLB of their own). */
const HEEL_H = 0.07;
/** Where the shoe shop's stock sits: the feet's toe and heel z and top y (from the dress shoes), filled by footBox(). */
let FOOT: { toe: number; heel: number; top: number; x: Record<"leg_l" | "leg_r", number> } | null = null;
function footBox() {
  if (FOOT) return FOOT;
  const box = new Box3(), x = { leg_l: -0.11, leg_r: 0.11 };
  for (const [name, m] of meshes("clothing/shoes_dress")) {
    const b = new Box3().setFromObject(m);
    box.union(b);
    if (name === "leg_l" || name === "leg_r") x[name] = (b.min.x + b.max.x) / 2;
  }
  return (FOOT = { toe: box.max.z, heel: box.min.z, top: box.max.y, x });
}
/** Raise the back of the foot (and what's on it) for heels: full height at the heel, none at the toe. */
function heelLift(p: Vector3) {
  const f = footBox();
  if (p.y > f.top + 0.01) return;
  const t = Math.min(1, Math.max(0, (f.toe - 0.02 - p.z) / (f.toe - 0.02 - f.heel)));
  p.y += HEEL_H * t * Math.min(1, (f.top + 0.01 - p.y) / 0.03 + 0.5);
}
/** The colour most of a model's vertices have: a shoe's upper (the part a colourway repaints). */
const mainColour = new Map<string, Color>();
function upperOf(model: string): Color {
  const hit = mainColour.get(model);
  if (hit) return hit;
  const n = new Map<string, number>();
  for (const m of meshes(model).values()) {
    const c = m.geometry.attributes.color;
    if (c) for (let i = 0; i < c.count; i++) { const k = `${c.getX(i).toFixed(3)},${c.getY(i).toFixed(3)},${c.getZ(i).toFixed(3)}`; n.set(k, (n.get(k) ?? 0) + 1); }
  }
  const top = [...n].sort((a, b) => b[1] - a[1])[0]?.[0].split(",").map(Number) ?? [1, 1, 1];
  const out = new Color(top[0], top[1], top[2]);
  mainColour.set(model, out);
  return out;
}
/** A stiletto per foot, in world space like a GLB node (vertex-coloured, named after its leg). */
let spikes: Mesh[] | null = null;
function stilettos(): Mesh[] {
  if (spikes) return spikes;
  const f = footBox();
  spikes = (["leg_l", "leg_r"] as const).map((leg) => {
    const g = new CylinderGeometry(0.009, 0.02, HEEL_H + 0.012, 8, 1);
    g.deleteAttribute("uv");
    const c = new Float32Array(g.attributes.position.count * 3).fill(0.02);
    g.setAttribute("color", new BufferAttribute(c, 3));
    const m = new MeshClass(g);
    m.name = leg;
    m.position.set(f.x[leg], (HEEL_H + 0.012) / 2, f.heel + 0.02);
    m.updateMatrixWorld(true);
    return m;
  });
  return spikes;
}

/** Mesh nodes of a loaded model by node name (world matrices fresh). */
function meshes(model: string): Map<string, Mesh> {
  const root = peek(model as ModelName) as Object3D;
  root.updateMatrixWorld(true);
  const out = new Map<string, Mesh>();
  root.traverse((o) => { if ((o as Mesh).isMesh) out.set(o.name, o as Mesh); });
  return out;
}

const v = new Vector3(), n = new Vector3(), nm = new Matrix3();
/** Merge pieces into one geometry relative to `origin` (a bean pivot), optionally shaped for a node. */
function merge(pieces: Piece[], origin: V3, node: NodeName | null, shape: BodyId, heels = false): BufferGeometry {
  let nv = 0, ni = 0;
  for (const { mesh } of pieces) {
    nv += mesh.geometry.attributes.position.count;
    ni += mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count;
  }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let ov = 0, oi = 0;
  for (const { mesh, tint, paint, lift = 0, swap, flat } of pieces) {
    const g = mesh.geometry, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color;
    nm.getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(mesh.matrixWorld);
      if (heels && !flat) heelLift(v);
      v.set(v.x - origin[0], v.y - origin[1] + lift, v.z - origin[2]);
      if (node) shapeVert(node, shape, v);
      v.toArray(pos, (ov + i) * 3);
      n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nor, (ov + i) * 3);
      let r = C ? C.getX(i) : 1, gg = C ? C.getY(i) : 1, b = C ? C.getZ(i) : 1;
      if (tint && swap) { if (Math.abs(r - swap.r) + Math.abs(gg - swap.g) + Math.abs(b - swap.b) < 0.02) { r = tint.r; gg = tint.g; b = tint.b; } }
      else if (tint && paint) { const l = 0.3 * r + 0.59 * gg + 0.11 * b, k = l > 0.6 ? 0 : l < 0.05 ? 0.5 : 1; if (k) { r = tint.r * k; gg = tint.g * k; b = tint.b * k; } }
      else if (tint && Math.abs(r - gg) < 1e-4 && Math.abs(gg - b) < 1e-4) { r *= tint.r; gg *= tint.g; b *= tint.b; }
      col[(ov + i) * 3] = r; col[(ov + i) * 3 + 1] = gg; col[(ov + i) * 3 + 2] = b;
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.getX(k) + ov;
    else for (let k = 0; k < P.count; k++) idx[oi + k] = k + ov;
    ov += P.count;
    oi += g.index?.count ?? P.count;
  }
  const out = new BufferGeometry();
  out.setAttribute("position", new BufferAttribute(pos, 3));
  out.setAttribute("normal", new BufferAttribute(nor, 3));
  out.setAttribute("color", new BufferAttribute(col, 3));
  out.setIndex(new BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

/** Merge parts into one geometry whose part i follows bone i alone (skinIndex i, weight 1): one draw call for the lot. */
export function rigidSkin(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts)!;
  const n = g.attributes.position.count, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
  let o = 0;
  parts.forEach((p, i) => { for (let k = 0; k < p.attributes.position.count; k++, o++) { si[o * 4] = i; sw[o * 4] = 1; } });
  g.setAttribute("skinIndex", new BufferAttribute(si, 4));
  g.setAttribute("skinWeight", new BufferAttribute(sw, 4));
  return g;
}

/** Bone order of BuiltLook.skinned. */
export const SKIN_PARTS = ["torso", "head", "arm_l", "arm_r", "leg_l", "leg_r", "eyes", "grin", "o", "frown"] as const;

export interface BuiltLook {
  outfit: Outfit;
  nodes: Record<NodeName, BufferGeometry>;
  eyes: BufferGeometry;
  mouths: { grin: BufferGeometry; o: BufferGeometry; frown: BufferGeometry };
  /** Every part above in one geometry, rigidly skinned in SKIN_PARTS order (the three mouths: show one, scale the rest to 0). */
  skinned: BufferGeometry;
  /** Pivots for this body shape (root space), and eyes / mouth centres relative to the head pivot. */
  pivots: Record<NodeName, V3>;
  eyesAt: V3;
  mouthAt: V3;
}

const cache = new Map<string, BuiltLook>();
/** Build (or reuse) the merged node geometries for a look. Call when avatarModelsReady(). */
export function buildLook(look: Look): BuiltLook {
  const o = resolveLook(look);
  const key = JSON.stringify(o);
  const hit = cache.get(key);
  if (hit) return hit;
  const skin = new Color(o.skin), top = new Color(o.topColor), bottom = new Color(o.bottomColor), hair = new Color(o.hairColor);
  const per = new Map<NodeName, Piece[]>();
  const add = (model: string, tint: Color | null, skip: (name: string) => boolean = () => false, paint = false, lift = 0, swap?: Color) => {
    for (const [name, mesh] of meshes(model)) {
      if (skip(name)) continue;
      const node = (name === "head_top" ? "head" : name) as NodeName;
      if (!(node in PIVOT)) continue;
      (per.get(node) ?? per.set(node, []).get(node)!).push({ mesh, tint, paint, lift, swap });
    }
  };
  const legsHidden = LONG.has(o.bottom) && CLOSED.has(o.shoes);
  // the torso is always under a top or the vest plus a bottom or the boxers, so the bare torso is never drawn
  add("character/body", skin, (name) => name === "torso" || (legsHidden && name.startsWith("leg")));
  add(o.top === "none" ? "clothing/under_vest" : `clothing/top_${o.top}`, o.top === "none" ? null : top);
  add(o.bottom === "none" ? "clothing/under_boxers" : `clothing/bottom_${o.bottom}`, o.bottom === "none" ? null : bottom);
  if (o.shoes !== "none") {
    const model = `clothing/shoes_${o.shoes === "heels" ? "dress" : o.shoes}`, sc = o.shoeColor ? new Color(o.shoeColor) : null;
    add(model, sc, undefined, false, 0, sc ? upperOf(model) : undefined);
    if (o.shoes === "heels") for (const m of stilettos()) per.get(m.name as NodeName)?.push({ mesh: m, tint: null, flat: true });
  }
  if (o.hat !== "none") add(`hat/${o.hat}`, o.hatColor ? new Color(o.hatColor) : null, undefined, !!o.hatColor);
  if (o.hair !== "bald") add(`hair/${o.hair}`, hair, (name) => name === "head_top" && o.hat !== "none" && o.hat !== "visor");
  if (o.glasses !== "none") {
    // The kit's glasses sit at one eye height; sleepy or angry eyes sit lower (Q3 playtest: shades above the eyes).
    const box = new Box3();
    for (const m of meshes(`clothing/glasses_${o.glasses}`).values()) box.expandByObject(m);
    const frameY = box.getCenter(v).y, eyes = meshes("character/eyes").get(`eyes_${o.eyes}`);
    add(`clothing/glasses_${o.glasses}`, null, undefined, false, eyes ? box.setFromObject(eyes).getCenter(v).y - frameY : 0);
  }

  const nodes = {} as Record<NodeName, BufferGeometry>;
  const pivots = {} as Record<NodeName, V3>;
  for (const node of Object.keys(PIVOT) as NodeName[]) {
    nodes[node] = merge(per.get(node) ?? [], PIVOT[node], node, o.body, o.shoes === "heels" && node.startsWith("leg"));
    pivots[node] = shapePivot(node, o.body);
  }
  const face = (model: string, name: string) => {
    const m = meshes(model).get(name)!;
    const at = m.getWorldPosition(new Vector3()).toArray() as V3;
    return { g: merge([{ mesh: m, tint: null }], at, null, o.body), at };
  };
  const eyes = face("character/eyes", `eyes_${o.eyes}`);
  const mouth = face("character/mouths", `mouth_${o.mouth}`);
  const rel = (at: V3): V3 => [at[0] - PIVOT.head[0], at[1] - PIVOT.head[1], at[2] - PIVOT.head[2]];
  const mouths = { grin: mouth.g, o: face("character/mouths", "mouth_o").g, frown: face("character/mouths", "mouth_frown").g };
  const skinned = rigidSkin(SKIN_PARTS.map((p) => (p in nodes ? nodes[p as NodeName] : p === "eyes" ? eyes.g : mouths[p as keyof typeof mouths])));
  const built: BuiltLook = { outfit: o, nodes, pivots, eyes: eyes.g, eyesAt: rel(eyes.at), mouthAt: rel(mouth.at), mouths, skinned };
  cache.set(key, built);
  return built;
}

/** Triangles an avatar with this look draws (for budget checks and the dev page). */
export function lookTriangles(b: BuiltLook): number {
  const t = (g: BufferGeometry) => (g.index?.count ?? 0) / 3;
  return Object.values(b.nodes).reduce((s, g) => s + t(g), 0) + t(b.eyes) + t(b.mouths.grin);
}
