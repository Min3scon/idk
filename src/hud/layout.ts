// HUD layout rules (pure): the overlap check behind __ll.uiOverlaps(), and when the health bar and the weapon widget show.
// Safe zones (hud.css): top-left stars + objective, top-right cash, bottom-left minimap with the feed/chat column above
// it, bottom-right weapon, bottom-centre hotbar > health > prompt > subtitles, centre crosshair only while aiming.

export interface Box { name: string; left: number; top: number; right: number; bottom: number }

/** Every pair of boxes that share area (touching edges and empty boxes don't count), in input order. */
export function findOverlaps(boxes: Box[]): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (Math.min(a.right, b.right) > Math.max(a.left, b.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) out.push([a.name, b.name]);
    }
  }
  return out;
}

/** Every panel and menu that can open over the game (brew station / stir / deal, bank, homes, shop, casino tables,
 *  dealership, job board, pause/settings, big map, phone). The hotbar is the bottom UI layer: hidden while any is up. */
export const PANELS = ".ll-potions, .dlg-box, .ll-bank, .hh-panel, .sh-root, .dl-root, .jb-root, .tp-panel, .mp-panel, .hp-panel, .pk-panel, .lm-card, .hm-panel, .hm-big-map, .hm-phone.on";

export const HEALTH_LOW = 30;
export const HEALTH_LINGER_MS = 5000;
/** Schedule 1 rule: hidden by default; shows after a hit (5 s), while low, with the backpack open, or always (setting). */
export const healthShown = (s: { hp: number; hurtAt: number; now: number; open: boolean; always: boolean }) =>
  s.always || s.open || s.hp < HEALTH_LOW || (s.hp < 100 && s.now - s.hurtAt < HEALTH_LINGER_MS);

export const WEAPON_LINGER_MS = 3000;
/** GTA rule: nothing for empty hands; a held weapon shows while aiming / firing and 3 s after. */
export const weaponShown = (s: { armed: boolean; activeAt: number; now: number }) => s.armed && s.now - s.activeAt < WEAPON_LINGER_MS;
