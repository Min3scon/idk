// Game feel for money moments: camera shake / FOV punch / hit-stop (3D) + money pops, big win/loss
// overlays, streak badge and danger vignette (DOM). DOM effects animate transform/opacity only.
// Call update(rawDt) every frame AFTER the game has positioned the camera; multiply game dt by timeScale.
import type { PerspectiveCamera } from "three";
import { Quaternion, Vector3 } from "three";
import { playSound } from "../ui/sounds";
import "./juice.css";

export interface JuiceOptions {
  camera: PerspectiveCamera;
  root: HTMLElement;
  reduceMotion?: () => boolean;
  /** False turns camera shake off. */
  shake?: () => boolean;
  /** Play tick/bigwin/flop sounds from the overlays (default true). */
  sounds?: boolean;
}

export interface Juice {
  update(dt: number): void;
  shake(strength: number, seconds?: number): void;
  punch(fovDelta: number, seconds?: number): void;
  hitStop(ms: number): void;
  readonly timeScale: number;
  moneyPop(amount: number, screenX?: number, screenY?: number): void;
  bigWin(amount: number, label?: string): void;
  bigLoss(amount: number, label?: string): void;
  streak(n: number): void;
  vignette(kind: "danger" | "none"): void;
  dispose(): void;
}

export const BIG_WIN_TIERS = [
  { min: 25000, title: "JACKPOT!!!", cls: "t4" },
  { min: 5000, title: "ABSOLUTELY UNHINGED WIN", cls: "t3" },
  { min: 1500, title: "HUGE WIN", cls: "t2" },
  { min: 500, title: "BIG WIN", cls: "t1" },
] as const;

export const money = (n: number): string => "$" + Math.round(Math.abs(n)).toLocaleString("en-US");

// Cheap smooth 1D value noise (deterministic per seed) for shake.
function noise1(x: number, seed: number): number {
  const h = (i: number) => {
    const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return (s - Math.floor(s)) * 2 - 1;
  };
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}

export function createJuice(opts: JuiceOptions): Juice {
  const { camera } = opts;
  const rm = () => opts.reduceMotion?.() ?? false;
  const sfx = opts.sounds !== false;
  const layer = document.createElement("div");
  layer.className = "jx-root";
  opts.root.appendChild(layer);
  const vig = document.createElement("div");
  vig.className = "jx-vig";
  layer.appendChild(vig);

  // --- camera state (no drift: restore our last offset only if the game didn't touch the camera) ---
  let trauma = 0, traumaDecay = 1, t = 0;
  let punchAmt = 0, punchDur = 0, punchT = 0;
  let stopLeft = 0;
  const basePos = new Vector3(), baseQuat = new Quaternion();
  const leftPos = new Vector3(), leftQuat = new Quaternion();
  let baseFov = camera.fov, leftFov = camera.fov, applied = false;
  const tmpQ = new Quaternion(), axis = new Vector3();

  function update(dt: number): void {
    t += dt;
    if (stopLeft > 0) stopLeft -= dt * 1000;
    // Recover base: if the camera is exactly as we left it, the game didn't reposition it this frame.
    if (applied && camera.position.equals(leftPos) && camera.quaternion.equals(leftQuat)) {
      camera.position.copy(basePos); camera.quaternion.copy(baseQuat);
    }
    if (applied && camera.fov === leftFov) camera.fov = baseFov;
    basePos.copy(camera.position); baseQuat.copy(camera.quaternion); baseFov = camera.fov;

    trauma = Math.max(0, trauma - traumaDecay * dt);
    let fov = baseFov;
    if (punchT < punchDur) {
      punchT += dt;
      const k = Math.min(1, punchT / punchDur);
      // fast attack, springy release
      const env = k < 0.15 ? k / 0.15 : Math.pow(1 - (k - 0.15) / 0.85, 2) * Math.cos((k - 0.15) * 9) * 1;
      fov += punchAmt * env;
    }
    const s = rm() || opts.shake?.() === false ? 0 : trauma * trauma;
    if (s > 0) {
      const f = 22;
      const yaw = 0.06 * s * noise1(t * f, 1), pitch = 0.06 * s * noise1(t * f, 2), roll = 0.09 * s * noise1(t * f, 3);
      camera.quaternion.multiply(tmpQ.setFromAxisAngle(axis.set(0, 1, 0), yaw));
      camera.quaternion.multiply(tmpQ.setFromAxisAngle(axis.set(1, 0, 0), pitch));
      camera.quaternion.multiply(tmpQ.setFromAxisAngle(axis.set(0, 0, 1), roll));
      axis.set(noise1(t * f, 4), noise1(t * f, 5), 0).multiplyScalar(0.25 * s).applyQuaternion(baseQuat);
      camera.position.add(axis);
    }
    if (fov !== camera.fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    else if (applied && leftFov !== baseFov) camera.updateProjectionMatrix();
    leftPos.copy(camera.position); leftQuat.copy(camera.quaternion); leftFov = camera.fov;
    applied = true;
  }

  // --- money pops (stacked) ---
  let recent: number[] = [];
  function moneyPop(amount: number, screenX?: number, screenY?: number): void {
    if (!amount) return;
    const now = performance.now();
    recent = recent.filter((r) => now - r < 900);
    const slot = recent.length % 5;
    recent.push(now);
    const w = layer.clientWidth || innerWidth, h = layer.clientHeight || innerHeight;
    const x = (screenX ?? w / 2) + (slot ? (slot % 2 ? 1 : -1) * (40 + slot * 22) : 0);
    const y = (screenY ?? h * 0.42) - slot * 62;
    const el = document.createElement("div");
    const gain = amount > 0;
    el.className = "jx-pop " + (gain ? "gain" : "loss") + (Math.abs(amount) >= 500 ? " big" : "");
    el.textContent = (gain ? "+" : "-") + money(amount);
    el.style.setProperty("--x", x.toFixed(0) + "px");
    el.style.setProperty("--y", y.toFixed(0) + "px");
    el.style.setProperty("--r", ((Math.random() * 10 - 5) | 0) + "deg");
    const dur = rm() ? 0.9 : gain ? 1.3 : 1.2;
    el.style.setProperty("--jx-dur", dur + "s");
    layer.appendChild(el);
    setTimeout(() => el.remove(), dur * 1000 + 50);
  }

  // --- big win / big loss overlay ---
  let over: { el: HTMLElement; raf: number; timer: number } | null = null;
  function closeOverlay(): void {
    if (!over) return;
    const o = over; over = null;
    cancelAnimationFrame(o.raf); clearTimeout(o.timer);
    o.el.classList.add("out");
    o.el.style.pointerEvents = "none";
    setTimeout(() => o.el.remove(), 360);
  }
  function overlay(cls: string, title: string, amount: number, prefix: string, label: string | undefined, countUp: boolean): void {
    closeOverlay();
    const el = document.createElement("div");
    el.className = "jx-over " + cls;
    el.innerHTML = `<div class="jx-rays"></div><div class="jx-card"><div class="jx-title"></div><div class="jx-amt"></div></div><div class="jx-skip">TAP TO SKIP</div>`;
    el.querySelector(".jx-title")!.textContent = title;
    if (countUp && cls !== "t1" && !rm()) { // big wins rain confetti and coins (built once per celebration, CSS does the motion)
      const n = cls === "t4" ? 70 : cls === "t3" ? 50 : 30, burst = document.createElement("div");
      burst.className = "jx-burst";
      for (let i = 0; i < n; i++) {
        const s = document.createElement("i");
        s.className = i % 3 === 0 ? "jx-coin" : "jx-conf";
        s.style.cssText = `--x:${(Math.random() * 100).toFixed(1)}vw;--d:${(0.9 + Math.random() * 1.6).toFixed(2)}s;--w:${(Math.random() * 0.6).toFixed(2)}s;--r:${Math.round(Math.random() * 720 - 360)}deg;--c:${["#f2b632", "#ff3d7f", "#2bb3a3", "#7dff5c", "#fff"][i % 5]}`;
        burst.appendChild(s);
      }
      el.appendChild(burst);
    }
    const amtEl = el.querySelector<HTMLElement>(".jx-amt")!;
    if (label) {
      const l = document.createElement("div");
      l.className = "jx-label"; l.textContent = label;
      el.querySelector(".jx-card")!.appendChild(l);
    }
    const total = Math.abs(amount);
    const countMs = countUp ? (rm() ? 450 : Math.min(1600, 700 + total / 8)) : 0;
    const stayMs = rm() ? 1800 : 2600;
    const start = performance.now();
    let lastShown = -1, lastTick = 0;
    const o = { el, raf: 0, timer: 0 };
    const frame = (now: number) => {
      const k = countMs ? Math.min(1, (now - start) / countMs) : 1;
      const v = Math.round(total * (1 - Math.pow(1 - k, 3)));
      if (v !== lastShown) {
        amtEl.textContent = prefix + money(v);
        lastShown = v;
        if (k < 1 && now - lastTick > 65) {
          lastTick = now;
          if (sfx) playSound("tick");
          if (!rm()) { amtEl.classList.remove("tick"); void amtEl.offsetWidth; amtEl.classList.add("tick"); }
        }
      }
      if (k < 1) o.raf = requestAnimationFrame(frame);
    };
    o.raf = requestAnimationFrame(frame);
    amtEl.textContent = prefix + money(countUp ? 0 : total);
    o.timer = window.setTimeout(closeOverlay, countMs + stayMs - 800);
    el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      // first tap finishes the count, second dismisses
      if (lastShown !== total) { cancelAnimationFrame(o.raf); amtEl.textContent = prefix + money(total); lastShown = total; }
      else closeOverlay();
    });
    layer.appendChild(el);
    over = o;
  }
  function bigWin(amount: number, label?: string): void {
    const tier = BIG_WIN_TIERS.find((x) => amount >= x.min) ?? BIG_WIN_TIERS[2];
    overlay(tier.cls, tier.title, amount, "+", label, true);
    if (sfx) playSound("bigwin");
    const lvl = tier.cls === "t4" ? 1.25 : tier.cls === "t3" ? 1 : tier.cls === "t2" ? 0.7 : 0.45;
    shake(lvl, 0.6 + lvl * 0.6);
    punch(-6 - lvl * 8, 0.5);
    hitStop(tier.cls === "t1" ? 60 : 120);
  }
  function bigLoss(amount: number, label?: string): void {
    overlay("loss", "OOF", amount, "-", label ?? "the house says thank you", false);
    if (sfx) playSound("flop");
    shake(0.35, 0.5);
  }

  // --- streak badge ---
  let streakEl: HTMLElement | null = null;
  function streak(n: number): void {
    if (n < 2) return;
    streakEl?.remove();
    const el = document.createElement("div");
    el.className = "jx-streak" + (n >= 5 ? " hot" : "");
    el.innerHTML = `${n >= 5 ? "ON FIRE" : "HOT STREAK"} <b>x${n}</b>`;
    layer.appendChild(el);
    streakEl = el;
    setTimeout(() => el.remove(), 2450);
  }

  function shake(strength: number, seconds = 0.4): void {
    const s = Math.max(0, Math.min(1, strength));
    trauma = Math.min(1, Math.max(trauma, s) + s * 0.25);
    traumaDecay = trauma / Math.max(0.05, seconds);
  }
  function punch(fovDelta: number, seconds = 0.35): void {
    if (rm()) fovDelta *= 0.3;
    punchAmt = fovDelta; punchDur = Math.max(0.05, seconds); punchT = 0;
  }
  function hitStop(ms: number): void {
    stopLeft = Math.max(stopLeft, rm() ? ms * 0.5 : ms);
  }
  function vignette(kind: "danger" | "none"): void {
    vig.classList.toggle("on", kind === "danger");
  }

  const rmSync = setInterval(() => layer.classList.toggle("rm", rm()), 500);
  layer.classList.toggle("rm", rm());

  return {
    update, shake, punch, hitStop, moneyPop, bigWin, bigLoss, streak, vignette,
    get timeScale() { return stopLeft > 0 ? 0.03 : 1; },
    dispose() { closeOverlay(); clearInterval(rmSync); layer.remove(); },
  };
}
