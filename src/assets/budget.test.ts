// Web budget gate for Blender models (docs/spec/assets.md): every GLB in public/models must be within its
// category's triangle budget and under 200 KB, and listed in MODELS. Reads the GLB JSON chunk only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MODELS } from "./models";

const DIR = fileURLToPath(new URL("../../public/models/", import.meta.url));
const MAX_BYTES = 200 * 1024;
/** Exceptions: the Rover's room is 18 furniture nodes at ~10k tris (16 B per quantized vertex can't fit 200 KB);
 *  it loads only when someone steps inside. */
const MAX_BYTES_FOR: Record<string, number> = { "rv/rv_interior": 256 * 1024 };
/** Triangles per model, by "<category>" or an exact "<category>/<name>" (which wins). */
const BUDGET: Record<string, number> = {
  handheld: 800, car: 4500, character: 3000, clothing: 900, hat: 600, hair: 600, prop: 600, furniture: 1000, building: 1000,
  "rv/rv": 8000, "rv/rv_interior": 10000,
  // landmarks (a handful each, with far LODs) and the one-off townlife gag carts; the traffic light is one per light junction
  "prop/crane": 2400, "prop/watertower": 1900, "prop/bandstand": 1700, "prop/billboard": 1100, "prop/container": 900,
  "prop/valet": 760, "prop/phonebox": 1400, "prop/trafficlight": 1150, "prop/hotdog": 1500, "prop/payphone": 900,
  "prop/busstop": 1200, "prop/fortune": 1600, "prop/wishfountain": 1800, "prop/gagatm": 900, "prop/busker": 2600,
  "prop/soapbox": 1300, "prop/watchtable": 1600, "prop/heli": 1600,
};

interface Gltf {
  nodes?: { mesh?: number }[];
  meshes: { primitives: { mode?: number; indices?: number; attributes: Record<string, number> }[] }[];
  accessors: { count: number }[];
}

/** Triangles drawn by a GLB: every mesh node's triangle primitives (indexed or not). */
export function glbTriangles(glb: Buffer): number {
  assert.equal(glb.readUInt32LE(0), 0x46546c67, "not a GLB");
  const json = JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12))) as Gltf;
  let tris = 0;
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    for (const p of json.meshes[node.mesh].primitives) {
      if ((p.mode ?? 4) !== 4) continue;
      tris += json.accessors[p.indices ?? p.attributes.POSITION].count / 3;
    }
  }
  return tris;
}

const files = readdirSync(DIR).flatMap((cat) =>
  statSync(DIR + cat).isDirectory()
    ? readdirSync(DIR + cat).filter((f) => f.endsWith(".glb")).map((f) => `${cat}/${f.slice(0, -4)}`)
    : []);

test("MODELS lists exactly the GLBs in public/models", () => {
  assert.deepEqual([...files].sort(), [...MODELS].sort());
});

for (const name of files) {
  test(`${name}: within triangle budget and 200 KB`, () => {
    const budget = BUDGET[name] ?? (name.endsWith("_lod") ? 1000 : BUDGET[name.split("/")[0]]); // far LODs: ~600 tris
    assert.ok(budget, `no triangle budget for ${name}: add its category to BUDGET`);
    const glb = readFileSync(`${DIR}${name}.glb`);
    const tris = glbTriangles(glb);
    assert.ok(tris > 0 && tris <= budget, `${name}: ${tris} triangles, budget ${budget}`);
    const max = MAX_BYTES_FOR[name] ?? MAX_BYTES;
    assert.ok(glb.length <= max, `${name}: ${(glb.length / 1024).toFixed(1)} KB > ${max / 1024} KB`);
  });
}
