// Ties everything together: profile → room connection → 3D casino, players, stations, HUD and panels.

import "./style.css";
import { PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import { GAME_NAMES, QUEST_BOARD, SPAWN, STATIONS, type Station } from "../shared/layout";
import type { Anim, PlayerPublic, ServerMsg } from "../shared/protocol";
import { createAvatar, type Avatar } from "./avatar/avatar";
import { createNameplate } from "./avatar/nameplate";
import { openGamePanel } from "./games/panel";
import { Input } from "./input";
import { connect } from "./net/client";
import type { Net } from "./net/types";
import { PlayerController } from "./player";
import { addXp, loadProfile, saveProfile } from "./progress";
import { openCustomizer } from "./ui/customize";
import { createHud } from "./ui/hud";
import { createPhaseOverlay } from "./ui/phase";
import { openQuests } from "./ui/quests";
import { playSound } from "./ui/sounds";
import { createCasino } from "./world/casino";
import { createEffects } from "./world/effects";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const uiRoot = $("ui");
const promptBtn = $<HTMLButtonElement>("prompt");
const loading = $("loading");

const lowPower = matchMedia("(pointer: coarse)").matches || Math.min(innerWidth, innerHeight) < 600;
const quality = lowPower ? "low" : "high";
const profile = loadProfile();

// ---- room code from the URL, so a link invites friends into the same room ----

function roomFromUrl() {
  const url = new URL(location.href);
  let code = (url.searchParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  if (code.length < 4) {
    code = Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 31)]).join("");
    url.searchParams.set("room", code);
    history.replaceState(null, "", url);
  }
  return code;
}

// ---- 3D setup ----

const renderer = new WebGLRenderer({ canvas: $<HTMLCanvasElement>("view"), antialias: !lowPower, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, lowPower ? 1.5 : 2));
renderer.outputColorSpace = SRGBColorSpace;
renderer.shadowMap.enabled = !lowPower;
const scene = new Scene();
const camera = new PerspectiveCamera(50, 1, 0.3, 120);
const casino = createCasino(scene, quality);
const effects = createEffects(scene, quality);

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  // Pull back further on tall phone screens so you still see the tables around you.
  camera.fov = camera.aspect < 1 ? 62 : 50;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ---- players ----

interface Remote {
  avatar: Avatar;
  plate: ReturnType<typeof createNameplate>;
  /** Recent snapshots for smooth interpolation: [serverTime, x, z, ry]. */
  buf: [number, number, number, number][];
  anim: Anim;
  lastX: number;
  lastZ: number;
}
const remotes = new Map<string, Remote>();
const me = new PlayerController(SPAWN.x + (Math.random() - 0.5) * 3, SPAWN.z);
const myAvatar = createAvatar(profile.look, quality);
const myPlate = createNameplate(profile.name, profile.level);
myAvatar.root.add(myPlate.sprite);
myPlate.sprite.position.y = myAvatar.height + 0.35;
scene.add(myAvatar.root);
let myAnim: Anim = "idle";
let animUntil = 0; // cheer/sad play for a moment, then go back

function addRemote(p: PlayerPublic) {
  if (remotes.has(p.id)) return;
  const avatar = createAvatar(p.look, quality);
  const plate = createNameplate(p.name, p.level);
  avatar.root.add(plate.sprite);
  plate.sprite.position.y = avatar.height + 0.35;
  avatar.root.position.set(p.x, 0, p.z);
  scene.add(avatar.root);
  remotes.set(p.id, { avatar, plate, buf: [[0, p.x, p.z, p.ry]], anim: p.anim, lastX: p.x, lastZ: p.z });
}

function removeRemote(id: string) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.avatar.root);
  r.plate.dispose();
  r.avatar.dispose();
  remotes.delete(id);
}

// ---- interaction: nearest usable station ----

let net: Net;
let nearStation: Station | null = null;
let nearBoard = false;
let closePanel: (() => void) | null = null;
let openStation: Station | null = null;

function findNear() {
  let best: Station | null = null;
  let bestD = Infinity;
  for (const s of STATIONS) {
    const d = Math.hypot(s.x - me.x, s.z - me.z);
    if (d <= s.reach && d < bestD) {
      best = s;
      bestD = d;
    }
  }
  if (best !== nearStation) {
    if (nearStation) casino.setStationHighlight(nearStation.id, false);
    if (best) casino.setStationHighlight(best.id, true);
    nearStation = best;
  }
  nearBoard = !best && Math.hypot(QUEST_BOARD.x - me.x, QUEST_BOARD.z - me.z) <= QUEST_BOARD.reach;
  const label = nearStation ? `🎰 Play ${GAME_NAMES[nearStation.game]}` : nearBoard ? "📜 Quests" : "";
  if (openStation || !label) promptBtn.classList.remove("on");
  else {
    if (promptBtn.dataset.label !== label) {
      promptBtn.dataset.label = label;
      promptBtn.innerHTML = `${label} <kbd>E</kbd>`;
    }
    promptBtn.classList.add("on");
  }
}

function interact() {
  if (openStation || modalOpen) return;
  if (nearStation) openPanel(nearStation);
  else if (nearBoard) openModal((root) => openQuests(root, net));
}

function openPanel(s: Station) {
  openStation = s;
  input.enabled = false;
  input.reset();
  me.face(s.x, s.z);
  net.send({ t: "sit", station: s.id });
  playSound("click");
  const close = openGamePanel(uiRoot, s, net);
  closePanel = () => {
    close();
    closePanel = null;
    openStation = null;
    input.enabled = true;
    net.send({ t: "sit", station: null });
  };
  // The panel's own close button removes its element: notice and clean up.
  const watch = new MutationObserver(() => {
    if (closePanel && !uiRoot.querySelector(".ll-panel")) {
      watch.disconnect();
      closePanel();
    }
  });
  watch.observe(uiRoot, { childList: true, subtree: true });
}

let modalOpen = false;
function openModal(open: (root: HTMLElement) => () => void) {
  if (modalOpen) return;
  modalOpen = true;
  input.enabled = false;
  input.reset();
  const close = open(uiRoot);
  const done = () => {
    modalOpen = false;
    input.enabled = !openStation;
    removeEventListener("keydown", esc);
  };
  const esc = (e: KeyboardEvent) => {
    if (e.code === "Escape") {
      close();
      done();
    }
  };
  addEventListener("keydown", esc);
  // Modals close themselves too: watch for that.
  const before = uiRoot.childElementCount;
  const watch = new MutationObserver(() => {
    if (uiRoot.childElementCount < before) {
      watch.disconnect();
      done();
    }
  });
  watch.observe(uiRoot, { childList: true });
}

const input = new Input($("view"), $("joy"), $("knob"));
promptBtn.addEventListener("click", interact);
addEventListener("keydown", (e) => {
  if (e.code === "KeyE" && !(e.target instanceof HTMLInputElement)) interact();
});

// ---- server messages that drive the 3D world ----

const crashes = new Map<string, number>(); // station -> startedAt (server ms)
const tmpV = new Vector3();

function stationPos(id: string) {
  const s = STATIONS.find((x) => x.id === id);
  return tmpV.set(s?.x ?? 0, 1.4, s?.z ?? 0);
}

function onMessage(m: ServerMsg) {
  switch (m.t) {
    case "join":
      if (m.player.id !== net.myId) addRemote(m.player);
      break;
    case "leave":
      removeRemote(m.id);
      break;
    case "profile": {
      const r = remotes.get(m.id);
      if (r) {
        r.avatar.setLook(m.look);
        r.plate.set(m.name, m.level);
      }
      break;
    }
    case "snap":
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
    case "result": {
      const d = m.detail;
      if (d.game === "slots") casino.playSlots(m.station, d.reels);
      else if (d.game === "roulette") casino.spinRoulette(m.station, d.n);
      else if (d.game === "dice") casino.rollDice(m.station, d.dice);
      else if (d.game === "highlow") casino.showCard(m.station, d.to, true);
      else if (d.game === "crash") {
        crashes.delete(m.station);
        casino.setCrash(m.station, d.cashedAt ?? d.crashAt, d.cashedAt ? "cashed" : "crashed");
      }
      // Celebrate wins where everyone can see them (slower games wait for their animation).
      const delay = d.game === "roulette" ? 4200 : d.game === "slots" ? 1700 : d.game === "dice" ? 1300 : 300;
      const won = m.payout > m.amount;
      const pos = stationPos(m.station).clone();
      setTimeout(() => {
        if (won) {
          effects.coinBurst(pos, Math.min(60, 10 + Math.round((m.payout / m.amount) * 6)));
          if (m.payout >= m.amount * 5) effects.confetti(pos);
        }
        if (m.by === net.myId) {
          myAnim = won ? "cheer" : "sad";
          myAvatar.setAnim(myAnim);
          animUntil = performance.now() + 1800;
        }
      }, delay);
      break;
    }
    case "crash_start":
      crashes.set(m.station, m.startedAt);
      break;
    case "highlow_card":
      casino.showCard(m.station, m.card, false);
      break;
    case "emote":
      if (m.id === net.myId) myAvatar.emote(m.emoji);
      else remotes.get(m.id)?.avatar.emote(m.emoji);
      break;
    case "quest_done": {
      const q = m.quest;
      if (q.scope === "team" || m.by === net.myId) {
        const { unlocked } = addXp(profile, q.rewardXp);
        myPlate.set(profile.name, profile.level);
        net.send({ t: "profile", name: profile.name, look: profile.look, level: profile.level });
        if (unlocked.length) toast(`⭐ Level ${profile.level}! Unlocked: ${unlocked.join(", ")}`);
      }
      effects.sparkle(tmpV.set(me.x, 2, me.z).clone());
      break;
    }
    case "state":
      if (m.phase === "won" && m.night > profile.bestNight) {
        profile.bestNight = m.night;
        saveProfile(profile);
      }
      if (m.phase !== "night") crashes.clear();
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

// ---- main loop ----

let last = performance.now();
let moveTimer = 0;
let lastSent = "";
const camTarget = new Vector3(me.x, 0, me.z);

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (net) {
    // Local player
    input.update();
    if (!openStation && !modalOpen) me.update(dt, input.x, input.y);
    else me.speed = 0;
    if (now > animUntil) {
      const want: Anim = openStation ? "play" : me.speed > 0.3 ? "walk" : "idle";
      if (want !== myAnim) {
        myAnim = want;
        myAvatar.setAnim(want);
      }
    }
    myAvatar.root.position.set(me.x, 0, me.z);
    myAvatar.root.rotation.y = me.ry;
    myAvatar.update(dt, me.speed);
    findNear();

    // Send our position ~15 times a second, only when something changed.
    moveTimer -= dt;
    if (moveTimer <= 0) {
      moveTimer = 1 / 15;
      const key = `${me.x.toFixed(2)},${me.z.toFixed(2)},${me.ry.toFixed(2)},${myAnim}`;
      if (key !== lastSent) {
        lastSent = key;
        net.send({ t: "move", x: me.x, z: me.z, ry: me.ry, anim: myAnim });
      }
    }

    // Other players: draw them 120 ms in the past, between two snapshots, so movement is smooth.
    const renderTime = net.serverNow() - 120;
    for (const r of remotes.values()) {
      const b = r.buf;
      let x = b[b.length - 1][1];
      let z = b[b.length - 1][2];
      let ry = b[b.length - 1][3];
      for (let i = b.length - 1; i > 0; i--) {
        if (b[i - 1][0] <= renderTime && renderTime <= b[i][0]) {
          const k = (renderTime - b[i - 1][0]) / Math.max(1, b[i][0] - b[i - 1][0]);
          x = b[i - 1][1] + (b[i][1] - b[i - 1][1]) * k;
          z = b[i - 1][2] + (b[i][2] - b[i - 1][2]) * k;
          const d = Math.atan2(Math.sin(b[i][3] - b[i - 1][3]), Math.cos(b[i][3] - b[i - 1][3]));
          ry = b[i - 1][3] + d * k;
          break;
        }
      }
      const speed = Math.hypot(x - r.lastX, z - r.lastZ) / dt;
      r.lastX = x;
      r.lastZ = z;
      r.avatar.root.position.set(x, 0, z);
      r.avatar.root.rotation.y = ry;
      r.avatar.update(dt, speed);
    }

    // Live crash screens for everyone.
    for (const [station, startedAt] of crashes) {
      const ms = Math.max(0, net.serverNow() - startedAt);
      casino.setCrash(station, Math.floor(100 * Math.exp(0.00012 * ms)) / 100, "flying");
    }
    hud?.update(dt);
  }

  // Camera: behind and above the player, smoothed.
  camTarget.x += (me.x - camTarget.x) * Math.min(1, dt * 6);
  camTarget.z += (me.z - camTarget.z) * Math.min(1, dt * 6);
  const back = camera.aspect < 1 ? 10 : 8.5;
  camera.position.set(camTarget.x, back * 1.05, camTarget.z + back);
  camera.lookAt(camTarget.x, 0.8, camTarget.z - 1.2);

  casino.update(t, dt);
  effects.update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---- start up ----

let hud: ReturnType<typeof createHud> | null = null;

async function join() {
  loading.textContent = "Joining the casino…";
  loading.classList.add("on");
  const room = roomFromUrl();
  net = await connect(room, { name: profile.name, look: profile.look, level: profile.level });
  loading.classList.remove("on");

  for (const p of net.state.players) if (p.id !== net.myId) addRemote(p);
  const all: ServerMsg["t"][] = ["join", "leave", "profile", "snap", "result", "crash_start", "highlow_card", "emote", "quest_done", "state", "error"];
  for (const type of all) net.on(type, (m) => onMessage(m as ServerMsg));

  hud = createHud(uiRoot, net, {
    onQuests: () => openModal((root) => openQuests(root, net)),
    onEmote: (emoji) => net.send({ t: "emote", emoji }),
    onCustomize: () => customize(false),
    onInvite: invite,
  });
  createPhaseOverlay(uiRoot, net, { onStart: () => net.send({ t: "start" }) });
  input.enabled = true;
  if (net.offline) toast("Playing solo (no server found). Run `npm run dev` to play with friends.");
}

async function invite() {
  const url = location.href;
  const text = "Come gamble (play chips only) with me in Lucky Lobby:";
  try {
    if (navigator.share) return await navigator.share({ title: "Lucky Lobby", text, url });
  } catch {
    // cancelled: fall back to copying
  }
  try {
    await navigator.clipboard.writeText(url);
    toast("Invite link copied: send it to your friends!");
  } catch {
    toast(url);
  }
}

function customize(first: boolean) {
  openModal((root) =>
    openCustomizer({
      root,
      name: profile.name,
      look: profile.look,
      level: profile.level,
      title: first ? "Create your character" : "Your character",
      doneLabel: first ? "Enter the casino" : "Save",
      onDone: (name, look) => {
        profile.name = name;
        profile.look = look;
        saveProfile(profile);
        myAvatar.setLook(look);
        myPlate.set(name, profile.level);
        if (net) net.send({ t: "profile", name, look, level: profile.level });
        else void join();
      },
    }),
  );
}

loading.classList.remove("on");
requestAnimationFrame(frame);
if (profile.name) void join();
else customize(true);
