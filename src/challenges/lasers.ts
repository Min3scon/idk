// "Laser Grid": cross a security corridor of moving laser beams (sweeping, blinking, sliding gaps)
// to reach the safe. Touching a live beam sends you back to the last checkpoint.

import { BoxGeometry, CylinderGeometry, Mesh, MeshBasicMaterial } from "three";
import { CHALLENGE_NAMES } from "../../shared/layout";
import { ChallengeBase, pct, START_X, type Bounds, type Game } from "./common";
import type { ChallengeCtx } from "./index";

const HALF_W = 4; // corridor half width (z)
const SAFE_X = 66;
const CHECKPOINTS = [START_X, 52, 59];
const PR = 0.35; // player radius

type Beam =
  | { kind: "blink"; x: number; period: number; on: number; off0: number }
  | { kind: "sweep"; x: number; amp: number; speed: number; ph: number }
  | { kind: "gap"; x: number; gap: number; speed: number; ph: number };

export class LasersRun extends ChallengeBase {
  protected game: Game;

  constructor(ctx: ChallengeCtx) {
    super(ctx, CHALLENGE_NAMES.lasers);
    const rng = this.rng;
    const p = ctx.player;
    const emg = ctx.emergency;
    const b: Bounds = { minX: START_X - 1, maxX: 68, minZ: -HALF_W + 0.4, maxZ: HALF_W - 0.4 };
    const limit = emg ? 40 : 45;
    const par = 14;
    const sp = emg ? 1.3 : 1;

    // ---- corridor ----
    const floor = this.mesh(this.geo(new BoxGeometry(30, 0.1, HALF_W * 2)), this.toon(0x1f1a2e));
    floor.position.set(55, 0.02, 0);
    const wallM = this.toon(0x3a3150);
    for (const z of [-HALF_W - 0.25, HALF_W + 0.25]) {
      const w = this.mesh(this.geo(new BoxGeometry(30, 1.9, 0.5)), wallM);
      w.position.set(55, 0.95, z);
    }
    const cpM = this.toon(0x2f7d5a, 0x0a2a1a);
    for (const x of CHECKPOINTS.slice(1)) {
      const c = this.mesh(this.geo(new BoxGeometry(1.2, 0.06, HALF_W * 2)), cpM);
      c.position.set(x, 0.09, 0);
    }
    // the safe
    const safe = this.mesh(this.geo(new BoxGeometry(1.6, 2, 1.8)), this.toon(0x8a8f99));
    safe.position.set(SAFE_X + 1, 1, 0);
    const dial = this.mesh(this.geo(new CylinderGeometry(0.3, 0.3, 0.12, 16)), this.toon(0xf2b632, 0x3a2a00));
    dial.rotation.z = Math.PI / 2;
    dial.position.set(SAFE_X + 0.15, 1.2, 0);
    const goal = this.mesh(this.geo(new BoxGeometry(1.4, 0.06, HALF_W * 2)), this.toon(0xf2b632, 0x2a1a00));
    goal.position.set(SAFE_X - 0.4, 0.09, 0);

    // ---- beams ----
    const beams: Beam[] = [];
    // Beams are spaced along the corridor; each keeps clear of the checkpoints (where a tripped runner
    // respawns; a sweep beam counts its full swing) and of the finish line, so no beam sits on the goal.
    let x = START_X + 2.5;
    const order: Beam["kind"][] = ["blink", "sweep", "gap", "blink", "gap", "sweep", "blink", "gap", "sweep"];
    for (const kind of order) {
      const cx = kind === "sweep" ? x + 0.8 : x;
      const reach = kind === "sweep" ? 1.3 + 0.7 : 0.8;
      if (CHECKPOINTS.some((c) => Math.abs(c - cx) < reach)) {
        x = Math.max(...CHECKPOINTS.filter((c) => Math.abs(c - cx) < reach)) + reach + 0.1 - (kind === "sweep" ? 0.8 : 0);
      }
      if ((kind === "sweep" ? x + 0.8 + 1.3 : x) > SAFE_X - 1.6) break;
      if (kind === "blink") beams.push({ kind, x, period: (2.2 + rng() * 0.6) / sp, on: 0.55, off0: rng() });
      else if (kind === "sweep") beams.push({ kind, x: x + 0.8, amp: 1.3, speed: (1.4 + rng() * 0.4) * sp, ph: rng() * 6 });
      else beams.push({ kind, x, gap: emg ? 2.0 : 2.4, speed: (0.9 + rng() * 0.3) * sp, ph: rng() * 6 });
      x += kind === "sweep" ? 3.0 : 2.0;
    }
    const beamOn = new MeshBasicMaterial({ color: 0xff2a3a, toneMapped: false });
    const beamOff = new MeshBasicMaterial({ color: 0x5a1a22, transparent: true, opacity: 0.35, toneMapped: false });
    this.track(beamOn);
    this.track(beamOff);
    const beamG = this.geo(new CylinderGeometry(0.05, 0.05, 1, 6));
    beamG.rotateX(Math.PI / 2); // along z
    const emitG = this.geo(new BoxGeometry(0.3, 0.3, 0.2));
    const emitM = this.toon(0x222222);
    const heights = [0.45, 1.0, 1.55];
    // each beam: 3 stacked laser lines (gap beams: two segments per height)
    const vis = beams.map((bm) => {
      const segs: Mesh[] = [];
      for (const h of heights) {
        const n = bm.kind === "gap" ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const m = this.mesh(beamG, beamOn);
          m.position.y = h;
          segs.push(m);
        }
      }
      const emA = this.mesh(emitG, emitM);
      const emB = this.mesh(emitG, emitM);
      return { segs, emA, emB };
    });

    // live state per beam: x, segments of covered z, on/off
    const state = (bm: Beam, t: number) => {
      if (bm.kind === "blink") {
        const ph = ((t / bm.period + bm.off0) % 1 + 1) % 1;
        return { x: bm.x, on: ph < bm.on, segs: [[-HALF_W, HALF_W]] as [number, number][] };
      }
      if (bm.kind === "sweep") return { x: bm.x + Math.sin(t * bm.speed + bm.ph) * bm.amp, on: true, segs: [[-HALF_W, HALF_W]] as [number, number][] };
      const c = Math.sin(t * bm.speed + bm.ph) * (HALF_W - bm.gap / 2 - 0.2);
      return { x: bm.x, on: true, segs: [[-HALF_W, c - bm.gap / 2], [c + bm.gap / 2, HALF_W]] as [number, number][] };
    };

    let cp = 0;
    let resets = 0;
    let finished = false;
    let elapsed = 0;
    let best: number = START_X;

    this.game = {
      animate: (_dt, t) => {
        beams.forEach((bm, i) => {
          const st = state(bm, t);
          const v = vis[i];
          let k = 0;
          for (const h of heights)
            for (const [z0, z1] of st.segs) {
              const m = v.segs[k++];
              m.position.set(st.x, h, (z0 + z1) / 2);
              m.scale.set(1, 1, Math.max(0.01, z1 - z0));
              m.material = st.on ? beamOn : beamOff;
              void h;
            }
          v.emA.position.set(st.x, 1, -HALF_W + 0.1);
          v.emB.position.set(st.x, 1, HALF_W - 0.1);
        });
        dial.rotation.x += 0.02;
      },
      play: (dt, t) => {
        elapsed = t;
        this.movePlayer(dt, b, 4.6);
        best = Math.max(best, p.x);
        for (let i = CHECKPOINTS.length - 1; i > cp; i--) if (p.x >= CHECKPOINTS[i]) cp = i;
        if (this.invuln <= 0)
          for (const bm of beams) {
            const st = state(bm, t);
            if (!st.on || Math.abs(p.x - st.x) > PR + 0.05) continue;
            if (st.segs.some(([z0, z1]) => p.z > z0 - PR && p.z < z1 + PR)) {
              resets++;
              this.flop(0.5, 1.2);
              this.setBig("TRIPPED", 56);
              p.x = CHECKPOINTS[cp];
              p.z = 0;
              break;
            }
          }
        if (this.invuln < 0.6) this.setBig("");
        if (p.x >= SAFE_X - 0.6) finished = true;
        return finished || t >= limit;
      },
      score: () => (finished ? 1 - 0.6 * Math.min(1, Math.max(0, elapsed - par) / (limit - par)) : 0.5 * Math.max(0, (best - START_X) / (SAFE_X - START_X))),
      status: (t) => `Reach the safe · checkpoint ${cp}/${CHECKPOINTS.length - 1} · trips ${resets} · ${Math.max(0, Math.ceil(limit - t))} s`,
      resultText: (s) => (finished ? `Safe cracked in ${elapsed.toFixed(1)} s · ${pct(s)}` : `Out of time · ${pct(s)}`),
    };
  }
}
