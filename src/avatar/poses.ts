// Pose channels and every procedural pose: base anims, keyframed emotes and layered one-shots.
// Pure math and data (no three.js), shared by all avatars and unit-tested.
//
// Arm conventions: ArmLX/ArmRX < 0 swings the arm forward and up (-PI/2 points straight ahead,
// -PI straight up), > 0 swings it back. ArmLZ > 0 spreads the left arm outward, ArmRZ < 0 the right
// (so "both arms up" is ArmLZ 2.7, ArmRZ -2.7). LegL/LegR < 0 kicks the foot forward; LegLZ > 0 /
// LegRZ < 0 splay outward. BodyRX > 0 tips forward about the feet (PI/2 = face down).
import { BODY_EMOTES, type Anim, type EmoteId } from "../../shared/protocol";

export const P = {
  BodyY: 0, BodyRX: 1, BodyRZ: 2, HeadRX: 3, HeadRZ: 4, ArmLX: 5, ArmLZ: 6, ArmRX: 7, ArmRZ: 8, LegL: 9, LegR: 10,
  Squash: 11, BodyRY: 12, BodyX: 13, BodyZ: 14, HeadRY: 15, LegLZ: 16, LegRZ: 17,
  /** face: brow lift (m), eye-open offset (-1 shut .. +0.3 wide), mouth size offset */
  Brow: 18, Lid: 19, Mouth: 20,
  N: 21,
} as const;
export type Ch = Exclude<keyof typeof P, "N">;
export type Mouth = "grin" | "o" | "frown";
const N = P.N;
const TAU = Math.PI * 2;

function bounceOut(x: number) {
  if (x < 1 / 2.75) return 7.5625 * x * x;
  if (x < 2 / 2.75) return 7.5625 * (x -= 1.5 / 2.75) * x + 0.75;
  if (x < 2.5 / 2.75) return 7.5625 * (x -= 2.25 / 2.75) * x + 0.9375;
  return 7.5625 * (x -= 2.625 / 2.75) * x + 0.984375;
}

/** ta = seconds since this anim was entered (for anticipation / one-shot beats); aim = camera pitch (+ up); steer = the
 *  wheel a driver holds, -1..1 (+ = right, see vehicles/driver-pose.ts). */
export function poseFor(anim: Anim, t: number, ph: number, spd: number, ta: number, out: Float32Array, aim = 0, steer = 0) {
  out.fill(0);
  out[P.Squash] = 1;
  switch (anim) {
    case "idle": {
      // breathing: chest swells, shoulders rise, slight sway
      const b = Math.sin(t * 2.2);
      out[P.Squash] = 1 + b * 0.03;
      out[P.BodyRZ] = Math.sin(t * 0.7) * 0.03;
      out[P.HeadRZ] = Math.sin(t * 1.3) * 0.06;
      out[P.HeadRX] = Math.sin(t * 0.9) * 0.04;
      out[P.ArmLZ] = 0.28 + b * 0.05;
      out[P.ArmRZ] = -0.28 - b * 0.05;
      out[P.ArmLX] = Math.sin(t * 1.1) * 0.06;
      out[P.ArmRX] = Math.sin(t * 1.1 + 1) * 0.06;
      break;
    }
    case "walk": {
      // a: 0.4 at a shuffle, 1 at a jog (~3 u/s), up to 1.6 at a sprint (~6 u/s)
      const a = Math.min(1.6, 0.4 + spd * 0.2);
      const s = Math.sin(ph);
      const c = Math.abs(Math.cos(ph)); // 1 mid-stride (airborne-ish), 0 at foot plant
      out[P.BodyY] = c * 0.08 * a;
      out[P.Squash] = 1 + (c - 0.55) * 0.12 * Math.min(a, 1.2); // stretch up mid-stride, squash on plant
      out[P.BodyRX] = 0.05 * a + (1 - c) * 0.03; // lean into the run
      out[P.BodyRZ] = s * 0.12 * Math.min(a, 1); // waddle
      out[P.BodyRY] = s * 0.14 * Math.min(a, 1.2);
      out[P.HeadRZ] = -s * 0.1;
      out[P.HeadRX] = -0.04 * a + Math.cos(ph * 2) * 0.05;
      out[P.ArmLX] = s * 0.9 * a;
      out[P.ArmRX] = -s * 0.9 * a;
      out[P.ArmLZ] = 0.3 + c * 0.15 * a; // flappy elbows when sprinting
      out[P.ArmRZ] = -0.3 - c * 0.15 * a;
      out[P.LegL] = -s * 0.7 * Math.min(a, 1.3);
      out[P.LegR] = s * 0.7 * Math.min(a, 1.3);
      break;
    }
    case "sit": {
      out[P.BodyY] = -0.02;
      out[P.BodyRX] = -0.1;
      out[P.LegL] = -1.45 + Math.max(0, Math.sin(t * 2.4)) * 0.2; // happy feet swing
      out[P.LegR] = -1.45 + Math.max(0, Math.sin(t * 2.4 + 2)) * 0.2;
      out[P.ArmLX] = -0.7;
      out[P.ArmRX] = -0.7;
      out[P.ArmLZ] = 0.2;
      out[P.ArmRZ] = -0.2;
      out[P.HeadRZ] = Math.sin(t * 1.1) * 0.06;
      out[P.Squash] = 1 + Math.sin(t * 2) * 0.02;
      break;
    }
    case "cheer": {
      if (ta < 0.2) {
        // anticipation: crouch, arms wind back
        const u = ta / 0.2;
        const e = Math.sin(u * Math.PI * 0.5);
        out[P.BodyY] = -0.06 * e;
        out[P.Squash] = 1 - 0.18 * e;
        out[P.BodyRX] = 0.15 * e;
        out[P.ArmLX] = -0.8 * e;
        out[P.ArmRX] = -0.8 * e;
        out[P.ArmLZ] = 0.4;
        out[P.ArmRZ] = -0.4;
        out[P.HeadRX] = 0.15 * e;
        out[P.LegL] = 0.2 * e;
        out[P.LegR] = 0.2 * e;
        break;
      }
      const tc = ta - 0.2;
      // arms fling up past the target then settle (overshoot), body hops
      const over = 1 + Math.exp(-tc * 6) * Math.sin(tc * 22) * 0.35;
      const j = Math.abs(Math.sin(tc * 7 + 0.4));
      const first = Math.exp(-tc * 4); // first hop is the biggest
      out[P.BodyY] = j * (0.22 + first * 0.2);
      out[P.Squash] = 0.9 + j * 0.16 + first * 0.08;
      out[P.ArmLZ] = (2.6 + Math.sin(t * 19) * 0.35) * over;
      out[P.ArmRZ] = -(2.6 + Math.sin(t * 17 + 1) * 0.35) * over;
      out[P.ArmLX] = -0.2;
      out[P.ArmRX] = -0.2;
      out[P.HeadRX] = -0.3;
      out[P.HeadRZ] = Math.sin(t * 9) * 0.2;
      out[P.LegL] = -j * 0.6;
      out[P.LegR] = j * 0.35;
      out[P.BodyRY] = Math.sin(tc * 3.5) * 0.35;
      break;
    }
    case "sad": {
      // slumped: hunched, head hanging, arms dangling forward, occasional big sigh
      const sigh = Math.pow(Math.max(0, Math.sin(t * 1.1)), 8);
      out[P.BodyRX] = 0.2 - sigh * 0.08;
      out[P.HeadRX] = 0.26 + Math.sin(t * 0.8) * 0.04 - sigh * 0.12;
      out[P.HeadRZ] = 0.15;
      out[P.ArmLX] = 0.35 + Math.sin(t * 1.3) * 0.05;
      out[P.ArmRX] = 0.35 + Math.sin(t * 1.3 + 0.5) * 0.05;
      out[P.ArmLZ] = 0.02;
      out[P.ArmRZ] = -0.02;
      out[P.Squash] = 0.9 + sigh * 0.06;
      out[P.BodyY] = -0.04;
      out[P.LegL] = 0.08;
      out[P.LegR] = -0.04;
      break;
    }
    case "run": {
      // full sprint: hard forward lean, bounding hops, pumping arms, flappy elbows, cheeks puffed
      const s = Math.sin(ph);
      const c = Math.abs(Math.cos(ph));
      out[P.BodyY] = 0.03 + c * 0.13;
      out[P.Squash] = 1 + (c - 0.5) * 0.24;
      out[P.BodyRX] = 0.3 + (1 - c) * 0.07;
      out[P.BodyRZ] = s * 0.08;
      out[P.BodyRY] = s * 0.24;
      out[P.HeadRX] = -0.26 + Math.cos(ph * 2) * 0.08;
      out[P.HeadRZ] = -s * 0.14;
      out[P.ArmLX] = s * 1.35 - 0.45;
      out[P.ArmRX] = -s * 1.35 - 0.45;
      out[P.ArmLZ] = 0.45 + c * 0.35;
      out[P.ArmRZ] = -0.45 - c * 0.35;
      out[P.LegL] = -s * 1.1;
      out[P.LegR] = s * 1.1;
      out[P.LegLZ] = 0.06;
      out[P.LegRZ] = -0.06;
      out[P.Mouth] = 0.35;
      out[P.Brow] = 0.02;
      break;
    }
    case "drive": {
      // seated, both mitts on the wheel: turning right the left hand climbs and the right drops, the head looks into
      // the turn; a little fidget on top so a straight road still looks alive
      const w = Math.sin(t * 1.7) * 0.05 + Math.sin(t * 5.3) * 0.02, s = Math.max(-1, Math.min(1, steer)) + w;
      out[P.BodyY] = -0.02 + Math.abs(Math.sin(t * 9)) * 0.012;
      out[P.BodyRX] = -0.06;
      out[P.BodyRZ] = -s * 0.06;
      out[P.LegL] = -1.45 + Math.max(0, Math.sin(t * 3)) * 0.1;
      out[P.LegR] = -1.45;
      // ArmL is the avatar's -X arm, its anatomical right: turning right it drops while the left hand climbs the rim
      out[P.ArmLX] = -1.25 + s * 0.45;
      out[P.ArmRX] = -1.25 - s * 0.45;
      out[P.ArmLZ] = -0.35 - s * 0.12;
      out[P.ArmRZ] = 0.35 - s * 0.12;
      out[P.HeadRZ] = -s * 0.1;
      out[P.HeadRY] = -s * 0.3;
      out[P.HeadRX] = -0.05;
      out[P.Squash] = 1 + Math.sin(t * 18) * 0.01;
      break;
    }
    case "aimPistol": {
      // two-handed cartoon pistol, legs planted wide, squinting down the sights
      const snap = Math.exp(-ta * 9) * Math.sin(ta * 25) * 0.3; // whip up and wobble into place
      const b = Math.sin(t * 2.2);
      out[P.BodyY] = -0.02;
      out[P.Squash] = 0.97 + b * 0.012;
      out[P.BodyRX] = 0.06 - aim * 0.12;
      out[P.BodyRY] = -0.1;
      out[P.HeadRX] = -aim * 0.5;
      out[P.HeadRZ] = 0.12;
      out[P.HeadRY] = 0.1;
      out[P.ArmRX] = -1.57 - aim - snap + b * 0.02;
      out[P.ArmRZ] = 0.02;
      out[P.ArmLX] = -1.45 - aim - snap;
      out[P.ArmLZ] = -0.62;
      out[P.LegL] = -0.25;
      out[P.LegR] = 0.15;
      out[P.LegLZ] = 0.1;
      out[P.LegRZ] = -0.1;
      out[P.Brow] = -0.03;
      out[P.Lid] = -0.3;
      break;
    }
    case "aimRifle": {
      // bladed stance, cheek on the stock, support hand far forward
      const snap = Math.exp(-ta * 8) * Math.sin(ta * 22) * 0.25;
      const b = Math.sin(t * 2.2);
      out[P.BodyY] = -0.03;
      out[P.Squash] = 0.96 + b * 0.012;
      out[P.BodyRX] = 0.1 - aim * 0.1;
      out[P.BodyRY] = -0.35;
      out[P.HeadRY] = 0.35;
      out[P.HeadRX] = 0.05 - aim * 0.5;
      out[P.HeadRZ] = 0.2;
      out[P.ArmRX] = -1.45 - aim - snap;
      out[P.ArmRZ] = -0.3;
      out[P.ArmLX] = -1.6 - aim - snap + b * 0.02;
      out[P.ArmLZ] = -0.95;
      out[P.LegL] = -0.3;
      out[P.LegR] = 0.25;
      out[P.LegLZ] = 0.12;
      out[P.LegRZ] = -0.12;
      out[P.Brow] = -0.04;
      out[P.Lid] = -0.35;
      break;
    }
    case "aimMelee": {
      // bat cocked over the shoulder, bouncing on the toes like a boxer
      const bob = Math.abs(Math.sin(t * 5));
      out[P.BodyY] = -0.05 + bob * 0.04;
      out[P.Squash] = 0.93 + bob * 0.06;
      out[P.BodyRY] = 0.35;
      out[P.BodyRX] = 0.12 - aim * 0.1;
      out[P.ArmRX] = -1.2 - aim * 0.3;
      out[P.ArmRZ] = -0.9 + Math.sin(t * 5) * 0.05;
      out[P.ArmLX] = -1.2 - aim * 0.3;
      out[P.ArmLZ] = -1.2;
      out[P.HeadRY] = -0.2;
      out[P.HeadRX] = 0.05 - aim * 0.4;
      out[P.LegL] = -0.3;
      out[P.LegR] = 0.25;
      out[P.LegLZ] = 0.12;
      out[P.LegRZ] = -0.12;
      out[P.Brow] = -0.04;
      out[P.Lid] = -0.15;
      break;
    }
    case "handsUp": {
      // startled hop, arms shoot up, trembling, knees knocking, eyes darting
      const j = ta < 0.35 ? Math.sin((ta / 0.35) * Math.PI) : 0;
      const over = 1 + Math.exp(-ta * 7) * Math.sin(ta * 24) * 0.2;
      const jit = Math.sin(t * 31) * 0.05;
      const knock = Math.sin(t * 14) * 0.07;
      out[P.BodyY] = j * 0.2;
      out[P.Squash] = 1 + j * 0.15 + Math.sin(t * 29) * 0.01;
      out[P.BodyRX] = -0.08;
      out[P.ArmLZ] = (2.5 + jit) * over;
      out[P.ArmRZ] = -(2.5 - jit) * over;
      out[P.ArmLX] = -0.25;
      out[P.ArmRX] = -0.25;
      out[P.LegLZ] = 0.08 + knock;
      out[P.LegRZ] = -0.08 - knock;
      out[P.HeadRY] = Math.sin(t * 2.6) * 0.45;
      out[P.HeadRX] = -0.1;
      out[P.Brow] = 0.07;
      out[P.Lid] = 0.3;
      out[P.Mouth] = 0.35;
      break;
    }
    case "downed": {
      // face down, head up, feebly paddling forward
      const c = Math.sin(t * 2.2);
      out[P.BodyRX] = Math.PI / 2 - 0.12;
      out[P.BodyY] = 0.4;
      out[P.BodyZ] = -0.7 + (c + 1) * 0.03;
      out[P.BodyRZ] = c * 0.06;
      out[P.HeadRX] = -0.55;
      out[P.ArmLZ] = 2.4 + c * 0.45;
      out[P.ArmRZ] = -2.4 + c * 0.45;
      out[P.ArmLX] = -0.3 * c;
      out[P.ArmRX] = 0.3 * c;
      out[P.LegL] = c * 0.35;
      out[P.LegR] = -c * 0.35;
      out[P.Squash] = 1 + c * 0.03;
      out[P.Brow] = -0.02;
      out[P.Lid] = -0.45;
      out[P.Mouth] = -0.3;
      break;
    }
    case "phone": {
      // both hands hold the phone up in front of the face (filming, texting), weight shifting
      out[P.ArmLX] = -1.35; out[P.ArmRX] = -1.4 + Math.sin(t * 1.7) * 0.05;
      out[P.ArmLZ] = -0.3; out[P.ArmRZ] = 0.3;
      out[P.HeadRX] = 0.18; out[P.HeadRZ] = Math.sin(t * 0.8) * 0.05;
      out[P.BodyRZ] = Math.sin(t * 0.6) * 0.04;
      out[P.Squash] = 1 + Math.sin(t * 2.2) * 0.02;
      break;
    }
    case "sneak": {
      // cartoon burglar tiptoe: crouched and leaning in, hands up like paws, high knees, eyes darting
      const a = Math.min(1, spd * 0.6), s = Math.sin(ph), c = Math.abs(Math.cos(ph));
      out[P.BodyY] = -0.16 + c * 0.05 * a;
      out[P.BodyRX] = 0.32;
      out[P.BodyRZ] = s * 0.08 * a;
      out[P.Squash] = 0.94 + c * 0.03 * a;
      out[P.LegL] = -Math.max(0, s) * 0.8 * a + 0.15;
      out[P.LegR] = -Math.max(0, -s) * 0.8 * a + 0.15;
      out[P.ArmLX] = -1.1 + s * 0.15 * a; out[P.ArmRX] = -1.1 - s * 0.15 * a;
      out[P.ArmLZ] = 0.45; out[P.ArmRZ] = -0.45;
      out[P.HeadRX] = -0.25;
      out[P.HeadRY] = Math.sin(t * 1.7) * 0.4;
      out[P.Brow] = -0.03; out[P.Lid] = -0.25; out[P.Mouth] = -0.2;
      break;
    }
    case "pray": {
      // kneeling, hands together, head bowed, eyes shut
      out[P.BodyY] = -0.32; out[P.BodyRX] = 0.12;
      out[P.LegL] = 1.35; out[P.LegR] = 1.35;
      out[P.ArmLX] = -1.05; out[P.ArmRX] = -1.05; out[P.ArmLZ] = -0.38; out[P.ArmRZ] = 0.38;
      out[P.HeadRX] = 0.4 + Math.sin(t * 0.9) * 0.03;
      out[P.Lid] = -0.85;
      break;
    }
    case "chat": {
      // talking with the hands: one arm waves about, head nods, mouth flaps
      out[P.ArmLZ] = 0.3; out[P.ArmRZ] = -0.45;
      out[P.ArmRX] = -0.7 + Math.sin(t * 3.1) * 0.35;
      out[P.ArmLX] = Math.sin(t * 1.3) * 0.15;
      out[P.HeadRX] = Math.sin(t * 2.6) * 0.08; out[P.HeadRY] = Math.sin(t * 0.7) * 0.2;
      out[P.Mouth] = Math.max(0, Math.sin(t * 9)) * 0.3;
      out[P.Brow] = Math.max(0, Math.sin(t * 1.9)) * 0.04;
      break;
    }
    case "sleep": {
      // flat on the back, arms by the sides, slow breathing
      out[P.BodyRX] = -Math.PI / 2; out[P.BodyY] = 0.4; out[P.BodyZ] = 0.7;
      out[P.ArmLZ] = 0.25; out[P.ArmRZ] = -0.25;
      out[P.Squash] = 1 + Math.sin(t * 1.2) * 0.03;
      out[P.Lid] = -1; out[P.Mouth] = -0.2;
      break;
    }
    case "dead": {
      // timber onto the back with a bouncy landing, starfish, one leg twitching
      const f = bounceOut(Math.min(1, ta / 0.75));
      const tw = Math.pow(Math.max(0, Math.sin(t * 1.3)), 40);
      out[P.BodyRX] = -(Math.PI / 2) * f;
      out[P.BodyY] = 0.4 * f;
      out[P.BodyZ] = 0.7 * f;
      out[P.ArmLZ] = 0.28 + f * 1.25;
      out[P.ArmRZ] = -0.28 - f * 1.25;
      out[P.LegLZ] = f * 0.35;
      out[P.LegRZ] = -f * 0.35;
      out[P.LegL] = tw * 0.45;
      out[P.HeadRZ] = f * 0.35;
      out[P.Lid] = -1;
      out[P.Mouth] = 0.4;
      break;
    }
  }
}

// ---------- keyframes ----------

type Key = [number, Partial<Record<Ch, number>>];
export type Fx = "cash" | "tears" | "steam";
export interface EmoteDef {
  /** Keys carry forward: a channel keeps its last keyed value (rest pose before the first key). */
  keys: Key[];
  /** Loop length; the loop wraps back to the key at `loopFrom` (an intro can play once before it). */
  len?: number;
  loopFrom?: number;
  mouth?: Mouth;
  fx?: Fx;
  /** [channel, amplitude, rad/s] sine jitter on top of the keys */
  wobble?: [Ch, number, number][];
  /** full BodyRY turn between these key times */
  spin?: [number, number];
}

const REST: Key[1] = { ArmLZ: 0.28, ArmRZ: -0.28, Squash: 1 };
const ZERO: Key[1] = {
  BodyY: 0, BodyRX: 0, BodyRZ: 0, BodyRY: 0, BodyX: 0, BodyZ: 0, HeadRX: 0, HeadRZ: 0, HeadRY: 0,
  ArmLX: 0, ArmRX: 0, LegL: 0, LegR: 0, LegLZ: 0, LegRZ: 0, Brow: 0, Lid: 0, Mouth: 0, ...REST,
};
const UP = { ArmLZ: 2.85, ArmRZ: -2.85 };

export const EMOTE_DEFS: Record<EmoteId, EmoteDef> = {
  wave: { mouth: "grin", keys: [
    [0, {}],
    [0.15, { ArmRZ: -0.5, BodyRZ: 0.06, Squash: 0.93 }],
    [0.35, { ArmRZ: -2.8, ArmRX: -0.2, BodyRZ: -0.12, Squash: 1.07, HeadRZ: -0.18, Brow: 0.06, Mouth: 0.3 }],
    [0.55, { ArmRZ: -2.05, Squash: 1 }], [0.75, { ArmRZ: -2.85 }], [0.95, { ArmRZ: -2.05 }], [1.15, { ArmRZ: -2.85 }],
    [1.35, { ArmRZ: -2.2, BodyRZ: -0.06 }],
    [1.8, ZERO],
  ] },
  laugh: { mouth: "grin", len: 0.8, wobble: [["Squash", 0.04, 40], ["HeadRZ", 0.08, 23], ["BodyY", 0.015, 40]], keys: [
    [0, { BodyRX: -0.28, HeadRX: -0.45, ArmLX: -0.6, ArmRX: -0.6, ArmLZ: -0.25, ArmRZ: 0.25, Squash: 1.06, Brow: 0.06, Lid: -0.7, Mouth: 0.7 }],
    [0.4, { BodyRX: 0.18, HeadRX: 0.12, Squash: 0.9, BodyY: -0.03 }],
  ] },
  facepalm: { mouth: "frown", wobble: [["HeadRY", 0.06, 9]], keys: [
    [0, {}],
    [0.2, { ArmRX: -0.6, ArmRZ: -0.4, HeadRX: -0.15 }],
    [0.4, { ArmRX: -2.4, ArmRZ: 0.55, HeadRX: 0.55, BodyRX: 0.25, Squash: 0.86, Lid: -1 }],
    [0.52, { Squash: 0.96, HeadRX: 0.45 }],
    [1.7, { HeadRX: 0.5, HeadRZ: 0.15, BodyRX: 0.3 }],
    [2.2, ZERO],
  ] },
  clap: { mouth: "grin", len: 0.5, wobble: [["HeadRZ", 0.08, 6]], keys: [
    [0, { ArmLX: -1.25, ArmRX: -1.25, ArmLZ: 0.55, ArmRZ: -0.55, Squash: 1.03, Brow: 0.05, Mouth: 0.4 }],
    [0.25, { ArmLZ: -0.6, ArmRZ: 0.6, Squash: 0.94, BodyY: -0.02 }],
  ] },
  cheer: { mouth: "grin", keys: [
    [0, {}],
    [0.18, { Squash: 0.78, BodyY: -0.06, ArmLX: 0.5, ArmRX: 0.5, BodyRX: 0.2, HeadRX: 0.2 }],
    [0.38, { Squash: 1.25, BodyY: 0.45, ...UP, ArmLX: -0.2, ArmRX: -0.2, BodyRX: -0.15, HeadRX: -0.35, LegL: -0.6, LegR: 0.4, Brow: 0.08, Mouth: 0.6 }],
    [0.6, { Squash: 0.84, BodyY: 0, LegL: 0, LegR: 0, BodyRX: 0 }],
    [0.75, { Squash: 1.05, ArmLZ: 2.2, ArmRZ: -2.2 }],
    [0.95, { ...UP, BodyY: 0.1 }], [1.15, { ArmLZ: 2.2, ArmRZ: -2.2, BodyY: 0 }], [1.35, { ...UP, BodyY: 0.1 }],
    [2.0, ZERO],
  ] },
  cry: { mouth: "frown", fx: "tears", len: 1.2, wobble: [["BodyRZ", 0.04, 25]], keys: [
    [0, { BodyRX: 0.25, HeadRX: 0.3, ArmLX: -2.2, ArmRX: -2.2, ArmLZ: -0.5, ArmRZ: 0.5, Squash: 0.92, Brow: -0.02, Lid: -0.75, Mouth: -0.4 }],
    [0.3, { Squash: 0.99, HeadRX: 0.12, BodyY: 0.025 }], [0.45, { Squash: 0.9, HeadRX: 0.35, BodyY: 0 }],
    [0.75, { Squash: 0.98, HeadRX: 0.18, BodyY: 0.025 }], [0.9, { Squash: 0.92, HeadRX: 0.3, BodyY: 0 }],
  ] },
  shrug: { mouth: "frown", keys: [
    [0, {}],
    [0.15, { Squash: 0.95, ArmLZ: 0.1, ArmRZ: -0.1 }],
    [0.4, { ArmLZ: 1.1, ArmRZ: -1.1, ArmLX: -0.9, ArmRX: -0.9, Squash: 0.88, BodyY: 0.04, HeadRZ: 0.32, HeadRX: -0.05, Brow: 0.09, Mouth: -0.2 }],
    [0.55, { HeadRZ: 0.42, Squash: 0.93 }],
    [1.0, { HeadRZ: 0.36 }],
    [1.5, ZERO],
  ] },
  point: { mouth: "o", keys: [
    [0, {}],
    [0.2, { ArmRX: 0.6, BodyRY: 0.3, Squash: 0.92, BodyRX: -0.05 }],
    [0.38, { ArmRX: -1.75, ArmRZ: 0.05, BodyRY: -0.25, BodyRX: 0.15, Squash: 1.08, LegL: -0.35, LegR: 0.2, HeadRX: -0.1, Brow: 0.07, Mouth: 0.4 }],
    [0.5, { ArmRX: -1.5, Squash: 1 }],
    [1.3, { ArmRX: -1.58 }],
    [1.8, ZERO],
  ] },
  thumbsUp: { mouth: "grin", keys: [
    [0, {}],
    [0.15, { Squash: 0.93, ArmRX: 0.3 }],
    [0.35, { ArmRX: -1.45, ArmRZ: 0.2, BodyRZ: -0.15, HeadRZ: -0.25, Squash: 1.06, BodyY: 0.03, Brow: 0.05, Mouth: 0.4 }],
    [0.5, { ArmRX: -1.2, Squash: 1 }],
    [1.1, { ArmRX: -1.35 }],
    [1.6, ZERO],
  ] },
  salute: { mouth: "grin", keys: [
    [0, {}],
    [0.15, { Squash: 1.1, BodyY: 0.04, ArmLZ: 0.05, BodyRX: -0.08 }],
    [0.3, { ArmRX: -2.3, ArmRZ: 0.8, HeadRX: -0.08, Squash: 1.04, BodyY: 0, Brow: -0.03, Mouth: -0.3 }],
    [0.4, { ArmRZ: 0.6 }],
    [1.3, { ArmRZ: 0.65 }],
    [1.8, ZERO],
  ] },
  flex: { mouth: "grin", wobble: [["ArmLZ", 0.05, 31], ["ArmRZ", 0.05, 29]], keys: [
    [0, {}],
    [0.2, { Squash: 0.85, BodyY: -0.04, ArmLZ: 0.6, ArmRZ: -0.6 }],
    [0.45, { ArmLZ: 2.0, ArmRZ: -2.0, ArmLX: -0.4, ArmRX: -0.4, Squash: 1.12, BodyY: 0, BodyRX: -0.12, HeadRX: -0.2, Brow: 0.05, Lid: -0.3, Mouth: 0.4, LegLZ: 0.2, LegRZ: -0.2 }],
    [0.6, { Squash: 1.04 }],
    [0.85, { Squash: 1.15, BodyRY: 0.35 }], [1.15, { BodyRY: -0.35 }], [1.45, { BodyRY: 0, Squash: 1.17 }],
    [1.9, { Squash: 1.1 }],
    [2.4, ZERO],
  ] },
  dance1: { mouth: "grin", len: 1.0, wobble: [["ArmLX", 0.5, 9], ["ArmRX", 0.5, 11]], keys: [
    [0, { ArmLZ: 2.2, ArmRZ: -0.5, BodyRZ: -0.15, Squash: 0.92, HeadRZ: 0.2, LegLZ: 0.15, LegRZ: -0.05, Mouth: 0.4, BodyX: -0.05 }],
    [0.25, { ArmLZ: 0.6, ArmRZ: -1.4, BodyRZ: 0, BodyY: 0.08, Squash: 1.08, HeadRZ: 0 }],
    [0.5, { ArmLZ: 0.5, ArmRZ: -2.2, BodyRZ: 0.15, BodyY: 0, Squash: 0.92, HeadRZ: -0.2, LegLZ: 0.05, LegRZ: -0.15, BodyX: 0.05 }],
    [0.75, { ArmLZ: 1.4, ArmRZ: -0.6, BodyRZ: 0, BodyY: 0.08, Squash: 1.08, HeadRZ: 0 }],
  ] },
  dance2: { mouth: "grin", len: 1.0, wobble: [["HeadRX", 0.08, 25]], keys: [
    [0, { BodyX: 0.08, BodyRZ: -0.2, HeadRZ: 0.25, ArmLX: -0.8, ArmRX: 0.4, ArmLZ: 0.5, ArmRZ: -0.5, LegL: -0.3, LegR: 0, Squash: 0.95, Mouth: 0.3, Lid: -0.3 }],
    [0.25, { BodyY: 0.05, Squash: 1.05 }],
    [0.5, { BodyX: -0.08, BodyRZ: 0.2, HeadRZ: -0.25, ArmLX: 0.4, ArmRX: -0.8, LegL: 0, LegR: -0.3, BodyY: 0, Squash: 0.95 }],
    [0.75, { BodyY: 0.05, Squash: 1.05 }],
  ] },
  dance3: { mouth: "o", len: 1.6, spin: [0.12, 0.6], keys: [
    [0, { Squash: 0.82, BodyY: -0.03, ArmLZ: 0.6, ArmRZ: -0.6, BodyRZ: 0, BodyX: 0 }],
    [0.2, { Squash: 1.2, BodyY: 0.45, ...UP, LegL: -0.5, LegR: 0.3, Mouth: 0.5 }],
    [0.45, { Squash: 1, BodyY: 0.32 }],
    [0.6, { Squash: 0.8, BodyY: 0, LegL: 0, LegR: 0, ArmLZ: 1.0, ArmRZ: -1.0 }],
    [0.8, { Squash: 1.05, BodyY: 0.02, ArmLZ: 0.5, ArmRZ: -0.5 }],
    [1.0, { BodyRZ: 0.2, BodyX: 0.05, Squash: 0.95, BodyY: 0 }],
    [1.2, { BodyRZ: -0.2, BodyX: -0.05 }],
    [1.4, { BodyRZ: 0.15, BodyX: 0.03, Squash: 0.88 }],
  ] },
  dance4: { mouth: "grin", len: 1.0, wobble: [["BodyRY", 0.1, TAU]], keys: [
    [0, { ArmRX: -2.6, ArmRZ: -0.7, ArmLZ: -0.2, ArmLX: -0.3, BodyRZ: -0.15, HeadRZ: -0.25, HeadRY: 0.3, LegR: -0.4, Squash: 1.06, BodyY: 0.04, Mouth: 0.4 }],
    [0.25, { Squash: 0.88, BodyY: -0.02, LegR: 0 }],
    [0.5, { ArmRX: -0.3, ArmRZ: 0.6, BodyRZ: 0.15, HeadRZ: 0.25, HeadRY: -0.3, LegL: -0.4, Squash: 1.06, BodyY: 0.04 }],
    [0.75, { Squash: 0.88, BodyY: -0.02, LegL: 0 }],
  ] },
  chickenDance: { mouth: "o", len: 0.8, keys: [
    [0, { ArmLZ: 1.1, ArmRZ: -1.1, ArmLX: 0.3, ArmRX: 0.3, HeadRX: 0.35, BodyRX: 0.25, BodyY: -0.04, BodyZ: 0, Squash: 0.9, Mouth: 0.4, LegLZ: 0.25, LegRZ: -0.25, BodyRY: 0, BodyRZ: 0 }],
    [0.1, { ArmLZ: 0.2, ArmRZ: -0.2 }],
    [0.2, { ArmLZ: 1.1, ArmRZ: -1.1, HeadRX: -0.15, BodyZ: 0.05 }],
    [0.3, { ArmLZ: 0.2, ArmRZ: -0.2, HeadRX: 0.35, BodyZ: 0 }],
    [0.4, { BodyRY: 0.35, BodyRZ: 0.15, ArmLZ: 0.5, ArmRZ: -0.5 }],
    [0.5, { BodyRY: -0.35, BodyRZ: -0.15 }],
    [0.6, { BodyRY: 0.35, BodyRZ: 0.15 }],
  ] },
  theWorm: { mouth: "o", len: 1.6, loopFrom: 0.4, keys: [
    [0, {}],
    [0.15, { Squash: 0.8, BodyY: -0.05, ArmLZ: 1.5, ArmRZ: -1.5 }],
    [0.4, { BodyRX: 1.57, BodyY: 0.38, BodyZ: -0.7, ArmLZ: 1.0, ArmRZ: -1.0, ArmLX: -0.8, ArmRX: -0.8, HeadRX: -0.5, Squash: 1, Mouth: 0.4 }],
    [0.7, { BodyRX: 1.35, BodyY: 0.55, HeadRX: -0.8, LegL: 0.2, LegR: 0.2, Squash: 1.1 }],
    [1.0, { BodyRX: 1.75, BodyY: 0.42, BodyZ: -0.6, HeadRX: 0.1, LegL: 1.0, LegR: 1.0, Squash: 0.9 }],
    [1.3, { BodyRX: 1.57, BodyY: 0.38, BodyZ: -0.7, HeadRX: -0.3, LegL: 0.3, LegR: 0.3, Squash: 1 }],
  ] },
  sitDown: { mouth: "grin", len: 3.4, loopFrom: 0.6, keys: [
    [0, {}],
    [0.2, { Squash: 0.82, BodyY: -0.06 }],
    [0.42, { BodyY: -0.25, Squash: 0.82, LegL: -1.45, LegR: -1.45, LegLZ: 0.35, LegRZ: -0.35, ArmLX: -0.6, ArmRX: -0.6, ArmLZ: 0.6, ArmRZ: -0.6, BodyRX: -0.1 }],
    [0.6, { BodyY: -0.2, Squash: 0.98, ArmLZ: 0.45, ArmRZ: -0.45, HeadRZ: 0, HeadRY: 0 }],
    [1.4, { HeadRZ: 0.2, BodyRZ: 0.05, LegL: -1.3 }],
    [2.1, { HeadRZ: -0.15, BodyRZ: -0.04, LegL: -1.45, LegR: -1.3 }],
    [2.7, { HeadRZ: 0.05, HeadRY: 0.5, LegR: -1.45, BodyRZ: 0 }],
  ] },
  layDown: { mouth: "grin", len: 3.0, loopFrom: 0.75, wobble: [["LegL", 0.12, 7]], keys: [
    [0, {}],
    [0.2, { Squash: 0.85, BodyY: -0.04 }],
    [0.55, { BodyRX: -1.65, BodyY: 0.4, BodyZ: 0.7, Squash: 0.9, ...UP, LegL: -0.5, LegLZ: -0.3 }],
    [0.75, { BodyRX: -1.57, BodyY: 0.38, Squash: 1, Lid: -0.55, HeadRZ: 0 }],
    [1.6, { HeadRZ: 0.25, Lid: -0.6 }],
    [2.4, { HeadRZ: 0.05, Squash: 1.03 }],
  ] },
  makeItRain: { mouth: "grin", fx: "cash", len: 0.6, keys: [
    [0, { ArmRX: -0.6, ArmRZ: -0.4, ArmLX: -1.2, ArmLZ: -0.3, Squash: 0.95, HeadRX: -0.2, Mouth: 0.5, Brow: 0.05, BodyY: 0, BodyRZ: 0 }],
    [0.15, { ArmRX: -2.7, ArmRZ: -0.9, Squash: 1.06, BodyY: 0.03, BodyRZ: -0.06 }],
    [0.3, { ArmRX: -1.2, ArmRZ: -0.5, Squash: 0.95, BodyY: 0, BodyRZ: 0 }],
    [0.45, { ArmRX: -2.6, ArmRZ: -0.7, Squash: 1.04, BodyY: 0.02 }],
  ] },
  pushups: { mouth: "frown", len: 1.5, loopFrom: 0.5, wobble: [["ArmLZ", 0.04, 30], ["ArmRZ", 0.04, 33]], keys: [
    [0, {}],
    [0.25, { Squash: 0.85, BodyY: -0.04 }],
    [0.5, { BodyRX: 1.25, BodyY: 0.25, BodyZ: -0.55, ArmLX: -1.57, ArmRX: -1.57, ArmLZ: 0.2, ArmRZ: -0.2, HeadRX: -0.6, Squash: 1, Brow: -0.03, Mouth: -0.3 }],
    [1.0, { BodyRX: 1.45, BodyY: 0.12, ArmLZ: 0.75, ArmRZ: -0.75, HeadRX: -0.4, Squash: 0.92, Lid: -0.6 }],
  ] },
  airGuitar: { mouth: "o", len: 1.0, wobble: [["ArmRX", 0.35, 38], ["ArmLZ", 0.08, 5]], keys: [
    [0, { ArmLX: -1.1, ArmLZ: 0.8, ArmRX: -0.7, ArmRZ: 0.6, BodyRX: -0.15, HeadRX: 0.3, LegL: -0.35, Squash: 0.95, Lid: -0.6, Mouth: 0.5, Brow: -0.03, BodyRZ: 0 }],
    [0.25, { HeadRX: -0.35, Squash: 1.03 }],
    [0.5, { HeadRX: 0.3, Squash: 0.93, BodyRZ: 0.1 }],
    [0.75, { HeadRX: -0.35, Squash: 1.03, BodyRZ: -0.05 }],
  ] },
  beg: { mouth: "o", len: 1.4, loopFrom: 0.3, wobble: [["BodyRZ", 0.03, 12]], keys: [
    [0, {}],
    [0.3, { BodyY: -0.17, LegL: 1.4, LegR: 1.4, Squash: 0.9, ArmLX: -1.8, ArmRX: -1.8, ArmLZ: -0.55, ArmRZ: 0.55, Brow: 0.08, Lid: 0.25, BodyRX: 0, HeadRX: 0 }],
    [0.65, { ArmLX: -2.2, ArmRX: -2.2, HeadRX: -0.3, Squash: 1.04, BodyRX: -0.1 }],
    [1.0, { ArmLX: -1.7, ArmRX: -1.7, HeadRX: -0.15, Squash: 0.92, BodyRX: 0.05 }],
  ] },
  angry: { mouth: "frown", fx: "steam", len: 0.6, wobble: [["BodyRZ", 0.05, 40], ["HeadRZ", 0.06, 37]], keys: [
    [0, { ArmLX: -0.9, ArmRX: -0.9, ArmLZ: 0.6, ArmRZ: -0.6, BodyRX: 0.15, HeadRX: 0.15, Squash: 0.92, LegL: -0.4, LegR: 0, Brow: -0.07, Lid: -0.3, Mouth: -0.4, BodyY: 0.03 }],
    [0.15, { LegL: 0, Squash: 0.82, BodyY: -0.03, ArmLX: -1.3, ArmRX: -1.3 }],
    [0.3, { LegR: -0.4, Squash: 0.92, BodyY: 0.03, ArmLX: -0.9, ArmRX: -0.9 }],
    [0.45, { LegR: 0, Squash: 0.82, BodyY: -0.03, ArmLX: -1.3, ArmRX: -1.3 }],
  ] },
  bow: { mouth: "grin", keys: [
    [0, {}],
    [0.25, { ArmRX: 0.2, ArmRZ: -1.4, Squash: 1.06, BodyRX: -0.1 }],
    [0.6, { BodyRX: 0.6, BodyZ: -0.15, HeadRX: 0.3, ArmRX: -1.4, ArmRZ: 0.6, ArmLX: 0.9, ArmLZ: 0.3, LegL: 0.3, LegR: -0.2, Squash: 0.95, Lid: -1 }],
    [0.75, { BodyRX: 0.55 }],
    [1.4, { BodyRX: 0.58 }],
    [1.65, { BodyRX: -0.1, BodyZ: 0, Squash: 1.08, HeadRX: -0.15, ArmRX: 0, ArmRZ: -0.4, ArmLX: 0, ArmLZ: 0.4, LegL: 0, LegR: 0, Lid: 0 }],
    [2.0, ZERO],
  ] },
  yawn: { mouth: "o", wobble: [["ArmLZ", 0.03, 20]], keys: [
    [0, {}],
    [0.3, { Squash: 0.95, HeadRX: 0.1 }],
    [0.9, { ...UP, ArmLX: -0.3, ArmRX: -0.3, Squash: 1.15, BodyRX: -0.15, HeadRX: -0.4, Lid: -1, Mouth: 1.0, BodyY: 0.02 }],
    [1.5, { ArmLZ: 2.95, ArmRZ: -2.95, Squash: 1.18 }],
    [1.9, { ArmLZ: 0.5, ArmRZ: -0.5, ArmLX: 0, ArmRX: 0, Squash: 0.92, HeadRX: 0.15, Lid: -0.5, Mouth: 0, BodyRX: 0.05, BodyY: 0 }],
    [2.6, ZERO],
  ] },
};

/** Layered one-shots that override only the channels they key (blended in/out by `shotWeight`). */
export const SHOT_DEFS = {
  swing: { keys: [
    [0, { ArmRX: -1.2, ArmRZ: -0.9, ArmLX: -1.2, ArmLZ: -1.2, BodyRY: 0.35, BodyRX: 0, Squash: 1, HeadRY: 0, LegL: 0 }],
    [0.16, { ArmRX: -1.7, ArmRZ: -1.4, ArmLX: -1.6, ArmLZ: -0.8, BodyRY: 0.85, BodyRX: -0.08, Squash: 0.86, HeadRY: -0.3, LegL: -0.3 }],
    [0.28, { ArmRX: -0.45, ArmRZ: 0.9, ArmLX: -0.6, ArmLZ: -0.4, BodyRY: -0.9, BodyRX: 0.2, Squash: 1.14, HeadRY: 0.3 }],
    [0.4, { ArmRX: -0.3, ArmRZ: 1.5, BodyRY: -1.3, Squash: 0.95 }],
    [0.6, { ArmRX: -0.8, ArmRZ: 0.6, BodyRY: -0.5, Squash: 1, LegL: 0 }],
  ] },
  throw: { keys: [
    [0, { ArmRX: 0, ArmRZ: -0.28, ArmLX: 0, ArmLZ: 0.28, BodyRY: 0, BodyRX: 0, Squash: 1, LegL: 0, LegR: 0, HeadRX: 0 }],
    [0.22, { ArmRX: -2.9, ArmRZ: -0.4, ArmLX: -1.2, ArmLZ: 0.6, BodyRY: 0.5, BodyRX: -0.18, Squash: 0.88, LegL: -0.4, HeadRX: -0.1 }],
    [0.34, { ArmRX: -0.9, ArmRZ: 0.2, ArmLX: 0.4, BodyRY: -0.45, BodyRX: 0.3, Squash: 1.14, LegR: 0.35 }],
    [0.5, { ArmRX: -0.2, ArmRZ: 0.7, BodyRY: -0.6, BodyRX: 0.2, Squash: 0.96 }],
    [0.7, { ArmRX: -0.3, ArmRZ: 0.2, BodyRY: -0.2, BodyRX: 0.05, Squash: 1, LegL: 0, LegR: 0, HeadRX: 0 }],
  ] },
  reload: { keys: [
    [0, { ArmRX: -1.2, ArmRZ: 0.3, ArmLX: -0.6, ArmLZ: 0.2, HeadRX: 0, Squash: 1, BodyRX: 0 }],
    [0.15, { ArmRX: -0.9, ArmRZ: 0.7, HeadRX: 0.35, ArmLX: -0.4, ArmLZ: 0.5 }],
    [0.4, { ArmLX: -0.1, ArmLZ: 0.95 }],
    [0.55, { ArmLX: -1.3, ArmLZ: -0.55, Squash: 0.9, BodyRX: 0.06 }],
    [0.62, { Squash: 1.05, HeadRX: 0.25 }],
    [0.8, { ArmRX: -1.45, ArmRZ: 0.2, ArmLX: -0.9, ArmLZ: 0.1, HeadRX: -0.05, Squash: 1, BodyRX: 0 }],
    [1.0, { ArmRX: -1.3, ArmLX: -0.8, HeadRX: 0 }],
  ] },
} satisfies Record<string, EmoteDef>;
export type Shot = keyof typeof SHOT_DEFS;

export interface Track { def: EmoteDef; loop: boolean; n: number; len: number; from: number; times: Float32Array; vals: Float32Array; mask: Uint8Array }

export function compile(def: EmoteDef, loop: boolean): Track {
  const keys = def.keys;
  const n = keys.length + (loop ? 1 : 0);
  const times = new Float32Array(n);
  const vals = new Float32Array(n * N);
  const mask = new Uint8Array(N);
  const cur = new Float32Array(N);
  for (const k in REST) cur[P[k as Ch]] = REST[k as Ch]!;
  let fromRow = 0;
  const from = loop ? def.loopFrom ?? 0 : 0;
  keys.forEach(([kt, ch], i) => {
    for (const k in ch) { cur[P[k as Ch]] = ch[k as Ch]!; mask[P[k as Ch]] = 1; }
    times[i] = kt;
    vals.set(cur, i * N);
    if (kt <= from) fromRow = i;
  });
  const len = loop ? def.len ?? keys[keys.length - 1][0] + 0.25 : keys[keys.length - 1][0];
  if (loop) { times[n - 1] = len; vals.copyWithin((n - 1) * N, fromRow * N, fromRow * N + N); }
  return { def, loop, n, len, from, times, vals, mask };
}

export const EMOTE_TRACKS = Object.fromEntries(BODY_EMOTES.map((e) => [e.id, compile(EMOTE_DEFS[e.id], e.loop)])) as Record<EmoteId, Track>;
export const SHOT_TRACKS = Object.fromEntries(Object.entries(SHOT_DEFS).map(([k, d]) => [k, compile(d as EmoteDef, false)])) as Record<Shot, Track>;

/** Sample a track at te seconds (Catmull-Rom through the keys, so poses swing through with a little overshoot). */
export function sampleTrack(tr: Track, te: number, out: Float32Array) {
  const { times, vals, n } = tr;
  let tt = te < 0 ? 0 : te;
  if (tr.loop && tt > tr.len) tt = tr.from + ((tt - tr.from) % (tr.len - tr.from));
  if (tt > times[n - 1]) tt = times[n - 1];
  let i = 0;
  while (i < n - 2 && times[i + 1] <= tt) i++;
  const t0 = times[i], t1 = times[i + 1];
  const u = t1 > t0 ? (tt - t0) / (t1 - t0) : 1;
  const u2 = u * u, u3 = u2 * u;
  const a = Math.max(0, i - 1) * N, b = i * N, c = (i + 1) * N, d = Math.min(n - 1, i + 2) * N;
  for (let k = 0; k < N; k++) {
    const p0 = vals[a + k], p1 = vals[b + k], p2 = vals[c + k], p3 = vals[d + k];
    out[k] = 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (3 * p1 - p0 - 3 * p2 + p3) * u3);
  }
  const w = tr.def.wobble;
  if (w) for (let j = 0; j < w.length; j++) out[P[w[j][0]]] += w[j][1] * Math.sin(te * w[j][2]);
  const s = tr.def.spin;
  if (s && tt > s[0] && tt < s[1]) { const x = (tt - s[0]) / (s[1] - s[0]); out[P.BodyRY] += TAU * x * x * (3 - 2 * x); }
}

/** Blend-in/out weight of a one-shot at te seconds. */
export function shotWeight(tr: Track, te: number) {
  return Math.max(0, Math.min(1, te / 0.07, (tr.len - te) / 0.15));
}

export type FireKind = "pistol" | "smg" | "rifle" | "shotgun" | "launcher";
/** [duration s, kick strength] */
export const FIRE: Record<FireKind, [number, number]> = { pistol: [0.22, 1], smg: [0.09, 0.4], rifle: [0.16, 0.75], shotgun: [0.45, 1.8], launcher: [0.6, 2.3] };

/** Additive recoil: instant kick up and back, eased return, squash-stretch jolt. */
export function addRecoil(kind: FireKind, te: number, out: Float32Array) {
  const [dur, k] = FIRE[kind];
  const u = te / dur;
  if (u >= 1 || u < 0) return;
  const e = Math.min(1, u * 8) * (1 - u) * (1 - u);
  out[P.ArmRX] -= 0.55 * k * e;
  out[P.ArmLX] -= 0.45 * k * e;
  out[P.BodyRX] -= 0.1 * k * e;
  out[P.HeadRX] -= 0.18 * k * e;
  out[P.BodyZ] -= 0.05 * k * e;
  out[P.Squash] += Math.sin(u * TAU) * 0.07 * k * (1 - u);
  out[P.BodyRZ] += Math.sin(u * 25) * 0.04 * k * (1 - u);
  out[P.Lid] -= 0.5 * e;
  out[P.Brow] -= 0.03 * e;
}

export const FLINCH = 0.45;
/** Additive flinch away from a hit coming from local yaw `dir` (0 = from the front, PI/2 = from +X). */
export function addFlinch(dir: number, te: number, out: Float32Array) {
  const u = te / FLINCH;
  if (u >= 1 || u < 0) return;
  const e = Math.sin(Math.min(1, u * 5) * Math.PI / 2) * (1 - u) * (1 - u);
  const fx = Math.sin(dir), fz = Math.cos(dir);
  out[P.BodyRX] -= fz * 0.45 * e;
  out[P.BodyRZ] += fx * 0.45 * e + Math.sin(te * 45) * 0.08 * (1 - u);
  out[P.HeadRX] -= fz * 0.6 * e;
  out[P.HeadRZ] += fx * 0.5 * e;
  out[P.BodyX] -= fx * 0.08 * e;
  out[P.BodyZ] -= fz * 0.08 * e;
  out[P.ArmLZ] += 0.9 * e;
  out[P.ArmRZ] -= 0.9 * e;
  out[P.ArmLX] -= 0.4 * e;
  out[P.ArmRX] -= 0.4 * e;
  out[P.Squash] -= 0.15 * e;
  out[P.Lid] += 0.3 * e;
  out[P.Brow] += 0.06 * e;
}
