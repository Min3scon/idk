// "Chip Courier": carry a chip case through the busy back corridors to three drop points in order
// before time runs out, dodging rolling service carts and walking staff.

import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, MeshBasicMaterial, SphereGeometry } from "three";
import { ARENA, CHALLENGE_NAMES } from "../../shared/layout";
import { ChallengeBase, pct, type Bounds, type Game } from "./common";
import type { ChallengeCtx } from "./index";

const DROPS = [
  { x: 53, z: -10, label: "Cage" },
  { x: 66, z: 8, label: "High-limit room" },
  { x: 46, z: 11, label: "Count room" },
];

interface Mover {
  g: Group;
  r: number;
  ax: number; az: number; bx: number; bz: number;
  speed: number;
  t: number;
}

export class CourierRun extends ChallengeBase {
  protected game: Game;

  constructor(ctx: ChallengeCtx) {
    super(ctx, CHALLENGE_NAMES.courier);
    const rng = this.rng;
    const p = ctx.player;
    const emg = ctx.emergency;
    const b: Bounds = { minX: ARENA.minX + 0.6, maxX: ARENA.maxX - 0.6, minZ: ARENA.minZ + 2.6, maxZ: ARENA.maxZ - 2.6 };
    const limit = emg ? 38 : 42;

    // ---- back corridor: concrete floor with painted lanes ----
    const floor = this.mesh(this.geo(new BoxGeometry(30, 0.1, 26)), this.toon(0x4a4458));
    floor.position.set(55, 0.02, 0);
    const laneM = this.toon(0xf2b632);
    for (const z of [-5, 0, 5]) {
      const l = this.mesh(this.geo(new BoxGeometry(28, 0.04, 0.15)), laneM);
      l.position.set(55, 0.08, z);
    }
    const wallM = this.toon(0x6a5f80);
    for (const [x, z, sx, sz] of [
      [55, -13, 30, 0.4],
      [55, 13, 30, 0.4],
      [70, 0, 0.4, 26],
    ] as const) {
      const w = this.mesh(this.geo(new BoxGeometry(sx, 1.4, sz)), wallM);
      w.position.set(x, 0.7, z);
    }

    // ---- drop points: a numbered pad + a light beacon on the active one ----
    const padG = this.geo(new CylinderGeometry(1.3, 1.3, 0.08, 24));
    const padIdle = this.toon(0x7a1730);
    const padNext = this.toon(0xf2b632, 0x4a3000);
    const padDone = this.toon(0x2f7d5a);
    const pads = DROPS.map((d) => {
      const m = this.mesh(padG, padIdle);
      m.position.set(d.x, 0.06, d.z);
      return m;
    });
    const beaconM = new MeshBasicMaterial({ color: 0xf2b632, transparent: true, opacity: 0.25, depthWrite: false });
    this.track(beaconM);
    const beacon = this.mesh(this.geo(new CylinderGeometry(0.35, 0.6, 8, 16, 1, true)), beaconM);

    // ---- the chip case the player carries ----
    const caseG = new Group();
    this.mesh(this.geo(new BoxGeometry(0.6, 0.4, 0.18)), this.toon(0x1b0f2e), caseG);
    this.mesh(this.geo(new BoxGeometry(0.3, 0.06, 0.06)), this.toon(0xc0c0c0), caseG).position.y = 0.25;
    this.root.add(caseG);

    // ---- traffic: service carts on lanes, staff walking across ----
    const cartBody = this.geo(new BoxGeometry(1.6, 0.8, 0.9));
    const cartTop = this.geo(new BoxGeometry(1.5, 0.08, 0.8));
    const wheelG = this.geo(new SphereGeometry(0.14, 8, 6));
    const cartM = this.toon(0xd9d4c7);
    const linenM = this.toon(0xfff1d6);
    const darkM = this.toon(0x222222);
    const staffG = this.geo(new CapsuleGeometry(0.32, 0.9, 4, 10));
    const headG = this.geo(new SphereGeometry(0.26, 12, 8));
    const vestM = this.toon(0x7a1730);
    const skinM = this.toon(0xe0b48a);
    const movers: Mover[] = [];
    const nCarts = emg ? 6 : 5;
    for (let i = 0; i < nCarts; i++) {
      const g = new Group();
      this.mesh(cartBody, cartM, g).position.y = 0.6;
      this.mesh(cartTop, linenM, g).position.y = 1.05;
      for (const [wx, wz] of [[-0.6, -0.35], [0.6, -0.35], [-0.6, 0.35], [0.6, 0.35]]) this.mesh(wheelG, darkM, g).position.set(wx, 0.14, wz);
      this.root.add(g);
      const z = [-7.5, -2.5, 2.5, 7.5, -2.5, 7.5][i];
      movers.push({ g, r: 0.9, ax: 44, az: z, bx: 68, bz: z, speed: (emg ? 5.5 : 4.5) + rng() * 1.5, t: rng() });
    }
    const nStaff = emg ? 5 : 4;
    for (let i = 0; i < nStaff; i++) {
      const g = new Group();
      this.mesh(staffG, vestM, g).position.y = 0.8;
      this.mesh(headG, skinM, g).position.y = 1.65;
      this.root.add(g);
      const x = 48 + i * (18 / nStaff) + rng() * 2;
      movers.push({ g, r: 0.45, ax: x, az: -11, bx: x + (rng() - 0.5) * 4, bz: 11, speed: 2.4 + rng() * 0.8, t: rng() });
    }
    const pos = (m: Mover) => {
      const len = Math.hypot(m.bx - m.ax, m.bz - m.az);
      const u = (m.t * m.speed) / len;
      const k = u % 2 < 1 ? u % 1 : 1 - (u % 1);
      return { x: m.ax + (m.bx - m.ax) * k, z: m.az + (m.bz - m.az) * k, dir: u % 2 < 1 ? 1 : -1 };
    };

    let next = 0;
    let bumps = 0;
    let left = limit;
    let doneAt = 0;

    this.game = {
      animate: (dt, t) => {
        for (const m of movers) {
          m.t += dt;
          const q = pos(m);
          m.g.position.set(q.x, 0, q.z);
          m.g.rotation.y = Math.atan2((m.bx - m.ax) * q.dir, (m.bz - m.az) * q.dir) - (m.r > 0.6 ? Math.PI / 2 : 0);
        }
        pads.forEach((pd, i) => (pd.material = i < next ? padDone : i === next ? padNext : padIdle));
        if (next < DROPS.length) {
          beacon.visible = true;
          beacon.position.set(DROPS[next].x, 4, DROPS[next].z);
          beaconM.opacity = 0.18 + Math.sin(t * 4) * 0.08;
        } else beacon.visible = false;
        caseG.visible = next < DROPS.length;
        caseG.position.set(p.x + Math.sin(p.ry) * 0.45, 0.75, p.z + Math.cos(p.ry) * 0.45);
        caseG.rotation.y = p.ry;
      },
      play: (dt, t) => {
        left = limit - t;
        this.movePlayer(dt, b, 5.4);
        if (this.invuln <= 0)
          for (const m of movers) {
            const q = pos(m);
            if (Math.hypot(q.x - p.x, q.z - p.z) < m.r + 0.35) {
              bumps++;
              this.setBig("WATCH IT!", 48);
              // shoved out of the way
              const dx = p.x - q.x, dz = p.z - q.z, l = Math.hypot(dx, dz) || 1;
              p.x = Math.min(b.maxX, Math.max(b.minX, p.x + (dx / l) * 1.2));
              p.z = Math.min(b.maxZ, Math.max(b.minZ, p.z + (dz / l) * 1.2));
              this.flop(0.9, 1.6);
              break;
            }
          }
        if (this.invuln < 0.6) this.setBig("");
        const d = DROPS[next];
        if (d && Math.hypot(d.x - p.x, d.z - p.z) < 1.3) {
          next++;
          this.setBig(next >= DROPS.length ? "DELIVERED" : `DROP ${next}/3`, 48);
          this.invuln = Math.max(this.invuln, 0.8);
          if (next >= DROPS.length) doneAt = t;
        }
        return next >= DROPS.length || left <= 0;
      },
      score: () => (next / DROPS.length) * 0.7 + (next >= DROPS.length ? 0.3 * Math.max(0, Math.min(1, (limit - doneAt) / (limit * 0.45))) : 0),
      status: () => (next < DROPS.length ? `Drop ${next + 1}/3: ${DROPS[next].label} · ${Math.max(0, Math.ceil(left))} s` : "All drops made"),
      resultText: (s) => (next >= DROPS.length ? `Delivered in ${doneAt.toFixed(1)} s · ${pct(s)}` : `${next}/3 drops · ${pct(s)}${bumps ? ` · ${bumps} bumps` : ""}`),
    };
  }
}
