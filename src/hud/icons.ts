// The HUD's one icon set: filled, chunky glyphs on a 24 px grid (weapons on 48 x 24), even-odd for cut-outs.
// The same path strings draw inline SVG in the DOM and Path2D blips on the map canvases.

import type { WeaponId } from "../../shared/combat/weapons";
import type { PlaceKind } from "../../shared/town";

export const ICON = {
  star: "M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z",
  cash: "M2 6h20v12H2z M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 1 0 0-6.4z M4.5 8.5h2v2h-2z M17.5 13.5h2v2h-2z",
  mug: "M3 6h14v7a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z M17 8h1.5a3.3 3.3 0 0 1 0 6.6H17v-2.2h1.5a1.1 1.1 0 0 0 0-2.2H17z M3 20.5h14V22H3z",
  glass: "M3 3h18l-7.5 9v7H17v2H7v-2h3.5v-7z",
  car: "M5.5 10.5L7.5 5h9l2 5.5H20a2 2 0 0 1 2 2V17h-2.3a2.6 2.6 0 0 1-5 0H9.3a2.6 2.6 0 0 1-5 0H2v-4.5a2 2 0 0 1 2-2z M8.8 7l-1.2 3.5h8.8L15.2 7z",
  cross: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
  shield: "M12 2l8.5 3v6c0 5.2-3.6 9.4-8.5 11-4.9-1.6-8.5-5.8-8.5-11V5z M12 7l1.3 2.8 3 .4-2.2 2.1.6 3L12 13.9l-2.7 1.4.6-3-2.2-2.1 3-.4z",
  house: "M12 2.5l10 9h-3V21h-5v-6h-4v6H5v-9.5H2z",
  fin: "M3 18.5c5.5-1.5 8.5-7 9.5-15.5 3.5 4.5 6.5 10 8 15.5z M2 19.5h20V22H2z",
  dice: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M8 6.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 1 0 0-3.4z M12 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 1 0 0-3.4z M16 14.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 1 0 0-3.4z",
  bag: "M4.5 8h15l-1.2 13.5H5.7z M8.5 8V6.5a3.5 3.5 0 0 1 7 0V8h-2V6.5a1.5 1.5 0 0 0-3 0V8z",
  fuel: "M4 3h9.5v18H4z M6.2 5.2v4.6h5.1V5.2z M14.5 8h2.2l3.3 3.3v7.2a2 2 0 0 1-4 0V15h-1.5v-2h3.5v5.5h0V12.1L16 10h-1.5z",
  scissors: "M6 2.5a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 1 0 0-6.4z M6 15.1a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 1 0 0-6.4z M8.3 7.4L21.5 18l-1.6 1.8L7.2 9.3z M8.3 16.6L21.5 6l-1.6-1.8L7.2 14.7z",
  person: "M12 2.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 1 0 0-9z M3.5 21.5a8.5 7.5 0 0 1 17 0z",
  bubble: "M4 3.5h16a2 2 0 0 1 2 2V16a2 2 0 0 1-2 2h-9.5L5 22.5V18H4a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2z",
  map: "M2 5.5L8 3l8 3 6-2.5V19l-6 2.5-8-3L2 21z M7.4 4.6v13.5h1.2V4.6z M15.4 7.5v13h1.2v-13z",
  camera: "M8 5l1.6-2.3h4.8L16 5h4a2 2 0 0 1 2 2v11.5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M12 8.3a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 1 0 0-9.2z",
  sliders: "M3 5.5h18v2H3z M3 11h18v2H3z M3 16.5h18v2H3z M6.5 3.5h3.5v6H6.5z M14 9h3.5v6H14z M9 14.5h3.5v6H9z",
  phone: "M6.6 2.4l3.2.6 1.3 4.6-2.4 1.7a12.5 12.5 0 0 0 6.9 6.9l1.7-2.4 4.6 1.3.6 3.2c.2 1.3-.8 2.4-2.1 2.5C10.5 21.5 2.5 13.5 3.1 4.6c.1-1.3 1.2-2.3 2.5-2.2z",
  pin: "M12 1.5a7.5 7.5 0 0 1 7.5 7.5c0 5.4-7.5 13.5-7.5 13.5S4.5 14.4 4.5 9A7.5 7.5 0 0 1 12 1.5z M12 6.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 1 0 0-5.6z",
  rover: "M2 7a2 2 0 0 1 2-2h12.5l4 5H21a1 1 0 0 1 1 1v6h-2.3a2.6 2.6 0 0 1-5 0H9.3a2.6 2.6 0 0 1-5 0H2z M4.5 7.2v3.6h4V7.2z M10.5 7.2v3.6h6.8l-2.9-3.6z",
  alert: "M12 2L1 21.5h22z M10.8 9h2.4v6.2h-2.4z M10.8 16.8h2.4v2.4h-2.4z",
  back: "M15.5 3.5L7 12l8.5 8.5 1.8-1.8L10.6 12l6.7-6.7z",
  heel: "M2.5 4.5c1.6 0 2.9.7 3.9 1.9l3.4 4.4c1.4 1.8 3.4 3 5.6 3.5l4.1.9c1.4.3 2.5 1.6 2.5 3.1V20H11.6c-1.9 0-3.6-.9-4.7-2.4L5.6 15.8V21.5H2.5z",
} as const;
export type IconName = keyof typeof ICON;

/** Side-on silhouettes, facing right, 48 x 24. */
export const WEAPON_ICON: Record<WeaponId, string> = {
  fists: "M11 8a3 3 0 0 1 3-3h13a3 3 0 0 1 3 3v2h1.5a4.5 4.5 0 0 1 4.5 4.5v1a6 6 0 0 1-6 6H17a6 6 0 0 1-6-6z M15 8.5h2v4.5h-2z M20 8.5h2v4.5h-2z M25 8.5h2v4.5h-2z",
  bat: "M3.5 15.2l31.2-7.4a3.8 3.8 0 0 1 1.8 7.3L4.6 18.3a1.6 1.6 0 0 1-1.1-3.1z",
  knife: "M4 10.5h13v4.5H6.2A2.2 2.2 0 0 1 4 12.8z M17.5 9h2.5v7.5h-2.5z M20 10.5h17l7-2-5 6.5H20z",
  pistol: "M7 5.5h28.5v6.5H20l-1.2 2.5H15.5L13 22H6.5l3.1-9a3 3 0 0 0-2.6-3z M35.5 6.5h4.5v4.5h-4.5z",
  smg: "M5 6.5h31v6.5H26v3h-3.5v-3h-3l-2.4 8H11l2.4-8H9.5L5 11z M36 7.5h6.5v3.5H36z M22.5 13h3v8.5h-3z",
  shotgun: "M1.5 12.5l10-3.5H46v3.5H16.5l-2.5 2.5H10l-5.5 5.5H1z M20 12.5h12v3.5H20z",
  rifle: "M1.5 11.5l10-2.5h4.5V6.5h4V9H40v2.5h6.5V14H22v2h-2.8v6h-3.2v-6h-4l-8.5 4.5H1z",
  launcher: "M3 8h34.5l6.5-2.5v13l-6.5-2.5H3z M13 16h3.2v5.5H13z M24 16h3.2v5.5H24z",
};

const NS = "http://www.w3.org/2000/svg";
/** Inline SVG element for a glyph (fill: currentColor). */
export function svgIcon(path: string, cls = "", wide = false): SVGSVGElement {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox", wide ? "0 0 48 24" : "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  if (cls) s.setAttribute("class", cls);
  const p = document.createElementNS(NS, "path");
  p.setAttribute("d", path);
  p.setAttribute("fill-rule", "evenodd");
  s.append(p);
  return s;
}
export const icon = (name: IconName, cls = "") => svgIcon(ICON[name], cls);

/** Map blips: glyph + disc colour per kind of place. Colours by job: gold = money, teal = cars, coral = food and
 *  drink, lavender = shops, blue = police, pink = the shark and the hospital, cream = homes. */
export const BLIP: Record<PlaceKind, { icon: IconName; bg: string; fg: string }> = {
  bank: { icon: "cash", bg: "#f2b632", fg: "#1b0f2e" },
  atm: { icon: "cash", bg: "#f2b632", fg: "#1b0f2e" },
  casino: { icon: "dice", bg: "#7a1730", fg: "#f2b632" },
  diner: { icon: "mug", bg: "#ff7a59", fg: "#1b0f2e" },
  bar: { icon: "glass", bg: "#ff7a59", fg: "#1b0f2e" },
  dealership: { icon: "car", bg: "#2bb3a3", fg: "#1b0f2e" },
  chop: { icon: "car", bg: "#2bb3a3", fg: "#1b0f2e" },
  spray: { icon: "car", bg: "#2bb3a3", fg: "#1b0f2e" },
  gas: { icon: "fuel", bg: "#2bb3a3", fg: "#1b0f2e" },
  hospital: { icon: "cross", bg: "#fff1d6", fg: "#ff3d7f" },
  police: { icon: "shield", bg: "#4f7dff", fg: "#fff1d6" },
  sharkOffice: { icon: "fin", bg: "#ff3d7f", fg: "#1b0f2e" },
  gun: { icon: "shield", bg: "#5a6070", fg: "#fff1d6" },
  house: { icon: "house", bg: "#fff1d6", fg: "#1b0f2e" },
  realestate: { icon: "house", bg: "#c48bff", fg: "#1b0f2e" },
  convenience: { icon: "bag", bg: "#c48bff", fg: "#1b0f2e" },
  pawn: { icon: "cash", bg: "#c48bff", fg: "#1b0f2e" },
  hardware: { icon: "bag", bg: "#c48bff", fg: "#1b0f2e" },
  garden: { icon: "bag", bg: "#c48bff", fg: "#1b0f2e" },
  clothes: { icon: "bag", bg: "#c48bff", fg: "#1b0f2e" },
  shoes: { icon: "heel", bg: "#ff4fa3", fg: "#1b0f2e" },
  jeweller: { icon: "bag", bg: "#c48bff", fg: "#1b0f2e" },
  barber: { icon: "scissors", bg: "#c48bff", fg: "#1b0f2e" },
};
/** The crew's own homes (homes.ts keeps this up to date): gold house blips on both maps. */
export const homeBlips: { x: number; z: number }[] = [];
export const HOME_BG = "#f2b632";
// Gun shops get the pistol, not the badge.
export const GUN_BLIP = WEAPON_ICON.pistol;

const paths = new Map<string, Path2D>();
/** Draw a blip disc with its glyph at (x, y) on a 2D canvas, `r` px radius. */
export function drawBlip(g: CanvasRenderingContext2D, x: number, y: number, r: number, path: string, bg: string, fg: string, wide = false) {
  let p = paths.get(path);
  if (!p) paths.set(path, (p = new Path2D(path)));
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = bg;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = "#1b0f2e";
  g.stroke();
  const k = (r * 1.25) / (wide ? 48 : 24);
  g.save();
  g.translate(x - (wide ? 24 : 12) * k, y - 12 * k);
  g.scale(k, k);
  g.fillStyle = fg;
  g.fill(p, "evenodd");
  g.restore();
}

/** Item glyphs for the hotbar / backpack (shared/items.ts `icon`); weapons use WEAPON_ICON, the phone uses ICON.phone. */
export const ITEM_ICON: Record<string, string> = {
  ammo: "M4.5 10h4v11h-4z M4.5 10Q6.5 3 8.5 10z M10 10h4v11h-4z M10 10Q12 3 14 10z M15.5 10h4v11h-4z M15.5 10Q17.5 3 19.5 10z",
  rocket: "M12 1.5c3 2.5 4.5 6 4.5 10V17h-9v-5.5c0-4 1.5-7.5 4.5-10z M7.5 13L4 17v3h3.5z M16.5 13l3.5 4v3h-3.5z M9.5 18h5l-1 4h-3z",
  potion: "M9 2h6v2h-1v4.2l5.6 9.3A3 3 0 0 1 17 22H7a3 3 0 0 1-2.6-4.5L10 8.2V4H9z",
  leaf: "M20.5 3.5C11 3.5 4 8 4 15.5c0 1.6.4 3 1 4.2L3 22l1.4 1 2-2.2C7.7 21.6 9.2 22 11 22c6.5 0 9.5-7 9.5-18.5z",
  shroom: "M12 3C6.5 3 2.5 6.5 2.5 11h19C21.5 6.5 17.5 3 12 3z M9.5 12h5l.8 8.5a1.5 1.5 0 0 1-1.5 1.5h-3.6a1.5 1.5 0 0 1-1.5-1.5z",
  watch: "M8.5 1.5h7l.8 3.6A7.5 7.5 0 0 1 16.3 18.9l-.8 3.6h-7l-.8-3.6A7.5 7.5 0 0 1 7.7 5.1z M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10z M11.2 8.5h1.6v3.9l2.4 1.4-.8 1.4-3.2-1.9z",
  gem: "M7 3h10l5 6-10 12.5L2 9z M7.8 5L5.2 9h4.3z M16.2 5l2.6 4h-4.3z",
  bar: "M6.5 7h11L22 18H2z M8 9l-.6 2h9.2L16 9z",
  burger: "M3 10.5C3 6 7 3.5 12 3.5S21 6 21 10.5z M2 12.5h20V15H2z M3 17h18v1.5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z",
  can: "M7 3.5h10l1 2V19l-1 2H7l-1-2V5.5z M8 8h8v8H8z",
  crowbar: "M18.5 2.5a3.5 3.5 0 0 1 2.9 5.4l-1.7-1.1a1.5 1.5 0 0 0-2.6-1.4L5.3 21.6 3.6 20.4 15.6 3.9a3.5 3.5 0 0 1 2.9-1.4z M3.6 20.4L1.5 20l.6 2.4 3.2-.8z",
  key: "M7.5 6a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z M7.5 9.5a2 2 0 1 0 0 4 2 2 0 1 0 0-4z M12.5 10.5H22v3h-2v3h-3v-3h-4.5z",
  phone: ICON.phone,
};
