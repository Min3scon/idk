// Wanted stars, top-right (ticket 13). Minimal on purpose: the HUD ticket restyles it behind this one function.
let el: HTMLDivElement | null = null;

/** n of 6 stars; searching = the police lost sight of you (the stars flash). */
export function setStars(n: number, searching: boolean) {
  if (!el) {
    el = document.createElement("div");
    el.className = "wanted-stars";
    el.style.cssText = "position:fixed;top:72px;right:16px;z-index:30;font:900 30px system-ui,sans-serif;letter-spacing:2px;color:#ffd23f;text-shadow:0 2px 0 #1b0f2e,0 0 12px #ff3fbf;pointer-events:none";
    const style = document.createElement("style");
    style.textContent = "@keyframes ll-stars-flash{50%{opacity:.2}}.wanted-stars.searching{animation:ll-stars-flash .7s steps(2) infinite}";
    document.head.append(style);
    document.body.append(el);
  }
  el.textContent = n > 0 ? "★".repeat(n) + "☆".repeat(Math.max(0, 6 - n)) : "";
  el.classList.toggle("searching", searching && n > 0);
}
