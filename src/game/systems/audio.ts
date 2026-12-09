// Audio and mood: volumes from settings, music intensity and danger vignette from the run, footsteps on the stride.

import { footstep, setMusicIntensity, setVolumes, startMusic } from "../../audio/music";
import type { Settings } from "../../ui/settings";
import { setSfxVolume } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let danger = false;
let lastStepPhase = 0;

function applyVolumes(s: Settings) {
  setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
  setSfxVolume(s.masterVolume * s.sfxVolume); // radio and voice volumes: stored, no radio/voice audio yet
}

export const audioSystem: System = {
  name: "audio",
  init(c) {
    ctx = c;
    applyVolumes(ctx.settings);
    ctx.bus.on("settings", applyVolumes);
    // Browsers only allow audio after a click or key press.
    for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => startMusic(), { once: true });
  },
  update() {
    const { net, me } = ctx;
    if (!net) return;
    const st = net.state;
    const late = st.phase === "playing" && st.roundEndsAt - net.serverNow() < 30_000;
    setMusicIntensity(st.phase !== "playing" ? 0 : st.brokeMode || late ? 2 : 1);
    const wantDanger = st.phase === "playing" && (st.brokeMode || late);
    if (wantDanger !== danger) {
      danger = wantDanger;
      ctx.juice.vignette(danger ? "danger" : "none");
    }
    // Footsteps land on the stride: twice per cycle.
    const ph = me.stepPhase;
    if (me.speed > 0.5 && me.grounded && ((lastStepPhase < 0.5 && ph >= 0.5) || ph < lastStepPhase)) footstep();
    lastStepPhase = ph;
  },
};
