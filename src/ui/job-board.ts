// Job board: the lobby kiosk menu where you pick a side job (Vault Run, Laser Grid, Chip Courier,
// Count the Shoe). Also exports jobLog(), the per-round "done" record shared with the HUD tracker.
import "./job-board.css";
import type { Net } from "../net/types";
import type { ChallengeKind } from "../../shared/protocol";
import { ARENA, CHALLENGE_INFO, CHALLENGE_NAMES } from "../../shared/layout";
import { MAX_CHALLENGES_PER_ROUND } from "../../shared/room";

export const JOB_KINDS: ChallengeKind[] = ["vault", "lasers", "courier", "counter"];

export interface JobLog {
  /** Jobs you finished this round (any score). */
  readonly done: ReadonlySet<ChallengeKind>;
  /** Rewarded jobs you have left this round. */
  left(): number;
}

const logs = new WeakMap<Net, JobLog>();

/** One shared log per Net: counts your finished jobs this round (resets when the round changes). */
export function jobLog(net: Net): JobLog {
  let log = logs.get(net);
  if (log) return log;
  const done = new Set<ChallengeKind>();
  let count = 0;
  let round = net.state.round;
  const sync = () => {
    if (net.state.round !== round || net.state.phase !== "playing") {
      round = net.state.round;
      done.clear();
      count = 0;
    }
  };
  net.on("challenge_result", (m) => {
    sync();
    if (m.by !== net.myId) return;
    done.add(m.kind);
    count++;
  });
  log = {
    get done() {
      sync();
      return done;
    },
    left: () => (sync(), Math.max(0, MAX_CHALLENGES_PER_ROUND - count)),
  };
  logs.set(net, log);
  return log;
}

/** Other players currently in the arena (on a job). */
export function crewOnTheClock(net: Net): string[] {
  return net.state.players.filter((p) => p.id !== net.myId && p.connected && p.x >= ARENA.minX - 0.5).map((p) => p.name);
}

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const secs = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * Open the job board menu. Arrow keys / 1-4 to choose, Enter or click to take the job, Esc to close.
 * `busy` (optional): who is doing which job, if the caller knows; shown as "on the clock".
 * Returns a close function (does not call onClose).
 */
export function openJobBoard(
  root: HTMLElement,
  net: Net,
  opts: { onPick(kind: ChallengeKind): void; onClose(): void; busy?: () => Partial<Record<ChallengeKind, string>> },
): () => void {
  const log = jobLog(net);
  const wrap = document.createElement("div");
  wrap.className = "jb-root";
  wrap.innerHTML = `<div class="jb-board" role="dialog" aria-label="Job board">
    <div class="jb-head"><div><div class="jb-kicker">Back of house</div><h2>Job Board</h2></div><div class="jb-meta"></div><button type="button" class="jb-x" aria-label="Close">×</button></div>
    <div class="jb-grid"></div>
    <div class="jb-foot">Arrows or 1-4 to choose · Enter to take the job · Esc to close</div>
  </div>`;
  root.append(wrap);
  const grid = wrap.querySelector<HTMLDivElement>(".jb-grid")!;
  const meta = wrap.querySelector<HTMLDivElement>(".jb-meta")!;
  let sel = 0;

  const cards = JOB_KINDS.map((kind, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "jb-card";
    b.innerHTML = `<div class="jb-num">No. ${i + 1}</div><h3></h3><p class="jb-pitch"></p>
      <div class="jb-row"><span class="jb-pips"></span><span class="jb-pay"></span></div>
      <div class="jb-status"></div>`;
    b.querySelector("h3")!.textContent = CHALLENGE_NAMES[kind];
    b.querySelector(".jb-pitch")!.textContent = CHALLENGE_INFO[kind].pitch;
    const pips = b.querySelector(".jb-pips")!;
    for (let k = 0; k < 3; k++) {
      const s = document.createElement("i");
      if (k < CHALLENGE_INFO[kind].difficulty) s.className = "on";
      pips.append(s);
    }
    b.addEventListener("click", () => pick(i));
    b.addEventListener("mouseenter", () => ((sel = i), render()));
    grid.append(b);
    return b;
  });

  const status = (kind: ChallengeKind) => {
    const info = net.challenges.find((c) => c.kind === kind);
    const wait = info ? info.readyAt - net.serverNow() : 0;
    const who = opts.busy?.()[kind];
    if (log.left() <= 0) return { ok: false, cls: "locked", text: "Locked · out of jobs this round" };
    if (net.state.phase !== "playing") return { ok: false, cls: "locked", text: "Start the run first" };
    if (wait > 0) return { ok: false, cls: "cool", text: `Cooling down · ${secs(wait)}` };
    if (who) return { ok: true, cls: "busy", text: `${who} is on the clock` };
    if (log.done.has(kind)) return { ok: true, cls: "done", text: "Done this round · take it again" };
    return { ok: true, cls: "ready", text: "Ready · take the job" };
  };

  const pick = (i: number) => {
    sel = i;
    if (!status(JOB_KINDS[i]).ok) return render();
    opts.onPick(JOB_KINDS[i]);
  };

  function render() {
    const broke = net.state.brokeMode;
    const crew = crewOnTheClock(net);
    meta.textContent = `${log.left()} of ${MAX_CHALLENGES_PER_ROUND} jobs left this round${crew.length ? ` · ${crew.join(", ")} on the clock` : ""}`;
    wrap.classList.toggle("jb-broke", broke);
    JOB_KINDS.forEach((kind, i) => {
      const c = cards[i];
      const info = net.challenges.find((x) => x.kind === kind);
      const base = info?.maxReward ?? 0;
      const pay = c.querySelector(".jb-pay")!;
      const txt = broke ? `Emergency ${money(base * 3)}` : `${money(base)} · emergency ${money(base * 3)}`;
      if (pay.textContent !== txt) pay.textContent = txt;
      const st = status(kind);
      const sEl = c.querySelector<HTMLDivElement>(".jb-status")!;
      if (sEl.textContent !== st.text) sEl.textContent = st.text;
      sEl.className = `jb-status jb-${st.cls}`;
      c.classList.toggle("jb-sel", i === sel);
      c.classList.toggle("jb-off", !st.ok);
      c.setAttribute("aria-disabled", String(!st.ok));
    });
  }

  const onKey = (e: KeyboardEvent) => {
    const n = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(e.code);
    let used = true;
    if (e.code === "Escape") opts.onClose();
    else if (n >= 0) pick(n);
    else if (e.code === "ArrowRight" || e.code === "ArrowDown" || e.code === "KeyD" || e.code === "KeyS") (sel = (sel + 1) % 4), render();
    else if (e.code === "ArrowLeft" || e.code === "ArrowUp" || e.code === "KeyA" || e.code === "KeyW") (sel = (sel + 3) % 4), render();
    else if (e.code === "Enter" || e.code === "Space" || e.code === "KeyE") pick(sel);
    else used = false;
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  addEventListener("keydown", onKey, true);
  wrap.querySelector(".jb-x")!.addEventListener("click", () => opts.onClose());
  wrap.addEventListener("pointerdown", (e) => {
    if (e.target === wrap) opts.onClose();
  });
  render();
  const timer = setInterval(render, 250);
  return () => {
    clearInterval(timer);
    removeEventListener("keydown", onKey, true);
    wrap.remove();
  };
}
