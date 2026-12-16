// Wanted stars, top-right under the money stack (ticket 13; Z8: inside .hm-tr so they flow below "Crew debt" at any size). C3: the WANTED moment (stars pop, red/blue screen-edge flash, a sting) and the
// "lose the cops" countdown bar under the stars while they search, with the hiding spot you're in.
import { loadSettings } from "./settings";
import { playSound } from "./sounds";

let el: HTMLDivElement | null = null, row: HTMLDivElement, fill: HTMLDivElement, label: HTMLDivElement, edge: HTMLDivElement;
let shown = 0, wasSearching = false;

const restart = (e: HTMLElement, cls: string) => { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); };

/** n of 6 stars; searching = the police lost sight of you (the stars flash, the bar drains over ms); hide = where you're hiding;
 *  cuff = a cop is cuffing you right now (POL4: the warning, so a bust never comes out of nowhere); door = a cop saw you go
 *  into the building you're in (GitHub #34: they're coming in, so the stars won't clear by waiting). */
export function setStars(n: number, searching: boolean, ms = 0, hide = "", cuff = false, door = false) {
  if (!el) {
    el = document.createElement("div");
    el.className = "wanted-stars";
    el.style.cssText = "pointer-events:none;margin-top:2px;text-align:right;font:900 30px system-ui,sans-serif;letter-spacing:2px;color:#ffd23f;text-shadow:0 2px 0 #1b0f2e,0 0 12px #ff3fbf";
    el.innerHTML = `<div class="ws-row"></div><div class="ws-bar"><div></div></div><div class="ws-label"></div>`;
    row = el.querySelector(".ws-row")!; fill = el.querySelector(".ws-bar > div")!; label = el.querySelector(".ws-label")!;
    edge = document.createElement("div");
    edge.className = "wanted-edge";
    const style = document.createElement("style");
    style.textContent = `@keyframes ll-stars-flash{50%{opacity:.2}}.wanted-stars.searching .ws-row{animation:ll-stars-flash .7s steps(2) infinite}
@keyframes ll-stars-pop{0%{transform:scale(1.9) rotate(-6deg)}60%{transform:scale(.92)}100%{transform:none}}.ws-row.pop{animation:ll-stars-pop .45s cubic-bezier(.2,1.6,.4,1);transform-origin:right center}
.ws-bar{display:none;margin:4px 0 0 auto;width:150px;height:8px;border-radius:4px;background:#1b0f2e;border:2px solid #1b0f2e}.ws-bar>div{height:100%;width:100%;border-radius:3px;background:linear-gradient(90deg,#3f7bff,#ff3f6c)}
.wanted-stars.searching .ws-bar{display:block}.ws-label{font:800 13px system-ui,sans-serif;letter-spacing:1px;color:#fff;text-shadow:0 2px 0 #1b0f2e;margin-top:3px}
.wanted-edge{position:fixed;inset:0;z-index:29;pointer-events:none;opacity:0}
@keyframes ll-edge{0%,50%{opacity:1;box-shadow:inset 0 0 90px 24px #ff2b4f}25%,75%{opacity:1;box-shadow:inset 0 0 90px 24px #2b6bff}100%{opacity:0;box-shadow:inset 0 0 90px 24px #2b6bff}}.wanted-edge.on{animation:ll-edge 1s linear}
@keyframes ll-edge-calm{0%{opacity:1;box-shadow:inset 0 0 90px 24px #ff2b4f}100%{opacity:0;box-shadow:inset 0 0 90px 24px #ff2b4f}}.wanted-edge.calm{animation:ll-edge-calm 1.2s ease-out}`;
    document.head.append(style);
    (document.querySelector(".hm-tr") ?? document.body).append(el); // the HUD's money stack (body only before the HUD exists)
    document.body.append(edge);
  }
  if (n > shown) {
    restart(row, "pop");
    edge.classList.remove("on", "calm");
    restart(edge, loadSettings().reduceMotion ? "calm" : "on"); // reduced motion: one red glow that fades, no flashing
    playSound("wanted");
  }
  shown = n;
  row.textContent = n > 0 ? "★".repeat(n) + "☆".repeat(Math.max(0, 6 - n)) : "";
  const on = searching && n > 0;
  el.classList.toggle("searching", on);
  if (on) {
    // drain from where the bar is now (full when the search just started) to empty in ms
    const from = wasSearching ? getComputedStyle(fill).width : "100%";
    fill.style.transition = "none"; fill.style.width = from; void fill.offsetWidth;
    fill.style.transition = `width ${Math.max(0, ms)}ms linear`; fill.style.width = "0%";
  }
  wasSearching = on;
  label.textContent = n > 0 ? (cuff ? "BEING CUFFED! RUN!" : hide ? `Hiding in ${hide}` : on ? "LOSE THE COPS" : door ? "THE COPS SAW YOU GO IN" : "") : "";
  label.style.color = cuff && n > 0 ? "#ff3f6c" : "";
}
