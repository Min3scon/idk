// One slice of gameplay. Systems run in the order of SYSTEMS in registry.ts and share one GameCtx.
import type { ServerMsg } from "../../shared/protocol";
import type { GameCtx } from "./context";

export interface System {
  name: string;
  /** Once at boot, before the first frame. Keep the ctx: it is the only way to reach shared state. */
  init?(ctx: GameCtx): void;
  /** Every frame. dt is in seconds (clamped, scaled by hit-stop); now is the rAF timestamp in ms. */
  update?(dt: number, now: number): void;
  /** Every server message, fanned out to all systems (the join's starting state arrives as a "welcome"). */
  onMessage?(msg: ServerMsg): void;
  dispose?(): void;
}
