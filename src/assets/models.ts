// Blender-made models (assets-src/, docs/spec/assets.md): load GLBs, swap their materials for the shared
// toon / glow / glass materials (colour comes from the COLOR_0 vertex colours), cache, clone.
import { BufferAttribute, BufferGeometry, type Material, type Mesh, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { glow, toon } from "../world/materials";

/** Every GLB in public/models as "<category>/<name>"; budget.test.ts keeps this in sync with the files. */
export const MODELS = [
  "rv/rv", "rv/rv_interior",
  "character/body", "character/eyes", "character/mouths",
  "clothing/top_tee", "clothing/top_hoodie", "clothing/top_shirt", "clothing/top_tank", "clothing/top_puffer", "clothing/top_suit",
  "clothing/bottom_jeans", "clothing/bottom_shorts", "clothing/bottom_trackies", "clothing/bottom_skirt", "clothing/bottom_suit",
  "clothing/shoes_sneakers", "clothing/shoes_boots", "clothing/shoes_flipflops", "clothing/shoes_dress",
  "clothing/under_vest", "clothing/under_boxers", "clothing/glasses_shades", "clothing/glasses_round", "clothing/glasses_visor",
  "hat/cap", "hat/beanie", "hat/party", "hat/tophat", "hat/cowboy", "hat/visor", "hat/crown",
  "hair/buzz", "hair/messy", "hair/quiff", "hair/bob", "hair/ponytail", "hair/afro", "hair/mohawk",
  "handheld/bat", "handheld/knife", "handheld/pistol", "handheld/smg", "handheld/shotgun",
  "handheld/rifle", "handheld/launcher", "handheld/phone", "handheld/cashbag", "handheld/potion",
  "car/putt", "car/sedan", "car/taxi", "car/pickup", "car/sports", "car/limo", "car/monster", "car/hatchback", "car/muscle",
  "car/van", "car/police", "car/swat", "car/ambulance", "car/bus", "car/truck", "car/armoredVan", "car/tank", "car/lowrider",
  "car/beachBuggy",
  "car/putt_lod", "car/sedan_lod", "car/taxi_lod", "car/pickup_lod", "car/sports_lod", "car/limo_lod", "car/monster_lod",
  "car/hatchback_lod", "car/muscle_lod", "car/van_lod", "car/police_lod", "car/swat_lod", "car/ambulance_lod", "car/bus_lod",
  "car/truck_lod", "car/armoredVan_lod", "car/tank_lod", "car/lowrider_lod", "car/beachBuggy_lod",
  "furniture/bed", "furniture/hbed", "furniture/bench", "furniture/desk", "furniture/bigdesk", "furniture/safe",
  "furniture/cabinet", "furniture/dresser", "furniture/counter", "furniture/shelf", "furniture/bookshelf", "furniture/fridge",
  "furniture/fridge_shop", "furniture/sofa", "furniture/armchair", "furniture/tv", "furniture/plant", "furniture/lamp",
  "furniture/coffee", "furniture/dinette", "furniture/display", "furniture/wardrobe", "furniture/locker", "furniture/kitchen",
  "furniture/stove", "furniture/booth", "furniture/jukebox", "furniture/pool", "furniture/toilet", "furniture/sink", "furniture/tub",
  "furniture/gondola", "furniture/rack", "furniture/crate", "furniture/water", "furniture/piano", "furniture/altar",
  "furniture/longtable", "furniture/barberchair", "furniture/mailbox", "furniture/cell", "furniture/pallet", "furniture/stairs",
  // building kit (ticket A5, assets-src/building/kit.py; src/world/town-kit.ts assembles every town building from it)
  "building/win", "building/win_house", "building/door", "building/door_house", "building/shop", "building/shopdoor",
  "building/blank", "building/garage", "building/corner", "building/parapet_cap", "building/parapet", "building/awning", "building/porch",
  "building/gable", "building/hip", "building/chimney", "building/ac", "building/tank", "building/fire_escape",
  "building/balcony", "building/column", "building/portico", "building/rollup", "building/steeple", "building/canopy",
  "building/trailer", "building/cross", "building/lightbar", "building/forsale",
  "prop/lamp", "prop/hydrant", "prop/bench", "prop/tree", "prop/pine", "prop/palm", "prop/bush", "prop/dumpster", "prop/pump",
  "prop/atm", "prop/fountain",
  // ticket A6: the last primitive street kinds, kerb props, the traffic light, the townlife gag carts, and a far LOD per
  // street prop (town.ts draws <name> close by and <name>_lod further out)
  "prop/umbrella", "prop/container", "prop/billboard", "prop/bandstand", "prop/crane", "prop/watertower", "prop/pylon",
  "prop/column", "prop/canopyPost", "prop/rock", "prop/valet", "prop/lifeguard", "prop/cone", "prop/meter", "prop/fence",
  "prop/sign", "prop/phonebox", "prop/trafficlight", "prop/trafficlight_lod", "prop/heli",
  "prop/hotdog", "prop/payphone", "prop/busstop", "prop/news", "prop/fortune", "prop/wishfountain",
  "prop/gagatm", "prop/busker", "prop/soapbox", "prop/watchtable",
  "prop/lamp_lod", "prop/hydrant_lod", "prop/bench_lod", "prop/tree_lod", "prop/pine_lod", "prop/palm_lod", "prop/bush_lod",
  "prop/dumpster_lod", "prop/pump_lod", "prop/atm_lod", "prop/fountain_lod", "prop/umbrella_lod", "prop/container_lod",
  "prop/billboard_lod", "prop/bandstand_lod", "prop/crane_lod", "prop/watertower_lod", "prop/pylon_lod", "prop/column_lod",
  "prop/canopyPost_lod", "prop/rock_lod", "prop/valet_lod", "prop/lifeguard_lod", "prop/cone_lod", "prop/meter_lod",
  "prop/fence_lod", "prop/sign_lod", "prop/phonebox_lod",
  "building/fire_escape_lod",
] as const;
export type ModelName = (typeof MODELS)[number];
/** tint: toon parts the town's building kit multiplies by a per-building colour (the vertex colour is the shade). */
export type MaterialKind = "toon" | "glow" | "glass" | "tint";

/** GLB material name -> shared material kind (Blender may suffix ".001"); anything else is toon. */
export function materialKind(name: string): MaterialKind {
  const base = name.toLowerCase().split(".")[0];
  return base === "glow" || base === "glass" || base === "tint" ? base : "toon";
}

function shared(kind: MaterialKind): Material {
  if (kind === "glow") return glow(0xffffff, { vertexColors: true });
  return toon(0xffffff, { vertexColors: true, opacity: kind === "glass" ? 0.45 : 1 });
}

const pending = new Map<ModelName, Promise<Object3D>>();
const ready = new Map<ModelName, Object3D>();
let loader: GLTFLoader | undefined;

/** Load (once) and return the shared source scene of a model. */
export function load(name: ModelName): Promise<Object3D> {
  let p = pending.get(name);
  if (!p) {
    loader ??= new GLTFLoader();
    p = loader.loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`).then((gltf) => {
      gltf.scene.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh) m.material = shared(m.userData.kind = materialKind((m.material as Material).name));
      });
      ready.set(name, gltf.scene);
      return gltf.scene;
    });
    pending.set(name, p);
  }
  return p;
}

/** Load many models (default: all) for the loading screen; onProgress(done, total) after each. */
export async function preload(names: readonly ModelName[] = MODELS, onProgress?: (done: number, total: number) => void): Promise<void> {
  let done = 0;
  onProgress?.(0, names.length);
  await Promise.all(names.map((n) => load(n).then(() => onProgress?.(++done, names.length))));
}

/** The cached source scene of a loaded model (read-only), or undefined while it loads. */
export const peek = (name: ModelName): Object3D | undefined => ready.get(name);

/** A new copy that shares geometry and materials with the cached model. Preload it first. */
export function instance(name: ModelName): Object3D {
  const src = ready.get(name);
  if (!src) throw new Error(`model "${name}" is not loaded yet: preload it first`);
  return src.clone(true);
}

/** Float copy of the first n components of a (possibly quantized, normalized) attribute. */
function floats(a: BufferAttribute, n: number): BufferAttribute {
  const out = new Float32Array(a.count * n), get = [a.getX, a.getY, a.getZ];
  for (let i = 0; i < a.count; i++) for (let j = 0; j < n; j++) out[i * n + j] = get[j].call(a, i);
  return new BufferAttribute(out, n);
}

/** Nodes that code animates (a safe's door and dial, drawers): flat() leaves them out, movers() clones them. */
export const MOVING = /^(door|dial|drawer)/;
const moving = (o: Object3D | null): boolean => !!o && (MOVING.test(o.name) || moving(o.parent));

/** Fresh copies of a loaded model's moving nodes (local transforms relative to the model origin). */
export const movers = (name: ModelName): Object3D[] => (ready.get(name)?.children ?? []).filter((c) => MOVING.test(c.name)).map((c) => c.clone(true));

/** Position of a named empty in a loaded model (e.g. "top": the height a furniture kind's h means). */
export const anchor = (name: ModelName, node: string) => ready.get(name)?.getObjectByName(node)?.position;

const flats = new Map<ModelName, Partial<Record<MaterialKind, BufferGeometry>>>();
/** A loaded model flattened to one non-indexed geometry per material kind in model space (float position, normal and
 *  3-component colour, like the town's merged parts): for merging into static batches or instancing many copies.
 *  Undefined until the model has loaded. Cached: treat the geometries as read-only. */
export function flat(name: ModelName): Partial<Record<MaterialKind, BufferGeometry>> | undefined {
  const done = flats.get(name);
  if (done) return done;
  const src = ready.get(name);
  if (!src) return undefined;
  src.updateMatrixWorld(true);
  const by: Partial<Record<MaterialKind, BufferGeometry[]>> = {};
  src.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || moving(m)) return;
    const g = new BufferGeometry(), a = m.geometry.attributes;
    for (const [k, n] of [["position", 3], ["normal", 3], ["color", 3]] as const) g.setAttribute(k, floats(a[k] as BufferAttribute, n));
    if (m.geometry.index) g.setIndex(m.geometry.index);
    const flatG = g.index ? g.toNonIndexed() : g;
    flatG.applyMatrix4(m.matrixWorld);
    (by[m.userData.kind as MaterialKind] ??= []).push(flatG);
  });
  const out: Partial<Record<MaterialKind, BufferGeometry>> = {};
  for (const k of Object.keys(by) as MaterialKind[]) out[k] = mergeGeometries(by[k]!)!;
  flats.set(name, out);
  return out;
}
