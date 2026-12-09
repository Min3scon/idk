// Lead integration: profile → room → 3D casino, players, tables, challenges, HUD and screens.

import "./style.css";
import { PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from "three";
import { ARENA, CHALLENGE_NAMES, PORTALS, SPAWN, TABLES, type TableSpot } from "../shared/layout";
import type { Anim, ChallengeKind, PlayerPublic, ServerMsg, Table } from "../shared/protocol";
import { createAvatar, type Avatar } from "./avatar/avatar";
import { createNameplate } from "./avatar/nameplate";
import { startChallenge, type ChallengeRun } from "./challenges/index";
import { openHorsePanel } from "./games/horse-panel";
import { openMachinePanel } from "./games/machine-panel";
import { openPokerPanel } from "./games/poker-panel";
import { openTablePanel } from "./games/table-panel";
import { Input } from "./input";
import { connect } from "./net/client";
import type { Net } from "./net/types";
import { PlayerController } from "./player";
import { addXp, loadProfile, saveProfile } from "./progress";
import { openCustomizer } from "./ui/customize";
import { createHud } from "./ui/hud";
import { createScreens } from "./ui/screens";
import { announce, playSound } from "./ui/sounds";
import { cardDeal, crowdCheer, crowdGroan, footstep, setMusicIntensity, startMusic } from "./audio/music";
import { createCasino } from "./world/casino";
import { createEffects } from "./world/effects";
import { createHorseTrack } from "./world/horses3d";
import { createMachines3D } from "./world/machines3d";
import { createPokerTable3D } from "./world/poker3d";
import { createProps } from "./world/props";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const uiRoot = $("ui");
const promptBtn = $<HTMLButtonElement>("prompt");
const loading = $("loading");
const challengeHud = $("challenge-hud");

const params = new URLSearchParams(location.search);
const lowPower = params.get("q") === "low" || (params.get("q") !== "high" && (matchMedia("(pointer: coarse)").matches || navigator.hardwareConcurrency <= 4));
const quality = lowPower ? "low" : "high";
const profile = loadProfile();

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

// ---- 3D ----

const renderer = new WebGLRenderer({ canvas: $<HTMLCanvasElement>("view"), antialias: !lowPower, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, lowPower ? 1.25 : 2));
renderer.outputColorSpace = SRGBColorSpace;
renderer.shadowMap.enabled = !lowPower;
const scene = new Scene();
const camera = new PerspectiveCamera(50, 1, 0.3, 160);
const casino = createCasino(scene, quality);
const effects = createEffects(scene, quality);
const machines3d = createMachines3D(scene, quality);
const horseTrack = createHorseTrack(scene, quality);
const poker3d = createPokerTable3D(scene, quality);
const props = createProps(scene, quality);

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 64 : 50;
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
}
const remotes = new Map<string, Remote>();
const me = new PlayerController(SPAWN.x + (Math.random() - 0.5) * 4, SPAWN.z);
const myAvatar = createAvatar(profile.look, quality);
const myPlate = createNameplate(profile.name, profile.level);
myAvatar.root.add(myPlate.sprite);
myPlate.sprite.position.y = myAvatar.height + 0.35;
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

function avatarOf(id: string): Avatar | undefined {
  return id === net.myId ? myAvatar : remotes.get(id)?.avatar;
}

// ---- tables, portals, prompts ----

let net: Net;
const input = new Input($("view"), $("joy"), $("knob"));
let nearTable: TableSpot | null = null;
let nearPortal: ChallengeKind | null = null;
let panelClose: (() => void) | null = null;
let panelTable: string | null = null;
let modalOpen = false;
let challenge: { kind: ChallengeKind; token: string; run: ChallengeRun; returnTo: { x: number; z: number } } | null = null;
let portalCooldown = 0;
let lastRunPhase = "lobby";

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
};

/** Table kinds that have a working panel in this build. */
const PLAYABLE = new Set<string>(["blackjack", "roulette", "machine", "horses", "poker"]);

const mySeat = () => net.state.players.find((p) => p.id === net.myId)?.seat ?? null;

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
  nearPortal = null;
  for (const p of PORTALS) if (Math.hypot(p.x - me.x, p.z - me.z) <= p.r) nearPortal = p.kind;
  casino.highlight(panelTable ? null : nearTable?.id ?? null);

  let label = "";
  if (!panelTable && !challenge && nearTable) {
    const t = net.state.tables.find((x) => x.id === nearTable!.id);
    const full = t ? (t.seats as unknown[]).every((s) => (typeof s === "object" && s ? !!(s as { playerId: string | null }).playerId : !!s)) : false;
    const name = TABLE_NAMES[nearTable.game ?? nearTable.kind] ?? "Table";
    label = full ? `👀 Watch ${name}` : `🪑 Sit at ${name}`;
  }
  if (label) {
    if (promptBtn.dataset.label !== label) {
      promptBtn.dataset.label = label;
      promptBtn.innerHTML = `${label} <kbd>E</kbd>`;
    }
    promptBtn.classList.add("on");
  } else promptBtn.classList.remove("on");
}

function interact() {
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
});

// ---- challenges ----

function enterPortal(kind: ChallengeKind) {
  if (portalCooldown > 0 || challenge || panelTable || net.state.phase !== "playing") return;
  portalCooldown = 2;
  const info = net.challenges.find((c) => c.kind === kind);
  if (info && info.readyAt > net.serverNow()) {
    toast(`${CHALLENGE_NAMES[kind]} is recharging: ${Math.ceil((info.readyAt - net.serverNow()) / 1000)} s`);
    return;
  }
  net.send({ t: "challenge_start", kind });
}

function beginChallenge(kind: ChallengeKind, token: string, seed: number, emergency: boolean) {
  const returnTo = { x: me.x, z: me.z + 2.2 };
  input.reset();
  challengeHud.innerHTML = "";
  challengeHud.classList.add("on");
  const ctx = {
    scene,
    player: { x: ARENA.spawn.x, z: ARENA.spawn.z, ry: Math.PI / 2, speed: 0 },
    input,
    seed,
    emergency,
    hud: challengeHud,
    onFlop: () => {
      myAvatar.flop();
      playSound("flop");
    },
  };
  const run = startChallenge(kind, ctx);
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
  challengeCtx = null;
  challengeHud.classList.remove("on");
  challengeHud.innerHTML = "";
  me.x = returnTo.x;
  me.z = returnTo.z;
  portalCooldown = 3;
}

// ---- server messages → 3D ----

const DEALER_LINES = {
  bet: ["Place your bets, geniuses.", "Feeling lucky? You shouldn't.", "The house is hungry.", "Bet the rent! (Fictional rent.)"],
  win: ["Ugh. Fine. Take it.", "Beginner's luck.", "I'm telling my manager."],
  lose: ["Thank you for your donation!", "Oof.", "The house always wins. Mostly."],
};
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
  if (t.kind !== "blackjack" && t.kind !== "roulette") return;
  const prev = lastPhase.get(t.id);
  if (prev !== t.phase) {
    lastPhase.set(t.id, t.phase);
    if (t.phase === "betting" && prev) casino.dealerSay(t.id, pick(DEALER_LINES.bet));
    if (t.phase === "payout" || t.phase === "result") {
      const won = t.kind === "blackjack" ? t.seats.some((s) => (s.payout ?? 0) > s.bet) : Object.values(t.payouts).some((v) => v > 0);
      casino.dealerSay(t.id, pick(won ? DEALER_LINES.win : DEALER_LINES.lose));
    }
  }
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
        if (p.seat) {
          const spot = TABLES.find((t) => t.id === p.seat!.table);
          const seat = spot?.seats[p.seat.seat];
          if (spot && seat) {
            me.x = seat.x;
            me.z = seat.z;
            me.face(spot.x, spot.z);
          }
        }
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
    case "table":
      applyTable(m.table);
      break;
    case "wallet": {
      if (m.delta === 0) break;
      const who = m.by ? avatarOf(m.by) : undefined;
      if (who && m.delta > 0) {
        effects.coinBurst(who.root.position.clone().setY(2), Math.min(60, 8 + Math.round(m.delta / 25)));
        if (m.delta >= 1000) effects.confetti(who.root.position.clone().setY(2.5));
      }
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
      beginChallenge(m.kind, m.token, m.seed, m.emergency);
      break;
    case "challenge_result":
      if (m.reward > 0) avatarOf(m.by)?.emote("💰");
      break;
    case "chat":
      avatarOf(m.id)?.say(m.text);
      break;
    case "emote":
      avatarOf(m.id)?.emote(m.emoji);
      break;
    case "state":
      if (m.state.phase !== "playing") {
        if (challenge) endChallenge(false);
        if (panelClose) panelClose();
      }
      if (m.state.phase === "gameover" && lastRunPhase === "playing") {
        // Permanent progression between runs: XP for rounds survived and challenges done unlocks cosmetics.
        const { unlocked } = addXp(profile, m.state.round * 40 + m.state.stats.challenges * 15);
        myPlate.set(profile.name, profile.level);
        net.send({ t: "profile", name: profile.name, look: profile.look, level: profile.level });
        if (unlocked.length) setTimeout(() => toast(`⭐ Level ${profile.level}! Unlocked: ${unlocked.join(", ")}`), 1500);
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

// ---- main loop ----

let last = performance.now();
let moveTimer = 0;
let lastSent = "";
let stepTimer = 0;
const camTarget = new Vector3(me.x, 0, me.z);
let hud: ReturnType<typeof createHud> | null = null;

function frame(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (net) {
    input.enabled = !panelTable && !modalOpen;
    input.update();
    portalCooldown = Math.max(0, portalCooldown - dt);

    if (challenge && challengeCtx) {
      challenge.run.update(dt);
      const p = challengeCtx.player;
      me.x = p.x;
      me.z = p.z;
      me.ry = p.ry;
      me.speed = p.speed;
      if (challenge.run.done) endChallenge(true);
    } else if (!mySeat()) {
      if (!panelTable && !modalOpen) me.update(dt, input.x, input.y);
      else me.speed = 0;
      findNear();
      if (nearPortal) enterPortal(nearPortal);
    } else {
      me.speed = 0;
      findNear();
    }

    if (now > reactUntil) {
      const want: Anim = mySeat() ? "sit" : me.speed > 0.3 ? "walk" : "idle";
      if (want !== myAnim) {
        myAnim = want;
        myAvatar.setAnim(want);
      }
    }
    myAvatar.root.position.set(me.x, 0, me.z);
    myAvatar.root.rotation.y = me.ry;
    myAvatar.update(dt, me.speed);

    moveTimer -= dt;
    if (moveTimer <= 0) {
      moveTimer = 1 / 12;
      const key = `${me.x.toFixed(2)},${me.z.toFixed(2)},${me.ry.toFixed(2)},${myAnim}`;
      if (key !== lastSent) {
        lastSent = key;
        net.send({ t: "move", x: me.x, z: me.z, ry: me.ry, anim: myAnim });
      }
    }

    // Remote players are drawn ~130 ms in the past, between snapshots, for smooth movement.
    const renderTime = net.serverNow() - 130;
    for (const r of remotes.values()) {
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
      r.avatar.root.position.set(x, 0, z);
      r.avatar.root.rotation.y = ry;
      r.avatar.update(dt, speed);
    }

    // Roulette wheels follow the server clock.
    for (const tb of net.state.tables) if (tb.kind === "roulette") casino.setRoulette(tb.id, tb.phase, tb.result, tb.deadline, net.serverNow());
    hud?.update();
    const st = net.state;
    const late = st.phase === "playing" && st.roundEndsAt - net.serverNow() < 30_000;
    setMusicIntensity(st.phase !== "playing" ? 0 : st.brokeMode || late ? 2 : 1);
    if (me.speed > 0.5) {
      stepTimer -= dt;
      if (stepTimer <= 0) {
        stepTimer = 0.32;
        footstep();
      }
    }
  }

  // Third-person camera: behind and above, smoothed. Seated players look at the table.
  const seat = net ? mySeat() : null;
  const focus = seat ? TABLES.find((x) => x.id === seat.table) : null;
  const fx = focus ? (focus.x + me.x) / 2 : me.x;
  const fz = focus ? (focus.z + me.z) / 2 : me.z;
  const k = Math.min(1, dt * 6);
  camTarget.x += (fx - camTarget.x) * k;
  camTarget.z += (fz - camTarget.z) * k;
  const back = camera.aspect < 1 ? 10 : focus ? 7 : 8.5;
  camera.position.set(camTarget.x, back * 1.05, camTarget.z + back);
  camera.lookAt(camTarget.x, 0.8, camTarget.z - 1);

  casino.update(t, dt);
  effects.update(dt);
  props.update(t, dt);
  poker3d.update(t, dt);
  if (net) {
    machines3d.update(t, dt, net.serverNow());
    horseTrack.update(t, dt, net.serverNow());
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// ---- start up ----

async function join() {
  loading.textContent = "Entering the casino…";
  loading.classList.add("on");
  try {
    net = await connect(roomFromUrl(), { name: profile.name, look: profile.look, level: profile.level });
  } catch (err) {
    loading.innerHTML = `<div class="ll-offline"><b>Can't reach the game server.</b><br>Start it with <code>npm run dev</code> (or <code>npm start</code> after a build), then reload.<br><small>${String((err as Error).message || err)}</small><br><button onclick="location.reload()">Retry</button></div>`;
    return;
  }
  loading.classList.remove("on");

  for (const p of net.state.players) addRemote(p);
  for (const tb of net.state.tables) applyTable(tb);
  const types: ServerMsg["t"][] = ["join", "leave", "player", "snap", "table", "wallet", "challenge_go", "challenge_result", "chat", "emote", "state", "error"];
  for (const type of types) net.on(type, (m) => onMessage(m as ServerMsg));
  net.on("welcome", (m) => {
    // Reconnected: rebuild remote players from the fresh state.
    for (const id of [...remotes.keys()]) removeRemote(id);
    for (const p of m.state.players) addRemote(p);
    for (const tb of m.state.tables) applyTable(tb);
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
    level: profile.level,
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

requestAnimationFrame(frame);
loading.classList.remove("on");
customize(!profile.name);
