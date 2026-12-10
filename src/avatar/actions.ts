// Action anims (AN1): a keyed timeline per action (shared/acts.ts), layered over the base anim on the channels it
// keys, eased in and out (never snapping), with anim events at key beats (impacts, glass, sparks, cash, clicks...)
// that drive FX and let sounds attach. Pure data + math (no three.js), unit-tested.
//
// Channel conventions are poses.ts's: ArmRX < 0 swings the arm forward/up, ArmRZ > 0 brings the right arm across
// the body (ArmLZ < 0 the left), BodyX > 0 shifts to the avatar's left, BodyZ > 0 forward, BodyRY > 0 twists left.
import type { ActKind } from "../../shared/acts";
import type { HeldItem } from "./props";
import { compile, type EmoteDef, type Track } from "./poses";

export type ActEv = "impact" | "glass" | "sparks" | "cash" | "junk" | "click" | "door" | "whoosh";
export type ActProp = HeldItem | "crowbar" | "burger" | "spoon" | "cash" | "potion";
export interface ActDef extends EmoteDef {
  loop?: boolean;
  /** [seconds, event]: fired once per pass (every cycle for events inside a loop) */
  ev?: [number, ActEv][];
  /** held in the right hand while the act plays (between propAt[0] and propAt[1] s if given) */
  prop?: ActProp;
  propAt?: [number, number];
  /** 0..1: how hard the camera frames a big moment (only for my own avatar) */
  cam?: number;
  /** blend in / out seconds (default 0.15 / 0.25) */
  in?: number;
  out?: number;
  /** walking doesn't cancel it (seated or pinned acts) */
  sticky?: boolean;
}
export type ActTrack = Track & { def: ActDef };
type Kind = Exclude<ActKind, "stop">;

const KNEEL = { BodyY: -0.17, LegL: 1.4, LegR: 1.4 };

export const ACT_DEFS: Record<Kind, ActDef> = {
  // ---------- cars ----------
  /** seated already: starts outside the driver's door (avatar's left), ducks under the roof, slides in */
  enterCar: { sticky: true, in: 0.08, ev: [[0.75, "door"]], keys: [
    [0, { BodyX: 0.8, BodyY: 0.15, BodyRY: 1.3, BodyRX: 0, LegL: 0, LegR: 0, ArmLX: -2.4, ArmLZ: 0.3, ArmRX: -0.3, HeadRX: 0, Squash: 1 }],
    [0.3, { BodyX: 0.5, BodyY: 0.02, BodyRX: 0.4, BodyRY: 0.9, LegL: -0.7, HeadRX: 0.3, Squash: 0.9 }],
    [0.6, { BodyX: 0.12, BodyY: -0.02, BodyRX: 0.05, BodyRY: 0.2, LegL: -1.4, LegR: -1.0, ArmLX: -0.8, HeadRX: 0, Squash: 1.05 }],
    [0.9, { BodyX: 0, BodyY: -0.02, BodyRY: 0, BodyRX: -0.06, LegL: -1.45, LegR: -1.45, ArmLX: -1.25, ArmLZ: -0.35, ArmRX: -1.25, Squash: 1 }],
  ] },
  /** standing already: unfolds out of the door frame, stretches, shakes it off */
  exitCar: { in: 0.08, ev: [[0.1, "door"]], keys: [
    [0, { BodyY: -0.15, BodyRX: 0.4, BodyX: -0.35, LegL: -0.9, LegR: 0.1, HeadRX: 0.25, ArmLX: -1.9, ArmLZ: -0.2, ArmRX: -0.6, Squash: 0.88, BodyRZ: 0 }],
    [0.3, { BodyY: -0.04, BodyRX: 0.15, BodyX: -0.12, LegL: -0.3, HeadRX: 0, ArmLX: -1.2, Squash: 0.96 }],
    [0.55, { BodyY: 0.04, BodyRX: -0.1, BodyX: 0, LegL: 0, LegR: 0, ArmLX: -0.2, ArmLZ: 0.6, ArmRZ: -0.6, ArmRX: -0.2, Squash: 1.1, HeadRX: -0.15 }],
    [0.75, { BodyY: 0, BodyRX: 0, Squash: 1, ArmLZ: 0.3, ArmRZ: -0.3, HeadRX: 0, BodyRZ: 0.08 }],
    [0.9, { BodyRZ: 0 }],
  ] },
  /** GTA elbow: wind, crack, bigger wind, glass bursts, flinch away shielding the face, reach in for the lock */
  smash: { cam: 1, ev: [[0.42, "impact"], [1.12, "glass"], [1.12, "impact"]], keys: [
    [0, {}],
    [0.25, { BodyRY: 0.55, BodyRX: -0.05, ArmRX: 0.5, ArmRZ: -0.7, ArmLX: -0.6, ArmLZ: 0.5, Squash: 1.05, LegL: -0.2, Brow: -0.04, Lid: -0.2, Mouth: -0.4 }],
    [0.42, { BodyRY: -0.45, BodyRX: 0.22, BodyZ: 0.12, ArmRX: -1.55, ArmRZ: 0.55, ArmLX: 0.3, Squash: 0.88, LegL: -0.45, HeadRX: 0.1 }],
    [0.58, { BodyRY: -0.2, BodyZ: 0.02, ArmRX: -1.1, Squash: 1.04, HeadRZ: 0.12, Lid: 0.2 }],
    [0.95, { BodyRY: 0.8, BodyRX: -0.12, BodyY: 0.04, ArmRX: 0.7, ArmRZ: -0.9, Squash: 1.1, LegL: -0.3, HeadRZ: 0, Lid: -0.4, Mouth: -0.6 }],
    [1.12, { BodyRY: -0.6, BodyRX: 0.3, BodyZ: 0.18, BodyY: -0.04, ArmRX: -1.7, ArmRZ: 0.7, Squash: 0.84, LegL: -0.55, LegR: 0.15 }],
    [1.3, { BodyRY: -0.1, BodyRX: -0.2, BodyZ: -0.08, BodyY: 0, ArmLX: -2.0, ArmLZ: -0.4, ArmRX: -1.9, ArmRZ: 0.6, HeadRX: 0.25, HeadRZ: -0.15, Lid: -1, Mouth: 0.8, Squash: 0.92, LegL: 0, LegR: 0 }],
    [1.6, { BodyRY: 0, BodyRX: 0.15, BodyZ: 0.1, ArmRX: -1.5, ArmRZ: 0.1, ArmLX: -0.3, ArmLZ: 0.3, HeadRX: 0.1, HeadRZ: 0, Lid: 0, Mouth: 0.3, Squash: 1 }],
    [1.8, { ArmRX: -1.3, ArmRZ: 0.3 }],
    [2.0, { ArmRX: -1.45, ArmRZ: 0.05 }],
  ] },
  /** crowbar: jam it in, heave back with the whole body, the lock pops and you stagger */
  pry: { cam: 1, prop: "crowbar", ev: [[0.45, "impact"], [1.42, "glass"], [1.42, "impact"]], keys: [
    [0, {}],
    [0.2, { ArmRX: -1.4, ArmLX: -1.4, ArmRZ: 0.35, ArmLZ: -0.35, BodyRX: 0.15, BodyZ: 0.08, Squash: 0.97 }],
    [0.45, { BodyZ: 0.16, BodyRX: 0.28, Squash: 0.9, ArmRX: -1.15, ArmLX: -1.15 }],
    [0.9, { BodyRX: -0.22, BodyZ: -0.1, ArmRX: -0.6, ArmLX: -0.6, LegL: -0.5, Squash: 1.08, Mouth: 0.6, Lid: -0.6, HeadRX: -0.2, BodyRZ: 0.06 }],
    [1.15, { BodyRZ: -0.06, Squash: 1.04 }],
    [1.32, { BodyRX: -0.34, BodyZ: -0.14, ArmRX: -0.4, ArmLX: -0.4, LegL: -0.7, Squash: 1.12, BodyRZ: 0.05 }],
    [1.42, { BodyRX: -0.5, BodyZ: -0.25, BodyY: 0.05, LegL: -0.3, ArmRX: -0.9, ArmLX: -0.7, Squash: 0.9, Lid: 0.3, Brow: 0.08, Mouth: 1, BodyRZ: 0 }],
    [1.75, { BodyRX: 0.05, BodyZ: 0, BodyY: 0, LegL: 0, ArmRX: -0.3, ArmLX: -0.2, HeadRX: 0, HeadRZ: 0.15, Lid: 0, Brow: 0.03, Mouth: 0.5, Squash: 1 }],
    [2.0, { HeadRZ: 0 }],
  ] },
  /** yank the door, grab the driver by the collar, fling them out, hop in */
  carjack: { cam: 1, sticky: true, ev: [[0.3, "door"], [0.75, "whoosh"]], keys: [
    [0, {}],
    [0.15, { ArmRX: -1.5, ArmRZ: -0.3, BodyRX: 0.15, BodyZ: 0.1, LegL: -0.3, Squash: 0.95 }],
    [0.3, { BodyRY: 0.7, ArmRX: -0.6, ArmRZ: -1.2, BodyRX: -0.15, BodyZ: -0.05, Squash: 1.08 }],
    [0.5, { BodyRY: -0.1, ArmRX: -1.6, ArmLX: -1.6, ArmRZ: 0.3, ArmLZ: -0.3, BodyRX: 0.3, BodyZ: 0.2, Squash: 0.9, Brow: -0.05, Mouth: -0.6, LegL: -0.5 }],
    [0.75, { BodyRY: 0.9, ArmRX: -1.0, ArmLX: -1.2, ArmRZ: -1.4, ArmLZ: 1.2, BodyRX: -0.1, BodyZ: 0, Squash: 1.12, LegL: 0, LegR: 0.4, HeadRY: -0.5 }],
    [1.0, { BodyY: 0.12, Squash: 0.9, BodyRY: -0.2, LegL: -0.6, LegR: -0.6, ArmRX: -0.5, ArmLX: -0.5, ArmRZ: 0, ArmLZ: 0.3, HeadRY: 0, Mouth: 0.4, Brow: 0.04 }],
    [1.3, { BodyY: 0, Squash: 1, BodyRY: 0 }],
  ] },
  /** seated: dive under the dash, fiddle, ZAP, again, the engine catches, fist pump (legs stay in the drive pose) */
  hotwire: { cam: 0.6, sticky: true, ev: [[0.9, "sparks"], [1.2, "sparks"], [1.2, "impact"], [1.75, "sparks"]], keys: [
    [0, {}],
    [0.25, { BodyRX: 0.55, BodyRY: -0.3, BodyY: -0.05, HeadRX: 0.3, ArmRX: -1.2, ArmLX: -1.2, ArmRZ: 0.3, ArmLZ: -0.4 }],
    [0.5, { ArmRX: -1.0, ArmLX: -1.35 }],
    [0.7, { ArmRX: -1.3, ArmLX: -1.05 }],
    [0.9, { ArmRX: -1.0, ArmLX: -1.35, Lid: -0.3 }],
    [1.2, { BodyRX: 0.05, BodyY: 0.06, Squash: 1.15, ArmRZ: -0.9, ArmLZ: 0.9, ArmRX: -0.8, ArmLX: -0.8, Lid: 0.3, Brow: 0.1, Mouth: 1 }],
    [1.45, { BodyRX: 0.5, BodyY: -0.05, Squash: 0.95, ArmRX: -1.1, ArmLX: -1.25, ArmRZ: 0.3, ArmLZ: -0.4, Lid: -0.4, Brow: -0.03, Mouth: -0.4 }],
    [1.75, { BodyRX: -0.1, BodyRY: 0, BodyY: 0, HeadRX: -0.2, ArmRX: -2.7, ArmRZ: -0.2, ArmLX: -0.6, ArmLZ: 0.3, Squash: 1.08, Mouth: 0.5, Lid: 0, Brow: 0.05 }],
    [1.9, { ArmRX: -2.3 }],
    [2.05, { ArmRX: -2.7 }],
    [2.3, { ArmRX: -1.25, ArmRZ: 0.35, ArmLX: -1.25, ArmLZ: -0.35, HeadRX: 0, BodyRX: -0.06, Squash: 1, Mouth: 0 }],
  ] },

  // ---------- robbery ----------
  /** till: bag in the right hand, left hand grabs fistfuls and stuffs them in, nervous glances */
  register: { loop: true, loopFrom: 0.3, len: 1.05, cam: 0.5, prop: "cashBag", ev: [[0.55, "cash"]], keys: [
    [0, {}],
    [0.3, { BodyRX: 0.2, HeadRX: 0.25, ArmRX: -0.9, ArmRZ: 0.35, ArmLX: -1.5, ArmLZ: 0.1, BodyRY: 0.25, Squash: 1, HeadRZ: 0, HeadRY: 0 }],
    [0.55, { ArmLX: -1.0, ArmLZ: -0.55, BodyRY: -0.15, Squash: 0.94 }],
    [0.8, { ArmLX: -1.5, ArmLZ: 0.1, BodyRY: 0.25, Squash: 1.02, HeadRZ: 0.15, HeadRY: 0.4 }],
    [0.95, { HeadRZ: 0, HeadRY: 0 }],
  ] },
  /** kneel, ear to the door, turn the dial a notch at a time (click, click, click), ooh */
  safeCrack: { loop: true, loopFrom: 0.45, len: 1.6, cam: 0.9, sticky: true, ev: [[0.6, "click"], [0.8, "click"], [1.0, "click"]], keys: [
    [0, {}],
    [0.45, { ...KNEEL, BodyRX: 0.25, BodyZ: 0.08, HeadRZ: 0.45, HeadRX: 0.1, ArmRX: -1.4, ArmRZ: 0.1, ArmLX: -1.2, ArmLZ: 0.2, Squash: 0.92, Lid: -0.5, Brow: 0, Mouth: 0 }],
    [0.6, { ArmRZ: -0.15, ArmRX: -1.35 }],
    [0.8, { ArmRZ: 0.15, ArmRX: -1.45 }],
    [1.0, { ArmRZ: -0.15, ArmRX: -1.35 }],
    [1.15, { HeadRZ: 0.6, Brow: 0.08, Lid: 0.3, Mouth: 0.4, BodyZ: 0.12 }],
    [1.4, { HeadRZ: 0.45, Brow: 0, Lid: -0.5, Mouth: 0, BodyZ: 0.08, ArmRZ: 0.1, ArmRX: -1.4 }],
  ] },
  /** the host says it's open: haul the door, gasp, cash spills, scoop it up, hug it, stand */
  safeOpen: { cam: 1, ev: [[0.35, "door"], [0.5, "cash"], [0.95, "cash"]], keys: [
    [0, { ...KNEEL, BodyRX: 0.2, ArmRX: -1.4, ArmLX: -1.2, ArmRZ: 0, ArmLZ: 0, BodyRY: 0, Squash: 0.95 }],
    [0.25, { ArmRX: -1.5, ArmRZ: -0.2, BodyRX: 0.3 }],
    [0.4, { BodyRX: -0.3, ArmRX: -0.5, ArmRZ: -0.9, BodyRY: 0.4, Squash: 1.06 }],
    [0.6, { BodyRX: -0.15, BodyRY: 0, ArmLZ: 2.0, ArmRZ: -2.0, ArmLX: -0.3, ArmRX: -0.3, Lid: 0.3, Brow: 0.1, Mouth: 1, Squash: 1.12 }],
    [0.95, { BodyRX: 0.5, ArmRX: -0.6, ArmLX: -0.6, ArmRZ: 0.6, ArmLZ: -0.6, Lid: 0, Mouth: 0.6, Squash: 0.92 }],
    [1.3, { BodyRX: 0.05, ArmRX: -1.4, ArmLX: -1.4, ArmRZ: 0.9, ArmLZ: -0.9, Squash: 1.08, HeadRZ: 0.15, Lid: -0.6 }],
    [1.7, { BodyY: 0, LegL: 0, LegR: 0, BodyRX: 0, HeadRZ: 0 }],
  ] },
  /** drawers / lockers: bent over digging with both hands, junk flies over the shoulder */
  rummage: { loop: true, loopFrom: 0.25, len: 1.0, ev: [[0.45, "junk"], [0.65, "junk"]], keys: [
    [0, {}],
    [0.25, { BodyRX: 0.45, HeadRX: 0.3, ArmRX: -0.9, ArmLX: -0.9, ArmRZ: 0.1, ArmLZ: -0.1, Squash: 0.95, BodyRY: 0.15 }],
    [0.45, { ArmRX: -1.25, ArmLX: -0.6, BodyRY: -0.15, Squash: 0.92 }],
    [0.65, { ArmRX: -2.5, ArmRZ: -0.3, BodyRX: 0.25, HeadRX: 0.05, Squash: 1.04, BodyRY: 0.1 }],
    [0.85, { ArmRX: -0.7, ArmRZ: 0.1, ArmLX: -1.25, BodyRX: 0.45, HeadRX: 0.3, Squash: 0.95 }],
  ] },
  /** both fists overhead, slam the case (glass), wince, then grab-grab-pocket on a loop */
  jewelSmash: { loop: true, loopFrom: 0.75, len: 1.45, cam: 0.8, ev: [[0.42, "glass"], [0.42, "impact"], [0.95, "cash"], [1.15, "cash"]], keys: [
    [0, {}],
    [0.3, { ArmLX: -2.7, ArmRX: -2.7, ArmLZ: 0.2, ArmRZ: -0.2, BodyRX: -0.2, Squash: 1.12, BodyY: 0.05, LegL: -0.3, Mouth: -0.5 }],
    [0.42, { ArmLX: -1.0, ArmRX: -1.0, BodyRX: 0.45, Squash: 0.82, BodyY: -0.06, LegL: -0.5 }],
    [0.55, { Lid: -1, HeadRX: -0.15, Squash: 0.95, BodyRX: 0.2, BodyY: 0, Mouth: 0.7 }],
    [0.75, { ArmRX: -1.25, ArmLX: -0.7, ArmRZ: 0, ArmLZ: 0, BodyRX: 0.3, BodyRY: 0, Lid: 0, HeadRX: 0.2, HeadRY: 0, LegL: 0, Mouth: 0.3, Squash: 1 }],
    [0.95, { ArmRX: -0.7, ArmLX: -1.25, BodyRY: 0.15 }],
    [1.15, { ArmRX: 0.3, ArmLX: 0.3, ArmRZ: -0.1, ArmLZ: 0.1, BodyRY: 0, Squash: 0.95, HeadRY: 0.5, Mouth: 0.5 }],
    [1.3, { HeadRY: -0.4 }],
  ] },
  /** jab the keypad, glance both ways, take the cash, fan yourself with it */
  atm: { cam: 0.4, prop: "cash", propAt: [1.5, 9], ev: [[0.35, "click"], [0.55, "click"], [0.75, "click"], [1.55, "cash"]], keys: [
    [0, {}],
    [0.2, { ArmRX: -1.35, ArmRZ: 0.25, HeadRX: 0.15, BodyRX: 0.08 }],
    [0.35, { ArmRX: -1.2 }], [0.45, { ArmRX: -1.4 }], [0.55, { ArmRX: -1.2 }], [0.65, { ArmRX: -1.4 }], [0.75, { ArmRX: -1.2 }],
    [1.05, { HeadRY: 0.9, HeadRX: 0, ArmRX: -1.3, Lid: 0.2 }],
    [1.3, { HeadRY: -0.7 }],
    [1.55, { HeadRY: 0, ArmRX: -1.5, BodyRX: 0.15, Lid: 0 }],
    [1.85, { ArmRX: -2.3, ArmRZ: 0.6, BodyRX: -0.05, HeadRX: -0.1, Mouth: 0.5, Squash: 1.06 }],
    [2.2, { ArmRX: -1.9, ArmRZ: 0.5, Squash: 1 }],
  ] },
  /** a held-up clerk: trembling, wide-eyed, stuffing the bag as fast as they can */
  clerkFill: { loop: true, loopFrom: 0.3, len: 1.0, prop: "cashBag", sticky: true, wobble: [["BodyRZ", 0.03, 40]], ev: [[0.55, "cash"]], keys: [
    [0, {}],
    [0.3, { BodyRX: 0.15, ArmRX: -0.9, ArmRZ: 0.35, ArmLX: -1.4, ArmLZ: 0.15, Brow: 0.08, Lid: 0.3, Mouth: 0.8, HeadRY: -0.3, Squash: 1 }],
    [0.55, { ArmLX: -1.0, ArmLZ: -0.55, Squash: 0.95, HeadRY: 0.3 }],
    [0.8, { ArmLX: -1.4, ArmLZ: 0.15, Squash: 1.02, HeadRY: -0.3 }],
  ] },

  // ---------- people ----------
  shove: { ev: [[0.25, "impact"]], keys: [
    [0, {}],
    [0.12, { BodyRX: -0.1, ArmRX: -1.1, ArmLX: -1.1, ArmRZ: 0.25, ArmLZ: -0.25, Squash: 1.06, Mouth: -0.5 }],
    [0.25, { BodyRX: 0.3, BodyZ: 0.2, ArmRX: -1.6, ArmLX: -1.6, ArmRZ: 0.1, ArmLZ: -0.1, Squash: 0.88, LegL: -0.5 }],
    [0.45, { BodyRX: 0.1, BodyZ: 0.08, ArmRX: -1.2, ArmLX: -1.2, Squash: 1.03 }],
    [0.7, { BodyRX: 0, BodyZ: 0, LegL: 0, ArmRX: -0.3, ArmLX: -0.3, Mouth: 0 }],
  ] },
  /** cop dive: crouch, launch arms-first, belly-flop, hold them down */
  tackle: { cam: 0.7, sticky: true, out: 0.5, ev: [[0.6, "impact"]], keys: [
    [0, {}],
    [0.15, { BodyY: -0.08, BodyRX: 0.4, Squash: 0.85, ArmRX: 0.4, ArmLX: 0.4, LegL: -0.3 }],
    [0.4, { BodyRX: 1.25, BodyZ: 0.6, BodyY: 0.15, ArmRX: -2.7, ArmLX: -2.7, ArmRZ: 0.2, ArmLZ: -0.2, LegL: 0.5, LegR: 0.6, Squash: 1.12, Mouth: 1, Brow: 0.06 }],
    [0.6, { BodyRX: 1.45, BodyY: -0.32, BodyZ: 0.85, Squash: 0.8, LegL: 0.3, LegR: 0.3 }],
    [0.9, { Squash: 1, ArmRX: -2.9, ArmLX: -2.9 }],
    [1.2, { BodyRX: 1.4 }],
  ] },
  /** on your knees, hands behind your back, head hung, the odd sulky sigh */
  busted: { sticky: true, out: 0.4, keys: [
    [0, {}],
    [0.5, { ...KNEEL, Squash: 0.92, BodyRX: 0.1, HeadRX: 0.3, HeadRZ: 0, ArmRX: 0.9, ArmLX: 0.9, ArmRZ: 0.35, ArmLZ: -0.35, Mouth: -0.5, Lid: -0.3, Brow: 0 }],
    [1.2, { HeadRX: 0.4, Squash: 0.88, BodyRX: 0.15 }],
    [1.6, { HeadRX: 0.2, HeadRZ: 0.2, Squash: 0.94, Brow: 0.05 }],
    [2.0, { HeadRZ: 0, Brow: 0 }],
    [2.8, { HeadRX: 0.3, Squash: 0.9 }],
  ] },
  /** kneel, pump-pump, look at the camera like "is this right?", pump-pump */
  cpr: { loop: true, loopFrom: 0.3, len: 1.5, cam: 0.6, sticky: true, ev: [[0.45, "impact"], [0.75, "impact"]], keys: [
    [0, {}],
    [0.3, { ...KNEEL, BodyRX: 0.4, ArmRX: -0.75, ArmLX: -0.75, ArmRZ: 0.25, ArmLZ: -0.25, HeadRX: 0.2, HeadRY: 0, Squash: 0.95, Brow: 0, Lid: 0, Mouth: 0 }],
    [0.45, { BodyRX: 0.58, ArmRX: -0.5, ArmLX: -0.5, Squash: 0.84 }],
    [0.6, { BodyRX: 0.35, ArmRX: -0.8, ArmLX: -0.8, Squash: 1.06 }],
    [0.75, { BodyRX: 0.58, ArmRX: -0.5, ArmLX: -0.5, Squash: 0.84 }],
    [0.9, { BodyRX: 0.35, ArmRX: -0.8, ArmLX: -0.8, Squash: 1.06 }],
    [1.05, { HeadRY: 0.7, HeadRX: -0.05, Brow: 0.08, Lid: 0.3, Mouth: 0.6, BodyRX: 0.3, Squash: 1 }],
    [1.3, { HeadRY: 0, HeadRX: 0.2, Brow: 0, Lid: 0, Mouth: 0, BodyRX: 0.4 }],
  ] },
  pickup: { ev: [[0.32, "impact"]], keys: [
    [0, {}],
    [0.3, { BodyY: -0.12, BodyRX: 0.55, LegL: -0.3, LegR: 0.2, Squash: 0.86, ArmRX: -0.5, ArmRZ: 0.15, HeadRX: 0.3 }],
    [0.5, { BodyY: 0.02, BodyRX: -0.05, LegL: 0, LegR: 0, Squash: 1.07, ArmRX: -1.3, HeadRX: -0.05, Mouth: 0.4 }],
    [0.8, { BodyY: 0, BodyRX: 0, Squash: 1, ArmRX: -0.6, HeadRX: 0, Mouth: 0 }],
  ] },
  drop: { ev: [[0.35, "impact"]], keys: [
    [0, {}],
    [0.2, { ArmRX: -1.2, ArmRZ: -0.1, HeadRX: 0.2, BodyRX: 0.08 }],
    [0.35, { ArmRX: -0.9, ArmRZ: -0.4, Squash: 1.04, Lid: 0.2 }],
    [0.7, { ArmRX: -0.2, ArmRZ: -0.3, HeadRX: 0, BodyRX: 0, Squash: 1, Lid: 0 }],
  ] },
  /** hold the cash out at chest height (meets the taker's hand), let go, little wave */
  give: { prop: "cash", propAt: [0, 0.75], ev: [[0.72, "cash"]], keys: [
    [0, {}],
    [0.35, { ArmRX: -1.45, ArmRZ: 0.1, BodyRX: 0.12, BodyZ: 0.06, Squash: 0.97, Mouth: 0.4 }],
    [0.7, { ArmRX: -1.55, Squash: 1.02 }],
    [0.85, { ArmRX: -1.1, ArmRZ: -0.2 }],
    [1.2, { ArmRX: -0.3, ArmRZ: -0.28, BodyRX: 0, BodyZ: 0, Mouth: 0, Squash: 1 }],
  ] },
  /** reach, take it, sniff the money */
  take: { prop: "cash", propAt: [0.7, 9], keys: [
    [0, {}],
    [0.35, { ArmRX: -1.35, ArmRZ: 0.15, BodyRX: 0.1, BodyZ: 0.05, Brow: 0.06 }],
    [0.7, { ArmRX: -1.5 }],
    [1.0, { ArmRX: -2.2, ArmRZ: 0.55, HeadRX: 0.1, BodyRX: -0.05, BodyZ: 0, Squash: 1.07, Lid: -0.6, Mouth: 0.5 }],
    [1.3, { ArmRX: -1.8, ArmRZ: 0.4, Squash: 1 }],
  ] },
  eat: { prop: "burger", ev: [[0.45, "impact"], [0.85, "impact"]], keys: [
    [0, {}],
    [0.35, { ArmRX: -2.3, ArmRZ: 0.6, HeadRX: 0.05 }],
    [0.45, { HeadRX: 0.18, Mouth: 1, Squash: 0.94 }],
    [0.6, { HeadRX: 0, Mouth: -0.3, Squash: 1.02, ArmRX: -1.6 }],
    [0.75, { ArmRX: -2.3, Mouth: 0.6 }],
    [0.85, { HeadRX: 0.18, Mouth: 1, Squash: 0.94 }],
    [1.05, { Mouth: -0.2, Squash: 1.03, ArmRX: -1.3, HeadRX: 0 }],
    [1.25, { Lid: -0.7, Squash: 1.08, Mouth: 0.4 }],
    [1.5, { Lid: 0, Squash: 1, Mouth: 0 }],
  ] },
  drink: { prop: "drink", ev: [[0.55, "impact"], [0.85, "impact"]], keys: [
    [0, {}],
    [0.35, { ArmRX: -2.2, ArmRZ: 0.5, HeadRX: -0.2 }],
    [0.55, { HeadRX: -0.3, Squash: 1.04 }],
    [0.7, { Squash: 0.97 }],
    [0.85, { Squash: 1.04, HeadRX: -0.32 }],
    [1.1, { ArmRX: -1.2, ArmRZ: 0.3, HeadRX: 0.05, Squash: 1.1, Lid: -0.7, Mouth: 0.7 }],
    [1.5, { ArmRX: -0.8, Squash: 1, Lid: 0, Mouth: 0.2 }],
  ] },
  /** phone out while the phone UI is open: thumb-scrolling, the odd reaction */
  phone: { loop: true, loopFrom: 0.35, len: 2.0, prop: "phone", wobble: [["ArmRX", 0.03, 25]], keys: [
    [0, {}],
    [0.35, { ArmRX: -1.3, ArmRZ: 0.35, HeadRX: 0.28, ArmLX: -0.9, ArmLZ: -0.2, HeadRZ: 0, Brow: 0, Mouth: 0 }],
    [1.1, { HeadRZ: 0.1, Brow: 0.03 }],
    [1.5, { HeadRZ: -0.05, Brow: 0, Mouth: 0.3 }],
    [1.8, { HeadRZ: 0, Mouth: 0 }],
  ] },
  /** stir the pot, flick an ingredient in, shake the bottle */
  brew: { cam: 0.5, prop: "spoon", ev: [[0.3, "click"], [0.75, "click"], [1.35, "impact"], [1.85, "click"], [2.05, "click"], [2.25, "click"]], keys: [
    [0, {}],
    [0.15, { ArmRX: -1.2, ArmRZ: 0.35, BodyRX: 0.2, HeadRX: 0.3 }],
    [0.3, { ArmRZ: -0.05, BodyRY: 0.1 }],
    [0.45, { ArmRZ: 0.35, ArmRX: -1.0, BodyRY: -0.1 }],
    [0.6, { ArmRZ: -0.05, ArmRX: -1.2, BodyRY: 0.1 }],
    [0.75, { ArmRZ: 0.35, ArmRX: -1.0, BodyRY: -0.1 }],
    [1.15, { ArmRX: -0.6, ArmRZ: 0, BodyRY: 0, ArmLX: -2.6, ArmLZ: 0.2, HeadRX: -0.2, Brow: 0.06 }],
    [1.35, { ArmLX: -1.3, ArmLZ: -0.3, HeadRX: 0.25, Squash: 0.94 }],
    [1.6, { ArmLX: -0.3, ArmLZ: 0.3, ArmRX: -2.2, ArmRZ: 0.3, HeadRX: -0.1, Squash: 1.05, Brow: 0 }],
    [1.8, { ArmRZ: -0.25, Squash: 0.96, BodyRZ: 0.06 }],
    [2.0, { ArmRZ: 0.35, Squash: 1.05, BodyRZ: -0.06 }],
    [2.2, { ArmRZ: -0.25, Squash: 0.96, BodyRZ: 0.06 }],
    [2.6, { ArmRX: -1.0, ArmRZ: 0.2, BodyRZ: 0, Squash: 1, Mouth: 0.6, BodyRX: 0, HeadRX: 0 }],
  ] },
  knock: { ev: [[0.3, "impact"], [0.5, "impact"], [0.7, "impact"]], keys: [
    [0, {}],
    [0.18, { ArmRX: -1.7, ArmRZ: 0.15, BodyRX: -0.03 }],
    [0.3, { ArmRX: -1.45, BodyRX: 0.06, Squash: 0.97 }],
    [0.4, { ArmRX: -1.75, BodyRX: -0.02, Squash: 1 }],
    [0.5, { ArmRX: -1.45, BodyRX: 0.06, Squash: 0.97 }],
    [0.6, { ArmRX: -1.75, BodyRX: -0.02, Squash: 1 }],
    [0.7, { ArmRX: -1.45, BodyRX: 0.06, Squash: 0.97 }],
    [0.95, { ArmRX: 0.5, ArmLX: 0.5, ArmRZ: 0.2, ArmLZ: -0.2, BodyRX: -0.05, Squash: 1.04, HeadRZ: 0.15, Mouth: 0.4 }],
    [1.1, { HeadRZ: 0.1 }],
  ] },
  /** shoulder through a building door */
  openDoor: { ev: [[0.3, "door"]], keys: [
    [0, {}],
    [0.2, { ArmRX: -1.3, ArmRZ: 0.2, BodyRX: 0.08 }],
    [0.35, { ArmRX: -1.65, BodyZ: 0.18, BodyRX: 0.18, BodyRY: 0.3, Squash: 0.95, LegL: -0.4 }],
    [0.6, { ArmRX: -0.8, BodyZ: 0.05, BodyRX: 0.05, BodyRY: 0.1, Squash: 1.03, LegL: 0 }],
    [0.8, { ArmRX: -0.2, BodyZ: 0, BodyRY: 0, BodyRX: 0 }],
  ] },
  /** hands on the wall, tuck-hop over, splat landing */
  vault: { sticky: true, ev: [[0.15, "impact"], [0.65, "impact"]], keys: [
    [0, {}],
    [0.15, { ArmRX: -1.6, ArmLX: -1.6, BodyRX: 0.3, Squash: 0.88, BodyY: -0.05 }],
    [0.4, { BodyY: 0.6, BodyRX: 0.4, LegL: -1.2, LegR: -1.0, LegLZ: 0.4, LegRZ: -0.4, ArmRX: -0.6, ArmLX: -0.6, ArmRZ: -0.8, ArmLZ: 0.8, Squash: 1.1, Mouth: 0.8 }],
    [0.65, { BodyY: -0.06, BodyRX: 0.15, LegL: 0, LegR: 0, LegLZ: 0, LegRZ: 0, Squash: 0.84, ArmRZ: -0.5, ArmLZ: 0.5 }],
    [0.9, { BodyY: 0, BodyRX: 0, Squash: 1, Mouth: 0 }],
  ] },
};

export const ACT_TRACKS = Object.fromEntries(Object.entries(ACT_DEFS).map(([k, d]) => [k, compile(d, !!d.loop)])) as Record<Kind, ActTrack>;

/** Left-right mirror of a pose: swap the Arm/Leg L and R channels, negate sideways moves and Y/Z rotations. */
export function mirrorPose(k: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [c, v] of Object.entries(k)) {
    const m = c.replace(/^(Arm|Leg)([LR])/, (_, a: string, s: string) => a + (s === "L" ? "R" : "L"));
    out[m] = c === "BodyX" || /R[YZ]$/.test(c) || /^(Arm|Leg)[LR]Z$/.test(c) ? -v : v;
  }
  return out;
}
/** Getting in / out on the far side of the car (front passenger, right rear) plays the driver-side act mirrored. */
export const MIRROR_TRACKS: Partial<Record<Kind, ActTrack>> = Object.fromEntries((["enterCar", "exitCar"] as const).map((k) =>
  [k, compile({ ...ACT_DEFS[k], keys: ACT_DEFS[k].keys.map(([t, p]) => [t, mirrorPose(p as Record<string, number>)]) } as ActDef, false)]));

const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Blend weight at te seconds into the act: smoothstep in, smoothstep out before a one-shot ends or after stopAt (-1 = not stopped). */
export function actWeight(tr: ActTrack, te: number, stopAt: number) {
  const d = tr.def, out = d.out ?? 0.25;
  let w = smooth(te / (d.in ?? 0.15));
  if (!tr.loop) w = Math.min(w, smooth((tr.len - te) / out));
  if (stopAt >= 0) w = Math.min(w, smooth(1 - (te - stopAt) / out));
  return w;
}

const local = (tr: ActTrack, t: number) => (tr.loop && t > tr.len ? tr.from + ((t - tr.from) % (tr.len - tr.from)) : t);

/** Calls on(event) for every event between t0 (exclusive) and t1 (inclusive); loops repeat their events each cycle. */
export function actEvents(tr: ActTrack, t0: number, t1: number, on: (e: ActEv) => void) {
  const ev = tr.def.ev;
  if (!ev || t1 <= t0) return;
  const a = local(tr, t0), b = local(tr, t1);
  for (let i = 0; i < ev.length; i++) {
    const et = ev[i][0];
    if (b >= a ? et > a && et <= b : (et > a && et <= tr.len) || (et > tr.from && et <= b)) on(ev[i][1]);
  }
}
