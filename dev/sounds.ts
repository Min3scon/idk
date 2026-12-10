// Lists every recorded sample (play button per variant, decoded duration, the trigger it is wired to), the synthesised
// sounds, an engine pitch sweep per car class and the ambience mix. The status line says if every file decoded.
import { engineRate } from "../src/audio/logic";
import { updateAmbience } from "../src/audio/ambience";
import { loadSample, playSample, SAMPLE_IDS, sampleInfo, startLoop } from "../src/audio/samples";
import { oof, yelp } from "../src/audio/voices";
import { boomSound, emptySound, gunSound, hitSound, reloadSound } from "../src/combat/sfx";
import { playSound, sfxBus, SAMPLE_FOR, type SoundName } from "../src/ui/sounds";
import { playBonk, playHonk, startSiren } from "../src/vehicles/sound";
import { WEAPON } from "../shared/combat/weapons";

const out = document.getElementById("out")!, status = document.getElementById("status")!;
const h = (s: string) => { const e = document.createElement("h2"); e.textContent = s; out.append(e); };
const btn = (label: string, fn: () => void) => { const b = document.createElement("button"); b.textContent = label; b.onclick = () => { sfxBus(); fn(); }; return b; };
function row(t: HTMLTableElement, name: string, buttons: HTMLElement[], note: string) {
  const r = t.insertRow(); r.insertCell().textContent = name;
  const c = r.insertCell(); c.append(...buttons); r.insertCell().textContent = note;
}
const table = () => { const t = document.createElement("table"); out.append(t); return t; };

async function main() {
  sfxBus();
  h("Recorded samples (public/sfx, Kenney CC0)");
  const t1 = table();
  let ok = 0, total = 0;
  for (const id of SAMPLE_IDS) {
    const info = sampleInfo(id);
    total += info.files.length;
    const n = await loadSample(id);
    if (n === info.files.length) ok += n;
    const bs = info.loop
      ? [btn("loop 3s", () => { const l = startLoop(id); if (l) { l.set(1, 1); setTimeout(() => l.stop(), 3000); } })]
      : [btn(`play (${n} variants)`, () => playSample(id))];
    row(t1, id, bs, `${info.trigger} [${info.files.join(", ")}]`);
  }
  status.innerHTML = ok === total ? `<span class="ok">all ${total} files decoded (${SAMPLE_IDS.length} sounds)</span>` : `<span class="bad">only ${ok}/${total} files decoded</span>`;

  h("Synth sounds that map to a sample first (playSound)");
  const t2 = table();
  for (const n of ["click", "chip", "card", "win", "bigwin", "lose", "tick", "alarm", "spin", "gameover", "coin", "flop", "whoosh", "punch", "ko"] as SoundName[])
    row(t2, n, [btn("play", () => playSound(n))], SAMPLE_FOR[n] ? `sample ${SAMPLE_FOR[n]}, synth fallback` : "synth only");

  h("Combat (guns are synth, plus a shell sample)");
  const t3 = table();
  for (const w of Object.keys(WEAPON) as (keyof typeof WEAPON)[]) row(t3, `gun ${w}`, [btn("near", () => gunSound(w, 2)), btn("far 60m", () => gunSound(w, 60))], "combat system fire(): gunSound + shell");
  row(t3, "explosion", [btn("near", () => boomSound(5)), btn("far", () => boomSound(60))], "boomSound: sample, synth fallback");
  row(t3, "reload / empty / hit", [btn("reload", reloadSound), btn("empty", emptySound), btn("hit", () => hitSound(false, false)), btn("headshot+down", () => hitSound(true, true))], "reload(), dry fire, hit confirm");
  row(t3, "NPC voices", [btn("yelp", () => yelp(2)), btn("oof", () => oof(2))], "npcs.ts hit / ko (synth, school-safe)");

  h("Vehicles");
  const t4 = table();
  row(t4, "bonk / crash", [btn("bonk 4", () => playBonk(4)), btn("crash 10", () => playBonk(10))], "vehicles/manager.ts impact: sample, synth fallback");
  row(t4, "horn", [btn("sedan", () => playHonk("sedan")), btn("monster", () => playHonk("monster")), btn("sports", () => playHonk("sports"))], "horn key (synth per model)");
  row(t4, "siren", [btn("police 3s", () => { const s = startSiren("police"); s?.setVolume(1); setTimeout(() => s?.stop(), 3000); })], "emergency cars (synth)");
  for (const [cls, id] of [["civ", "engine_civ"], ["emg", "engine_emg"], ["mil", "engine_mil"]] as const) {
    row(t4, `engine ${cls}`, [btn("sweep 0 to top", () => {
      const l = startLoop(id); if (!l) return; let s = 0;
      const iv = setInterval(() => { s += 1; l.set(engineRate(s, 40, cls), 1); if (s >= 44) { clearInterval(iv); l.stop(); } }, 100);
    })], `rate by speed/top per class (${id})`);
  }

  h("Ambience (synth beds + chirps): district and hour");
  const t5 = table();
  for (const [d, lamps, label] of [["beach", 0, "beach day"], ["beach", 1, "beach night"], ["suburb", 0, "suburb day (birds)"], ["suburb", 1, "suburb night (crickets)"], ["strip", 0.5, "strip evening (traffic, crowd)"], ["casino", 0, "casino"]] as const)
    row(t5, label, [btn("10 s", () => { let n = 0; const iv = setInterval(() => { updateAmbience(0.1, d, lamps, false); if (++n > 100) { clearInterval(iv); updateAmbience(0.1, "hills", 0, true); } }, 100); })], "audio system, by districtOf + daylight lamps");
}
void main();
