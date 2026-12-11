// "Lost it all", the opening film (ticket C1, Jack's pick). Cold open at The House at midnight: the crew, dressed up,
// put everything on red; the ball finds zero. Big Sal's goons throw them into the Lucky Rover, Sal's limo tows it out
// along Dustbowl Hwy and dumps it in the desert. Dawn: the phone buzzes, Sal explains the debt (split screen), "the
// city's that way", the camera cranes up and over Fortune Bay, HOUSE MONEY, and it settles behind you: control.
// Everything visual is a function of the playhead (timeline.ts); the crew are the real players' looks (you star).
import { BoxGeometry, Mesh, PerspectiveCamera, type Material, type MeshBasicMaterial, type Scene, type Sprite } from "three";
import type { Anim, EmoteId, Look } from "../../shared/protocol";
import { toWorld } from "../../shared/rv";
import { HIGHWAY_LINES, groundY } from "../../shared/terrain";
import { CASINO_DOOR, RV_SPOT } from "../../shared/town";
import { crowdCheer, crowdGroan } from "../audio/music";
import { playSample } from "../audio/samples";
import { createAvatar, type Avatar, type HeldItem } from "../avatar/avatar";
import { createPuffs } from "../npc/net/puffs";
import { createCarMesh, type CarMesh } from "../vehicles/models";
import { createRvMesh } from "../vehicles/rv-mesh";
import { toon } from "../world/materials";
import { BOOTH, SET, TABLE_Y, WHEEL, ZERO_ANGLE, createCasinoSet } from "./set";
import * as S from "./score";
import { camAt, createPlayer, rollSpeed, track, type Cue, type EaseName, type Keys, type Shot, type V3 } from "./timeline";
import "./film.css";

// ------------------------------------------------------------------ the beat sheet (seconds)
export const T = {
  card: 0, ext: 2.4, wide: 5.6, bet: 8.8, ooh: 11.0, flick: 12.2, slow: 13.6, faces: 15.4, sal1: 16.6, drop: 17.4, zero: 18.6,
  house: 20.0, gasp: 21.4, salIn: 23.6, out: 27.4, slam: 32.2, tow: 34.0, dump: 38.0, dawn: 42.4, groggy: 46.0, call: 48.4,
  way: 61.0, crane: 62.6, fly: 65.6, home: 70.0, end: 73.2,
};
const LAND = 18.35; // the ball drops into zero

// ------------------------------------------------------------------ places
const s3 = (x: number, y: number, z: number): V3 => [SET.x + x, y, SET.z + z];
/** The casino's front: x across the facade, z out from the door towards the street. */
const h3 = (x: number, y: number, z: number): V3 => [x, y, CASINO_DOOR.z + z];
/** Around the Rover at the camp, in its own frame (door side -x, nose +z points at the city and the sunrise). */
const c3 = (lx: number, y: number, lz: number): V3 => { const w = toWorld(RV_SPOT, lx, lz); return [w.x, y + groundY(w.x, w.z), w.z]; };
const CALL_CAM = c3(-6.3, 1.45, 0.9);
const HOUSE_RV = { x: 4, z: CASINO_DOOR.z + 12.5, ry: -Math.PI / 2 }; // parked at the kerb, door towards the casino
const DOOR_AT_HOUSE = toWorld(HOUSE_RV, -1.3, 1.35);

/** Dustbowl Hwy by distance from the city end (index 0). */
const HWY = (() => {
  const l = HIGHWAY_LINES.find((h) => h.name === "Dustbowl Hwy") ?? HIGHWAY_LINES[0];
  const at = [0];
  for (let i = 1; i < l.x.length; i++) at.push(at[i - 1] + Math.hypot(l.x[i] - l.x[i - 1], l.z[i] - l.z[i - 1]));
  const len = at[at.length - 1];
  const pose = (s: number) => {
    s = Math.max(0, Math.min(len - 0.01, s));
    let i = 0;
    while (at[i + 1] < s) i++;
    const f = (s - at[i]) / (at[i + 1] - at[i]), x = l.x[i] + (l.x[i + 1] - l.x[i]) * f, z = l.z[i] + (l.z[i + 1] - l.z[i]) * f;
    return { x, z, ry: Math.atan2(l.x[i + 1] - l.x[i], l.z[i + 1] - l.z[i]) };
  };
  return { len, pose };
})();
const TOW_S0 = 130, TOW_V = 24, TOW_GAP = 9.5;

// ------------------------------------------------------------------ the cast
export const SAL: Look = {
  color: "#f1b98a", hat: "none", outfit: "suit", accessory: "none", body: "round", eyes: "sleepy", mouth: "smirk", hair: "quiff",
  top: "suit", bottom: "suit", shoes: "dress", glasses: "shades", colors: { skin: "#f1b98a", top: "#6b3fa0", bottom: "#6b3fa0", hair: "#1d1a22" },
} as Look;
const GOON = (i: number): Look => ({
  color: ["#c98a5e", "#8d5a3b", "#ffd8b8", "#f1b98a"][i % 4], hat: "none", outfit: "suit", accessory: "none", body: "tall", eyes: "angry", mouth: "flat",
  hair: i % 2 ? "bald" : "buzz", top: "suit", bottom: "suit", shoes: "dress", glasses: "shades",
  colors: { skin: ["#c98a5e", "#8d5a3b", "#ffd8b8", "#f1b98a"][i % 4], top: "#22202a", bottom: "#22202a", hair: "#1d1a22" },
} as Look);
const CROUPIER: Look = {
  color: "#ffd8b8", hat: "visor", outfit: "suit", accessory: "none", body: "bean", eyes: "dot", mouth: "flat", hair: "bob",
  top: "shirt", bottom: "suit", shoes: "dress", glasses: "none", colors: { skin: "#ffd8b8", top: "#f4f4f4", bottom: "#15121a", hair: "#3b2418" },
} as Look;
const CROWD: Partial<Look>[] = [
  { body: "round", hair: "afro", top: "shirt", glasses: "round", colors: { skin: "#8d5a3b", top: "#ffd23f", bottom: "#26346b", hair: "#1d1a22" } },
  { body: "bean", hair: "ponytail", hat: "party", top: "tank", colors: { skin: "#ffd8b8", top: "#ff6b8b", bottom: "#3a3742", hair: "#f2d27a" } },
  { body: "tall", hair: "messy", top: "hoodie", glasses: "visor", colors: { skin: "#c98a5e", top: "#2fa79b", bottom: "#4a6a9a", hair: "#6b3b22" } },
  { body: "round", hair: "bald", hat: "cowboy", top: "puffer", colors: { skin: "#f1b98a", top: "#e0772b", bottom: "#3a3742", hair: "#e8e2d0" } },
  { body: "bean", hair: "bob", top: "suit", colors: { skin: "#f1b98a", top: "#d7263d", bottom: "#d7263d", hair: "#c9762e" } },
  { body: "tall", hair: "mohawk", top: "tee", glasses: "shades", colors: { skin: "#8d5a3b", top: "#8fe0c0", bottom: "#3a3742", hair: "#ff6fb0" } },
];
/** The crew in their Saturday best: a suit in their own colour, dress shoes, everything else theirs. */
const dressUp = (l: Look): Look => ({ ...l, top: "suit", bottom: "suit", shoes: "dress", colors: { ...l.colors, bottom: "#1d1a22" } } as Look);

/** What an actor does from a moment on. One-shots (emote, flop, say) fire once as the playhead passes. */
interface Beat { at: number; anim?: Anim; emote?: EmoteId | null; held?: HeldItem | null; carry?: boolean; carried?: boolean; say?: string; show?: boolean; flop?: true; throwIt?: true }
type Row = [number, number, number, number, number, EaseName?]; // t, x, y, z, ry, ease into it
interface Actor { av: Avatar; rows: Row[]; beats: Beat[]; k?: { x: Keys; y: Keys; z: Keys; r: Keys }; next: number; px: number; pz: number }

export interface FilmDeps {
  scene: Scene;
  quality: "low" | "high";
  uiRoot: HTMLElement;
  /** Everyone present at the run start, you first (you're the star). */
  crew: { name: string; look: Look }[];
  debt: number;
}
export interface FilmFrame {
  /** Where the world should stream, and whether to light it as the casino's inside. */
  focus: { x: number; z: number; indoors: boolean; warm: boolean };
  /** The hour to draw, or null for the room clock. */
  hour: number | null;
  /** 0..1: how far the right-hand split (Big Sal on the phone) has slid in. */
  split: number;
  /** The players, the real Rover and their name plates show again (the last shot lands on them). */
  realVisible: boolean;
  /** A full-screen opaque card (the black under "FORTUNE BAY") hides the 3D view: no need to draw it. */
  covered?: boolean;
}

export function createFilm(d: FilmDeps) {
  const { scene, quality } = d;
  const crew = d.crew.slice(0, 4);
  const n = crew.length;
  const set = createCasinoSet();
  scene.add(set.root);
  const actors: Actor[] = [];
  const cast = (look: Look, rows: Row[], beats: Beat[]) => {
    const av = createAvatar(look, quality);
    scene.add(av.root);
    const a: Actor = { av, rows, beats, next: 0, px: 0, pz: 0 };
    actors.push(a);
    return a;
  };
  /** A path row; jump() teleports between scenes (two rows a hair apart). */
  const at = (t: number, p: V3, ry: number, e: EaseName = "inOut"): Row => [t, p[0], p[1], p[2], ry, e];
  const jump = (t: number, p: V3, ry: number): Row[] => [[t, p[0], p[1], p[2], ry, "hold"]];
  const face = (from: V3, to: V3) => Math.atan2(to[0] - from[0], to[2] - from[2]);

  // ---- the Rover, Sal's limo and the tow bar between them
  const rover = createRvMesh();
  scene.add(rover.root);
  const limo: CarMesh = createCarMesh("limo", "#1d1a22", quality);
  scene.add(limo.root);
  const barMat = toon(0x2a2a30);
  const bar = new Mesh(new BoxGeometry(0.12, 0.12, 1), barMat);
  scene.add(bar);
  // Sal's driver: a goon in shades at the limo's wheel (seat 0, sunk under the roof the way the game seats riders)
  const driver = createAvatar(GOON(2), quality);
  driver.setAnim("drive");
  driver.root.position.set(limo.seats[0].x, -0.18, limo.seats[0].z);
  // dust where the crew land at dawn: the NPC puffs, tinted sand (createPuffs adds its mesh to the scene last)
  const dust = createPuffs(scene), dustMesh = scene.children[scene.children.length - 1] as Mesh;
  (dustMesh.material as MeshBasicMaterial).color.set(0xf0d2a8);
  let seeThrough: Material | undefined; // the film limo's own glass (the shared one stays as it is)
  const roll = { rover: { x: HOUSE_RV.x, z: HOUSE_RV.z }, limo: { x: 0, z: 0 } };

  // ---- who stands where. Crew i at the table (set), carried out by goon i (house), thrown out at dawn (camp).
  const seat = (i: number): V3 => s3([-0.55, 0.35, 1.2, 2.0][i], 0, 1.32);
  const camp = (i: number): V3 => c3([-3.3, -4.3, -3.0, -4.6][i], 0, [-0.8, -1.9, -2.7, -0.1][i]); // clear of the camp chairs and fire
  const tossAt = (i: number) => T.out + 2.4 + i * 0.45; // wound up from 0.35 s before, lands 0.62 s after
  const dawnOut = (i: number) => T.dawn + 1.5 + i * 0.4; // flung out of the door at dawn, lands 0.45 s after, bounces
  const goonWalk = (i: number) => ({ from: h3(-1.2 + i * 0.8, 0, 0.6), to: h3(DOOR_AT_HOUSE.x - 2.2 + i * 0.7, 0, DOOR_AT_HOUSE.z - CASINO_DOOR.z - 1.6 - (i % 2) * 0.6) });
  const goonRows = (i: number): Row[] => {
    const { from, to } = goonWalk(i), back = i < 2;
    // goons 2-3 (bigger crews) wait under the sign, then flank Sal from behind, clear of shot 13's lens
    const booth = back ? s3(-5.6 + i * 3.4, 0, -3.9 - i * 0.7) : s3(-1.0 + (i - 2) * 0.7, 0, -5.8);
    const stand = back ? s3(-3.5 + i * 0.6, 0, -1.6 - i * 0.7) : s3(-2.3 + (i - 2) * 0.3, 0, -3.4 - (i - 2) * 0.5);
    return [
      at(0, booth, face(booth, s3(0, 0, 0))), at(T.salIn + 0.8, booth, face(booth, s3(0, 0, 0))), at(T.salIn + 2.6, stand, face(stand, seat(0))),
      ...jump(T.out - 0.01, from, face(from, to)), at(T.out + 2.0, to, face(from, to), "linear"),
      at(tossAt(i) + 0.6, to, face(from, to)), at(T.slam + 1.5, h3(to[0] - 3, 0, to[2] - CASINO_DOOR.z - 4), Math.PI),
    ];
  };

  // ---------------------------------------------------------- crew
  crew.forEach((c, i) => {
    const me = i === 0, p = seat(i), ry = Math.PI, g = goonWalk(i), lift = 1.85;
    const door = DOOR_AT_HOUSE, land: V3 = [door.x, 0.9, door.z], dl = Math.hypot(land[0] - g.to[0], land[2] - g.to[2]) || 1;
    const back: V3 = [g.to[0] - ((land[0] - g.to[0]) / dl) * 0.4, lift + 0.25, g.to[2] - ((land[2] - g.to[2]) / dl) * 0.4];
    const dawnDoor = c3(-1.4, 0.7, 1.35), spot = camp(i), out = dawnOut(i), lie = Math.PI / 2 + i * 0.9;
    cast(dressUp(c.look), [
      at(0, p, ry), at(T.bet + 0.4, p, ry), at(T.bet + 0.9, [p[0], 0, p[2] - 0.12], ry, "snap"), at(T.gasp, [p[0], 0, p[2] - 0.12], ry),
      at(T.gasp + 0.5, [p[0] + (me ? 0 : 0.15), 0, p[2] + 0.3], ry + (me ? 0 : 0.3)),
      // carried overhead by goon i (same path, lifted), then thrown through the Rover's door
      ...jump(T.out - 0.01, [g.from[0], lift, g.from[2]], face(g.from, g.to) + Math.PI / 2), at(T.out + 2.0, [g.to[0], lift, g.to[2]], face(g.from, g.to) + Math.PI / 2, "linear"),
      at(tossAt(i) - 0.35, [g.to[0], lift, g.to[2]], face(g.to, land)), at(tossAt(i), back, face(g.to, land) - 0.5), // the wind-up
      at(tossAt(i) + 0.3, [(g.to[0] + land[0]) / 2, 3.2, (g.to[2] + land[2]) / 2], face(g.to, land) + 2, "out"),
      at(tossAt(i) + 0.62, land, face(g.to, land) + 4, "in"),
      // dawn: flung out of the door onto the sand, then up and into the line-up
      ...jump(out - 0.01, dawnDoor, -Math.PI / 2), at(out + 0.2, [(dawnDoor[0] + spot[0]) / 2, dawnDoor[1] + 0.9, (dawnDoor[2] + spot[2]) / 2], -Math.PI / 2 + 1.5, "out"),
      at(out + 0.45, spot, lie, "in"), at(out + 0.62, [spot[0], spot[1] + 0.3, spot[2]], lie + 0.25, "out"), at(out + 0.8, spot, lie, "in"), // splat, bounce
      at(T.groggy + 1.4, spot, lie), at(T.groggy + 1.8, spot, me ? face(spot, CALL_CAM) : lie),
      at(T.way - 0.3, spot, me ? face(spot, CALL_CAM) : lie), at(T.way + 0.25, spot, Math.PI / 2, "snap"), // everyone turns to the city
    ], [
      { at: 0, anim: "idle", emote: me ? "laugh" : (["clap", "dance2", "flex"] as const)[(i - 1) % 3] },
      { at: T.bet, emote: me ? "point" : null }, ...(me ? [{ at: T.bet + 1.2, emote: "thumbsUp" as const }] : [{ at: T.bet + 1.4, emote: (["cheer", "clap", "thumbsUp"] as const)[(i - 1) % 3] }]),
      { at: T.slow - 0.2, emote: "beg" }, // all beg, none bow to pray: shot 07 wants their faces
      { at: T.gasp, emote: (["cry", "facepalm", "angry", "beg"] as const)[i % 4], anim: "idle" },
      { at: T.out - 0.01, emote: null, carried: true }, { at: tossAt(i), say: ["NOOO", "MY SHOES", "AAAA", "NOT THE FACE"][i] }, { at: tossAt(i) + 0.66, show: false, carried: false },
      { at: out - 0.01, show: true, carried: true }, { at: out + 0.45, carried: false, emote: "layDown" },
      ...(me ? [{ at: T.groggy + 1.5, emote: null, anim: "phone" as Anim, held: "phone" as HeldItem }, { at: T.way - 0.2, anim: "idle" as Anim, held: null, emote: "point" as EmoteId }]
        : [{ at: T.call + 3.2 + i * 0.6, emote: null, anim: "idle" as Anim }, { at: T.call + 3.6 + i * 0.7, emote: (["yawn", "facepalm", "shrug"] as const)[(i - 1) % 3] },
          { at: T.call + 7.4 + i * 0.3, emote: (["cry", "shrug", "facepalm"] as const)[(i - 1) % 3] }, { at: T.way - 0.3, emote: null }, { at: T.way + 0.15 + i * 0.1, emote: "point" as EmoteId }]),
    ]);
  });

  // ---------------------------------------------------------- Big Sal, his boys, the croupier, the crowd
  const booth = s3(BOOTH.x - 0.06, 0, BOOTH.z - 0.08), salStand = s3(-2.55, 0, -2.25);
  cast(SAL, [
    at(0, booth, BOOTH.ry), at(T.salIn + 0.5, booth, BOOTH.ry), at(T.salIn + 2.4, salStand, face(salStand, seat(0)), "inOut"),
    ...jump(T.out - 0.01, h3(-0.8, 0, 1.4), Math.PI * 0.85), at(T.slam - 0.6, h3(-0.8, 0, 1.4), Math.PI * 0.85),
    at(T.slam + 0.2, h3(DOOR_AT_HOUSE.x - 1.1, 0, DOOR_AT_HOUSE.z - CASINO_DOOR.z - 1.3), face([0, 0, 0], [0.6, 0, 1])),
    at(T.slam + 0.7, h3(DOOR_AT_HOUSE.x - 1.1, 0, DOOR_AT_HOUSE.z - CASINO_DOOR.z - 1.3), -2.4, "snap"), // turns to us: "Sal loves you!"
    ...jump(T.call - 0.01, s3(BOOTH.x + 0.38 * Math.sin(BOOTH.ry), 0, BOOTH.z + 0.38 * Math.cos(BOOTH.ry)), BOOTH.ry),
  ], [
    { at: 0, anim: "sit" }, { at: T.sal1, emote: "thumbsUp" }, { at: T.salIn + 0.5, anim: "walk", emote: null }, { at: T.salIn + 2.4, anim: "idle", emote: "shrug" },
    { at: T.out - 0.2, emote: "point" }, // no bubble in the close-up: it went off the top of the frame (Q3 23); the subtitle says it
    { at: T.out, anim: "idle", emote: "laugh" }, { at: T.slam - 0.6, anim: "walk", emote: null }, { at: T.slam + 0.2, anim: "idle", emote: "wave" },
    { at: T.call, anim: "phone", held: "phone", emote: null }, { at: T.way - 1.6, emote: "point" },
  ]);
  for (let i = 0; i < Math.max(2, n); i++) {
    cast(GOON(i), goonRows(i), [
      { at: 0, anim: "idle" }, { at: T.salIn + 0.8, anim: "walk" }, { at: T.salIn + 2.6, anim: "idle", emote: "flex" },
      { at: T.out - 0.01, emote: null, anim: "walk", carry: i < n }, { at: T.out + 2.0, anim: "idle" }, { at: tossAt(i), carry: false, throwIt: true },
      { at: tossAt(i) + 0.8, emote: i % 2 ? "salute" : "flex" }, { at: T.slam + 0.3, emote: null, anim: "walk" }, { at: T.slam + 1.5, anim: "idle" },
    ]);
  }
  const crou = s3(WHEEL.x - 0.15, 0, -1.45);
  cast(CROUPIER, [at(0, crou, 0)], [
    { at: 0, anim: "idle" }, { at: T.flick + 0.15, throwIt: true }, { at: T.house + 0.2, emote: "shrug" }, { at: T.gasp + 0.6, emote: "bow" },
  ]);
  const crowdAt: [number, number, number][] = [[-1.05, 2.35, Math.PI], [0.8, 2.45, Math.PI], [1.85, 2.3, Math.PI + 0.3], [-3.0, -0.9, Math.PI / 2], [2.95, -0.3, -Math.PI / 2], [2.5, -1.35, -1.07]];
  CROWD.forEach((c, i) => {
    const [x, z, ry] = crowdAt[i];
    cast({ ...CROUPIER, ...c, hat: c.hat ?? "none", glasses: c.glasses ?? "none", eyes: (["wide", "shiny", "dot", "star", "wide", "shiny"] as const)[i], mouth: "open", shoes: "sneakers", bottom: "jeans" } as Look, [at(0, s3(x, 0, z), ry)], [
      { at: 0, anim: "idle", emote: i % 3 === 0 ? "clap" : null }, { at: T.ooh + i * 0.08, say: i % 2 ? "OOOH" : "ALL IN?!", emote: i % 2 ? "point" : null },
      { at: T.slow - 0.2, emote: null }, { at: T.zero + 0.9 + i * 0.1, say: ["ZERO?!", "oof", "YIKES", "NOOO", "ha!", "my eyes"][i] },
      { at: T.gasp, emote: i % 2 ? "laugh" : (i === 2 ? "facepalm" : "clap") },
    ]);
  });

  // ---------------------------------------------------------- the ball: one spin, slowed down for the drama
  const SPEED: Keys = [[T.slow - 0.3, 1], [T.slow + 0.15, 0.3], [T.drop + 0.2, 0.3], [LAND, 0.55], [T.zero, 1]];
  const SPIN0 = T.flick + 0.25, DT = 1 / 120;
  // spin time: film time run through the slow-mo track (integrated in fixed steps, so it's the same on every client)
  const integrate = (t: number) => { let s = 0; for (let x = SPIN0; x < t; x += DT) s += track(SPEED, x) * DT; return s; };
  const TAU_Z = integrate(T.zero);
  const tau = (t: number) => (t >= T.zero ? TAU_Z + t - T.zero : integrate(t));
  const DUR = integrate(LAND), STOP = DUR + 1.4;
  const wheelAngle = (t: number) => {
    if (t < SPIN0) return 0.5 * t;
    const u = Math.min(tau(t), STOP);
    return 0.5 * SPIN0 + 2.6 * (u - (u * u) / (2 * STOP)); // flicked fast, easing to a stop just after the ball lands
  };
  const ballPose = (t: number) => {
    const w = wheelAngle(t);
    if (t < SPIN0) return { a: w + ZERO_ANGLE + 2.2, r: WHEEL.pocket, y: 0.017 };
    const u = tau(t), rem = Math.max(0, DUR - u), drop = 0.6, settle = Math.max(0, u - DUR);
    // races the wheel, then the wheel catches it; once it drops in it rocks in the pocket and stills
    const a = w + ZERO_ANGLE + 1.5 * rem * rem + 0.12 * Math.exp(-settle * 3) * Math.sin(settle * 16);
    const r = rem > drop ? WHEEL.rim : WHEEL.pocket + (WHEEL.rim - WHEEL.pocket) * (rem / drop) ** 1.5;
    const y = rem > drop ? 0.032 : 0.017 + Math.abs(Math.sin(rem * 15)) * 0.04 * (rem / drop);
    return { a, r, y };
  };
  const ballXYZ = (t: number): V3 => { const b = ballPose(t); return s3(WHEEL.x + Math.cos(b.a) * b.r, WHEEL.y + b.y, WHEEL.z - Math.sin(b.a) * b.r); };
  /** A point over pocket 0 on the turning wheel (wheel angle w): r out from the hub, h over the wheel. */
  const pocket = (w: number, r: number, h: number): V3 => { const a = w + ZERO_ANGLE; return s3(WHEEL.x + Math.cos(a) * r, WHEEL.y + h, WHEEL.z - Math.sin(a) * r); };
  // the crew's row at the table, so a shot can frame every face whatever the crew size
  const rowX = crew.map((_, i) => seat(i)[0] - SET.x), rowMid = (Math.min(...rowX) + Math.max(...rowX)) / 2;
  const rowD = Math.max(2, ((Math.max(...rowX) - Math.min(...rowX)) / 2 + 0.7) / 0.53);

  // ---------------------------------------------------------- the convoy
  const dumpA = HWY.pose(HWY.len - 45), dumpB = HWY.pose(HWY.len), limoEnd = toWorld(RV_SPOT, 0, -TOW_GAP), limoGone = toWorld(RV_SPOT, 0, -90);
  const dumpX: Keys = [[T.dump, dumpA.x], [T.dump + 1.2, dumpB.x, "linear"], [T.dump + 2.7, RV_SPOT.x, "out"]];
  const dumpZ: Keys = [[T.dump, dumpA.z], [T.dump + 1.2, dumpB.z, "linear"], [T.dump + 2.7, RV_SPOT.z, "out"]];
  const roverAt = (t: number) => {
    if (t < T.tow) return { ...HOUSE_RV, door: t < T.slam + 0.3 ? 1 : 0 };
    if (t < T.dump) { const p = HWY.pose(TOW_S0 + TOW_V * (t - T.tow)); return { x: p.x, z: p.z, ry: p.ry + Math.PI, door: 0 }; }
    const x = track(dumpX, t), z = track(dumpZ, t), k = Math.min(1, (t - T.dump) / 2.7);
    const door = t < T.dawn + 1.2 ? 0 : t < T.dawn + 3.4 ? 1 : 0;
    return { x, z, ry: dumpA.ry + Math.PI + (RV_SPOT.ry - dumpA.ry - Math.PI) * k, door };
  };
  const limoAt = (t: number) => {
    if (t < T.tow) return null;
    if (t < T.dump) return HWY.pose(TOW_S0 + TOW_V * (t - T.tow) + TOW_GAP);
    const r = roverAt(t);
    if (t < T.dump + 3.2) return { x: r.x - Math.sin(r.ry) * TOW_GAP, z: r.z - Math.cos(r.ry) * TOW_GAP, ry: r.ry + Math.PI };
    const k = Math.min(1, (t - T.dump - 3.2) / 2.2) ** 2;
    return { x: limoEnd.x + (limoGone.x - limoEnd.x) * k, z: limoEnd.z + (limoGone.z - limoEnd.z) * k, ry: RV_SPOT.ry + Math.PI };
  };
  /** Along the tow: the Rover at film time t, or a point ahead of it (the limo is TOW_GAP ahead). */
  const towSample = (t: number, ahead = 0): V3 => { const p = HWY.pose(TOW_S0 + TOW_V * (t - T.tow) + ahead); return [p.x, groundY(p.x, p.z) + 1.4, p.z]; };
  const towCam = (() => { const p = HWY.pose(TOW_S0 + TOW_V * 2.2); return [p.x + Math.cos(p.ry) * 13, groundY(p.x, p.z) + 3.2, p.z - Math.sin(p.ry) * 13] as V3; })();

  // ---------------------------------------------------------- the shots
  // The first two start at x -10: from x -16 a street prop at h3(-16, _, 43.7) filled the foreground.
  const shots: Shot[] = [
    { at: T.card, len: T.ext, name: "card", pos: [h3(-10, 1.0, 46)], look: [h3(0, 9, 0)], fov: [50, 50] },
    { at: T.ext, len: T.wide - T.ext, name: "01-establishing", pos: [h3(-10, 1.0, 46), h3(-6, 2.6, 33)], look: [h3(0, 9.5, 0), h3(0, 8, 0)], fov: [52, 46], sway: 0.05 },
    { at: T.wide, len: T.bet - T.wide, name: "02-the-table", pos: [s3(5.6, 3.9, 5.3), s3(4.3, 3.3, 4.7)], look: [s3(-1.6, 1.4, -2.4), s3(-1.8, 1.3, -2.2)], fov: [50, 46], sway: 0.04 },
    { at: T.bet, len: T.ooh - T.bet, name: "03-all-in", pos: [s3(-0.25, 1.5, -1.95), s3(-0.35, 1.45, -1.7)], look: [s3(-0.55, 1.25, 1.3)], fov: [34, 31], sway: 0.03 },
    { at: T.ooh, len: T.flick - T.ooh, name: "04-ooh", pos: [s3(0.4, 1.45, 0.85), s3(0.65, 1.42, 0.75)], look: [s3(2.6, 1.62, -0.8), s3(2.7, 1.62, -0.85)], fov: [50, 48], sway: 0.03 }, // the crew's view: the far end gasps (wide enough for their bubbles)
    { at: T.flick, len: T.slow - T.flick, name: "05-no-more-bets", pos: [s3(-2.7, 1.45, 0.95), s3(-2.5, 1.4, 0.8)], look: [s3(-1.5, 1.15, -1.0), s3(-1.45, 1.05, -0.6)], fov: [42, 40], sway: 0.03 },
    { at: T.slow, len: T.faces - T.slow, name: "06-slow-ball", in: "whip", pos: [s3(WHEEL.x + 0.85, TABLE_Y + 0.5, 0.45), s3(WHEEL.x + 0.62, TABLE_Y + 0.4, 0.7)], look: [s3(WHEEL.x, TABLE_Y + 0.08, 0), s3(WHEEL.x - 0.05, TABLE_Y + 0.08, 0)], fov: [40, 34] },
    { at: T.faces, len: T.sal1 - T.faces, name: "07-sweat", pos: [s3(rowMid, 1.42, 1.2 - rowD), s3(rowMid, 1.38, 1.5 - rowD)], look: [s3(rowMid, 1.18, 1.2)], fov: [36, 33] }, // every face in the row
    { at: T.sal1, len: T.drop - T.sal1, name: "08-sal-watches", pos: [s3(-3.0, 1.2, -3.0), s3(-3.15, 1.15, -3.2)], look: [s3(-4.45, 0.95, -5.05)], fov: [40, 36] },
    { at: T.drop, len: T.zero - T.drop, name: "09-the-drop", pos: [s3(WHEEL.x + 0.1, TABLE_Y + 1.25, 0.32), s3(WHEEL.x + 0.02, TABLE_Y + 0.95, 0.14)], look: [s3(WHEEL.x, TABLE_Y, 0), s3(WHEEL.x, TABLE_Y, 0)], fov: [40, 40] },
    { at: T.zero, len: T.house - T.zero, name: "10-zero", pos: [pocket(0, 0.15, 0.27), pocket(0, 0.17, 0.23)], look: [pocket(0, 0.365, 0)], fov: [34, 30] }, // rides the wheel (update)
    { at: T.house, len: T.gasp - T.house, name: "11-house-wins", pos: [s3(-0.95, 1.55, 0.6), s3(-1.0, 1.5, 0.45)], look: [s3(-1.5, 1.25, -1.45)], fov: [36, 33] },
    { at: T.gasp, len: T.salIn - T.gasp, name: "12-vertigo", pos: [s3(-0.45, 1.45, -1.9), s3(-0.45, 1.45, -5.0)], look: [s3(-0.55, 1.3, 1.32)], fov: [62, 30], ease: "linear" },
    { at: T.salIn, len: T.out - T.salIn, name: "13-big-sal", pos: [s3(-2.4, 0.5, -0.8), s3(-2.5, 0.6, -1.05)], look: [s3(-3.9, 1.3, -4.4), s3(-2.6, 1.55, -2.3)], fov: [50, 46] },
    { at: T.out, len: T.slam - T.out, name: "14-thrown-out", pos: [h3(-2.6, 1.8, 8.6), h3(-2.0, 1.9, 9.3)], look: [h3(0.2, 1.7, 6.8), h3(2.0, 1.5, 10.6)], fov: [50, 46], sway: 0.04 }, // out past the neon arch, inside its legs: the left leg covered a third of the frame (Q4 R4)
    { at: T.slam, len: T.tow - T.slam, name: "15-sal-loves-you", pos: [h3(-1.5, 1.35, 6.5), h3(-1.2, 1.3, 7.0)], look: [h3(DOOR_AT_HOUSE.x - 0.8, 1.4, DOOR_AT_HOUSE.z - CASINO_DOOR.z - 1.0)], fov: [42, 40] },
    { at: T.tow, len: T.dump - T.tow, name: "16-towed", ease: "linear", pos: [towCam], look: [towSample(T.tow, 6), towSample(T.tow + 1.4, 6), towSample(T.tow + 2.8), towSample(T.dump - 0.01)], fov: [44, 44] },
    { at: T.dump, len: T.dawn - T.dump, name: "17-dumped", pos: [c3(-26, 2.8, -20), c3(-28, 3.4, -22)], look: [c3(0, 8, 8), c3(0, 10, 12)], fov: [54, 56] },
    { at: T.dawn, len: T.groggy - T.dawn, name: "18-dawn", pos: [c3(-7.6, 2.6, -5.6), c3(-7.0, 2.5, -4.8)], look: [c3(-2.6, 0.6, -0.4), c3(-2.8, 0.5, -0.6)], fov: [48, 46], sway: 0.04 }, // over the camp chairs, onto the sand
    { at: T.groggy, len: T.call - T.groggy, name: "19-groggy", pos: [c3(-4.5, 2.5, -1.7), c3(-4.4, 2.2, -1.5)], look: [c3(-3.3, 0.4, -0.8), c3(-3.3, 0.8, -0.8)], fov: [50, 48] },
    { at: T.call, len: T.way - T.call, name: "20-the-call", pos: [CALL_CAM, c3(-6.0, 1.45, 0.6)], look: [c3(-3.3, 1.3, -0.8), c3(-3.3, 1.3, -0.9)], fov: [44, 42], sway: 0.03 },
    { at: T.way, len: T.crane - T.way, name: "21-thats-the-way", pos: [c3(-6.4, 1.1, -7.6), c3(-6.0, 1.1, -7.0)], look: [c3(-3.2, 1.5, 6), c3(-2.8, 1.6, 8)], fov: [50, 48] },
    { at: T.crane, len: T.fly - T.crane, name: "22-crane-up", in: "whip", pos: [c3(-4.6, 1.8, -6.0), c3(-6, 22, -24), c3(-4, 55, -42)], look: [c3(-3.2, 1.5, 6), c3(0, 8, 120), c3(0, 20, 400)], fov: [48, 56], ease: "in" },
    { at: T.fly, len: T.home - T.fly, name: "23-house-money", pos: [[-520, 150, 330], [-250, 125, 150], [-40, 110, 10]], look: [[-120, 30, 40], [80, 20, -20], [220, 10, -60]], fov: [55, 52], ease: "linear" },
    { at: T.home, len: T.end - T.home, name: "24-control", in: "whip", pos: [c3(-14, 40, -40), c3(-6, 3, -4)], look: [c3(-2.6, 1.2, 0), c3(-2.6, 1.2, 0)], fov: [52, 52] },
  ];
  const home = shots[shots.length - 1], zero = shots.find((s) => s.name === "10-zero")!;

  // ---------------------------------------------------------- words on screen
  const name = (i: number) => (crew[i]?.name || "You").toUpperCase();
  const debt = `$${d.debt.toLocaleString("en-US")}`;
  const SUBS: [number, number, string, string][] = [
    [T.bet + 0.2, T.ooh - 0.1, name(0), "Everything we've got. On RED."],
    [T.flick + 0.2, T.slow, "CROUPIER", "No more bets."],
    [T.house + 0.15, T.gasp + 0.4, "CROUPIER", "Zero. The House wins."],
    [T.salIn + 0.6, T.salIn + 2.4, "BIG SAL", "Tough luck, kids. Guess who covered that bet?"],
    [T.salIn + 2.4, T.out - 0.1, "BIG SAL", "Boys? Show our friends out."],
    [T.slam + 0.75, T.tow + 0.8, "BIG SAL", "Sal loves you! Don't be strangers!"],
    [T.call + 0.5, T.call + 2.9, "BIG SAL", "Mornin', sunshine! Big Sal. Your favourite shark."],
    [T.call + 2.9, T.call + 5.3, "BIG SAL", "You bet MY money on red. It came up zero. Classic."],
    [T.call + 5.3, T.call + 7.9, "BIG SAL", `So now your crew owes me ${debt}. Plus interest. Mostly interest.`],
    [T.call + 7.9, T.call + 10.3, "BIG SAL", "Fortune Bay is that way. Go make Sal some money."],
    [T.call + 10.5, T.way + 0.8, "BIG SAL", "*click* ...They took the bait, boss."], // to the cat: the villain, set up
  ];
  const LOWER = [["BIG SAL", "Loan shark. Hugger. Owns this table."], ["MR. WHISKERS", "Sal's cat. Probably."]] as const;
  const CARDS: [number, number, string, string][] = [
    [0, T.ext - 0.15, "FORTUNE BAY", "The House · Saturday · 11:58 PM"],
    [T.dawn + 0.1, T.dawn + 1.9, "SIX HOURS LATER", "Dustbowl Desert · 6:02 AM"],
  ];
  const FADE: Keys = [[0, 1], [T.ext - 0.25, 1], [T.ext + 0.35, 0, "out"],
    [T.tow - 0.3, 0], [T.tow, 1, "in"], [T.tow + 0.06, 1], [T.tow + 0.45, 0, "out"],
    [T.dump - 0.3, 0], [T.dump, 1, "in"], [T.dump + 0.06, 1], [T.dump + 0.5, 0, "out"]];
  const FLASH: Keys = [[T.dawn - 0.05, 0], [T.dawn, 0.85, "linear"], [T.dawn + 0.6, 0, "out"],
    [T.fly - 0.08, 0], [T.fly, 1, "linear"], [T.fly + 0.1, 1], [T.fly + 0.7, 0, "out"],
    [T.home + 0.12, 0], [T.home + 0.18, 0.9, "linear"], [T.home + 0.55, 0, "out"]];
  const BARS: Keys = [[0, 12], [T.end - 1.6, 12], [T.end - 0.2, 0]];
  const SPLIT: Keys = [[T.call, 0], [T.call + 0.5, 1, "snap"], [T.way - 0.4, 1], [T.way, 0, "in"]];
  const HOUR: Keys = [[0, 23.2], [T.dump + 2.4, 23.5, "linear"], [T.dump + 4.3, 30.0], [T.fly, 30.3, "linear"], [T.fly + 0.01, 31.1, "linear"], [T.home, 31.4, "linear"]];

  // ---------------------------------------------------------- sound
  const lines = SUBS.filter((s) => s[2] === "BIG SAL");
  const cues: Cue[] = [
    [0.05, () => { S.murmur(T.slow - 0.3, 0.045); }],
    [T.ext, () => S.vamp(6)],
    [T.bet + 0.85, () => playSample("chip_stack")],
    [T.ooh, () => crowdCheer()],
    [T.flick + 0.2, () => { S.vampLevel(0.35, 0.15); S.chirp("No more bets."); S.whoosh(); S.rattle(1.3, 0.05); }],
    [T.slow - 0.05, () => { S.vampLevel(0, 0.4); S.whoosh(); S.swell(0.9); S.rattle(T.drop - T.slow, 0.2); }],
    ...[0.5, 1.5, 2.5, 3.5].map((k): Cue => [T.slow + k, S.heartbeat]),
    [T.drop + 0.3, S.clacks], [LAND, () => playSample("wheel_tick")],
    [T.house + 0.15, () => S.chirp("Zero. The House wins.")],
    [T.gasp, () => { crowdGroan(); playSample("lose"); S.murmur(T.out - T.gasp, 0.04); }],
    ...lines.map(([t, , , text]): Cue => [t, () => S.mumble(text)]),
    [T.out + 0.1, () => playSample("door_open")],
    ...crew.map((_, i): Cue => [tossAt(i) + 0.62, () => S.thump(0.35)]),
    [T.slam + 0.3, () => playSample("door_close")],
    [T.tow + 0.2, S.sadTrombone],
    [T.dump + 2.9, () => { playSample("car_door"); S.honk(); }],
    [T.dawn, () => S.birds(T.fly - T.dawn)],
    [T.dawn + 1.2, () => playSample("door_open")],
    ...crew.flatMap((_, i): Cue[] => { const p = camp(i); return [
      [dawnOut(i) + 0.45, () => { S.thump(0.3); dust.puff(p[0], p[1] + 0.15, p[2], 0.65, 10); }],
      [dawnOut(i) + 0.8, () => { S.thump(0.12); dust.puff(p[0], p[1] + 0.1, p[2], 0.3, 4); }]]; }),
    [T.groggy + 0.6, () => playSample("phone_buzz")], [T.groggy + 1.2, () => playSample("phone_buzz")],
    [T.crane, S.whoosh], [T.fly, S.stab], [T.home + 0.1, S.whoosh],
  ];
  const player = createPlayer(T.end, cues);

  // ---------------------------------------------------------- the overlay
  const el = document.createElement("div");
  el.className = "hm-film";
  el.innerHTML = `<div class="hmf-whip"></div><div class="hmf-bar"></div><div class="hmf-bar hmf-bar-b"></div>
    <div class="hmf-split"><span>BIG SAL <i></i> on the line</span></div>
    <div class="hmf-lower"><b>BIG SAL</b><span>Loan shark. Hugger. Owns this table.</span></div>
    <div class="hmf-title"><h1>HOUSE<br>MONEY</h1></div>
    <div class="hmf-sub"><b></b><span></span></div>
    <div class="hmf-fade"></div><div class="hmf-flash"></div><div class="hmf-card"><h2></h2><p></p></div>
    <button type="button" class="hmf-skip"><i></i>Hold <kbd>Space</kbd> to skip</button>`;
  d.uiRoot.append(el);
  const q = <E extends HTMLElement>(s: string) => el.querySelector<E>(s)!;
  const ui = {
    fade: q(".hmf-fade"), flash: q(".hmf-flash"), whip: q(".hmf-whip"), bars: [...el.querySelectorAll<HTMLElement>(".hmf-bar")], split: q(".hmf-split"),
    card: q(".hmf-card"), lower: q(".hmf-lower"), title: q(".hmf-title"), sub: q(".hmf-sub"), skip: q(".hmf-skip"),
  };
  let skipPointer = false;
  ui.skip.addEventListener("pointerdown", () => (skipPointer = true));
  for (const ev of ["pointerup", "pointerleave", "pointercancel"]) ui.skip.addEventListener(ev, () => (skipPointer = false));
  const last = new Map<string, string>();
  const put = (key: string, val: string, apply: () => void) => { if (last.get(key) !== val) { last.set(key, val); apply(); } };
  const style = (e: HTMLElement, prop: string, v: string) => put(prop + e.className, v, () => e.style.setProperty(prop, v));
  const span = <X>(list: [number, number, ...X[]][], t: number) => list.find((s) => t >= s[0] && t < s[1]);

  function overlay(t: number, blur: number, hold: number) {
    style(ui.fade, "opacity", track(FADE, t).toFixed(3));
    style(ui.flash, "opacity", track(FLASH, t).toFixed(3));
    style(ui.whip, "opacity", (blur * 0.9).toFixed(2));
    const bars = track(BARS, t).toFixed(2) + "vh";
    for (const b of ui.bars) style(b, "height", bars);
    const sp = track(SPLIT, t);
    style(ui.split, "left", (100 - sp * 50).toFixed(2) + "%");
    const sub = span(SUBS, t), c = span(CARDS, t);
    put("sub", sub ? sub[3] : "", () => {
      ui.sub.classList.toggle("on", !!sub);
      if (sub) { ui.sub.firstElementChild!.textContent = sub[2]; ui.sub.lastElementChild!.textContent = sub[3]; }
    });
    put("card", c ? c[2] : "", () => {
      ui.card.classList.toggle("on", !!c);
      if (c) { ui.card.firstElementChild!.textContent = c[2]; ui.card.lastElementChild!.textContent = c[3]; }
    });
    const low = t > T.salIn + 0.7 && t < T.out - 0.4 ? LOWER[0] : t > T.call + 10.6 && t < T.way - 0.2 ? LOWER[1] : null;
    put("lower", low?.[0] ?? "", () => {
      ui.lower.classList.toggle("on", !!low);
      if (low) { ui.lower.classList.toggle("r", low === LOWER[1]); ui.lower.firstElementChild!.textContent = low[0]; ui.lower.lastElementChild!.textContent = low[1]; }
    });
    put("title", String(t > T.fly + 0.5 && t < T.home - 0.1), () => ui.title.classList.toggle("on", t > T.fly + 0.5 && t < T.home - 0.1));
    put("skipOn", String(t < T.end - 2), () => ui.skip.classList.toggle("on", t < T.end - 2));
    style(ui.skip, "--p", hold.toFixed(3));
  }

  // ---------------------------------------------------------- per frame
  function act(a: Actor, t: number, dt: number) {
    if (!a.k) a.k = { x: a.rows.map((r) => [r[0], r[1], r[5]] as const), y: a.rows.map((r) => [r[0], r[2], r[5]] as const), z: a.rows.map((r) => [r[0], r[3], r[5]] as const), r: a.rows.map((r) => [r[0], r[4], r[5]] as const) };
    const x = track(a.k.x, t), z = track(a.k.z, t);
    a.av.root.position.set(x, track(a.k.y, t), z);
    a.av.root.rotation.y = track(a.k.r, t);
    while (a.next < a.beats.length && a.beats[a.next].at <= t) {
      const b = a.beats[a.next++], av = a.av;
      if (b.show !== undefined) av.root.visible = b.show;
      if (b.anim) av.setAnim(b.anim);
      if (b.emote !== undefined) b.emote ? av.playEmote(b.emote) : av.stopEmote();
      if (b.held !== undefined) av.setHeld(b.held);
      if (b.carry !== undefined) av.setCarrying?.(b.carry);
      if (b.carried !== undefined) av.setCarried?.(b.carried);
      if (b.say && t - b.at < 1.5) av.say(b.say); // a debug seek replays the beats: only lines still fresh come back
      if (b.flop) av.flop();
      if (b.throwIt) av.throwThing();
    }
    const speed = dt > 0 ? Math.hypot(x - a.px, z - a.pz) / dt : 0;
    a.px = x; a.pz = z;
    a.av.update(dt, Math.min(speed, 6));
    if (t >= T.home) a.av.root.visible = false; // the real crew has the stage now
  }

  overlay(0, 0, 0); // the card and the skip hint are up from the first paint, before anything heavy runs
  const salCam = new PerspectiveCamera(40, 1, 0.1, 60);
  salCam.position.set(...s3(-2.6, 1.25, -2.8));
  const SAL_LOOK = s3(-4.2, 1.1, -4.75), CAT_LOOK = s3(-5.0, 0.85, -4.5), CAT_PAN: Keys = [[T.call + 10.2, 0], [T.call + 11.2, 1, "inOut"]];
  salCam.lookAt(...SAL_LOOK);
  const frame: FilmFrame = { focus: { x: 0, z: 0, indoors: false, warm: false }, hour: 23, split: 0, realVisible: false };
  let lastShot = -1, cam: PerspectiveCamera | null = null, near0 = 0.3;

  return {
    len: T.end,
    player,
    salCam,
    shots,
    /** Advance the film by dt (skip held?), pose the world and the camera; `game` is where gameplay's camera is now. */
    update(dt: number, skipDown: boolean, camera: PerspectiveCamera, game: { pos: V3; look: V3 }) {
      const state = player.update(dt, skipDown || skipPointer);
      const t = Math.min(player.t, T.end);
      if (t < T.home) { home.pos[1] = game.pos; home.look[1] = game.look; home.pos[0] = [game.pos[0] + (game.pos[0] - game.look[0]) * 1.6, game.pos[1] + 30, game.pos[2] + (game.pos[2] - game.look[2]) * 1.6]; home.look[0] = game.look; }
      const w = wheelAngle(t); // the insert rides the wheel, so pocket 0 holds still in frame as it slows
      zero.pos[0] = pocket(w, 0.15, 0.27); zero.pos[1] = pocket(w, 0.17, 0.23); zero.look[0] = pocket(w, 0.365, 0);
      const c = camAt(shots, t);
      camera.position.set(c.pos[0], c.pos[1], c.pos[2]);
      camera.lookAt(c.look[0], c.look[1], c.look[2]);
      if (Math.abs(camera.fov - c.fov) > 0.01) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
      if (!cam) { cam = camera; near0 = camera.near; }
      const near = shots[c.shot] === zero ? 0.04 : near0; // the insert sits closer than the game's near plane
      if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }

      const slow = track(SPEED, t), adt = dt * slow;
      for (const a of actors) act(a, t, adt);
      if (driver.root.parent !== limo.bodyRoll) { // (re)seat him, glass see-through so he shows: the Blender limo swaps in late
        limo.bodyRoll.add(driver.root);
        // the Blender glass is the body's lighter twin: the smaller of the two toon meshes (shortcut: breaks if cars grow more toon parts)
        const toons = limo.bodyRoll.children.filter((o): o is Mesh => o instanceof Mesh && (o.material as Material).type === "MeshToonMaterial");
        const glass = toons.length > 1 ? toons.reduce((a, b) => (a.geometry.getAttribute("position").count < b.geometry.getAttribute("position").count ? a : b)) : null;
        if (glass) glass.material = seeThrough ??= Object.assign((glass.material as Material).clone(), { transparent: true, opacity: 0.12 });
      }
      driver.update(adt, 0);
      dust.update(adt);
      // the wheel and the ball, the chips
      set.wheel.rotation.y = w;
      set.ball.position.set(...ballXYZ(t)).sub(set.root.position);
      const pushed = track([[T.bet + 0.5, 0], [T.bet + 1.1, 1, "snap"]], t), raked = track([[T.house + 0.6, 0], [T.house + 1.4, 1]], t);
      set.pile.position.set(-0.3 + 0.25 * pushed - 1.2 * raked, TABLE_Y, 0.7 - 0.25 * pushed - 1.3 * raked);
      set.pile.visible = raked < 1;
      set.salPile.visible = t > T.out;
      set.cat.update(t, t > T.call + 10.5 && t < T.way ? 0.6 : 0);
      const pan = track(CAT_PAN, t); // Sal hangs up and looks at his cat: so does the camera
      salCam.lookAt(SAL_LOOK[0] + (CAT_LOOK[0] - SAL_LOOK[0]) * pan, SAL_LOOK[1] + (CAT_LOOK[1] - SAL_LOOK[1]) * pan, SAL_LOOK[2] + (CAT_LOOK[2] - SAL_LOOK[2]) * pan);
      // the convoy
      const r = roverAt(t), l = limoAt(t);
      rover.root.position.set(r.x, groundY(r.x, r.z), r.z);
      rover.root.rotation.y = r.ry;
      rover.setDoor(r.door);
      if (dt > 0) rover.setWheelSpin(rollSpeed(roll.rover, r.x, r.z, r.ry, dt), dt); // (paused: leave them, and the awning, be)
      rover.root.visible = t < T.home;
      limo.root.visible = !!l && t < T.dawn;
      bar.visible = !!l && t < T.dump + 3.2;
      if (l) {
        limo.root.position.set(l.x, groundY(l.x, l.z), l.z);
        limo.root.rotation.y = l.ry;
        const rx = r.x - Math.sin(r.ry) * 3.4, rz = r.z - Math.cos(r.ry) * 3.4, lx = l.x - Math.sin(l.ry) * 3.2, lz = l.z - Math.cos(l.ry) * 3.2;
        bar.position.set((rx + lx) / 2, groundY(rx, rz) + 0.55, (rz + lz) / 2);
        bar.rotation.y = Math.atan2(lx - rx, lz - rz);
        bar.scale.z = Math.max(0.1, Math.hypot(lx - rx, lz - rz));
        if (dt > 0) limo.setWheelSpin(rollSpeed(roll.limo, l.x, l.z, l.ry, dt), dt);
        limo.setLights(true);
      }

      // what the world should do for this shot
      const shot = shots[c.shot], f = frame.focus;
      const inSet = c.shot >= 2 && c.shot <= 13;
      f.indoors = inSet;
      if (t < T.tow) { f.x = 0; f.z = CASINO_DOOR.z + 20; }
      else if (t < T.dump) { f.x = r.x; f.z = r.z; }
      else if (t < T.fly || t >= T.home) { f.x = RV_SPOT.x; f.z = RV_SPOT.z; }
      else { f.x = c.pos[0]; f.z = c.pos[2]; }
      f.warm = c.shot !== lastShot && /card|16-|17-|23-|24-/.test(shot.name);
      lastShot = c.shot;
      frame.hour = t >= T.home ? null : track(HOUR, t) % 24;
      frame.split = track(SPLIT, t);
      frame.realVisible = t >= T.home;
      frame.covered = track(FADE, t) >= 0.999;
      overlay(t, c.blur, player.hold);
      return state;
    },
    frame,
    /** Debug: where every actor is. */
    who: () => [...actors.map((a) => [a.av.root.position.toArray().map((v) => +v.toFixed(1)), a.av.root.visible, !!a.av.root.parent])],
    seek(t: number) {
      player.seek(t);
      for (const a of actors) { a.next = 0; a.av.stopEmote(); a.av.setCarried?.(false); a.av.setCarrying?.(false); a.av.setHeld(null); a.av.root.visible = true; a.av.root.traverse((o) => { if ((o as Sprite).isSprite) o.visible = false; }); } // no stale bubbles
    },
    dispose() {
      el.classList.add("hmf-out");
      setTimeout(() => el.remove(), 450);
      for (const a of actors) { a.av.root.removeFromParent(); a.av.dispose(); }
      set.dispose();
      for (const o of [rover.root, limo.root, bar]) o.removeFromParent();
      bar.geometry.dispose();
      driver.dispose();
      seeThrough?.dispose();
      dustMesh.removeFromParent(); dustMesh.geometry.dispose(); (dustMesh.material as MeshBasicMaterial).dispose();
      if (cam && cam.near !== near0) { cam.near = near0; cam.updateProjectionMatrix(); }
    },
  };
}
export type Film = ReturnType<typeof createFilm>;
