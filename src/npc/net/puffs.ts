// Cartoon puffs (no blood, ever): white balls that swell and shrink away. One InstancedMesh, ring-buffered.
import { DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, SphereGeometry, type Scene } from "three";

const N = 64;

export function createPuffs(scene: Scene) {
  const mesh = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicMaterial({ color: 0xf4f4f4 }), N);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  const life = new Float32Array(N), size = new Float32Array(N), pos = new Float32Array(N * 3), vel = new Float32Array(N * 3);
  const m = new Matrix4(), zero = new Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < N; i++) mesh.setMatrixAt(i, zero);
  scene.add(mesh);
  let next = 0, live = false;

  return {
    /** `count` balls of about radius r around (x, y, z). */
    puff(x: number, y: number, z: number, r: number, count = 6) {
      for (let k = 0; k < count; k++) {
        const i = next; next = (next + 1) % N;
        life[i] = 1; size[i] = r * (0.5 + Math.random() * 0.5);
        pos[i * 3] = x + (Math.random() - 0.5) * r; pos[i * 3 + 1] = y + (Math.random() - 0.5) * r * 0.6; pos[i * 3 + 2] = z + (Math.random() - 0.5) * r;
        vel[i * 3] = (Math.random() - 0.5) * r * 4; vel[i * 3 + 1] = r * (1 + Math.random()); vel[i * 3 + 2] = (Math.random() - 0.5) * r * 4;
      }
      live = true;
    },
    update(dt: number) {
      if (!live) return;
      live = false;
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt * 2.2;
        if (life[i] <= 0) { mesh.setMatrixAt(i, zero); continue; }
        live = true;
        for (let a = 0; a < 3; a++) pos[i * 3 + a] += vel[i * 3 + a] * dt;
        const s = size[i] * Math.sin((1 - life[i]) * Math.PI);
        mesh.setMatrixAt(i, m.makeScale(s, s, s).setPosition(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
