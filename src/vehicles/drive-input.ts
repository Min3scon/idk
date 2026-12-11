// Driving controls, read from the action map: move actions throttle / brake-reverse and steer,
// handbrake (Space), horn (H, once per press). The vehicles system calls readDrive() only while I'm driving.
import type { ActionMap } from "../input";
import type { CarInput } from "./physics";

export interface DriveInput extends CarInput {
  /** True once per horn press (edge), cleared by readDrive(). */
  honk: boolean;
}

let honkQueued = false;
/** Touch / gamepad hooks can write here (e.g. a phone joystick): merged with the keys. */
const external = { throttle: 0, steer: 0, brake: false };

const out: DriveInput = { throttle: 0, steer: 0, brake: false, honk: false };

/** Current driving input. Returns the same object every call (copy it if you keep it). */
export function readDrive(input: ActionMap): DriveInput {
  const fwd = input.down("moveForward") ? 1 : 0, back = input.down("moveBack") ? 1 : 0;
  const right = input.down("moveRight") ? 1 : 0, left = input.down("moveLeft") ? 1 : 0;
  out.throttle = clamp(fwd - back + external.throttle);
  out.steer = clamp(right - left + external.steer);
  out.brake = input.down("handbrake") || external.brake;
  if (stopping) { out.throttle = 0; out.brake = true; } // E/F at the Rover's wheel while moving: stop, then stand up
  out.honk = input.pressed("horn") || honkQueued;
  honkQueued = false;
  return out;
}

let stopping = false;
/** The Rover's wheel: brake to a stop whatever the keys say (on), or hand the keys back (off). */
export function brakeToStop(on: boolean): void { stopping = on; }

/** For on-screen controls (phone): set analogue values; reset to 0 on release. */
export function setExternalDrive(throttle: number, steer: number, brake: boolean): void {
  external.throttle = throttle; external.steer = steer; external.brake = brake;
}
/** For an on-screen honk button. */
export function queueHonk(): void { honkQueued = true; }

const clamp = (v: number) => Math.max(-1, Math.min(1, v));
