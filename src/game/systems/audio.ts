// Audio and mood: volumes from settings, music intensity and danger vignette from the run, footsteps on the stride.

import { setChannelVolumes } from "../../audio/mix";
import { installUiHooks } from "../../audio/ui-hooks";
import { updateAmbience } from "../../audio/ambience";
import { surfaceAt } from "../../audio/logic";
import { footstep, setMusicIntensity, setVolumes, startMusic } from "../../audio/music";
import { playSample } from "../../audio/samples";
import { districtOf, isIndoors } from "../../../shared/town";
import { interiorFor } from "../../../shared/interiors";
import { interiorStats } from "./interiors";
import { roverAboard } from "./rover";
import { daylightAt } from "../../world/daylight";
import { currentHour } from "./world";
import type { Settings } from "../../ui/settings";
import { setSfxVolume } from "../../ui/sounds";
import type { GameCtx } from "../context";
import type { System } from "../system";

let ctx: GameCtx;
let danger = false, vigLeft = 0;
let lastStepPhase = 0;

function applyVolumes(s: Settings) {
  setVolumes(s.masterVolume, s.musicVolume, s.sfxVolume);
  setSfxVolume(s.masterVolume * s.sfxVolume);
  setChannelVolumes(s.voiceVolume, s.radioVolume);
}

export const audioSystem: System = {
  name: "audio",
  init(c) {
    ctx = c;
    applyVolumes(ctx.settings);
    installUiHooks();
    ctx.bus.on("settings", applyVolumes);
    // Browsers only allow audio after a click or key press.
    for (const ev of ["pointerdown", "keydown"]) addEventListener(ev, () => startMusic(), { once: true });
  },
  update(dt) {
    const { net, me } = ctx;
    if (!net) return;
    const st = net.state;
    // No rounds any more (roundEndsAt stays 0): the danger vignette and loud music follow your own cash running out.
    const mine = st.players.find((p) => p.id === net.myId);
    const broke = st.phase === "playing" && !!mine && mine.cash + st.crewBank < 50;
    setMusicIntensity(st.phase !== "playing" ? 0 : broke ? 2 : 1);
    const wantDanger = broke;
    if (wantDanger !== danger) {
      danger = wantDanger;
      ctx.juice.vignette(danger ? "danger" : "none");
      vigLeft = 3; // a red pulse as you go broke, not a red screen edge all morning after Sal's 06:00 collection
    }
    if (vigLeft > 0 && (vigLeft -= dt) <= 0 && danger) ctx.juice.vignette("none");
    // Footsteps land on the stride: twice per cycle.
    const ph = me.stepPhase;
    const district = districtOf(me.x, me.z), indoors = !!me.realm || roverAboard() || isIndoors(me.x, me.z);
    if (me.speed > 0.5 && me.grounded && ((lastStepPhase < 0.5 && ph >= 0.5) || ph < lastStepPhase)) {
      const room = roverAboard() ? "rover" : me.realm && interiorStats.inside >= 0 ? interiorFor(interiorStats.inside).kind : null;
      if (!playSample(`step_${surfaceAt(me.x, me.z, room)}`)) footstep();
    }
    updateAmbience(dt, district, daylightAt(currentHour).lamps, indoors);
    lastStepPhase = ph;
  },
};
