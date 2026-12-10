// Everyone's driver (VEH3): hands on the wheel, the wheel turning with the steering, the body leaning out of a turn.
// One helper for every driver's seat: networked cars (vehicles/manager.ts places a wheel per car model) and the
// Rover's cab (RV3: rv.glb has its own steering_wheel node, turn it with turnWheel).
import { BoxGeometry, Mesh, TorusGeometry, type Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Avatar } from "../avatar/avatar";
import { toon } from "../world/materials";

/** Where a seated driver's mitts meet (m, avatar root space at scale 1, +z ahead): the steering wheel's centre. */
export const DRIVER_HANDS = { y: 0.78, z: 0.42 };
/** Wheel turn at full lock (rad): about two thirds of a turn each way, readable from outside the car. */
export const WHEEL_LOCK = 2.2;
/** The wheel leans back towards the driver this much (rad). */
const WHEEL_TILT = -0.45;

/** steer: -1..1, + = right (CarSim.steerAngle over its speed-dependent maximum). lean: rad, + = towards the avatar's
 *  left (+X), the way Avatar.setLean counts; drivers lean out of a turn. Call every frame while seated. */
export function driverPose(avatar: Avatar, steer: number, lean: number): void {
  avatar.setSteer?.(steer);
  avatar.setLean?.(lean);
}

/** Turn a wheel made by makeSteeringWheel() (or a GLB steering_wheel node built facing +Z the same way). */
export function turnWheel(wheel: Object3D, steer: number): void {
  wheel.rotation.z = -Math.max(-1, Math.min(1, steer)) * WHEEL_LOCK; // +z faces forward: clockwise as the driver sees it
}

let geo: TorusGeometry | null = null, mat: ReturnType<typeof toon> | null = null, wheelGeo: ReturnType<typeof mergeGeometries> | null = null;
/** A small dark wheel (rim + spoke), shared geometry and material: one draw call, only shown while someone drives. */
export function makeSteeringWheel(): Mesh {
  geo ??= new TorusGeometry(0.16, 0.026, 5, 14);
  wheelGeo ??= mergeGeometries([geo, new BoxGeometry(0.3, 0.035, 0.02)]);
  mat ??= toon(0x2a2838);
  const m = new Mesh(wheelGeo, mat);
  m.name = "steering_wheel";
  m.rotation.order = "XYZ"; // spin about its own axis (z), then the rake (x)
  m.rotation.x = WHEEL_TILT;
  return m;
}
