// Blender-made models (assets-src/, docs/spec/assets.md): load GLBs, swap their materials for the shared
// toon / glow / glass materials (colour comes from the COLOR_0 vertex colours), cache, clone.
import type { Material, Mesh, Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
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
] as const;
export type ModelName = (typeof MODELS)[number];
export type MaterialKind = "toon" | "glow" | "glass";

/** GLB material name -> shared material kind (Blender may suffix ".001"); anything else is toon. */
export function materialKind(name: string): MaterialKind {
  const base = name.toLowerCase().split(".")[0];
  return base === "glow" || base === "glass" ? base : "toon";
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
        if (m.isMesh) m.material = shared(materialKind((m.material as Material).name));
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
