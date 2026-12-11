// The story's scenes between chapters (ticket ST1, docs/spec/story.md): short in-engine moments on the intro film's
// tech (timeline.ts shots and tracks), shot in the real city. The whole crew watches the same playhead (it starts at
// the host's time); holding Space votes to skip, and the host ends it when more than half the crew voted. Each ends
// on its CHAPTER card; "end" is the finale with the Owner and the credits.
import type { PerspectiveCamera, Scene } from "three";
import type { EmoteId, Look } from "../../shared/protocol";
import { CASINO_DOOR, PLACES } from "../../shared/town";
import { TABLES } from "../../shared/layout";
import { groundY } from "../../shared/terrain";
import { CAT_STOOL, CHAPTERS, SCENE_LEN, type SceneId } from "../../shared/story";
import { createAvatar, type Avatar } from "../avatar/avatar";
import { createCarMesh, type CarMesh } from "../vehicles/models";
import { createCat, type Cat } from "./cat";
import { SAL } from "./film";
import * as S from "./score";
import { camAt, createPlayer, SKIP_HOLD, track, type Cue, type Keys, type Shot, type V3 } from "./timeline";
import "./film.css";

export const NANA_LOOK: Look = { color: "#f1b98a", hat: "none", outfit: "tee", accessory: "none", body: "round", eyes: "sleepy", mouth: "smile", hair: "bob", top: "shirt", bottom: "skirt", shoes: "dress", glasses: "round", colors: { skin: "#f1b98a", top: "#ff6b8b", bottom: "#6b3fa0", hair: "#e8e2d0" } } as Look;
const VELOURS: Look = { color: "#ffd8b8", hat: "none", outfit: "tux", accessory: "monocle", body: "tall", eyes: "sleepy", mouth: "smirk", hair: "quiff", top: "suit", bottom: "suit", shoes: "dress", glasses: "none", colors: { skin: "#ffd8b8", top: "#15121a", bottom: "#15121a", hair: "#1d1a22" } } as Look;
const CHAD: Look = { color: "#f1b98a", hat: "none", outfit: "suit", accessory: "chain", body: "tall", eyes: "star", mouth: "grin", hair: "quiff", top: "suit", bottom: "suit", shoes: "dress", glasses: "shades", colors: { skin: "#f1b98a", top: "#2fa79b", bottom: "#f4f4f4", hair: "#f2d27a" } } as Look;
const COACH = (i: number): Look => ({ color: "#ffd8b8", hat: "visor", outfit: "tee", accessory: "none", body: (["bean", "round", "tall"] as const)[i % 3], eyes: "star", mouth: "grin", hair: (["quiff", "ponytail", "buzz"] as const)[i % 3], top: "shirt", bottom: "trackies", shoes: "sneakers", glasses: "none", colors: { skin: (["#ffd8b8", "#8d5a3b", "#c98a5e"] as const)[i % 3], top: "#2fa79b", bottom: "#3a3742", hair: "#c9762e" } } as Look);

/** Out of a place's door (its ry is the way the door faces): d m out, s m along the facade, at height y. */
function door(id: string) {
  const p = PLACES.find((q) => q.id === id) ?? PLACES[0], ox = Math.sin(p.ry), oz = Math.cos(p.ry);
  return { ry: p.ry, at: (d: number, s: number, y: number): V3 => [p.door.x + ox * d + oz * s, y + groundY(p.door.x, p.door.z), p.door.z + oz * d - ox * s] };
}
const tableAt = (id: string) => TABLES.find((t) => t.id === id) ?? TABLES[0];
const h3 = (x: number, y: number, z: number): V3 => [x, y, CASINO_DOOR.z + z];
const face = (a: V3, b: V3) => Math.atan2(b[0] - a[0], b[2] - a[2]);

/** One character: where they stand (keys over time) and what they do. */
interface Part { look: Look; at: V3; ry: number; walk?: [number, V3]; beats?: [number, { anim?: "idle" | "walk" | "phone" | "chat" | "sit"; emote?: EmoteId | null; say?: string }][] }
interface Spec {
  hour: Keys;
  shots: Shot[];
  /** Shots (by index) lit as The House's inside. */
  indoors: number[];
  parts: Part[];
  subs: [number, number, string, string][];
  cat?: { at: V3; ry: number; cross?: number };
  van?: { at: V3; ry: number };
  cues?: Cue[];
  credits?: [number, string[]];
}

function spec(id: SceneId, crew: { name: string; look: Look }[]): Spec {
  const L = SCENE_LEN[id];
  if (id === "ch2") {
    const t = tableAt("bj-2"), dz = t.z - 1.9;
    return {
      hour: [[0, 10.2]], indoors: [2],
      shots: [
        { at: 0, len: 4.6, name: "bay", ease: "linear", pos: [[-420, 120, 260], [-260, 105, 150]], look: [[160, 20, -120], [260, 15, -200]], fov: [52, 50] },
        { at: 4.6, len: 4.2, name: "the-house", pos: [h3(-9, 1.2, 40), h3(-5, 2.4, 30)], look: [h3(0, 9.5, 0), h3(0, 8, 0)], fov: [52, 46], sway: 0.04 },
        { at: 8.8, len: L - 8.8, name: "table-two", pos: [[t.x + 2.2, 1.75, t.z + 3.6], [t.x + 1.4, 1.6, t.z + 2.9]], look: [[t.x, 1.3, dz], [t.x, 1.35, dz]], fov: [44, 40] },
      ],
      parts: [],
      subs: [
        [0.6, 4.4, "NANA DOT", "You made it, dears! Fortune Bay. Where fortunes come to... well. You'll see."],
        [4.8, 8.6, "NANA DOT", "Come and find me at The House. Table two. I'm the one knitting."],
        [9.0, L - 3.2, "NANA DOT", "Bring mints. And customers. Mostly customers."],
      ],
      cues: [[0.05, () => S.vamp(5)], [4.6, S.whoosh]],
    };
  }
  if (id === "ch3") {
    const sal = door("sharkOffice-1"), ag = door(PLACES.find((q) => q.kind === "realestate")?.id ?? "sharkOffice-1");
    const salAt = sal.at(1.6, 0, 0), catAt = sal.at(1.4, 0.8, 0);
    return {
      hour: [[0, 18.4]], indoors: [],
      shots: [
        { at: 0, len: 4.2, name: "office", pos: [sal.at(11, -3, 2.2), sal.at(7.5, -2, 1.8)], look: [sal.at(0, 0, 2.2), sal.at(0, 0, 1.6)], fov: [50, 44], sway: 0.03 },
        { at: 4.2, len: 3.6, name: "sal-and-cat", pos: [sal.at(4.2, 1.2, 1.1), sal.at(3.9, 1.0, 1.05)], look: [sal.at(1.5, 0.4, 0.9), sal.at(1.4, 0.6, 0.7)], fov: [42, 38] },
        { at: 7.8, len: L - 7.8, name: "realty", pos: [ag.at(16, -6, 3), ag.at(12, -4, 2.6)], look: [ag.at(0, 0, 3), ag.at(0, 0, 3.2)], fov: [52, 48], sway: 0.03 },
      ],
      parts: [{ look: SAL, at: salAt, ry: sal.ry, beats: [[0, { anim: "phone" }], [5.2, { anim: "idle", emote: "facepalm" }], [6.8, { emote: "angry" }]] }],
      cat: { at: catAt, ry: sal.ry + 1.2, cross: 1 },
      subs: [
        [0.5, 4.0, "BIG SAL", "They paid? They PAID? Nobody pays! That's the whole business!"],
        [4.3, 7.6, "BIG SAL", "Yes, boss. No, boss. I know they're getting comfortable, boss."],
        [8.0, L - 3.2, "NANA DOT", "You need a real base, dears. Four walls, a door and a home lab."],
      ],
      cues: [[0.05, () => S.vamp(4)], [6.8, () => S.thump(0.2)]],
    };
  }
  if (id === "ch4") {
    const d = door("convenience-3"), chad = d.at(3.2, 0, 0), cam = d.at(13, -4, 1.7);
    return {
      hour: [[0, 13]], indoors: [],
      shots: [
        { at: 0, len: 4.4, name: "corner", pos: [cam, d.at(11, -3.4, 1.8)], look: [d.at(3, 0.5, 1.4)], fov: [50, 46], sway: 0.04 },
        { at: 4.4, len: 4.2, name: "chad", pos: [d.at(6, 0.8, 1.75), d.at(5.4, 0.6, 1.72)], look: [d.at(3.2, 0, 1.62)], fov: [36, 32] },
        { at: 8.6, len: L - 8.6, name: "team", pos: [d.at(8.5, 5, 2.4), d.at(9.5, 6, 3.2)], look: [d.at(3, 0, 1.2)], fov: [48, 50] },
      ],
      parts: [
        { look: CHAD, at: chad, ry: d.ry, beats: [[0, { anim: "idle", emote: "flex" }], [4.5, { emote: "point" }], [6.6, { emote: "thumbsUp" }], [8.7, { emote: "dance2" }]] },
        ...[-1, 1, 2].map((k, i): Part => ({ look: COACH(i), at: d.at(2.4 - (i === 2 ? 1 : 0), k * 2.2, 0), ry: d.ry, beats: [[0, { anim: "idle", emote: (["clap", "cheer", "flex"] as const)[i] }], [8.7 + i * 0.15, { emote: (["dance1", "dance3", "airGuitar"] as const)[i], say: i === 1 ? "OPPORTUNITY!" : undefined }]] })),
      ],
      van: { at: d.at(8, 6, 0), ry: d.ry + Math.PI / 2 },
      subs: [
        [0.5, 4.2, "CHAD MOMENTUM", "Hey, losers! Team Momentum runs this town now!"],
        [4.5, 8.4, "CHAD MOMENTUM", "Mindset Fizz. It's not a potion. It's an OPPORTUNITY."],
        [8.7, L - 3.2, "TEAM MOMENTUM", "RISE AND GRIND! GRIND AND RISE!"],
      ],
      cues: [[0.05, () => S.vamp(6)], [4.4, S.whoosh], [8.6, S.stab]],
    };
  }
  if (id === "ch5") {
    const hl = tableAt("hl-bj"), cz = CAT_STOOL;
    return {
      hour: [[0, 23.3]], indoors: [1, 2],
      shots: [
        { at: 0, len: 4.0, name: "night", pos: [h3(6, 1.0, 34), h3(3, 1.8, 26)], look: [h3(0, 10, 0), h3(0, 9, 0)], fov: [54, 48], sway: 0.03 },
        { at: 4.0, len: 4.2, name: "velours", pos: [[hl.x + 2.2, 1.7, hl.z + 3.2], [hl.x + 1.6, 1.62, hl.z + 2.6]], look: [[hl.x, 1.45, hl.z - 1.9]], fov: [40, 36] },
        { at: 8.2, len: L - 8.2, name: "the-owner", ease: "out", pos: [[cz.x + 2.6, 1.6, cz.z + 2.4], [cz.x + 1.25, 1.35, cz.z + 1.05]], look: [[cz.x, 1.15, cz.z], [cz.x, 1.2, cz.z]], fov: [44, 34] },
      ],
      parts: [],
      subs: [
        [0.5, 3.9, "NANA DOT", "Dears. Tonight we rob the Owner."],
        [4.2, 8.0, "MONSIEUR VELOURS", "They are coming, Monsieur. Shall I deal them in?"],
        [8.6, 10.4, "???", "Mrrrp."],
        [10.4, L - 1.4, "NANA DOT", "Chapter five. Wear something nice."],
      ],
      cues: [[0.05, () => S.vamp(8)], [8.2, () => S.swell(1.2)], [8.7, () => S.thump(0.15)]],
    };
  }
  // the finale: the Owner, then credits over a dawn flyover
  const cz = CAT_STOOL, row = crew.slice(0, 4);
  const ring = (i: number, n: number): V3 => { const a = -0.9 + (1.8 * (i + 0.5)) / Math.max(1, n); return [cz.x + 2.6 * Math.sin(a + 0.9), 0, cz.z + 2.6 * Math.cos(a + 0.9)]; };
  return {
    hour: [[0, 23.5], [11.4, 23.5], [11.45, 6.3, "hold"], [L, 7.2, "linear"]], indoors: [0, 1, 2],
    shots: [
      { at: 0, len: 4.2, name: "crew-meets-owner", pos: [[cz.x + 4.6, 2.2, cz.z + 4.2], [cz.x + 3.8, 1.9, cz.z + 3.4]], look: [[cz.x, 1.1, cz.z]], fov: [50, 46] },
      { at: 4.2, len: 3.8, name: "velours", pos: [[cz.x + 1.6, 1.5, cz.z - 1.4], [cz.x + 1.4, 1.5, cz.z - 1.2]], look: [[cz.x - 0.6, 1.5, cz.z - 1.2]], fov: [40, 38] },
      { at: 8.0, len: 3.4, name: "whiskers", pos: [[cz.x + 1.0, 1.3, cz.z + 0.9], [cz.x + 0.8, 1.25, cz.z + 0.7]], look: [[cz.x, 1.15, cz.z]], fov: [36, 32] },
      { at: 11.4, len: L - 11.4, name: "credits", ease: "linear", pos: [[-520, 150, 330], [-250, 125, 150], [-40, 110, 10]], look: [[-120, 30, 40], [80, 20, -20], [220, 10, -60]], fov: [55, 52] },
    ],
    parts: [
      { look: VELOURS, at: [cz.x - 0.6, 0, cz.z - 1.2], ry: face([cz.x - 0.6, 0, cz.z - 1.2], [cz.x + 2, 0, cz.z + 2]), beats: [[0, { anim: "idle" }], [4.4, { emote: "bow" }]] },
      { look: SAL, at: [cz.x - 1.8, 0, cz.z + 0.4], ry: face([cz.x - 1.8, 0, cz.z + 0.4], [cz.x + 2, 0, cz.z + 2]), beats: [[0, { anim: "idle", emote: "shrug" }], [8.4, { emote: "wave" }]] },
      { look: NANA_LOOK, at: [cz.x + 0.4, 0, cz.z + 2.6], ry: face([cz.x + 0.4, 0, cz.z + 2.6], [cz.x, 0, cz.z]), beats: [[0, { anim: "idle", emote: "clap" }]] },
      ...row.map((c, i): Part => { const p = ring(i, row.length); return { look: c.look, at: p, ry: face(p, [cz.x, 0, cz.z]), beats: [[0, { anim: "idle", emote: (["point", "facepalm", "laugh", "cheer"] as const)[i] }], [7.6, { emote: "cheer" }]] }; }),
    ],
    cat: { at: [cz.x, 1.02, cz.z], ry: 0.8 },
    subs: [
      [0.4, 4.1, "MONSIEUR VELOURS", "Mr. Whiskers will see you now. Do not touch the tail."],
      [4.3, 8.0, "MONSIEUR VELOURS", "Mr. Whiskers says: well played. The House... respects you."],
      [8.1, 11.2, "MONSIEUR VELOURS", "Also, you are banned from the buffet. For life."],
    ],
    cues: [[0.05, () => S.vamp(10)], [8.1, () => S.thump(0.15)], [11.4, S.stab]],
    credits: [11.8, ["HOUSE MONEY", `Starring ${crew.map((c) => c.name).join(", ") || "you"}`, "Mr. Whiskers as THE OWNER", "Big Sal as himself", "Nana Dot (retiring, for a week)", "Thanks for playing", "FREE PLAY: the city is yours"]],
  };
}

export interface SceneDeps {
  scene: Scene;
  quality: "low" | "high";
  uiRoot: HTMLElement;
  crew: { name: string; look: Look }[];
  /** Hold-to-skip reached: vote. */
  onVote(): void;
  /** [votes, needed] right now. */
  votes(): [number, number];
}

export function createStoryScene(id: SceneId, d: SceneDeps) {
  const L = SCENE_LEN[id], sp = spec(id, d.crew), ch = CHAPTERS.findIndex((c) => c.scene === id) + 1;
  const actors = sp.parts.map((p) => {
    const av: Avatar = createAvatar(p.look, d.quality);
    av.root.position.set(p.at[0], groundY(p.at[0], p.at[2]), p.at[2]);
    av.root.rotation.y = p.ry;
    d.scene.add(av.root);
    return { av, beats: p.beats ?? [], next: 0 };
  });
  let cat: Cat | null = null;
  if (sp.cat) {
    cat = createCat();
    cat.root.position.set(sp.cat.at[0], sp.cat.at[1] + groundY(sp.cat.at[0], sp.cat.at[2]), sp.cat.at[2]);
    cat.root.rotation.y = sp.cat.ry;
    d.scene.add(cat.root);
  }
  let van: CarMesh | null = null;
  if (sp.van) {
    van = createCarMesh("van", "#2fa79b", d.quality);
    van.root.position.set(sp.van.at[0], groundY(sp.van.at[0], sp.van.at[2]), sp.van.at[2]);
    van.root.rotation.y = sp.van.ry;
    d.scene.add(van.root);
  }
  const voices = sp.subs.filter((s) => s[2] !== "???").map((s): Cue => [s[0], () => S.mumble(s[3])]);
  const player = createPlayer(L + 1, [...(sp.cues ?? []), ...voices]); // the host ends it; +1 s so a late state message isn't cut short

  // ---- overlay (film.css): bars, subtitles, the chapter card, credits, the skip vote
  const el = document.createElement("div");
  el.className = "hm-film hm-scene";
  el.innerHTML = `<div class="hmf-bar"></div><div class="hmf-bar hmf-bar-b"></div><div class="hmf-sub"><b></b><span></span></div>
    <div class="hmf-chapter"><small></small><h2></h2></div><div class="hmf-credits"></div><div class="hmf-fade"></div>
    <button type="button" class="hmf-skip on"><i></i><span>Hold <kbd>Space</kbd> to vote skip</span></button>`;
  d.uiRoot.append(el);
  const q = <E extends HTMLElement>(s: string) => el.querySelector<E>(s)!;
  const sub = q(".hmf-sub"), card = q(".hmf-chapter"), fade = q(".hmf-fade"), skip = q(".hmf-skip"), skipText = skip.querySelector("span")!, credits = q(".hmf-credits");
  if (ch > 0) { card.firstElementChild!.textContent = `Chapter ${ch}`; card.lastElementChild!.textContent = CHAPTERS[ch - 1].title; }
  else card.lastElementChild!.textContent = "The End?";
  if (sp.credits) for (const line of sp.credits[1]) { const p = document.createElement("p"); p.textContent = line; credits.append(p); }
  let hold = 0, voted = false, pointer = false, lastSub = "", lastVotes = "";
  skip.addEventListener("pointerdown", () => (pointer = true));
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) skip.addEventListener(ev, () => (pointer = false));
  const FADE: Keys = [[0, 1], [0.6, 0, "out"], [L - 0.7, 0], [L, 1, "in"]];
  const BARS: Keys = [[0, 12], [L - 3.4, 12], [L - 2.6, 0]];

  const frame = { focus: { x: 0, z: 0, indoors: false, warm: false }, hour: 12 as number | null, split: 0, realVisible: false, covered: false };
  let lastShot = -1;
  return {
    len: L,
    player,
    shots: sp.shots,
    frame,
    /** Start late (a crewmate's scene began before this client got the message). */
    seek(t: number) { player.seek(Math.max(0, Math.min(L, t))); },
    update(dt: number, skipDown: boolean, camera: PerspectiveCamera) {
      hold = skipDown || pointer ? hold + dt / SKIP_HOLD : 0;
      if (hold >= 1 && !voted) { voted = true; d.onVote(); }
      const state = player.update(dt, false), t = Math.min(player.t, L);
      const c = camAt(sp.shots, t);
      camera.position.set(c.pos[0], c.pos[1], c.pos[2]);
      camera.lookAt(c.look[0], c.look[1], c.look[2]);
      if (Math.abs(camera.fov - c.fov) > 0.01) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
      for (const a of actors) {
        while (a.next < a.beats.length && a.beats[a.next][0] <= t) {
          const b = a.beats[a.next++][1];
          if (b.anim) a.av.setAnim(b.anim);
          if (b.emote !== undefined) b.emote ? a.av.playEmote(b.emote) : a.av.stopEmote();
          if (b.say) a.av.say(b.say);
        }
        a.av.update(dt, 0);
      }
      cat?.update(t, sp.cat?.cross ?? 0);
      // the world: stream round the camera's subject, light The House inside for its shots, the hour
      const f = frame.focus;
      f.indoors = sp.indoors.includes(c.shot);
      f.x = c.look[0]; f.z = c.look[2];
      f.warm = c.shot !== lastShot;
      lastShot = c.shot;
      frame.hour = track(sp.hour, t) % 24;
      // overlay
      fade.style.opacity = track(FADE, t).toFixed(3);
      const bars = track(BARS, t).toFixed(2) + "vh";
      for (const b of el.querySelectorAll<HTMLElement>(".hmf-bar")) if (b.style.height !== bars) b.style.height = bars;
      const s = sp.subs.find((x) => t >= x[0] && t < x[1]), key = s ? s[3] : "";
      if (key !== lastSub) {
        lastSub = key;
        sub.classList.toggle("on", !!s);
        if (s) { sub.firstElementChild!.textContent = s[2]; sub.lastElementChild!.textContent = s[3]; }
      }
      card.classList.toggle("on", !sp.credits && t > L - 3.0 && t < L - 0.5);
      if (sp.credits) { credits.classList.toggle("on", t > sp.credits[0]); credits.style.setProperty("--k", Math.max(0, (t - sp.credits[0]) / (L - sp.credits[0])).toFixed(4)); }
      const [v, n] = d.votes(), vt = voted ? `Voted to skip (${v}/${n})` : v ? `Hold Space to vote skip (${v}/${n})` : "Hold Space to vote skip";
      if (vt !== lastVotes) { lastVotes = vt; skipText.innerHTML = vt.replace("Space", "<kbd>Space</kbd>"); }
      skip.style.setProperty("--p", (voted ? 1 : Math.min(1, hold)).toFixed(3));
      frame.realVisible = false;
      return t >= L ? "done" : state;
    },
    who: () => actors.map((a) => a.av.root.position.toArray()),
    dispose() {
      el.classList.add("hmf-out");
      setTimeout(() => el.remove(), 450);
      for (const a of actors) { a.av.root.removeFromParent(); a.av.dispose(); }
      cat?.dispose();
      van?.root.removeFromParent();
    },
  };
}
export type StoryScene = ReturnType<typeof createStoryScene>;
