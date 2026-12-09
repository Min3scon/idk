// Local player movement on the casino floor: camera-relative (up on screen = into the room), slides around tables.
// Velocity-based with snappy acceleration, sprint, a visual-only jump, smooth turning with lean, and footstep phase.

import { FLOOR, OBSTACLES, TABLES } from "../shared/layout";

export interface Solid {
  x: number;
  z: number;
  r: number;
}

const WALK_SPEED = 4.6;
const SPRINT_SPEED = 6.0;
/** Absolute cap on horizontal speed. Server anti-cheat rejects > 6.5, so never go above this. */
export const MAX_SPEED = 6.2;
const ACCEL = SPRINT_SPEED / 0.12; // ~0.12 s from rest to full speed
const DECEL = SPRINT_SPEED / 0.08; // ~0.08 s from full speed to stop
const RADIUS = 0.45;
const GRAVITY = 22;
const JUMP_VELOCITY = 7.5;
const JUMP_BUFFER = 0.12; // a jump pressed slightly before landing still fires
const COYOTE = 0.08; // jump still allowed just after walking off a ledge (future-proof; floor is flat today)
const STRIDE = 1.3;
const MAX_LEAN = 0.25;
const SUBSTEP = 1 / 120;

const staticSolids: Solid[] = [...TABLES.map((s) => ({ x: s.x, z: s.z, r: s.r })), ...OBSTACLES];

export class PlayerController {
  x: number;
  z: number;
  /** Visual height above the floor (jump). Gameplay/collision ignores it. */
  y = 0;
  ry = Math.PI;
  /** Current horizontal speed in u/s (never above MAX_SPEED). */
  speed = 0;
  /** Set from Shift: run at sprint speed instead of walk speed. */
  sprint = false;
  /** Body lean in radians (-0.25..0.25) from turn rate; apply to the avatar root's rotation.z. */
  lean = 0;
  /** 0..1, cycles once per stride (~1.3 units travelled on the ground). Trigger footsteps on wrap / at 0.5. */
  stepPhase = 0;
  /** Horizontal velocity (u/s). */
  vx = 0;
  vz = 0;
  /** Vertical velocity (u/s). */
  vy = 0;

  private extra: Solid[] = [];
  private jumpBuffer = 0;
  private sinceGrounded = 0;

  constructor(x: number, z: number) {
    this.x = x;
    this.z = z;
  }

  get grounded() {
    return this.y <= 0 && this.vy <= 0;
  }

  /** Request a jump. Ignored while airborne (no double jump); buffered briefly so early presses still count. */
  jump() {
    this.jumpBuffer = JUMP_BUFFER;
  }

  /** Extra dynamic circles to collide with (e.g. NPCs). Pass a fresh list whenever they move. */
  setExtraSolids(list: Solid[]) {
    this.extra = list;
  }

  /** ix/iy: camera-relative world direction (x → +X, y → +Z), length 0..1. */
  update(dt: number, ix: number, iy: number) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.1);
    const startX = this.x;
    const startZ = this.z;
    const startRy = this.ry;

    // Fixed substeps keep acceleration, collisions and jump arcs identical at 30 fps and 144 fps.
    const n = Math.max(1, Math.ceil(dt / SUBSTEP - 1e-6));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.step(h, ix, iy);

    const moved = Math.hypot(this.x - startX, this.z - startZ);
    this.speed = Math.min(MAX_SPEED, Math.hypot(this.vx, this.vz));
    if (this.grounded && moved > 0) this.stepPhase = (this.stepPhase + moved / STRIDE) % 1;

    // Lean into turns: proportional to turn rate, scaled by how fast we're going.
    let dRy = this.ry - startRy;
    dRy = Math.atan2(Math.sin(dRy), Math.cos(dRy));
    const turnRate = dRy / dt;
    const target = clamp(-turnRate * 0.09 * (this.speed / SPRINT_SPEED), -MAX_LEAN, MAX_LEAN);
    this.lean += (target - this.lean) * (1 - Math.exp(-10 * dt));
    this.lean = clamp(this.lean, -MAX_LEAN, MAX_LEAN);
  }

  private step(h: number, ix: number, iy: number) {
    // --- Horizontal velocity: move towards the target velocity at a capped rate (no overshoot, no jitter).
    let len = Math.hypot(ix, iy);
    if (len > 1) {
      ix /= len;
      iy /= len;
      len = 1;
    }
    const maxSpeed = Math.min(MAX_SPEED, this.sprint ? SPRINT_SPEED : WALK_SPEED);
    const tx = len < 0.05 ? 0 : ix * maxSpeed;
    const tz = len < 0.05 ? 0 : iy * maxSpeed;
    const dx = tx - this.vx;
    const dz = tz - this.vz;
    const dLen = Math.hypot(dx, dz);
    if (dLen > 0) {
      // Accelerating along the current direction uses ACCEL; braking / reversing uses the stronger DECEL.
      const rate = len < 0.05 || tx * this.vx + tz * this.vz < 0 ? DECEL : ACCEL;
      const s = Math.min(1, (rate * h) / dLen);
      this.vx += dx * s;
      this.vz += dz * s;
    }
    const sp = Math.hypot(this.vx, this.vz);
    if (sp > MAX_SPEED) {
      this.vx *= MAX_SPEED / sp;
      this.vz *= MAX_SPEED / sp;
    }
    if (len < 0.05 && sp < 0.02) {
      this.vx = 0;
      this.vz = 0;
    }

    // --- Move, then resolve collisions and remove the velocity component pushing into what we hit (slide).
    const ox = this.x;
    const oz = this.z;
    this.x += this.vx * h;
    this.z += this.vz * h;

    // Dynamic solids (NPCs) can move into us; cap how far they shove us so we never "teleport".
    this.resolve(this.extra);
    const ddx = this.x - ox;
    const ddz = this.z - oz;
    const dd = Math.hypot(ddx, ddz);
    const maxStep = MAX_SPEED * h;
    if (dd > maxStep) {
      this.x = ox + (ddx / dd) * maxStep;
      this.z = oz + (ddz / dd) * maxStep;
    }
    this.resolve(staticSolids);

    const minX = FLOOR.minX + RADIUS;
    const maxX = FLOOR.maxX - RADIUS;
    const minZ = FLOOR.minZ + RADIUS;
    const maxZ = FLOOR.maxZ - RADIUS;
    if (this.x < minX) {
      this.x = minX;
      if (this.vx < 0) this.vx = 0;
    } else if (this.x > maxX) {
      this.x = maxX;
      if (this.vx > 0) this.vx = 0;
    }
    if (this.z < minZ) {
      this.z = minZ;
      if (this.vz < 0) this.vz = 0;
    } else if (this.z > maxZ) {
      this.z = maxZ;
      if (this.vz > 0) this.vz = 0;
    }

    // --- Vertical (visual only): gravity, buffered jump, coyote time. Doesn't touch horizontal limits.
    const onGround = this.grounded;
    this.sinceGrounded = onGround ? 0 : this.sinceGrounded + h;
    if (this.jumpBuffer > 0) {
      this.jumpBuffer -= h;
      if (this.vy <= 0 && this.sinceGrounded <= COYOTE && this.y <= 0.05) {
        this.vy = JUMP_VELOCITY;
        this.jumpBuffer = 0;
        this.sinceGrounded = COYOTE + 1; // consumed: no double jump
      }
    }
    if (!this.grounded || this.vy > 0) {
      this.vy -= GRAVITY * h;
      this.y += this.vy * h;
      if (this.y <= 0) {
        this.y = 0;
        this.vy = 0;
      }
    }

    // --- Turn towards the velocity direction; turn faster when the change is sharp.
    const sp2 = Math.hypot(this.vx, this.vz);
    if (sp2 > 0.3) {
      const target = Math.atan2(this.vx, this.vz);
      let diff = target - this.ry;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const k = 12 + 16 * (Math.abs(diff) / Math.PI);
      this.ry += diff * (1 - Math.exp(-k * h));
      this.ry = Math.atan2(Math.sin(this.ry), Math.cos(this.ry));
    }
  }

  private resolve(list: Solid[]) {
    for (const s of list) {
      const dx = this.x - s.x;
      const dz = this.z - s.z;
      const min = s.r + RADIUS;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min) {
        const d = Math.sqrt(d2) || 0.0001;
        const nx = dx / d;
        const nz = dz / d;
        this.x = s.x + nx * min;
        this.z = s.z + nz * min;
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          this.vx -= nx * vn;
          this.vz -= nz * vn;
        }
      }
    }
  }

  /** Turn to face a point (used when sitting down at a station). */
  face(x: number, z: number) {
    this.ry = Math.atan2(x - this.x, z - this.z);
    this.lean = 0;
  }
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}
