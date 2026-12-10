// Wanted stars are drawn by the HUD, top left above the goal (src/hud/hud.ts). The ticket-13 widget that lived here sat
// top right over the money stack (it covered "Crew debt" at 5 stars).
// shortcut: re-exported so wanted.ts (C3's file this round) needs no edit; import it from the HUD there and delete this.
export { setStars } from "../hud/hud";
