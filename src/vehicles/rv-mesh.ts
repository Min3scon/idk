// The Lucky Rover's CarMesh (05 mesh API) built from the Blender GLB rv/rv: wheel hub nodes spin and steer,
// light_* glow nodes switch, the side door swings on its front hinge (setDoor 0..1) and the awning rolls up
// while driving. Its inside is a separate room (src/game/systems/rover.ts), so rv_interior isn't drawn here.
import { Group, type Object3D } from "three";
import { load } from "../assets/models";
import { RV_FLOOR } from "../../shared/rv";
import type { CarLightState, CarMesh } from "./models";

export type RvMesh = CarMesh & { setDoor(open: number): void };

/** seat_driver, seat_1..3 from rv.glb, then two standing spots in the aisle (spawn_3, spawn_5). */
const SEATS = [
  { x: 0.55, y: 1.05, z: 2.75 }, { x: -0.55, y: 1.05, z: 2.75 }, { x: 0.8, y: 1.08, z: 1.72 }, { x: 0.8, y: 1.08, z: 0.38 },
  { x: -0.3, y: RV_FLOOR, z: 0.35 }, { x: -0.3, y: RV_FLOOR, z: -0.65 },
];
const DOOR_OPEN = 1.5; // rad, swung out past the awning post

export function createRvMesh(): RvMesh {
  const root = new Group();
  root.name = "lucky-rover";
  const bodyRoll = new Group();
  root.add(bodyRoll);
  const wheels: Object3D[] = [], frontWheels: Object3D[] = [];
  const lamps: Record<"head" | "brake" | "reverse", Object3D | null> = { head: null, brake: null, reverse: null };
  const lit: Required<Omit<CarLightState, "siren">> = { head: false, brake: false, reverse: false };
  let awning: Object3D | null = null, door: Object3D | null = null, wheel: Object3D | null = null, spin = 0, steer = 0, open = 0;

  const relight = () => { for (const k of ["head", "brake", "reverse"] as const) if (lamps[k]) lamps[k]!.visible = lit[k]; };
  const syncWheels = () => {
    for (const w of wheels) {
      w.rotation.x = spin;
      w.rotation.y = frontWheels.includes(w) ? -steer : 0;
    }
    if (wheel) wheel.rotation.z = steer * 6; // ~2 turns lock to lock (needs a steering_wheel node, ticket A1b)
  };

  void load("rv/rv").then((rv) => {
    for (const src of [...rv.clone(true).children]) {
      const name = src.name;
      if (name.startsWith("wheel_")) {
        src.rotation.order = "YXZ"; // steer about Y, then roll about the axle
        root.add(src);
        wheels.push(src);
        if (name.endsWith("fl") || name.endsWith("fr")) frontWheels.push(src);
        continue;
      }
      if (name.startsWith("seat_")) {
        // the model is the truth: the numbers above drifted when rv.glb was rebuilt (the driver ended up on the bumper)
        const i = name === "seat_driver" ? 0 : Number(name.slice(5));
        if (i >= 0 && i < 4) Object.assign(SEATS[i], { x: src.position.x, y: src.position.y, z: src.position.z });
        continue;
      }
      bodyRoll.add(src);
      if (name === "light_head") lamps.head = src;
      else if (name === "light_brake") lamps.brake = src;
      else if (name === "light_reverse") lamps.reverse = src;
      else if (name === "awning") awning = src;
      else if (name === "door") door = src;
      else if (name === "steering_wheel") wheel = src;
    }
    root.traverse((o) => { o.castShadow = true; });
    if (door) door.rotation.y = open * DOOR_OPEN;
    relight();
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
      if (awning) awning.visible = Math.abs(speed) < 0.5; // rolled up while driving
    },
    setSteer(a) { steer = a; syncWheels(); },
    setPlate() {},
    setDoor(k) {
      open = k;
      if (door) door.rotation.y = k * DOOR_OPEN; // hinge at the node origin (front edge), opens outwards (-x)
    },
    dispose() {},
  };
  root.userData.setDoor = mesh.setDoor; // the rover system reaches it through vehicles.carObject()
  return mesh;
}
