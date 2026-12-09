// Keyboard driving: W/S or ↑/↓ throttle / brake-reverse, A/D or ←/→ steer, Space handbrake, H honk.
// Tracks its own key state so it never fights src/input.ts (the on-foot controls); main.ts just reads
// readDrive() while the player is driving and ignores the on-foot movement then.
import type { CarInput } from "./physics";

export interface DriveInput extends CarInput {
  /** True once per H press (edge), cleared by readDrive(). */
  honk: boolean;
}

const keys = new Set<string>();
let honkQueued = false;
/** Touch / gamepad hooks can write here (e.g. a phone joystick): merged with the keys. */
const external = { throttle: 0, steer: 0, brake: false };

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
};

if (typeof window !== "undefined") {
  addEventListener("keydown", (e) => {
    if (typing(e)) return;
    if (e.code === "KeyH" && !e.repeat) honkQueued = true;
    keys.add(e.code);
  });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("blur", () => { keys.clear(); honkQueued = false; });
}

const down = (...codes: string[]) => codes.some((c) => keys.has(c));

const out: DriveInput = { throttle: 0, steer: 0, brake: false, honk: false };

/** Current driving input. Returns the same object every call (copy it if you keep it). */
export function readDrive(): DriveInput {
  const fwd = down("KeyW", "ArrowUp") ? 1 : 0, back = down("KeyS", "ArrowDown") ? 1 : 0;
  const right = down("KeyD", "ArrowRight") ? 1 : 0, left = down("KeyA", "ArrowLeft") ? 1 : 0;
  out.throttle = clamp(fwd - back + external.throttle);
  out.steer = clamp(right - left + external.steer);
  out.brake = down("Space") || external.brake;
  out.honk = honkQueued;
  honkQueued = false;
  return out;
}

/** For on-screen controls (phone): set analogue values; reset to 0 on release. */
export function setExternalDrive(throttle: number, steer: number, brake: boolean): void {
  external.throttle = throttle; external.steer = steer; external.brake = brake;
}
/** For an on-screen honk button. */
export function queueHonk(): void { honkQueued = true; }

const clamp = (v: number) => Math.max(-1, Math.min(1, v));
