// Combat effects, all pooled (no per-frame allocation): tracer streaks, muzzle flashes and cartoon hit puffs
// (dust, stars, the odd tooth or coin, firework confetti). Never blood. Three draw calls in total.

import { AdditiveBlending, BoxGeometry, Color, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, OctahedronGeometry, Quaternion, Vector3, type BufferGeometry, type Scene } from "three";

export type PuffKind = "dust" | "stars" | "tooth" | "coin" | "spark" | "smoke" | "flash" | "confetti";

const TRACERS = 48;
const TRACER_SPEED = 240; // m/s
const TRACER_LEN = 3.5;
const NEON = [0xff3fa4, 0x3ff3ff, 0xffe14a, 0x7dff5a, 0xb46bff];

const m4 = new Matrix4();
const q = new Quaternion();
const v = new Vector3();
const s = new Vector3();
const Z = new Vector3(0, 0, 1);
const col = new Color();
const ZERO = new Matrix4().makeScale(0, 0, 0);

/** A pool of particles on one InstancedMesh: shrink-out instead of fading (toon look, no sorting). */
function pool(scene: Scene, geo: BufferGeometry, n: number) {
  const mesh = new InstancedMesh(geo, new MeshBasicMaterial({ toneMapped: false }), n);
  mesh.frustumCulled = false;
  for (let i = 0; i < n; i++) { mesh.setMatrixAt(i, ZERO); mesh.setColorAt(i, col.set(0xffffff)); }
  scene.add(mesh);
  const P = new Float32Array(n * 3), V = new Float32Array(n * 3);
  const life = new Float32Array(n), max = new Float32Array(n), size = new Float32Array(n), grav = new Float32Array(n), spin = new Float32Array(n);
  let next = 0, live = 0;
  return {
    spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, sz: number, t: number, g: number, color: number) {
      const i = next;
      next = (next + 1) % n;
      P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      V[i * 3] = vx; V[i * 3 + 1] = vy; V[i * 3 + 2] = vz;
      life[i] = max[i] = t; size[i] = sz; grav[i] = g; spin[i] = Math.random() * 6;
      mesh.setColorAt(i, col.set(color));
      mesh.instanceColor!.needsUpdate = true;
      live = n;
    },
    update(dt: number) {
      if (!live) return;
      let any = 0;
      for (let i = 0; i < n; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) { mesh.setMatrixAt(i, ZERO); continue; }
        any++;
        const k = i * 3;
        V[k + 1] -= grav[i] * dt;
        const drag = Math.exp(-dt * 3);
        V[k] *= drag; V[k + 2] *= drag;
        P[k] += V[k] * dt; P[k + 1] = Math.max(0.03, P[k + 1] + V[k + 1] * dt); P[k + 2] += V[k + 2] * dt;
        const f = life[i] / max[i];
        // Pop in fast, shrink out.
        const sc = size[i] * Math.min(1, (1 - f) * 8) * (0.25 + 0.75 * f);
        spin[i] += dt * 9;
        q.setFromAxisAngle(v.set(0.3, 1, 0.2).normalize(), spin[i]);
        mesh.setMatrixAt(i, m4.compose(v.set(P[k], P[k + 1], P[k + 2]), q, s.set(sc, sc, sc)));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (!any) live = 0;
    },
  };
}

export function createCombatFx(scene: Scene) {
  const blobs = pool(scene, new IcosahedronGeometry(0.5, 0), 160);
  const bits = pool(scene, new OctahedronGeometry(0.5, 0), 220);

  // Tracers: a bright streak that races from muzzle to impact.
  const tracers = new InstancedMesh(new BoxGeometry(0.045, 0.045, 1).translate(0, 0, -0.5), new MeshBasicMaterial({ toneMapped: false, blending: AdditiveBlending, transparent: true, depthWrite: false }), TRACERS);
  tracers.frustumCulled = false;
  for (let i = 0; i < TRACERS; i++) { tracers.setMatrixAt(i, ZERO); tracers.setColorAt(i, col.set(0xffffff)); }
  scene.add(tracers);
  const TA = new Float32Array(TRACERS * 3), TU = new Float32Array(TRACERS * 3), TD = new Float32Array(TRACERS), TS = new Float32Array(TRACERS), TW = new Float32Array(TRACERS);
  let tNext = 0, tLive = 0;

  const rnd = (a: number) => (Math.random() - 0.5) * a;

  return {
    tracer(ax: number, ay: number, az: number, bx: number, by: number, bz: number, color = 0xfff1a8, width = 1) {
      const d = Math.hypot(bx - ax, by - ay, bz - az);
      if (d < 0.5) return;
      const i = tNext;
      tNext = (tNext + 1) % TRACERS;
      TA[i * 3] = ax; TA[i * 3 + 1] = ay; TA[i * 3 + 2] = az;
      TU[i * 3] = (bx - ax) / d; TU[i * 3 + 1] = (by - ay) / d; TU[i * 3 + 2] = (bz - az) / d;
      TD[i] = d; TS[i] = 0; TW[i] = width;
      tracers.setColorAt(i, col.set(color));
      tracers.instanceColor!.needsUpdate = true;
      tLive = TRACERS;
    },
    muzzle(x: number, y: number, z: number, big = false) {
      blobs.spawn(x, y, z, 0, 0, 0, big ? 0.55 : 0.32, 0.06, 0, 0xfff3a0);
      bits.spawn(x, y, z, rnd(2), 1 + rnd(1), rnd(2), 0.12, 0.12, 0, 0xffc93f);
    },
    /** Cartoon hit puffs: dust and stars on people, sparks on cars and walls. */
    puff(x: number, y: number, z: number, kind: PuffKind, n = 6, dx = 0, dz = 0) {
      for (let k = 0; k < n; k++) {
        const vx = dx * 2 + rnd(3), vy = 1.5 + Math.random() * 2, vz = dz * 2 + rnd(3);
        switch (kind) {
          case "dust": blobs.spawn(x + rnd(0.2), y + rnd(0.2), z + rnd(0.2), vx * 0.5, vy * 0.4, vz * 0.5, 0.28 + Math.random() * 0.2, 0.35, -0.5, 0xf2e9ff); break;
          case "smoke": blobs.spawn(x + rnd(0.6), y, z + rnd(0.6), rnd(0.6), 0.8 + Math.random(), rnd(0.6), 0.6 + Math.random() * 0.4, 1.1, -0.3, 0x8a7fa8); break;
          case "stars": bits.spawn(x, y, z, vx, vy, vz, 0.16, 0.5, 7, k % 2 ? 0xffe14a : 0xffffff); break;
          case "tooth": bits.spawn(x, y, z, vx, vy + 1, vz, 0.09, 0.9, 12, 0xfffdf2); break;
          case "coin": bits.spawn(x, y, z, vx, vy + 1.5, vz, 0.13, 1.0, 12, 0xffc21a); break;
          case "spark": bits.spawn(x, y, z, vx * 1.5, vy, vz * 1.5, 0.07, 0.3, 9, 0xffa53f); break;
          case "confetti": bits.spawn(x, y, z, rnd(14), 3 + Math.random() * 7, rnd(14), 0.16, 1.2 + Math.random() * 0.5, 6, NEON[k % NEON.length]); break;
          case "flash": blobs.spawn(x, y, z, 0, 0, 0, 0.5, 0.08, 0, 0xfff3a0); break;
        }
      }
    },
    /** Firework launcher impact: flash, neon confetti, a ring of smoke. */
    boom(x: number, y: number, z: number, r: number) {
      blobs.spawn(x, y + 0.5, z, 0, 0, 0, r * 0.9, 0.22, 0, 0xfffbe0);
      blobs.spawn(x, y + 0.5, z, 0, 1, 0, r * 0.6, 0.35, 0, 0xff3fa4);
      this.puff(x, y + 0.6, z, "confetti", 40);
      this.puff(x, y + 0.2, z, "smoke", 12);
      this.puff(x, y + 0.6, z, "stars", 10);
    },
    update(dt: number) {
      blobs.update(dt);
      bits.update(dt);
      if (!tLive) return;
      let any = 0;
      for (let i = 0; i < TRACERS; i++) {
        if (TS[i] < 0) continue;
        const d = TD[i];
        if (d <= 0) continue;
        TS[i] += TRACER_SPEED * dt;
        const head = Math.min(TS[i], d), tail = Math.max(0, TS[i] - TRACER_LEN);
        if (tail >= d) { TD[i] = 0; tracers.setMatrixAt(i, ZERO); continue; }
        any++;
        const k = i * 3;
        v.set(TA[k] + TU[k] * head, TA[k + 1] + TU[k + 1] * head, TA[k + 2] + TU[k + 2] * head);
        q.setFromUnitVectors(Z, s.set(TU[k], TU[k + 1], TU[k + 2]));
        tracers.setMatrixAt(i, m4.compose(v, q, s.set(TW[i], TW[i], head - tail)));
      }
      tracers.instanceMatrix.needsUpdate = true;
      if (!any) tLive = 0;
    },
  };
}

export type CombatFx = ReturnType<typeof createCombatFx>;
