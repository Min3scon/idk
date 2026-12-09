// "Outrun the Angry Chicken": sprint down a track along +X, hop past bouncing giant chips, beat the chicken.

import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, SphereGeometry } from "three";
import { CHALLENGE_NAMES } from "../../shared/layout";
import { ChallengeBase, pct, type Bounds, type Game } from "./common";
import type { ChallengeCtx } from "./index";

const START_X = 42;
const FINISH_X = 68;
const LANE_Z = 0; // player lane centre
const CHICKEN_Z = -4.2;
const LANE_HALF = 1.7;
const TIME_LIMIT = 22;

interface Chip {
  g: Group;
  mesh: Mesh;
  x: number;
  z: number;
  phase: number;
  speed: number;
  zAmp: number;
  y: number;
}

export class ChickenRun extends ChallengeBase {
  protected game: Game;

  constructor(ctx: ChallengeCtx) {
    super(ctx, CHALLENGE_NAMES.chicken);
    ctx.player.x = START_X;
    ctx.player.z = LANE_Z;
    const rng = this.rng;
    const bounds: Bounds = { minX: START_X - 1.5, maxX: FINISH_X + 1.5, minZ: LANE_Z - LANE_HALF + 0.4, maxZ: LANE_Z + LANE_HALF - 0.4 };

    // ---- track ----
    const len = FINISH_X - START_X + 4;
    const midX = (START_X + FINISH_X) / 2;
    const track = this.mesh(this.geo(new BoxGeometry(len, 0.1, LANE_HALF * 2)), this.toon(0xd94f3d));
    track.position.set(midX, 0.03, LANE_Z);
    const ctrack = this.mesh(this.geo(new BoxGeometry(len, 0.1, LANE_HALF * 2)), this.toon(0x3d8bd9));
    ctrack.position.set(midX, 0.03, CHICKEN_Z);
    const lineGeo = this.geo(new BoxGeometry(len, 0.14, 0.18));
    const white = this.toon(0xffffff);
    for (const z of [LANE_Z - LANE_HALF, LANE_Z + LANE_HALF, CHICKEN_Z - LANE_HALF]) this.mesh(lineGeo, white).position.set(midX, 0.05, z);
    // finish line: checkered blocks + arch
    const checkGeo = this.geo(new BoxGeometry(0.5, 0.16, 0.5));
    const black = this.toon(0x111111);
    for (let i = 0; i < 16; i++) {
      for (let j = 0; j < 2; j++) {
        this.mesh(checkGeo, (i + j) % 2 ? black : white).position.set(FINISH_X + j * 0.5, 0.06, CHICKEN_Z - LANE_HALF + 0.25 + i * 0.5);
      }
    }
    const postGeo = this.geo(new CylinderGeometry(0.2, 0.2, 4, 10));
    const gold = this.toon(0xffcc22);
    this.mesh(postGeo, gold).position.set(FINISH_X, 2, LANE_Z + LANE_HALF + 0.3);
    this.mesh(postGeo, gold).position.set(FINISH_X, 2, CHICKEN_Z - LANE_HALF - 0.3);
    const banner = this.mesh(this.geo(new BoxGeometry(0.3, 0.8, LANE_Z - CHICKEN_Z + LANE_HALF * 2 + 0.8)), this.toon(0xff3ea5));
    banner.position.set(FINISH_X, 4, (LANE_Z + CHICKEN_Z) / 2);

    // ---- chips (hurdles) ----
    const chipGeo = this.geo(new CylinderGeometry(0.85, 0.85, 0.25, 20));
    const chipEdgeGeo = this.geo(new BoxGeometry(0.35, 0.27, 0.3));
    const chipCols = [0xe8232a, 0x1d4ed8, 0x15a34a, 0x111111];
    const chips: Chip[] = [];
    for (let i = 0; i < 5; i++) {
      const g = new Group();
      const m = this.mesh(chipGeo, this.toon(chipCols[i % chipCols.length]), g);
      for (let k = 0; k < 6; k++) {
        const e = this.mesh(chipEdgeGeo, white, m);
        const a = (k / 6) * Math.PI * 2;
        e.position.set(Math.cos(a) * 0.72, 0, Math.sin(a) * 0.72);
        e.rotation.y = -a;
      }
      m.rotation.z = Math.PI / 2;
      this.root.add(g);
      chips.push({ g, mesh: m, x: 46.5 + i * 4.4 + rng() * 0.8, z: LANE_Z, phase: rng() * Math.PI * 2, speed: 2.2 + rng() * 1.4, zAmp: 0.6 + rng() * 0.6, y: 0 });
    }

    // ---- chicken ----
    const chicken = new Group();
    const body = this.mesh(this.geo(new SphereGeometry(1.1, 18, 14)), this.toon(0xfafafa), chicken);
    body.scale.set(1.2, 1, 1);
    body.position.y = 1.5;
    const head = this.mesh(this.geo(new SphereGeometry(0.6, 16, 12)), this.toon(0xffffff), chicken);
    head.position.set(1.0, 2.6, 0);
    const beak = this.mesh(this.geo(new ConeGeometry(0.22, 0.6, 8)), this.toon(0xffa41b), chicken);
    beak.rotation.z = -Math.PI / 2;
    beak.position.set(1.7, 2.5, 0);
    const red = this.toon(0xff2020);
    const combGeo = this.geo(new SphereGeometry(0.2, 8, 6));
    for (let i = 0; i < 3; i++) this.mesh(combGeo, red, chicken).position.set(0.75 + i * 0.25, 3.2 - Math.abs(i - 1) * 0.08 + (i === 1 ? 0.12 : 0), 0);
    this.mesh(this.geo(new SphereGeometry(0.14, 8, 6)), red, chicken).position.set(1.5, 2.15, 0); // wattle
    const eyeGeo = this.geo(new SphereGeometry(0.12, 8, 6));
    const browGeo = this.geo(new BoxGeometry(0.4, 0.09, 0.09));
    for (const s of [-1, 1]) {
      this.mesh(eyeGeo, black, chicken).position.set(1.45, 2.75, s * 0.28);
      const brow = this.mesh(browGeo, black, chicken);
      brow.position.set(1.42, 2.95, s * 0.3);
      brow.rotation.x = s * 0.5; // angry V
      brow.rotation.y = 0.2;
    }
    const wingGeo = this.geo(new SphereGeometry(0.6, 12, 8));
    const wings: Mesh[] = [];
    for (const s of [-1, 1]) {
      const w = this.mesh(wingGeo, this.toon(0xeeeeee), chicken);
      w.scale.set(1, 0.4, 1.4);
      w.position.set(-0.1, 1.8, s * 1.05);
      wings.push(w);
    }
    const legGeo = this.geo(new CylinderGeometry(0.08, 0.08, 0.6, 6));
    const legs: Mesh[] = [];
    for (const s of [-1, 1]) {
      const l = this.mesh(legGeo, this.toon(0xffa41b), chicken);
      l.position.set(0.1, 0.35, s * 0.35);
      legs.push(l);
    }
    chicken.position.set(START_X, 0, CHICKEN_Z);
    this.root.add(chicken);

    let cx = START_X;
    let finishedFirst: "player" | "chicken" | null = null;
    let progressAtLoss = 0;
    const baseSpeed = ctx.emergency ? 5.4 : 4.6;
    const p = ctx.player;

    this.game = {
      animate: (dt, t) => {
        const tt = t + performance.now() * 0.0003;
        wings[0].rotation.x = Math.sin(tt * 30) * 0.7;
        wings[1].rotation.x = -Math.sin(tt * 30) * 0.7;
        for (let i = 0; i < chips.length; i++) {
          const c = chips[i];
          c.phase += dt * c.speed;
          c.y = Math.abs(Math.sin(c.phase)) * 2.2;
          c.z = LANE_Z + Math.sin(c.phase * 0.37) * c.zAmp;
          c.g.position.set(c.x, c.y + 0.85, c.z);
          c.mesh.rotation.y += dt * 3;
        }
      },
      play: (dt, t) => {
        this.movePlayer(dt, bounds);
        // chips knock you back
        if (this.invuln <= 0) {
          for (const c of chips) {
            if (c.y < 1.1 && Math.abs(p.x - c.x) < 0.9 && Math.abs(p.z - c.z) < 1.1) {
              p.x = Math.max(bounds.minX, p.x - 2.2);
              this.flop(0.6, 1.0);
              break;
            }
          }
        }
        // rubber-band chicken
        const gap = cx - p.x;
        let s = baseSpeed;
        if (gap > 2.5) s *= 0.72;
        else if (gap < -2.5) s *= 1.3;
        s *= 0.85 + 0.3 * Math.abs(Math.sin(t * 2.3)); // goofy surges
        cx += s * dt;
        chicken.position.x = cx;
        chicken.position.y = Math.abs(Math.sin(t * 12)) * 0.35;
        chicken.rotation.z = Math.sin(t * 12) * 0.12;
        legs[0].rotation.z = Math.sin(t * 18) * 0.8;
        legs[1].rotation.z = -Math.sin(t * 18) * 0.8;

        if (p.x >= FINISH_X && !finishedFirst) finishedFirst = "player";
        if (cx >= FINISH_X && !finishedFirst) {
          finishedFirst = "chicken";
          progressAtLoss = (p.x - START_X) / (FINISH_X - START_X);
        }
        if (!finishedFirst && t >= TIME_LIMIT) {
          finishedFirst = "chicken";
          progressAtLoss = (p.x - START_X) / (FINISH_X - START_X);
        }
        return finishedFirst !== null;
      },
      score: () => (finishedFirst === "player" ? 1 : Math.max(0, Math.min(0.85, progressAtLoss * 0.85))),
      resultText: (sc) => (sc >= 1 ? `You beat the chicken! ${pct(sc)}` : `The chicken wins... ${pct(sc)}`),
      status: (t) => {
        const prog = Math.max(0, Math.min(1, (p.x - START_X) / (FINISH_X - START_X)));
        return `🐔 RUN! ${Math.round(prog * 100)}%  ⏱ ${Math.max(0, TIME_LIMIT - t).toFixed(0)}s`;
      },
    };
  }
}
