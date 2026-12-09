// Draws the simulation in 3D with three.js.
// Lucas: this is where the look lives. Every enemy, bullet, gem and coin type is ONE InstancedMesh,
// so the whole scene is about ten draw calls however many things are on screen.
// To use real models later, swap the geometries/materials below and keep the instancing.

import {
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
} from "three";
import { MAX_BULLETS, MAX_ENEMIES, MAX_PICKUPS, WORLD, type Sim } from "./sim";

/** Simulation pixels to three.js units. */
export const S = 1 / 20;
const MAX_PARTS = 300;
const W = WORLD * S;

const PART_COLORS = [new Color(0xff4d64), new Color(0xb84dff), new Color(0xffc83d)];

export class Renderer {
  readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly fog = new Fog(0x0e1118, 50, 100);
  private readonly camera = new PerspectiveCamera(45, 1, 0.5, 200);
  private readonly player = new Group();
  private readonly body: Mesh;
  private readonly enemies: InstancedMesh;
  private readonly bullets: InstancedMesh;
  private readonly gems: InstancedMesh;
  private readonly coins: InstancedMesh;
  private readonly parts: InstancedMesh;

  private readonly dummy = new Object3D();
  private readonly tmp = new Vector3();
  private readonly colRed = new Color(0xff4d64);
  private readonly colElite = new Color(0xb84dff);
  private readonly colFlash = new Color(0xffffff);

  private readonly target = new Vector3(W / 2, 0, W / 2);
  private camDist = 40;
  private shakeAmt = 0;

  // Particles (renderer only: they don't affect the game).
  private readonly pLife = new Float32Array(MAX_PARTS);
  private readonly pPos = new Float32Array(MAX_PARTS * 3);
  private readonly pVel = new Float32Array(MAX_PARTS * 3);
  private readonly pCol = new Uint8Array(MAX_PARTS);
  private pNext = 0;

  constructor(canvas: HTMLCanvasElement, lowPower: boolean) {
    this.gl = new WebGLRenderer({ canvas, antialias: !lowPower, powerPreference: "high-performance" });
    this.gl.setPixelRatio(Math.min(devicePixelRatio, lowPower ? 1.5 : 2));
    this.gl.outputColorSpace = SRGBColorSpace;

    const sc = this.scene;
    sc.background = new Color(0x0e1118);
    sc.fog = this.fog;
    sc.add(new HemisphereLight(0xdfeaff, 0x2a2f45, 2.6));
    const sun = new DirectionalLight(0xffffff, 2.4);
    sun.position.set(10, 25, 8);
    sc.add(sun);

    // Floor with a grid texture drawn on a canvas, so there are no image files to load.
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = "#171b26";
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = "#252c3d";
    g.lineWidth = 3;
    g.strokeRect(0, 0, 128, 128);
    const tex = new CanvasTexture(c);
    tex.wrapS = tex.wrapT = RepeatWrapping;
    tex.repeat.set(W / 3.2, W / 3.2);
    tex.colorSpace = SRGBColorSpace;
    const floor = new Mesh(new PlaneGeometry(W, W), new MeshStandardMaterial({ map: tex, roughness: 1 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(W / 2, 0, W / 2);
    sc.add(floor);

    const wallMat = new MeshStandardMaterial({ color: 0x2a3350, emissive: 0x0d1430 });
    for (const [x, z, w, d] of [
      [W / 2, -0.5, W + 2, 1],
      [W / 2, W + 0.5, W + 2, 1],
      [-0.5, W / 2, 1, W],
      [W + 0.5, W / 2, 1, W],
    ]) {
      const wall = new Mesh(new BoxGeometry(w, 1.6, d), wallMat);
      wall.position.set(x, 0.8, z);
      sc.add(wall);
    }

    // Player: capsule with a visor, plus a cheap blob shadow.
    this.body = new Mesh(new CapsuleGeometry(0.6, 0.6, 4, 12), new MeshStandardMaterial({ color: 0x5ad1ff, emissive: 0x0a3040, roughness: 0.4 }));
    this.body.position.y = 0.95;
    const visor = new Mesh(new BoxGeometry(0.75, 0.25, 0.3), new MeshBasicMaterial({ color: 0xffffff }));
    visor.position.set(0, 1.25, 0.48);
    const blob = new Mesh(new CircleGeometry(0.75, 20), new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35 }));
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.02;
    this.player.add(this.body, visor, blob);
    sc.add(this.player);

    this.enemies = this.instanced(new BoxGeometry(1.1, 1.1, 1.1), new MeshStandardMaterial({ roughness: 0.5, emissive: 0x3a0a12 }), MAX_ENEMIES, true);
    this.bullets = this.instanced(new SphereGeometry(0.25, 8, 6), new MeshBasicMaterial({ color: 0xfff27a }), MAX_BULLETS, false);
    this.gems = this.instanced(new OctahedronGeometry(0.32), new MeshStandardMaterial({ color: 0x7dff8a, emissive: 0x1f7a2a }), MAX_PICKUPS, false);
    this.coins = this.instanced(new CylinderGeometry(0.34, 0.34, 0.08, 14), new MeshStandardMaterial({ color: 0xffc83d, emissive: 0x4a3500, metalness: 0.6, roughness: 0.3 }), MAX_PICKUPS, false);
    this.parts = this.instanced(new BoxGeometry(0.22, 0.22, 0.22), new MeshBasicMaterial(), MAX_PARTS, true);

    this.resize();
  }

  private instanced(geo: BufferGeometry, mat: Material, max: number, colored: boolean) {
    const m = new InstancedMesh(geo, mat, max);
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false; // instances move all over; the default bounds would hide them
    m.count = 0;
    if (colored) for (let i = 0; i < max; i++) m.setColorAt(i, this.colRed);
    this.scene.add(m);
    return m;
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    this.gl.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // Show about the same play area on a phone held upright as on a widescreen PC.
    const half = 19;
    const t = Math.tan((this.camera.fov * Math.PI) / 360);
    this.camDist = Math.min(80, this.camera.aspect >= 1 ? half / t : half / (t * this.camera.aspect));
    // Fog only past the edge of the screen, so the play area stays bright.
    this.fog.near = this.camDist * 1.15;
    this.fog.far = this.camDist * 2.4;
  }

  shake(amount: number) {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  burst(x: number, y: number, color: 0 | 1 | 2, count: number) {
    for (let n = 0; n < count; n++) {
      const i = this.pNext;
      this.pNext = (i + 1) % MAX_PARTS;
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 6;
      this.pLife[i] = 0.5 + Math.random() * 0.3;
      this.pPos.set([x * S, 0.6, y * S], i * 3);
      this.pVel.set([Math.cos(a) * sp, 4 + Math.random() * 5, Math.sin(a) * sp], i * 3);
      this.pCol[i] = color;
    }
  }

  /** Screen position (CSS pixels) of a point in simulation space. */
  toScreen(x: number, y: number, out: { x: number; y: number }) {
    this.tmp.set(x * S, 1.6, y * S).project(this.camera);
    out.x = ((this.tmp.x + 1) / 2) * innerWidth;
    out.y = ((1 - this.tmp.y) / 2) * innerHeight;
  }

  render(sim: Sim, dt: number, t: number) {
    const d = this.dummy;

    // Camera: smooth follow, tilted, with shake.
    const k = 1 - Math.exp(-dt * 8);
    this.target.x += (sim.px * S - this.target.x) * k;
    this.target.z += (sim.py * S - this.target.z) * k;
    const sh = this.shakeAmt;
    this.shakeAmt = Math.max(0, sh - dt * 2.5);
    this.camera.position.set(
      this.target.x + (Math.random() - 0.5) * sh,
      this.camDist * 0.82 + (Math.random() - 0.5) * sh,
      this.target.z + this.camDist * 0.57,
    );
    this.camera.lookAt(this.target);

    // Player
    this.player.position.set(sim.px * S, 0, sim.py * S);
    this.player.rotation.y = Math.atan2(sim.faceX, sim.faceY);
    this.body.position.y = 0.95 + Math.abs(Math.sin(t * 10)) * 0.08;
    this.player.visible = sim.invuln <= 0 || Math.floor(t * 20) % 2 === 0;

    // Enemies
    let n = 0;
    for (let i = 0; i < MAX_ENEMIES; i++) {
      if (!sim.ealive[i]) continue;
      const elite = sim.eelite[i] === 1;
      const sc = elite ? 2.2 : 1;
      const x = sim.ex[i] * S;
      const z = sim.ey[i] * S;
      d.position.set(x, 0.55 * sc + Math.abs(Math.sin(t * 8 + i)) * 0.25, z);
      d.rotation.set(0, Math.atan2(sim.px * S - x, sim.py * S - z), 0);
      d.scale.setScalar(sc);
      d.updateMatrix();
      this.enemies.setMatrixAt(n, d.matrix);
      this.enemies.setColorAt(n, sim.eflash[i] > 0 ? this.colFlash : elite ? this.colElite : this.colRed);
      n++;
    }
    this.enemies.count = n;
    this.enemies.instanceMatrix.needsUpdate = true;
    this.enemies.instanceColor!.needsUpdate = true;

    // Bullets
    n = 0;
    d.rotation.set(0, 0, 0);
    d.scale.setScalar(1);
    for (let i = 0; i < MAX_BULLETS; i++) {
      if (!sim.balive[i]) continue;
      d.position.set(sim.bx[i] * S, 0.9, sim.by[i] * S);
      d.updateMatrix();
      this.bullets.setMatrixAt(n++, d.matrix);
    }
    this.bullets.count = n;
    this.bullets.instanceMatrix.needsUpdate = true;

    // Gems and coins
    let g = 0;
    let c = 0;
    for (let i = 0; i < MAX_PICKUPS; i++) {
      if (!sim.kalive[i]) continue;
      const bob = 0.45 + Math.sin(t * 4 + i) * 0.12;
      d.position.set(sim.kx[i] * S, bob, sim.ky[i] * S);
      if (sim.kcoin[i]) {
        d.rotation.set(Math.PI / 2, 0, t * 4 + i);
        d.updateMatrix();
        this.coins.setMatrixAt(c++, d.matrix);
      } else {
        d.rotation.set(0, t * 3 + i, 0);
        d.updateMatrix();
        this.gems.setMatrixAt(g++, d.matrix);
      }
    }
    this.gems.count = g;
    this.coins.count = c;
    this.gems.instanceMatrix.needsUpdate = true;
    this.coins.instanceMatrix.needsUpdate = true;

    // Particles
    n = 0;
    d.rotation.set(0, 0, 0);
    for (let i = 0; i < MAX_PARTS; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      const o = i * 3;
      this.pVel[o + 1] -= 18 * dt;
      this.pPos[o] += this.pVel[o] * dt;
      this.pPos[o + 1] = Math.max(0.1, this.pPos[o + 1] + this.pVel[o + 1] * dt);
      this.pPos[o + 2] += this.pVel[o + 2] * dt;
      d.position.set(this.pPos[o], this.pPos[o + 1], this.pPos[o + 2]);
      d.scale.setScalar(Math.max(0.01, this.pLife[i] * 1.6));
      d.updateMatrix();
      this.parts.setMatrixAt(n, d.matrix);
      this.parts.setColorAt(n, PART_COLORS[this.pCol[i]]);
      n++;
    }
    this.parts.count = n;
    this.parts.instanceMatrix.needsUpdate = true;
    if (this.parts.instanceColor) this.parts.instanceColor.needsUpdate = true;

    this.gl.render(this.scene, this.camera);
  }
}
