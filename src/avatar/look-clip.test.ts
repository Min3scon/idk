// Zero clipping between the face and anything worn on the head, checked on the exported GLBs (ticket A2):
// for every body x eyes x mouth x hat x hair, no hat or hair vertex enters the face plate box (the `face` empty
// in character/body.glb) and every eye / mouth vertex stays inside it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BODIES, EYES, HAIRS, MOUTHS } from "../../shared/look";
import { HATS } from "../../shared/cosmetics";
import { shapePivot } from "./look-parts";

const DIR = fileURLToPath(new URL("../../public/models/", import.meta.url));
type V3 = [number, number, number];
interface Node { name: string; mesh?: number; translation?: V3; scale?: V3; rotation?: number[] }

/** Mesh vertices per node name (model root space) and the plain nodes of a quantized GLB. */
function readGlb(name: string): { verts: Map<string, V3[]>; nodes: Node[] } {
  const glb = readFileSync(`${DIR}${name}.glb`);
  const jl = glb.readUInt32LE(12);
  const j = JSON.parse(glb.toString("utf8", 20, 20 + jl));
  const bin = 20 + jl + 8;
  const verts = new Map<string, V3[]>();
  for (const n of j.nodes as Node[]) {
    if (n.mesh === undefined) continue;
    assert.ok(!n.rotation || Math.abs(n.rotation[3] - 1) < 1e-6, `${name}/${n.name} is rotated`);
    const t = n.translation ?? [0, 0, 0], s = n.scale ?? [1, 1, 1];
    const out = verts.get(n.name) ?? [];
    for (const p of j.meshes[n.mesh].primitives) {
      const acc = j.accessors[p.attributes.POSITION];
      const view = j.bufferViews[acc.bufferView];
      assert.equal(acc.componentType, 5122, "positions are quantized int16");
      const stride = view.byteStride ?? 6;
      for (let i = 0; i < acc.count; i++) {
        const o = bin + view.byteOffset + (acc.byteOffset ?? 0) + i * stride;
        out.push([0, 1, 2].map((k) => t[k] + s[k] * glb.readInt16LE(o + 2 * k)) as V3);
      }
    }
    verts.set(n.name, out);
  }
  return { verts, nodes: j.nodes };
}

const body = readGlb("character/body");
const face = body.nodes.find((n) => n.name === "face")!;
const [fx, fy, fz] = face.translation!;
const [hw, hh] = face.scale!.map(Math.abs);
const eyes = readGlb("character/eyes").verts;
const mouths = readGlb("character/mouths").verts;
const hats = new Map(HATS.filter((h) => h.id !== "none").map((h) => [h.id, readGlb(`hat/${h.id}`).verts.get("head")!]));
const hair = new Map<string, Map<string, V3[]>>(HAIRS.filter((h) => h !== "bald").map((h) => [h, readGlb(`hair/${h}`).verts]));

/** Inside the plate box: within its width and height, and anywhere in front of its back face. */
const inPlate = ([x, y, z]: V3, lift: number) => Math.abs(x - fx) < hw && Math.abs(y - lift - fy) < hh && z > fz - 0.12;

test("the body exports a face plate box in front of the head", () => {
  assert.ok(hw > 0.1 && hh > 0.1 && fy > 0.8, JSON.stringify(face));
});

test("eyes and mouths sit inside the face plate", () => {
  for (const [name, vs] of [...eyes, ...mouths]) {
    assert.ok(vs.every((v) => inPlate(v, 0)), `${name} leaves the face plate`);
  }
});

test("no hat or hair touches the face plate, on any body, eyes, mouth, hat and hairstyle", () => {
  let combos = 0;
  for (const shape of BODIES) {
    const lift = shapePivot("head", shape)[1] - shapePivot("head", "bean")[1]; // the whole head rides up or down
    const up = (vs: V3[]) => vs.map(([x, y, z]) => [x, y + lift, z] as V3);
    for (const e of EYES) for (const m of MOUTHS) {
      const fac = up([...eyes.get(`eyes_${e}`)!, ...mouths.get(`mouth_${m}`)!]);
      assert.ok(fac.every((v) => inPlate(v, lift)), `${shape} ${e} ${m}`);
      for (const hat of ["none", ...hats.keys()]) for (const h of HAIRS) {
        const parts = up([...(hats.get(hat as never) ?? []), ...(hair.get(h)?.get("head") ?? []),
          ...(hat === "none" || hat === "visor" ? hair.get(h)?.get("head_top") ?? [] : [])]);
        const clip = parts.find((v) => inPlate(v, lift));
        assert.equal(clip, undefined, `${shape} body, ${hat} hat, ${h} hair reaches into the face at ${clip}`);
        combos++;
      }
    }
  }
  assert.equal(combos, BODIES.length * EYES.length * MOUTHS.length * 8 * HAIRS.length);
});
