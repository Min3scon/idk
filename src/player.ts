// Local player movement on the casino floor: camera-relative (up on screen = into the room), slides around tables.

import { FLOOR, OBSTACLES, TABLES } from "../shared/layout";

const SPEED = 4.6;
const RADIUS = 0.45;

const solids = [...TABLES.map((s) => ({ x: s.x, z: s.z, r: s.r })), ...OBSTACLES];

export class PlayerController {
  x: number;
  z: number;
  ry = Math.PI;
  speed = 0;

  constructor(x: number, z: number) {
    this.x = x;
    this.z = z;
  }

  /** ix/iy: input direction (screen space, length 0..1). */
  update(dt: number, ix: number, iy: number) {
    const len = Math.hypot(ix, iy);
    if (len < 0.01) {
      this.speed = 0;
      return;
    }
    const vx = ix * SPEED;
    const vz = iy * SPEED;
    let nx = this.x + vx * dt;
    let nz = this.z + vz * dt;

    // Push out of circles: gives smooth sliding around tables.
    for (const s of solids) {
      const dx = nx - s.x;
      const dz = nz - s.z;
      const min = s.r + RADIUS;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.0001;
        nx = s.x + (dx / d) * min;
        nz = s.z + (dz / d) * min;
      }
    }
    nx = Math.min(FLOOR.maxX - RADIUS, Math.max(FLOOR.minX + RADIUS, nx));
    nz = Math.min(FLOOR.maxZ - RADIUS, Math.max(FLOOR.minZ + RADIUS, nz));

    this.speed = Math.hypot(nx - this.x, nz - this.z) / dt;
    this.x = nx;
    this.z = nz;

    // Turn smoothly towards the movement direction.
    const target = Math.atan2(vx, vz);
    let diff = target - this.ry;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.ry += diff * Math.min(1, dt * 14);
  }

  /** Turn to face a point (used when sitting down at a station). */
  face(x: number, z: number) {
    this.ry = Math.atan2(x - this.x, z - this.z);
  }
}
