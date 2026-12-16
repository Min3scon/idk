// Everything drawn on a screen in the apartment, on canvases: the desk monitors (one atlas for all ten), the big TV
// (attract loop, or a racing game when someone plays), the whiteboard (the real priority table from #44), the test
// wall and the meeting room screen. Each redraws only when what it shows changes; the TV and the test wall animate at
// a few frames a second while they're on.
import { CanvasTexture, SRGBColorSpace } from "three";
import type { Activity, Row } from "./activity";

const INK = "#1b0f2e", CREAM = "#fff1d6", MUSTARD = "#f2b632", TEAL = "#2bb3a3", PINK = "#ff3d7f", GREEN = "#7dd35a";
const DISPLAY = '"Bowlby One", "Arial Black", Impact, sans-serif', BODY = '"Nunito", "Trebuchet MS", "Segoe UI", sans-serif';

export interface Screen { tex: CanvasTexture; g: CanvasRenderingContext2D; w: number; h: number }
export function screen(w: number, h: number): Screen {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, g: c.getContext("2d")!, w, h };
}

/** Words that fit a width, cut with an ellipsis. */
function fit(g: CanvasRenderingContext2D, s: string, w: number): string {
  if (g.measureText(s).width <= w) return s;
  while (s.length > 1 && g.measureText(s + "…").width > w) s = s.slice(0, -1);
  return s.trimEnd() + "…";
}
/** Up to `lines` wrapped lines. */
function wrap(g: CanvasRenderingContext2D, s: string, w: number, lines: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of s.split(" ")) {
    const next = cur ? cur + " " + word : word;
    if (g.measureText(next).width <= w || !cur) cur = next;
    else { out.push(cur); cur = word; }
  }
  if (cur) out.push(cur);
  if (out.length > lines) { out.length = lines; out[lines - 1] = fit(g, out[lines - 1] + " …", w); }
  return out.map((l) => fit(g, l, w));
}

// ---- desk monitors: tile i of a 4 x 4 atlas (256 x 128 each)
export const ATLAS = { cols: 4, rows: 4, tw: 256, th: 128 };
const STAGE: Record<string, string> = { "in progress": TEAL, testing: GREEN, triage: PINK };
export function drawMonitor(s: Screen, i: number, a: Activity | undefined, t: number) {
  const { g } = s, x = (i % ATLAS.cols) * ATLAS.tw, y = Math.floor(i / ATLAS.cols) * ATLAS.th, w = ATLAS.tw, h = ATLAS.th;
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  if (!a || (a.state !== "working" && a.state !== "testing")) { // free: switched off, a faint standby light
    g.fillStyle = "#07070c"; g.fillRect(x, y, w, h);
    g.fillStyle = "#1d1a2e"; g.beginPath(); g.arc(x + w - 14, y + h - 12, 3, 0, Math.PI * 2); g.fill();
    g.restore();
    return;
  }
  const col = STAGE[a.stage ?? ""] ?? TEAL;
  g.fillStyle = "#13223a"; g.fillRect(x, y, w, h);
  g.fillStyle = "#0d1828"; g.fillRect(x, y, w, 30);
  g.fillStyle = MUSTARD; g.font = `400 24px ${DISPLAY}`; g.textBaseline = "middle"; g.textAlign = "left";
  g.fillText(`#${a.issue}`, x + 10, y + 16);
  g.font = `900 14px ${BODY}`;
  const tag = (a.stage ?? "").toUpperCase(), tw = g.measureText(tag).width + 16;
  g.fillStyle = col; g.beginPath(); g.roundRect(x + w - tw - 8, y + 6, tw, 19, 9); g.fill();
  g.fillStyle = INK; g.fillText(tag, x + w - tw, y + 16);
  g.fillStyle = CREAM; g.font = `800 17px ${BODY}`;
  wrap(g, a.title ?? "", w - 20, 2).forEach((l, k) => g.fillText(l, x + 10, y + 46 + k * 19));
  // a few lines of "code" (or test results), different per desk
  for (let k = 0; k < 3; k++) {
    const r = Math.sin(i * 7.1 + k * 3.3 + t) * 0.5 + 0.5;
    g.fillStyle = a.state === "testing" ? (k === 2 ? GREEN : "#3e6a52") : ["#3b7dd8", "#c98a5e", "#8fe0c0"][k];
    g.fillRect(x + 10 + (k % 2) * 14, y + 92 + k * 10, 50 + r * 150, 5);
  }
  g.restore();
}

// ---- the big TV: the House Money attract loop, or a racing game while someone plays
export function drawTV(s: Screen, t: number, game: boolean) {
  const { g, w, h } = s;
  if (game) {
    g.fillStyle = "#5ad1ff"; g.fillRect(0, 0, w, h * 0.42);
    g.fillStyle = "#3f9b3a"; g.fillRect(0, h * 0.42, w, h);
    for (let k = 0; k < 9; k++) { // a road racing into the distance
      const z0 = ((k + (t * 2.5) % 1) / 9), z1 = ((k + 0.5 + (t * 2.5) % 1) / 9);
      const yA = h * 0.42 + (h * 0.58) * z0 * z0, yB = h * 0.42 + (h * 0.58) * z1 * z1;
      g.fillStyle = "#4a4458";
      g.beginPath(); g.moveTo(w / 2 - 8 - z0 * w * 0.45, yA); g.lineTo(w / 2 + 8 + z0 * w * 0.45, yA); g.lineTo(w / 2 + 8 + z1 * w * 0.45, yB); g.lineTo(w / 2 - 8 - z1 * w * 0.45, yB); g.fill();
      g.fillStyle = "#fff1d6"; g.fillRect(w / 2 - 1 - z0 * 2, yA, 2 + z0 * 4, (yB - yA) * 0.6);
    }
    const cx = w / 2 + Math.sin(t * 1.3) * w * 0.18;
    g.fillStyle = "#d7263d"; g.beginPath(); g.roundRect(cx - 22, h - 40, 44, 24, 6); g.fill();
    g.fillStyle = "#1b0f2e"; g.fillRect(cx - 18, h - 18, 10, 6); g.fillRect(cx + 8, h - 18, 10, 6);
    g.fillStyle = "#ffd23f"; g.font = `400 13px ${DISPLAY}`; g.textAlign = "left"; g.textBaseline = "top";
    g.fillText(`LAP 2/3   ${String(Math.floor(t * 37) % 1000).padStart(3, "0")}`, 8, 6);
    s.tex.needsUpdate = true;
    return;
  }
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, "#2a1240"); grd.addColorStop(1, "#5b2a86");
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 14; k++) { // falling coins
    const x = ((k * 53.7) % w), y = ((t * (30 + (k % 5) * 9) + k * 41) % (h + 20)) - 10, sq = Math.abs(Math.cos(t * 3 + k));
    g.fillStyle = "#f2c230"; g.beginPath(); g.ellipse(x, y, 7 * sq + 1, 7, 0, 0, Math.PI * 2); g.fill();
  }
  const bob = Math.sin(t * 2) * 3;
  g.textAlign = "center"; g.textBaseline = "middle";
  g.font = `400 34px ${DISPLAY}`; g.lineWidth = 6; g.strokeStyle = INK;
  g.strokeText("HOUSE", w / 2, h * 0.36 + bob); g.fillStyle = MUSTARD; g.fillText("HOUSE", w / 2, h * 0.36 + bob);
  g.strokeText("MONEY", w / 2, h * 0.6 - bob); g.fillStyle = PINK; g.fillText("MONEY", w / 2, h * 0.6 - bob);
  if (Math.floor(t * 1.5) % 2 === 0) { g.font = `900 13px ${BODY}`; g.fillStyle = CREAM; g.fillText("PRESS START", w / 2, h * 0.86); }
  s.tex.needsUpdate = true;
}

// ---- whiteboard: the real priority table from the roadmap issue, in marker
export function drawBoard(s: Screen, rows: Row[]) {
  const { g, w, h } = s;
  g.fillStyle = "#fbfbf6"; g.fillRect(0, 0, w, h);
  g.textAlign = "left"; g.textBaseline = "alphabetic";
  g.fillStyle = "#d7263d"; g.font = `400 40px ${DISPLAY}`;
  g.fillText("PRIORITY ORDER", 28, 56);
  g.fillStyle = "#3b7dd8"; g.font = `800 20px ${BODY}`;
  g.fillText("from the roadmap, issue #44", 410, 54);
  if (!rows.length) { g.fillStyle = "#888"; g.font = `800 28px ${BODY}`; g.fillText("Waiting for the roadmap...", 28, 130); s.tex.needsUpdate = true; return; }
  const top = 78, lh = Math.min(42, (h - top - 14) / rows.length);
  const cols = [28, 76, 600, 800], widths = [40, 510, 190, w - 820];
  g.font = `800 ${Math.round(lh * 0.62)}px ${BODY}`;
  rows.forEach((r, k) => {
    const y = top + (k + 0.75) * lh;
    g.strokeStyle = "#e6e6de"; g.lineWidth = 2; g.beginPath(); g.moveTo(20, top + (k + 1) * lh + 2); g.lineTo(w - 20, top + (k + 1) * lh + 2); g.stroke();
    [[r.order, "#d7263d"], [r.report, "#1d2a6b"], [r.owner, "#1f6b3a"], [r.state, "#5a5a66"]].forEach(([text, col], c) => {
      g.fillStyle = col; g.fillText(fit(g, text, widths[c]), cols[c], y);
    });
  });
  s.tex.needsUpdate = true;
}

// ---- test wall: four screens of play-tests (3, 4 with a late join, 8 players, host reload) while something's in testing
const RUNS = ["3 players", "4 players, late join", "8 players", "Host reload"];
export function drawTestWall(s: Screen, test: Activity | undefined, t: number) {
  const { g, w, h } = s, sw = w / 4;
  g.fillStyle = "#1b1726"; g.fillRect(0, 0, w, h);
  for (let k = 0; k < 4; k++) {
    const x = k * sw + 8, y = 8, iw = sw - 16, ih = h - 16;
    if (!test) {
      g.fillStyle = "#0b0a12"; g.fillRect(x, y, iw, ih);
      g.fillStyle = "#3a3550"; g.font = `800 20px ${BODY}`; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(k === 1 ? "No builds in testing" : "", x + iw / 2, y + ih / 2);
      continue;
    }
    g.fillStyle = "#7fc8f0"; g.fillRect(x, y, iw, ih * 0.5);
    g.fillStyle = "#8fca6a"; g.fillRect(x, y + ih * 0.5, iw, ih * 0.5);
    g.fillStyle = "#6b6478"; g.fillRect(x, y + ih * 0.66, iw, ih * 0.12);
    const n = [3, 4, 8, 4][k];
    for (let p = 0; p < n; p++) { // players running about
      const px = x + ((p * 61 + t * (20 + p * 4) + k * 30) % iw), py = y + ih * (0.6 + 0.3 * ((p * 0.37 + k * 0.2) % 1));
      g.fillStyle = ["#ff6b8b", "#3b7dd8", "#ffd23f", "#2fa79b", "#6b3fa0", "#e0772b", "#8fe0c0", "#d7263d"][p];
      g.beginPath(); g.arc(px, py, 7, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = "rgba(20,14,40,0.78)"; g.fillRect(x, y, iw, 30);
    g.fillStyle = CREAM; g.font = `900 17px ${BODY}`; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText(RUNS[k], x + 8, y + 15);
    const pass = (Math.floor(t / 3) + k) % 5 !== 0;
    g.fillStyle = pass ? GREEN : MUSTARD; g.textAlign = "right"; g.fillText(pass ? "PASS" : "RUNNING", x + iw - 8, y + 15);
    if (k === 0) { g.fillStyle = "rgba(20,14,40,0.78)"; g.fillRect(x, y + ih - 30, iw * 4 - 8, 30); }
  }
  if (test) {
    g.fillStyle = MUSTARD; g.font = `400 18px ${DISPLAY}`; g.textAlign = "left"; g.textBaseline = "middle";
    g.fillText(fit(g, `TESTING #${test.issue}: ${test.title ?? ""}`, w - 40), 16, h - 23);
  }
  s.tex.needsUpdate = true;
}

// ---- meeting room screen
export function drawMeeting(s: Screen, mode: "meeting" | "review" | "idle", issue: number | undefined, title: string, rows: Row[]) {
  const { g, w, h } = s;
  g.fillStyle = mode === "idle" ? "#0b0a12" : "#2a1240"; g.fillRect(0, 0, w, h);
  g.textAlign = "left"; g.textBaseline = "alphabetic";
  if (mode === "idle") { g.fillStyle = "#2e2840"; g.font = `400 30px ${DISPLAY}`; g.textAlign = "center"; g.fillText("HOUSE MONEY", w / 2, h / 2 + 10); s.tex.needsUpdate = true; return; }
  g.fillStyle = MUSTARD; g.font = `400 30px ${DISPLAY}`;
  g.fillText(mode === "meeting" ? "TEAM MEETING" : `REVIEW: #${issue}`, 20, 46);
  g.fillStyle = CREAM; g.font = `800 20px ${BODY}`;
  if (mode === "review") {
    wrap(g, title, w - 40, 3).forEach((l, k) => g.fillText(l, 20, 90 + k * 26));
    g.fillStyle = TEAL; g.fillText("Safety, game, tech and player votes", 20, h - 26);
  } else rows.slice(0, 6).forEach((r, k) => g.fillText(fit(g, `${r.order}. ${r.report}`, w - 40), 20, 88 + k * 30));
  s.tex.needsUpdate = true;
}
