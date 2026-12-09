// Controls: who gets the keyboard and mouse this frame, mouse/touch look, and the camera-relative move vector.

import type { GameCtx } from "../context";
import type { System } from "../system";
import { combatPrefs } from "../../combat/hud";

const LOOK_SPEED = 0.0042;
let ctx: GameCtx;

export const controlsSystem: System = {
  name: "controls",
  init(c) {
    ctx = c;
  },
  update(dt) {
    if (!ctx.net) return;
    const { input, cam, settings } = ctx;
    input.enabled = !ctx.panelTable && !ctx.modalOpen && !ctx.talking && !ctx.closeBoard;
    if (!input.enabled) input.releaseMouse();
    const lookScale = settings.lookSensitivity * (settings.invertY ? -1 : 1);
    const [dx, dy] = input.look();
    // Aiming slows the look down; the weapon wheel takes the mouse instead.
    const k = ctx.combat.wheel ? 0 : ctx.combat.aim ? combatPrefs.aimSensitivity : 1;
    ctx.combat.wheelX += dx;
    ctx.combat.wheelY += dy;
    cam.yaw -= dx * LOOK_SPEED * Math.abs(lookScale) * k;
    cam.pitch = Math.min(1.1, Math.max(ctx.combat.aim ? -0.45 : 0.05, cam.pitch + dy * LOOK_SPEED * lookScale * k));
    input.idleLook += dt;
    // Movement is relative to where the camera looks: W = away from the camera.
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw);
    ctx.moveInput.x = input.x * cy + input.y * sy;
    ctx.moveInput.y = -input.x * sy + input.y * cy;
  },
};
