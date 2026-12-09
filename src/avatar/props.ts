// Low-poly held props, built from merged primitives in the avatar's toon style.
// Hand frame: origin at the mitten centre, -Y runs along the arm (so guns point where the arm
// points), +Z is the thumb side. One mesh per prop, one draw call per colour, cached per quality.
import { BoxGeometry, ConeGeometry, CylinderGeometry, SphereGeometry, TorusGeometry, type BufferGeometry, type MeshToonMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { mat, merge, seg, type Quality } from "./toon";

export const HELD_ITEMS = ["bat", "knife", "pistol", "smg", "shotgun", "rifle", "launcher", "phone", "cashBag", "drink"] as const;
export type HeldItem = (typeof HELD_ITEMS)[number];

type Part = [BufferGeometry, string];
const at = (g: BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => at(new BoxGeometry(w, h, d), x, y, z);
const cyl = (r0: number, r1: number, h: number, n: number, x: number, y: number, z: number) => at(new CylinderGeometry(r0, r1, h, n), x, y, z);

const DARK = "#2b2d33", BLACK = "#1e1f24", WOOD = "#8a5a2b";

function parts(item: HeldItem, s: number): Part[] {
  const n = seg(10, s);
  switch (item) {
    case "bat": {
      const p: Part[] = [
        [cyl(0.022, 0.022, 0.22, n, 0, 0.03, 0), "#2a1d18"],
        [at(new SphereGeometry(0.035, n, seg(6, s)), 0, -0.08, 0), "#2a1d18"],
        [cyl(0.068, 0.028, 0.5, n, 0, 0.39, 0), "#d9a066"],
        [at(new SphereGeometry(0.068, n, seg(6, s)), 0, 0.64, 0), "#d9a066"],
      ];
      for (const [g] of p) g.rotateX(Math.PI / 2 - 0.3); // pokes forward and a bit up
      return p;
    }
    case "knife": {
      const tip = new ConeGeometry(0.03, 0.07, 4).rotateX(Math.PI / 2);
      return [
        [box(0.035, 0.05, 0.11, 0, 0, 0.02), "#4a2c1d"],
        [box(0.045, 0.1, 0.018, 0, 0, 0.08), "#d8dde6"],
        [box(0.014, 0.06, 0.2, 0, 0, 0.19), "#d8dde6"],
        [at(tip, 0, 0, 0.32), "#d8dde6"],
      ];
    }
    case "pistol":
      return [
        [box(0.06, 0.27, 0.085, 0, -0.1, 0.045), DARK],
        [cyl(0.024, 0.024, 0.05, n, 0, -0.25, 0.055), "#ff8a2a"],
        [box(0.05, 0.08, 0.13, 0, 0, -0.05).rotateX(0.2), WOOD],
      ];
    case "smg":
      return [
        [box(0.07, 0.3, 0.1, 0, -0.1, 0.04), DARK],
        [cyl(0.02, 0.02, 0.1, n, 0, -0.3, 0.05), DARK],
        [box(0.04, 0.05, 0.19, 0, -0.15, -0.1), "#555a66"],
        [box(0.05, 0.07, 0.11, 0, 0.01, -0.05), "#555a66"],
        [box(0.03, 0.17, 0.05, 0, 0.13, 0.02), "#555a66"],
      ];
    case "shotgun":
      return [
        [cyl(0.032, 0.032, 0.62, n, 0, -0.27, 0.07), DARK],
        [cyl(0.024, 0.024, 0.45, n, 0, -0.22, 0.01), DARK],
        [box(0.075, 0.15, 0.075, 0, -0.3, 0.01), WOOD],
        [box(0.07, 0.16, 0.1, 0, 0.0, 0.04), DARK],
        [box(0.06, 0.26, 0.1, 0, 0.2, 0).rotateX(-0.15), WOOD],
      ];
    case "rifle":
      return [
        [box(0.07, 0.34, 0.11, 0, -0.06, 0.05), "#4b5a34"],
        [box(0.05, 0.22, 0.1, 0, 0.21, 0.03), "#4b5a34"],
        [cyl(0.018, 0.018, 0.3, n, 0, -0.37, 0.07), BLACK],
        [box(0.045, 0.07, 0.17, 0, -0.12, -0.08).rotateX(-0.2), BLACK],
        [box(0.045, 0.06, 0.1, 0, 0.04, -0.04), BLACK],
        [cyl(0.028, 0.028, 0.15, n, 0, -0.06, 0.14), BLACK],
      ];
    case "launcher":
      return [
        [cyl(0.085, 0.085, 0.78, n, 0, -0.12, 0.09), "#4f6b3a"],
        [at(new ConeGeometry(0.1, 0.2, n).rotateZ(Math.PI), 0, -0.6, 0.09), "#e8283c"],
        [box(0.04, 0.06, 0.1, 0, 0, -0.01), BLACK],
      ];
    case "phone":
      return [
        [box(0.09, 0.15, 0.02, 0, -0.04, 0.1), "#1b1b22"],
        [box(0.075, 0.125, 0.004, 0, -0.04, 0.112), "#5ad1ff"],
      ];
    case "cashBag":
      return [
        [at(new SphereGeometry(0.17, seg(14, s), seg(10, s)).scale(1, 1.1, 0.9), 0, -0.26, 0), "#b8925a"],
        [cyl(0.05, 0.09, 0.08, n, 0, -0.09, 0), "#b8925a"],
        [at(new TorusGeometry(0.055, 0.016, seg(6, s), n).rotateX(Math.PI / 2), 0, -0.065, 0), "#5a3a1e"],
        [at(new CylinderGeometry(0.075, 0.075, 0.012, n).rotateX(Math.PI / 2), 0, -0.27, 0.155), "#3cc46b"],
      ];
    case "drink":
      return [
        [cyl(0.068, 0.046, 0.16, n, 0, 0.03, 0.11), "#e8283c"],
        [cyl(0.062, 0.062, 0.01, n, 0, 0.105, 0.11), "#6b3a1e"],
        [cyl(0.009, 0.009, 0.17, 5, 0.02, 0.16, 0.11), "#ffffff"],
      ];
  }
}

const cache = new Map<string, { g: BufferGeometry; mats: MeshToonMaterial[] }>();
/** Geometry (one group per colour) + matching material array for a held item, shared by all avatars. */
export function HELD_PARTS(item: HeldItem, q: Quality) {
  const key = item + q;
  let c = cache.get(key);
  if (!c) {
    const ps = parts(item, q === "high" ? 1 : 0.6);
    const colors = [...new Set(ps.map((p) => p[1]))];
    const groups = colors.map((col) => merge(ps.filter((p) => p[1] === col).map((p) => (p[0].index ? p[0].toNonIndexed() : p[0]))));
    const g = mergeGeometries(groups, true);
    if (!g) throw new Error("prop merge failed: " + item);
    for (const x of groups) x.dispose();
    c = { g, mats: colors.map((col) => mat(col)) };
    cache.set(key, c);
  }
  return c;
}
