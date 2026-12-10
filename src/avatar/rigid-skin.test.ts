// rigidSkin (PF1): an avatar's parts merged into one geometry, each part bound wholly to its own bone, so the whole
// body is one draw call while every part still moves on its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BufferAttribute, BufferGeometry } from "three";
import { rigidSkin } from "./look-parts";

function part(verts: number, tris: number[]) {
  const g = new BufferGeometry();
  for (const a of ["position", "normal", "color"]) g.setAttribute(a, new BufferAttribute(new Float32Array(verts * 3).fill(verts), 3));
  g.setIndex(tris);
  return g;
}

test("each part's vertices follow only that part's bone", () => {
  const g = rigidSkin([part(3, [0, 1, 2]), part(0, []), part(4, [0, 1, 2, 0, 2, 3])]);
  assert.equal(g.attributes.position.count, 7);
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map((i) => si.getX(i)), [0, 0, 0, 2, 2, 2, 2]);
  for (let i = 0; i < 7; i++) assert.deepEqual([sw.getX(i), sw.getY(i), sw.getZ(i), sw.getW(i)], [1, 0, 0, 0]);
  assert.deepEqual([...g.index!.array], [0, 1, 2, 3, 4, 5, 3, 5, 6]);
});
