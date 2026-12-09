// "Duck Room Cash Grab": a room full of bouncing rubber ducks; grab chip stacks, don't touch the ducks.

import { Color, CylinderGeometry, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, Quaternion, SphereGeometry, ConeGeometry, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ARENA, CHALLENGE_NAMES } from "../../shared/layout";
import { ChallengeBase, pct, type Bounds, type Game } from "./common";
import type { ChallengeCtx } from "./index";

const DURATION = 25;
const DUCKS = 44;
const STACKS = 4; // chip stacks on the floor at once
const DUCK_R = 0.55;

export class DucksRun extends ChallengeBase {
  protected game: Game;

  constructor(ctx: ChallengeCtx) {
    super(ctx, CHALLENGE_NAMES.ducks);
    const rng = this.rng;
    const p = ctx.player;
    const b: Bounds = { minX: ARENA.minX + 0.5, maxX: ARENA.maxX - 0.5, minZ: ARENA.minZ + 0.5, maxZ: ARENA.maxZ - 0.5 };
    const target = ctx.emergency ? 20 : 15;
    const duckSpeed = ctx.emergency ? 4.2 : 3.2;

    // ---- duck geometry: body + head merged (yellow), beak + eyes separate instanced meshes ----
    const bodyG = new SphereGeometry(0.55, 14, 10);
    bodyG.scale(1.25, 0.85, 1);
    const headG = new SphereGeometry(0.33, 12, 8);
    headG.translate(0.42, 0.55, 0);
    const tailG = new ConeGeometry(0.2, 0.4, 8);
    tailG.rotateZ(Math.PI / 2 + 0.6);
    tailG.translate(-0.68, 0.25, 0);
    const duckG = this.geo(mergeGeometries([bodyG.toNonIndexed(), headG.toNonIndexed(), tailG.toNonIndexed()])!);
    bodyG.dispose();
    headG.dispose();
    tailG.dispose();
    const beakG = this.geo(new ConeGeometry(0.14, 0.32, 8));
    beakG.rotateZ(-Math.PI / 2);
    beakG.scale(1, 0.6, 1.3);
    beakG.translate(0.85, 0.5, 0);
    const eyeA = new SphereGeometry(0.07, 6, 4);
    eyeA.translate(0.62, 0.68, 0.17);
    const eyeB = new SphereGeometry(0.07, 6, 4);
    eyeB.translate(0.62, 0.68, -0.17);
    const eyesG = this.geo(mergeGeometries([eyeA, eyeB])!);
    eyeA.dispose();
    eyeB.dispose();

    const bodies = new InstancedMesh(duckG, this.toon(0xffe02e), DUCKS);
    const beaks = new InstancedMesh(beakG, this.toon(0xff8a00), DUCKS);
    const eyes = new InstancedMesh(eyesG, this.toon(0x111111), DUCKS);
    for (const im of [bodies, beaks, eyes]) {
      im.instanceMatrix.setUsage(DynamicDrawUsage);
      im.frustumCulled = false;
      this.root.add(im);
    }

    const dx = new Float32Array(DUCKS);
    const dz = new Float32Array(DUCKS);
    const dy = new Float32Array(DUCKS);
    const vx = new Float32Array(DUCKS);
    const vz = new Float32Array(DUCKS);
    const vy = new Float32Array(DUCKS);
    const sz = new Float32Array(DUCKS);
    for (let i = 0; i < DUCKS; i++) {
      // keep the spawn corner clear
      do {
        dx[i] = b.minX + 1 + rng() * (b.maxX - b.minX - 2);
        dz[i] = b.minZ + 1 + rng() * (b.maxZ - b.minZ - 2);
      } while (Math.hypot(dx[i] - ARENA.spawn.x, dz[i] - ARENA.spawn.z) < 6);
      const a = rng() * Math.PI * 2;
      const s = duckSpeed * (0.5 + rng() * 0.7);
      vx[i] = Math.cos(a) * s;
      vz[i] = Math.sin(a) * s;
      dy[i] = rng() * 2;
      vy[i] = rng() * 4;
      sz[i] = 0.8 + rng() * 0.6;
    }

    // ---- chip stacks ----
    const chipG = this.geo(new CylinderGeometry(0.42, 0.42, 0.14, 16));
    const STACK_H = 5;
    const chips = new InstancedMesh(chipG, this.toon(0xffffff), STACKS * STACK_H);
    chips.instanceMatrix.setUsage(DynamicDrawUsage);
    this.root.add(chips);
    const palette = [0xe8232a, 0x1d4ed8, 0x15a34a, 0x9333ea, 0x111111];
    const col = new Color();
    for (let i = 0; i < STACKS * STACK_H; i++) {
      col.setHex(palette[(i * 7) % palette.length]);
      chips.setColorAt(i, col);
    }
    const sx = new Float32Array(STACKS);
    const szz = new Float32Array(STACKS);
    const placeStack = (i: number) => {
      sx[i] = b.minX + 1.5 + rng() * (b.maxX - b.minX - 3);
      szz[i] = b.minZ + 1.5 + rng() * (b.maxZ - b.minZ - 3);
    };
    for (let i = 0; i < STACKS; i++) placeStack(i);
    let collected = 0;

    const m = new Matrix4();
    const q = new Quaternion();
    const e = new Euler();
    const pos = new Vector3();
    const scl = new Vector3();
    const one = new Vector3(1, 1, 1);

    const writeDucks = (t: number) => {
      for (let i = 0; i < DUCKS; i++) {
        e.set(Math.sin(t * 6 + i) * 0.25, Math.atan2(-vz[i], vx[i]), Math.sin(t * 4 + i * 2) * 0.2);
        q.setFromEuler(e);
        const squash = dy[i] < 0.1 ? 0.75 : 1;
        scl.set(sz[i] * (2 - squash), sz[i] * squash, sz[i] * (2 - squash));
        pos.set(dx[i], dy[i] + 0.4 * sz[i], dz[i]);
        m.compose(pos, q, scl);
        bodies.setMatrixAt(i, m);
        beaks.setMatrixAt(i, m);
        eyes.setMatrixAt(i, m);
      }
      bodies.instanceMatrix.needsUpdate = true;
      beaks.instanceMatrix.needsUpdate = true;
      eyes.instanceMatrix.needsUpdate = true;
    };
    const writeChips = (t: number) => {
      for (let s = 0; s < STACKS; s++) {
        for (let k = 0; k < STACK_H; k++) {
          e.set(0, t * 2 + k * 0.4, 0);
          q.setFromEuler(e);
          pos.set(sx[s] + Math.sin(k * 1.7) * 0.05, 0.1 + k * 0.15 + Math.abs(Math.sin(t * 3 + s)) * 0.3, szz[s]);
          m.compose(pos, q, one);
          chips.setMatrixAt(s * STACK_H + k, m);
        }
      }
      chips.instanceMatrix.needsUpdate = true;
    };
    writeDucks(0);
    writeChips(0);

    this.game = {
      animate: (dt) => {
        const t = performance.now() * 0.001;
        for (let i = 0; i < DUCKS; i++) {
          dx[i] += vx[i] * dt;
          dz[i] += vz[i] * dt;
          vy[i] -= 18 * dt;
          dy[i] += vy[i] * dt;
          if (dy[i] < 0) {
            dy[i] = 0;
            vy[i] = 5 + ((i * 13) % 7) * 0.5;
          }
          if (dx[i] < b.minX) (dx[i] = b.minX), (vx[i] = Math.abs(vx[i]));
          if (dx[i] > b.maxX) (dx[i] = b.maxX), (vx[i] = -Math.abs(vx[i]));
          if (dz[i] < b.minZ) (dz[i] = b.minZ), (vz[i] = Math.abs(vz[i]));
          if (dz[i] > b.maxZ) (dz[i] = b.maxZ), (vz[i] = -Math.abs(vz[i]));
        }
        writeDucks(t);
        writeChips(t);
      },
      play: (dt, t) => {
        this.movePlayer(dt, b);
        for (let s = 0; s < STACKS; s++) {
          if ((p.x - sx[s]) ** 2 + (p.z - szz[s]) ** 2 < 1.1) {
            collected++;
            placeStack(s);
          }
        }
        if (this.invuln <= 0) {
          for (let i = 0; i < DUCKS; i++) {
            const r = DUCK_R * sz[i] + 0.35;
            if (dy[i] < 1.2 && (p.x - dx[i]) ** 2 + (p.z - dz[i]) ** 2 < r * r) {
              vx[i] = -vx[i];
              vz[i] = -vz[i];
              vy[i] = 9; // the duck boings away
              this.flop(1, 1.8);
              break;
            }
          }
        }
        return t >= DURATION || collected >= target;
      },
      score: () => Math.min(1, collected / target),
      resultText: (sc) => (sc >= 1 ? `Duck tycoon! ${pct(sc)}` : `Quack. ${collected}/${target} chips — ${pct(sc)}`),
      status: (t) => `🦆 Chips ${collected}/${target}  ⏱ ${Math.max(0, DURATION - t).toFixed(0)}s`,
    };
  }
}
