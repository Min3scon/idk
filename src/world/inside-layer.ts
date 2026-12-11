// Casino interior culling (PF1): the shell is closed but for the door (town-exterior.ts walls it in out to CASINO_SHELL and
// roofs it), so from outside the room is only seen through the door. The casino set's meshes wholly inside the shell (Z13:
// the room's walls, floor and ceiling too, not only what stands on the floor) go on their own camera layer, which systems/world.ts draws
// while the camera is inside, near the shell, in the film, or has the door in view.

import { Box3, Frustum, Plane, Sphere, Vector3, type InstancedMesh, type Mesh, type Object3D, type Scene } from "three";
import { CASINO_DOOR, CASINO_SHELL } from "../../shared/town";

export const INSIDE_LAYER = 1;
/** A tagged mesh the camera can't see through the door this frame (no camera ever enables this layer). */
export const HIDDEN_LAYER = 2;
/** The casino set: the only top-level groups tagged (opt-in, so a pool or mover parked in the floor box at tag time
 *  can never be hidden outdoors). Everything in them stays on the casino floor. */
const CASINO_SET = new Set(["casino", "machines3d", "horse-track", "house-floor", "poker3d", "casino-bank"]);
/** Their unculled instanced parts (reels, levers, horses) never leave the floor either. */
const CASINO_ONLY = new Set(["machines3d", "horse-track"]);
const _box = new Box3();
/** Every tagged mesh with its world box (static: the casino set never moves). */
const tagged: { m: Mesh; box: Box3 }[] = [];

/** Once, at the first outdoor frame. Also tags static merged meshes ("*-static", e.g. props-static) wholly in the shell. */
export function tagInterior(scene: Scene) {
  const S = CASINO_SHELL, inShell = (b: Box3) => !b.isEmpty() && b.min.x > S.minX && b.max.x < S.maxX && b.min.z > S.minZ && b.max.z < S.maxZ;
  for (const top of scene.children) {
    const set = CASINO_SET.has(top.name);
    top.updateMatrixWorld(true);
    const pure = CASINO_ONLY.has(top.name);
    top.traverse((o: Object3D) => {
      const m = o as Mesh, im = o as InstancedMesh;
      if (!set && !(m.isMesh && !im.isInstancedMesh && m.name.endsWith("-static"))) return;
      if (!m.isMesh || !(m.frustumCulled || (pure && im.isInstancedMesh))) return; // other unculled meshes (particles) may be drawn anywhere
      if (im.isInstancedMesh) { if (!im.count) return; im.computeBoundingBox(); _box.copy(im.boundingBox!); }
      else { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); _box.copy(m.geometry.boundingBox!); }
      if (!inShell(_box.applyMatrix4(m.matrixWorld))) return;
      m.layers.set(INSIDE_LAYER);
      tagged.push({ m, box: _box.clone() });
    });
  }
}

// ---- portal culling (Z13): from outside, only what the door opening frames can be seen
const DOOR_H = 5, portal = new Frustum(), _a = new Vector3(), _b = new Vector3(), _in = new Vector3(), _s = new Sphere();
let portalOn = false;
/** A plane through the eye and two door corners, facing the door's middle (beyond the door). */
function side(pl: Plane, eye: Vector3, a: Vector3, b: Vector3) {
  pl.setFromCoplanarPoints(eye, a, b);
  if (pl.distanceToPoint(_in) < 0) pl.negate();
}
/**
 * Each frame, after the camera moved. eye = the camera position when it is outside, at least 1 m in front of the door and
 * has the door in view; null otherwise (inside, near the shell, the film, door not in view: plain layer culling decides).
 * Puts every tagged mesh the door can't frame on HIDDEN_LAYER, the rest back on INSIDE_LAYER.
 */
export function cullThroughDoor(eye: Vector3 | null) {
  if (!eye) {
    if (portalOn) { portalOn = false; for (const t of tagged) t.m.layers.set(INSIDE_LAYER); }
    return;
  }
  portalOn = true;
  const D = CASINO_DOOR, x0 = D.x - D.halfWidth - 0.5, x1 = D.x + D.halfWidth + 0.5, P = portal.planes;
  _in.set(D.x, DOOR_H / 2, D.z - 4);
  side(P[0], eye, _a.set(x0, -0.5, D.z), _b.set(x0, DOOR_H, D.z));
  side(P[1], eye, _a.set(x1, -0.5, D.z), _b.set(x1, DOOR_H, D.z));
  side(P[2], eye, _a.set(x0, DOOR_H, D.z), _b.set(x1, DOOR_H, D.z));
  side(P[3], eye, _a.set(x0, -0.5, D.z), _b.set(x1, -0.5, D.z));
  P[4].set(_a.set(0, 0, -1), D.z + 0.5); // beyond the door plane
  P[5].set(_a.set(0, 1, 0), 1e6); // no far plane
  for (const t of tagged) t.m.layers.set(portal.intersectsBox(t.box) ? INSIDE_LAYER : HIDDEN_LAYER);
}
/** Can a body at (x, y, z) inside the shell be seen this frame? see = the camera layer culling's verdict. */
export function seenInside(see: boolean, x: number, y: number, z: number) {
  return see && (!portalOn || portal.intersectsSphere(_s.set(_a.set(x, y + 0.9, z), 1.2)));
}
