// Props an action puts in the right hand (crowbar, burger, stirring spoon, a wad of cash) plus every held item.
// Same hand frame and toon style as props.ts: origin at the mitten centre, -Y along the arm, +Z the thumb side.
import { BoxGeometry, CylinderGeometry, SphereGeometry, type BufferGeometry, type MeshToonMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { HELD_ITEMS, HELD_PARTS, type HeldItem } from "./props";
import { mat, merge, seg, type Quality } from "./toon";
import type { ActProp } from "./actions";

type Part = [BufferGeometry, string];
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (r: number, h: number, n: number, x: number, y: number, z: number) => new CylinderGeometry(r, r, h, n).translate(x, y, z);

function parts(p: Exclude<ActProp, HeldItem>, s: number): Part[] {
  const n = seg(8, s);
  switch (p) {
    case "crowbar": {
      const ps: Part[] = [[cyl(0.02, 0.66, n, 0, 0.24, 0), "#c8302a"], [box(0.04, 0.04, 0.13, 0, 0.56, 0.05).rotateX(0.3), "#2b2d33"], [box(0.03, 0.09, 0.03, 0, -0.1, 0.02), "#2b2d33"]];
      for (const [g] of ps) g.rotateX(Math.PI / 2 - 0.3); // pokes forward like the bat
      return ps;
    }
    case "burger":
      return [
        [cyl(0.085, 0.045, n, 0, 0.0, 0.13).scale(1, 1, 1), "#d9a066"],
        [cyl(0.09, 0.025, n, 0, -0.035, 0.13), "#5a3a1e"],
        [cyl(0.092, 0.01, n, 0, -0.052, 0.13), "#7ac943"],
        [cyl(0.085, 0.03, n, 0, -0.075, 0.13), "#d9a066"],
      ];
    case "spoon":
      return [[cyl(0.014, 0.42, 6, 0, -0.22, 0.04), "#8a5a2b"], [new SphereGeometry(0.045, n, seg(6, s)).scale(1, 0.5, 1.3).translate(0, -0.44, 0.04), "#8a5a2b"]];
    case "cash":
      return [[box(0.17, 0.035, 0.09, 0, -0.03, 0.09), "#3cc46b"], [box(0.03, 0.038, 0.094, 0, -0.03, 0.09), "#f2c230"]];
    case "potion": // P1's round bottle: purple brew, glass neck, cork
      return [[new SphereGeometry(0.075, n, seg(6, s)).translate(0, 0.0, 0.11), "#b04fe8"], [cyl(0.025, 0.07, n, 0, 0.1, 0.11), "#d8f0f0"], [cyl(0.03, 0.03, n, 0, 0.145, 0.11), "#8a5a2b"]];
  }
}

const cache = new Map<string, { g: BufferGeometry; mats: MeshToonMaterial[] }>();
const HELD = new Set<string>(HELD_ITEMS);
/** Geometry (one group per colour) + materials for an act prop, cached and shared by all avatars. */
export function ACT_PROP_PARTS(p: ActProp, q: Quality) {
  if (HELD.has(p)) return HELD_PARTS(p as HeldItem, q);
  const key = p + q;
  let c = cache.get(key);
  if (!c) {
    const ps = parts(p as Exclude<ActProp, HeldItem>, q === "high" ? 1 : 0.6);
    const colors = [...new Set(ps.map((x) => x[1]))];
    const groups = colors.map((col) => merge(ps.filter((x) => x[1] === col).map((x) => (x[0].index ? x[0].toNonIndexed() : x[0]))));
    const g = mergeGeometries(groups, true);
    if (!g) throw new Error("act prop merge failed: " + p);
    for (const x of groups) x.dispose();
    c = { g, mats: colors.map((col) => mat(col)) };
    cache.set(key, c);
  }
  return c;
}
