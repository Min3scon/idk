// The Lucky Rover's CarMesh (05 mesh API) built from the Blender GLB rv/rv: wheel hub nodes spin and steer,
// light_* glow nodes switch, the side door swings on its front hinge (setDoor 0..1), the awning rolls out and in
// (setAwning 0..1, src/game/systems/rover.ts decides when) and the walk-in cabin (RV3): rv_interior drawn inside the
// body at scale 1, loaded the first time someone is inside (setInside).
import { Group, MeshBasicMaterial, type Mesh, type Object3D } from "three";
import { load } from "../assets/models";
import { DRIVER_HANDS, turnWheel } from "./driver-pose";
import { RV_FLOOR } from "../../shared/rv";
import type { CarLightState, CarMesh } from "./models";

export type RvMesh = CarMesh & { setDoor(open: number): void; setAwning(out: number): void; setInside(on: boolean): void };

/** seat_driver, seat_1..3 from rv.glb, then two standing spots in the aisle (spawn_3, spawn_5). */
const SEATS = [
  { x: 0.55, y: 1.05, z: 2.75 }, { x: -0.55, y: 1.05, z: 2.75 }, { x: 0.8, y: 1.08, z: 1.72 }, { x: 0.8, y: 1.08, z: 0.38 },
  { x: -0.3, y: RV_FLOOR, z: 0.35 }, { x: -0.3, y: RV_FLOOR, z: -0.65 },
];
/** seat_1: the front passenger seat (sit there to look out of the windscreen). */
export const RV_PASSENGER_SEAT = SEATS[1];
/** A seated rider's root in the cab (model y): low enough that the face shows under the over-cab nose from outside
 *  (vehicles/manager.ts ROOF.rv gives the driver the same height); the bunk inside is raised to clear the head. */
export const RV_SIT_Y = 0.45;
/** Both steering wheels (outside van, inside cab) sit where a driver at RV_SIT_Y holds them (driver-pose DRIVER_HANDS). */
const WHEEL_AT = { y: RV_SIT_Y + DRIVER_HANDS.y + 0.06, z: 2.75 + DRIVER_HANDS.z };
const DOOR_OPEN = 1.5; // rad, swung out past the awning post
/** The cabin's windows: you see the street through them (the van's own outside glass stays as it is). */
const cabinGlass = new MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.06, depthWrite: false });

export function createRvMesh(): RvMesh {
  const root = new Group();
  root.name = "lucky-rover";
  const bodyRoll = new Group();
  root.add(bodyRoll);
  const wheels: Object3D[] = [], frontWheels: Object3D[] = [];
  const lamps: Record<"head" | "brake" | "reverse", Object3D | null> = { head: null, brake: null, reverse: null };
  const lit: Required<Omit<CarLightState, "siren">> = { head: false, brake: false, reverse: false };
  let awning: Object3D | null = null, door: Object3D | null = null, wheel: Object3D | null = null, cabWheel: Object3D | null = null, spin = 0, steer = 0, open = 0, rolled = 1;
  let cabin: Object3D | null = null, cabinOn = false, cabinLoading = false;
  const glass: Object3D[] = [];
  root.userData.body = bodyRoll; // the cabin's frame: players inside and their camera ride on it (rover.ts)
  let awningX = 1; // the node's own scale (rv.glb nodes are in mm: 0.001)
  const roll = () => { if (awning) { awning.scale.x = awningX * Math.max(0.03, rolled); awning.visible = rolled > 0.02; } };

  const relight = () => { for (const k of ["head", "brake", "reverse"] as const) if (lamps[k]) lamps[k]!.visible = lit[k]; };
  const syncWheels = () => {
    for (const w of wheels) {
      w.rotation.x = spin;
      w.rotation.y = frontWheels.includes(w) ? -steer : 0;
    }
    const s = steer / 0.6; // CarSim's lock is about 0.6 rad
    if (wheel) turnWheel(wheel, s);
    if (cabWheel) turnWheel(cabWheel, s);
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
      src.traverse((o) => { if ((o as Mesh).isMesh && o.userData.kind === "glass") { o.userData.glass = (o as Mesh).material; glass.push(o); } });
      if (name === "light_head") lamps.head = src;
      else if (name === "light_brake") lamps.brake = src;
      else if (name === "light_reverse") lamps.reverse = src;
      else if (name === "awning") { awning = src; awningX = src.scale.x; }
      else if (name === "door") door = src;
      else if (name === "steering_wheel") { wheel = src; src.position.y = WHEEL_AT.y; src.position.z = WHEEL_AT.z; }
    }
    root.traverse((o) => { o.castShadow = true; });
    if (door) door.rotation.y = open * DOOR_OPEN;
    roll();
    relight();
    syncWheels();
  });

  const mesh: RvMesh = {
    root, bodyRoll, wheels, frontWheels, wheelRadius: 0.45, seats: SEATS, windowCount: 0, plate: "LUCKY", height: 3.3,
    syncWheels,
    setLights(on) {
      if (typeof on === "boolean") lit.head = on;
      else for (const k of ["head", "brake", "reverse"] as const) if (on[k] !== undefined) lit[k] = on[k]!;
      relight();
    },
    setDamage() {}, // its smoke comes from the vehicles manager's puffs (Z24)
    setDents() {}, // shortcut: no dents on the Rover's Blender body; add a crumple pass like models.ts if testers ask
    setWindowBroken() {},
    setWheelSpin(speed, dt) {
      spin += (speed / 0.45) * dt;
      syncWheels();
    },
    setSteer(a) { steer = a; syncWheels(); },
    setPlate() {},
    setTurret() {},
    setDoor(k) {
      open = k;
      if (door) door.rotation.y = k * DOOR_OPEN; // hinge at the node origin (front edge), opens outwards (-x)
    },
    setAwning(k) {
      rolled = k;
      roll();
    },
    setInside(on) {
      if (on !== cabinOn) for (const g of glass) (g as Mesh).material = on ? cabinGlass : g.userData.glass; // the van's own windscreen: clear from inside
      if (wheel) wheel.visible = !on || !cabin; // one wheel: the cab's own once it is loaded
      cabinOn = on;
      if (cabin) cabin.visible = on;
      if (!on || cabin || cabinLoading) return;
      cabinLoading = true;
      void load("rv/rv_interior").then((src) => {
        cabin = src.clone(true);
        for (const o of [...cabin.children]) if (o.name.startsWith("spawn_")) cabin.remove(o);
        const bunk = cabin.getObjectByName("bunk");
        // the over-cab bunk hangs at 1.89 m: squash it up (top stays at 2.61) so seated heads fit under it
        if (bunk) { bunk.scale.y *= 0.5; bunk.position.y += 2.61 * 0.5; }
        cabWheel = cabin.getObjectByName("steering_wheel") ?? null;
        if (cabWheel) { cabWheel.position.y = WHEEL_AT.y; cabWheel.position.z = WHEEL_AT.z - 0.05; }
        if (wheel) wheel.visible = !cabinOn;
        syncWheels();
        cabin.traverse((o) => {
          const m = o as Mesh;
          if (m.isMesh && m.userData.kind === "glass") m.material = cabinGlass;
        });
        cabin.visible = cabinOn;
        bodyRoll.add(cabin); // same origin and footprint as rv.glb: no offset, no scale
      });
    },
    dispose() {},
  };
  root.userData.setDoor = mesh.setDoor; // the rover system reaches these through vehicles.carObject()
  root.userData.setAwning = mesh.setAwning;
  root.userData.setInside = mesh.setInside;
  return mesh;
}
