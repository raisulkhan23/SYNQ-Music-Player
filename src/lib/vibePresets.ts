/**
 * The five vibe presets, shared by Settings and the Audio panel.
 *
 * A preset is a snapshot of five settings, not a stored mode: the lit chip is
 * derived from the live settings, so moving any slider releases it. `speed` is
 * the preserving rate (the "Speed" slider) and `speedPitch` the tape rate ("Speed
 * (pitch)"); the store keeps exactly one of the two at 1. `keepKey` re-arms key
 * preservation, and only the presets that use the preserving slider set it.
 *
 * Both surfaces read this list and apply it through `applyVibePreset`, so a
 * preset cannot change on one surface and not the other.
 */

export type VibePreset = {
  id: string;
  label: string;
  speed: number;
  speedPitch: number;
  pitch: number;
  reverb: number;
  distortion: number;
  keepKey?: boolean;
};

export const VIBE_PRESETS: VibePreset[] = [
  {
    id: "clean",
    label: "Clean",
    speed: 1,
    speedPitch: 1,
    pitch: 0,
    reverb: 0,
    distortion: 0,
    keepKey: true,
  },
  {
    id: "nightcore",
    label: "Nightcore",
    speed: 1,
    speedPitch: 1.25,
    pitch: 0,
    reverb: 0,
    distortion: 0,
  },
  {
    id: "slowed",
    label: "Slowed + Reverb",
    speed: 1,
    speedPitch: 0.85,
    pitch: 0,
    reverb: 35,
    distortion: 0,
  },
  {
    id: "speed-up",
    label: "Speed up",
    speed: 1.15,
    speedPitch: 1,
    pitch: 0,
    reverb: 0,
    distortion: 0,
    keepKey: true,
  },
  {
    id: "daycore",
    label: "Daycore",
    speed: 1,
    speedPitch: 0.75,
    pitch: -2,
    reverb: 25,
    distortion: 0,
  },
];

/** The audio fields a preset touches. */
export type VibeAudioValues = {
  speed: number;
  speedPitch: number;
  pitch: number;
  reverb: number;
  distortion: number;
};

/** True while every value still matches the preset's snapshot. */
export function vibePresetMatches(
  preset: VibePreset,
  audio: VibeAudioValues,
): boolean {
  return (
    Math.abs(audio.speed - preset.speed) < 0.005 &&
    Math.abs(audio.speedPitch - preset.speedPitch) < 0.005 &&
    audio.pitch === preset.pitch &&
    Math.round(audio.reverb) === preset.reverb &&
    Math.round(audio.distortion) === preset.distortion
  );
}

/** The preset the live settings still match, if any. */
export function activeVibePreset(
  audio: VibeAudioValues,
): VibePreset | undefined {
  return VIBE_PRESETS.find((preset) => vibePresetMatches(preset, audio));
}

export type VibePresetActions = {
  setSpeed: (value: number) => void;
  setSpeedPitch: (value: number) => void;
  setPitch: (value: number) => void;
  setReverb: (value: number) => void;
  setDistortion: (value: number) => void;
  setKeepKey: (value: boolean) => void;
  setRate: (value: number) => void;
};

/**
 * Apply a preset in the one order both surfaces use: the player store takes
 * the rate first, then the tape mode claims it, so the settings model and the
 * player store cannot end up disagreeing about which slider owns the speed.
 */
export function applyVibePreset(
  preset: VibePreset,
  actions: VibePresetActions,
): void {
  actions.setPitch(preset.pitch);
  actions.setReverb(preset.reverb);
  actions.setDistortion(preset.distortion);
  if (preset.keepKey !== undefined) actions.setKeepKey(preset.keepKey);
  if (preset.speedPitch !== 1) {
    actions.setRate(preset.speedPitch);
    actions.setSpeedPitch(preset.speedPitch);
  } else {
    actions.setSpeed(preset.speed);
    actions.setRate(preset.speed);
  }
}
