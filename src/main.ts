// Game controller: menus, runs, bets and friend challenges. Screens are plain HTML over the 3D canvas,
// which keeps text sharp and buttons easy to tap on phones.

import "./style.css";
import { clearHash, linkFor, newId, readHash, share, type ChallengeLink } from "./challenge";
import { esc, fmtTime } from "./format";
import { Input } from "./input";
import { Renderer } from "./render";
import { randomSeed } from "./rng";
import { claimDaily, loadSave, writeSave } from "./save";
import { Sim, STEP } from "./sim";
import { permCost, permUpgrades, startingStats, type Upgrade } from "./upgrades";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const lowPower = matchMedia("(pointer: coarse)").matches;
const canvas = $<HTMLCanvasElement>("view");
const screenEl = $("screen");
const hudEl = $("hud");
const renderer = new Renderer(canvas, lowPower);
const input = new Input(canvas, $("joy"), $("knob"));
addEventListener("resize", () => renderer.resize());

const save = loadSave();
let dailyReward = claimDaily(save);

// ---- run state ----

type Mode = "menu" | "playing" | "levelup" | "paused" | "over";
interface Bet {
  stake: number;
  target: number;
  mult: number;
  won: boolean;
}
type Challenge = { kind: "create"; id: string; stake: number } | { kind: "accept"; link: ChallengeLink };
interface Run {
  seed: number;
  bet: Bet | null;
  challenge: Challenge | null;
}

let mode: Mode = "menu";
let sim = demoSim();
let run: Run | null = null;
let acc = 0;
let lastRunEarned = 0;

// Menu choices, kept between visits to the menu.
const BET_STAKES = [0, 10, 25, 50, 100];
const BET_TARGETS = [
  { t: 60, mult: 1.5 },
  { t: 120, mult: 2.5 },
  { t: 180, mult: 4 },
  { t: 300, mult: 8 },
];
const CHALLENGE_STAKES = [10, 25, 50, 100];
let betStake = 0;
let betTarget = 1;
let challengeStake = 25;

function demoSim() {
  const s = new Sim(randomSeed(), startingStats(save));
  s.stats.projectiles = 3;
  return s;
}

// ---- main loop ----

let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = now / 1000;

  if (mode === "menu") {
    // Attract mode behind the menu: the player circles and can't die.
    acc += dt;
    while (acc >= STEP) {
      acc -= STEP;
      sim.invuln = 1;
      if (sim.pendingLevels > 0) sim.choose(sim.rollChoices()[0]);
      sim.step(Math.cos(t * 0.7) * 0.7, Math.sin(t * 0.7) * 0.7);
      handleEvents();
    }
    if (sim.time > 150) sim = demoSim();
  } else if (mode === "playing") {
    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 5 && mode === "playing") {
      acc -= STEP;
      steps++;
      input.update();
      sim.step(input.x, input.y);
      handleEvents();
    }
    if (steps === 5) acc = 0; // device too slow: drop time instead of spiralling
    if (mode === "playing") {
      checkBet();
      updateHud();
    }
  }

  renderer.render(sim, mode === "paused" || mode === "levelup" ? 0 : dt, t);
  requestAnimationFrame(frame);
}

function handleEvents() {
  const real = mode !== "menu";
  for (const e of sim.events) {
    switch (e.type) {
      case "kill":
        renderer.burst(e.x, e.y, e.elite ? 1 : 0, e.elite ? 30 : 6);
        if (e.elite) renderer.shake(0.8);
        break;
      case "coin":
        renderer.burst(e.x, e.y, 2, 4);
        if (real) floatText(e.x, e.y, `+${e.value}🪙`, "coin");
        break;
      case "hurt":
        if (!real) break;
        renderer.shake(0.5);
        navigator.vibrate?.(40);
        flashClass("hurt");
        break;
      case "elite":
        if (real) floatText(sim.px, sim.py - 80, "⚠ ELITE INCOMING", "warn");
        break;
      case "levelup":
        if (real && mode === "playing") showLevelUp();
        break;
      case "death":
        if (real) gameOver();
        break;
    }
  }
  sim.events.length = 0;
}

// ---- floating text and HUD ----

const floats: HTMLDivElement[] = [];
let floatNext = 0;
const pos = { x: 0, y: 0 };
for (let i = 0; i < 16; i++) {
  const el = document.createElement("div");
  el.className = "float";
  $("floats").appendChild(el);
  floats.push(el);
}
function floatText(x: number, y: number, text: string, cls: string) {
  const el = floats[floatNext];
  floatNext = (floatNext + 1) % floats.length;
  renderer.toScreen(x, y, pos);
  el.textContent = text;
  el.className = "float";
  el.style.left = `${pos.x}px`;
  el.style.top = `${pos.y}px`;
  void el.offsetWidth; // restart the CSS animation
  el.className = `float show ${cls}`;
}

function flashClass(cls: string) {
  document.body.classList.remove(cls);
  void document.body.offsetWidth;
  document.body.classList.add(cls);
}

function toast(text: string) {
  const el = $("toast");
  el.textContent = text;
  flashClass("toasting");
}

const hudCache: Record<string, string> = {};
function setText(id: string, text: string) {
  if (hudCache[id] === text) return; // only touch the DOM when something changed
  hudCache[id] = text;
  $(id).textContent = text;
}

function updateHud() {
  setText("hearts", "♥".repeat(Math.max(0, sim.hp)) + "♡".repeat(Math.max(0, sim.stats.maxHp - sim.hp)));
  setText("stats", `Lv ${sim.level} · ${fmtTime(sim.time)} · ☠ ${sim.kills} · 🪙 ${sim.coins}`);
  setText("combo", sim.combo >= 5 ? `${sim.combo}× COMBO` : "");
  const pct = `${Math.min(100, (sim.xp / sim.xpNeeded) * 100).toFixed(1)}%`;
  if (hudCache.xp !== pct) {
    hudCache.xp = pct;
    $("xpfill").style.width = pct;
  }
  const b = run?.bet;
  let betLine = "";
  if (b) betLine = b.won ? `🎲 Bet won: +${Math.round(b.stake * b.mult)}` : `🎲 Survive ${fmtTime(b.target)} → ${Math.round(b.stake * b.mult)}🪙`;
  const c = run?.challenge;
  if (c?.kind === "accept") betLine += `${betLine ? "  ·  " : ""}⚔ Beat ${c.link.name}: ${fmtTime(c.link.t)}`;
  setText("betline", betLine);
}

function checkBet() {
  const b = run?.bet;
  if (!b || b.won || sim.time < b.target) return;
  b.won = true;
  const payout = Math.round(b.stake * b.mult);
  save.coins += payout; // paid the moment you hit the target, so dying later can't lose it
  writeSave(save);
  toast(`🎲 BET WON! +${payout} coins`);
  renderer.shake(0.4);
}

// ---- screens ----

function show(html: string) {
  screenEl.innerHTML = html;
  screenEl.classList.toggle("on", html !== "");
}

function menu(notice = "") {
  mode = "menu";
  run = null;
  input.enabled = false;
  input.reset();
  hudEl.classList.remove("on");
  if (sim.dead || sim.pendingLevels > 0) sim = demoSim();

  const daily = dailyReward ? `<p class="notice">🎁 Daily reward: +${dailyReward} coins (day ${save.streak} streak). Come back tomorrow for more!</p>` : "";
  dailyReward = 0;
  const last = lastRunEarned ? `<p class="sub">Last run: +${lastRunEarned} coins</p>` : "";
  const pending = Object.values(save.myChallenges).filter((c) => !c.settled);
  const pendingLine = pending.length ? `<p class="hint">Waiting on ${pending.length} friend result${pending.length > 1 ? "s" : ""} (${pending.reduce((s, c) => s + c.stake, 0)} coins at stake)</p>` : "";
  const target = BET_TARGETS[betTarget];

  show(`
  <div class="panel">
    <h1>SWARM <span>3D</span></h1>
    <div class="coins">🪙 ${save.coins}</div>
    <p class="sub">Best ${fmtTime(save.bestSeconds)} · ${save.bestKills} kills · 🔥 ${save.streak}-day streak</p>
    ${notice}${daily}${last}
    <button class="big play" data-act="play">▶ PLAY</button>
    <p class="hint">${lowPower ? "Drag anywhere to move. You shoot automatically." : "WASD / arrows or drag to move. You shoot automatically. P to pause."}</p>

    <section>
      <h2>🎲 Bet on yourself</h2>
      <div class="chips">${BET_STAKES.map((v) => chip("stake", v, v === betStake, v > save.coins, v ? `${v}🪙` : "No bet")).join("")}</div>
      ${betStake ? `<div class="chips">${BET_TARGETS.map((x, i) => chip("target", i, i === betTarget, false, `${fmtTime(x.t)} ×${x.mult}`)).join("")}</div>` : ""}
      <p class="hint">${betStake ? `Survive ${fmtTime(target.t)} to win <b>${Math.round(betStake * target.mult)}</b> coins. Lose your ${betStake} if you don't.` : "Stake coins on how long you'll survive."}</p>
    </section>

    <section>
      <h2>⚔ Challenge a friend</h2>
      <p class="hint">Both of you stake coins and play the exact same waves. Longest survival takes the pot.</p>
      <input id="name" maxlength="16" placeholder="Your name" value="${esc(save.name)}" autocomplete="nickname">
      <div class="chips">${CHALLENGE_STAKES.map((v) => chip("cstake", v, v === challengeStake, v > save.coins, `${v}🪙`)).join("")}</div>
      <button data-act="challenge">Play challenge run (${challengeStake}🪙)</button>
      ${pendingLine}
    </section>

    <section>
      <h2>⬆ Permanent upgrades</h2>
      <div class="shop">${permUpgrades
        .map((u, i) => {
          const lvl = save.perm[u.id] ?? 0;
          const maxed = lvl >= u.max;
          const cost = permCost(u, lvl);
          return `<button class="shopitem${maxed ? " maxed" : save.coins >= cost ? " afford" : ""}" data-act="buy" data-v="${i}">
            <b>${u.name}</b> <small>${lvl}/${u.max}</small><span>${u.description}</span><em>${maxed ? "MAX" : `${cost}🪙`}</em></button>`;
        })
        .join("")}</div>
    </section>
    <p class="foot">Coins are earned by playing only. They can't be bought or cashed out.</p>
  </div>`);
}

const chip = (group: string, v: number, on: boolean, disabled: boolean, label: string) =>
  `<button class="chip${on ? " on" : ""}" data-act="${group}" data-v="${v}"${disabled ? " disabled" : ""}>${label}</button>`;

function saveName() {
  const el = document.getElementById("name") as HTMLInputElement | null;
  if (el) {
    save.name = el.value.trim().slice(0, 16);
    writeSave(save);
  }
}

function startRun(r: Run) {
  const stake = (r.bet?.stake ?? 0) + (r.challenge?.kind === "create" ? r.challenge.stake : r.challenge?.link.stake ?? 0);
  if (stake > save.coins) {
    menu(`<p class="notice bad">Not enough coins for that stake. Play a normal run to earn more.</p>`);
    return;
  }
  save.coins -= stake; // stakes are held as soon as the run starts
  if (r.challenge?.kind === "accept") save.played.push(r.challenge.link.id);
  writeSave(save);

  run = r;
  sim = new Sim(r.seed, startingStats(save));
  acc = 0;
  mode = "playing";
  input.reset();
  input.enabled = true;
  for (const k in hudCache) delete hudCache[k];
  show("");
  hudEl.classList.add("on");
  updateHud();
}

function showLevelUp() {
  mode = "levelup";
  input.enabled = false;
  input.reset();
  const choices = sim.rollChoices();
  pendingChoices = choices;
  show(`
  <div class="panel levelup">
    <h1 class="lv">LEVEL ${sim.level}!</h1>
    <div class="cards">${choices
      .map((u, i) => `<button class="card" data-act="pick" data-v="${i}"><small>${i + 1}</small><b>${u.name}</b><span>${u.description}</span></button>`)
      .join("")}</div>
  </div>`);
}
let pendingChoices: Upgrade[] = [];

function pick(i: number) {
  const u = pendingChoices[i];
  if (!u || mode !== "levelup") return;
  sim.choose(u);
  if (sim.pendingLevels > 0) {
    showLevelUp();
    return;
  }
  show("");
  mode = "playing";
  input.enabled = true;
  acc = 0;
}

function pause() {
  if (mode !== "playing") return;
  mode = "paused";
  input.enabled = false;
  input.reset();
  show(`<div class="panel"><h1>PAUSED</h1>
    <button class="big play" data-act="resume">▶ Resume</button>
    <button data-act="quit">Give up (ends the run)</button></div>`);
}

function resume() {
  show("");
  mode = "playing";
  input.enabled = true;
  acc = 0;
}

function gameOver() {
  mode = "over";
  input.enabled = false;
  input.reset();
  hudEl.classList.remove("on");
  const r = run!;
  const survival = Math.floor(sim.time / 10);
  const earned = Math.round((sim.coins + survival) * sim.stats.coinMult);
  const newBest = sim.time > save.bestSeconds;
  save.coins += earned;
  save.runs++;
  save.bestSeconds = Math.max(save.bestSeconds, sim.time);
  save.bestKills = Math.max(save.bestKills, sim.kills);
  lastRunEarned = earned;

  let extra = "";
  const b = r.bet;
  if (b) extra += `<p class="${b.won ? "good" : "bad"}">🎲 Bet ${b.won ? `won: +${Math.round(b.stake * b.mult)}` : `lost: −${b.stake}`} coins</p>`;

  const c = r.challenge;
  if (c?.kind === "create") {
    save.myChallenges[c.id] = { stake: c.stake, t: sim.time, settled: false, at: Date.now() };
    const url = linkFor("c", { id: c.id, seed: r.seed, stake: c.stake, name: save.name || "A friend", t: sim.time, kills: sim.kills });
    shareText = `I survived ${fmtTime(sim.time)} in Swarm 3D. Bet ${c.stake} coins you can't beat it:`;
    shareUrl = url;
    extra += `<section><h2>⚔ Your challenge is ready</h2>
      <p class="hint">${c.stake} coins are in the pot. Send this to a friend. When they send their result back, open it to collect if you won.</p>
      <button class="big" data-act="share">📤 Send to a friend</button>
      <input readonly value="${esc(url)}" onclick="this.select()"></section>`;
  } else if (c?.kind === "accept") {
    const L = c.link;
    const won = sim.time > L.t;
    if (won) save.coins += L.stake * 2;
    const url = linkFor("r", { id: L.id, name: save.name || "Your friend", t: sim.time, kills: sim.kills });
    shareText = won ? `I beat your ${fmtTime(L.t)} with ${fmtTime(sim.time)}! 😎` : `You win this one: I got ${fmtTime(sim.time)} vs your ${fmtTime(L.t)}. Collect here:`;
    shareUrl = url;
    extra += `<section><h2>⚔ vs ${esc(L.name)}</h2>
      <p class="${won ? "good" : "bad"}">${won ? `You beat ${esc(L.name)}! +${L.stake * 2} coins` : `${esc(L.name)} wins (${fmtTime(L.t)} vs your ${fmtTime(sim.time)}). −${L.stake} coins`}</p>
      <button class="big" data-act="share">📤 Send result to ${esc(L.name)}</button></section>`;
  }
  writeSave(save);

  show(`
  <div class="panel">
    <h1 class="${newBest ? "best" : "dead"}">${newBest ? "NEW BEST!" : "GAME OVER"}</h1>
    <p class="sub">Survived <b>${fmtTime(sim.time)}</b> · ${sim.kills} kills · level ${sim.level}</p>
    <div class="coins">+${earned} 🪙</div>
    <p class="hint">${sim.coins} picked up + ${survival} survival bonus${sim.stats.coinMult > 1 ? ` × ${sim.stats.coinMult.toFixed(1)} greed` : ""}</p>
    ${extra}
    <button class="big play" data-act="again">↻ Play again</button>
    <button data-act="menu">Menu & upgrades</button>
  </div>`);
}
let shareText = "";
let shareUrl = "";

// ---- links from friends ----

function handleHash() {
  const h = readHash();
  if (!h) return;
  clearHash();
  if (mode === "playing" || mode === "levelup") pause();

  if (h.kind === "r") {
    const r = h.data;
    const mine = save.myChallenges[r.id];
    if (!mine) return menu(`<p class="notice">That result link is for someone else's challenge.</p>`);
    if (mine.settled) return menu(`<p class="notice">You've already collected that result.</p>`);
    mine.settled = true;
    const youWon = r.t <= mine.t;
    if (youWon) save.coins += mine.stake * 2;
    writeSave(save);
    return menu(
      youWon
        ? `<p class="notice good">⚔ ${esc(r.name)} got ${fmtTime(r.t)} vs your ${fmtTime(mine.t)}. You win +${mine.stake * 2} coins!</p>`
        : `<p class="notice bad">⚔ ${esc(r.name)} beat you: ${fmtTime(r.t)} vs your ${fmtTime(mine.t)}. They took the ${mine.stake * 2}-coin pot.</p>`,
    );
  }

  const L = h.data;
  if (save.myChallenges[L.id]) return menu(`<p class="notice">That's your own challenge: send the link to a friend.</p>`);
  if (save.played.includes(L.id)) return menu(`<p class="notice">You've already played that challenge.</p>`);
  acceptLink = L;
  mode = "menu";
  hudEl.classList.remove("on");
  const enough = save.coins >= L.stake;
  show(`
  <div class="panel">
    <h1>⚔ CHALLENGE</h1>
    <p class="sub"><b>${esc(L.name)}</b> survived <b>${fmtTime(L.t)}</b> (${L.kills} kills) and bet <b>${L.stake}</b> coins you can't beat it.</p>
    <p class="hint">Same waves, same enemies. Survive longer than ${fmtTime(L.t)} to win <b>${L.stake * 2}</b> coins.</p>
    <div class="coins">You have 🪙 ${save.coins}</div>
    <input id="name" maxlength="16" placeholder="Your name" value="${esc(save.name)}" autocomplete="nickname">
    ${enough ? `<button class="big play" data-act="accept">Accept: stake ${L.stake}🪙</button>` : `<p class="notice bad">You need ${L.stake} coins. Play a few runs first, then open the link again.</p>`}
    <button data-act="menu">Not now</button>
  </div>`);
}
let acceptLink: ChallengeLink | null = null;

// ---- clicks and keys ----

screenEl.addEventListener("click", async (ev) => {
  const btn = (ev.target as HTMLElement).closest<HTMLElement>("[data-act]");
  if (!btn || (btn as HTMLButtonElement).disabled) return;
  const v = Number(btn.dataset.v);
  switch (btn.dataset.act) {
    case "play":
      saveName();
      startRun({ seed: randomSeed(), bet: betStake ? { stake: betStake, target: BET_TARGETS[betTarget].t, mult: BET_TARGETS[betTarget].mult, won: false } : null, challenge: null });
      break;
    case "again": {
      const prev = run;
      const bet = prev?.bet && prev.bet.stake <= save.coins ? { ...prev.bet, won: false } : null;
      startRun({ seed: randomSeed(), bet, challenge: null });
      break;
    }
    case "stake":
      betStake = v;
      menu();
      break;
    case "target":
      betTarget = v;
      menu();
      break;
    case "cstake":
      saveName();
      challengeStake = v;
      menu();
      break;
    case "challenge":
      saveName();
      startRun({ seed: randomSeed(), bet: null, challenge: { kind: "create", id: newId(), stake: challengeStake } });
      break;
    case "accept":
      saveName();
      if (acceptLink) startRun({ seed: acceptLink.seed, bet: null, challenge: { kind: "accept", link: acceptLink } });
      acceptLink = null;
      break;
    case "buy": {
      const u = permUpgrades[v];
      const lvl = save.perm[u.id] ?? 0;
      const cost = permCost(u, lvl);
      if (lvl < u.max && save.coins >= cost) {
        save.coins -= cost;
        save.perm[u.id] = lvl + 1;
        writeSave(save);
        menu();
      } else flashClass("nope");
      break;
    }
    case "pick":
      pick(v);
      break;
    case "resume":
      resume();
      break;
    case "quit":
      sim.dead = true;
      gameOver();
      break;
    case "menu":
      menu();
      break;
    case "share": {
      const res = await share(shareUrl, shareText);
      toast(res === "shared" ? "Sent!" : res === "copied" ? "Link copied. Paste it to a friend." : "Couldn't share: copy the link above.");
      break;
    }
  }
});

addEventListener("keydown", (e) => {
  if (mode === "levelup" && /^Digit[1-3]$/.test(e.code)) pick(Number(e.code.slice(5)) - 1);
  else if ((e.code === "KeyP" || e.code === "Escape") && mode === "playing") pause();
  else if ((e.code === "KeyP" || e.code === "Escape") && mode === "paused") resume();
  else if (e.code === "Space" && (mode === "menu" || mode === "over") && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault();
    screenEl.querySelector<HTMLElement>(".play")?.click();
  }
});
$("pausebtn").addEventListener("click", pause);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) pause();
});
addEventListener("hashchange", handleHash);

menu();
handleHash();
requestAnimationFrame(frame);
