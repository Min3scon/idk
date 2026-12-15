// Third-person chase camera for driving: sits behind and above the car, lags a little on turns,
// pulls back and widens the FOV with speed. mouseYaw (rad) orbits around the car (look around).
import type { PerspectiveCamera } from "three";
import { groundY } from "../../shared/terrain";

interface ChaseState { yaw: number; dist: number; fov: number; baseFov: number; x: number; y: number; z: number; init: boolean }
const states = new WeakMap<PerspectiveCamera, ChaseState>();

export interface ChaseTarget { x: number; z: number; ry: number; speed: number }

/** Size of the car (its length in m): bigger cars get a farther camera. Optional. */
export function chaseCamera(camera: PerspectiveCamera, target: ChaseTarget, dt: number, mouseYaw = 0, carLength = 4.3): void {
  let s = states.get(camera);
  if (!s) {
    s = { yaw: target.ry, dist: 0, fov: camera.fov, baseFov: camera.fov, x: 0, y: 0, z: 0, init: false };
    states.set(camera, s);
  }
  const speed = Math.abs(target.speed);
  // reversing fast: don't swing round, keep looking forward
  const wantYaw = target.ry + mouseYaw;
  let dy = wantYaw - s.yaw;
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  const k = (rate: number) => 1 - Math.exp(-rate * dt);
  s.yaw += dy * k(mouseYaw !== 0 ? 10 : 3.2 + speed * 0.08);

  const size = Math.max(0.7, carLength / 4.3);
  const wantDist = (5.2 + Math.min(speed, 32) * 0.13) * size + 1;
  s.dist += (wantDist - s.dist) * k(3);
  const gy = groundY(target.x, target.z), height = gy + 2.3 * size + 0.6 + Math.min(speed, 32) * 0.03;
  const fx = Math.sin(s.yaw), fz = Math.cos(s.yaw);
  const cx = target.x - fx * s.dist, cz = target.z - fz * s.dist;

  if (!s.init) { s.x = cx; s.y = height; s.z = cz; s.dist = wantDist; s.init = true; }
  // follow position firmly (no rubber-band at high speed), smooth only the height
  const kp = k(14);
  s.x += (cx - s.x) * kp; s.z += (cz - s.z) * kp; s.y += (height - s.y) * k(4);
  camera.position.set(s.x, Math.max(s.y, groundY(s.x, s.z) + 1), s.z); // over a crest: never under the hill
  // look a bit ahead of the car so you see where you're going
  // (looking round with the mouse, e.g. a tank's gunner: look where the camera points, further out)
  const lead = mouseYaw !== 0 ? 12 : 2 + Math.min(speed, 30) * 0.12, ly = mouseYaw !== 0 ? s.yaw : target.ry;
  camera.lookAt(target.x + Math.sin(ly) * lead, gy + 1.1 * size, target.z + Math.cos(ly) * lead);

  const wantFov = s.baseFov + Math.min(speed, 30) * 0.4;
  if (Math.abs(wantFov - camera.fov) > 0.01) {
    camera.fov += (wantFov - camera.fov) * k(3);
    camera.updateProjectionMatrix();
  }
}

/** Call when leaving the car so the next drive starts fresh and the FOV goes back to normal. */
export function resetChaseCamera(camera: PerspectiveCamera): void {
  const s = states.get(camera);
  if (!s) return;
  if (camera.fov !== s.baseFov) { camera.fov = s.baseFov; camera.updateProjectionMatrix(); }
  states.delete(camera);
}
