// Shared plumbing for challenges: seeded rng, toon materials, HUD, countdown → play → result phases, player movement.

import { BufferGeometry, Color, Material, Mesh, MeshToonMaterial, Object3D, type Scene } from "three";
import { ARENA } from "../../shared/layout";
import type { ChallengeCtx, ChallengeRun } from "./index";

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Where every job starts. A few metres in from the arena's 3 m west wall, so the job camera
 * (about 4.6 m behind and 5.4 m up, see placeCamera in main.ts) sits inside the arena and sees the runner. */
export const START_X = ARENA.spawn.x + 2.5;

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** What a specific challenge implements. The base handles phases, HUD and cleanup. */
export interface Game {
  /** Called every frame while playing (after the countdown). Return true when the game is over. */
  play(dt: number, t: number): boolean;
  /** Called every frame during countdown and result too (idle animations). */
  animate?(dt: number, t: number): void;
  /** Final score 0..1. */
  score(): number;
  /** Line shown at the end. */
  resultText(score: number): string;
  /** Status line in the top bar while playing (only re-rendered when it changes). */
  status(t: number): string;
}

const COUNTDOWN = 3.4;
const RESULT_TIME = 2.2;

export abstract class ChallengeBase implements ChallengeRun {
  done = false;
  private finalScore = 0;
  protected readonly rng: () => number;
  protected readonly root = new Object3D();
  private readonly geos: BufferGeometry[] = [];
  private readonly mats: Material[] = [];
  private readonly wrap: HTMLDivElement;
  private readonly bar: HTMLDivElement;
  private readonly big: HTMLDivElement;
  private phase: "count" | "play" | "result" = "count";
  private phaseT = 0;
  private playT = 0;
  private lastBar = "";
  private lastBig = "";
  /** Stun timer (player can't move) and invulnerability timer. */
  protected stun = 0;
  protected invuln = 0;
  protected abstract game: Game;

  constructor(protected readonly ctx: ChallengeCtx, title: string) {
    this.rng = mulberry32(ctx.seed);
    ctx.scene.add(this.root);
    ctx.player.x = START_X;
    ctx.player.z = ARENA.spawn.z;
    ctx.player.ry = Math.PI / 2;
    ctx.player.speed = 0;

    this.wrap = document.createElement("div");
    // Top-centre job ticket (clear of the top-right money sign and bottom-right tracker).
    this.wrap.style.cssText = "position:absolute;inset:0;pointer-events:none;font-family:Nunito,system-ui,sans-serif;color:#1b0f2e;";
    const head = document.createElement("div");
    head.style.cssText = "position:absolute;top:12px;left:50%;transform:translateX(-50%);max-width:min(520px,calc(100vw - 24px));text-align:center;";
    const tag = document.createElement("div");
    tag.textContent = title + (ctx.emergency ? " · EMERGENCY" : "");
    tag.style.cssText = `display:inline-block;font-family:'Bowlby One',Impact,sans-serif;font-size:13px;letter-spacing:1px;text-transform:uppercase;padding:2px 10px;border:3px solid #1b0f2e;border-bottom:0;border-radius:8px 8px 0 0;background:${ctx.emergency ? "#7a1730" : "#f2b632"};color:${ctx.emergency ? "#fff1d6" : "#1b0f2e"};`;
    this.bar = document.createElement("div");
    this.bar.style.cssText = "background:#fff1d6;border:3px solid #1b0f2e;border-radius:10px;box-shadow:4px 4px 0 #1b0f2e;padding:6px 14px;font-size:18px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
    head.append(tag, this.bar);
    this.big = document.createElement("div");
    this.big.style.cssText = "position:absolute;top:30%;left:0;right:0;text-align:center;font-family:'Bowlby One',Impact,sans-serif;font-size:64px;letter-spacing:2px;color:#fff1d6;-webkit-text-stroke:3px #1b0f2e;paint-order:stroke fill;text-shadow:4px 4px 0 #1b0f2e;";
    this.wrap.append(head, this.big);
    ctx.hud.appendChild(this.wrap);
    this.setBar("Get ready");
  }

  /** Current objective line (for the bottom-right tracker). */
  get objective(): string {
    return this.lastBar;
  }

  /** Extra HUD layer for challenge-specific widgets (positioned under the top ticket). */
  protected get hudRoot(): HTMLDivElement {
    return this.wrap;
  }

  get score(): number {
    return this.finalScore;
  }

  protected setBar(s: string): void {
    if (s !== this.lastBar) this.bar.textContent = this.lastBar = s;
  }
  protected setBig(s: string, size = 64): void {
    if (s !== this.lastBig) {
      this.big.textContent = this.lastBig = s;
      this.big.style.fontSize = size + "px";
    }
  }

  protected toon(color: number | string, emissive = 0): MeshToonMaterial {
    const m = new MeshToonMaterial({ color: new Color(color) });
    if (emissive) m.emissive = new Color(emissive);
    this.mats.push(m);
    return m;
  }
  /** Register any material for disposal. */
  protected track<T extends Material>(m: T): T {
    this.mats.push(m);
    return m;
  }
  protected geo<T extends BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }
  protected mesh(g: BufferGeometry, m: Material, parent: Object3D = this.root): Mesh {
    const me = new Mesh(g, m);
    parent.add(me);
    return me;
  }

  /** Move the player from input; returns nothing. Writes ctx.player. */
  protected movePlayer(dt: number, b: Bounds, speed = 5): void {
    const p = this.ctx.player;
    if (this.stun > 0) {
      this.stun -= dt;
      p.speed = 0;
      return;
    }
    const ix = this.ctx.input.x;
    const iy = this.ctx.input.y;
    const len = Math.hypot(ix, iy);
    if (len < 0.05) {
      p.speed = 0;
      return;
    }
    const s = speed * Math.min(1, len);
    p.x = Math.min(b.maxX, Math.max(b.minX, p.x + (ix / len) * s * dt));
    p.z = Math.min(b.maxZ, Math.max(b.minZ, p.z + (iy / len) * s * dt));
    p.ry = Math.atan2(ix, iy);
    p.speed = s;
  }

  /** Knock the player over: flop animation + stun + short invulnerability. */
  protected flop(stunTime: number, invulnTime: number): void {
    this.stun = stunTime;
    this.invuln = invulnTime;
    this.ctx.player.speed = 0;
    this.ctx.onFlop();
  }

  update(dt: number): void {
    if (this.done) return;
    dt = Math.min(dt, 0.1);
    this.phaseT += dt;
    if (this.invuln > 0) this.invuln -= dt;
    this.game.animate?.(dt, this.playT);
    if (this.phase === "count") {
      this.ctx.player.speed = 0;
      const left = COUNTDOWN - this.phaseT;
      this.setBig(left > 2.4 ? "3" : left > 1.4 ? "2" : left > 0.4 ? "1" : "GO!", 110);
      if (left <= 0) {
        this.phase = "play";
        this.phaseT = 0;
      }
    } else if (this.phase === "play") {
      if (this.phaseT > 0.6) this.setBig("");
      this.playT += dt;
      const over = this.game.play(dt, this.playT);
      this.setBar(this.game.status(this.playT));
      if (over) {
        this.finalScore = Math.max(0, Math.min(1, this.game.score()));
        this.phase = "result";
        this.phaseT = 0;
        this.ctx.player.speed = 0;
        this.setBig(this.game.resultText(this.finalScore), 44);
      }
    } else if (this.phaseT >= RESULT_TIME) {
      this.done = true;
    }
  }

  dispose(): void {
    this.ctx.scene.remove(this.root);
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.geos.length = 0;
    this.mats.length = 0;
    this.wrap.remove();
  }
}

export function pct(score: number): string {
  return Math.round(score * 100) + "%";
}

export type { Scene };
