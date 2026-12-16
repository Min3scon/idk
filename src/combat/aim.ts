// Over-the-shoulder aim camera: holding aim pulls the camera in behind the right shoulder and levels it,
// with a recoil kick that settles. Called by the camera system after the normal placement.

import { Vector3, type PerspectiveCamera } from "three";

let t = 0;
let recoil = 0;
const pivot = new Vector3();
const pos = new Vector3();
const look = new Vector3();
const base = new Vector3();

/** Look elevation (radians, up positive) while aiming: the orbit pitch re-centred so the default looks level. */
export const aimElevation = (pitch: number) => 0.3 - pitch + recoil;

/** How far along the crosshair ray (camera c, unit direction d) the muzzle o sits. Aimed shots cast the ray from there:
 * a post, car or crewmate behind my shoulder is between the camera and me, not what I'm aiming at, and hitting it
 * sent every shot backwards and up at it (GitHub #40). */
export const muzzleDepth = (cx: number, cy: number, cz: number, dx: number, dy: number, dz: number, ox: number, oy: number, oz: number) =>
  Math.max(0, (ox - cx) * dx + (oy - cy) * dy + (oz - cz) * dz);

export function kick(a: number) {
  recoil = Math.min(0.3, recoil + a);
}

/** 0..1: how far into the aim pose the camera is. */
export const aimBlend = () => t;

export function applyAimCamera(camera: PerspectiveCamera, x: number, z: number, yaw: number, pitch: number, aiming: boolean, dt: number) {
  t += ((aiming ? 1 : 0) - t) * Math.min(1, dt * 14);
  recoil *= Math.exp(-dt * 7);
  if (t < 0.002) return;
  const e = aimElevation(pitch);
  const fx = -Math.sin(yaw) * Math.cos(e), fy = Math.sin(e), fz = -Math.cos(yaw) * Math.cos(e);
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  // over the right shoulder and a little above the head: the big avatar heads covered the lower-left quarter (Q6 R8)
  pivot.set(x + rx * 0.95, 1.9, z + rz * 0.95);
  pos.set(pivot.x - fx * 2, Math.max(0.3, pivot.y - fy * 2), pivot.z - fz * 2);
  camera.getWorldDirection(base).multiplyScalar(20).add(camera.position);
  look.set(pivot.x + fx * 20, pivot.y + fy * 20, pivot.z + fz * 20);
  camera.position.lerp(pos, t);
  camera.lookAt(base.lerp(look, t));
}
