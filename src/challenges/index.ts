// Arena challenges: short silly mini-games played in the player's own browser. Score 0..1 goes to the server.

import type { Scene } from "three";
import type { ChallengeKind } from "../../shared/protocol";
import { ChickenRun } from "./chicken";
import { DucksRun } from "./ducks";
import { MeatballRun } from "./meatball";

export interface ChallengeCtx {
  scene: Scene;
  /** Written by the challenge every update; the integrator renders the avatar here. */
  player: { x: number; z: number; ry: number; speed: number };
  /** Read-only, updated each frame: screen-space direction, +x right, +y down (= +Z world). */
  input: { x: number; y: number };
  seed: number;
  /** Broke-mode version: harder. */
  emergency: boolean;
  /** Empty full-screen div (pointer-events none) for timer/score text. */
  hud: HTMLElement;
  /** Player got knocked over: avatar should do a funny tumble. */
  onFlop(): void;
}

export interface ChallengeRun {
  update(dt: number): void;
  readonly done: boolean;
  /** 0..1, valid when done. */
  readonly score: number;
  dispose(): void;
}

export function startChallenge(kind: ChallengeKind, ctx: ChallengeCtx): ChallengeRun {
  switch (kind) {
    case "chicken":
      return new ChickenRun(ctx);
    case "meatball":
      return new MeatballRun(ctx);
    case "ducks":
      return new DucksRun(ctx);
  }
}
