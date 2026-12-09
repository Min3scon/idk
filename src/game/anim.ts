// Which body animation a player shows (mine is sent to the server; remotes come back in snapshots).
import type { Anim } from "../../shared/protocol";

/** Halfway between walk (4.6) and sprint (6.0) speed in src/player.ts. */
const RUN_SPEED = 5.3;

export function chooseAnim(p: { speed: number; seat?: "table" | "driver" | "passenger" | null }): Anim {
  if (p.seat === "driver") return "drive";
  if (p.seat) return "sit";
  return p.speed > RUN_SPEED ? "run" : p.speed > 0.3 ? "walk" : "idle";
}
