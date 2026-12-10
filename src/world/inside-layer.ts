// Casino interior culling (PF1): the shell is closed but for the door, so from outside its floor is only seen through
// the door. The casino set's meshes wholly inside the floor go on their own camera layer, which systems/world.ts draws
// while the camera is inside, near the shell, in the film, or has the door in view.

import { Box3, type InstancedMesh, type Mesh, type Object3D, type Scene } from "three";
import { FLOOR } from "../../shared/layout";

export const INSIDE_LAYER = 1;
/** The casino set: the only top-level groups tagged (opt-in, so a pool or mover parked in the floor box at tag time
 *  can never be hidden outdoors). Everything in them stays on the casino floor. */
const CASINO_SET = new Set(["casino", "machines3d", "horse-track", "house-floor", "poker3d", "casino-bank"]);
/** Their unculled instanced parts (reels, levers, horses) never leave the floor either. */
const CASINO_ONLY = new Set(["machines3d", "horse-track"]);
const _box = new Box3();

/** Once, at the first outdoor frame. */
export function tagInterior(scene: Scene) {
  const inFloor = (b: Box3) => !b.isEmpty() && b.min.x > FLOOR.minX && b.max.x < FLOOR.maxX && b.min.z > FLOOR.minZ && b.max.z < FLOOR.maxZ;
  for (const top of scene.children) {
    if (!CASINO_SET.has(top.name)) continue;
    top.updateMatrixWorld(true);
    const pure = CASINO_ONLY.has(top.name);
    top.traverse((o: Object3D) => {
      const m = o as Mesh, im = o as InstancedMesh;
      if (!m.isMesh || !(m.frustumCulled || (pure && im.isInstancedMesh))) return; // other unculled meshes (particles) may be drawn anywhere
      if (im.isInstancedMesh) { if (!im.count) return; im.computeBoundingBox(); _box.copy(im.boundingBox!); }
      else { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); _box.copy(m.geometry.boundingBox!); }
      if (inFloor(_box.applyMatrix4(m.matrixWorld))) m.layers.set(INSIDE_LAYER);
    });
  }
}
