import { Color, CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4, Object3D, PlaneGeometry, Scene, Vector3, DoubleSide } from "three";
import { toon, PALETTE } from "./materials";

export interface Effects {
  coinBurst(pos: Vector3, count?: number): void;
  confetti(pos: Vector3): void;
  update(dt: number): void;
}

interface Pool { mesh: InstancedMesh; n: number; next: number; life: Float32Array; pos: Float32Array; vel: Float32Array; rot: Float32Array; spin: Float32Array; drag: number; gravity: number; ttl: number }

function makePool(mesh: InstancedMesh, n: number, drag: number, gravity: number, ttl: number): Pool {
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  const zero = new Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < n; i++) mesh.setMatrixAt(i, zero);
  mesh.count = n;
  return { mesh, n, next: 0, life: new Float32Array(n), pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), rot: new Float32Array(n * 3), spin: new Float32Array(n * 3), drag, gravity, ttl };
}

export function createEffects(scene: Scene, quality: "low" | "high"): Effects {
  const nCoins = quality === "high" ? 240 : 120, nConf = quality === "high" ? 400 : 200;
  const coinGeo = new CylinderGeometry(0.12, 0.12, 0.03, 12);
  const coins = makePool(new InstancedMesh(coinGeo, toon(PALETTE.gold, { emissive: 0x3a2a00 }), nCoins), nCoins, 0.4, 14, 1.6);
  const confGeo = new PlaneGeometry(0.1, 0.16);
  const confMesh = new InstancedMesh(confGeo, toon(0xffffff, { key: "confetti" }), nConf);
  confMesh.material = toon(0xffffff, { key: "confetti-ds" });
  confMesh.material.side = DoubleSide;
  const cols = [0xff3fbf, 0x3ff6ff, 0xfff35c, 0x7dff5c, 0xff8c1a, 0xffffff].map((c) => new Color(c));
  for (let i = 0; i < nConf; i++) confMesh.setColorAt(i, cols[i % cols.length]);
  const conf = makePool(confMesh, nConf, 2.5, 4, 3);
  scene.add(coins.mesh, conf.mesh);

  const dummy = new Object3D();

  function spawn(p: Pool, at: Vector3, speed: number, up: number) {
    const i = p.next; p.next = (p.next + 1) % p.n;
    p.life[i] = p.ttl * (0.7 + Math.random() * 0.3);
    p.pos[i * 3] = at.x; p.pos[i * 3 + 1] = at.y; p.pos[i * 3 + 2] = at.z;
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7);
    p.vel[i * 3] = Math.cos(a) * s; p.vel[i * 3 + 1] = up * (0.6 + Math.random() * 0.6); p.vel[i * 3 + 2] = Math.sin(a) * s;
    for (let k = 0; k < 3; k++) { p.rot[i * 3 + k] = Math.random() * 6; p.spin[i * 3 + k] = (Math.random() - 0.5) * 16; }
  }

  function step(p: Pool, dt: number) {
    let any = false;
    for (let i = 0; i < p.n; i++) {
      if (p.life[i] <= 0) continue;
      any = true;
      p.life[i] -= dt;
      const j = i * 3;
      p.vel[j + 1] -= p.gravity * dt;
      const d = Math.max(0, 1 - p.drag * dt);
      p.vel[j] *= d; p.vel[j + 2] *= d; if (p.drag > 1) p.vel[j + 1] *= d;
      p.pos[j] += p.vel[j] * dt; p.pos[j + 1] += p.vel[j + 1] * dt; p.pos[j + 2] += p.vel[j + 2] * dt;
      if (p.pos[j + 1] < 0.03) { p.pos[j + 1] = 0.03; p.vel[j + 1] *= -0.35; p.vel[j] *= 0.6; p.vel[j + 2] *= 0.6; }
      for (let k = 0; k < 3; k++) p.rot[j + k] += p.spin[j + k] * dt;
      const s = p.life[i] <= 0 ? 0 : Math.min(1, p.life[i] * 3);
      dummy.position.set(p.pos[j], p.pos[j + 1], p.pos[j + 2]);
      dummy.rotation.set(p.rot[j], p.rot[j + 1], p.rot[j + 2]);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      p.mesh.setMatrixAt(i, dummy.matrix);
    }
    if (any) p.mesh.instanceMatrix.needsUpdate = true;
    p.mesh.visible = any;
  }

  coins.mesh.visible = false; conf.mesh.visible = false;
  return {
    coinBurst(pos, count = 24) { for (let i = 0; i < count; i++) spawn(coins, pos, 4, 7); coins.mesh.visible = true; },
    confetti(pos) { for (let i = 0; i < 80; i++) spawn(conf, pos, 5, 6); conf.mesh.visible = true; },
    update(dt) { step(coins, dt); step(conf, dt); },
  };
}
