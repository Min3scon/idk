// Which body animation a player shows (mine is sent to the server; remotes come back in snapshots).
import type { Anim } from "../../shared/protocol";

/** Halfway between walk (4.6) and sprint (6.0) speed in src/player.ts. */
const RUN_SPEED = 5.3;

/** sneak = holding the sneak key on foot (ROB1): the tiptoe crouch, moving or not. */
export function chooseAnim(p: { speed: number; seat?: "table" | "driver" | "passenger" | null; sneak?: boolean }): Anim {
  if (p.seat === "driver") return "drive";
  if (p.seat) return "sit";
  if (p.sneak) return "sneak";
  return p.speed > RUN_SPEED ? "run" : p.speed > 0.3 ? "walk" : "idle";
}
