// The casino's inside layer: only the casino set's own meshes may go on it, never a pool or a mover that sits
// inside the floor box at tag time and is later used outdoors (it would vanish outside).
import { test } from "node:test";
import assert from "node:assert/strict";
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Scene, Vector3 } from "three";
import { CASINO_DOOR } from "../../shared/town";
import { HIDDEN_LAYER, INSIDE_LAYER, cullThroughDoor, seenInside, tagInterior } from "./inside-layer";

const box = () => new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
const onInside = (m: Mesh) => m.layers.isEnabled(INSIDE_LAYER) && !m.layers.isEnabled(0);

test("tagInterior: casino set meshes inside the floor go on the inside layer; pools and movers never do", () => {
  const scene = new Scene();
  const casino = new Group(); casino.name = "casino";
  const table = box(); table.position.set(5, 0.5, 0);
  const arch = box(); arch.position.set(0, 2, 40); // outside the floor: seen from the street
  const wall = box(); wall.scale.set(1, 6, 48); wall.position.set(32.5, 3, -2); // the room's side wall: past the floor, inside the shell
  const arena = box(); arena.scale.set(30, 1, 30); arena.position.set(55, 0, 0); // the challenge arena next door
  casino.add(table, arch, wall, arena);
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
  assert.ok(onInside(wall), "the room's wall (inside the shell)");
  assert.ok(!onInside(arena), "the arena outside the shell");
  for (const [m, what] of [[parked, "parked pool mesh"], [particles, "particles"], [prop, "props"], [loose, "loose mesh"]] as const)
    assert.ok((m as Mesh).layers.isEnabled(0), what + " stays on layer 0");
});

test("cullThroughDoor: from the street only what the door frames is drawn; the rest comes back when the door view ends", () => {
  const scene = new Scene();
  const casino = new Group(); casino.name = "casino";
  const ahead = box(); ahead.position.set(CASINO_DOOR.x, 1, CASINO_DOOR.z - 10); // straight through the door
  const aside = box(); aside.position.set(-25, 1, CASINO_DOOR.z - 4); // behind the facade, far to the side
  const props = new Group(); props.name = "props";
  const statik = box(); statik.name = "props-static"; statik.position.set(25, 1, 0); // static merged props in the room
  props.add(statik);
  casino.add(ahead, aside);
  scene.add(casino, props);
  tagInterior(scene);
  assert.ok(onInside(statik), "a static merged mesh inside the shell is tagged too");

  const eye = new Vector3(CASINO_DOOR.x, 1.8, CASINO_DOOR.z + 20);
  cullThroughDoor(eye);
  assert.ok(ahead.layers.isEnabled(INSIDE_LAYER), "seen through the door");
  assert.ok(aside.layers.isEnabled(HIDDEN_LAYER) && !aside.layers.isEnabled(INSIDE_LAYER), "hidden behind the facade");
  assert.ok(seenInside(true, CASINO_DOOR.x, 0, CASINO_DOOR.z - 8) && !seenInside(true, -25, 0, CASINO_DOOR.z - 4));
  assert.ok(!seenInside(false, CASINO_DOOR.x, 0, CASINO_DOOR.z - 8), "nothing inside when the camera can't see in");
  cullThroughDoor(null);
  assert.ok(aside.layers.isEnabled(INSIDE_LAYER) && seenInside(true, -25, 0, CASINO_DOOR.z - 4), "back when the door view ends");
});
