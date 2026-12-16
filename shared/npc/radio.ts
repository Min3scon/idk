// Police radio barks (ticket C3): goofy one-liners the host picks and the wanted player's crew reads as subtitles.
// POL4: they say what the police know: the street they last saw you on, and your clothes or your car.
import type { Look } from "../protocol";

export type RadioEv = "dispatch" | "lost" | "spotted" | "hiding" | "roadblock" | "heli" | "escaped" | "stolen" | "inside" | "gaveup";

const LINES: Record<RadioEv, string[]> = {
  dispatch: [
    "All units: {n}-star suspect, {name}, {desc}. Last seen on {street}. Probably guilty.",
    "Dispatch here. We got a {n}-star situation on {street}. Somebody wake up Gary.",
    "Code {n}! Suspect {name}, {desc}, being extremely suspicious on {street}.",
    "Attention units: {name} is having a crime on {street}. Respond with sirens.",
  ],
  lost: ["Lost visual near {street}! Check behind the bins!", "Where'd they go? They were RIGHT here on {street}.", "Lost 'em. Search round {street}, they can't be far."],
  spotted: ["Eyes on {name}, {desc}! Go go go!", "There they are, on {street}! Act natural, boys.", "Visual reacquired on {street}. Nobody blink."],
  hiding: ["They ducked into {hide}. Who checks {hide}? Not me.", "Suspect vanished into {hide}. Spooky."],
  roadblock: ["Roadblock's up on {street}. Nobody gets past. Probably.", "Cruisers parked across {street}. It's serious now."],
  heli: ["Chopper Bubbles is airborne! Shine the big light!", "Air support's up. Smile for the spotlight, {name}."],
  escaped: ["Suspect lost. Who wants donuts?", "We'll get 'em next time. Back to the donut shop.", "Calling it. {name} is too slippery."],
  // GitHub #34: they saw you go into a building, and they give up on it
  inside: ["{name} just ran inside on {street}! I'm going in, you watch the door.", "Suspect's gone indoors on {street}. Nobody leaves that building!"],
  gaveup: ["Nobody in here. Checked every cupboard. Back to the cars.", "Building's clear. Must've been a different door. Pack it up."],
  stolen: ["That's one of OUR cruisers! {name} is joyriding in it on {street}!", "Somebody nicked a cruiser! All units: it's {name}. Lights on, the cheek of it."],
};

const wearing = (look: Look) => (look.top === "none" ? "a vest and a smile" : `a ${look.top}`);

/** v.car: the car they're in ("" = on foot); v.street: where the police last saw them. */
export function radioLine(ev: RadioEv, v: { name: string; n: number; look: Look; hide: string; street?: string; car?: string }, rng: () => number): string {
  const l = LINES[ev], desc = v.car ? `in a ${v.car}` : `wearing ${wearing(v.look)}`;
  return l[Math.floor(rng() * l.length) % l.length].replace(/\{name\}/g, v.name).replace(/\{n\}/g, String(v.n)).replace(/\{top\}/g, wearing(v.look))
    .replace(/\{hide\}/g, v.hide).replace(/\{street\}/g, v.street || "the street").replace(/\{desc\}/g, desc);
}
