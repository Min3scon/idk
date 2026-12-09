// Goofy cartoon characters built from primitives, with procedural animation.
// Origin at the feet, facing +Z, about 1.7 units tall. At most 14 draw calls each.

import {
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshToonMaterial,
  NearestFilter,
  RedFormat,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  BoxGeometry,
  CapsuleGeometry,
  SRGBColorSpace,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Anim, Look } from "../../shared/protocol";

export interface Avatar {
  root: Group;
  height: number;
  setLook(look: Look): void;
  setAnim(anim: Anim): void;
  update(dt: number, speed: number): void;
  emote(emoji: string): void;
  say(text: string): void;
  flop(): void;
  dispose(): void;
}

type Quality = "low" | "high";

// ---------- shared caches ----------

let gradient: DataTexture | null = null;
function gradientMap(): DataTexture {
  if (!gradient) {
    gradient = new DataTexture(new Uint8Array([90, 175, 255]), 3, 1, RedFormat);
    gradient.minFilter = NearestFilter;
    gradient.magFilter = NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

const matCache = new Map<string, MeshToonMaterial>();
function mat(color: string, doubleSide = false): MeshToonMaterial {
  const key = color + (doubleSide ? "|d" : "");
  let m = matCache.get(key);
  if (!m) {
    m = new MeshToonMaterial({ color: new Color(color), gradientMap: gradientMap() });
    if (doubleSide) m.side = DoubleSide;
    matCache.set(key, m);
  }
  return m;
}

const geoCache = new Map<string, BufferGeometry>();
function geo(key: string, q: Quality, make: (s: number) => BufferGeometry): BufferGeometry {
  const k = key + q;
  let g = geoCache.get(k);
  if (!g) {
    g = make(q === "high" ? 1 : 0.6);
    geoCache.set(k, g);
  }
  return g;
}
const seg = (n: number, s: number) => Math.max(5, Math.round(n * s));

/** Merge primitives (all indexed, same attributes). */
function merge(parts: BufferGeometry[]): BufferGeometry {
  const fixed = parts.map((p) => (p.index ? p : p));
  const g = mergeGeometries(fixed, false);
  for (const p of parts) p.dispose();
  if (!g) throw new Error("merge failed");
  return g;
}

// ---------- dimensions ----------
const HIPS_Y = 0.25;
const TORSO_H = 0.42;
const TORSO_R = 0.2;
const HEAD_R = 0.46;
const HEAD_SY = 1.06; // egg / bean head, ~58% of total height
const HEAD_Y = TORSO_H + HEAD_R * HEAD_SY - 0.06; // head centre relative to hips
const SHOE = "#3a2a22";

const OUTFIT: Record<Look["outfit"], { main: string; extra?: string }> = {
  tee: { main: "#f6f6f0" },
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
    const a = new CapsuleGeometry(0.05, 0.22, seg(4, s), seg(8, s));
    a.translate(0, -0.14, 0);
    const hand = new SphereGeometry(0.085, seg(10, s), seg(8, s)); // mitten
    hand.scale(1, 1.1, 0.75);
    hand.translate(0, -0.31, 0);
    return merge([a, hand]);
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

function outfitExtraGeo(id: Look["outfit"], q: Quality): BufferGeometry | null {
  switch (id) {
    case "hoodie":
      return geo("hood", q, (s) => {
        const g = new TorusGeometry(0.17, 0.07, seg(8, s), seg(16, s));
        g.rotateX(Math.PI / 2 - 0.5);
        g.translate(0, TORSO_H - 0.02, -0.06);
        return g;
      });
    case "vest":
      return geo("vest", q, (s) => {
        const g = new CylinderGeometry(TORSO_R * 1.17, TORSO_R * 1.2, TORSO_H * 0.62, seg(16, s), 1, true, 0.5, Math.PI * 2 - 1);
        g.scale(1.1, 1, 0.92);
        g.translate(0, TORSO_H * 0.5, 0);
        return g;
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
        return merge([g, band]);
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
        return merge([knot.toNonIndexed(), tie.toNonIndexed()]);
      });
    case "tux":
      return geo("tuxbow", q, (s) => bowGeo(s, TORSO_H - 0.04, TORSO_R * 0.95));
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

// ---------- pose ----------
// Pose channels, blended per anim.
const enum P { BodyY, BodyRX, BodyRZ, HeadRX, HeadRZ, ArmLX, ArmLZ, ArmRX, ArmRZ, LegL, LegR, Squash, BodyRY, N }
const ANIMS: Anim[] = ["idle", "walk", "sit", "cheer", "sad"];

function poseFor(anim: Anim, t: number, ph: number, spd: number, out: Float32Array) {
  out.fill(0);
  out[P.Squash] = 1;
  switch (anim) {
    case "idle": {
      const b = Math.sin(t * 2.2);
      out[P.Squash] = 1 + b * 0.025;
      out[P.HeadRZ] = Math.sin(t * 1.3) * 0.08;
      out[P.HeadRX] = Math.sin(t * 0.9) * 0.05;
      out[P.ArmLZ] = 0.15 + b * 0.04;
      out[P.ArmRZ] = -0.15 - b * 0.04;
      break;
    }
    case "walk": {
      const a = Math.min(1, 0.4 + spd * 0.25);
      const s = Math.sin(ph);
      out[P.BodyY] = Math.abs(Math.cos(ph)) * 0.09 * a;
      out[P.BodyRZ] = s * 0.14 * a; // waddle
      out[P.BodyRY] = s * 0.12 * a;
      out[P.HeadRZ] = -s * 0.12 * a;
      out[P.HeadRX] = Math.cos(ph * 2) * 0.05;
      out[P.ArmLX] = s * 1.1 * a;
      out[P.ArmRX] = -s * 1.1 * a;
      out[P.ArmLZ] = 0.35;
      out[P.ArmRZ] = -0.35;
      out[P.LegL] = -s * 0.75 * a;
      out[P.LegR] = s * 0.75 * a;
      out[P.Squash] = 1 - Math.abs(Math.sin(ph)) * 0.04;
      break;
    }
    case "sit": {
      out[P.BodyY] = -0.02;
      out[P.BodyRX] = -0.1;
      out[P.LegL] = -1.45;
      out[P.LegR] = -1.45;
      out[P.ArmLX] = -0.7;
      out[P.ArmRX] = -0.7;
      out[P.ArmLZ] = 0.2;
      out[P.ArmRZ] = -0.2;
      out[P.HeadRZ] = Math.sin(t * 1.1) * 0.06;
      out[P.Squash] = 1 + Math.sin(t * 2) * 0.02;
      break;
    }
    case "cheer": {
      const j = Math.abs(Math.sin(t * 7));
      out[P.BodyY] = j * 0.28;
      out[P.Squash] = 0.92 + j * 0.14;
      out[P.ArmLZ] = 2.5 + Math.sin(t * 19) * 0.5;
      out[P.ArmRZ] = -2.5 - Math.sin(t * 17 + 1) * 0.5;
      out[P.HeadRX] = -0.25;
      out[P.HeadRZ] = Math.sin(t * 9) * 0.2;
      out[P.LegL] = -j * 0.5;
      out[P.LegR] = j * 0.3;
      out[P.BodyRY] = Math.sin(t * 3.5) * 0.3;
      break;
    }
    case "sad": {
      out[P.BodyRX] = 0.28;
      out[P.HeadRX] = 0.32 + Math.sin(t * 0.8) * 0.05;
      out[P.HeadRZ] = 0.12;
      out[P.ArmLX] = 0.15;
      out[P.ArmRX] = 0.15;
      out[P.ArmLZ] = 0.05;
      out[P.ArmRZ] = -0.05;
      out[P.Squash] = 0.93 + Math.sin(t * 1.2) * 0.01;
      out[P.BodyY] = -0.03;
      break;
    }
  }
}

// ---------- factory ----------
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
  headInner.add(head, eyes, pupils, brows);

  // Up to two hat meshes and one accessory mesh, reused across looks.
  const hatG = new Group();
  const hk = HEAD_R / 0.38;
  hatG.scale.set(hk, hk * HEAD_SY / 0.95, hk);
  headInner.add(hatG);
  const hatMeshes = [new Mesh(undefined, mat("#ffffff")), new Mesh(undefined, mat("#ffffff"))];
  hatG.add(hatMeshes[0], hatMeshes[1]);
  const accMesh = new Mesh(undefined, mat("#ffffff"));

  for (const m of [legL, legR, torso, outfitExtra, armL, armR, head, eyes, pupils, brows, hatMeshes[0], hatMeshes[1], accMesh]) {
    m.castShadow = q === "high";
  }

  const HEIGHT = 1.75;
  // Sprites
  const emo = makeCanvasSprite(128, 128);
  emo.sprite.scale.set(0.7, 0.7, 1);
  emo.sprite.position.y = HEIGHT + 0.55;
  root.add(emo.sprite);
  const bub = makeCanvasSprite(512, 192);
  bub.sprite.position.y = HEIGHT + 0.6;
  root.add(bub.sprite);
  let emoT = 0;
  let bubT = 0;

  let current: Look = { ...look };
  function setLook(l: Look) {
    current = { ...l };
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
    const hp = hatParts(l.hat, q);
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

  // animation state
  const weights = new Float32Array(ANIMS.length);
  weights[0] = 1;
  let target: Anim = "idle";
  const tmp = new Float32Array(P.N);
  const pose = new Float32Array(P.N);
  let t = Math.random() * 10;
  let phase = 0;
  const pup = new Float32Array(4); // x,y,vx,vy
  let lastBodyY = 0;
  let flopT = -1;
  const FLOP = 1.2;

  function update(dt: number, speed: number) {
    if (dt > 0.1) dt = 0.1;
    t += dt;
    phase += dt * (5 + Math.min(speed, 8) * 1.6);
    const k = Math.min(1, dt * 8);
    pose.fill(0);
    let sum = 0;
    for (let i = 0; i < ANIMS.length; i++) {
      const goal = ANIMS[i] === target ? 1 : 0;
      weights[i] += (goal - weights[i]) * k;
      const w = weights[i];
      if (w < 0.001) continue;
      sum += w;
      poseFor(ANIMS[i], t, phase, speed, tmp);
      for (let c = 0; c < P.N; c++) pose[c] += tmp[c] * w;
    }
    if (sum > 0) for (let c = 0; c < P.N; c++) pose[c] /= sum;

    body.position.y = pose[P.BodyY];
    body.rotation.set(pose[P.BodyRX], pose[P.BodyRY], pose[P.BodyRZ]);
    const sq = pose[P.Squash];
    body.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    headG.rotation.set(pose[P.HeadRX], 0, pose[P.HeadRZ]);
    armL.rotation.set(pose[P.ArmLX], 0, -pose[P.ArmLZ]);
    armR.rotation.set(pose[P.ArmRX], 0, -pose[P.ArmRZ]);
    // arms in rotation.z sign: positive ArmLZ lifts left arm outward
    armL.rotation.z = -pose[P.ArmLZ];
    armR.rotation.z = -pose[P.ArmRZ];
    legL.rotation.x = pose[P.LegL];
    legR.rotation.x = pose[P.LegR];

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
    pupils.position.x = pup[0];
    pupils.position.y = pup[1];
    // expressive brows: raised when cheering, slanted when sad
    const wc = weights[3], ws = weights[4];
    brows.position.y = wc * 0.05 - ws * 0.01 + Math.sin(t * 3) * 0.004;
    brows.rotation.z = 0;
    brows.scale.y = 1 + wc * 0.3;
    brows.rotation.x = -ws * 0.15;

    // flop: tumble forward, bounce, get back up
    if (flopT >= 0) {
      flopT += dt;
      const u = flopT / FLOP;
      if (u >= 1) {
        flopT = -1;
        flopper.rotation.set(0, 0, 0);
        flopper.position.set(0, 0, 0);
      } else {
        // 0-0.35 fall over, 0.35-0.65 lie + bounce, 0.65-1 spring back up with spin
        let rx: number;
        let y = 0;
        if (u < 0.35) { const a = u / 0.35; rx = a * a * (Math.PI / 2); y = a * a * 0.42; }
        else if (u < 0.65) { const a = (u - 0.35) / 0.3; rx = Math.PI / 2; y = Math.abs(Math.sin(a * Math.PI * 2)) * 0.2 * (1 - a) + 0.42; }
        else { const a = (u - 0.65) / 0.35; rx = Math.PI / 2 + a * (Math.PI * 1.5); y = Math.sin(a * Math.PI) * 0.9 + 0.42 * (1 - a); }
        flopper.rotation.x = rx;
        flopper.position.y = y;
        flopper.rotation.z = Math.sin(u * 20) * 0.1 * (1 - u);
      }
    }

    if (emoT > 0) {
      emoT -= dt;
      const pop = Math.min(1, (2.5 - emoT) * 6);
      const s = 0.7 * (pop < 1 ? pop * 1.25 : 1) + Math.sin(t * 6) * 0.03;
      emo.sprite.scale.set(s, s, 1);
      emo.sprite.position.y = HEIGHT + 0.5 + (2.5 - emoT) * 0.08;
      if (emoT <= 0) emo.sprite.visible = false;
    }
    if (bubT > 0) {
      bubT -= dt;
      if (bubT <= 0) bub.sprite.visible = false;
    }
    if (bub.sprite.visible && emo.sprite.visible) emo.sprite.position.y += 0.55;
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
    let s = text.trim().replace(/\s+/g, " ");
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

  return {
    root,
    height: HEIGHT,
    setLook,
    setAnim(a: Anim) { target = a; },
    update,
    emote,
    say,
    flop() { flopT = 0; },
    dispose() {
      // geometries and materials are shared caches; only free per-avatar textures
      emo.tex.dispose();
      emo.sprite.material.dispose();
      bub.tex.dispose();
      bub.sprite.material.dispose();
      root.removeFromParent();
      void current;
    },
  };
}
