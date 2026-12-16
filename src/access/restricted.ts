// The "Access Restricted" page. It replaces the whole document, so nothing of the game shows behind it,
// and it carries its own styles (the game's stylesheet is never loaded when access is refused).

const CONTACT = "https://github.com/Min3scon/idk/issues/new/choose";

const ICON = `<svg viewBox="0 0 96 96" width="96" height="96" aria-hidden="true" focusable="false">
  <circle cx="48" cy="48" r="42" fill="#ffe1e1" stroke="#1b0f2e" stroke-width="5"/>
  <rect x="30" y="44" width="36" height="28" rx="5" fill="#e5484d" stroke="#1b0f2e" stroke-width="5"/>
  <path d="M37 44v-7a11 11 0 0 1 22 0v7" fill="none" stroke="#1b0f2e" stroke-width="5" stroke-linecap="round"/>
  <circle cx="48" cy="56" r="4" fill="#1b0f2e"/><rect x="46" y="57" width="4" height="8" rx="2" fill="#1b0f2e"/>
</svg>`;

const CSS = `
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:#1b0f2e}
body{display:grid;place-items:center;min-height:100vh;padding:24px 16px;color:#1b0f2e;
  font:500 17px/1.55 Nunito,"Segoe UI",system-ui,-apple-system,sans-serif;
  background:radial-gradient(circle at 20% 10%,#3a2160 0,transparent 45%),radial-gradient(circle at 85% 90%,#40163a 0,transparent 40%),#1b0f2e}
.card{width:min(560px,100%);background:#fff6e6;border:4px solid #1b0f2e;border-radius:18px;box-shadow:10px 10px 0 #0c0616;
  padding:clamp(22px,5vw,40px);text-align:center;outline:3px solid #ffc83d;outline-offset:6px}
h1{margin:14px 0 10px;font:900 clamp(28px,6vw,40px)/1.1 "Bowlby One",Nunito,"Segoe UI",system-ui,sans-serif;letter-spacing:.5px}
p{margin:0 0 12px}
.lead{font-weight:800}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;margin:20px 0;padding:14px 18px;text-align:left;
  background:#fff;border:3px solid #1b0f2e;border-radius:12px}
dt{font-weight:900}dd{margin:0}
.status{display:inline-block;padding:0 10px;border-radius:999px;background:#e5484d;color:#fff;font-weight:900}
.note{font-size:15px;color:#4a3a5c}
.row{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:20px}
.btn{display:inline-block;padding:11px 20px;border:4px solid #1b0f2e;border-radius:10px;font:900 16px Nunito,"Segoe UI",system-ui,sans-serif;
  color:#1b0f2e;text-decoration:none;cursor:pointer;box-shadow:4px 4px 0 #1b0f2e;background:#fff}
.btn.primary{background:#ffc83d}
.btn:hover{transform:translate(-1px,-1px);box-shadow:5px 5px 0 #1b0f2e}
.btn:focus-visible{outline:3px solid #3d7dff;outline-offset:3px}
@media (max-width:420px){body{font-size:16px}.btn{width:100%}}
`;

export function showRestricted(reason: "network" | "unchecked") {
  const unchecked = reason === "unchecked";
  document.title = "Access Restricted";
  document.head.querySelectorAll("style,link[rel=stylesheet]").forEach((n) => n.remove());
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  document.body.removeAttribute("class");
  document.body.removeAttribute("style");
  document.body.innerHTML = `
<main class="card" role="main" aria-labelledby="ar-title">
  ${ICON}
  <h1 id="ar-title">Access Restricted</h1>
  ${unchecked
    ? `<p class="lead">We couldn't check your network, so access to this website is paused for now.</p>
       <p>This website only opens once it can confirm your connection is not on a restricted network. Check your internet connection and try again.</p>`
    : `<p class="lead">Access to this website has been restricted because your network has been identified as a restricted network.</p>
       <p>Your current internet connection appears to be associated with a network that is not permitted to access this website.</p>`}
  <dl>
    <dt>Reason</dt><dd>${unchecked ? "Network check could not be completed" : "Network access restriction"}</dd>
    <dt>Status</dt><dd><span class="status">Access denied</span></dd>
  </dl>
  <p class="note">If you believe this is a mistake, please contact the website administrator.</p>
  <div class="row">
    <a class="btn" href="${CONTACT}" rel="noopener" target="_blank">Contact the administrator</a>
    <button class="btn primary" type="button" id="ar-again">Check again</button>
  </div>
</main>`;
  document.getElementById("ar-again")!.addEventListener("click", () => location.reload());
}
