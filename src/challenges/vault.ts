// "Vault Run": sneak through the back-of-house vault, carry cash bags out to the van door while
// rotating security cameras sweep vision cones. Getting seen sounds the alarm: you drop a bag and lose time.

import { BoxGeometry, BufferGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, MeshBasicMaterial, SphereGeometry } from "three";
import { ARENA, CHALLENGE_NAMES } from "../../shared/layout";
import { ChallengeBase, pct, type Bounds, type Game } from "./common";
import type { ChallengeCtx } from "./index";

const CARRY_MAX = 2;
const PENALTY = 4; // seconds lost when seen
const SHELF_H = 1.1;
const HEAD_Y = 2.6; // camera head height

export class VaultRun extends ChallengeBase {
  protected game: Game;

  constructor(ctx: ChallengeCtx) {
    super(ctx, CHALLENGE_NAMES.vault);
    const rng = this.rng;
    const p = ctx.player;
    const emg = ctx.emergency;
    const b: Bounds = { minX: ARENA.minX + 0.6, maxX: ARENA.maxX - 0.6, minZ: -11.4, maxZ: 11.4 };
    const duration = emg ? 50 : 55;
    const total = emg ? 9 : 8;
    const exit = { x: 42, z: 0 };

    // ---- room: dark tiled floor, vault walls, shelving rows (solid boxes) ----
    // Shelves are waist-high so the job camera (behind and above the runner) always sees over them.
    const floor = this.mesh(this.geo(new BoxGeometry(30, 0.1, 24)), this.toon(0x2b2440));
    floor.position.set(55, 0.02, 0);
    const wallM = this.toon(0x5a4a6e);
    for (const [x, z, sx, sz] of [
      [55, -12, 30, 0.4],
      [55, 12, 30, 0.4],
      [70, 0, 0.4, 24],
    ] as const) {
      const w = this.mesh(this.geo(new BoxGeometry(sx, 1.6, sz)), wallM);
      w.position.set(x, 0.8, z);
    }
    // van door at the exit
    const door = this.mesh(this.geo(new BoxGeometry(0.3, 2.4, 3)), this.toon(0xf2b632, 0x3a2a00));
    door.position.set(40.3, 1.2, 0);
    const mat = this.mesh(this.geo(new BoxGeometry(2.4, 0.06, 3)), this.toon(0x7a1730));
    mat.position.set(41.4, 0.06, 0);

    const shelves: { x: number; z: number; hx: number; hz: number }[] = [];
    const shelfM = this.toon(0x8a6a3a);
    const goldM = this.toon(0xf2c94c, 0x3a2a00);
    for (const [x, z, hx, hz] of [
      [50, -6, 0.6, 3.5],
      [50, 6.5, 0.6, 3],
      [57, 0, 0.6, 4],
      [63, -7, 0.6, 3],
      [63, 6, 0.6, 3.5],
    ] as const) {
      shelves.push({ x, z, hx, hz });
      const s = this.mesh(this.geo(new BoxGeometry(hx * 2, SHELF_H, hz * 2)), shelfM);
      s.position.set(x, SHELF_H / 2, z);
      // gold bars on the shelf
      for (let i = 0; i < 3; i++) {
        const g = this.mesh(this.geo(new BoxGeometry(0.5, 0.25, 0.9)), goldM);
        g.position.set(x, SHELF_H + 0.13, z - hz + 0.8 + i * ((hz * 2 - 1.6) / 2));
      }
    }
    const blocked = (x: number, z: number, r: number) => shelves.some((s) => Math.abs(x - s.x) < s.hx + r && Math.abs(z - s.z) < s.hz + r);

    // ---- cash bags ----
    const bagG = this.geo(new SphereGeometry(0.42, 12, 8));
    bagG.scale(1, 0.85, 1);
    const knotG = this.geo(new CylinderGeometry(0.08, 0.16, 0.22, 8));
    const bagM = this.toon(0x5f8f4e);
    const knotM = this.toon(0x3f6a34);
    const bags: { g: Group; x: number; z: number; state: "floor" | "carried" | "out" }[] = [];
    for (let i = 0; i < total; i++) {
      let x = 0, z = 0;
      for (let k = 0; k < 40; k++) {
        x = 48 + rng() * 20;
        z = -10 + rng() * 20;
        if (!blocked(x, z, 0.8) && !bags.some((o) => Math.hypot(o.x - x, o.z - z) < 3)) break;
      }
      const g = new Group();
      this.mesh(bagG, bagM, g).position.y = 0.4;
      this.mesh(knotG, knotM, g).position.y = 0.82;
      g.position.set(x, 0, z);
      this.root.add(g);
      bags.push({ g, x, z, state: "floor" });
    }

    // ---- security cameras with sweeping vision cones ----
    const range = emg ? 9 : 8;
    const half = emg ? 0.42 : 0.36;
    // Floor footprint of the cone (exactly the detection area) plus a see-through "light" volume from
    // the lens down to it. Unlit, unfogged, not tone-mapped, drawn after the room so it's always readable.
    const coneG = this.geo(new CircleGeometry(range, 24, -half, half * 2));
    coneG.rotateX(-Math.PI / 2);
    const beamG = this.geo(new BufferGeometry());
    {
      const v: number[] = [];
      const n = 16;
      for (let i = 0; i < n; i++) {
        const a0 = -half + (half * 2 * i) / n, a1 = -half + (half * 2 * (i + 1)) / n;
        v.push(0, HEAD_Y, 0, Math.cos(a0) * range, 0, -Math.sin(a0) * range, Math.cos(a1) * range, 0, -Math.sin(a1) * range);
      }
      // the two flat side walls of the wedge
      for (const a of [-half, half]) v.push(0, HEAD_Y, 0, 0, 0, 0, Math.cos(a) * range, 0, -Math.sin(a) * range);
      beamG.setAttribute("position", new Float32BufferAttribute(v, 3));
    }
    const coneMat = (color: number, opacity: number) =>
      new MeshBasicMaterial({ color, transparent: true, opacity, side: DoubleSide, depthWrite: false, toneMapped: false, fog: false });
    const coneOk = coneMat(0xffe94a, 0.5);
    const coneBad = coneMat(0xff2a3a, 0.6);
    const beamOk = this.track(coneMat(0xffe94a, 0.13));
    const beamBad = this.track(coneMat(0xff2a3a, 0.2));
    this.track(coneOk);
    this.track(coneBad);
    const camBodyG = this.geo(new BoxGeometry(0.7, 0.35, 0.35));
    const postG = this.geo(new CylinderGeometry(0.08, 0.08, 2.6, 6));
    const camM = this.toon(0xdedede);
    const ledM = this.toon(0xff3040, 0xff0000);
    const ledG = this.geo(new SphereGeometry(0.07, 6, 4));
    const camSpots: [number, number, number, number][] = [
      // x, z, centre angle (XZ, atan2(-dz, dx)), sweep amplitude
      [54, -11.5, -Math.PI / 2 - 0.0, 0.9],
      [60, 11.5, Math.PI / 2, 0.9],
      [69.5, 0, Math.PI, 0.8],
      [46, 11.5, Math.PI / 2 - 0.3, 0.7],
    ];
    if (emg) camSpots.push([66.5, -11.5, -Math.PI / 2 - 0.4, 0.8]);
    const cams = camSpots.map(([x, z, a0, amp], i) => {
      const g = new Group();
      g.position.set(x, 0, z);
      this.root.add(g);
      this.mesh(postG, camM, g).position.y = 1.3;
      const head = new Group();
      head.position.y = HEAD_Y;
      g.add(head);
      this.mesh(camBodyG, camM, head).position.x = 0.2;
      this.mesh(ledG, ledM, head).position.set(0.56, 0.08, 0);
      // cone/beam hang off a pivot that turns with the head; scale 1, not culled (the wedge's bounds
      // are cheap and it is often partly off-screen), rendered after opaque geometry.
      const pivot = new Group();
      g.add(pivot);
      const cone = this.mesh(coneG, coneOk, pivot);
      cone.position.y = 0.11;
      const beam = this.mesh(beamG, beamOk, pivot);
      for (const m of [cone, beam]) {
        m.frustumCulled = false;
        m.renderOrder = 5;
      }
      return { x, z, a0, amp, a: a0, phase: rng() * 6.28 + i, speed: (emg ? 0.75 : 0.55) + rng() * 0.2, head, pivot, cone, beam, sees: false };
    });

    let carried = 0;
    let out = 0;
    let timeLeft = duration;
    let alarm = 0;
    let seenCount = 0;
    const inView = (c: (typeof cams)[number], x: number, z: number) => {
      const dx = x - c.x;
      const dz = z - c.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.3) return false;
      let da = Math.atan2(-dz, dx) - c.a;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      return Math.abs(da) < half;
    };
    const seenBy = (x: number, z: number) => cams.some((c) => inView(c, x, z));

    this.game = {
      animate: (dt, t) => {
        for (const c of cams) {
          c.a = c.a0 + Math.sin(t * c.speed + c.phase) * c.amp;
          c.pivot.rotation.y = c.a;
          c.sees = inView(c, p.x, p.z);
          c.head.rotation.y = c.a;
          // red while you're being spotted (alarm), or the moment you step into this camera's view
          const hot = alarm > 0 || c.sees;
          c.cone.material = hot ? coneBad : coneOk;
          c.beam.material = hot ? beamBad : beamOk;
        }
        for (const bg of bags) {
          if (bg.state === "floor") bg.g.rotation.y += dt * 0.8;
          else if (bg.state === "carried") {
            const k = bags.filter((o) => o.state === "carried").indexOf(bg);
            bg.g.position.set(p.x - Math.sin(p.ry) * 0.5, 1.0 + k * 0.55, p.z - Math.cos(p.ry) * 0.5);
          }
        }
      },
      play: (dt) => {
        timeLeft -= dt;
        if (alarm > 0) alarm -= dt;
        const ox = p.x, oz = p.z;
        this.movePlayer(dt, b, 5.2);
        if (blocked(p.x, p.z, 0.4)) {
          if (!blocked(p.x, oz, 0.4)) p.z = oz;
          else if (!blocked(ox, p.z, 0.4)) p.x = ox;
          else (p.x = ox), (p.z = oz);
        }
        // pick up
        if (carried < CARRY_MAX)
          for (const bg of bags)
            if (bg.state === "floor" && Math.hypot(bg.x - p.x, bg.z - p.z) < 1.1) {
              bg.state = "carried";
              carried++;
              if (carried >= CARRY_MAX) break;
            }
        // drop off at the van
        if (carried > 0 && Math.hypot(p.x - exit.x, p.z - exit.z) < 2.2) {
          for (const bg of bags)
            if (bg.state === "carried") {
              bg.state = "out";
              bg.g.visible = false;
              out++;
            }
          carried = 0;
        }
        // cameras
        if (this.invuln <= 0 && seenBy(p.x, p.z)) {
          seenCount++;
          alarm = 1.6;
          timeLeft -= PENALTY;
          this.setBig("SPOTTED!", 56);
          const lost = bags.find((o) => o.state === "carried");
          if (lost) {
            lost.state = "floor";
            lost.g.position.set(lost.x, 0, lost.z);
            carried--;
          }
          this.flop(0.6, 2.2);
        } else if (alarm <= 0) this.setBig("");
        return out >= total || timeLeft <= 0;
      },
      score: () => out / total,
      status: () => `Bags out ${out}/${total} · carrying ${carried}/${CARRY_MAX} · ${Math.max(0, Math.ceil(timeLeft))} s${alarm > 0 ? " · ALARM" : ""}`,
      resultText: (s) => (s >= 1 ? "Clean job. Every bag out." : `${out} bags out · ${pct(s)}${seenCount ? ` · seen ${seenCount}x` : ""}`),
    };
  }
}
