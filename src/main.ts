// Lead integration: profile → room → 3D casino, players, tables, challenges, HUD and screens.

import "./style.css";
import { PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import { ARENA, FLOOR, CHALLENGE_NAMES, JOB_BOARD, SPAWN, TABLES, type TableSpot, BANK } from "../shared/layout";
import { openJobBoard } from "./ui/job-board";
import type { Anim, ChallengeKind, PlayerPublic, ServerMsg, Table } from "../shared/protocol";
import { GRAB_RANGE, handValue, PUNCH_COOLDOWN_MS, PUNCH_RANGE } from "../shared/protocol";
import { createAvatar, type Avatar } from "./avatar/avatar";
import { createNameplate } from "./avatar/nameplate";
import { startChallenge, type ChallengeRun } from "./challenges/index";
import { openHorsePanel } from "./games/horse-panel";
import { openMachinePanel } from "./games/machine-panel";
import { openPokerPanel } from "./games/poker-panel";
import { openTablePanel } from "./games/table-panel";
import { Input } from "./input";
import { openNet } from "./net";
import type { Net } from "./net/types";
import { PlayerController } from "./player";
import { addXp, loadProfile, saveProfile } from "./progress";
import { openCustomizer } from "./ui/customize";
import { createAchievements, type Achievement, type GameEvent } from "./progress/achievements";
import { sanitizeLook } from "./progress/unlocks";
import { openAchievements, toastAll } from "./ui/achievements";
import { createHud } from "./ui/hud";
import { createScreens } from "./ui/screens";
import { announce, playSound, setSfxVolume } from "./ui/sounds";
import { cardDeal, crowdCheer, crowdGroan, footstep, setMusicIntensity, setVolumes, startMusic } from "./audio/music";
import { openCredits, openPauseMenu, openSettings, openTitleScreen } from "./ui/menu";
import { createCasino } from "./world/casino";
import { createEffects } from "./world/effects";
import { createHorseTrack } from "./world/horses3d";
import { createMachines3D } from "./world/machines3d";
import { createPokerTable3D } from "./world/poker3d";
import { createProps } from "./world/props";
import { createBank } from "./world/bank";
import { createExtras } from "./world/extras";
import { startUpdateWatcher } from "./update";
import { createVehicles } from "./vehicles/manager";
import { readDrive } from "./vehicles/drive-input";
import { chaseCamera, resetChaseCamera } from "./vehicles/camera";
import { createCarMesh } from "./vehicles/models";
import { carSpec, CAR_ENTER_RANGE } from "../shared/cars";
import { createDealership } from "./world/dealership";
import { createTownLife } from "./world/townlife";
import { createTown } from "./world/town";
import { createCasinoExterior } from "./world/town-exterior";
import { openDealership } from "./ui/dealership";
import { DEALERSHIP, isIndoors } from "../shared/town";
import { npcLine, type NpcGag } from "./npc/reactions";
import { openBankPanel } from "./ui/bank-panel";
import { createJuice } from "./fx/juice";
import { loadSettings, onSettingsChange } from "./ui/settings";
import { TREES, ambientLine, openDialogue, type DialogueCtx } from "./npc/dialogue";
import { dealerFor, dealerReact, type DealerEvent } from "./npc/dealers";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const uiRoot = $("ui");
const promptBtn = $<HTMLButtonElement>("prompt");
const loading = $("loading");
const challengeHud = $("challenge-hud");

const params = new URLSearchParams(location.search);
const lowPower = params.get("q") === "low" || (params.get("q") !== "high" && (matchMedia("(pointer: coarse)").matches || navigator.hardwareConcurrency <= 4));
const quality = lowPower ? "low" : "high";
const profile = loadProfile();
// Achievements + lucky chips + owned cosmetics (permanent, between runs). Drop any look item this browser doesn't own.
const ach = createAchievements();
profile.look = sanitizeLook(profile.look, ach);
/** Record something that happened to me; toast any achievements it unlocks. */
const achieve = (e: GameEvent) => {
  const got: Achievement[] = ach.record(e);
  if (got.length) toastAll(got, uiRoot);
};

function roomFromUrl() {
  const url = new URL(location.href);
  let code = (url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  if (code.length < 4) code = Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 31)]).join("");
  // Keep the address bar (and so any invite link) identical to the room we actually join.
  if (url.searchParams.get("room") !== code) {
    url.searchParams.set("room", code);
    history.replaceState(null, "", url);
  }
  return code;
}

// ---- 3D ----

const renderer = new WebGLRenderer({ canvas: $<HTMLCanvasElement>("view"), antialias: !lowPower, powerPreference: "high-performance" });
renderer.outputColorSpace = SRGBColorSpace;
renderer.shadowMap.enabled = !lowPower;
// Shadows are mostly static furniture: redraw the shadow map at ~20 Hz instead of every frame.
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
const settings = loadSettings();
/** Highest pixel ratio this device/quality allows; dynamic resolution works below it. */
const maxRatio = () => Math.min(devicePixelRatio, settings.quality === "low" || lowPower ? 1 : 1.5);
let pixelRatio = maxRatio();
renderer.setPixelRatio(pixelRatio);
const scene = new Scene();
const camera = new PerspectiveCamera(50, 1, 0.3, 320); // fog hides the far town
const casino = createCasino(scene, quality);
const effects = createEffects(scene, quality);
const machines3d = createMachines3D(scene, quality);
const horseTrack = createHorseTrack(scene, quality);
const poker3d = createPokerTable3D(scene, quality);
startUpdateWatcher();
const props = createProps(scene, quality);
const bank = createBank(scene, quality);
const extras = createExtras(scene, quality);
const dealership = createDealership(scene, quality);
const town = createTown(scene, quality);
const casinoExt = createCasinoExterior(scene, quality);
const townLife = createTownLife(scene, quality);
let wasOutside = false;
let nearTownGag: (typeof townLife.interactables)[number] | null = null;
const vehicles = createVehicles(scene, quality, {
  send: (m) => net?.send(m),
  myId: () => net?.myId ?? "",
  serverNow: () => (net ? net.serverNow() : performance.now()),
});
let dealershipUi: ReturnType<typeof openDealership> | null = null;
let nearCar: { id: string; d: number } | null = null;
let inShowroom = false;
/** The car I'm sitting in (driver or passenger), from the server's view of me. */
const myCarId = () => (net ? net.state.players.find((p) => p.id === net.myId)?.inCar ?? null : null);
let wasInCar = false;
let nearExtra: (typeof extras.interactables)[number] | null = null;
let bankPanel: ReturnType<typeof openBankPanel> | null = null;
let nearBank = false;
const juice = createJuice({ camera, root: document.body, reduceMotion: () => matchMedia("(prefers-reduced-motion: reduce)").matches });

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 72 : 62;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ---- players ----

interface Remote {
  avatar: Avatar;
  plate: ReturnType<typeof createNameplate>;
  buf: [number, number, number, number][]; // [serverTime, x, z, ry]
  anim: Anim;
  lastX: number;
  lastZ: number;
  koUntil: number;
}
const remotes = new Map<string, Remote>();
const me = new PlayerController(SPAWN.x + (Math.random() - 0.5) * 4, SPAWN.z);
const myAvatar = createAvatar(profile.look, quality);
const myPlate = createNameplate(profile.name, profile.level);
myAvatar.root.add(myPlate.sprite);
myPlate.sprite.position.y = myAvatar.height + 0.35;
myPlate.sprite.visible = false; // you know who you are; it only blocks the third-person view
scene.add(myAvatar.root);
let myAnim: Anim = "idle";
let reactUntil = 0;

function addRemote(p: PlayerPublic) {
  if (remotes.has(p.id) || p.id === net.myId) return;
  const avatar = createAvatar(p.look, quality);
  const plate = createNameplate(p.name, p.level);
  plate.setDim(!p.connected);
  avatar.root.add(plate.sprite);
  plate.sprite.position.y = avatar.height + 0.35;
  avatar.root.position.set(p.x, 0, p.z);
  scene.add(avatar.root);
  remotes.set(p.id, { avatar, plate, buf: [[0, p.x, p.z, p.ry]], anim: p.anim, lastX: p.x, lastZ: p.z, koUntil: p.koUntil ?? 0 });
  if ((p.koUntil ?? 0) > 0) avatar.setKO(true);
  if (p.carriedBy) carries.set(p.carriedBy, p.id);
}

function removeRemote(id: string) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.avatar.root);
  r.plate.dispose();
  r.avatar.dispose();
  remotes.delete(id);
}

function avatarOf(id: string): Avatar | undefined {
  return id === net.myId ? myAvatar : remotes.get(id)?.avatar;
}

// ---- tables, portals, prompts ----

let net: Net;
const input = new Input($("view"), $("joy"), $("knob"));
const jumpBtn = document.getElementById("jump");
let nearTable: TableSpot | null = null;
let nearBoard = false;
let closeBoard: (() => void) | null = null;
let panelClose: (() => void) | null = null;
let panelTable: string | null = null;
let modalOpen = false;
let challenge: { kind: ChallengeKind; token: string; run: ChallengeRun; returnTo: { x: number; z: number } } | null = null;
let portalCooldown = 0;
let lastRunPhase = "lobby";
let lastRound = 0; // for "round cleared" achievements
let jobEmergency = false; // whether my current job started in broke mode

const TABLE_NAMES: Record<string, string> = {
  blackjack: "Blackjack",
  roulette: "Roulette",
  poker: "Poker",
  horses: "Horse Racing",
  slots: "Slots",
  coinflip: "Coin Flip",
  wheel: "Prize Wheel",
  highlow: "High or Low",
  dice: "Dice",
  plinko: "Plonko",
  crash: "Rocket Cashout",
  cups: "Shell Shuffle",
};

/** Table kinds that have a working panel in this build. */
const PLAYABLE = new Set<string>(["blackjack", "roulette", "machine", "horses", "poker"]);

const mySeat = () => net.state.players.find((p) => p.id === net.myId)?.seat ?? null;

// ---- casino workers: walk up and talk, and they mutter at you as you pass ----

interface Talker { id: string; name: string; role: string; x: number; z: number; say(text: string): void; face?(x: number, z: number): void }
/** Tables with a dealer standing behind them in the 3D casino (others have attendants without a body). */
const DEALER_TABLES = new Set(["blackjack", "roulette", "poker", "horses"]);
function talkers(): Talker[] {
  const list: Talker[] = props.npcs.map((n) => ({ id: n.id, name: n.name, role: n.role, x: n.x, z: n.z, say: (t) => n.say(t), face: (x, z) => n.face(x, z) }));
  for (const t of TABLES) {
    if (!DEALER_TABLES.has(t.kind)) continue;
    const dn = dealerFor(t.id, t.game ?? "");
    if (!dn) continue;
    list.push({ id: `dealer:${t.id}`, name: dn.name, role: dn.role, x: t.x, z: t.z - t.r - 0.45, say: (text) => dealerSpeak(t.id, text) });
  }
  return list;
}
function dialogueCtx(): DialogueCtx {
  const st = net.state;
  return {
    money: st.money,
    target: st.target,
    round: st.round,
    brokeMode: st.brokeMode,
    timeLeftS: Math.max(0, (st.roundEndsAt - net.serverNow()) / 1000),
    playerName: profile.name,
  };
}
let nearTalker: Talker | null = null;
let talking: { talker: Talker; close: () => void; faceTimer: number } | null = null;
const lastAmbient = new Map<string, number>();

function updateTalkers(dt: number, now: number) {
  nearTalker = null;
  let best = 2.4;
  for (const tk of talkers()) {
    const d = Math.hypot(tk.x - me.x, tk.z - me.z);
    // Dealers are reached across their table, so give them a longer reach.
    const reach = tk.id.startsWith("dealer:") ? 0 : best;
    if (d < reach) {
      best = d;
      nearTalker = tk;
    }
    if (d < 4.2 && now - (lastAmbient.get(tk.id) ?? -1e9) > 20_000 && !talking && net.state.phase === "playing") {
      lastAmbient.set(tk.id, now + Math.random() * 6000);
      const line = ambientLine(tk.id, dialogueCtx());
      if (line) tk.say(line);
    }
  }
  if (talking) {
    talking.faceTimer -= dt;
    if (talking.faceTimer <= 0) {
      talking.faceTimer = 2;
      talking.talker.face?.(me.x, me.z);
    }
  }
}

function talkTo(tk: Talker) {
  const tree = TREES[tk.id];
  if (!tree || talking || panelTable || modalOpen || challenge) return;
  input.reset();
  tk.face?.(me.x, me.z);
  me.face(tk.x, tk.z);
  playSound("click");
  talking = {
    talker: tk,
    faceTimer: 2,
    close: openDialogue(uiRoot, {
      npcName: tk.name,
      role: tk.role,
      tree,
      ctx: dialogueCtx(),
      onSay: (text) => tk.say(text),
      onClose: () => {
        talking = null;
      },
    }),
  };
}

/** The dealer of the table you're standing at, for a chat with T. */
function nearDealer(): Talker | null {
  if (!nearTable) return null;
  return talkers().find((t) => t.id === `dealer:${nearTable!.id}`) ?? null;
}

function findNear() {
  let best: TableSpot | null = null;
  let bestD = Infinity;
  for (const t of TABLES) {
    if (!PLAYABLE.has(t.kind)) continue; // panels for newer games plug in here when they land
    const d = Math.hypot(t.x - me.x, t.z - me.z);
    if (d <= t.reach && d < bestD) {
      best = t;
      bestD = d;
    }
  }
  nearTable = best;
  nearBoard = Math.hypot(JOB_BOARD.x - me.x, JOB_BOARD.z - me.z) <= JOB_BOARD.r + 1.4;
  nearBank = Math.hypot(BANK.x - me.x, BANK.z - me.z) <= BANK.reach - 0.2;
  casino.highlight(panelTable ? null : nearTable?.id ?? null);

  let label = "";
  if (!panelTable && !challenge && nearTable) {
    const t = net.state.tables.find((x) => x.id === nearTable!.id);
    const full = t ? (t.seats as unknown[]).every((s) => (typeof s === "object" && s ? !!(s as { playerId: string | null }).playerId : !!s)) : false;
    const name = TABLE_NAMES[nearTable.game ?? nearTable.kind] ?? "Table";
    label = full ? `Watch ${name}` : `Sit at ${name}`;
  }
  if (!label && !panelTable && !challenge && nearBoard && !closeBoard) label = "Pick a job";
  if (!label && !panelTable && !challenge && nearBank && !closeBoard) label = "Use the Piggy Bank";
  const S = DEALERSHIP.showroom;
  inShowroom = me.x > S.minX && me.x < S.maxX && me.z > S.minZ && me.z < S.maxZ;
  if (!label && !panelTable && !challenge && inShowroom && !closeBoard) label = "Browse cars";
  nearCar = !challenge && !panelTable ? vehicles.nearestCar(me.x, me.z) : null;
  if (nearCar && nearCar.d > CAR_ENTER_RANGE) nearCar = null;
  if (!label && nearCar && !closeBoard) {
    const st = vehicles.state(nearCar.id);
    label = st && !st.driver ? "Drive" : "Hop in";
  }
  if (!label && !panelTable && !challenge && nearTalker && !talking) label = `Talk to ${nearTalker.name}`;
  nearExtra = extras.interactables.find((it) => Math.hypot(it.x - me.x, it.z - me.z) <= it.r) ?? null;
  if (!label && !panelTable && !challenge && nearExtra && !talking) label = nearExtra.label;
  nearTownGag = isIndoors(me.x, me.z) ? null : townLife.interactables.find((it) => Math.hypot(it.x - me.x, it.z - me.z) <= it.r) ?? null;
  if (!label && !panelTable && !challenge && nearTownGag && !talking) label = nearTownGag.label;
  if (talking || modalOpen || closeBoard) label = "";
  if (label) {
    if (promptBtn.dataset.label !== label) {
      promptBtn.dataset.label = label;
      const chat = nearTable && nearDealer() ? ` <span class="pr-alt">chat <kbd>T</kbd></span>` : "";
      promptBtn.innerHTML = `${label} <kbd>E</kbd>${chat}`;
    }
    promptBtn.classList.add("on");
  } else promptBtn.classList.remove("on");
}

function interact() {
  if (myCarId()) return net.send({ t: "car_exit" });
  if (talking || closeBoard) return;
  if (!nearTable && !nearBoard && !nearBank && inShowroom && !panelTable && !modalOpen && !challenge) return openShowroom();
  if (!nearTable && !nearBoard && !nearBank && !nearExtra && nearTownGag && !nearCar && !panelTable && !modalOpen && !challenge) {
    playSound("click");
    return toast(nearTownGag.onUse());
  }
  if (!nearTable && !nearBoard && !nearBank && nearCar && !panelTable && !modalOpen && !challenge) return net.send({ t: "car_enter", car: nearCar.id });
  if (!nearTable && nearBoard && !panelTable && !modalOpen && !challenge) return openBoard();
  if (!nearTable && nearBank && !panelTable && !modalOpen && !challenge) return openBank();
  if (!nearTable && nearTalker && !panelTable && !modalOpen && !challenge) return talkTo(nearTalker);
  if (!nearTable && !nearBoard && !nearBank && nearExtra && !panelTable && !modalOpen && !challenge) return net.send({ t: "interact", id: nearExtra.id });
  if (panelTable || modalOpen || challenge || !nearTable || net.state.phase === "gameover") return;
  const id = nearTable.id;
  net.send({ t: "sit", table: id }); // server says "Table full: you can watch" if there's no seat
  openPanel(id);
}

function openPanel(id: string) {
  panelTable = id;
  input.reset();
  playSound("click");
  const kind = TABLES.find((t) => t.id === id)?.kind;
  const open = kind === "machine" ? openMachinePanel : kind === "horses" ? openHorsePanel : kind === "poker" ? openPokerPanel : openTablePanel;
  const close = open(uiRoot, id, net);
  const finish = () => {
    if (!panelTable) return;
    panelTable = null;
    panelClose = null;
    if (mySeat()) net.send({ t: "stand" });
    observer.disconnect();
  };
  panelClose = () => {
    close();
    finish();
  };
  // The panel's own close button removes it from the page: notice and clean up.
  const observer = new MutationObserver(() => {
    if (!uiRoot.querySelector(".tp-panel, .mp-panel, .hp-panel, .pk-panel")) finish();
  });
  observer.observe(uiRoot, { childList: true, subtree: true });
}

promptBtn.addEventListener("click", interact);
addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.code === "KeyE") interact();
  if (e.code === "Space" && net && !panelTable && !modalOpen && !talking && !challenge && !mySeat()) {
    e.preventDefault();
    me.jump();
  }
  if (e.code === "KeyF" && !e.repeat) throwPunch();
  if (e.code === "KeyG" && !e.repeat) grabOrThrow();
  if (carriedBy() && ["Space", "KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) struggle();
  if (e.code === "KeyT" && !talking && !panelTable) {
    const d = nearDealer();
    if (d) talkTo(d);
  }
});

// ---- car dealership ----

function openShowroom() {
  if (net.state.phase !== "playing") return toast("The dealership opens when the run starts.");
  input.reset();
  input.releaseMouse();
  playSound("click");
  dealershipUi = openDealership(uiRoot, net, () => {
    dealershipUi = null;
    closeBoard = null;
  }, {
    onPreview: (model, color) => {
      dealership.showcase.clear();
      dealership.showcase.add(createCarMesh(model, color, quality).root);
    },
    onSay: (text) => dealership.say(text),
  });
  closeBoard = () => dealershipUi?.close();
}

// ---- piggy bank ----

function openBank() {
  if (net.state.phase !== "playing") return toast("The bank opens when the run starts.");
  input.reset();
  input.releaseMouse();
  playSound("click");
  bankPanel = openBankPanel(uiRoot, net, () => {
    bankPanel = null;
    closeBoard = null;
  });
  closeBoard = () => bankPanel?.close();
}

// ---- punching ----

let myKoUntil = 0;
let lastPunch = 0;
const koOverlay = document.createElement("div");
koOverlay.className = "ll-ko";
koOverlay.style.cssText = "position:fixed;inset:0;display:none;place-items:center;z-index:15;pointer-events:none;background:radial-gradient(ellipse at center, rgba(27,15,46,0.15) 30%, rgba(27,15,46,0.75));font:900 44px 'Bowlby One',system-ui,sans-serif;color:#fff1d6;text-shadow:4px 4px 0 #1b0f2e;text-align:center;letter-spacing:1px";
document.body.append(koOverlay);
const knockedOut = () => myKoUntil > 0;

function throwPunch() {
  if (!net || knockedOut() || challenge || mySeat() || panelTable || modalOpen || talking || closeBoard) return;
  const now = performance.now();
  if (now - lastPunch < PUNCH_COOLDOWN_MS) return;
  lastPunch = now;
  // Pick the closest awake player in front of you (generous cone), and turn to face them.
  const fx = Math.sin(me.ry), fz = Math.cos(me.ry);
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const [id, r] of remotes) {
    if (r.koUntil > 0) continue;
    const dx = r.avatar.root.position.x - me.x, dz = r.avatar.root.position.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d > PUNCH_RANGE + 0.2 || d < 0.01) continue;
    if ((dx * fx + dz * fz) / d < 0.2 && d > 0.9) continue;
    if (!best || d < best.d) best = { id, d, dx, dz };
  }
  const npc = nearNpc(PUNCH_RANGE + 0.3, true);
  if (npc && (!best || npc.d < best.d)) best = npc;
  myAvatar.punch();
  if (!best) return playSound("whoosh");
  me.ry = Math.atan2(best.dx, best.dz);
  net.send({ t: "punch", target: best.id });
}

// ---- picking people up ----

/** carrier id -> carried id */
const carries = new Map<string, string>();
const carriedBy = (id = net?.myId): string | null => {
  for (const [c, v] of carries) if (v === id) return c;
  return null;
};
let lastStruggle = 0;
const npcKo = new Map<string, number>(); // npc id -> server time it wakes
const isNpc = (id: string) => id.startsWith("npc:");
const npcOf = (target: string) => props.npcs.find((n) => `npc:${n.id}` === target);
const npcHeld = (id: string) => [...carries.values()].includes(`npc:${id}`);
function npcSay(target: string, gag: NpcGag) {
  const n = npcOf(target);
  const line = n && npcLine(n.id, gag);
  if (n && line) n.say(line);
}
/** Closest NPC in reach that isn't being held (and optionally isn't knocked out). */
function nearNpc(range: number, awakeOnly: boolean) {
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const n of props.npcs) {
    if (npcHeld(n.id) || (awakeOnly && (npcKo.get(n.id) ?? 0) > net.serverNow())) continue;
    const dx = n.x - me.x, dz = n.z - me.z, d = Math.hypot(dx, dz);
    if (d <= range && (!best || d < best.d)) best = { id: `npc:${n.id}`, d, dx, dz };
  }
  return best;
}

function grabOrThrow() {
  if (!net || knockedOut() || challenge || mySeat() || panelTable || modalOpen || talking || closeBoard || carriedBy()) return;
  if (carries.has(net.myId)) {
    net.send({ t: "grab" }); // throw
    return;
  }
  let best: { id: string; d: number; dx: number; dz: number } | null = null;
  for (const [id, r] of remotes) {
    if (carriedBy(id) || carries.has(id)) continue;
    const dx = r.avatar.root.position.x - me.x, dz = r.avatar.root.position.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d <= GRAB_RANGE + 0.2 && (!best || d < best.d)) best = { id, d, dx, dz };
  }
  const npc = nearNpc(GRAB_RANGE + 0.3, false);
  if (npc && (!best || npc.d < best.d)) best = npc;
  if (!best) return toast("Nobody close enough to pick up.");
  me.ry = Math.atan2(best.dx, best.dz);
  net.send({ t: "grab", target: best.id });
}

function struggle() {
  const now = performance.now();
  if (now - lastStruggle < 130) return;
  lastStruggle = now;
  net.send({ t: "struggle" });
  myAvatar.hit();
}

function onGrab(m: Extract<ServerMsg, { t: "grab" }>) {
  carries.set(m.by, m.target);
  avatarOf(m.by)?.setCarrying?.(true);
  playSound("whoosh");
  if (isNpc(m.target)) {
    props.physics.setHeld(m.target.slice(4), true);
    npcKo.delete(m.target.slice(4));
    npcSay(m.target, "grab");
    if (m.by === net.myId) toast("Press G to throw them.");
    return;
  }
  avatarOf(m.target)?.setCarried?.(true);
  if (m.target === net.myId) {
    if (panelClose) panelClose();
    if (talking) talking.close();
    toast("You've been picked up! Mash SPACE or WASD to wriggle free.");
  } else if (m.by === net.myId) toast("Press G to throw them.");
}

function onRelease(m: Extract<ServerMsg, { t: "release" }>) {
  for (const [c, v] of carries) if (v === m.target) { carries.delete(c); avatarOf(c)?.setCarrying?.(false); }
  if (isNpc(m.target)) {
    props.physics.drop(m.target.slice(4), m.x, m.z, m.thrown);
    if (m.thrown) playSound("flop");
    npcSay(m.target, m.thrown ? "thrown" : "dropped");
    return;
  }
  const a = avatarOf(m.target);
  a?.setCarried?.(false);
  if (m.thrown) { a?.flop(); playSound("flop"); }
  if (m.target === net.myId) {
    me.x = m.x;
    me.z = m.z;
    me.vx = me.vz = 0;
  } else {
    const r = remotes.get(m.target);
    if (r) {
      r.buf = [[net.serverNow(), m.x, m.z, r.buf[r.buf.length - 1]?.[3] ?? 0]];
      r.avatar.root.position.set(m.x, 0, m.z);
    }
  }
}

/** Stick carried players over their carrier's head (runs after everyone is positioned). */
function placeCarried() {
  for (const [c, v] of carries) {
    const ca = avatarOf(c);
    if (ca && isNpc(v)) {
      const o = props.physics.obj(v.slice(4));
      if (o) {
        o.position.set(ca.root.position.x, ca.root.position.y + ca.height + 0.1, ca.root.position.z);
        o.rotation.set(Math.sin(performance.now() / 90) * 0.15, ca.root.rotation.y + Math.PI / 2, Math.PI / 2);
      }
      continue;
    }
    const va = avatarOf(v);
    if (!ca || !va) continue;
    va.root.position.set(ca.root.position.x, ca.root.position.y + ca.height + 0.15, ca.root.position.z);
    va.root.rotation.y = ca.root.rotation.y + Math.PI / 2;
    if (v === net.myId) {
      me.x = ca.root.position.x;
      me.z = ca.root.position.z;
    }
  }
}

function onPunch(m: Extract<ServerMsg, { t: "punch" }>) {
  if (m.by === net.myId) achieve({ type: "punched", ko: m.ko });
  if (m.target === net.myId) achieve({ type: "got_punched", ko: m.ko });
  avatarOf(m.by)?.punch();
  const victim = avatarOf(m.target);
  victim?.hit();
  const nearMe = m.by === net.myId || m.target === net.myId || (victim && Math.hypot(victim.root.position.x - me.x, victim.root.position.z - me.z) < 14);
  if (nearMe) playSound(m.ko ? "ko" : "punch");
  if (m.target === net.myId) {
    me.vx += m.dx * 7;
    me.vz += m.dz * 7;
    juice.shake(m.ko ? 0.6 : 0.3, m.ko ? 0.5 : 0.25);
    if (m.ko) {
      myKoUntil = m.koUntil;
      myAvatar.setKO(true);
      if (panelClose) panelClose();
      if (talking) talking.close();
    }
  } else {
    const r = remotes.get(m.target);
    if (r && m.ko) {
      r.koUntil = m.koUntil;
      r.avatar.setKO(true);
    }
  }
}

function onWake(m: Extract<ServerMsg, { t: "wake" }>) {
  if (isNpc(m.id)) {
    npcKo.delete(m.id.slice(4));
    npcSay(m.id, "wake");
    return;
  }
  if (m.id === net.myId) {
    myKoUntil = 0;
    myAvatar.setKO(false);
    me.x = m.x;
    me.z = m.z;
    me.vx = me.vz = 0;
    koOverlay.style.display = "none";
    toast("You wake up at the entrance with a headache.");
    return;
  }
  const r = remotes.get(m.id);
  if (!r) return;
  r.koUntil = 0;
  r.avatar.setKO(false);
  r.buf = [[net.serverNow(), m.x, m.z, Math.PI]];
}

function updateKO() {
  if (!knockedOut()) return;
  const left = Math.max(0, Math.ceil((myKoUntil - net.serverNow()) / 1000));
  koOverlay.style.display = "grid";
  koOverlay.innerHTML = `<div>KNOCKED OUT<div style="font:800 18px Nunito,system-ui,sans-serif;margin-top:8px;text-shadow:2px 2px 0 #1b0f2e">Waking up at the entrance in ${left}…</div></div>`;
}

// ---- challenges ----

function openBoard() {
  if (closeBoard || challenge || panelTable || modalOpen) return;
  if (net.state.phase !== "playing") return toast("Jobs open once the round starts.");
  input.reset();
  input.releaseMouse();
  playSound("click");
  const done = () => {
    closeBoard?.();
    closeBoard = null;
  };
  closeBoard = openJobBoard(uiRoot, net, {
    onPick: (kind) => {
      done();
      const info = net.challenges.find((c) => c.kind === kind);
      if (info && info.readyAt > net.serverNow()) {
        toast(`${CHALLENGE_NAMES[kind]} is recharging: ${Math.ceil((info.readyAt - net.serverNow()) / 1000)} s`);
        return;
      }
      net.send({ t: "challenge_start", kind });
    },
    onClose: done,
  });
}

function beginChallenge(kind: ChallengeKind, token: string, seed: number, emergency: boolean) {
  const returnTo = { x: me.x, z: me.z + 2.2 };
  input.reset();
  challengeHud.innerHTML = "";
  challengeHud.classList.add("on");
  const ctx = {
    scene,
    player: { x: ARENA.spawn.x, z: ARENA.spawn.z, ry: Math.PI / 2, speed: 0 },
    input: moveInput,
    seed,
    emergency,
    hud: challengeHud,
    onFlop: () => {
      myAvatar.flop();
      playSound("flop");
    },
  };
  const run = startChallenge(kind, ctx);
  cam.yaw = ctx.player.ry + Math.PI; // start behind the runner
  cam.snap = true;
  challenge = { kind, token, run, returnTo };
  challengeCtx = ctx;
  announce(emergency ? "Emergency challenge! Don't mess this up!" : CHALLENGE_NAMES[kind]);
}
let challengeCtx: { player: { x: number; z: number; ry: number; speed: number } } | null = null;

function endChallenge(send: boolean) {
  if (!challenge) return;
  const { kind, token, run, returnTo } = challenge;
  if (send) net.send({ t: "challenge_end", kind, token, score: run.score });
  run.dispose();
  challenge = null;
  hud?.setActiveObjective(null);
  challengeCtx = null;
  challengeHud.classList.remove("on");
  challengeHud.innerHTML = "";
  me.x = returnTo.x;
  me.z = returnTo.z;
  me.vx = me.vz = 0;
  portalCooldown = 3;
}

// ---- server messages → 3D ----

const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)];
const lastPhase = new Map<string, string>();
const cardCounts = new Map<string, number>();

/** Extra 3D renderers for newer table kinds (machines, horses, poker) register here. */
const tableViews: ((t: Table) => void)[] = [
  (t) => {
    if (t.kind === "machine") machines3d.apply(t, net.serverNow());
    else if (t.kind === "horses") horseTrack.apply(t);
    else if (t.kind === "poker") poker3d.apply(t);
  },
];

function applyTable(t: Table) {
  for (const view of tableViews) view(t);
  if (t.kind === "roulette") {
    casino.setRoulette(t.id, t.phase, t.result, t.deadline, net.serverNow());
    if (t.phase === "spinning" && lastPhase.get(t.id) !== "spinning") playSound("spin");
  } else if (t.kind === "blackjack") {
    const count = t.seats.reduce((n, s) => n + s.cards.length, t.dealer.length);
    if (count > (cardCounts.get(t.id) ?? 0)) cardDeal();
    cardCounts.set(t.id, count);
    casino.setBlackjackCards(t.id, t.seats.map((s) => s.cards), t.dealer);
  }
  reactToTable(t);
}

// ---- dealers react to what happens at their table ----

const lastMachineAt = new Map<string, number>();
let lastSeat: string | null = null;
let teamStreak = 0;
let danger = false;
let wasBroke = false;
const winStreak = { n: 0 };
const iAmAt = (id: string) => mySeat()?.table === id;

/** Dealers with a body speak in a 3D bubble; machine attendants talk through a toast when you're playing there. */
function dealerSpeak(tableId: string, text: string) {
  const kind = TABLES.find((t) => t.id === tableId)?.kind;
  if (kind === "blackjack" || kind === "roulette") casino.dealerSay(tableId, text);
  else if (iAmAt(tableId) || panelTable === tableId) {
    const who = dealerFor(tableId, TABLES.find((t) => t.id === tableId)?.game ?? "");
    toast(who ? `${who.name}: “${text}”` : text);
  }
}

function react(t: Table, ev: DealerEvent, amount?: number, payout?: number) {
  const spot = TABLES.find((s) => s.id === t.id);
  const line = dealerReact(t.id, spot?.game ?? "", ev, { ...dialogueCtx(), amount, payout, streak: winStreak.n });
  if (line) dealerSpeak(t.id, line);
}

/** Achievements for one of MY bets settling: played + win/loss/push (amounts are net). */
function myResult(game: string, stake: number, back: number) {
  achieve({ type: "played", game });
  if (back > stake) achieve({ type: "win", game, amount: back - stake });
  else if (back < stake) achieve({ type: "loss", game, amount: stake - back });
  else achieve({ type: "push", game });
}

/** Win, big win or loss for one stake, keeping the team's streak. */
function outcome(t: Table, stake: number, back: number) {
  if (back > stake) winStreak.n++;
  else if (back < stake) winStreak.n = 0;
  const ev: DealerEvent = back === stake ? "push" : back <= 0 ? "lose" : back >= stake * 10 ? "jackpot" : back >= stake * 5 || winStreak.n >= 3 ? "bigwin" : back > stake ? "win" : "lose";
  react(t, ev, stake, back);
}

function reactToTable(t: Table) {
  if (t.kind === "machine") {
    const last = t.last;
    if (!last || last.at === lastMachineAt.get(t.id)) return;
    const first = !lastMachineAt.has(t.id);
    lastMachineAt.set(t.id, last.at);
    if (first) return; // don't comment on results from before we arrived
    if (last.playerId === net.myId) myResult(last.detail.game, last.amount, last.payout);
    if (last.detail.game === "crash" && last.payout === 0) react(t, "bust", last.amount, 0);
    else outcome(t, last.amount, last.payout);
    return;
  }
  const prev = lastPhase.get(t.id);
  if (prev === t.phase) return;
  lastPhase.set(t.id, t.phase);
  if (!prev) return;
  if (t.kind === "blackjack") {
    if (t.phase === "betting") react(t, "bet");
    else if (t.phase === "playing") react(t, "deal");
    else if (t.phase === "payout") {
      const seats = t.seats.filter((s) => s.playerId && s.bet > 0);
      if (!seats.length) return;
      const s = seats.find((x) => x.playerId === net.myId) ?? seats[0];
      const back = s.payout ?? 0;
      if (s.playerId === net.myId) {
        if (s.cards.length === 2 && handValue(s.cards) === 21) achieve({ type: "blackjack" });
        myResult("blackjack", s.bet, back);
      }
      if (s.cards.length === 2 && handValue(s.cards) === 21 && back > s.bet) react(t, "blackjack", s.bet, back);
      else if (handValue(s.cards) > 21) react(t, "bust", s.bet, 0);
      else outcome(t, s.bet, back);
    }
  } else if (t.kind === "roulette") {
    if (t.phase === "betting") react(t, "bet");
    else if (t.phase === "spinning") react(t, "deal");
    else if (t.phase === "result" && t.bets.length) {
      const stake = t.bets.reduce((n, b) => n + b.amount, 0);
      const back = Object.values(t.payouts).reduce((n, v) => n + v, 0);
      mySettle(t.kind, t.bets, t.payouts);
      outcome(t, stake, back);
    }
  } else if (t.kind === "poker") {
    if (t.phase === "deciding") react(t, "deal");
    else if (t.phase === "showdown") {
      const s = t.seats.find((x) => x.playerId === net.myId && x.ante > 0) ?? t.seats.find((x) => x.playerId && x.ante > 0);
      if (!s) return;
      if (s.playerId === net.myId) myResult("poker", s.ante + s.call, s.status === "folded" ? 0 : (s.payout ?? 0));
      if (s.status === "folded") react(t, "fold", s.ante, 0);
      else outcome(t, s.ante + s.call, s.payout ?? 0);
    }
  } else if (t.kind === "horses") {
    if (t.phase === "racing") react(t, "deal");
    else if (t.phase === "result" && t.bets.length) {
      const stake = t.bets.reduce((n, b) => n + b.amount, 0);
      const back = Object.values(t.payouts).reduce((n, v) => n + v, 0);
      mySettle(t.kind, t.bets, t.payouts);
      outcome(t, stake, back);
    }
  }
}

/** Roulette / horses: my total stake vs my payout this spin or race. */
function mySettle(game: string, bets: { playerId: string; amount: number }[], payouts: Record<string, number>) {
  const stake = bets.filter((b) => b.playerId === net.myId).reduce((n, b) => n + b.amount, 0);
  if (stake > 0) myResult(game, stake, payouts[net.myId] ?? 0);
}

function onMessage(m: ServerMsg) {
  switch (m.t) {
    case "join":
      addRemote(m.player);
      break;
    case "leave":
      removeRemote(m.id);
      break;
    case "player": {
      const p = m.player;
      if (p.id === net.myId) {
        if (!p.inCar && wasInCar) {
          // Got out: stand where the server put us, beside the car.
          me.x = p.x;
          me.z = p.z;
          me.vx = me.vz = 0;
          resetChaseCamera(camera);
          cam.snap = true;
        }
        wasInCar = !!p.inCar;
        if (p.seat) {
          const spot = TABLES.find((t) => t.id === p.seat!.table);
          const seat = spot?.seats[p.seat.seat];
          if (spot && seat) {
            me.x = seat.x;
            me.z = seat.z;
            me.vx = me.vz = 0;
            me.face(spot.x, spot.z);
            const t = net.state.tables.find((x) => x.id === spot.id);
            if (t && lastSeat !== spot.id) react(t, "sit");
            if (lastSeat !== spot.id) seatTurn = 0.8;
          }
        } else if (lastSeat) {
          const t = net.state.tables.find((x) => x.id === lastSeat);
          if (t) react(t, "leave");
        }
        lastSeat = p.seat?.table ?? null;
        break;
      }
      const r = remotes.get(p.id);
      if (!r) addRemote(p);
      else {
        r.avatar.setLook(p.look);
        r.plate.set(p.name, p.level);
        r.plate.setDim(!p.connected);
      }
      break;
    }
    case "car":
      vehicles.apply(m.car, m.gone);
      dealershipUi?.update();
      break;
    case "honk":
      vehicles.honk(m.car);
      break;
    case "snap":
      if (m.cars) vehicles.snap(m.serverTime, m.cars);
      for (const p of m.players) {
        const r = remotes.get(p.id);
        if (!r) continue;
        r.buf.push([m.serverTime, p.x, p.z, p.ry]);
        if (r.buf.length > 12) r.buf.shift();
        if (p.anim !== r.anim) {
          r.anim = p.anim;
          r.avatar.setAnim(p.anim);
        }
      }
      break;
    case "table":
      applyTable(m.table);
      break;
    case "wallet": {
      if (m.delta === 0) break;
      achieve({ type: "wallet", money: m.money });
      const who = m.by ? avatarOf(m.by) : undefined;
      if (who && m.delta > 0) {
        effects.coinBurst(who.root.position.clone().setY(2), Math.min(60, 8 + Math.round(m.delta / 25)));
        if (m.delta >= 1000) effects.confetti(who.root.position.clone().setY(2.5));
      }
      // Money moments: a pop for every change, a full celebration (or an OOF) for big ones.
      const isStake = /bet|ante|stake|call|bank/i.test(m.reason);
      if (/bank/i.test(m.reason)) { bank.poke(); playSound("coin"); }
      let sx: number | undefined, sy: number | undefined;
      if (who) {
        const v = who.root.position.clone().setY(2.2).project(camera);
        if (v.z < 1) {
          sx = ((v.x + 1) / 2) * innerWidth;
          sy = ((1 - v.y) / 2) * innerHeight;
        }
      }
      juice.moneyPop(m.delta, sx, sy);
      if (m.delta >= 500 && loadSettings().winScreens) juice.bigWin(m.delta, m.reason);
      else if (m.delta <= -500 && !isStake && loadSettings().winScreens) juice.bigLoss(-m.delta, m.reason);
      else if (m.delta < 0 && !isStake) juice.shake(0.25, 0.3);
      if (m.delta > 0) {
        teamStreak++;
        if (teamStreak >= 2) juice.streak(teamStreak);
      } else if (!isStake) teamStreak = 0;
      if (m.delta >= 500) crowdCheer();
      else if (m.delta <= -500) crowdGroan();
      if (m.by === net.myId && !m.reason.toLowerCase().includes("bet")) {
        myAnim = m.delta > 0 ? "cheer" : "sad";
        myAvatar.setAnim(myAnim);
        reactUntil = performance.now() + 1600;
      }
      break;
    }
    case "challenge_go":
      jobEmergency = m.emergency;
      beginChallenge(m.kind, m.token, m.seed, m.emergency);
      break;
    case "challenge_result":
      if (m.reward > 0) avatarOf(m.by)?.emote("💰");
      if (m.by === net.myId) achieve({ type: "job_done", kind: m.kind, reward: m.reward, emergency: jobEmergency, score: m.score });
      break;
    case "chat":
      avatarOf(m.id)?.say(m.text);
      break;
    case "emote":
      avatarOf(m.id)?.emote(m.emoji);
      break;
    case "punch":
      onPunch(m);
      break;
    case "wake":
      onWake(m);
      break;
    case "grab":
      onGrab(m);
      break;
    case "interact": {
      const it = extras.interactables.find((x) => x.id === m.id);
      if (!it) break;
      const line = it.onUse();
      const who = m.by === net.myId ? null : net.state.players.find((p) => p.id === m.by)?.name ?? "Someone";
      if (!who) toast(line);
      else if (Math.hypot(it.x - me.x, it.z - me.z) < 12) toast(`${who}: ${it.label.toLowerCase()}. ${line}`);
      break;
    }
    case "release":
      onRelease(m);
      break;
    case "event":
      if (m.event) {
        achieve({ type: "casino_event", kind: m.event.kind });
        toast(`${m.event.name}: ${m.event.blurb}`);
        playSound("spin");
      }
      break;
    case "state":
      bankPanel?.update();
      if (m.state.savings > 0) achieve({ type: "savings", amount: m.state.savings });
      if (m.state.phase === "playing" && lastRound > 0 && m.state.round > lastRound) achieve({ type: "round_cleared", round: m.state.round - 1 });
      lastRound = m.state.phase === "playing" ? m.state.round : 0;
      if (m.state.phase !== "playing") bankPanel?.close();
      if (m.state.phase !== "playing") {
        if (challenge) endChallenge(false);
        if (panelClose) panelClose();
      }
      if (m.state.phase === "gameover" && lastRunPhase === "playing") {
        // Permanent progression between runs: XP for rounds survived and challenges done unlocks cosmetics.
        achieve({ type: "run_over", reason: m.state.endReason, round: m.state.round });
        // Levels only show on nameplates now; cosmetics unlock via achievements / lucky chips.
        const { levels } = addXp(profile, m.state.round * 40 + m.state.stats.challenges * 15);
        myPlate.set(profile.name, profile.level);
        net.send({ t: "profile", name: profile.name, look: profile.look, level: profile.level });
        if (levels) setTimeout(() => toast(`⭐ Level ${profile.level}!`), 1500);
        if (m.state.round > profile.bestNight) {
          profile.bestNight = m.state.round;
          saveProfile(profile);
        }
      }
      lastRunPhase = m.state.phase;
      if (m.state.phase === "gameover") {
        myAvatar.flop();
        for (const r of remotes.values()) r.avatar.flop();
      }
      break;
    case "error":
      toast(m.msg);
      break;
  }
}

function toast(text: string) {
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  $("toasts").appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ---- performance: dynamic resolution + optional FPS counter ----

let shadowFrame = 0;
const perfState = { frames: 0, since: performance.now(), slow: 0, fast: 0 };
const fpsEl = document.createElement("div");
fpsEl.style.cssText = "position:fixed;left:8px;bottom:56px;z-index:30;font:700 12px ui-monospace,monospace;color:#fff1d6;background:#1b0f2ecc;padding:3px 6px;pointer-events:none;display:none";
document.body.append(fpsEl);
const debug = params.has("debug");
// Test hook for automated browser checks (?debug=1 only).
if (debug) (window as unknown as { __ll: unknown }).__ll = { me, remotes, extras, props, vehicles, get carries() { return carries; }, get cam() { return cam; }, get net() { return net; }, get ko() { return myKoUntil; } };
function applySettings() {
  fpsEl.style.display = settings.showFps || debug ? "block" : "none";
  LOOK_SCALE.v = settings.lookSensitivity * (settings.invertY ? -1 : 1);
  setVolumes(settings.masterVolume, settings.musicVolume, settings.sfxVolume);
  setSfxVolume(settings.masterVolume * settings.sfxVolume);
  pixelRatio = Math.min(pixelRatio, maxRatio());
  renderer.setPixelRatio(pixelRatio);
}
const LOOK_SCALE = { v: 1 };
onSettingsChange((s) => {
  Object.assign(settings, s);
  applySettings();
});

function perf(now: number) {
  const p = perfState;
  p.frames++;
  const span = now - p.since;
  if (span < 1000) return;
  const fps = (p.frames * 1000) / span;
  p.frames = 0;
  p.since = now;
  // Drop resolution after 2 slow seconds, raise it again after 5 smooth ones.
  if (fps < 45) {
    p.slow++;
    p.fast = 0;
  } else if (fps > 58) {
    p.fast++;
    p.slow = 0;
  }
  if (p.slow >= 2 && pixelRatio > 0.6) {
    pixelRatio = Math.max(0.6, pixelRatio - 0.15);
    renderer.setPixelRatio(pixelRatio);
    p.slow = 0;
  } else if (p.fast >= 5 && pixelRatio < maxRatio()) {
    pixelRatio = Math.min(maxRatio(), pixelRatio + 0.1);
    renderer.setPixelRatio(pixelRatio);
    p.fast = 0;
  }
  if (fpsEl.style.display !== "none") {
    const i = renderer.info.render;
    fpsEl.textContent = `${fps.toFixed(0)} fps · ${i.calls} draws · ${(i.triangles / 1000).toFixed(0)}k tris · res ${pixelRatio.toFixed(2)}`;
  }
}

// ---- main loop ----

let last = performance.now();
let moveTimer = 0;
let lastSent = "";
let lastStepPhase = 0;
const camTarget = new Vector3(me.x, 1.5, me.z);
const camPos = new Vector3();
const moveInput = { x: 0, y: 0 };
/** Third-person orbit camera. yaw 0 = camera south of the player looking north (into the casino). */
const cam = { yaw: 0, pitch: 0.28, dist: 4.6, snap: true };
const LOOK_SPEED = 0.0042;
/** Seconds left to swing the camera round to face the table you just sat at. */
let seatTurn = 0;

function updateLook(dt: number) {
  const [dx, dy] = input.takeLook();
  cam.yaw -= dx * LOOK_SPEED * Math.abs(LOOK_SCALE.v);
  cam.pitch = Math.min(1.1, Math.max(0.05, cam.pitch + dy * LOOK_SPEED * LOOK_SCALE.v));
  input.idleLook += dt;
}

function placeCamera(dt: number) {
  const mine = net && myCarId() ? vehicles.myCar() : null;
  if (mine) {
    const st = vehicles.state(mine.id);
    chaseCamera(camera, mine, dt, 0, st ? carSpec(st.model)?.length : undefined);
    camTarget.set(mine.x, 1.55, mine.z);
    cam.yaw = mine.ry + Math.PI;
    return;
  }
  const seat = net ? mySeat() : null;
  const table = seat ? TABLES.find((x) => x.id === seat.table) : null;
  let pitch = cam.pitch;
  let dist = cam.dist * (camera.aspect < 1 ? 1.25 : 1);
  let px = me.x, pz = me.z, py = 1.55;
  if (challenge) {
    // Jobs have walls and corridors: look down over them from a bit higher.
    pitch = Math.max(pitch, 0.7);
    dist = Math.max(dist, 6);
  }
  if (table) {
    // Seated: over your shoulder towards the table, a bit higher so the felt is readable.
    const want = Math.atan2(me.x - table.x, me.z - table.z);
    if (seatTurn > 0) {
      seatTurn = Math.max(0, seatTurn - dt);
      cam.yaw += Math.atan2(Math.sin(want - cam.yaw), Math.cos(want - cam.yaw)) * Math.min(1, dt * 5);
    }
    px = me.x + (table.x - me.x) * 0.45;
    pz = me.z + (table.z - me.z) * 0.45;
    py = 1.1;
    pitch = Math.max(pitch, 0.55);
    dist = Math.max(dist, 3.2 + table.r);
  }
  if (!net) cam.yaw += dt * 0.06; // slow orbit behind the title screen
  const k = cam.snap ? 1 : Math.min(1, dt * 10);
  cam.snap = false;
  camTarget.x += (px - camTarget.x) * k;
  camTarget.y += (py - camTarget.y) * k;
  camTarget.z += (pz - camTarget.z) * k;

  // Keep the camera inside the room (or the arena) so it never looks through a wall.
  // Outdoors there's no room to stay inside: only keep the camera above the ground.
  const outdoors = !challenge && !isIndoors(camTarget.x, camTarget.z);
  const b = challenge ? { minX: ARENA.minX - 5, maxX: ARENA.maxX + 5, minZ: ARENA.minZ - 5, maxZ: ARENA.maxZ + 5, top: 30 } : outdoors ? { minX: -1e4, maxX: 1e4, minZ: -1e4, maxZ: 1e4, top: 1e4 } : { ...FLOOR, top: 5.6 };
  const ox = Math.sin(cam.yaw) * Math.cos(pitch);
  const oy = Math.sin(pitch);
  const oz = Math.cos(cam.yaw) * Math.cos(pitch);
  let d = dist;
  const m = 0.35;
  if (ox > 0) d = Math.min(d, (b.maxX - m - camTarget.x) / ox);
  if (ox < 0) d = Math.min(d, (b.minX + m - camTarget.x) / ox);
  if (oz > 0) d = Math.min(d, (b.maxZ + (challenge ? -m : 2.0) - camTarget.z) / oz);
  if (oz < 0) d = Math.min(d, (b.minZ + m - camTarget.z) / oz);
  if (oy > 0) d = Math.min(d, (b.top - camTarget.y) / oy);
  d = Math.max(0.8, d);
  camPos.set(camTarget.x + ox * d, Math.max(0.35, camTarget.y + oy * d), camTarget.z + oz * d);
  camera.position.copy(camPos);
  camera.lookAt(camTarget.x, camTarget.y + 0.15, camTarget.z);
}
let hud: ReturnType<typeof createHud> | null = null;

function frame(now: number) {
  const rawDt = Math.min(0.05, (now - last) / 1000);
  const dt = rawDt * juice.timeScale;
  last = now;
  const t = now / 1000;

  if (net) {
    input.enabled = !panelTable && !modalOpen && !talking && !closeBoard;
    jumpBtn?.classList.toggle("on", input.enabled && !challenge && !mySeat());
    if (!input.enabled) input.releaseMouse();
    input.update();
    updateLook(dt);
    // Movement is relative to where the camera looks: W = away from the camera.
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    moveInput.x = input.x * cy + input.y * sy;
    moveInput.y = -input.x * sy + input.y * cy;

    if (challenge && challengeCtx) {
      challenge.run.update(dt);
      hud?.setActiveObjective(challenge.run.objective, challenge.kind);
      const p = challengeCtx.player;
      me.x = p.x;
      me.z = p.z;
      me.ry = p.ry;
      me.speed = p.speed;
      if (challenge.run.done) endChallenge(true);
      promptBtn.classList.remove("on");
    } else if (myCarId()) {
      // In a car: the car moves us (driver steers it, passengers ride along).
      const mine = vehicles.myCar();
      vehicles.update(dt, mine && !closeBoard && !talking ? readDrive() : undefined);
      const seat = vehicles.seatPosition(myCarId()!, net.myId);
      if (seat) {
        me.x = seat.x;
        me.z = seat.z;
        me.ry = seat.ry;
      }
      me.speed = 0;
      const hit = vehicles.takeImpact();
      if (hit > 4) juice.shake(Math.min(0.6, hit * 0.03), 0.25);
      findNear();
    } else if (!mySeat()) {
      me.sprint = input.sprint;
      updateKO();
      if (knockedOut() || carriedBy()) me.speed = 0;
      else if (!panelTable && !modalOpen && !talking) me.update(dt, moveInput.x, moveInput.y);
      else me.speed = 0;
      updateTalkers(dt, now);
      const solids = props.npcs.filter((n) => !npcHeld(n.id)).map((n) => ({ x: n.x, z: n.z, r: 0.45 }));
      if (!isIndoors(me.x, me.z)) for (const c of townLife.solids(me.x, me.z, 4)) solids.push({ x: c.x, z: c.z, r: c.r });
      me.setExtraSolids(solids);
      if (input.takeJump() && !knockedOut()) me.jump();
      if (!knockedOut()) findNear();
      else promptBtn.classList.remove("on");
    } else {
      me.speed = 0;
      findNear();
    }

    if (!myCarId()) vehicles.update(dt);
    if (now > reactUntil) {
      const want: Anim = mySeat() || myCarId() ? "sit" : me.speed > 0.3 ? "walk" : "idle";
      if (want !== myAnim) {
        myAnim = want;
        myAvatar.setAnim(want);
      }
    }
    const mySeatPos = myCarId() ? vehicles.seatPosition(myCarId()!, net.myId) : null;
    myAvatar.root.position.set(me.x, mySeatPos ? mySeatPos.y : challenge ? 0 : me.y, me.z);
    myAvatar.root.rotation.y = me.ry;
    myAvatar.setLean?.(challenge ? 0 : -me.lean);
    myAvatar.setAirborne?.(challenge ? 0 : me.y);
    myAvatar.update(dt, me.speed);

    moveTimer -= dt;
    if (moveTimer <= 0) {
      moveTimer = 1 / 12;
      const key = `${me.x.toFixed(2)},${me.z.toFixed(2)},${me.ry.toFixed(2)},${myAnim}`;
      if (key !== lastSent && !knockedOut() && !carriedBy() && !myCarId()) {
        lastSent = key;
        net.send({ t: "move", x: me.x, z: me.z, ry: me.ry, anim: myAnim });
      }
    }

    // Remote players are drawn ~130 ms in the past, between snapshots, for smooth movement.
    const renderTime = net.serverNow() - 130;
    for (const [rid, r] of remotes) {
      const b = r.buf;
      let [, x, z, ry] = b[b.length - 1];
      for (let i = b.length - 1; i > 0; i--) {
        if (b[i - 1][0] <= renderTime && renderTime <= b[i][0]) {
          const k = (renderTime - b[i - 1][0]) / Math.max(1, b[i][0] - b[i - 1][0]);
          x = b[i - 1][1] + (b[i][1] - b[i - 1][1]) * k;
          z = b[i - 1][2] + (b[i][2] - b[i - 1][2]) * k;
          ry = b[i - 1][3] + Math.atan2(Math.sin(b[i][3] - b[i - 1][3]), Math.cos(b[i][3] - b[i - 1][3])) * k;
          break;
        }
      }
      const speed = Math.hypot(x - r.lastX, z - r.lastZ) / Math.max(dt, 0.001);
      r.lastX = x;
      r.lastZ = z;
      const rp = net.state.players.find((q) => q.id === rid);
      const rs = rp?.inCar ? vehicles.seatPosition(rp.inCar, rp.id) : null;
      if (rs) {
        x = rs.x; z = rs.z; ry = rs.ry;
        if (r.anim !== "sit") { r.anim = "sit"; r.avatar.setAnim("sit"); }
      }
      r.avatar.root.position.set(x, rs ? rs.y : 0, z);
      r.avatar.root.rotation.y = ry;
      r.avatar.update(dt, speed);
    }
    placeCarried();

    // Roulette wheels follow the server clock.
    for (const tb of net.state.tables) if (tb.kind === "roulette") casino.setRoulette(tb.id, tb.phase, tb.result, tb.deadline, net.serverNow());
    hud?.update();
    const st = net.state;
    const late = st.phase === "playing" && st.roundEndsAt - net.serverNow() < 30_000;
    setMusicIntensity(st.phase !== "playing" ? 0 : st.brokeMode || late ? 2 : 1);
    if (st.brokeMode && !wasBroke) {
      // Whoever's dealing to you has opinions about your finances.
      const t = st.tables.find((x) => x.id === mySeat()?.table) ?? st.tables.find((x) => x.kind === "blackjack");
      if (t) react(t, "broke");
    }
    wasBroke = st.brokeMode;
    const wantDanger = st.phase === "playing" && (st.brokeMode || late);
    if (wantDanger !== danger) {
      danger = wantDanger;
      juice.vignette(danger ? "danger" : "none");
    }
    // Footsteps land on the stride: twice per cycle.
    const ph = me.stepPhase;
    if (me.speed > 0.5 && me.grounded && ((lastStepPhase < 0.5 && ph >= 0.5) || ph < lastStepPhase)) footstep();
    lastStepPhase = ph;
  }

  placeCamera(dt);

  casino.update(t, dt);
  effects.update(dt);
  props.update(t, dt);
  extras.update(t, dt);
  dealership.update(t, dt);
  townLife.update(t, dt, me);
  town.update(t, dt, me);
  casinoExt.update(t, dt);
  const outside = !!net && !challenge && !isIndoors(camera.position.x, camera.position.z);
  if (outside !== wasOutside) {
    wasOutside = outside;
    town.setOutside(outside);
  }
  dealershipUi?.update();
  if (net) bank.update(t, net.state.savings ?? 0);
  poker3d.update(t, dt);
  if (net) {
    machines3d.update(t, dt, net.serverNow());
    horseTrack.update(t, dt, net.serverNow());
  }
  juice.update(rawDt);
  if (++shadowFrame % 3 === 0) renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  perf(now);
  requestAnimationFrame(frame);
}

// ---- start up ----
applySettings();

async function join() {
  loading.textContent = "Entering the casino…";
  loading.classList.add("on");
  try {
    net = await openNet(roomFromUrl(), { name: profile.name, look: profile.look, level: profile.level }, {
      onMode: (mode) => {
        const code = roomFromUrl();
        if (mode === "p2p-host") toast(`You're hosting room ${code}. Friends join with the same code. Keep this tab open!`);
        else if (mode === "p2p-client") toast(`Joined your friend's casino (room ${code}).`);
      },
      onSolo: () => {
        const b = document.createElement("div");
        b.className = "ll-solo";
        b.textContent = "SOLO MODE: couldn't connect to your friends, so nobody else sees you. Reload to try again.";
        b.style.cssText = "position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:20;padding:6px 12px;background:#fff1d6;color:#1b0f2e;border:3px solid #1b0f2e;box-shadow:3px 3px 0 #1b0f2e;font:700 13px Nunito,system-ui,sans-serif;pointer-events:none";
        b.style.background = "#ff6b8b";
        document.body.append(b);
      },
    });
  } catch (err) {
    loading.innerHTML = `<div class="ll-offline"><b>Can't reach the game server.</b><br>Start it with <code>npm run dev</code> (or <code>npm start</code> after a build), then reload.<br><small>${String((err as Error).message || err)}</small><br><button onclick="location.reload()">Retry</button></div>`;
    return;
  }
  loading.classList.remove("on");

  for (const p of net.state.players) addRemote(p);
  for (const tb of net.state.tables) applyTable(tb);
  for (const c of net.state.cars ?? []) vehicles.apply(c);
  const types: ServerMsg["t"][] = ["join", "leave", "player", "snap", "table", "wallet", "challenge_go", "challenge_result", "chat", "emote", "state", "error", "punch", "wake", "event", "grab", "release", "interact", "car", "honk"];
  for (const type of types) net.on(type, (m) => onMessage(m as ServerMsg));
  net.on("welcome", (m) => {
    // Reconnected: rebuild remote players from the fresh state.
    for (const id of [...remotes.keys()]) removeRemote(id);
    carries.clear();
    for (const p of m.state.players) addRemote(p);
    for (const tb of m.state.tables) applyTable(tb);
    for (const c of m.state.cars ?? []) vehicles.apply(c);
  });

  hud = createHud(uiRoot, net, {
    onEmote: (emoji) => net.send({ t: "emote", emoji }),
    onCustomize: () => customize(false),
    onInvite: invite,
  });
  createScreens(uiRoot, net, { onStart: () => net.send({ t: "start" }) });
}

async function invite() {
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    toast("Invite link copied! Send it to your friends.");
  } catch {
    toast(url);
  }
}

function customize(first: boolean) {
  if (modalOpen) return;
  modalOpen = true;
  const close = openCustomizer({
    root: uiRoot,
    name: profile.name,
    look: profile.look,
    ach,
    title: first ? "Make your gambler" : "Your gambler",
    doneLabel: first ? "Enter the casino" : "Save",
    onDone: (name, look) => {
      close();
      modalOpen = false;
      profile.name = name;
      profile.look = look;
      saveProfile(profile);
      myAvatar.setLook(look);
      myPlate.set(name, profile.level);
      if (net) net.send({ t: "profile", name, look, level: profile.level });
      else void join();
    },
    onCancel: () => {
      close();
      modalOpen = false;
      if (!net && profile.name) void join();
    },
  });
}

// Browsers only allow audio after a click or key press.
for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => startMusic(), { once: true });

// ---- menus: title screen, settings, pause ----

function showSettings() {
  modalOpen = true;
  input.releaseMouse();
  const close = openSettings(uiRoot, {
    onClose: () => {
      close();
      modalOpen = !!pauseClose || !net;
    },
  });
}

let pauseClose: (() => void) | null = null;
function togglePause() {
  if (pauseClose) {
    pauseClose();
    pauseClose = null;
    modalOpen = false;
    return;
  }
  if (!net || modalOpen || panelTable || talking || challenge) return;
  modalOpen = true;
  input.releaseMouse();
  const resume = () => {
    pauseClose?.();
    pauseClose = null;
    modalOpen = false;
  };
  pauseClose = openPauseMenu(uiRoot, {
    roomCode: net.state.code,
    onResume: resume,
    onSettings: showSettings,
    onAchievements: () => {
      const back = document.activeElement as HTMLElement | null;
      openAchievements(uiRoot, ach, () => back?.focus());
    },
    onInvite: () => void invite(),
    onLeave: () => {
      const url = new URL(location.href);
      url.searchParams.delete("room");
      location.href = url.toString();
    },
  });
}
addEventListener("keydown", (e) => {
  if (e.code !== "Escape" || e.defaultPrevented) return;
  // Esc first frees the captured mouse (the browser does that); the next Esc opens the pause menu.
  if (document.pointerLockElement) return;
  togglePause();
});

requestAnimationFrame(frame);
loading.classList.remove("on");
if (params.has("room")) {
  // Arrived from an invite link: straight in.
  customize(!profile.name);
} else {
  modalOpen = true;
  const closeTitle = openTitleScreen(uiRoot, {
    version: "0.4",
    onPlay: (room) => {
      const url = new URL(location.href);
      if (room) url.searchParams.set("room", room.toUpperCase());
      history.replaceState(null, "", url);
      closeTitle();
      modalOpen = false;
      if (profile.name) void join();
      else customize(true);
    },
    onCustomize: () => {
      closeTitle();
      modalOpen = false;
      customize(true);
    },
    onAchievements: () => {
      const back = document.activeElement as HTMLElement | null;
      openAchievements(uiRoot, ach, () => back?.focus());
    },
    onSettings: showSettings,
    onCredits: () => {
      const c = openCredits(uiRoot, () => c());
    },
    onHover: () => playSound("click"),
  });
}
