// Police radio barks (ticket C3): goofy one-liners the host picks and the wanted player's crew reads as subtitles.
import type { Look } from "../protocol";

export type RadioEv = "dispatch" | "lost" | "spotted" | "hiding" | "roadblock" | "heli" | "escaped";

const LINES: Record<RadioEv, string[]> = {
  dispatch: [
    "All units: {n}-star suspect, {name}. Wearing {top}. Probably guilty.",
    "Dispatch here. We got a {n}-star situation. Somebody wake up Gary.",
    "Code {n}! Suspect {name}, last seen being extremely suspicious.",
    "Attention units: {name} is having a crime. Respond with sirens.",
  ],
  lost: ["We lost 'em! Check behind the bins!", "Where'd they go? They were RIGHT here.", "Lost visual. Has anyone tried looking harder?"],
  spotted: ["Eyes on {name}! Go go go!", "There they are! Act natural, boys.", "Visual reacquired. Nobody blink."],
  hiding: ["They ducked into {hide}. Who checks {hide}? Not me.", "Suspect vanished into {hide}. Spooky."],
  roadblock: ["Roadblock's up. Nobody gets past. Probably.", "Cruisers parked across the road. It's serious now."],
  heli: ["Chopper Bubbles is airborne! Shine the big light!", "Air support's up. Smile for the spotlight, {name}."],
  escaped: ["Suspect lost. Who wants donuts?", "We'll get 'em next time. Back to the donut shop.", "Calling it. {name} is too slippery."],
};

const wearing = (look: Look) => (look.top === "none" ? "a vest and a smile" : `a ${look.top}`);

export function radioLine(ev: RadioEv, v: { name: string; n: number; look: Look; hide: string }, rng: () => number): string {
  const l = LINES[ev];
  return l[Math.floor(rng() * l.length) % l.length].replace(/\{name\}/g, v.name).replace(/\{n\}/g, String(v.n)).replace(/\{top\}/g, wearing(v.look)).replace(/\{hide\}/g, v.hide);
}
