// Dev page for the front-end shell. Open /dev/menu.html?s=splash|title|join|settings|audio|controls|pause|credits
import { openCredits, openPauseMenu, openSettings, openTitleScreen } from "../src/ui/menu";
import { onSettingsChange } from "../src/ui/settings";

const root = document.getElementById("ui") as HTMLElement;
const s = new URLSearchParams(location.search).get("s") ?? "title";
onSettingsChange((v) => console.log("settings", v));
const noop = () => undefined;

const title = (splash: boolean) => {
  const close: () => void = openTitleScreen(root, {
    version: "v0.3.0 early access",
    splash,
    onPlay: (room) => console.log("play", room),
    onCustomize: () => console.log("customize"),
    onSettings: () => { const c = openSettings(root, { onClose: () => c() }); },
    onHover: () => console.log("hover"),
  });
  return close;
};

if (s === "splash") title(true);
else if (s === "title" || s === "join") {
  title(false);
  if (s === "join") (document.querySelectorAll(".lm-btn")[1] as HTMLElement).click();
} else if (s === "settings" || s === "audio" || s === "controls") {
  title(false);
  openSettings(root, { onClose: noop });
  if (s !== "settings") (document.querySelector(`[data-tab="${s}"]`) as HTMLElement).click();
} else if (s === "pause") {
  openPauseMenu(root, { roomCode: "QX7K", onResume: noop, onSettings: noop, onInvite: noop, onLeave: noop });
} else if (s === "credits") {
  title(false);
  openCredits(root, noop);
}

const dev = document.getElementById("dev") as HTMLElement;
for (const k of ["splash", "title", "join", "settings", "audio", "controls", "pause", "credits"]) {
  const b = document.createElement("button");
  b.textContent = k;
  b.onclick = () => (location.search = "?s=" + k);
  dev.appendChild(b);
}
