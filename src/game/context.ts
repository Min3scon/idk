// GameCtx: everything the systems share (what used to be main.ts globals). Built once at boot by createGameCtx().

import { NeutralToneMapping, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer } from "three";
import type { TableSpot } from "../../shared/layout";
import { RV_SPOT } from "../../shared/town";
import type { Anim, ChallengeKind } from "../../shared/protocol";
import { createAvatar, type Avatar } from "../avatar/avatar";
import { createNameplate } from "../avatar/nameplate";
import type { ChallengeRun } from "../challenges/index";
import { createJuice, type Juice } from "../fx/juice";
import { Input } from "../input";
import type { Net } from "../net/types";
import { PlayerController } from "../player";
import { loadProfile, type Profile } from "../progress";
import { createAchievements, type Achievement, type GameEvent } from "../progress/achievements";
import { sanitizeLook } from "../progress/unlocks";
import { toastAll } from "../ui/achievements";
import { loadSettings, onSettingsChange, type Settings } from "../ui/settings";
import { buildWorld, type World } from "./systems/world";
import { soft } from "../world/soft";

/** What the local player is doing. Set once per frame by the registry. */
export type Mode = "menu" | "onFoot" | "driving" | "seated" | "challenge";

export interface Remote {
  avatar: Avatar;
  plate: ReturnType<typeof createNameplate>;
  buf: [number, number, number, number][]; // [serverTime, x, z, ry]
  anim: Anim;
  lastX: number;
  lastZ: number;
  koUntil: number;
}

export interface Talker { id: string; name: string; role: string; x: number; z: number; say(text: string): void; face?(x: number, z: number): void }

/** Events systems send each other. */
export interface GameEvents {
  /** Joined a room: ctx.net is set. */
  net: Net;
  /** I just sat at this table. */
  sat: string;
  /** I just got out of a car. */
  leftCar: null;
  settings: Settings;
}

export function createBus() {
  const subs = new Map<keyof GameEvents, Set<(v: never) => void>>();
  return {
    on<K extends keyof GameEvents>(type: K, fn: (v: GameEvents[K]) => void): () => void {
      let s = subs.get(type);
      if (!s) subs.set(type, (s = new Set()));
      s.add(fn as (v: never) => void);
      return () => s.delete(fn as (v: never) => void);
    },
    emit<K extends keyof GameEvents>(type: K, v: GameEvents[K]): void {
      for (const fn of subs.get(type) ?? []) (fn as (v: GameEvents[K]) => void)(v);
    },
  };
}
export type Bus = ReturnType<typeof createBus>;

export interface GameCtx {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  quality: "low" | "high";
  lowPower: boolean;
  params: URLSearchParams;
  settings: Settings;
  /** Unset until join (check `if (ctx.net)` in anything that can run on the title screen). */
  net: Net;
  input: Input;
  me: PlayerController;
  myAvatar: Avatar;
  myPlate: ReturnType<typeof createNameplate>;
  remotes: Map<string, Remote>;
  juice: Juice;
  bus: Bus;
  mode: Mode;
  world: World;
  profile: Profile;
  ach: ReturnType<typeof createAchievements>;
  uiRoot: HTMLElement;
  promptBtn: HTMLButtonElement;
  loading: HTMLElement;
  challengeHud: HTMLElement;
  /** Third-person orbit camera. yaw 0 = camera south of the player looking north (into the casino). */
  cam: { yaw: number; pitch: number; dist: number; snap: boolean };
  /** Camera-relative move input (challenges read it too). */
  moveInput: { x: number; y: number };
  // Shared play state.
  panelTable: string | null;
  panelClose: (() => void) | null;
  modalOpen: boolean;
  closeBoard: (() => void) | null;
  talking: { talker: Talker; close: () => void; faceTimer: number } | null;
  nearTalker: Talker | null;
  nearTable: TableSpot | null;
  challenge: { kind: ChallengeKind; token: string; run: ChallengeRun; returnTo: { x: number; z: number } } | null;
  myAnim: Anim;
  reactUntil: number;
  myKoUntil: number;
  /** Set by the combat system: anim override (aim / downed), move speed scale, aiming. */
  combat: { anim: Anim | null; speed: number; aim: boolean };
  /** carrier id -> carried id */
  carries: Map<string, string>;
  // Helpers.
  toast(text: string): void;
  /** Record something that happened to me; toast any achievements it unlocks. */
  achieve(e: GameEvent): void;
  mySeat(): { table: string; seat: number } | null;
  /** The car I'm sitting in (driver or passenger), from the server's view of me. */
  myCarId(): string | null;
  avatarOf(id: string): Avatar | undefined;
  carriedBy(id?: string): string | null;
  knockedOut(): boolean;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** The browser draws WebGL on the CPU (hardware acceleration off, or Chrome gave up on the GPU after a crash): ~1 fps. */
function softwareGpu(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch {
    return false;
  }
}

function warnSoftwareGpu() {
  const d = document.createElement("div");
  d.setAttribute("role", "alert");
  d.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;max-width:560px;padding:12px 16px;" +
    "background:#1b1030;color:#ffe9a8;border:2px solid #ffcf3f;border-radius:12px;font:600 15px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px #0008";
  d.innerHTML = "Your browser isn't using your graphics card, so the game will run very slowly. " +
    "In Chrome or Edge: Settings → System → turn on <b>Use graphics acceleration when available</b>, then restart the browser. ";
  const ok = document.createElement("button");
  ok.textContent = "OK";
  ok.style.cssText = "margin-left:8px;padding:2px 12px;border-radius:8px;border:0;background:#ffcf3f;color:#1b1030;font-weight:800;cursor:pointer";
  ok.onclick = () => d.remove();
  d.append(ok);
  document.body.append(d);
}

export function createGameCtx(): GameCtx {
  const params = new URLSearchParams(location.search);
  const slowGpu = params.get("q") !== "high" && softwareGpu();
  soft.on = slowGpu;
  if (slowGpu) warnSoftwareGpu();
  const lowPower = slowGpu || params.get("q") === "low" || (params.get("q") !== "high" && (matchMedia("(pointer: coarse)").matches || navigator.hardwareConcurrency <= 4));
  const quality = lowPower ? "low" : "high";
  const profile = loadProfile();
  // Achievements + lucky chips + owned cosmetics (permanent, between runs). Drop any look item this browser doesn't own.
  const ach = createAchievements();
  profile.look = sanitizeLook(profile.look, ach);
  const uiRoot = $("ui");

  const renderer = new WebGLRenderer({ canvas: $<HTMLCanvasElement>("view"), antialias: !lowPower && loadSettings().quality !== "low", powerPreference: "high-performance" });
  renderer.outputColorSpace = SRGBColorSpace;
  // Neutral leaves colours under ~0.76 alone (toy colours stay saturated) and only rolls off bright highlights.
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = !lowPower && loadSettings().shadows !== "off";
  // Shadows are mostly static furniture: redraw the shadow map at ~20 Hz instead of every frame.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const settings = loadSettings();
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.3, 320); // fog hides the far town
  const world = buildWorld(scene, quality, {
    send: (m) => ctx.net?.send(m),
    myId: () => ctx.net?.myId ?? "",
    serverNow: () => (ctx.net ? ctx.net.serverNow() : performance.now()),
  });
  const juice = createJuice({ camera, root: document.body, reduceMotion: () => settings.reduceMotion, shake: () => settings.cameraShake });

  const me = new PlayerController(RV_SPOT.x + (Math.random() - 0.5) * 4, RV_SPOT.z);
  const myAvatar = createAvatar(profile.look, quality);
  const myPlate = createNameplate(profile.name, profile.level);
  myAvatar.root.add(myPlate.sprite);
  myPlate.sprite.position.y = myAvatar.height + 0.35;
  myPlate.sprite.visible = false; // you know who you are; it only blocks the third-person view
  scene.add(myAvatar.root);

  const ctx: GameCtx = {
    renderer, scene, camera, quality, lowPower, params, settings,
    net: undefined as unknown as Net,
    input: new Input($("view"), $("joy"), $("knob"), settings.bindings),
    me, myAvatar, myPlate,
    remotes: new Map(),
    juice,
    bus: createBus(),
    mode: "menu",
    world, profile, ach, uiRoot,
    promptBtn: $<HTMLButtonElement>("prompt"),
    loading: $("loading"),
    challengeHud: $("challenge-hud"),
    cam: { yaw: 0, pitch: 0.28, dist: settings.camDistance, snap: true },
    moveInput: { x: 0, y: 0 },
    panelTable: null,
    panelClose: null,
    modalOpen: false,
    closeBoard: null,
    talking: null,
    nearTalker: null,
    nearTable: null,
    challenge: null,
    myAnim: "idle",
    reactUntil: 0,
    myKoUntil: 0,
    combat: { anim: null, speed: 1, aim: false },
    carries: new Map(),
    toast(text) {
      const el = document.createElement("div");
      el.className = "toast";
      el.textContent = text;
      $("toasts").appendChild(el);
      setTimeout(() => el.remove(), 3500);
    },
    achieve(e) {
      const got: Achievement[] = ach.record(e);
      if (got.length) toastAll(got, uiRoot);
    },
    mySeat: () => ctx.net.state.players.find((p) => p.id === ctx.net.myId)?.seat ?? null,
    myCarId: () => (ctx.net ? ctx.net.state.players.find((p) => p.id === ctx.net.myId)?.inCar ?? null : null),
    avatarOf: (id) => (id === ctx.net.myId ? myAvatar : ctx.remotes.get(id)?.avatar),
    carriedBy(id = ctx.net?.myId) {
      for (const [c, v] of ctx.carries) if (v === id) return c;
      return null;
    },
    knockedOut: () => ctx.myKoUntil > 0,
  };
  onSettingsChange((s) => {
    Object.assign(settings, s);
    ctx.bus.emit("settings", settings);
  });
  return ctx;
}
