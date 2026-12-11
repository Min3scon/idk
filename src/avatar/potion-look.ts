// Potion looks (EMP1, side effects EMP2): what a drink does to an avatar, players and street people alike, seen by
// everyone. Eye stickers (red, spiral, glow) on the eyes, a tiny or big head, a body tint (the character kit only), and
// float / bounce / wobble / shiver / moonwalk layered on the body after the pose. EMP2 adds the side effects as pose
// offsets on the existing bones (sweat drops, a twitchy eye, shaky hands, jitters, dizzy head circles, stumbles, the
// sleepy crash) and the strongest one: the Knuckle Dragger, hunched over with bulked shoulders, a small head and long
// knuckle-dragging arms. Shared geometry and cached materials: no per-frame allocations.
import { CanvasTexture, CircleGeometry, Mesh, MeshBasicMaterial, SphereGeometry, type BufferGeometry, type Group, type Material, type Mesh as M, type Object3D, type SkinnedMesh } from "three";
import { toon } from "../world/materials";
import { P } from "./poses";
import { jumble, sideEffects, type EffectId, type SideId } from "../../shared/potions";

export type PotionEyes = "red" | "spiral" | "glow";
export interface PotionLook {
  eyes: PotionEyes | null;
  /** Head scale (1 = normal). */
  head: number;
  /** Body tint (0xRRGGBB) or null; rainbow cycles it. */
  tint: number | null;
  rainbow: boolean;
  /** Metres: hover height, bounce height, sideways sway (radians), shiver (metres). */
  float: number;
  bounce: number;
  wobble: number;
  shiver: number;
  /** Walk facing backwards. */
  moon: boolean;
  /** EMP2 side effects, each 0 (off) .. 1 (worst): sweat drops, one twitchy eye, shaky hands, fast jerky twitches, the
   *  head going round (dizzy), stumbling lurches, the sleepy droop (crash / headache), the hunched-over brute. */
  sweat?: number;
  twitch?: number;
  shake?: number;
  jitter?: number;
  dizzy?: number;
  stumble?: number;
  droop?: number;
  brute?: number;
  /** Word Soup: speech bubbles come out scrambled. */
  jumble?: boolean;
  /** Software / low tier: skip the extra meshes (sweat drops); the pose offsets stay (they're free). */
  cheap?: boolean;
}

/** How a brew shows on whoever drank it: red eyes unless an effect has its own, each effect's goofy look, and (EMP2) its
 *  side effects, bigger the stronger it is (s 1..5). mine = my own avatar (my bounces are real jumps). */
export function lookFor(fx: readonly EffectId[], mine: boolean, s = 1, side: readonly SideId[] = sideEffects(s, fx), cheap = false): PotionLook {
  const has = (e: EffectId) => fx.includes(e), on = (id: SideId) => (side.includes(id) ? 0.4 + 0.12 * s : 0);
  const brute = side.includes("brute");
  return {
    eyes: brute ? "red" : has("glowing") ? "glow" : has("giggly") || has("floaty") || has("moonwalk") || has("squeaky") ? "spiral" : "red",
    head: has("squeaky") ? 0.7 : has("toast") ? 1.35 : 1,
    tint: has("glowing") ? 0xfff0a0 : has("cold_feet") ? 0x9fd8ff : has("dragon") ? 0xff9a8a : has("grumpy") ? 0xb8d08a : null,
    rainbow: has("rainbow"),
    float: has("floaty") && !brute ? 0.45 : 0, // a brute keeps its knuckles on the ground
    bounce: has("bouncy") && !mine && !brute ? 0.45 : 0,
    wobble: (has("giggly") || has("hiccups") ? 0.16 : 0.07) * (side.includes("noodle") ? 1.5 : 1),
    shiver: has("cold_feet") ? 0.03 : 0,
    moon: has("moonwalk"),
    sweat: on("sweat"), twitch: on("twitch"), shake: on("shaky"), jitter: on("jitters") * (brute ? 0.4 : 1), dizzy: on("dizzy"), stumble: on("noodle"),
    brute: brute ? 1 : 0, jumble: side.includes("jumble"), cheap,
  };
}
/** The crash after a strength 3+ potion (big = the brute's) and the headache after passing out. */
export const crashLook = (big: boolean, cheap = false): PotionLook => ({ eyes: null, head: 1, tint: null, rainbow: false, float: 0, bounce: 0, wobble: big ? 0.09 : 0.05, shiver: 0, moon: false, droop: big ? 1 : 0.7, brute: 0, cheap });
export const acheLook = (cheap = false): PotionLook => ({ eyes: "spiral", head: 1, tint: null, rainbow: false, float: 0, bounce: 0, wobble: 0.12, shiver: 0, moon: false, dizzy: 0.5, droop: 0.4, cheap });

const disc = new CircleGeometry(1, 18);
const mats = new Map<PotionEyes, MeshBasicMaterial>();
function eyeMat(k: PotionEyes): MeshBasicMaterial {
  let m = mats.get(k);
  if (m) return m;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.beginPath(); g.arc(32, 32, 31, 0, Math.PI * 2); g.clip();
  if (k === "spiral") {
    g.fillStyle = "#fff"; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = "#7a2bd6"; g.lineWidth = 5; g.beginPath();
    for (let a = 0; a < Math.PI * 7; a += 0.2) { const r = a * 1.35; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
    g.stroke();
  } else {
    const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    if (k === "red") { r.addColorStop(0, "#ff9a9a"); r.addColorStop(0.45, "#ff2030"); r.addColorStop(1, "#a0001a"); }
    else { r.addColorStop(0, "#ffffff"); r.addColorStop(0.5, "#fff27a"); r.addColorStop(1, "#ffc21a"); }
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    if (k === "red") { g.fillStyle = "#2a0008"; g.beginPath(); g.arc(32, 32, 9, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = "rgba(255,255,255,0.9)"; g.beginPath(); g.arc(22, 21, 6, 0, Math.PI * 2); g.fill();
  }
  m = new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true });
  mats.set(k, m);
  return m;
}
const RAINBOW = [0xff8a8a, 0xffc37a, 0xfff27a, 0x9cff8a, 0x8affe6, 0x8ab8ff, 0xc08aff, 0xff8ae0];
// EMP2 sweat: one shared drop shape and colour for every avatar
const dropGeo = new SphereGeometry(1, 7, 5).scale(0.045, 0.07, 0.045).translate(0, -0.02, 0);
const dropMat = new MeshBasicMaterial({ color: 0x8fdcff, transparent: true, opacity: 0.9 });
const DROPS = 3;
/** Stateless 0..1 noise per step (jitters hold a pose for a beat, then snap to the next). */
const hash = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };

/** Hooks one avatar's parts: set() a look (null = sober), apply() each update after the pose (it edits the pose's arm,
 *  leg, head and lid channels before they reach the bones), talk() runs speech through Word Soup. */
export function createPotionLook(parts: { body: Group; torsoG: Group; headG: Group; armL: Object3D; armR: Object3D; eyes: M; skin: () => SkinnedMesh | null }) {
  let cur: PotionLook | null = null;
  let stickers: Mesh[] | null = null;
  let stickerR = 0;
  let drops: Mesh[] | null = null;
  const face = { y: 0, z: 0, w: 0.3 }; // sweat spawn: forehead height, face front, half face width (headG space)
  let hue = -1;
  // the brute eases in with a springy overshoot (a cartoon "hulk-out") and back out over the crash
  let bw = 0, bv = 0, lastT = -1, bulked = false;
  const base = () => toon(0xffffff, { vertexColors: true });
  function tint(c: number | null) {
    const s = parts.skin();
    // shortcut: tint only shows on the character kit (one skinned mesh); the procedural fallback keeps its colours
    if (s) (s as { material: Material }).material = c === null ? base() : toon(c, { vertexColors: true });
  }
  function place(g: BufferGeometry) {
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox!, w = b.max.x - b.min.x, h = b.max.y - b.min.y, cx = (b.max.x + b.min.x) / 2, cy = (b.max.y + b.min.y) / 2;
    stickerR = Math.min(w / 4, h / 2) * 0.9;
    stickers!.forEach((m, i) => { m.position.set(cx + (i ? 1 : -1) * w / 4, cy, b.max.z + 0.004); m.scale.setScalar(stickerR); });
    const inner = parts.eyes.parent; // headInner, a child of headG
    face.y = (inner?.position.y ?? 0) + parts.eyes.position.y + cy;
    face.z = (inner?.position.z ?? 0) + parts.eyes.position.z + b.max.z;
    face.w = w / 2;
  }
  function unbulk() {
    bulked = false;
    parts.torsoG.rotation.x = 0;
    parts.torsoG.scale.setScalar(1);
    parts.armL.scale.setScalar(1);
    parts.armR.scale.setScalar(1);
    parts.headG.scale.setScalar(cur?.head ?? 1);
  }
  return {
    set(p: PotionLook | null) {
      cur = p;
      hue = -1;
      parts.headG.scale.setScalar(p?.head ?? 1);
      tint(p && !p.rainbow ? p.tint : null);
      if (p?.eyes) {
        if (!stickers) stickers = [new Mesh(disc), new Mesh(disc)];
        for (const m of stickers) { m.material = eyeMat(p.eyes); m.rotation.z = 0; parts.eyes.add(m); }
        if (parts.eyes.geometry) place(parts.eyes.geometry);
      } else if (stickers) for (const m of stickers) m.removeFromParent();
      if (p?.sweat && !p.cheap) {
        if (!drops) drops = Array.from({ length: DROPS }, () => new Mesh(dropGeo, dropMat));
        for (const d of drops) parts.headG.add(d);
        if (!p.eyes && parts.eyes.geometry) place(parts.eyes.geometry);
      } else if (drops) for (const d of drops) d.removeFromParent();
      if (!p) { bw = bv = 0; unbulk(); lastT = -1; }
    },
    /** Word Soup: what a drinker's speech bubble says. */
    talk(text: string) { return cur?.jumble ? jumble(text, Math.random) : text; },
    apply(t: number, speed: number, pose: Float32Array) {
      if (!cur) return;
      const b = parts.body, dt = lastT < 0 ? 0 : Math.min(0.1, Math.max(0, t - lastT));
      lastT = t;
      b.position.y += cur.float * (1 + 0.3 * Math.sin(t * 3)) + cur.bounce * Math.abs(Math.sin(t * 6));
      b.position.x += cur.shiver * Math.sin(t * 70);
      b.rotation.z += cur.wobble * Math.sin(t * 2.3);
      if (cur.moon && speed > 0.6) b.rotation.y += Math.PI;
      if (stickers && cur.eyes === "spiral") { stickers[0].rotation.z = t * 5; stickers[1].rotation.z = -t * 5; }
      if (cur.rainbow) { const k = Math.floor(t * 4) % RAINBOW.length; if (k !== hue) { hue = k; tint(RAINBOW[k]); } }

      // ---- EMP2 side effects (each scaled 0..1 by strength)
      const tw = cur.twitch ?? 0;
      if (stickers && stickers[1].parent) { // Eyelid Disco: the right eye flutters shut in quick double blinks
        const ph = (t * (0.9 + tw)) % 1;
        stickers[1].scale.y = stickerR * (tw > 0 && ph < 0.16 ? 0.15 + 0.85 * Math.abs(Math.cos(ph * 40)) : 1);
      }
      const sh = cur.shake ?? 0;
      if (sh) { // Jelly Fingers: trembling arms
        pose[P.ArmLX] += Math.sin(t * 43) * 0.09 * sh; pose[P.ArmRX] += Math.sin(t * 47 + 1) * 0.09 * sh;
        pose[P.ArmLZ] += Math.sin(t * 39 + 2) * 0.06 * sh; pose[P.ArmRZ] += Math.sin(t * 41 + 3) * 0.06 * sh;
      }
      const ji = cur.jitter ?? 0;
      if (ji) { // Rattlebones: hold a pose for a beat, then snap to the next
        const n = Math.floor(t * 7);
        b.rotation.y += (hash(n) - 0.5) * 0.55 * ji;
        b.position.x += (hash(n + 0.3) - 0.5) * 0.08 * ji;
        pose[P.HeadRY] += (hash(n + 0.7) - 0.5) * 0.9 * ji;
        pose[P.ArmLZ] += hash(n + 0.1) * 0.5 * ji; pose[P.ArmRZ] -= hash(n + 0.2) * 0.5 * ji;
      }
      const dz = cur.dizzy ?? 0;
      if (dz) { // Spin Cycle: the head goes round and round, the body sways after it
        pose[P.HeadRZ] += Math.sin(t * 2.6) * 0.32 * dz; pose[P.HeadRX] += Math.cos(t * 2.6) * 0.16 * dz;
        b.rotation.z += Math.sin(t * 1.3) * 0.09 * dz;
      }
      const st = cur.stumble ?? 0;
      if (st) { // Noodle Legs: knees knock, and every few seconds a lurch forward and a catch
        pose[P.LegLZ] += (Math.sin(t * 5) - 0.5) * 0.18 * st; pose[P.LegRZ] -= (Math.sin(t * 5 + 1.5) - 0.5) * 0.18 * st;
        const ph = (t * 0.4) % 1;
        if (ph < 0.22) { const u = Math.sin((ph / 0.22) * Math.PI); b.rotation.x += u * 0.32 * st; pose[P.ArmLZ] += u * 1.2 * st; pose[P.ArmRZ] -= u * 1.2 * st; pose[P.LegL] -= u * 0.5 * st; }
      }
      const dr = cur.droop ?? 0;
      if (dr) { // the crash: heavy lids, head nodding off, arms hanging, a slouch
        pose[P.Lid] -= 0.6 * dr;
        pose[P.HeadRX] += (0.3 + 0.15 * Math.max(0, Math.sin(t * 0.9))) * dr;
        pose[P.ArmLZ] *= 1 - 0.6 * dr; pose[P.ArmRZ] *= 1 - 0.6 * dr;
        b.rotation.x += 0.1 * dr;
      }
      if (drops && drops[0].parent) { // Swamp Brow: drops roll off the temples and fall
        const sw = cur.sweat ?? 0, rate = 0.8 + sw;
        for (let i = 0; i < DROPS; i++) {
          const u = (t * rate + i / DROPS) % 1, side = i % 2 ? 1 : -1;
          const d = drops[i];
          d.visible = u < 0.75;
          d.position.set(side * (face.w + 0.1 + u * 0.06), face.y + 0.18 - u * u * 0.55, face.z - 0.14);
        }
      }
      // Knuckle Dragger: a springy ease toward the target
      const goal = cur.brute ?? 0;
      bv += ((goal - bw) * 70 - bv * 9) * dt;
      bw = Math.max(0, Math.min(1.25, bw + bv * dt));
      if (bw > 0.002 || bulked) {
        if (bw <= 0.002 && goal === 0) { bw = bv = 0; unbulk(); return; }
        bulked = true;
        const h = bw, sx = 1 + 0.6 * h, sy = 1 + 0.18 * h + Math.sin(t * 3) * 0.03 * h, sz = 1 + 0.45 * h; // big heaving chest and shoulders
        const hunch = 0.46 * h;
        b.scale.multiplyScalar(1 + 0.15 * h); // a bigger lad all round
        parts.torsoG.rotation.x = hunch; // hunched spine
        parts.torsoG.scale.set(sx, sy, sz);
        const hs = (cur.head ?? 1) * (1 - 0.24 * h); // a small head on top of it all
        parts.headG.scale.set(hs / sx, hs / sy, hs / sz);
        parts.armL.scale.set(1 + 0.2 * h, 1 + 0.5 * h, 1 + 0.2 * h);
        parts.armR.scale.set(1 + 0.2 * h, 1 + 0.5 * h, 1 + 0.2 * h);
        pose[P.HeadRX] -= 0.5 * h; // chin up, looking ahead out of the hunch
        // long arms hang straight down to the ground (swung back against the hunch) and swing like a gorilla's
        pose[P.ArmLX] = pose[P.ArmLX] * (1 - 0.3 * h) + (hunch - 0.12) * h;
        pose[P.ArmRX] = pose[P.ArmRX] * (1 - 0.3 * h) + (hunch - 0.12) * h;
        pose[P.ArmLZ] = pose[P.ArmLZ] * (1 - 0.7 * h) + 0.12 * h; pose[P.ArmRZ] = pose[P.ArmRZ] * (1 - 0.7 * h) - 0.12 * h;
        pose[P.LegLZ] += 0.2 * h; pose[P.LegRZ] -= 0.2 * h; // bow-legged
        b.rotation.z *= 1 + 0.9 * h; // a heavy side-to-side lumber
      }
    },
  };
}
