// The Voices and Radio sliders from settings. 0.8 is the default and plays at the old level, so gain = slider * 1.25.
let voice = 1, radio = 1;
export const setChannelVolumes = (voiceVolume: number, radioVolume: number): void => { voice = voiceVolume * 1.25; radio = radioVolume * 1.25; };
/** Multiplier for NPC voices (yelps, oofs). */
export const voiceGain = (): number => voice;
/** Multiplier for the siren loops (the closest thing to radio the game has: no car radio yet). */
export const radioGain = (): number => radio;
