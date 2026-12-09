// The Lucky Rover's CarMesh (05 mesh API) built from the Blender GLBs rv/rv + rv/rv_interior (same origin):
// wheel hub nodes spin and steer, light_* glow nodes switch, and setInside() swaps the shell for the interior
// (rendered in place) while someone walks around inside. Geometry and materials are shared with the cache.
import { Group, type Object3D } from "three";
import { load } from "../assets/models";
import { RV_FLOOR } from "../../shared/rv";
import type { CarLightState, CarMesh } from "./models";

export type RvMesh = CarMesh & { setInside(on: boolean): void };

/** seat_driver, seat_1..3 from rv.glb, then two standing spots in the aisle (spawn_3, spawn_5). */
const SEATS = [
  { x: 0.55, y: 1.05, z: 2.75 }, { x: -0.55, y: 1.05, z: 2.75 }, { x: 0.8, y: 1.08, z: 1.72 }, { x: 0.8, y: 1.08, z: 0.38 },
  { x: -0.3, y: RV_FLOOR, z: 0.35 }, { x: -0.3, y: RV_FLOOR, z: -0.65 },
];

export function createRvMesh(): RvMesh {
  const root = new Group();
  root.name = "lucky-rover";
  const bodyRoll = new Group();
  root.add(bodyRoll);
  const wheels: Object3D[] = [], frontWheels: Object3D[] = [], shell: Object3D[] = [];
  const lamps: Record<"head" | "brake" | "reverse", Object3D | null> = { head: null, brake: null, reverse: null };
  const lit: Required<Omit<CarLightState, "siren">> = { head: false, brake: false, reverse: false };
  let interior: Object3D | null = null, awning: Object3D | null = null, inside = false, spin = 0, steer = 0;

  const relight = () => { for (const k of ["head", "brake", "reverse"] as const) if (lamps[k]) lamps[k]!.visible = lit[k]; };
  const syncWheels = () => {
    for (const w of wheels) {
      w.rotation.x = spin;
      w.rotation.y = frontWheels.includes(w) ? -steer : 0;
    }
  };
  const applyInside = () => {
    if (interior) interior.visible = inside;
    for (const o of shell) o.visible = !inside;
  };

  void Promise.all([load("rv/rv"), load("rv/rv_interior")]).then(([rv, inner]) => {
    for (const src of [...rv.clone(true).children]) {
      const name = src.name;
      if (name.startsWith("wheel_")) {
        src.rotation.order = "YXZ"; // steer about Y, then roll about the axle
        root.add(src);
        wheels.push(src);
        if (name.endsWith("fl") || name.endsWith("fr")) frontWheels.push(src);
        continue;
      }
      if (name.startsWith("seat_")) continue;
      bodyRoll.add(src);
      if (name === "light_head") lamps.head = src;
      else if (name === "light_brake") lamps.brake = src;
      else if (name === "light_reverse") lamps.reverse = src;
      else shell.push(src); // rv body, door, awning
      if (name === "awning") awning = src;
    }
    interior = inner.clone(true);
    for (const o of [...interior.children]) if (o.name.startsWith("spawn_")) interior.remove(o);
    bodyRoll.add(interior);
    root.traverse((o) => { o.castShadow = o !== interior; });
    relight();
    applyInside();
    syncWheels();
  });

  const mesh: RvMesh = {
    root, bodyRoll, wheels, frontWheels, wheelRadius: 0.45, seats: SEATS, windowCount: 0, plate: "LUCKY",
    syncWheels,
    setLights(on) {
      if (typeof on === "boolean") lit.head = on;
      else for (const k of ["head", "brake", "reverse"] as const) if (on[k] !== undefined) lit[k] = on[k]!;
      relight();
    },
    setDamage() {}, // shortcut: no dents/smoke on the Rover yet (car damage isn't synced either)
    setWindowBroken() {},
    setWheelSpin(speed, dt) {
      spin += (speed / 0.45) * dt;
      syncWheels();
      if (awning) awning.visible = !inside && Math.abs(speed) < 0.5; // rolled up while driving
    },
    setSteer(a) { steer = a; syncWheels(); },
    setPlate() {},
    setInside(on) {
      if (on === inside) return;
      inside = on;
      applyInside();
    },
    dispose() {},
  };
  root.userData.setInside = mesh.setInside; // the rover system reaches it through vehicles.carObject()
  return mesh;
}
