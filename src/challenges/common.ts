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
    ctx.player.x = ARENA.spawn.x;
    ctx.player.z = ARENA.spawn.z;
    ctx.player.ry = Math.PI / 2;
    ctx.player.speed = 0;

    this.wrap = document.createElement("div");
    this.wrap.style.cssText = "position:absolute;inset:0;pointer-events:none;font-family:system-ui,sans-serif;color:#fff;text-shadow:0 3px 0 #000,0 0 8px #000;";
    this.bar = document.createElement("div");
    this.bar.style.cssText = "position:absolute;top:12px;left:0;right:0;text-align:center;font-size:22px;font-weight:800;";
    this.big = document.createElement("div");
    this.big.style.cssText = "position:absolute;top:32%;left:0;right:0;text-align:center;font-size:64px;font-weight:900;letter-spacing:2px;";
    this.wrap.append(this.bar, this.big);
    ctx.hud.appendChild(this.wrap);
    this.setBar(title + (ctx.emergency ? " 🚨 EMERGENCY" : ""));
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
