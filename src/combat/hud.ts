// Combat HUD (DOM): crosshair, hit / kill markers, the weapon wheel and the downed overlay. Health, armour, weapon,
// ammo and the revive prompt go to the game HUD (src/hud/hud.ts: minimap ring, weapon corner, the one prompt style).
// Updated only when values change.

import { WEAPON, WEAPON_IDS, type WeaponId } from "../../shared/combat/weapons";
import { setPrompt, setVitals, setWeapon } from "../hud/hud";
import { WEAPON_ICON, svgIcon } from "../hud/icons";

/** Settings hooks (the settings ticket adds UI): aim look-speed multiplier, crosshair colour and size. */
export const combatPrefs = { aimSensitivity: 0.6, crosshairColor: "#fff1d6", crosshairSize: 1 };

const INK = "#1b0f2e";

export function createCombatHud() {
  const root = document.createElement("div");
  root.className = "ll-combat";
  root.innerHTML = `<style>
.ll-combat{position:fixed;inset:0;pointer-events:none;z-index:14;font:800 15px Nunito,system-ui,sans-serif;color:#fff1d6}
.ll-combat .xh{position:absolute;left:50%;top:50%;width:0;height:0;display:none}
.ll-combat .xh i{position:absolute;background:var(--xc);box-shadow:0 0 0 1.5px ${INK};border-radius:2px}
.ll-combat .xh .d{width:4px;height:4px;left:-2px;top:-2px;border-radius:50%}
.ll-combat .hm{position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px;opacity:0}
.ll-combat .hm i{position:absolute;left:13px;top:-2px;width:4px;height:12px;background:#fff;box-shadow:0 0 0 1.5px ${INK};border-radius:2px}
.ll-combat .hm.on{animation:llhm .22s ease-out}
.ll-combat .hm.head i{background:#f2b632}
.ll-combat .hm.kill i{background:#ff3d7f;height:16px}
.ll-combat .kill{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);font:400 34px 'Bowlby One',system-ui,sans-serif;color:#f2b632;text-shadow:3px 3px 0 ${INK};opacity:0}
.ll-combat .kill.on{animation:llkill .9s ease-out}
@keyframes llhm{0%{opacity:1;transform:scale(1.5)}100%{opacity:0;transform:scale(1)}}
@keyframes llkill{0%{opacity:0;transform:translate(-50%,-50%) scale(1.4)}15%{opacity:1;transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{opacity:0}}
.ll-combat .ouch{position:absolute;inset:0;box-shadow:inset 0 0 90px 30px rgba(255,61,127,.55);opacity:0}
.ll-combat .ouch.on{animation:llouch .35s ease-out}
@keyframes llouch{0%{opacity:1}100%{opacity:0}}
.ll-combat .wheel{position:absolute;left:50%;top:50%;width:340px;height:340px;margin:-170px;border-radius:50%;background:rgba(27,15,46,.9);box-shadow:inset 0 0 0 3px ${INK};display:none}
.ll-combat .wheel div{position:absolute;width:84px;height:62px;margin:-31px -42px;border-radius:12px;display:grid;justify-items:center;align-content:center;gap:4px;font-size:12px;line-height:1.1;color:#fff1d6}
.ll-combat .wheel svg{width:56px;height:28px;fill:currentColor}
.ll-combat .wheel div.no{opacity:.3}
.ll-combat .wheel div.sel{background:#f2b632;color:${INK}}
.ll-combat .wheel b{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font:400 20px 'Bowlby One',system-ui,sans-serif;white-space:nowrap}
.ll-combat .down{position:absolute;inset:0;display:none;place-items:center;text-align:center;background:rgba(27,15,46,.55);font:400 44px 'Bowlby One',system-ui,sans-serif;text-shadow:4px 4px 0 ${INK}}
.ll-combat .down small{display:block;font:800 18px Nunito,system-ui,sans-serif;margin-top:8px;text-shadow:2px 2px 0 ${INK}}
@media (prefers-reduced-motion: reduce){.ll-combat .kill.on{animation-duration:1.4s}}
</style>
<div class="ouch"></div><div class="xh"><i class="d"></i><i></i><i></i><i></i><i></i></div><div class="hm"><i></i><i></i><i></i><i></i></div><div class="kill">FLATTENED!</div>
<div class="wheel"><b></b></div><div class="down"></div>`;
  document.body.append(root);
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const xh = $(".xh"), hm = $(".hm"), kill = $(".kill"), ouch = $(".ouch"), wheel = $(".wheel"), down = $(".down"), wheelName = $(".wheel b");
  // Hit marker: four ticks rotated into an X.
  hm.querySelectorAll("i").forEach((el, i) => { (el as HTMLElement).style.transform = `rotate(${45 + i * 90}deg)`; (el as HTMLElement).style.transformOrigin = "2px 17px"; });
  const slots = WEAPON_IDS.map((id, i) => {
    const el = document.createElement("div");
    const a = (i / WEAPON_IDS.length) * Math.PI * 2;
    el.style.left = `${170 + Math.sin(a) * 118}px`;
    el.style.top = `${170 - Math.cos(a) * 118}px`;
    el.append(svgIcon(WEAPON_ICON[id], "", true), WEAPON[id].name);
    wheel.append(el);
    return el;
  });
  const restart = (el: HTMLElement, cls = "on") => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
  let last = "";

  function crosshair(show: boolean, spread: number) {
    xh.style.display = show ? "block" : "none";
    if (!show) return;
    const g = (4 + spread * 260) * combatPrefs.crosshairSize, L = 8 * combatPrefs.crosshairSize;
    xh.style.setProperty("--xc", combatPrefs.crosshairColor);
    const ticks = xh.querySelectorAll<HTMLElement>("i:not(.d)");
    const pos = [[-1.5, -g - L, 3, L], [-1.5, g, 3, L], [-g - L, -1.5, L, 3], [g, -1.5, L, 3]];
    ticks.forEach((t, i) => { const [x, y, w, h] = pos[i]; t.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`; });
  }

  return {
    crosshair,
    hit(head: boolean, downed: boolean) {
      hm.classList.toggle("head", head);
      hm.classList.toggle("kill", downed);
      restart(hm);
      if (downed) restart(kill);
    },
    ouch() { restart(ouch); },
    status(weapon: WeaponId, mag: number, reserve: number, reloading: boolean, hp: number, armour: number) {
      const key = `${weapon}|${mag}|${reserve}|${reloading}|${hp}|${armour}`;
      if (key === last) return;
      last = key;
      setVitals(hp, armour);
      setWeapon(weapon, mag, reserve, reloading);
    },
    /** Weapon wheel: index under the mouse (or -1), owned weapons lit. */
    wheel(open: boolean, sel = -1, owned?: (id: WeaponId) => boolean) {
      wheel.style.display = open ? "block" : "none";
      if (!open) return;
      slots.forEach((el, i) => { el.classList.toggle("sel", i === sel); el.classList.toggle("no", !!owned && !owned(WEAPON_IDS[i])); });
      wheelName.textContent = sel >= 0 ? WEAPON[WEAPON_IDS[sel]].name : "";
    },
    downed(text: string | null) {
      down.style.display = text ? "grid" : "none";
      if (text) down.innerHTML = text;
    },
    /** The revive prompt, in the HUD's one prompt style (key E). */
    prompt(text: string | null, progress = 0) {
      setPrompt(text, "E", text ? progress : -1);
    },
  };
}

export type CombatHud = ReturnType<typeof createCombatHud>;
