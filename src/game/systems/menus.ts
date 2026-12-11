// HUD and menus: title, customise, join, pause, settings, invite; the HUD; money moments, casino events, run progress.

import type { ServerMsg } from "../../../shared/protocol";
import { MAX_PLAYERS } from "../../../shared/room";
import { EVENT_DEFS } from "../../../shared/events";
const EVENT_NAMES = new Set(Object.values(EVENT_DEFS).map((d) => d.name));
import { crowdCheer, crowdGroan } from "../../audio/music";
import { openNet } from "../../net";
import { addXp, saveProfile } from "../../progress";
import { openAchievements } from "../../ui/achievements";
import { openCustomizer } from "../../ui/customize";
import { closeOverlays } from "./hud";
import { openCredits, openLobby, openPauseMenu, openSettings, openTitleScreen, type LobbyView } from "../../ui/menu";
import { connectLocal } from "../../net/local";
import { MAX_SLOTS, deleteSave, listSaves, localSaves } from "../../net/migrate";
import { playFilm } from "./cutscene";
import { showWaypoint } from "./rover";
import { loadSettings } from "../../ui/settings";
import { playSound } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let pauseClose: (() => void) | null = null;
/** When I was last hurt, and the "you're getting hurt" line over Pause. */
let hurtAt = 0, dangerEl: HTMLElement | null = null;
let lastRunPhase = "lobby";
let lastRound = 0; // for "round cleared" achievements
let teamStreak = 0;
let lobby: LobbyView | null = null;
let started = false;
/** Solo from the title: no server, no P2P, just this browser. */
let solo = false;
let sawLobby = false;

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

async function join() {
  const { loading, profile } = ctx;
  loading.textContent = "Calling the crew…";
  loading.classList.add("on", "hm-calling");
  try {
    const me = { name: profile.name, look: profile.look, level: profile.level };
    ctx.net = solo ? await connectLocal(roomFromUrl(), me) : await openNet(roomFromUrl(), { name: profile.name, look: profile.look, level: profile.level }, {
      onMode: (mode, info) => {
        const code = roomFromUrl();
        // Q4 #5: a host move or a reload is not "joining your friend's crew"
        if (mode === "p2p-host") ctx.toast(/host left/i.test(info) ? `The host left, so your browser runs room ${code} now. Keep this tab open!` : `You're hosting room ${code}. Friends join with the same code. Keep this tab open!`);
        else if (mode === "p2p-client") ctx.toast(/^Back/.test(info) ? `Back in the crew (room ${code}).` : `Joined your friend's crew (room ${code}).`);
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
    // openNet only throws for a full room (anything else falls back to solo), so this is a player's screen, not a dev's.
    console.error("join failed", err);
    const full = /full/i.test(String((err as Error).message || err));
    loading.classList.remove("hm-calling"); // the full-screen card, not the small "calling" note
    loading.innerHTML = full
      ? `<div class="ll-offline"><b>This crew is full (${MAX_PLAYERS}/${MAX_PLAYERS})</b><br>Ask them to make room and try again, or start your own crew.<br><button data-a="retry">Try again</button><button data-a="back">Back</button></div>`
      : `<div class="ll-offline"><b>Couldn't get into the game</b><br>Check your connection and try again, or start your own crew.<br><button data-a="retry">Try again</button><button data-a="back">Back</button></div>`;
    loading.onclick = (e) => {
      const a = (e.target as HTMLElement).dataset.a;
      if (a === "retry") location.reload();
      else if (a === "back") leave();
    };
    return;
  }
  loading.classList.remove("on");
  const net = ctx.net;
  ctx.bus.emit("net", net);
  enterPhase();
}

async function invite() {
  const url = location.href;
  try {
    await navigator.clipboard.writeText(url);
    ctx.toast("Invite link copied! Send it to your friends.");
  } catch {
    ctx.toast(url);
  }
}

function customize(first: boolean) {
  const { profile } = ctx;
  if (ctx.modalOpen) return;
  ctx.modalOpen = true;
  const close = openCustomizer({
    root: ctx.uiRoot,
    name: profile.name,
    look: profile.look,
    ach: ctx.ach,
    title: first ? "Make your gambler" : "Your gambler",
    doneLabel: first ? "Into the Rover" : "Save",
    onDone: (name, look) => {
      close();
      ctx.modalOpen = false;
      profile.name = name;
      profile.look = look;
      saveProfile(profile);
      ctx.myAvatar.setLook(look);
      ctx.myPlate.set(name, profile.level);
      if (ctx.net) ctx.net.send({ t: "profile", name, look, level: profile.level });
      else void join();
    },
    onCancel: () => {
      close();
      ctx.modalOpen = false;
      if (!ctx.net && profile.name) void join();
    },
  });
}

export function showSettings() {
  ctx.modalOpen = true;
  ctx.input.releaseMouse();
  const close = openSettings(ctx.uiRoot, {
    onClose: () => {
      close();
      ctx.modalOpen = !!pauseClose || !ctx.net || !!lobby;
    },
  });
}

function togglePause() {
  if (pauseClose) {
    pauseClose();
    pauseClose = null;
    ctx.modalOpen = false;
    return;
  }
  if (!ctx.net || ctx.modalOpen || ctx.panelTable || ctx.talking || ctx.challenge) return;
  ctx.modalOpen = true;
  ctx.input.releaseMouse();
  const resume = () => {
    pauseClose?.();
    pauseClose = null;
    ctx.modalOpen = false;
  };
  const s = ctx.net.state, myId = ctx.net.myId;
  pauseClose = openPauseMenu(ctx.uiRoot, {
    roomCode: s.code,
    solo,
    crew: s.players.map((p) => ({ name: p.name, color: p.look.color, host: p.id === s.hostId, you: p.id === myId, online: p.connected })),
    onResume: resume,
    onSettings: showSettings,
    onAchievements: () => {
      const back = document.activeElement as HTMLElement | null;
      openAchievements(ctx.uiRoot, ctx.ach, () => back?.focus());
    },
    onInvite: () => void invite(),
    onUnstuck: () => { ctx.net.send({ t: "unstuck" }); resume(); },
    onLeave: leave,
  });
}

/** Boot screen: the title inside the Rover, or straight into the customiser when arriving from an invite link. */
export function showStart() {
  ctx.loading.classList.remove("on");
  if (ctx.params.has("room")) {
    // Arrived from an invite link (or reloaded): straight in; the gambler editor only for a profile with no name.
    if (ctx.profile.name) void join();
    else customize(true);
    return;
  }
  ctx.modalOpen = true;
  const go = (room: string | null, alone: boolean) => {
    const url = new URL(location.href);
    if (room) url.searchParams.set("room", room.toUpperCase());
    history.replaceState(null, "", url);
    closeTitle();
    ctx.modalOpen = false;
    solo = alone;
    if (ctx.profile.name) void join();
    else customize(true);
  };
  const saves = localSaves();
  const fresh = (alone: boolean) => (overwrite: string | null) => {
    if (overwrite) deleteSave(saves, overwrite);
    go(null, alone);
  };
  const closeTitle = openTitleScreen(ctx.uiRoot, {
    version: "0.5",
    slots: listSaves(saves),
    maxSlots: MAX_SLOTS,
    onContinue: (code) => go(code, false), // hosts the saved room (as a reload does), so friends can rejoin by its code
    onDelete: (code) => deleteSave(saves, code),
    onHost: fresh(false),
    onJoin: (code) => go(code, false),
    onSolo: fresh(true),
    onCustomize: () => {
      closeTitle();
      ctx.modalOpen = false;
      customize(true);
    },
    onSettings: showSettings,
    onCredits: () => {
      const c = openCredits(ctx.uiRoot, () => c());
    },
    onHover: () => playSound("click"),
  });
}

/** Lobby (crew in the Rover, ready-up) or playing (intro on the first run, then the waypoint). */
function enterPhase() {
  const net = ctx.net;
  if (!net) return;
  if (net.state.phase === "lobby") {
    sawLobby = true;
    // Solo skips the crew lobby: start the run straight away.
    if (solo) return void net.send({ t: "start" });
    if (!lobby) {
      ctx.modalOpen = true;
      ctx.input.releaseMouse();
      lobby = openLobby(ctx.uiRoot, {
        onReady: (on) => net.send({ t: "ready", on }),
        onStart: () => net.send({ t: "start" }),
        onLeave: leave,
        onCopy: () => void invite(),
      });
    }
    const s = net.state, ready = new Set(s.ready ?? []);
    const crew = s.players.filter((p) => p.connected).map((p) => ({ id: p.id, name: p.name, color: p.look.color, host: p.id === s.hostId, ready: ready.has(p.id), you: p.id === net.myId }));
    lobby.update({ code: s.code, crew, isHost: s.hostId === net.myId, waiting: crew.filter((c) => !c.host && !c.ready).map((c) => c.name) });
    return;
  }
  if (lobby) {
    lobby.close();
    lobby = null;
    ctx.modalOpen = false;
  }
  if (started) return;
  started = true;
  // The intro plays for everyone who was there when the run started; late joiners and reconnects skip it.
  if (!sawLobby && !ctx.params.has("intro")) return void showWaypoint();
  ctx.modalOpen = true;
  playFilm(() => {
    ctx.modalOpen = false;
    showWaypoint();
  });
}

function leave() {
  const url = new URL(location.href);
  url.searchParams.delete("room");
  location.href = url.toString();
}

function onWallet(m: Extract<ServerMsg, { t: "wallet" }>) {
  if (m.delta === 0) return;
  const { juice, net } = ctx;
  ctx.achieve({ type: "wallet", money: m.money });
  const who = m.by ? ctx.avatarOf(m.by) : undefined;
  if (who && m.delta > 0) {
    ctx.world.effects.coinBurst(who.root.position.clone().setY(2), Math.min(60, 8 + Math.round(m.delta / 25)));
    if (m.delta >= 1000 && !/bank/i.test(m.reason)) ctx.world.effects.confetti(who.root.position.clone().setY(2.5));
  }
  // Money moments: a pop for every change, a full celebration (or an OOF) for big ones.
  const isStake = /bet|ante|stake|call|bank/i.test(m.reason);
  if (/bank/i.test(m.reason)) { ctx.world.bank.poke(); playSound("coin"); }
  let sx: number | undefined, sy: number | undefined;
  if (who) {
    const v = who.root.position.clone().setY(2.2).project(ctx.camera);
    if (v.z < 1) {
      sx = ((v.x + 1) / 2) * innerWidth;
      sy = ((1 - v.y) / 2) * innerHeight;
    }
  }
  juice.moneyPop(m.delta, sx, sy);
  if (/bank/i.test(m.reason)) return; // a crew bank move is no win or loss: the pop and the coin are enough
  // Casino events get the HUD's own plate (one amount, queued past menus); big screens never cover a menu.
  const big = loadSettings().winScreens && !ctx.modalOpen && !EVENT_NAMES.has(m.reason);
  if (m.delta >= 500 && big) juice.bigWin(m.delta, m.reason);
  else if (m.delta <= -500 && !isStake && big) juice.bigLoss(-m.delta, m.reason);
  else if (m.delta < 0 && !isStake) juice.shake(0.25, 0.3);
  if (m.delta > 0) {
    teamStreak++;
    if (teamStreak >= 2 && !ctx.modalOpen) juice.streak(teamStreak);
  } else if (!isStake) teamStreak = 0;
  if (m.delta >= 500) crowdCheer();
  else if (m.delta <= -500) crowdGroan();
  if (m.by === net.myId && !m.reason.toLowerCase().includes("bet")) {
    ctx.myAnim = m.delta > 0 ? "cheer" : "sad";
    ctx.myAvatar.setAnim(ctx.myAnim);
    ctx.reactUntil = performance.now() + 1600;
  }
}

function onState(m: Extract<ServerMsg, { t: "state" }>) {
  const { profile, net } = ctx;
  if (m.state.savings > 0) ctx.achieve({ type: "savings", amount: m.state.savings });
  if (m.state.phase === "playing" && lastRound > 0 && m.state.round > lastRound) ctx.achieve({ type: "round_cleared", round: m.state.round - 1 });
  lastRound = m.state.phase === "playing" ? m.state.round : 0;
  if (m.state.phase === "gameover" && lastRunPhase === "playing") {
    // Permanent progression between runs: XP for rounds survived and challenges done unlocks cosmetics.
    ctx.achieve({ type: "run_over", reason: m.state.endReason, round: m.state.round });
    // Levels only show on nameplates now; cosmetics unlock via achievements / lucky chips.
    const { levels } = addXp(profile, m.state.round * 40 + m.state.stats.challenges * 15);
    ctx.myPlate.set(profile.name, profile.level);
    net.send({ t: "profile", name: profile.name, look: profile.look, level: profile.level });
    if (levels) setTimeout(() => ctx.toast(`Level ${profile.level}!`), 1500);
    if (m.state.round > profile.bestNight) {
      profile.bestNight = m.state.round;
      saveProfile(profile);
    }
  }
  lastRunPhase = m.state.phase;
  enterPhase();
}

export const menusSystem: System = {
  name: "menus",
  init(c) {
    ctx = c;
  },
  update() {
    // the game runs on behind Pause (co-op): say so when you get hit, tased or grabbed there (Q4 R41)
    const danger = !!pauseClose && (ctx.knockedOut() || !!ctx.carriedBy() || performance.now() - hurtAt < 4000);
    if (danger && !dangerEl) {
      dangerEl = document.createElement("div");
      dangerEl.setAttribute("role", "alert");
      dangerEl.textContent = "You're getting hurt! The game keeps going while paused: press Esc to get back in.";
      dangerEl.style.cssText = "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:80;pointer-events:none;max-width:min(560px,90vw);padding:10px 16px;border-radius:10px;background:#d7263d;color:#fff;border:3px solid #1b0f2e;font:900 16px/1.3 system-ui,sans-serif;text-align:center;box-shadow:0 6px 18px rgba(0,0,0,.4)";
      document.body.append(dangerEl);
    } else if (!danger && dangerEl) { dangerEl.remove(); dangerEl = null; }
    if (!ctx.input.pressed("pause") || closeOverlays()) return;
    // Esc on an open board (the brew station, a street deal) closes it; it used to leave it open and pause on top
    if (ctx.closeBoard && !pauseClose) ctx.closeBoard();
    else togglePause();
  },
  onMessage(m) {
    switch (m.t) {
      case "wallet":
        onWallet(m);
        break;
      case "state":
        onState(m);
        break;
      case "hurt":
        if (m.kind === "player" && m.id === ctx.net?.myId) hurtAt = performance.now();
        break;
      case "event":
        if (m.event) {
          ctx.achieve({ type: "casino_event", kind: m.event.kind });
          playSound("spin"); // no toast: the room sends the same line to the feed
        }
        break;
      case "error":
        ctx.toast(m.msg);
        break;
      case "welcome":
      case "join":
      case "leave":
      case "player":
        enterPhase();
        break;
    }
  },
};
