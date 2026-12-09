// Shared toon materials and per-quality geometry caches for avatars and their props.
import { BufferGeometry, Color, DataTexture, DoubleSide, MeshToonMaterial, NearestFilter, RedFormat } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Quality = "low" | "high";

// ---------- shared caches ----------

let gradient: DataTexture | null = null;
function gradientMap(): DataTexture {
  if (!gradient) {
    gradient = new DataTexture(new Uint8Array([90, 175, 255]), 3, 1, RedFormat);
    gradient.minFilter = NearestFilter;
    gradient.magFilter = NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

const matCache = new Map<string, MeshToonMaterial>();
export function mat(color: string, doubleSide = false): MeshToonMaterial {
  const key = color + (doubleSide ? "|d" : "");
  let m = matCache.get(key);
  if (!m) {
    m = new MeshToonMaterial({ color: new Color(color), gradientMap: gradientMap() });
    if (doubleSide) m.side = DoubleSide;
    matCache.set(key, m);
  }
  return m;
}

const geoCache = new Map<string, BufferGeometry>();
export function geo(key: string, q: Quality, make: (s: number) => BufferGeometry): BufferGeometry {
  const k = key + q;
  let g = geoCache.get(k);
  if (!g) {
    g = make(q === "high" ? 1 : 0.6);
    geoCache.set(k, g);
  }
  return g;
}
export const seg = (n: number, s: number) => Math.max(5, Math.round(n * s));

/** Merge primitives (all indexed, same attributes). */
export function merge(parts: BufferGeometry[]): BufferGeometry {
  const fixed = parts.map((p) => (p.index ? p : p));
  const g = mergeGeometries(fixed, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error("merge failed");
  return g;
}
