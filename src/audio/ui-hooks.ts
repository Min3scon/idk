// Sounds for panels that have none of their own, via one delegated click listener: casino panels (machines, tables,
// poker, horses) click like chips, spin/roll buttons like dice or a reel, the bank/ATM panel beeps.
import { playSample, type SampleId } from "./samples";

/** Which sample a click on a button inside a panel makes. Pure so the dev page and tests can show it. */
export function panelClickSound(panelClass: string, label: string): SampleId {
  if (panelClass === "ll-bank") return /confirm|ok|deposit|withdraw|transfer/i.test(label) ? "atm_ok" : "atm_beep";
  if (/dice|roll/i.test(label)) return "dice";
  if (/spin|pull|play|start/i.test(label)) return "slot_stop";
  return "chip";
}

const PANELS = ["mp-panel", "tp-panel", "hp-panel", "ll-bank"];
let installed = false;
export function installUiHooks(): void {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest?.("button");
    if (!btn) return;
    const panel = PANELS.find((c) => btn.closest(`.${c}`));
    if (panel) playSample(panelClickSound(panel, btn.textContent ?? ""), { vol: 0.7 });
  }, { capture: true });
}
