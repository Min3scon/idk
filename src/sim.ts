// Game rules only: no drawing, no DOM. Runs at a fixed 60 steps per second.
// Jack: this is the core loop. Everything is stored in typed arrays (structure of arrays) and reused,
// so a step allocates nothing and stays fast with hundreds of enemies on a phone.

import { makeRng, type Rng } from "./rng";
import { runUpgrades, type Stats, type Upgrade } from "./upgrades";

export const WORLD = 2400;
export const MAX_ENEMIES = 400;
export const MAX_BULLETS = 200;
export const MAX_PICKUPS = 500;
export const STEP = 1 / 60;
export const PLAYER_R = 12;
const BULLET_R = 5;
const SPAWN_DIST = 760;
const CELL = 64;
const GRID = Math.ceil(WORLD / CELL);

export const enemyRadius = (elite: number) => (elite ? 24 : 11);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export type SimEvent =
  | { type: "kill"; x: number; y: number; elite: boolean }
  | { type: "coin"; x: number; y: number; value: number }
  | { type: "hurt" }
  | { type: "elite" }
  | { type: "levelup" }
  | { type: "death" };

export class Sim {
  readonly rng: Rng;
  readonly stats: Stats;
  readonly events: SimEvent[] = [];

  px = WORLD / 2;
  py = WORLD / 2;
  faceX = 0;
  faceY = 1;
  hp: number;
  xp = 0;
  level = 1;
  kills = 0;
  coins = 0;
  combo = 0;
  time = 0;
  invuln = 0;
  dead = false;
  pendingLevels = 0;
  private comboTimer = 0;
  private fireTimer = 0;
  private spawnTimer = 0;
  private nextElite = 45;

  readonly ex = new Float32Array(MAX_ENEMIES);
  readonly ey = new Float32Array(MAX_ENEMIES);
  readonly ehp = new Float32Array(MAX_ENEMIES);
  readonly espeed = new Float32Array(MAX_ENEMIES);
  readonly eflash = new Float32Array(MAX_ENEMIES);
  readonly eelite = new Uint8Array(MAX_ENEMIES);
  readonly ealive = new Uint8Array(MAX_ENEMIES);

  readonly bx = new Float32Array(MAX_BULLETS);
  readonly by = new Float32Array(MAX_BULLETS);
  readonly bvx = new Float32Array(MAX_BULLETS);
  readonly bvy = new Float32Array(MAX_BULLETS);
  readonly blife = new Float32Array(MAX_BULLETS);
  readonly balive = new Uint8Array(MAX_BULLETS);

  readonly kx = new Float32Array(MAX_PICKUPS);
  readonly ky = new Float32Array(MAX_PICKUPS);
  readonly kcoin = new Uint8Array(MAX_PICKUPS);
  readonly kval = new Float32Array(MAX_PICKUPS);
  readonly kalive = new Uint8Array(MAX_PICKUPS);

  private eNext = 0;
  private bNext = 0;
  private kNext = 0;

  // Uniform grid over the arena, rebuilt each step, so collision checks only look at nearby enemies.
  private readonly cellStart = new Int32Array(GRID * GRID + 1);
  private readonly cellCursor = new Int32Array(GRID * GRID);
  private readonly cellItems = new Int32Array(MAX_ENEMIES);
  private readonly cellOf = new Int32Array(MAX_ENEMIES);
  private readonly near = new Int32Array(MAX_ENEMIES);

  constructor(seed: number, stats: Stats) {
    this.rng = makeRng(seed);
    this.stats = stats;
    this.hp = stats.maxHp;
  }

  get xpNeeded() {
    return 5 + Math.floor(this.level * 4.5);
  }

  /** Advance one fixed step. ix/iy is the move direction, length 0..1. */
  step(ix: number, iy: number) {
    if (this.dead || this.pendingLevels > 0) return;
    const dt = STEP;
    const s = this.stats;
    this.time += dt;

    this.px = clamp(this.px + ix * s.speed * dt, PLAYER_R, WORLD - PLAYER_R);
    this.py = clamp(this.py + iy * s.speed * dt, PLAYER_R, WORLD - PLAYER_R);
    if (ix !== 0 || iy !== 0) {
      this.faceX = ix;
      this.faceY = iy;
    }
    if (this.invuln > 0) this.invuln -= dt;
    if (this.combo > 0 && (this.comboTimer -= dt) <= 0) this.combo = 0;

    this.spawn(dt);
    this.buildGrid();
    this.moveEnemies(dt);
    this.fire(dt);
    this.moveBullets(dt);
    this.updatePickups(dt);
    this.touchPlayer();
  }

  /** Three random in-run upgrades for the level-up screen. */
  rollChoices(): Upgrade[] {
    const pool = runUpgrades.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng.next() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 3);
  }

  choose(u: Upgrade) {
    const before = this.stats.maxHp;
    u.apply(this.stats);
    this.hp = Math.min(this.stats.maxHp, this.hp + (this.stats.maxHp - before) + 1);
    this.pendingLevels = Math.max(0, this.pendingLevels - 1);
  }

  // ---- spawning ----

  private spawn(dt: number) {
    const t = this.time;
    this.spawnTimer -= dt * 1000;
    const interval = Math.max(90, 850 - t * 7);
    while (this.spawnTimer <= 0) {
      this.spawnTimer += interval;
      const burst = 1 + Math.floor(t / 40);
      for (let i = 0; i < burst; i++) this.spawnEnemy(false);
    }
    if (t >= this.nextElite) {
      this.nextElite += 45;
      this.spawnEnemy(true);
      this.events.push({ type: "elite" });
    }
  }

  private spawnEnemy(elite: boolean) {
    const i = alloc(this.ealive, this.eNext);
    if (i < 0) return; // cap reached: keeps the frame rate steady
    this.eNext = (i + 1) % MAX_ENEMIES;
    const a = this.rng.next() * Math.PI * 2;
    const t = this.time;
    this.ex[i] = clamp(this.px + Math.cos(a) * SPAWN_DIST, 12, WORLD - 12);
    this.ey[i] = clamp(this.py + Math.sin(a) * SPAWN_DIST, 12, WORLD - 12);
    this.eelite[i] = elite ? 1 : 0;
    this.ehp[i] = elite ? 25 + t / 2 : 1 + Math.floor(t / 35);
    this.espeed[i] = Math.min(elite ? 55 : 65 + t * 0.5, 170) * this.rng.range(0.85, 1.15);
    this.eflash[i] = 0;
    this.ealive[i] = 1;
  }

  // ---- spatial grid ----

  private cellIndex(x: number, y: number) {
    return clamp((y / CELL) | 0, 0, GRID - 1) * GRID + clamp((x / CELL) | 0, 0, GRID - 1);
  }

  private buildGrid() {
    const start = this.cellStart;
    const cells = GRID * GRID;
    start.fill(0);
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.ealive[i]) continue;
      const c = this.cellIndex(this.ex[i], this.ey[i]);
      this.cellOf[i] = c;
      start[c + 1]++;
    }
    for (let c = 0; c < cells; c++) start[c + 1] += start[c];
    this.cellCursor.set(start.subarray(0, cells));
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (this.ealive[i]) this.cellItems[this.cellCursor[this.cellOf[i]]++] = i;
    }
  }

  /** Fills this.near with enemies in the 3x3 cells around (x, y); returns how many. */
  private queryNear(x: number, y: number) {
    const cx = clamp((x / CELL) | 0, 0, GRID - 1);
    const cy = clamp((y / CELL) | 0, 0, GRID - 1);
    let n = 0;
    for (let gy = Math.max(0, cy - 1); gy <= Math.min(GRID - 1, cy + 1); gy++) {
      for (let gx = Math.max(0, cx - 1); gx <= Math.min(GRID - 1, cx + 1); gx++) {
        const c = gy * GRID + gx;
        for (let k = this.cellStart[c]; k < this.cellStart[c + 1]; k++) this.near[n++] = this.cellItems[k];
      }
    }
    return n;
  }

  // ---- enemies ----

  private moveEnemies(dt: number) {
    const { ex, ey, eelite } = this;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.ealive[i]) continue;
      const dx = this.px - ex[i];
      const dy = this.py - ey[i];
      const len = Math.hypot(dx, dy) || 1;
      const sp = this.espeed[i];

      // Push apart from neighbours so the swarm spreads out instead of stacking.
      const ri = enemyRadius(eelite[i]);
      const n = this.queryNear(ex[i], ey[i]);
      let sx = 0;
      let sy = 0;
      for (let k = 0; k < n; k++) {
        const j = this.near[k];
        if (j === i) continue;
        const ox = ex[i] - ex[j];
        const oy = ey[i] - ey[j];
        const min = ri + enemyRadius(eelite[j]);
        const d2 = ox * ox + oy * oy;
        if (d2 < min * min && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const push = (min - d) / d;
          sx += ox * push;
          sy += oy * push;
        }
      }
      ex[i] += (dx / len) * sp * dt + clamp(sx * 0.3, -3, 3);
      ey[i] += (dy / len) * sp * dt + clamp(sy * 0.3, -3, 3);
      if (this.eflash[i] > 0) this.eflash[i] -= dt;
    }
  }

  private killEnemy(j: number) {
    this.ealive[j] = 0;
    this.kills++;
    this.combo++;
    this.comboTimer = 1.5;
    const x = this.ex[j];
    const y = this.ey[j];
    const elite = this.eelite[j] === 1;
    this.events.push({ type: "kill", x, y, elite });
    if (elite) {
      for (let k = 0; k < 8; k++) this.drop(x + this.rng.range(-30, 30), y + this.rng.range(-30, 30), k < 3, 3);
    } else {
      this.drop(x, y, false, 1);
      // Bigger combos drop coins more often: rewards playing aggressively.
      if (this.rng.next() < 0.04 + Math.min(this.combo, 50) * 0.002) this.drop(x + 8, y, true, 1);
    }
  }

  // ---- shooting ----

  private fire(dt: number) {
    this.fireTimer -= dt * 1000;
    if (this.fireTimer > 0) return;
    let best = -1;
    let bestD = 520 * 520;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!this.ealive[i]) continue;
      const d = (this.ex[i] - this.px) ** 2 + (this.ey[i] - this.py) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best < 0) return;
    const s = this.stats;
    this.fireTimer = s.fireDelayMs;
    const base = Math.atan2(this.ey[best] - this.py, this.ex[best] - this.px);
    for (let k = 0; k < s.projectiles; k++) {
      const b = alloc(this.balive, this.bNext);
      if (b < 0) return;
      this.bNext = (b + 1) % MAX_BULLETS;
      const a = base + (k - (s.projectiles - 1) / 2) * 0.16;
      this.bx[b] = this.px;
      this.by[b] = this.py;
      this.bvx[b] = Math.cos(a) * s.bulletSpeed;
      this.bvy[b] = Math.sin(a) * s.bulletSpeed;
      this.blife[b] = 1.3;
      this.balive[b] = 1;
    }
  }

  private moveBullets(dt: number) {
    const dmg = this.stats.damage;
    for (let i = 0; i < MAX_BULLETS; i++) {
      if (!this.balive[i]) continue;
      const x = (this.bx[i] += this.bvx[i] * dt);
      const y = (this.by[i] += this.bvy[i] * dt);
      if ((this.blife[i] -= dt) <= 0 || x < 0 || y < 0 || x > WORLD || y > WORLD) {
        this.balive[i] = 0;
        continue;
      }
      const n = this.queryNear(x, y);
      for (let k = 0; k < n; k++) {
        const j = this.near[k];
        if (!this.ealive[j]) continue;
        const r = enemyRadius(this.eelite[j]) + BULLET_R;
        const dx = this.ex[j] - x;
        const dy = this.ey[j] - y;
        if (dx * dx + dy * dy < r * r) {
          this.balive[i] = 0;
          this.ehp[j] -= dmg;
          this.eflash[j] = 0.07;
          if (this.ehp[j] <= 0) this.killEnemy(j);
          break;
        }
      }
    }
  }

  // ---- pickups and XP ----

  private drop(x: number, y: number, coin: boolean, value: number) {
    const i = alloc(this.kalive, this.kNext);
    if (i < 0) return;
    this.kNext = (i + 1) % MAX_PICKUPS;
    this.kx[i] = clamp(x, 0, WORLD);
    this.ky[i] = clamp(y, 0, WORLD);
    this.kcoin[i] = coin ? 1 : 0;
    this.kval[i] = value;
    this.kalive[i] = 1;
  }

  private updatePickups(dt: number) {
    const r = this.stats.pickupRadius;
    const r2 = r * r;
    for (let i = 0; i < MAX_PICKUPS; i++) {
      if (!this.kalive[i]) continue;
      const dx = this.px - this.kx[i];
      const dy = this.py - this.ky[i];
      const d2 = dx * dx + dy * dy;
      if (d2 < 18 * 18) {
        this.kalive[i] = 0;
        if (this.kcoin[i]) {
          this.coins += this.kval[i];
          this.events.push({ type: "coin", x: this.kx[i], y: this.ky[i], value: this.kval[i] });
        } else this.gainXp(this.kval[i]);
      } else if (d2 < r2) {
        const step = Math.min(1, (650 * dt) / Math.sqrt(d2));
        this.kx[i] += dx * step;
        this.ky[i] += dy * step;
      }
    }
  }

  private gainXp(v: number) {
    this.xp += v;
    while (this.xp >= this.xpNeeded) {
      this.xp -= this.xpNeeded;
      this.level++;
      this.pendingLevels++;
      this.events.push({ type: "levelup" });
    }
  }

  // ---- damage ----

  private touchPlayer() {
    if (this.invuln > 0) return;
    const n = this.queryNear(this.px, this.py);
    for (let k = 0; k < n; k++) {
      const j = this.near[k];
      if (!this.ealive[j]) continue;
      const r = enemyRadius(this.eelite[j]) + PLAYER_R;
      const dx = this.ex[j] - this.px;
      const dy = this.ey[j] - this.py;
      if (dx * dx + dy * dy < r * r) {
        this.hp--;
        this.invuln = 0.9;
        this.events.push({ type: "hurt" });
        if (this.hp <= 0) {
          this.dead = true;
          this.events.push({ type: "death" });
        }
        return;
      }
    }
  }
}

/** First free slot at or after `from`, or -1 if the pool is full. */
function alloc(alive: Uint8Array, from: number) {
  const n = alive.length;
  for (let k = 0; k < n; k++) {
    const i = (from + k) % n;
    if (!alive[i]) return i;
  }
  return -1;
}
