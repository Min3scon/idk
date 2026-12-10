// The casino's inside layer: only the casino set's own meshes may go on it, never a pool or a mover that sits
// inside the floor box at tag time and is later used outdoors (it would vanish outside).
import { test } from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Scene } from "three";
import { INSIDE_LAYER, tagInterior } from "./inside-layer";

const box = () => new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
const onInside = (m: Mesh) => m.layers.isEnabled(INSIDE_LAYER) && !m.layers.isEnabled(0);

test("tagInterior: casino set meshes inside the floor go on the inside layer; pools and movers never do", () => {
  const scene = new Scene();
  const casino = new Group(); casino.name = "casino";
  const table = box(); table.position.set(5, 0.5, 0);
  const arch = box(); arch.position.set(0, 2, 40); // outside the floor: seen from the street
  casino.add(table, arch);
  const machines = new Group(); machines.name = "machines3d";
  const reels = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 4); reels.frustumCulled = false;
  machines.add(reels);
  // Unnamed modules with pooled meshes parked at the origin (inside the floor box): effects, cars, held items, pickups.
  const pool = new Group();
  const parked = box();
  const particles = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 8);
  pool.add(parked, particles);
  const named = new Group(); named.name = "props"; const prop = box(); named.add(prop);
  const loose = box(); // a mesh added straight to the scene
  scene.add(casino, machines, pool, named, loose);

  tagInterior(scene);

  assert.ok(onInside(table), "casino table");
  assert.ok(onInside(reels as unknown as Mesh), "machine reels");
  assert.ok(!onInside(arch), "casino arch outside the floor");
  for (const [m, what] of [[parked, "parked pool mesh"], [particles, "particles"], [prop, "props"], [loose, "loose mesh"]] as const)
    assert.ok((m as Mesh).layers.isEnabled(0), what + " stays on layer 0");
});
