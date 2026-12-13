// Local player movement on the casino floor: camera-relative (up on screen = into the room), slides around tables.
// Velocity-based with snappy acceleration, sprint, a visual-only jump, smooth turning with lean, and footstep phase.

import { FLOOR } from "../shared/layout";
import { DEALERSHIP, TOWN_BOUNDS, offLand, townCollidersNear } from "../shared/town";
import { DEALERSHIP_COLLIDERS } from "../shared/dealership";
import { COLLIDERS, type Collider } from "../shared/colliders";
import { terrainY } from "../shared/terrain";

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

const RESOLVE_ITERS = 3;

/** Uniform grid broad-phase over the static COLLIDERS, built once. Each cell lists every collider whose bounds,
 * grown by the player radius, touch the cell, so a single cell lookup at the player's centre is enough. */
const CELL = 2;
const GX0 = FLOOR.minX - 2, GZ0 = FLOOR.minZ - 2;
const GW = Math.ceil((FLOOR.maxX + 2 - GX0) / CELL), GH = Math.ceil((FLOOR.maxZ + 2 - GZ0) / CELL);
const grid: Collider[][] = Array.from({ length: GW * GH }, () => []);
for (const c of COLLIDERS) {
  const [x0, x1, z0, z1] = c.kind === "circle" ? [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r] : [c.minX, c.maxX, c.minZ, c.maxZ];
  const i0 = Math.max(0, Math.floor((x0 - RADIUS - GX0) / CELL)), i1 = Math.min(GW - 1, Math.floor((x1 + RADIUS - GX0) / CELL));
  const j0 = Math.max(0, Math.floor((z0 - RADIUS - GZ0) / CELL)), j1 = Math.min(GH - 1, Math.floor((z1 + RADIUS - GZ0) / CELL));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) grid[j * GW + i].push(c);
}
const EMPTY: Collider[] = [];
const NONE: readonly Collider[] = [];
/** Static colliders that could touch a player centred at (x, z). */
export function collidersNear(x: number, z: number): Collider[] {
  const i = Math.floor((x - GX0) / CELL), j = Math.floor((z - GZ0) / CELL);
  return i < 0 || j < 0 || i >= GW || j >= GH ? EMPTY : grid[j * GW + i];
}

export class PlayerController {
  x: number;
  z: number;
  /** Height above the floor (jump). Only low colliders (with a height, e.g. fences) care: you pass over them. */
  y = 0;
  /** Potion effects: jump and gravity multipliers, always sprinting (zoomies), your own slow motion, controls turned by steer radians. */
  fx: { jump: number; gravity: number; run: boolean; time?: number; steer?: number } = { jump: 1, gravity: 1, run: false };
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
  /** Inside a building: its walls and furniture, and its bounds instead of the town's (null: the city). */
  realm: { bounds: { minX: number; maxX: number; minZ: number; maxZ: number }; solids: readonly Collider[] } | null = null;
  private jumpBuffer = 0;
  private sinceGrounded = 0;
  /** This jump carried me over something low (a collider with a height): 0 none, 1 new (not yet taken), 2 taken. */
  private vaulted = 0;

  /** True once per jump that clears a fence, bench or bush (play the vault act). */
  takeVault() {
    if (this.vaulted !== 1) return false;
    this.vaulted = 2;
    return true;
  }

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
    dt = Math.min(dt, 0.1) * (this.fx.time ?? 1);
    if (this.fx.steer) {
      const c = Math.cos(this.fx.steer), s = Math.sin(this.fx.steer);
      const jx = ix * c - iy * s;
      iy = ix * s + iy * c;
      ix = jx;
    }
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
    const maxSpeed = Math.min(MAX_SPEED, this.sprint || this.fx.run ? SPRINT_SPEED : WALK_SPEED);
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
    // Z19: the water walls keep you on land, never out of it: a step from the water up towards land goes through them.
    this.resolveStatic(!this.realm && offLand(ox, oz) && terrainY(this.x, this.z) > terrainY(ox, oz));

    // Casino walls are colliders now (shared/town.ts), so the only hard limit is the edge of the town.
    const B = this.realm?.bounds ?? TOWN_BOUNDS;
    const minX = B.minX + RADIUS;
    const maxX = B.maxX - RADIUS;
    const minZ = B.minZ + RADIUS;
    const maxZ = B.maxZ - RADIUS;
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
        this.vy = JUMP_VELOCITY * this.fx.jump;
        this.vaulted = 0;
        this.jumpBuffer = 0;
        this.sinceGrounded = COYOTE + 1; // consumed: no double jump
      }
    }
    if (!this.grounded || this.vy > 0) {
      this.vy -= GRAVITY * this.fx.gravity * h;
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

  /** Push out of static colliders (closest-point for boxes) and drop the inward velocity so we slide along edges.
   * A few iterations settle corners where two colliders meet without jitter. */
  private resolveStatic(atSea = false) {
    for (let it = 0; it < RESOLVE_ITERS; it++) {
      let hit = false;
      const near = collidersNear(this.x, this.z), town = atSea ? NONE : townCollidersNear(this.x, this.z, RADIUS + 0.05);
      const dealer = this.realm ? this.realm.solids : Math.abs(this.x - DEALERSHIP.x) < 30 && Math.abs(this.z - DEALERSHIP.z) < 30 ? DEALERSHIP_COLLIDERS : NONE;
      const n1 = near.length, n2 = n1 + town.length;
      for (let k = 0; k < n2 + dealer.length; k++) {
        const c = k < n1 ? near[k] : k < n2 ? town[k - n1] : dealer[k - n2];
        let nx: number, nz: number, px: number, pz: number;
        if (c.kind === "circle") {
          const dx = this.x - c.x, dz = this.z - c.z, min = c.r + RADIUS, d2 = dx * dx + dz * dz;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2);
          if (d > 1e-9) { nx = dx / d; nz = dz / d; } else { nx = 0; nz = 1; }
          px = c.x + nx * min; pz = c.z + nz * min;
        } else {
          const cx = Math.min(c.maxX, Math.max(c.minX, this.x)), cz = Math.min(c.maxZ, Math.max(c.minZ, this.z));
          const dx = this.x - cx, dz = this.z - cz, d2 = dx * dx + dz * dz;
          if (d2 >= RADIUS * RADIUS) continue;
          if (d2 > 1e-18) {
            const d = Math.sqrt(d2);
            nx = dx / d; nz = dz / d;
            px = cx + nx * RADIUS; pz = cz + nz * RADIUS;
          } else {
            // Centre is inside the box: leave through the nearest face.
            const l = this.x - c.minX, r = c.maxX - this.x, b = this.z - c.minZ, f = c.maxZ - this.z;
            const m = Math.min(l, r, b, f);
            nx = m === l ? -1 : m === r ? 1 : 0;
            nz = nx !== 0 ? 0 : m === b ? -1 : 1;
            px = nx < 0 ? c.minX - RADIUS : nx > 0 ? c.maxX + RADIUS : this.x;
            pz = nz < 0 ? c.minZ - RADIUS : nz > 0 ? c.maxZ + RADIUS : this.z;
          }
        }
        if (c.h !== undefined && this.y >= c.h) { if (!this.vaulted) this.vaulted = 1; continue; } // feet over it: vaulting
        hit = true;
        this.x = px; this.z = pz;
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) { this.vx -= nx * vn; this.vz -= nz * vn; }
      }
      if (!hit) break;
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
