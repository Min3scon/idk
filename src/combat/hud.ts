// Combat HUD (DOM): crosshair, hit / kill markers, the weapon wheel and the downed overlay. Health, armour, weapon,
// ammo and the revive prompt go to the game HUD (src/hud/hud.ts: minimap ring, weapon corner, the one prompt style).
// Updated only when values change.

import { WEAPON, WEAPON_IDS, type WeaponId } from "../../shared/combat/weapons";
import { setPrompt, setVitals, setWeapon } from "../hud/hud";
import { WEAPON_ICON, svgIcon } from "../hud/icons";
import { loadSettings } from "../ui/settings";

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
.ll-combat .down{position:absolute;inset:0;display:grid;place-items:end center;padding-bottom:24vh;text-align:center;opacity:0;visibility:hidden;transition:opacity .3s ease-out,visibility 0s linear .3s;background:radial-gradient(ellipse at center,rgba(27,15,46,0) 30%,rgba(122,23,48,.6) 100%)}
.ll-combat .down.on{opacity:1;visibility:visible;transition:opacity .3s ease-out;animation:lldbeat 1.2s ease-in-out infinite}
@keyframes lldbeat{0%,100%{background-color:rgba(122,23,48,0)}12%{background-color:rgba(122,23,48,.16)}}
.ll-combat .down .c{display:grid;justify-items:center;gap:10px;transform:translateY(16px);transition:transform .35s cubic-bezier(.2,1.3,.4,1)}
.ll-combat .down.on .c{transform:none}
.ll-combat .ring{position:relative;width:88px;height:88px}
.ll-combat .ring svg{width:88px;height:88px;transform:rotate(-90deg)}
.ll-combat .ring circle{fill:rgba(27,15,46,.85);stroke:rgba(255,241,214,.18);stroke-width:7}
.ll-combat .ring circle+circle{fill:none;stroke:#ff3d7f;stroke-linecap:round;stroke-dasharray:226;transition:stroke-dashoffset 1s linear}
.ll-combat .ring b{position:absolute;inset:0;display:grid;place-items:center;font:400 32px 'Bowlby One',system-ui,sans-serif}
.ll-combat .down h2{margin:0;font:400 44px/1 'Bowlby One',system-ui,sans-serif;text-shadow:3px 3px 0 ${INK}}
.ll-combat .down p{margin:0;padding:7px 14px;border-radius:10px;background:rgba(27,15,46,.88);font:800 17px/1.35 Nunito,system-ui,sans-serif}
.ll-combat .down p kbd{display:inline-grid;place-items:center;min-width:24px;height:24px;margin:0 2px;border-radius:5px;background:#f2b632;color:${INK};font:400 14px 'Bowlby One',system-ui,sans-serif}
.ll-combat .cash{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:18px;text-align:center;visibility:hidden;perspective:600px}
.ll-combat .cash.on{visibility:visible;animation:llcbg 4s ease-out both}
@keyframes llcbg{0%{background:rgba(255,241,214,.85)}7%{background:rgba(27,15,46,.86)}82%{background:rgba(27,15,46,.86);opacity:1}100%{background:rgba(27,15,46,.86);opacity:0}}
.ll-combat .chip{width:120px;height:120px;border-radius:50%;border:6px solid ${INK};background:radial-gradient(circle,#f2b632 0 34%,${INK} 34% 38%,transparent 38%),repeating-conic-gradient(#7a1730 0 22.5deg,#fff1d6 22.5deg 45deg);box-shadow:0 8px 0 ${INK}}
.ll-combat .cash.on .chip{animation:llchip 1.4s cubic-bezier(.3,.7,.4,1) both}
@keyframes llchip{0%{transform:translateY(-70vh) rotateY(0)}40%{transform:translateY(0) rotateY(900deg)}52%{transform:translateY(-18px) rotateY(990deg)}64%{transform:translateY(0) rotateY(1060deg)}100%{transform:rotateY(1080deg)}}
.ll-combat .cash h1{margin:0;font:400 clamp(56px,8vw,110px)/1 'Bowlby One',system-ui,sans-serif;color:#f2b632;text-shadow:4px 4px 0 #7a1730,8px 8px 0 ${INK};white-space:nowrap}
.ll-combat .cash h1 span{display:inline-block}
.ll-combat .cash.on h1 span{animation:llslam .4s cubic-bezier(.2,1.6,.4,1) both;animation-delay:calc(.55s + var(--i) * 55ms)}
@keyframes llslam{from{opacity:0;transform:translateY(-40px) scale(1.7) rotate(-10deg)}}
.ll-combat .cash p{margin:0;font:800 19px/1.4 Nunito,system-ui,sans-serif;opacity:0}
.ll-combat .cash.on p{animation:llrise .4s ease-out 1.3s both}
@keyframes llrise{from{opacity:0;transform:translateY(10px)}to{opacity:.9}}
.ll-combat.still *{animation-duration:.01ms!important;transition:none!important}
@media (prefers-reduced-motion: reduce){.ll-combat .kill.on{animation-duration:1.4s}.ll-combat .cash.on .chip,.ll-combat .cash.on h1 span,.ll-combat .down.on{animation:none}}
</style>
<div class="ouch"></div><div class="xh"><i class="d"></i><i></i><i></i><i></i><i></i></div><div class="hm"><i></i><i></i><i></i><i></i></div><div class="kill">FLATTENED!</div>
<div class="wheel"><b></b></div>
<div class="down"><div class="c"><div class="ring"><svg viewBox="0 0 88 88"><circle cx="44" cy="44" r="36"/><circle cx="44" cy="44" r="36"/></svg><b></b></div><h2>YOU'RE DOWN</h2><p>Hang on. A crewmate can pick you up: they hold <kbd>E</kbd> next to you.</p></div></div>
<div class="cash"><div class="chip"></div><h1>${[..."CASHED OUT"].map((ch, i) => `<span style="--i:${i}">${ch === " " ? "&nbsp;" : ch}</span>`).join("")}</h1><p>You wake up at the hospital. The bill came out of your pocket.</p></div>`;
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
  const cash = $(".cash"), ringNum = $(".ring b"), ringArc = root.querySelector(".ring circle + circle") as SVGCircleElement;
  let downMax = 0, cashT: ReturnType<typeof setTimeout> | undefined;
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
    /** Downed: seconds until wasted (null = up again). The ring empties as the clock runs. */
    downed(left: number | null) {
      root.classList.toggle("still", loadSettings().reduceMotion);
      down.classList.toggle("on", left !== null);
      if (left === null) { downMax = 0; return; }
      downMax = Math.max(downMax, left, 1);
      ringNum.textContent = String(left);
      ringArc.style.strokeDashoffset = String(226 * (1 - left / downMax));
    },
    /** Wasted: our own "CASHED OUT" card (chip drop, letters slam, fade), about 4 s. */
    wasted() {
      down.classList.remove("on");
      restart(cash);
      clearTimeout(cashT);
      cashT = setTimeout(() => cash.classList.remove("on"), 4000);
    },
    /** The revive prompt, in the HUD's one prompt style (key E). */
    prompt(text: string | null, progress = 0) {
      setPrompt(text, "E", text ? progress : -1);
    },
  };
}

export type CombatHud = ReturnType<typeof createCombatHud>;
