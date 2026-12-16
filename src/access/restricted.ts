// The page a restricted network gets instead of the game: the team's goodbye (goodbye-page.ts) or, when the
// network couldn't be checked, a plain "try again". It replaces the whole document, so nothing of the game shows
// behind it, and it carries its own styles (the game's stylesheet is never loaded when access is refused).

import { goodbyeCss, goodbyeHtml, goodbyeTitle } from "./goodbye-page";

const CONTACT = "https://github.com/Min3scon/idk/issues/new/choose";

// Bundles sit in assets/, so ../ is the site root for the game and /dev/ alike.
// (Built by concatenation so Vite leaves the URL for the browser to resolve.)
const asset = (p: string) => new URL("../" + p, import.meta.url).href;

const css = () => `
@font-face{font-family:"Bowlby One";src:url("${asset("fonts/bowlby-one-latin.woff2")}") format("woff2");font-display:swap}
@font-face{font-family:"Nunito";src:url("${asset("fonts/nunito-latin-var.woff2")}") format("woff2");font-weight:200 1000;font-display:swap}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{min-height:100vh;display:flex;flex-direction:column;background:#1a1030;color:#fff6e6;
  font:600 clamp(15px,0.9vw + 9px,19px)/1.55 Nunito,"Segoe UI",system-ui,sans-serif}
.tape{flex:none;height:26px;border-block:4px solid #0c0616;
  background:repeating-linear-gradient(-45deg,#ffc83d 0 24px,#0c0616 24px 48px)}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px clamp(20px,4vw,56px) 0}
.brand{font:400 clamp(20px,2vw,28px)/1 "Bowlby One","Arial Black",Impact,sans-serif;color:#ffc83d;text-shadow:3px 3px 0 #0c0616}
.tag{font-weight:900;font-size:13px;text-transform:uppercase;letter-spacing:2px;color:#0c0616;background:#ffc83d;
  padding:5px 14px;border:3px solid #0c0616;border-radius:999px;box-shadow:3px 3px 0 #0c0616}
main{flex:1;display:grid;grid-template-columns:minmax(0,1.15fr) minmax(300px,.85fr);align-items:center;
  gap:clamp(24px,4vw,64px);width:100%;max-width:1280px;margin:0 auto;padding:clamp(18px,3.5vh,48px) clamp(20px,4vw,56px)}
h1{margin:0 0 12px;font:400 clamp(36px,4.2vw,62px)/.98 "Bowlby One","Arial Black",Impact,sans-serif;color:#ffc83d;text-shadow:5px 5px 0 #0c0616}
p{margin:0 0 12px;max-width:52ch}
.lead{font-size:1.12em;font-weight:900;color:#fff}
.moved{margin:18px 0;padding:14px 18px;max-width:52ch;background:#2a1a47;border:3px solid #0c0616;border-radius:14px;box-shadow:5px 5px 0 #0c0616}
.moved b{color:#ffc83d}
.sign{margin-top:16px;font-weight:900;color:#fff}
.sign span{display:block;font-weight:700;color:#cbbfe6;font-size:.9em}
.small{margin-top:18px;font-size:14px;color:#9d8cc4}
.small a{color:#cbbfe6}
.crew{background:#fff6e6;color:#1a1030;border:4px solid #0c0616;border-radius:18px;box-shadow:8px 8px 0 #0c0616;padding:16px}
.crew h2{margin:0 0 12px;font:400 18px/1 "Bowlby One","Arial Black",Impact,sans-serif;letter-spacing:.5px}
.owner{display:flex;align-items:center;gap:14px;padding:10px;margin-bottom:12px;background:#ffc83d;border:3px solid #0c0616;border-radius:14px}
.owner img{width:72px;height:72px;border-radius:12px;border:3px solid #0c0616}
.owner b{display:block;font:400 22px/1.05 "Bowlby One","Arial Black",Impact,sans-serif}
.owner span{font-weight:900;font-size:14px}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 12px}
.m{display:flex;align-items:center;gap:9px;min-width:0}
.m img{flex:none;width:44px;height:44px;border-radius:9px;border:2px solid #0c0616}
.m b{display:block;font-size:14px;font-weight:900;line-height:1.15}
.m span{display:block;font-size:12px;font-weight:700;color:#5b4a7a;line-height:1.2}
.btn{display:inline-block;margin-top:18px;padding:12px 22px;border:4px solid #0c0616;border-radius:12px;cursor:pointer;
  font:900 17px Nunito,"Segoe UI",system-ui,sans-serif;color:#0c0616;background:#ffc83d;box-shadow:5px 5px 0 #0c0616}
.btn:hover{transform:translate(-2px,-2px);box-shadow:7px 7px 0 #0c0616}
.btn:focus-visible,.small a:focus-visible{outline:4px solid #7aa7ff;outline-offset:3px}
footer{padding:0 clamp(20px,4vw,56px) 16px;color:#9d8cc4;font-size:13px;font-weight:800}
@media (max-width:860px){
  main{grid-template-columns:1fr}
  header{justify-content:center}.tag{display:none}
  
}
@media (max-width:420px){.grid{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){.btn:hover{transform:none}}
`;

const unchecked = () => `
<header><span class="brand">House Money</span></header>
<main style="grid-template-columns:1fr;max-width:860px">
  <section aria-labelledby="ar-title">
    <h1 id="ar-title">Hold up a sec.</h1>
    <p class="lead">We couldn't check your connection, so the game is paused for now.</p>
    <p>House Money only opens once it can confirm you're not on a restricted network. Check your internet connection
      (or let the page through your ad blocker) and try again.</p>
    <button class="btn" type="button" id="ar-again">Check again</button>
    <p class="small"><a href="${CONTACT}" rel="noopener" target="_blank">Still stuck? Tell us.</a></p>
  </section>
</main>`;

export function showRestricted(reason: "network" | "unchecked") {
  const network = reason === "network";
  document.title = network ? goodbyeTitle : "House Money";
  document.head.querySelectorAll("style,link[rel=stylesheet]").forEach((n) => n.remove());
  const style = document.createElement("style");
  style.textContent = network ? goodbyeCss() : css();
  document.head.append(style);
  document.body.removeAttribute("class");
  document.body.removeAttribute("style");
  document.body.innerHTML = network ? goodbyeHtml() : `<div class="tape" aria-hidden="true"></div>${unchecked()}
<footer>House Money</footer><div class="tape" aria-hidden="true"></div>`;
  document.getElementById("ar-again")?.addEventListener("click", () => location.reload());
}
