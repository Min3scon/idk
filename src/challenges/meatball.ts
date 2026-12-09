// "Escape the Giant Meatball": rolling meatballs chase you around the arena; grab floating coins, survive 20 s.

import { CylinderGeometry, DynamicDrawUsage, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, Quaternion, SphereGeometry, Vector3 } from "three";
import { ARENA, CHALLENGE_NAMES } from "../../shared/layout";
import { ChallengeBase, pct, type Bounds, type Game } from "./common";
import type { ChallengeCtx } from "./index";

const DURATION = 20;
const BALL_R = 1.7;
const COINS = 14;

interface Ball {
  mesh: Mesh;
  x: number;
  z: number;
  vx: number;
  vz: number;
  q: Quaternion;
}

export class MeatballRun extends ChallengeBase {
  protected game: Game;

  constructor(ctx: ChallengeCtx) {
    super(ctx, CHALLENGE_NAMES.meatball);
    const rng = this.rng;
    const b: Bounds = { minX: ARENA.minX + 0.5, maxX: ARENA.maxX - 0.5, minZ: ARENA.minZ + 0.5, maxZ: ARENA.maxZ - 0.5 };
    const p = ctx.player;

    // ---- meatballs: bumpy brown icosahedron with jittered vertices + sauce blobs ----
    const mg = this.geo(new IcosahedronGeometry(BALL_R, 3));
    const pos = mg.attributes.position;
    const v = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const n = Math.sin(v.x * 4.1) * Math.sin(v.y * 3.7) * Math.sin(v.z * 4.3);
      v.multiplyScalar(1 + n * 0.09);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    mg.computeVertexNormals();
    const brown = this.toon(0x7a3e1d);
    const sauce = this.toon(0xd7261e);
    const herb = this.toon(0x2f9e44);
    const blobGeo = this.geo(new SphereGeometry(0.35, 8, 6));
    const herbGeo = this.geo(new SphereGeometry(0.15, 6, 4));
    const balls: Ball[] = [];
    const nBalls = ctx.emergency ? 2 : 1;
    for (let i = 0; i < nBalls; i++) {
      const m = this.mesh(mg, brown);
      for (let k = 0; k < 10; k++) {
        const d = new Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize().multiplyScalar(BALL_R * 0.98);
        const bl = this.mesh(k % 3 ? blobGeo : herbGeo, k % 3 ? sauce : herb, m);
        bl.position.copy(d);
        bl.scale.set(1, 0.5, 1).multiplyScalar(1 + rng());
        bl.lookAt(d.clone().multiplyScalar(2));
      }
      const x = ARENA.maxX - 4 - i * 3;
      const z = (i ? -1 : 1) * 8;
      m.position.set(x, BALL_R, z);
      balls.push({ mesh: m, x, z, vx: -3, vz: 0, q: new Quaternion() });
    }
    const maxSpeed = ctx.emergency ? 6.2 : 5.3;
    const accel = ctx.emergency ? 5.5 : 4.2;

    // ---- coins: instanced gold discs ----
    const coinGeo = this.geo(new CylinderGeometry(0.45, 0.45, 0.12, 16));
    coinGeo.rotateX(Math.PI / 2);
    const coins = new InstancedMesh(coinGeo, this.toon(0xffd21f, 0x4a3500), COINS);
    coins.instanceMatrix.setUsage(DynamicDrawUsage);
    this.root.add(coins);
    const cx = new Float32Array(COINS);
    const cz = new Float32Array(COINS);
    const alive = new Uint8Array(COINS);
    const place = (i: number) => {
      cx[i] = b.minX + 2 + rng() * (b.maxX - b.minX - 4);
      cz[i] = b.minZ + 2 + rng() * (b.maxZ - b.minZ - 4);
      alive[i] = 1;
    };
    for (let i = 0; i < COINS; i++) place(i);
    let collected = 0;
    const mtx = new Matrix4();
    const q = new Quaternion();
    const s1 = new Vector3(1, 1, 1);
    const s0 = new Vector3(0, 0, 0);
    const up = new Vector3(0, 1, 0);
    const tmp = new Vector3();
    const axis = new Vector3();
    const dq = new Quaternion();
    let survived = 0;
    let hits = 0;

    this.game = {
      animate: (dt) => {
        const t = performance.now() * 0.001;
        for (let i = 0; i < COINS; i++) {
          q.setFromAxisAngle(up, t * 3 + i);
          tmp.set(cx[i], 1 + Math.sin(t * 2.5 + i) * 0.25, cz[i]);
          mtx.compose(tmp, q, alive[i] ? s1 : s0);
          coins.setMatrixAt(i, mtx);
        }
        coins.instanceMatrix.needsUpdate = true;
        void dt;
      },
      play: (dt, t) => {
        survived = Math.min(t, DURATION);
        this.movePlayer(dt, b);
        // coins
        for (let i = 0; i < COINS; i++) {
          if (alive[i] && (p.x - cx[i]) ** 2 + (p.z - cz[i]) ** 2 < 1.0) {
            alive[i] = 0;
            collected++;
          }
        }
        // meatballs: steer toward the player, bounce off walls and each other
        for (const ball of balls) {
          const dx = p.x - ball.x;
          const dz = p.z - ball.z;
          const d = Math.hypot(dx, dz) || 1;
          ball.vx += (dx / d) * accel * dt;
          ball.vz += (dz / d) * accel * dt;
          const sp = Math.hypot(ball.vx, ball.vz);
          if (sp > maxSpeed) {
            ball.vx *= maxSpeed / sp;
            ball.vz *= maxSpeed / sp;
          }
          ball.x += ball.vx * dt;
          ball.z += ball.vz * dt;
          if (ball.x < ARENA.minX + BALL_R) (ball.x = ARENA.minX + BALL_R), (ball.vx = Math.abs(ball.vx) * 1.1);
          if (ball.x > ARENA.maxX - BALL_R) (ball.x = ARENA.maxX - BALL_R), (ball.vx = -Math.abs(ball.vx) * 1.1);
          if (ball.z < ARENA.minZ + BALL_R) (ball.z = ARENA.minZ + BALL_R), (ball.vz = Math.abs(ball.vz) * 1.1);
          if (ball.z > ARENA.maxZ - BALL_R) (ball.z = ARENA.maxZ - BALL_R), (ball.vz = -Math.abs(ball.vz) * 1.1);
          // roll: rotate around axis perpendicular to velocity
          const vsp = Math.hypot(ball.vx, ball.vz);
          if (vsp > 0.01) {
            axis.set(ball.vz / vsp, 0, -ball.vx / vsp);
            dq.setFromAxisAngle(axis, (vsp * dt) / BALL_R);
            ball.q.premultiply(dq);
            ball.mesh.quaternion.copy(ball.q);
          }
          ball.mesh.position.set(ball.x, BALL_R + Math.abs(Math.sin(t * 5)) * 0.25, ball.z);
          // hit
          if (this.invuln <= 0 && d < BALL_R + 0.45) {
            hits++;
            const lose = Math.ceil(collected * 0.3);
            collected -= lose;
            // lost coins pop back out somewhere
            for (let i = 0, n = lose; i < COINS && n > 0; i++) if (!alive[i]) (place(i), n--);
            this.flop(0.7, 2);
            // fling the ball away so it doesn't sit on you
            ball.vx = -(dx / d) * maxSpeed;
            ball.vz = -(dz / d) * maxSpeed;
          }
        }
        if (balls.length === 2) {
          const [a, c] = balls;
          const dx = c.x - a.x;
          const dz = c.z - a.z;
          const d = Math.hypot(dx, dz);
          if (d < BALL_R * 2 && d > 0.01) {
            const push = (BALL_R * 2 - d) / 2;
            a.x -= (dx / d) * push;
            a.z -= (dz / d) * push;
            c.x += (dx / d) * push;
            c.z += (dz / d) * push;
          }
        }
        return t >= DURATION;
      },
      score: () => 0.4 * Math.max(0, (survived - hits * 2.5) / DURATION) + 0.6 * (collected / COINS),
      resultText: (sc) => (sc > 0.7 ? `Meatball dodged! ${pct(sc)}` : `Meatballed! ${pct(sc)}`),
      status: (t) => `🍝 Coins ${collected}/${COINS}  ⏱ ${Math.max(0, DURATION - t).toFixed(0)}s${this.invuln > 0 ? "  ✨" : ""}`,
    };
  }
}
