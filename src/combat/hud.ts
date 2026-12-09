// Combat HUD (DOM): crosshair, hit / kill markers, health-armour-ammo panel, the weapon wheel,
// the downed overlay and the revive prompt. Updated only when values change.

import { WEAPON, WEAPON_IDS, type WeaponId } from "../../shared/combat/weapons";

/** Settings hooks (the settings ticket adds UI): aim look-speed multiplier, crosshair colour and size. */
export const combatPrefs = { aimSensitivity: 0.6, crosshairColor: "#fff1d6", crosshairSize: 1 };

const ICON: Record<WeaponId, string> = { fists: "👊", bat: "🏏", knife: "🔪", pistol: "🔫", smg: "💥", shotgun: "🧨", rifle: "🎯", launcher: "🎆" };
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
.ll-combat .hm.head i{background:#ffe14a}
.ll-combat .hm.kill i{background:#ff3fa4;height:16px}
.ll-combat .kill{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);font:900 34px 'Bowlby One',system-ui,sans-serif;color:#ffe14a;text-shadow:3px 3px 0 ${INK};opacity:0}
.ll-combat .kill.on{animation:llkill .9s ease-out}
@keyframes llhm{0%{opacity:1;transform:scale(1.5)}100%{opacity:0;transform:scale(1)}}
@keyframes llkill{0%{opacity:0;transform:translate(-50%,-50%) scale(2)}15%{opacity:1;transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{opacity:0}}
.ll-combat .panel{position:absolute;right:18px;bottom:18px;min-width:190px;padding:10px 12px;border-radius:14px;background:rgba(27,15,46,.72);border:2px solid #3ff3ff55}
.ll-combat .wname{display:flex;justify-content:space-between;gap:12px;font-size:16px}
.ll-combat .ammo{font:900 22px 'Bowlby One',system-ui,sans-serif}
.ll-combat .bar{height:9px;border-radius:5px;background:#ffffff22;margin-top:6px;overflow:hidden}
.ll-combat .bar b{display:block;height:100%;width:100%;transition:width .15s}
.ll-combat .hp b{background:linear-gradient(90deg,#7dff5a,#3ff3ff)}
.ll-combat .ar b{background:linear-gradient(90deg,#b46bff,#3fa4ff)}
.ll-combat .ouch{position:absolute;inset:0;box-shadow:inset 0 0 90px 30px #b46bffaa;opacity:0}
.ll-combat .ouch.on{animation:llouch .35s ease-out}
@keyframes llouch{0%{opacity:1}100%{opacity:0}}
.ll-combat .wheel{position:absolute;left:50%;top:50%;width:340px;height:340px;margin:-170px;border-radius:50%;background:radial-gradient(circle,rgba(27,15,46,.55) 25%,rgba(27,15,46,.85) 70%);display:none}
.ll-combat .wheel div{position:absolute;width:74px;height:74px;margin:-37px;border-radius:50%;display:grid;place-items:center;text-align:center;font-size:12px;line-height:1.1;background:#ffffff14;border:2px solid #ffffff22}
.ll-combat .wheel div span{font-size:28px;display:block}
.ll-combat .wheel div.no{opacity:.3}
.ll-combat .wheel div.sel{background:#ff3fa4;border-color:#ffe14a;transform:scale(1.15)}
.ll-combat .down{position:absolute;inset:0;display:none;place-items:center;text-align:center;background:radial-gradient(ellipse at center,rgba(180,107,255,.1) 30%,rgba(27,15,46,.7));font:900 44px 'Bowlby One',system-ui,sans-serif;text-shadow:4px 4px 0 ${INK}}
.ll-combat .down small{display:block;font:800 18px Nunito,system-ui,sans-serif;margin-top:8px;text-shadow:2px 2px 0 ${INK}}
.ll-combat .prompt{position:absolute;left:50%;bottom:22%;transform:translateX(-50%);padding:8px 14px;border-radius:12px;background:rgba(27,15,46,.8);display:none;text-align:center}
.ll-combat .prompt .bar b{background:#7dff5a;width:0}
</style>
<div class="ouch"></div><div class="xh"><i class="d"></i><i></i><i></i><i></i><i></i></div><div class="hm"><i></i><i></i><i></i><i></i></div><div class="kill">FLATTENED!</div>
<div class="panel"><div class="wname"><span class="wn"></span><span class="ammo"></span></div><div class="bar hp"><b></b></div><div class="bar ar"><b></b></div></div>
<div class="wheel"></div><div class="down"></div><div class="prompt"><span></span><div class="bar"><b></b></div></div>`;
  document.body.append(root);
  const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
  const xh = $(".xh"), hm = $(".hm"), kill = $(".kill"), ouch = $(".ouch"), wn = $(".wn"), ammo = $(".ammo");
  const hpBar = $(".hp b"), arBar = $(".ar b"), arWrap = $(".ar"), wheel = $(".wheel"), down = $(".down"), prompt = $(".prompt");
  const promptText = prompt.querySelector("span")!, promptBar = prompt.querySelector(".bar b") as HTMLElement;
  // Hit marker: four ticks rotated into an X.
  hm.querySelectorAll("i").forEach((el, i) => { (el as HTMLElement).style.transform = `rotate(${45 + i * 90}deg)`; (el as HTMLElement).style.transformOrigin = "2px 17px"; });
  const slots = WEAPON_IDS.map((id, i) => {
    const el = document.createElement("div");
    const a = (i / WEAPON_IDS.length) * Math.PI * 2;
    el.style.left = `${170 + Math.sin(a) * 120}px`;
    el.style.top = `${170 - Math.cos(a) * 120}px`;
    el.innerHTML = `<span>${ICON[id]}</span>${WEAPON[id].name}`;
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
      const w = WEAPON[weapon];
      wn.textContent = `${ICON[weapon]} ${w.name}`;
      ammo.textContent = w.melee ? "" : reloading ? "reloading…" : `${mag} / ${reserve}`;
      hpBar.style.width = `${hp}%`;
      arBar.style.width = `${armour}%`;
      arWrap.style.display = armour > 0 ? "block" : "none";
    },
    /** Weapon wheel: index under the mouse (or -1), owned weapons lit. */
    wheel(open: boolean, sel = -1, owned?: (id: WeaponId) => boolean) {
      wheel.style.display = open ? "block" : "none";
      if (!open) return;
      slots.forEach((el, i) => { el.classList.toggle("sel", i === sel); el.classList.toggle("no", !!owned && !owned(WEAPON_IDS[i])); });
    },
    downed(text: string | null) {
      down.style.display = text ? "grid" : "none";
      if (text) down.innerHTML = text;
    },
    prompt(text: string | null, progress = 0) {
      prompt.style.display = text ? "block" : "none";
      if (!text) return;
      promptText.textContent = text;
      promptBar.style.width = `${Math.round(progress * 100)}%`;
    },
  };
}

export type CombatHud = ReturnType<typeof createCombatHud>;
