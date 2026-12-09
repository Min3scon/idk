// Force-update: every open tab checks dist/version.json. When a new build is deployed, the tab shows a
// short countdown and reloads with the same URL (same ?room=), so everyone lands back in the same lobby
// on the new version. P2P rooms and the server both treat the reload as a reconnect.

const CHECK_MS = 30_000;
const COUNTDOWN_S = 5;

export function startUpdateWatcher(): void {
  if (import.meta.env.DEV) return; // dev server hot-reloads on its own
  let reloading = false;
  const check = async () => {
    if (reloading) return;
    try {
      const res = await fetch(`./version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const { build } = (await res.json()) as { build?: string };
      if (build && build !== __BUILD_ID__) countdown();
    } catch {
      /* offline or blocked: try again later */
    }
  };
  const countdown = () => {
    reloading = true;
    const el = document.createElement("div");
    el.style.cssText =
      "position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:100;padding:10px 18px;" +
      "background:#ffc83d;color:#1b0f2e;border:4px solid #1b0f2e;border-radius:8px;box-shadow:5px 5px 0 #1b0f2e;" +
      "font:900 16px Nunito,system-ui,sans-serif;pointer-events:none";
    document.body.append(el);
    let left = COUNTDOWN_S;
    const tick = () => {
      el.textContent = `New version of the casino! Reloading in ${left}… (you'll stay in the same room)`;
      if (left-- <= 0) location.reload();
      else setTimeout(tick, 1000);
    };
    tick();
  };
  setInterval(check, CHECK_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) void check(); });
  setTimeout(check, 5000);
}
