// The Blender car GLBs (ticket A3) against ticket 05's procedural cars: every node the game drives is there, the seats
// and wheel hubs are where the sim expects them, and the body is the same size within 5%. Reads the GLB JSON only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Box3 } from "three";
import type { Mesh } from "three";
import { CARS } from "../../shared/cars";
import { createCarMesh } from "./models";

const DIR = fileURLToPath(new URL("../../public/models/car/", import.meta.url));

interface Node { name?: string; mesh?: number; translation?: number[]; scale?: number[] }
interface Gltf { nodes: Node[]; meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { min?: number[]; max?: number[] }[] }

function readGlb(name: string): Gltf {
  const glb = readFileSync(`${DIR}${name}.glb`);
  return JSON.parse(glb.toString("utf8", 20, 20 + glb.readUInt32LE(12))) as Gltf;
}

/** Node world box (nodes are flat: translation + uniform scale, no rotation). */
function nodeBox(g: Gltf, n: Node): Box3 {
  const t = n.translation ?? [0, 0, 0], s = n.scale?.[0] ?? 1, b = new Box3();
  for (const p of g.meshes[n.mesh!].primitives) {
    const a = g.accessors[p.attributes.POSITION];
    b.expandByPoint({ x: t[0] + s * a.min![0], y: t[1] + s * a.min![1], z: t[2] + s * a.min![2] } as never);
    b.expandByPoint({ x: t[0] + s * a.max![0], y: t[1] + s * a.max![1], z: t[2] + s * a.max![2] } as never);
  }
  return b;
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

for (const { model } of CARS.filter((c) => c.model !== "rv")) { // the Lucky Rover is rv/rv
  test(`car/${model}.glb has the nodes the game drives and fits ticket 05's car`, () => {
    const g = readGlb(model), names = new Set(g.nodes.map((n) => n.name));
    const need = ["body", "wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr", "light_head", "light_brake", "light_reverse", "seat_driver", "exhaust"];
    if (model !== "tank" && model !== "beachBuggy") need.push("door_l", "door_r", "window_0");
    if (model === "police" || model === "swat" || model === "ambulance") need.push("siren_r", "siren_b");
    for (const n of need) assert.ok(names.has(n), `${model}: missing node ${n}`);

    const ref = createCarMesh(model, "#ffffff"); // no GLB loader in node: this is the procedural car
    // seats: driver first, same spots
    const seats = g.nodes.filter((n) => /^seat_/.test(n.name ?? "")).sort((a, b) =>
      (a.name === "seat_driver" ? -1 : +a.name!.slice(5)) - (b.name === "seat_driver" ? -1 : +b.name!.slice(5)));
    assert.equal(seats.length, ref.seats.length, `${model}: seat count`);
    seats.forEach((s, i) => (["x", "y", "z"] as const).forEach((k, j) =>
      assert.ok(near(s.translation![j], ref.seats[i][k], 0.01), `${model}: ${s.name}.${k} ${s.translation![j]} vs ${ref.seats[i][k]}`)));
    // wheel hubs and radii
    const wheels = g.nodes.filter((n) => /^wheel_/.test(n.name ?? ""));
    assert.equal(wheels.length, ref.wheels.length, `${model}: wheel count`);
    for (const w of ref.wheels) {
      const hit = wheels.find((n) => near(n.translation![0], w.position.x, 0.02) && near(n.translation![2], w.position.z, 0.02));
      assert.ok(hit, `${model}: no wheel node at x ${w.position.x} z ${w.position.z}`);
      const b = nodeBox(g, hit);
      assert.ok(near((b.max.y - b.min.y) / 2, w.scale.y, w.scale.y * 0.05), `${model}: wheel radius ${(b.max.y - b.min.y) / 2} vs ${w.scale.y}`);
      assert.ok(near(hit.translation![1], w.position.y, 0.02), `${model}: hub height`);
    }
    // body size (everything but wheels, lamps and sirens) within 5%
    const box = new Box3();
    for (const n of g.nodes) if (n.mesh !== undefined && !/^(wheel|light|siren)_/.test(n.name ?? "")) box.union(nodeBox(g, n));
    const pb = new Box3().setFromBufferAttribute((ref.bodyRoll.children[0] as Mesh).geometry.getAttribute("position") as never);
    for (const [k, lo, hi] of [["width", box.max.x - box.min.x, pb.max.x - pb.min.x], ["length", box.max.z - box.min.z, pb.max.z - pb.min.z],
      ["height", box.max.y, pb.max.y]] as const) {
      assert.ok(near(lo, hi, hi * 0.05), `${model}: ${k} ${lo.toFixed(2)} vs ticket 05's ${hi.toFixed(2)}`);
    }
    ref.dispose();
  });
}
