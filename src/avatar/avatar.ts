// Goofy cartoon characters built from primitives, with procedural animation.
// Origin at the feet, facing +Z, about 1.7 units tall. At most 15 draw calls each
// (legs 2, torso, outfit detail, arms 2, head, hair, eyes, pupils, brows, mouth, hat 2, accessory).

import {
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshToonMaterial,
  type Material,
  Object3D,
  Vector3,
  Quaternion,
  Matrix4,
  Skeleton,
  SkinnedMesh,
  Sphere,
  type Bone,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  BoxGeometry,
  CapsuleGeometry,
  CircleGeometry,
  SRGBColorSpace,
} from "three";
import { ANIMS, type Anim, type EmoteId, type Look } from "../../shared/protocol";
import { type Quality, geo, mat, merge, seg } from "./toon";
import { EMOTE_TRACKS, P, SHOT_TRACKS, addFlinch, addRecoil, poseFor, sampleTrack, shotWeight, FLINCH, type FireKind, type Fx, type Mouth, type Shot, type Track } from "./poses";
import { type HeldItem } from "./props";
import { ACT_TRACKS, MIRROR_TRACKS, actEvents, actWeight, type ActEv, type ActProp, type ActTrack } from "./actions";
import { ACT_PROP_PARTS } from "./act-props";
import { createPotionLook, type PotionLook } from "./potion-look";
import { screenClamp } from "./screen-clamp";
import type { ActKind } from "../../shared/acts";
import { avatarModelsReady, buildLook, loadAvatarModels } from "./look-parts";
import { toon } from "../world/materials";

export interface Avatar {
  root: Group;
  height: number;
  setLook(look: Look): void;
  setAnim(anim: Anim): void;
  update(dt: number, speed: number): void;
  emote(emoji: string): void;
  say(text: string): void;
  flop(): void;
  /** Throw a quick right jab (one-shot). */
  punch(): void;
  /** Flinch from a hit (one-shot). */
  hit(): void;
  /** Knocked out: lie flat with stars, eyes shut. */
  setKO(on: boolean): void;
  /** Holding someone over your head: both arms up. */
  setCarrying?(on: boolean): void;
  /** Being carried: lie flat (centred on the root), legs and arms flailing. */
  setCarried?(on: boolean): void;
  dispose(): void;
  /** Optional: see-through, 1 = solid, 0 = gone (a crewmate between the camera and you fades out, Q7 #7). */
  setFade?(alpha: number): void;
  /** Optional: tilt the body into a turn. Positive leans toward the avatar's left (+X). Smoothed, clamped to ±0.5. */
  setLean?(rad: number): void;
  /** Optional: the wheel a driver holds, -1..1 (+ = right): hands, head and body follow it in the drive anim. */
  setSteer?(steer: number): void;
  /** Optional: feet height above the ground (0 = grounded). Stretches while rising/falling, squashes on landing. */
  setAirborne?(y: number): void;
  /** Camera pitch for the aim anims (radians, + = up): arms and head point where you aim. */
  setAim(pitch: number): void;
  /** Attach a prop to the right hand, or null for empty-handed. */
  setHeld(item: ActProp | null): void;
  /** Recoil kick (layered one-shot). */
  fire(kind: FireKind): void;
  /** Bat / knife arc (layered one-shot). */
  swing(): void;
  throwThing(): void;
  reload(): void;
  /** Flinch away from a hit coming from local yaw `dir` (0 = from the front, PI/2 = from the avatar's +X side). */
  flinch(dir: number): void;
  /** Physics-y tumble from a world-space impulse (m/s): bounces, flails, settles on its back/front until getUp(),
   *  or by itself `upAfter` s of its own animation later (no timer to lose or throttle). The body's middle slides at
   *  most `reach` m along the push (wallSafePush: it stops at the wall). */
  ragdoll(impulse: { x: number; y: number; z: number }, upAfter?: number, reach?: number): void;
  getUp(): void;
  /** Full-body emote; loops or plays once (EMOTES[i].loop). Walking (speed > 0.6) cancels it. */
  playEmote(id: EmoteId): void;
  stopEmote(): void;
  /** The emote playing now, or null. */
  emoteId(): EmoteId | null;
  /** Action anim (AN1): layered over the base anim, eased in/out; "stop" eases the current one out. Walking cancels non-sticky acts. */
  playAct(kind: ActKind, mirror?: boolean): void;
  /** The act playing now (not easing out), or null. */
  actKind(): ActKind | null;
  /** 0..1 camera framing strength of the act playing now. */
  actCam(): number;
  /** Turn the head toward a world point for a few seconds (explosions, someone handing you cash). */
  glance(x: number, z: number, sec: number): void;
  /** Potion look (EMP1): eye stickers, head size, tint, float / bounce / wobble; null = sober. */
  setPotion?(p: PotionLook | null): void;
}
/** Anim event hooks: every avatar's act events (impact, glass, sparks, cash, click, door, whoosh, junk). Sounds attach here. */
export const ACT_HOOKS = new Set<(e: ActEv, kind: ActKind, av: Avatar) => void>();
export type { ActEv };
export type { FireKind, HeldItem };


// ---------- dimensions ----------
const HIPS_Y = 0.25;
const TORSO_H = 0.42;
const TORSO_R = 0.2;
const HEAD_R = 0.46;
const HEAD_SY = 1.06; // egg / bean head, ~58% of total height
const HEAD_Y = TORSO_H + HEAD_R * HEAD_SY - 0.06; // head centre relative to hips
const SHOE = "#3a2a22";

const OUTFIT: Record<Look["outfit"], { main: string; extra?: string }> = {
  tee: { main: "#f6f6f0", extra: "#ff4f6d" },
  hoodie: { main: "#8a5cf0" },
  vest: { main: "#ffffff", extra: "#8a4b2a" },
  jacket: { main: "#5f7a3a", extra: "#ff8a2a" },
  suit: { main: "#243052", extra: "#e8283c" },
  tux: { main: "#f2c230", extra: "#151515" },
};

// ---------- geometry builders ----------
function headGeo(q: Quality) {
  return geo("head", q, (s) => {
    const head = new SphereGeometry(HEAD_R, seg(24, s), seg(18, s));
    head.scale(1, HEAD_SY, 0.92);
    const nose = new SphereGeometry(0.13, seg(12, s), seg(10, s));
    nose.scale(1, 0.85, 1.4);
    nose.translate(0, -0.1, HEAD_R * 0.92 + 0.04);
    const earL = new SphereGeometry(0.08, seg(10, s), seg(8, s));
    earL.scale(0.6, 1, 0.8);
    earL.translate(-HEAD_R, -0.02, 0);
    const earR = earL.clone();
    earR.translate(2 * HEAD_R, 0, 0);
    return merge([head, nose, earL, earR]);
  });
}
const EYE_R = 0.15;
const EYE_X = 0.17;
const EYE_Y = 0.1;
const EYE_Z = HEAD_R * 0.92 - 0.06;
function eyesGeo(q: Quality) {
  return geo("eyes", q, (s) => {
    const a = new SphereGeometry(EYE_R, seg(16, s), seg(12, s));
    a.translate(-EYE_X, EYE_Y + 0.02, EYE_Z);
    const b = new SphereGeometry(EYE_R * 1.15, seg(16, s), seg(12, s)); // mismatched = goofier
    b.translate(EYE_X, EYE_Y, EYE_Z);
    return merge([a, b]);
  });
}
function pupilGeo(q: Quality) {
  return geo("pupil", q, (s) => {
    const a = new SphereGeometry(0.06, seg(10, s), seg(8, s));
    a.scale(1, 1, 0.5);
    a.translate(-EYE_X, EYE_Y + 0.02, EYE_Z + EYE_R * 0.95);
    const b = new SphereGeometry(0.07, seg(10, s), seg(8, s));
    b.scale(1, 1, 0.5);
    b.translate(EYE_X, EYE_Y, EYE_Z + EYE_R * 1.1);
    return merge([a, b]);
  });
}
function torsoGeo(q: Quality) {
  return geo("torso", q, (s) => {
    // chunky boxy body: a squashed 8-sided cylinder reads as a rounded box
    const g = new CylinderGeometry(TORSO_R * 1.05, TORSO_R * 1.2, TORSO_H, 8);
    g.rotateY(Math.PI / 8);
    g.scale(1.15, 1, 0.85);
    g.translate(0, TORSO_H / 2, 0);
    return g;
  });
}
function armGeo(q: Quality) {
  return geo("arm", q, (s) => {
    const a = new CapsuleGeometry(0.065, 0.2, seg(4, s), seg(8, s));
    a.translate(0, -0.14, 0);
    const hand = new SphereGeometry(0.1, seg(10, s), seg(8, s)); // big mitten
    hand.scale(1, 1.1, 0.8);
    hand.translate(0, -0.32, 0);
    const thumb = new SphereGeometry(0.045, seg(8, s), seg(6, s));
    thumb.translate(0, -0.29, 0.08);
    return merge([a, hand, thumb]);
  });
}
/** Stubby leg + big clown shoe in one mesh. */
function legGeo(q: Quality) {
  return geo("leg", q, (s) => {
    const g = new CylinderGeometry(0.075, 0.065, HIPS_Y - 0.04, seg(10, s));
    g.translate(0, -(HIPS_Y - 0.04) / 2, 0);
    const shoe = new SphereGeometry(0.11, seg(14, s), seg(10, s));
    shoe.scale(1, 0.6, 1.7);
    shoe.translate(0, -HIPS_Y + 0.065, 0.07);
    return merge([g, shoe]);
  });
}

function browGeo(q: Quality) {
  return geo("brows", q, () => {
    const l = new BoxGeometry(0.17, 0.04, 0.05);
    l.rotateZ(0.18);
    l.translate(-EYE_X, EYE_Y + EYE_R + 0.06, EYE_Z + 0.04);
    const r = new BoxGeometry(0.19, 0.045, 0.05);
    r.rotateZ(-0.12);
    r.translate(EYE_X, EYE_Y + EYE_R * 1.15 + 0.05, EYE_Z + 0.03);
    return merge([l, r]);
  });
}

// Hair: a messy cap with a cowlick for hatless heads, else just tufts poking out under the hat.
function hairGeo(full: boolean, q: Quality) {
  return geo(full ? "hairFull" : "hairNape", q, (s) => {
    const parts: BufferGeometry[] = [];
    // nape tufts round the back of the head (visible from the follow camera)
    const back = new SphereGeometry(HEAD_R * 1.035, seg(18, s), seg(8, s), Math.PI * 1.5 - 1.25, 2.5, Math.PI * 0.3, Math.PI * 0.34);
    back.scale(1, HEAD_SY, 0.96);
    parts.push(back.toNonIndexed());
    // little flicked-out tufts along the hairline at the back
    for (let i = -2; i <= 2; i++) {
      const a = Math.PI + i * 0.42;
      const c = new ConeGeometry(0.05, 0.13, seg(5, s));
      c.rotateX(Math.PI - 0.9);
      c.rotateY(a);
      c.translate(Math.sin(a) * HEAD_R * 0.98, -0.12, Math.cos(a) * HEAD_R * 0.9);
      parts.push(c.toNonIndexed());
    }
    if (full) {
      const cap = new SphereGeometry(HEAD_R * 1.04, seg(20, s), seg(10, s), 0, Math.PI * 2, 0, Math.PI * 0.42);
      cap.scale(1, HEAD_SY, 0.96);
      cap.rotateX(-0.4);
      parts.push(cap.toNonIndexed());
      // cowlick: three goofy spikes sticking up at the crown, leaning back
      for (let i = -1; i <= 1; i++) {
        const c = new ConeGeometry(0.06, 0.22, seg(6, s));
        c.rotateX(-0.5 - Math.abs(i) * 0.15);
        c.rotateZ(-i * 0.5);
        c.translate(i * 0.07, HEAD_R * HEAD_SY + 0.03, -0.12);
        parts.push(c.toNonIndexed());
      }
    }
    return merge(parts);
  });
}

const MOUTH_Y = -0.24;
const MOUTH_Z = 0.37;
function mouthGeo(kind: Mouth, q: Quality) {
  return geo("mouth" + kind, q, (s) => {
    let g: BufferGeometry;
    if (kind === "grin") {
      g = new CircleGeometry(0.12, seg(14, s), Math.PI, Math.PI); // open D-shaped smile
      g.scale(1, 0.85, 1);
      g.translate(0, 0.02, 0);
    } else if (kind === "o") {
      g = new CircleGeometry(0.065, seg(14, s));
      g.scale(1, 1.3, 1);
    } else {
      g = new TorusGeometry(0.08, 0.022, seg(6, s), seg(12, s), Math.PI);
      g.translate(0, -0.04, 0);
    }
    g.rotateX(-0.5);
    g.translate(0, MOUTH_Y, MOUTH_Z + 0.015);
    return g;
  });
}
const HAIR_COLORS = ["#3b2418", "#1d1a22", "#c9762e", "#f2d27a", "#6b3b22", "#e8e2d0"];

function outfitExtraGeo(id: Look["outfit"], q: Quality): BufferGeometry | null {
  switch (id) {
    case "hoodie":
      return geo("hood", q, (s) => {
        const g = new TorusGeometry(0.17, 0.07, seg(8, s), seg(16, s));
        g.rotateX(Math.PI / 2 - 0.5);
        g.translate(0, TORSO_H - 0.02, -0.06);
        // floppy hood hanging down the back
        const hood = new SphereGeometry(0.17, seg(14, s), seg(10, s));
        hood.scale(1.15, 0.9, 0.55);
        hood.translate(0, TORSO_H - 0.1, -TORSO_R * 0.95);
        // front pouch pocket + drawstrings
        const pouch = new BoxGeometry(0.22, 0.1, 0.03);
        pouch.translate(0, 0.12, TORSO_R * 1.0);
        const strL = new CylinderGeometry(0.012, 0.012, 0.12, 4);
        strL.translate(-0.05, TORSO_H - 0.1, TORSO_R * 0.95);
        const strR = strL.clone();
        strR.translate(0.1, 0, 0);
        return merge([g.toNonIndexed(), hood.toNonIndexed(), pouch.toNonIndexed(), strL.toNonIndexed(), strR.toNonIndexed()]);
      });
    case "tee":
      return geo("ringer", q, (s) => {
        // ringer collar + big lucky "7" style back patch
        const col = new TorusGeometry(0.13, 0.03, seg(6, s), seg(16, s));
        col.rotateX(Math.PI / 2);
        col.scale(1.1, 1, 0.9);
        col.translate(0, TORSO_H - 0.01, 0);
        const patch = new CylinderGeometry(0.1, 0.1, 0.02, seg(14, s));
        patch.rotateX(Math.PI / 2);
        patch.translate(0, TORSO_H * 0.52, -TORSO_R * 1.0 - 0.01);
        const hem = new TorusGeometry(TORSO_R * 1.17, 0.025, seg(6, s), seg(16, s));
        hem.rotateX(Math.PI / 2);
        hem.scale(1.15, 1, 0.85);
        hem.translate(0, 0.02, 0);
        return merge([col, patch, hem]);
      });
    case "vest":
      return geo("vest", q, (s) => {
        const g = new CylinderGeometry(TORSO_R * 1.17, TORSO_R * 1.2, TORSO_H * 0.62, seg(16, s), 1, true, 0.5, Math.PI * 2 - 1);
        g.scale(1.1, 1, 0.92);
        g.translate(0, TORSO_H * 0.5, 0);
        // back cinch strap with buckle
        const strap = new BoxGeometry(0.2, 0.035, 0.03);
        strap.translate(0, TORSO_H * 0.35, -TORSO_R * 1.08);
        const buckle = new BoxGeometry(0.05, 0.05, 0.035);
        buckle.translate(0, TORSO_H * 0.35, -TORSO_R * 1.1);
        return merge([g.toNonIndexed(), strap.toNonIndexed(), buckle.toNonIndexed()]);
      });
    case "jacket":
      return geo("collar", q, (s) => {
        const g = new TorusGeometry(0.15, 0.05, seg(8, s), seg(16, s));
        g.rotateX(Math.PI / 2);
        g.translate(0, TORSO_H - 0.03, 0);
        const band = new TorusGeometry(TORSO_R * 1.05, 0.04, seg(6, s), seg(16, s));
        band.rotateX(Math.PI / 2);
        band.scale(1.1, 1, 0.9);
        band.translate(0, 0.08, 0);
        // centre-back seam + two shoulder stripes for a readable back
        const seam = new BoxGeometry(0.03, TORSO_H * 0.7, 0.02);
        seam.translate(0, TORSO_H * 0.5, -TORSO_R * 0.95);
        const stL = new BoxGeometry(0.035, 0.02, 0.2);
        stL.translate(-TORSO_R * 1.0, TORSO_H - 0.03, -0.02);
        const stR = stL.clone();
        stR.translate(TORSO_R * 2.0, 0, 0);
        return merge([g.toNonIndexed(), band.toNonIndexed(), seam.toNonIndexed(), stL.toNonIndexed(), stR.toNonIndexed()]);
      });
    case "suit":
      return geo("tie", q, () => {
        const knot = new BoxGeometry(0.06, 0.05, 0.04);
        knot.translate(0, TORSO_H - 0.05, TORSO_R * 0.92);
        const tie = new ConeGeometry(0.05, 0.28, 4);
        tie.rotateZ(Math.PI);
        tie.rotateY(Math.PI / 4);
        tie.scale(1, 1, 0.3);
        tie.translate(0, TORSO_H - 0.21, TORSO_R * 0.95);
        // back: collar band + vent
        const col = new TorusGeometry(0.13, 0.025, 6, 16, Math.PI);
        col.rotateX(Math.PI / 2);
        col.rotateY(Math.PI);
        col.translate(0, TORSO_H - 0.01, 0);
        const vent = new BoxGeometry(0.025, 0.14, 0.02);
        vent.translate(0, 0.07, -TORSO_R * 1.08);
        return merge([knot.toNonIndexed(), tie.toNonIndexed(), col.toNonIndexed(), vent.toNonIndexed()]);
      });
    case "tux":
      return geo("tuxbow", q, (s) => {
        // bow tie + swallow tails flapping off the back (great from behind)
        const tails: BufferGeometry[] = [bowGeo(s, TORSO_H - 0.04, TORSO_R * 0.95).toNonIndexed()];
        for (const x of [-0.07, 0.07]) {
          const t = new ConeGeometry(0.075, 0.32, 4);
          t.rotateZ(Math.PI);
          t.scale(1, 1, 0.35);
          t.rotateX(0.25);
          t.translate(x, -0.04, -TORSO_R * 1.05);
          tails.push(t.toNonIndexed());
        }
        const lapel = new BoxGeometry(0.3, 0.05, 0.02);
        lapel.translate(0, TORSO_H - 0.05, -TORSO_R * 0.95);
        tails.push(lapel.toNonIndexed());
        return merge(tails);
      });
    default:
      return null;
  }
}

function bowGeo(s: number, y: number, z: number): BufferGeometry {
  const l = new ConeGeometry(0.06, 0.11, seg(8, s));
  l.rotateZ(-Math.PI / 2);
  l.translate(-0.055, y, z);
  const r = new ConeGeometry(0.06, 0.11, seg(8, s));
  r.rotateZ(Math.PI / 2);
  r.translate(0.055, y, z);
  const k = new SphereGeometry(0.03, seg(8, s), seg(6, s));
  k.translate(0, y, z + 0.01);
  return merge([l, r, k]);
}

const HR = 0.38; // hats are modelled on this head, then scaled to fit
const TOP = HR * 0.95; // top of head relative to head centre
interface Part { g: BufferGeometry; color: string; ds?: boolean }
function hatParts(id: Look["hat"], q: Quality): Part[] {
  switch (id) {
    case "cap":
      return [{
        color: "#e8283c",
        g: geo("cap", q, (s) => {
          const dome = new SphereGeometry(HR * 1.02, seg(20, s), seg(10, s), 0, Math.PI * 2, 0, Math.PI / 2);
          dome.scale(1, 0.75, 1);
          dome.translate(0, TOP * 0.3, 0);
          const brim = new CylinderGeometry(0.24, 0.24, 0.03, seg(16, s));
          brim.scale(1, 1, 1.1);
          brim.translate(0, TOP * 0.32, HR * 0.85);
          return merge([dome, brim]);
        }),
      }];
    case "beanie":
      return [{
        color: "#2fb0ff",
        g: geo("beanie", q, (s) => {
          const dome = new SphereGeometry(HR * 1.04, seg(20, s), seg(10, s), 0, Math.PI * 2, 0, Math.PI / 2);
          dome.translate(0, TOP * 0.2, 0);
          const cuff = new TorusGeometry(HR * 1.0, 0.05, seg(6, s), seg(20, s));
          cuff.rotateX(Math.PI / 2);
          cuff.translate(0, TOP * 0.22, 0);
          const pom = new SphereGeometry(0.09, seg(10, s), seg(8, s));
          pom.translate(0, TOP * 0.2 + HR * 1.04, 0);
          return merge([dome, cuff, pom]);
        }),
      }];
    case "party":
      return [
        { color: "#ff4fb4", g: geo("partycone", q, (s) => { const c = new ConeGeometry(0.17, 0.5, seg(16, s)); c.rotateZ(0.25); c.translate(-0.05, TOP + 0.2, 0); return c; }) },
        { color: "#ffe23d", g: geo("partypom", q, (s) => { const p = new SphereGeometry(0.07, seg(10, s), seg(8, s)); p.translate(-0.11, TOP + 0.45, 0); const b = new TorusGeometry(0.16, 0.03, seg(6, s), seg(16, s)); b.rotateX(Math.PI / 2); b.rotateZ(0.25); b.translate(0.0, TOP - 0.03, 0); return merge([p, b]); }) },
      ];
    case "tophat":
      return [
        { color: "#1b1b22", g: geo("tophat", q, (s) => { const c = new CylinderGeometry(0.22, 0.2, 0.5, seg(18, s)); c.translate(0, TOP + 0.2, 0); const b = new CylinderGeometry(0.36, 0.36, 0.03, seg(20, s)); b.translate(0, TOP - 0.04, 0); return merge([c, b]); }) },
        { color: "#c8283c", g: geo("topband", q, (s) => { const b = new CylinderGeometry(0.205, 0.203, 0.08, seg(18, s)); b.translate(0, TOP + 0.0, 0); return b; }) },
      ];
    case "cowboy":
      return [{
        color: "#9a6230",
        g: geo("cowboy", q, (s) => {
          const c = new CylinderGeometry(0.2, 0.26, 0.28, seg(16, s));
          c.scale(1, 1, 1.15);
          c.translate(0, TOP + 0.08, 0);
          const dent = new SphereGeometry(0.2, seg(14, s), seg(6, s), 0, Math.PI * 2, 0, Math.PI / 2);
          dent.scale(1, 0.35, 1.15);
          dent.translate(0, TOP + 0.22, 0);
          const brim = new TorusGeometry(0.4, 0.06, seg(6, s), seg(24, s));
          brim.rotateX(Math.PI / 2);
          brim.scale(1, 0.6, 1);
          brim.translate(0, TOP - 0.04, 0);
          const disc = new CylinderGeometry(0.42, 0.42, 0.025, seg(24, s));
          disc.translate(0, TOP - 0.05, 0);
          return merge([c, dent, brim, disc]);
        }),
      }];
    case "visor":
      return [
        { color: "#2fd66b", ds: true, g: geo("visorbrim", q, (s) => { const b = new CylinderGeometry(0.3, 0.3, 0.025, seg(20, s), 1, false, -Math.PI / 2, Math.PI); b.scale(1, 1, 0.9); b.translate(0, TOP * 0.5, HR * 0.6); return b; }) },
        { color: "#ffffff", g: geo("visorband", q, (s) => { const t = new TorusGeometry(HR * 0.97, 0.035, seg(6, s), seg(24, s)); t.rotateX(Math.PI / 2); t.translate(0, TOP * 0.5, 0); return t; }) },
      ];
    case "crown":
      return [
        { color: "#ffcc22", g: geo("crown", q, (s) => {
          const ring = new CylinderGeometry(0.22, 0.22, 0.13, seg(16, s), 1, true);
          ring.translate(0, TOP + 0.02, 0);
          const parts: BufferGeometry[] = [ring.toNonIndexed()];
          for (let i = 0; i < 5; i++) {
            const a = (i / 5) * Math.PI * 2;
            const c = new ConeGeometry(0.06, 0.15, seg(6, s));
            c.translate(Math.sin(a) * 0.2, TOP + 0.15, Math.cos(a) * 0.2);
            parts.push(c.toNonIndexed());
          }
          return merge(parts);
        }), ds: true },
        { color: "#e8283c", g: geo("gem", q, (s) => { const g = new SphereGeometry(0.045, seg(8, s), seg(6, s)); g.translate(0, TOP + 0.02, 0.23); return g; }) },
      ];
    default:
      return [];
  }
}

/** Accessories: returns parts and whether they attach to head (else torso). */
function accessoryParts(id: Look["accessory"], q: Quality): { parts: Part[]; head: boolean } {
  switch (id) {
    case "shades":
      return { head: true, parts: [{ color: "#111111", g: geo("shades", q, () => {
        const l = new BoxGeometry(0.2, 0.12, 0.04);
        l.translate(-EYE_X, EYE_Y, EYE_Z + EYE_R + 0.01);
        const r = new BoxGeometry(0.22, 0.13, 0.04);
        r.translate(EYE_X, EYE_Y, EYE_Z + EYE_R + 0.01);
        const br = new BoxGeometry(0.1, 0.025, 0.02);
        br.translate(0, EYE_Y + 0.03, EYE_Z + EYE_R + 0.01);
        const arms = new BoxGeometry(HEAD_R * 2, 0.025, 0.02);
        arms.translate(0, EYE_Y + 0.03, EYE_Z - 0.06);
        return merge([l, r, br, arms]);
      }) }] };
    case "monocle":
      return { head: true, parts: [{ color: "#ffcc22", g: geo("monocle", q, (s) => {
        const t = new TorusGeometry(EYE_R * 1.25, 0.018, seg(6, s), seg(18, s));
        t.translate(EYE_X, EYE_Y, EYE_Z + EYE_R + 0.03);
        const c = new CylinderGeometry(0.008, 0.008, 0.35, 4);
        c.rotateZ(0.3);
        c.translate(EYE_X + 0.12, EYE_Y - 0.28, EYE_Z + 0.05);
        return merge([t.toNonIndexed(), c.toNonIndexed()]);
      }) }] };
    case "bowtie":
      return { head: false, parts: [{ color: "#e8283c", g: geo("bowtie", q, (s) => bowGeo(s, TORSO_H - 0.04, TORSO_R * 0.98 + 0.02)) }] };
    case "chain":
      return { head: false, parts: [{ color: "#ffcc22", g: geo("chain", q, (s) => {
        const t = new TorusGeometry(0.16, 0.022, seg(6, s), seg(20, s));
        t.rotateX(Math.PI / 2 - 0.55);
        t.translate(0, TORSO_H - 0.1, 0.06);
        const med = new CylinderGeometry(0.06, 0.06, 0.02, seg(12, s));
        med.rotateX(Math.PI / 2);
        med.translate(0, TORSO_H - 0.22, TORSO_R + 0.04);
        return merge([t, med]);
      }) }] };
    default:
      return { head: false, parts: [] };
  }
}

// ---------- sprites (emote / speech) ----------
function makeCanvasSprite(w: number, h: number) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  const m = new SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new Sprite(m);
  sprite.renderOrder = 999;
  sprite.visible = false;
  return { canvas, ctx: canvas.getContext("2d")!, tex, sprite };
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const t = line ? line + " " + w : w;
    if (ctx.measureText(t).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = t;
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}


// ---------- factory ----------
type Burst = Fx | "glass" | "sparks" | "junk";
const FX_COL: Record<Burst, string> = { cash: "#3cc46b", tears: "#7fd4ff", steam: "#f4f4f4", glass: "#bfe9ff", sparks: "#ffd23d", junk: "#f1ead2" };
/** Act bursts, root-local: [x, y, z, vx spread, vy, vy rand, vz, vz rand, life] */
const BURST: Record<"glass" | "sparks" | "cash" | "junk", number[]> = {
  glass: [0.1, 1.15, 0.55, 2.6, 1.4, 2, -0.6, 2.6, 1.2],
  sparks: [0, 0.95, 0.65, 3, 1.5, 2.5, -0.5, 2.5, 0.5],
  cash: [0.15, 1.0, 0.5, 2, 2, 1.5, -0.4, 1.4, 1.8],
  junk: [0, 1.0, 0.45, 1.5, 2.6, 1.4, -2.6, 1.2, 1.5],
};
function fxGeo(kind: Burst, q: Quality) {
  return geo("fx" + kind, q, (s) =>
    kind === "cash" ? new BoxGeometry(0.16, 0.006, 0.08)
    : kind === "glass" ? new BoxGeometry(0.08, 0.06, 0.01)
    : kind === "sparks" ? new BoxGeometry(0.07, 0.07, 0.07)
    : kind === "junk" ? new BoxGeometry(0.12, 0.012, 0.09)
    : new SphereGeometry(kind === "steam" ? 0.08 : 0.04, seg(8, s), seg(6, s)));
}

/** Part meshes that only serve as bones of the skinned avatar: never drawn, but their children (held items) are. */
const BONE = new MeshToonMaterial({ visible: false });

export function createAvatar(look: Look, quality: Quality): Avatar {
  const q = quality;
  const root = new Group();
  root.name = "avatar";
  const flopper = new Group(); // tumble pivot (feet)
  root.add(flopper);
  const body = new Group(); // bounce / waddle
  flopper.add(body);
  const hips = new Group();
  hips.position.y = HIPS_Y;
  body.add(hips);

  const legL = new Mesh(legGeo(q), mat(SHOE));
  legL.position.set(-0.11, 0, 0);
  legL.rotation.y = -0.15;
  const legR = new Mesh(legGeo(q), mat(SHOE));
  legR.position.set(0.11, 0, 0);
  legR.rotation.y = 0.15;
  hips.add(legL, legR);

  const torsoG = new Group();
  hips.add(torsoG);
  const torso = new Mesh(torsoGeo(q), mat("#ffffff"));
  torsoG.add(torso);
  const outfitExtra = new Mesh(undefined, mat("#ffffff"));
  torsoG.add(outfitExtra);

  const armL = new Mesh(armGeo(q), mat(look.color));
  armL.position.set(-TORSO_R * 1.2 - 0.03, TORSO_H - 0.07, 0);
  const armR = new Mesh(armGeo(q), mat(look.color));
  armR.position.set(TORSO_R * 1.2 + 0.03, TORSO_H - 0.07, 0);
  torsoG.add(armL, armR);

  const headG = new Group();
  headG.position.y = TORSO_H - 0.04; // neck pivot
  torsoG.add(headG);
  const headInner = new Group();
  headInner.position.y = HEAD_Y - (TORSO_H - 0.04);
  headG.add(headInner);
  const head = new Mesh(headGeo(q), mat(look.color));
  const eyes = new Mesh(eyesGeo(q), mat("#ffffff"));
  const pupils = new Mesh(pupilGeo(q), mat("#111111"));
  const brows = new Mesh(browGeo(q), mat("#2a1d18"));
  const hair = new Mesh(hairGeo(true, q), mat(HAIR_COLORS[0]));
  const mouth = new Mesh(mouthGeo("grin", q), mat("#3a0f1c"));
  headInner.add(head, hair, eyes, pupils, brows, mouth);

  // Up to two hat meshes and one accessory mesh, reused across looks.
  const hatG = new Group();
  const hk = HEAD_R / 0.38;
  hatG.scale.set(hk, hk * HEAD_SY / 0.95, hk);
  headInner.add(hatG);
  const hatMeshes = [new Mesh(undefined, mat("#ffffff")), new Mesh(undefined, mat("#ffffff"))];
  hatG.add(hatMeshes[0], hatMeshes[1]);
  const accMesh = new Mesh(undefined, mat("#ffffff"));

  for (const m of [legL, legR, torso, outfitExtra, armL, armR, head, hair, eyes, pupils, brows, mouth, hatMeshes[0], hatMeshes[1], accMesh]) {
    m.castShadow = q === "high";
  }

  const HEIGHT = 1.75;
  // Sprites
  const emo = makeCanvasSprite(128, 128);
  emo.sprite.scale.set(0.7, 0.7, 1);
  emo.sprite.position.y = HEIGHT + 0.55;
  screenClamp(emo.sprite, 64);
  root.add(emo.sprite);
  // the bubble hangs from its tail tip, above the name tag (players.ts: HEIGHT + 0.35, 0.35 tall), not over it (Q4 R19)
  const bub = makeCanvasSprite(512, 192);
  bub.sprite.center.set(0.5, 0);
  bub.sprite.position.y = HEIGHT + 0.55;
  screenClamp(bub.sprite, 110);
  root.add(bub.sprite);
  let emoT = 0;
  let bubT = 0;

  let current: Look = { ...look };
  // Blender character kit (look-parts.ts): one rigidly skinned mesh whose bones are the part meshes above (hidden: they
  // only carry the animated transforms) and three mouth bones (the shown mouth at scale 1). 1 draw call; procedural fallback.
  let glb = false;
  let skin: SkinnedMesh | null = null;
  const mouthBones: Record<Mouth, Object3D> = { grin: new Object3D(), o: new Object3D(), frown: new Object3D() };
  mouthBones.o.scale.setScalar(0);
  mouthBones.frown.scale.setScalar(0);
  let eyeY0 = 0, eyeX0 = 0, eyeSq = EYE_Y, mouthY0 = 0, mouthZ0 = 0, mouthSq = MOUTH_Y, mouthK = 1;
  let mouthGeos: Record<Mouth, BufferGeometry> | null = null;
  function useModels(l: Look): boolean {
    if (!avatarModelsReady()) return false;
    const b = buildLook(l);
    const vc = toon(0xffffff, { vertexColors: true });
    const p = b.pivots, hy = p.torso[1];
    hips.position.y = hy;
    for (const [m, node] of [[torso, "torso"], [head, "head"], [armL, "arm_l"], [armR, "arm_r"], [legL, "leg_l"], [legR, "leg_r"]] as const) {
      m.geometry = b.nodes[node];
      m.material = vc;
    }
    legL.position.x = p.leg_l[0];
    legR.position.x = p.leg_r[0];
    armL.position.set(p.arm_l[0], p.arm_l[1] - hy, 0);
    armR.position.set(p.arm_r[0], p.arm_r[1] - hy, 0);
    headG.position.y = p.head[1] - hy;
    headInner.position.set(0, 0, 0);
    eyes.geometry = b.eyes;
    eyes.material = mouth.material = vc;
    [eyeX0, eyeY0] = b.eyesAt;
    eyes.position.z = b.eyesAt[2];
    [, mouthY0, mouthZ0] = b.mouthAt;
    mouth.position.x = b.mouthAt[0];
    eyeSq = mouthSq = 0;
    mouthK = 1 / 0.75; // the procedural mouth is modelled big and shown at 0.75
    mouthGeos = b.mouths;
    mouth.geometry = mouthGeos.grin; // curMouth is declared further down (TDZ on the first call)
    for (const m of [hair, pupils, brows, outfitExtra, hatMeshes[0], hatMeshes[1], accMesh]) m.visible = false;
    if (!skin) {
      mouth.add(mouthBones.grin, mouthBones.o, mouthBones.frown);
      const bones = [torso, head, armL, armR, legL, legR, eyes, mouthBones.grin, mouthBones.o, mouthBones.frown] as Object3D[] as Bone[]; // SKIN_PARTS order
      skin = new SkinnedMesh(b.skinned, vc);
      skin.bind(new Skeleton(bones, bones.map(() => new Matrix4())), new Matrix4());
      skin.boundingSphere = new Sphere(new Vector3(0, 0.6, 0), 1.6); // hips space: covers raised arms and held poses
      skin.castShadow = q === "high";
      hips.add(skin);
    } else skin.geometry = b.skinned;
    for (const m of [torso, head, armL, armR, legL, legR, eyes, mouth]) m.material = BONE; // children (held item) still draw
    glb = true;
    return true;
  }
  function setLook(l: Look) {
    current = { ...l };
    if (useModels(l)) return;
    const skin = mat(l.color);
    head.material = skin;
    armL.material = skin;
    armR.material = skin;
    const o = OUTFIT[l.outfit] ?? OUTFIT.tee;
    torso.material = mat(o.main);
    const eg = outfitExtraGeo(l.outfit, q);
    if (eg) {
      outfitExtra.geometry = eg;
      outfitExtra.material = mat(l.outfit === "hoodie" ? o.main : o.extra ?? o.main, l.outfit === "vest");
      outfitExtra.visible = true;
    } else outfitExtra.visible = false;
    // hoodie / jacket sleeves colour the arms
    if (l.outfit === "hoodie" || l.outfit === "jacket" || l.outfit === "suit" || l.outfit === "tux") {
      armL.material = armR.material = mat(o.main);
    }
    let hsh = 0;
    for (let i = 0; i < l.color.length; i++) hsh = (hsh * 31 + l.color.charCodeAt(i)) | 0;
    hair.material = mat(HAIR_COLORS[Math.abs(hsh) % HAIR_COLORS.length]);
    hair.geometry = hairGeo(l.hat === "none" || l.hat === "visor", q);
    const hp = hatParts(l.hat, q);
    if (hp[0] && l.colors?.hat) hp[0] = { ...hp[0], color: l.colors.hat }; // police caps
    for (let i = 0; i < 2; i++) {
      const p = hp[i];
      if (p) {
        hatMeshes[i].geometry = p.g;
        hatMeshes[i].material = mat(p.color, p.ds);
        hatMeshes[i].visible = true;
      } else hatMeshes[i].visible = false;
    }
    const ap = accessoryParts(l.accessory, q);
    accMesh.removeFromParent();
    if (ap.parts.length) {
      accMesh.geometry = ap.parts[0].g;
      accMesh.material = mat(ap.parts[0].color);
      (ap.head ? headInner : torsoG).add(accMesh);
      accMesh.visible = true;
    }
  }
  setLook(look);
  if (!glb) loadAvatarModels().then(() => setLook(current), () => {}); // upgrade once the kit loads; stay procedural if it fails

  // animation state
  const weights = new Float32Array(ANIMS.length);
  weights[0] = 1;
  let target: Anim = "idle";
  const tmp = new Float32Array(P.N);
  const pose = new Float32Array(P.N);
  let t = Math.random() * 10;
  const potion = createPotionLook({ body, torsoG, headG, armL, armR, eyes, skin: () => skin });
  let phase = 0;
  const pup = new Float32Array(4); // x,y,vx,vy
  let lastBodyY = 0;
  let flopT = -1;
  const FLOP = 1.5;
  let punchT = -1;
  let hitT = -1;
  let ko = false;
  let koW = 0; // 0 standing .. 1 flat out
  let koStarT = 0;
  let carrying = false;
  let carried = false;
  let animT = 0; // seconds since setAnim changed target
  // blink + look-around
  let blinkIn = 1 + Math.random() * 3;
  let blinkT = -1;
  let lookIn = 1.5 + Math.random() * 3;
  let lookY = 0;
  let lookX = 0;
  let lookGoalY = 0;
  let lookGoalX = 0;
  // lean + airborne
  let leanGoal = 0;
  let lean = 0;
  let airY = 0;
  let airVy = 0;
  let airPrev = 0;
  // squash spring (landing / flop recovery wobble)
  let sqOff = 0;
  let sqVel = 0;
  let curMouth: Mouth = "grin";
  function setMouth(m: Mouth) {
    if (m === curMouth) return;
    curMouth = m;
    if (mouthGeos) for (const k in mouthBones) mouthBones[k as Mouth].scale.setScalar(k === m ? 1 : 0);
    else mouth.geometry = mouthGeo(m, q);
  }
  let aim = 0, steer = 0;
  const held = new Mesh<BufferGeometry, MeshToonMaterial | MeshToonMaterial[]>(undefined, mat("#ffffff"));
  held.position.y = -0.32; // mitten centre
  held.scale.setScalar(1.5); // chunky cartoon props read better next to the big head
  held.visible = false;
  held.castShadow = q === "high";
  armR.add(held);
  // emote layer
  let emTr: Track | null = null;
  let emId: EmoteId | null = null;
  let emOn = false;
  let emTe = 0;
  let emW = 0;
  // layered one-shots
  let shot: Track | null = null;
  let shotT = 0;
  let fireKind: FireKind = "pistol";
  let fireT = 9;
  let flinchDir = 0;
  let flinchT = 9;
  // ragdoll: 0 off, 1 tumbling, 2 lying still, 3 getting up. Tumbles about the centre of mass.
  const COM = 0.75;
  let rd = 0;
  const rdC = new Vector3(), rdV = new Vector3(), rdAxis = new Vector3(1, 0, 0), rdC0 = new Vector3(), tv = new Vector3();
  let rdAng = 0, rdW = 0, rdE = 0, rdT = 0, rdAng0 = 0, rdUp = 0;
  // The tumble runs in the frame of the root's yaw when it fell (rdYaw), so the body stays put in the world while the
  // root turns. Its middle slides at most rdMax from where the root was pushed (rdO) along the push: rdU in that frame,
  // rdG in the world.
  let rdYaw = 0, rdUx = 0, rdUz = 0, rdGx = 0, rdGz = 0, rdOx = 0, rdOz = 0, rdMax = Infinity;
  const yawQ = new Quaternion(), UP = new Vector3(0, 1, 0);
  // emote particles (cash / tears / steam): one instanced mesh, made on first use
  const FXN = 14;
  const fxP = new Float32Array(FXN * 7); // x y z vx vy vz life
  let fx: InstancedMesh | null = null;
  let fxIn = 0;
  let fxAlive = 0;
  let fxKind: Burst = "cash";
  // action layer (AN1): a keyed act over the base anim; a new act crossfades from the frozen last pose
  let act: ActTrack | null = null, actK: ActKind | null = null, actTe = 0, actStop = -1, actW = 0;
  const actHold = new Float32Array(P.N);
  let holdW = 0;
  let heldItem: ActProp | null = null, shownProp: ActProp | null = null;
  // fading: each shared material gets a see-through twin for this avatar, made the first time it fades
  const ghosts = new Map<Material, Material>();
  let fade = 1;
  const fadeMesh = (o: Object3D) => {
    const m = o as Mesh;
    if (!m.isMesh || Array.isArray(m.material)) return;
    const cur = m.material as Material, base = (cur.userData.ghostOf as Material | undefined) ?? cur;
    if (fade >= 1) { m.material = base; return; }
    let g = ghosts.get(base);
    if (!g) { g = base.clone(); g.transparent = true; g.userData = { ghostOf: base }; ghosts.set(base, g); }
    g.opacity = fade * base.opacity;
    m.material = g;
  };
  let combo = 0, lastPunch = -9;
  let glT = 0, glX = 0, glZ = 0;
  const dummy = new Object3D();

  function getUp() {
    if (rd !== 1 && rd !== 2) return;
    rd = 3;
    rdT = 0;
    rdUp = 0;
    rdAng0 = Math.atan2(Math.sin(rdAng), Math.cos(rdAng)); // shortest way back upright
    rdC0.copy(rdC);
  }
  /** Pull the body back to its wall line (the root may have been shoved or crawled along the push); stop it there. */
  function stopAtWall() {
    const over = rdC.x * rdUx + rdC.z * rdUz + (root.position.x - rdOx) * rdGx + (root.position.z - rdOz) * rdGz - rdMax;
    if (over <= 0) return;
    rdC.x -= rdUx * over; rdC.z -= rdUz * over;
    const vu = rdV.x * rdUx + rdV.z * rdUz;
    if (vu > 0) { rdV.x -= rdUx * vu * 1.15; rdV.z -= rdUz * vu * 1.15; } // a little bounce back
  }
  function updateRagdoll(dt: number) {
    rdT += dt;
    let yk = 1; // how much of the root's turn since the fall to undo (eases off while getting up)
    if (rdUp > 0 && rdT >= rdUp) getUp();
    if (rd === 1) {
      rdV.y -= 18 * dt;
      rdC.addScaledVector(rdV, dt);
      stopAtWall();
      rdAng += rdW * dt;
      const h = 0.36 + 0.39 * Math.abs(Math.cos(rdAng)); // centre height resting on the ground at this tilt
      if (rdC.y <= h) {
        rdC.y = h;
        if (rdV.y < -1.5) { rdV.y *= -0.45; rdW *= 0.7; sqVel -= 2.5; } // bounce + splat
        else rdV.y = 0;
        const fr = Math.max(0, 1 - dt * 5);
        rdV.x *= fr;
        rdV.z *= fr;
        // flop onto the nearest side (back or front) with a wobbly spring
        const tgt = Math.PI / 2 + Math.round((rdAng - Math.PI / 2) / Math.PI) * Math.PI;
        rdW += ((tgt - rdAng) * 45 - rdW * 5) * dt;
        if (rdV.lengthSq() < 0.003 && Math.abs(rdW) < 0.08 && Math.abs(tgt - rdAng) < 0.03) {
          rd = 2; rdAng = tgt; rdW = 0; rdV.set(0, 0, 0); rdC.y = 0.36; // snap still: no jitter
          emote("💫");
        }
      }
    } else if (rd === 2) stopAtWall(); // lying, while a downed player crawls
    else if (rd === 3) {
      const u = Math.min(1, rdT / 0.8);
      yk = u < 0.3 ? 1 : 1 - (u - 0.3) / 0.7;
      if (u < 0.3) rdAng = rdAng0 + Math.sin(rdT * 34) * 0.06 * (u / 0.3); // wriggle
      else {
        const a = (u - 0.3) / 0.7, b = a - 1;
        rdAng = rdAng0 * (1 - (1 + 2.70158 * b * b * b + 1.70158 * b * b)); // back-out: overshoots upright
        rdC.set(rdC0.x * (1 - a), rdC0.y + (COM - rdC0.y) * a + Math.sin(a * Math.PI) * 0.6, rdC0.z * (1 - a));
      }
      if (u >= 1) { rd = 0; flopper.position.set(0, 0, 0); flopper.rotation.set(0, 0, 0); sqVel -= 3; return; }
    }
    rdE += ((rd === 1 ? Math.min(1, 0.3 + rdV.length() * 0.25 + Math.abs(rdW) * 0.12) : 0) - rdE) * Math.min(1, dt * (rd === 1 ? 10 : 3));
    // Undo the root's turn since the fall: fully for where the body is (it slides straight back to the root when
    // getting up), easing off for which way it faces (it ends up facing like the root).
    const dy = rdYaw - root.rotation.y, d = Math.atan2(Math.sin(dy), Math.cos(dy));
    flopper.quaternion.setFromAxisAngle(rdAxis, rdAng).premultiply(yawQ.setFromAxisAngle(UP, d * yk));
    tv.set(0, COM, 0).applyQuaternion(flopper.quaternion);
    flopper.position.copy(rdC).applyAxisAngle(UP, d).sub(tv);
    // limbs flail with energy, settle into a starfish, hand back to the pose while getting up
    const e = rdE, L = rd === 3 ? Math.max(0, 1 - rdT / 0.5) : 1;
    const tw = rd === 2 ? Math.pow(Math.max(0, Math.sin(t * 1.9)), 30) : 0;
    armL.rotation.x += (Math.sin(t * 19) * 1.5 * e - armL.rotation.x) * L;
    armL.rotation.z += (-(1.35 + Math.sin(t * 13) * 0.9 * e) - armL.rotation.z) * L;
    armR.rotation.x += (Math.sin(t * 17 + 1) * 1.5 * e - armR.rotation.x) * L;
    armR.rotation.z += (1.35 + Math.sin(t * 15) * 0.9 * e - armR.rotation.z) * L;
    legL.rotation.x += (Math.sin(t * 21) * 1.1 * e + tw * 0.6 - legL.rotation.x) * L;
    legR.rotation.x += (Math.sin(t * 23 + 2) * 1.1 * e - legR.rotation.x) * L;
    legL.rotation.z += (-0.35 - legL.rotation.z) * L;
    legR.rotation.z += (0.35 - legR.rotation.z) * L;
    headG.rotation.z += Math.sin(t * 11) * 0.5 * e * L;
  }

  function updateFx(dt: number) {
    const cash = fxKind === "cash", steam = fxKind === "steam";
    if (emOn && emTr?.def.fx) {
      fxIn -= dt;
      if (fxIn <= 0) {
        fxIn = cash ? 0.07 : steam ? 0.12 : 0.05;
        for (let i = 0; i < FXN; i++) {
          const o = i * 7;
          if (fxP[o + 6] > 0) continue;
          const r = Math.random(), r2 = Math.random(), side = i % 2 ? 1 : -1;
          // spawn point + velocity: bills tossed from the right hand, tears squirting sideways, steam from the ears
          fxP[o] = cash ? 0.3 : side * (steam ? 0.48 : 0.17);
          fxP[o + 1] = cash ? 1.2 : steam ? 1.1 : 1.22;
          fxP[o + 2] = cash ? 0.1 : steam ? 0 : 0.42;
          fxP[o + 3] = cash ? (r - 0.3) * 1.6 : side * (steam ? 0.4 + r * 0.3 : 1.4 + r * 0.6);
          fxP[o + 4] = cash ? 2.5 + r2 * 1.5 : steam ? 1 : 1.2 + r2 * 0.6;
          fxP[o + 5] = cash ? (r2 - 0.2) * 1.6 : steam ? 0 : 0.6;
          fxP[o + 6] = cash ? 1.8 : steam ? 0.9 : 0.7;
          break;
        }
      }
    }
    fxAlive = 0;
    for (let i = 0; i < FXN; i++) {
      const o = i * 7;
      let s = 0;
      if (fxP[o + 6] > 0) {
        const life = (fxP[o + 6] -= dt);
        if (!steam) fxP[o + 4] -= (cash ? 5 : 9) * dt;
        if (cash && fxP[o + 4] < -0.7) fxP[o + 4] = -0.7; // bills flutter down
        fxP[o] += fxP[o + 3] * dt + (cash ? Math.sin(life * 9 + i) * 0.4 * dt : 0);
        fxP[o + 1] += fxP[o + 4] * dt;
        fxP[o + 2] += fxP[o + 5] * dt;
        if (fxP[o + 1] < 0.02) fxP[o + 6] = 0;
        s = life > 0 ? (steam ? 1 + (0.9 - life) * 1.5 : 1) : 0;
        fxAlive++;
        dummy.rotation.set(life * 7 + i, life * 5, 0);
      }
      dummy.position.set(fxP[o], fxP[o + 1], fxP[o + 2]);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      fx!.setMatrixAt(i, dummy.matrix);
    }
    fx!.instanceMatrix.needsUpdate = true;
  }

  function fxUse(kind: Burst) {
    if (fx && fxKind === kind) return;
    fxKind = kind;
    const g = fxGeo(kind, q);
    if (!fx) {
      fx = new InstancedMesh(g, mat("#ffffff"), FXN);
      fx.frustumCulled = false;
      root.add(fx);
    }
    fx.geometry = g;
    fx.material = mat(FX_COL[kind]);
  }
  function playEmote(id: EmoteId) {
    emTr = EMOTE_TRACKS[id];
    emId = id;
    emOn = true;
    emTe = 0;
    if (act) actStop = actTe;
    const kind = emTr.def.fx;
    if (kind) {
      fxUse(kind);
      fxP.fill(0);
      fxIn = 0;
    }
  }
  /** n particles of an act burst (glass shards, sparks, bills, junk), reusing the emote particle slots */
  function burst(kind: keyof typeof BURST, n: number) {
    fxUse(kind);
    const b = BURST[kind];
    for (let i = 0, k = 0; i < FXN && k < n; i++) {
      const o = i * 7;
      if (fxP[o + 6] > 0) continue;
      k++;
      const r = Math.random(), r2 = Math.random(), r3 = Math.random();
      fxP[o] = b[0] + (r - 0.5) * 0.2; fxP[o + 1] = b[1] + (r2 - 0.5) * 0.15; fxP[o + 2] = b[2];
      fxP[o + 3] = (r - 0.5) * b[3]; fxP[o + 4] = b[4] + r2 * b[5]; fxP[o + 5] = b[6] + r3 * b[7];
      fxP[o + 6] = b[8] * (0.7 + r3 * 0.3);
    }
    fxAlive = Math.max(fxAlive, 1);
  }
  function showProp(p: ActProp | null) {
    if (p === shownProp) return;
    shownProp = p;
    held.visible = !!p;
    if (!p) return;
    const parts = ACT_PROP_PARTS(p, q);
    held.geometry = parts.g;
    held.material = parts.mats;
  }
  function endAct() { act = null; actK = null; actW = 0; showProp(heldItem); }
  function playAct(kind: ActKind, mirror = false) {
    if (kind === "stop") { if (act && actStop < 0) actStop = actTe; return; }
    if (act && actW > 0.01) { actHold.set(pose); holdW = actW; }
    act = (mirror && MIRROR_TRACKS[kind]) || ACT_TRACKS[kind]; actK = kind; actTe = 0; actStop = -1; actW = 0;
    emOn = false;
  }
  const fireAct = (e: ActEv) => {
    if (e === "glass") burst("glass", 12);
    else if (e === "sparks") burst("sparks", 10);
    else if (e === "cash") burst("cash", actK === "safeOpen" ? 9 : 3);
    else if (e === "junk") burst("junk", 2);
    if (e === "impact" || e === "glass") sqVel -= 1.2; // jolt
    for (const f of ACT_HOOKS) f(e, actK!, api);
  };
  const play = (s: Shot) => { shot = SHOT_TRACKS[s]; shotT = 0; };

  function update(dt: number, speed: number) {
    if (dt > 0.1) dt = 0.1;
    t += dt;
    animT += dt;
    phase += dt * (5 + Math.min(speed, 8) * 1.5);
    const k = Math.min(1, dt * 8);
    pose.fill(0);
    let sum = 0;
    for (let i = 0; i < ANIMS.length; i++) {
      const goal = ANIMS[i] === target ? 1 : 0;
      weights[i] += (goal - weights[i]) * k;
      const w = weights[i];
      if (w < 0.001) continue;
      sum += w;
      poseFor(ANIMS[i], t, phase, speed, ANIMS[i] === target ? animT : 9, tmp, aim, steer);
      for (let c = 0; c < P.N; c++) pose[c] += tmp[c] * w;
    }
    if (sum > 0) for (let c = 0; c < P.N; c++) pose[c] /= sum;

    // emote layer: full-body override, cancelled by walking
    if (emOn && speed > 0.6) emOn = false;
    if (emTr) {
      emTe += dt;
      if (emOn && !emTr.loop && emTe >= emTr.len) emOn = false;
      emW += ((emOn ? 1 : 0) - emW) * Math.min(1, dt * (emOn ? 10 : 6));
      if (!emOn && emW < 0.002) { emTr = null; emId = null; emW = 0; }
      else {
        sampleTrack(emTr, emTe, tmp);
        for (let c = 0; c < P.N; c++) pose[c] += (tmp[c] - pose[c]) * emW;
      }
    }
    // action layer: crossfade out of an interrupted act, then the act on the channels it keys
    if (holdW > 0) {
      for (let c = 0; c < P.N; c++) pose[c] += (actHold[c] - pose[c]) * holdW;
      holdW -= dt * 5;
    }
    if (act) {
      if (actStop < 0 && !act.def.sticky && speed > 1.2) actStop = actTe; // interruptible: walking off eases it out
      const t0 = actTe;
      actTe += dt;
      actEvents(act, t0, actTe, fireAct);
      if (!act) { /* a hook started or stopped something */ }
      else {
        actW = actWeight(act, actTe, actStop);
        if (actW <= 0 && actTe > 0.05) endAct();
        else {
          sampleTrack(act, actTe, tmp);
          for (let c = 0; c < P.N; c++) if (act.mask[c]) pose[c] += (tmp[c] - pose[c]) * actW;
          const pa = act.def.propAt;
          showProp(act.def.prop && (!pa || (actTe >= pa[0] && actTe < pa[1])) ? act.def.prop : heldItem);
        }
      }
    }
    // one-shots: keyed overrides on the channels they own, then additive recoil / flinch
    if (shot) {
      shotT += dt;
      if (shotT >= shot.len) shot = null;
      else {
        const w = shotWeight(shot, shotT);
        sampleTrack(shot, shotT, tmp);
        for (let c = 0; c < P.N; c++) if (shot.mask[c]) pose[c] += (tmp[c] - pose[c]) * w;
      }
    }
    fireT += dt;
    addRecoil(fireKind, fireT, pose);
    flinchT += dt;
    addFlinch(flinchDir, flinchT, pose);

    // lean into turns
    lean += (leanGoal - lean) * Math.min(1, dt * 10);
    // airborne: stretch with vertical speed, tuck legs, arms up
    const air = Math.min(1, airY * 6);
    const stretch = air * Math.min(0.2, Math.abs(airVy) * 0.04);
    // squash spring
    sqVel += (-sqOff * 260 - sqVel * 11) * dt;
    sqOff += sqVel * dt;

    body.position.set(pose[P.BodyX], pose[P.BodyY], pose[P.BodyZ]);
    body.rotation.set(pose[P.BodyRX], pose[P.BodyRY], pose[P.BodyRZ] - lean);
    const sq = Math.max(0.6, pose[P.Squash] + stretch + sqOff);
    body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    potion.apply(t, speed, pose); // potion side effects edit the arm, leg, head and lid channels read below
    pose[P.ArmLZ] += air * 0.9;
    pose[P.ArmRZ] -= air * 0.9;
    pose[P.LegL] += -air * 0.5;
    pose[P.LegR] += -air * 0.2;

    // random look-around when idle-ish (the follow camera sees the head turn)
    lookIn -= dt;
    if (lookIn <= 0) {
      lookIn = 1.2 + Math.random() * 3.5;
      const r = Math.random();
      lookGoalY = r < 0.35 ? 0 : (Math.random() - 0.5) * 1.6;
      lookGoalX = (Math.random() - 0.6) * 0.3;
    }
    const idleW = (weights[0] + weights[2] * 0.6) * (1 - emW) * (1 - actW);
    let gy = lookGoalY * idleW, gx = lookGoalX * idleW;
    if (glT > 0) {
      glT -= dt;
      const a = Math.atan2(glX - root.position.x, glZ - root.position.z) - root.rotation.y;
      gy = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(a), Math.cos(a))));
      gx = -0.08;
    }
    lookY += (gy - lookY) * Math.min(1, dt * 7);
    lookX += (gx - lookX) * Math.min(1, dt * 7);
    headG.rotation.set(pose[P.HeadRX] + lookX, lookY + pose[P.HeadRY], pose[P.HeadRZ] + lean * 0.5);
    armL.rotation.set(pose[P.ArmLX], 0, -pose[P.ArmLZ]);
    armR.rotation.set(pose[P.ArmRX], 0, -pose[P.ArmRZ]);
    // arms in rotation.z sign: positive ArmLZ lifts left arm outward
    armL.rotation.z = -pose[P.ArmLZ];
    armR.rotation.z = -pose[P.ArmRZ];
    legL.rotation.x = pose[P.LegL];
    legR.rotation.x = pose[P.LegR];
    legL.rotation.z = -pose[P.LegLZ];
    legR.rotation.z = -pose[P.LegRZ];

    // googly pupils: spring driven by vertical body motion + random twitch
    const vy = (body.position.y - lastBodyY) / Math.max(dt, 1e-4);
    lastBodyY = body.position.y;
    pup[3] += (-pup[1] * 160 - pup[3] * 6) * dt - vy * 1.5 * dt * 10;
    pup[2] += (-pup[0] * 160 - pup[2] * 6) * dt + (Math.random() - 0.5) * dt * (speed > 0.5 ? 40 : 6);
    pup[0] += pup[2] * dt;
    pup[1] += pup[3] * dt;
    const lim = 0.06;
    if (pup[0] > lim) pup[0] = lim; else if (pup[0] < -lim) pup[0] = -lim;
    if (pup[1] > lim) pup[1] = lim; else if (pup[1] < -lim) pup[1] = -lim;
    // blink: squash eyes about their own centre line
    blinkIn -= dt;
    if (blinkIn <= 0 && blinkT < 0) { blinkT = 0; blinkIn = 1.5 + Math.random() * 4; if (Math.random() < 0.2) blinkIn = 0.25; }
    let lid = 1;
    if (blinkT >= 0) {
      blinkT += dt;
      lid = Math.max(0.08, Math.abs(1 - blinkT / 0.07));
      if (blinkT >= 0.14) { blinkT = -1; lid = 1; }
    }
    lid = Math.max(0.08, lid * (1 + pose[P.Lid]));
    if (flopT >= 0 || hitT >= 0 || carried || rd === 1 || flinchT < FLINCH) lid = 1.25; // wide-eyed panic
    if (koW > 0.5 || rd === 2) lid = 0.08; // out cold
    const ws0 = weights[4];
    lid *= 1 - ws0 * 0.3; // droopy when sad
    eyes.scale.set(1, lid, 1); // x capped at 1: wide panic eyes poked out through hats (A1b)
    eyes.position.y = eyeY0 + eyeSq * (1 - lid);
    if (glb) eyes.position.x = eyeX0 + (pup[0] + lookY * 0.06) * 0.25;
    pupils.scale.set(1, lid, 1);
    pupils.position.x = pup[0] + lookY * 0.06;
    pupils.position.y = pup[1] + EYE_Y * (1 - lid) - ws0 * 0.03;
    // expressive brows: raised when cheering, slanted when sad
    const wc = weights[3], ws = weights[4];
    brows.position.y = wc * 0.05 - ws * 0.01 + Math.sin(t * 3) * 0.004 + pose[P.Brow];
    brows.rotation.z = 0;
    brows.scale.y = 1 + wc * 0.3;
    brows.rotation.x = -ws * 0.15;

    // mouth shape per mood
    const cheerAnt = target === "cheer" && animT < 0.35;
    const emMouth = emW > 0.5 ? emTr?.def.mouth : undefined;
    if (flopT >= 0 || cheerAnt || hitT >= 0 || koW > 0.5 || rd === 1 || flinchT < FLINCH) setMouth("o");
    else if (emMouth) setMouth(emMouth);
    else if (ws > 0.5) setMouth("frown");
    else if (pose[P.Mouth] > 0.25) setMouth("o");
    else if (pose[P.Mouth] < -0.25) setMouth("frown");
    else setMouth("grin");
    let ms = 0.75 + wc * 0.5 + weights[1] * Math.min(speed, 6) * 0.04 + Math.max(-0.4, pose[P.Mouth]) * 0.5;
    if (curMouth === "o") ms = 1 + Math.sin(t * 20) * 0.08 + Math.max(0, pose[P.Mouth]) * 0.4;
    const talk = bubT > 0 && bubT > 1 ? 0.5 + Math.abs(Math.sin(t * 16)) * 0.7 : 1;
    mouth.scale.set(ms * mouthK, ms * talk * mouthK, 1);
    mouth.position.y = mouthY0 + mouthSq * (1 - ms * talk) + (curMouth === "frown" ? -0.01 : 0);
    mouth.position.z = mouthZ0;

    // flop: tumble forward, bounce, get back up
    if (flopT >= 0) {
      flopT += dt;
      const u = flopT / FLOP;
      if (u >= 1) {
        flopT = -1;
        flopper.rotation.set(0, 0, 0);
        flopper.position.set(0, 0, 0);
        sqVel -= 4; // land with a big squash + jelly wobble
      } else {
        // 0-0.08 startled hop, 0.08-0.35 timber! fall flat, 0.35-0.65 face-down with legs kicking,
        // 0.65-1 spring back up with a full forward flip
        let rx: number;
        let y = 0;
        if (u < 0.08) { const a = u / 0.08; rx = -0.25 * Math.sin(a * Math.PI); y = Math.sin(a * Math.PI) * 0.15; }
        else if (u < 0.35) { const a = (u - 0.08) / 0.27; rx = a * a * (Math.PI / 2); y = a * a * 0.42; }
        else if (u < 0.65) { const a = (u - 0.35) / 0.3; rx = Math.PI / 2 - Math.abs(Math.sin(a * Math.PI * 3)) * 0.12 * (1 - a); y = Math.abs(Math.sin(a * Math.PI * 2)) * 0.12 * (1 - a) + 0.42; }
        else { const a = (u - 0.65) / 0.35; const e = 1 - (1 - a) * (1 - a); rx = Math.PI / 2 + e * (Math.PI * 1.5); y = Math.sin(a * Math.PI) * 0.9 + 0.42 * (1 - a); }
        flopper.rotation.x = rx;
        flopper.position.y = y;
        flopper.rotation.z = Math.sin(u * 20) * 0.12 * (1 - u);
        if (u > 0.35 && u < 0.65) {
          const k2 = Math.sin(flopT * 30);
          legL.rotation.x = k2 * 0.6;
          legR.rotation.x = -k2 * 0.6;
          armL.rotation.z = -1.4 - k2 * 0.3;
          armR.rotation.z = 1.4 + k2 * 0.3;
        }
      }
    }

    // punch: right arm jabs forward, body twists into it
    if (punchT >= 0) {
      punchT += dt;
      const u = punchT / 0.32;
      if (u >= 1) punchT = -1;
      else {
        const e = Math.sin(Math.min(1, u * 1.6) * Math.PI);
        if (combo === 1) { armL.rotation.x = -1.65 * e; armL.rotation.z = -0.15; body.rotation.y -= 0.35 * e; } // left jab
        else if (combo === 2) { armR.rotation.x = -2.75 * e; armR.rotation.z = 0.4; body.rotation.y += 0.2 * e; body.rotation.x -= 0.2 * e; body.position.y += 0.08 * e; } // uppercut
        else { armR.rotation.x = -1.65 * e; armR.rotation.z = 0.15; body.rotation.y += 0.35 * e; }
      }
    }
    // hit flinch: head snaps back, body wobbles
    if (hitT >= 0) {
      hitT += dt;
      const u = hitT / 0.35;
      if (u >= 1) hitT = -1;
      else {
        const e = Math.sin(u * Math.PI) * (1 - u * 0.5);
        headG.rotation.x -= 0.5 * e;
        body.rotation.x -= 0.25 * e;
        body.rotation.z += Math.sin(hitT * 40) * 0.12 * (1 - u);
      }
    }
    // knocked out: timber backwards onto the floor, twitch, dizzy stars
    koW += ((ko ? 1 : 0) - koW) * Math.min(1, dt * (ko ? 7 : 3));
    if (koW > 0.001 && flopT < 0) {
      flopper.rotation.x = -koW * (Math.PI / 2);
      flopper.position.y = koW * 0.3;
      if (koW > 0.9) {
        const tw = Math.pow(Math.max(0, Math.sin(t * 1.7)), 30);
        legL.rotation.x = tw * 0.5;
        armL.rotation.z = -1.3 - tw * 0.4;
        armR.rotation.z = 1.3;
        koStarT -= dt;
        if (koStarT <= 0) { koStarT = 2.4; emote("💫"); }
      }
    } else if (flopT < 0 && koW <= 0.001) {
      flopper.rotation.x = 0;
      flopper.position.y = 0;
    }

    // carrying: arms straight up, slight wobble under the weight
    if (carrying) {
      const w = Math.sin(t * 9) * 0.08;
      armL.rotation.set(0, 0, -2.85 + w);
      armR.rotation.set(0, 0, 2.85 + w);
      body.position.y -= 0.03;
    }
    // carried: flat on your back across their hands, flailing
    if (carried) {
      flopper.rotation.set(-Math.PI / 2, 0, Math.sin(t * 5) * 0.1);
      flopper.position.set(0, 0, HEIGHT * 0.45);
      const k3 = Math.sin(t * 22);
      legL.rotation.x = k3 * 0.7;
      legR.rotation.x = -k3 * 0.7;
      armL.rotation.z = -1.6 - k3 * 0.5;
      armR.rotation.z = 1.6 + k3 * 0.5;
    }

    if (rd) updateRagdoll(dt);
    if (fx && (fxAlive || emOn)) updateFx(dt);

    if (emoT > 0) {
      emoT -= dt;
      const pop = Math.min(1, (2.5 - emoT) * 6);
      const s = 0.7 * (pop < 1 ? pop * 1.25 : 1) + Math.sin(t * 6) * 0.03;
      emo.sprite.scale.set(s, s, 1);
      // knocked flat: the dizzy stars circle the head on the floor (it lands ~HEIGHT behind the feet), not the air above
      emo.sprite.position.y = (koW > 0.5 ? 0.75 : HEIGHT + 0.5) + (2.5 - emoT) * 0.08;
      emo.sprite.position.z = koW > 0.5 ? -HEIGHT * 0.75 * koW : 0;
      if (emoT <= 0) emo.sprite.visible = false;
    }
    if (bubT > 0) {
      bubT -= dt;
      if (bubT <= 0) bub.sprite.visible = false;
    }
    if (bub.sprite.visible && emo.sprite.visible) emo.sprite.position.y += 0.9; // over the bubble
  }

  function emote(emoji: string) {
    const { ctx, canvas, tex, sprite } = emo;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = "100px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(emoji.slice(0, 8), 64, 70);
    tex.needsUpdate = true;
    sprite.visible = true;
    emoT = 2.5;
  }

  function say(text: string) {
    const { ctx, canvas, tex, sprite } = bub;
    let s = potion.talk(text).trim().replace(/\s+/g, " "); // EMP2 Word Soup scrambles it
    if (s.length > 60) s = s.slice(0, 59) + "…";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = "bold 40px system-ui, sans-serif";
    const lines = wrap(ctx, s, 440);
    let w = 0;
    for (const l of lines) w = Math.max(w, ctx.measureText(l).width);
    const bw = Math.min(500, w + 48);
    const bh = lines.length * 46 + 30;
    const x = (canvas.width - bw) / 2;
    const y = canvas.height - bh - 26;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#1a1a2a";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.roundRect(x, y, bw, bh, 26);
    ctx.moveTo(canvas.width / 2 - 18, y + bh);
    ctx.lineTo(canvas.width / 2, canvas.height - 4);
    ctx.lineTo(canvas.width / 2 + 18, y + bh);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(canvas.width / 2 - 15, y + bh - 6, 30, 8);
    ctx.fillStyle = "#1a1a2a";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((l, i) => ctx.fillText(l, canvas.width / 2, y + 15 + 23 + i * 46));
    tex.needsUpdate = true;
    sprite.scale.set(1.9, 1.9 * (canvas.height / canvas.width), 1);
    sprite.visible = true;
    bubT = 4;
  }

  const api: Avatar = {
    root,
    height: HEIGHT,
    setLook,
    setAnim(a: Anim) { if (a !== target) { target = a; animT = 0; } },
    setLean(rad: number) { leanGoal = Math.max(-0.5, Math.min(0.5, rad)); },
    setSteer(s: number) { steer += (Math.max(-1, Math.min(1, s)) - steer) * 0.35; }, // a touch of lag: hands follow the wheel
    setAirborne(y: number) {
      const ny = Math.max(0, y);
      airVy = airVy * 0.5 + ((ny - airPrev) / (1 / 60)) * 0.5;
      if (airPrev > 0.05 && ny <= 0.01) sqVel -= Math.min(3.5, 0.8 + Math.abs(airVy) * 0.35); // landing splat
      airPrev = ny;
      airY = ny;
    },
    update,
    emote,
    say,
    flop() { flopT = 0; },
    setAim(pitch: number) { aim = Math.max(-1.2, Math.min(1.2, pitch)); },
    setFade(a: number) {
      if (a >= 1 && fade >= 1) return;
      fade = a;
      root.traverse(fadeMesh); // every frame while faded, so a look change mid-fade is caught too
    },
    setHeld(item: ActProp | null) {
      heldItem = item;
      if (!act || !act.def.prop) showProp(item);
    },
    fire(kind: FireKind) { fireKind = kind; fireT = 0; },
    swing() { play("swing"); },
    throwThing() { play("throw"); },
    reload() { play("reload"); },
    flinch(dir: number) { flinchDir = dir; flinchT = 0; sqVel -= 1.5; },
    ragdoll(imp: { x: number; y: number; z: number }, upAfter = 0, reach = Infinity) {
      if (rd === 0) rdYaw = root.rotation.y;
      else if (rd === 3) { // hit while getting up: carry on from here in the root's current yaw
        const d = rdYaw - root.rotation.y;
        rdC.applyAxisAngle(UP, d); rdAxis.applyAxisAngle(UP, d); rdYaw = root.rotation.y;
      }
      // world -> the tumble's frame (the root only ever yaws)
      const c = Math.cos(rdYaw), s = Math.sin(rdYaw);
      const lx = imp.x * c - imp.z * s, lz = imp.x * s + imp.z * c;
      const hl = Math.hypot(lx, lz);
      if (rd === 0) {
        rdC.set(0, COM, 0);
        rdAng = 0;
        rdW = 0;
        if (hl > 0.01) rdAxis.set(lz / hl, 0, -lx / hl); else rdAxis.set(1, 0, 0); // tip toward the push
      }
      rdV.set(lx, Math.max(2.5, imp.y), lz);
      if (hl > 0.01) {
        rdUx = lx / hl; rdUz = lz / hl; rdGx = imp.x / hl; rdGz = imp.z / hl; rdOx = root.position.x; rdOz = root.position.z;
        rdMax = Math.max(reach, rdC.x * rdUx + rdC.z * rdUz); // already lying further along: don't yank it back
      } else rdMax = Infinity;
      rdW += hl * 1.6 + 5;
      rd = 1;
      rdT = 0;
      rdUp = upAfter;
      sqVel -= 2;
      emOn = false;
      shot = null;
      endAct();
    },
    getUp,
    playEmote,
    stopEmote() { emOn = false; },
    emoteId: () => (emOn ? emId : null),
    punch() { combo = t - lastPunch < 0.7 ? (combo + 1) % 3 : 0; lastPunch = t; punchT = 0; }, // jab, jab, uppercut
    playAct,
    actKind: () => (act && actStop < 0 ? actK : null),
    actCam: () => (act ? (act.def.cam ?? 0) * actW : 0),
    glance(x: number, z: number, sec: number) { glX = x; glZ = z; glT = sec; },
    setPotion: potion.set,
    hit() { hitT = 0; sqVel -= 2; },
    setKO(on: boolean) { if (on !== ko) { ko = on; koStarT = 0; if (on) endAct(); } },
    setCarrying(on: boolean) { carrying = on; },
    setCarried(on: boolean) {
      if (on === carried) return;
      carried = on;
      if (!on) { flopper.rotation.set(0, 0, 0); flopper.position.set(0, 0, 0); }
    },
    dispose() {
      // geometries and materials are shared caches; only free per-avatar textures
      emo.tex.dispose();
      emo.sprite.material.dispose();
      bub.tex.dispose();
      bub.sprite.material.dispose();
      fx?.dispose();
      for (const g of ghosts.values()) g.dispose();
      skin?.skeleton.dispose();
      root.removeFromParent();
      void current;
    },
  };
  return api;
}
