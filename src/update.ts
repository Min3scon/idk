// Update notice: every open tab checks dist/version.json. When a new build is deployed, the tab shows a
// banner; the player reloads when ready (same URL, same ?room=, treated as a reconnect). Never a forced
// reload: it dropped players out of a running game (QA Q1 bug 3).

const CHECK_MS = 30_000;

export function startUpdateWatcher(): void {
  if (import.meta.env.DEV) return; // dev server hot-reloads on its own
  let reloading = false;
  const check = async () => {
    if (reloading) return;
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const { build } = (await res.json()) as { build?: string };
      if (build && build !== __BUILD_ID__) notice();
    } catch {
      /* offline or blocked: try again later */
    }
  };
  const notice = () => {
    reloading = true;
    const el = document.createElement("button");
    el.style.cssText =
      "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:100;padding:10px 18px;" +
      "background:#ffc83d;color:#1b0f2e;border:4px solid #1b0f2e;border-radius:8px;box-shadow:5px 5px 0 #1b0f2e;" +
      "font:900 16px Nunito,system-ui,sans-serif;cursor:pointer;max-width:max(260px,calc(100vw - 640px))";
    el.textContent = "New version of the casino! Click to reload when you're ready (you'll stay in the same room)";
    el.onclick = () => location.reload();
    // It sat over the money corner all session (Q6 R6): narrower, and it goes after 20 s or with the ✕
    const x = document.createElement("span");
    x.textContent = " ✕";
    x.setAttribute("aria-label", "Dismiss");
    x.style.cssText = "margin-left:10px;padding:0 4px";
    x.onclick = (e) => { e.stopPropagation(); el.remove(); };
    el.append(x);
    document.body.append(el);
    setTimeout(() => el.remove(), 20_000);
  };
  setInterval(check, CHECK_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void check(); });
  setTimeout(check, 5000);
}
