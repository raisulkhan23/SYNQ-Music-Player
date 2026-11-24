import { EQ_PRESETS, type AudioSettings } from "@/lib/audioSettings";
import { useAudioSettingsStore } from "@/store/audioSettings";

/**
 * Melo's sound presets, ported from `app.js` (`defaultPresets`,
 * `normalizePreset`, `saveCustomPreset`, `renameCustomPreset`,
 * `deleteCustomPreset`, `applyPreset`).
 *
 * A preset is a full snapshot of the sound settings, not an EQ shelf: speed,
 * tape speed, pitch, reverb, distortion, output gain, echo and the ten EQ
 * bands. The settings are applied through the existing store setters, so the
 * verified node graph follows exactly as a slider would move it.
 */

export type MeloPresetSettings = {
  speed: number;
  speedPitch: number;
  pitch: number;
  reverb: number;
  distortion: number;
  /** Output gain as a multiplier, melo's `volume` (1 = unity). */
  volume: number;
  echo: number;
  eq: { low: number; mid: number; high: number };
  eqBands: number[];
};

export type MeloPreset = {
  id: string;
  name: string;
  settings: MeloPresetSettings;
};

/** Melo's storage key. The presets outlive a reload independently of the
 * selected one; the active chip is derived from the settings, so a preset
 * that still matches the current sound is lit again after a reload. */
export const CUSTOM_PRESETS_KEY = "devsize_custom_presets";

/** The id of the lit chip, as melo stores it. */
export const ACTIVE_PRESET_KEY = "melo_active_preset";

const ZERO_BANDS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

const zeroSettings = (
  overrides: Partial<MeloPresetSettings> = {},
): MeloPresetSettings => ({
  speed: 1.0,
  speedPitch: 1.0,
  pitch: 0,
  reverb: 0,
  distortion: 0,
  volume: 1.0,
  echo: 0,
  eq: { low: 0, mid: 0, high: 0 },
  eqBands: [...ZERO_BANDS],
  ...overrides,
});

/** The six presets melo ships, in its order and with its names. */
export const MELO_DEFAULT_PRESETS: MeloPreset[] = [
  { id: "p_default", name: "Default", settings: zeroSettings() },
  {
    id: "p_speedup",
    name: "Speed up (orig pitch)",
    settings: zeroSettings({ speed: 1.35 }),
  },
  {
    id: "p_speedup_pitch",
    name: "Speed up",
    settings: zeroSettings({ speedPitch: 1.3 }),
  },
  {
    id: "p_slowed",
    name: "Slowed + reverb",
    settings: zeroSettings({ speedPitch: 0.82, reverb: 65, echo: 15 }),
  },
  {
    id: "p_nightcore",
    name: "Nightcore",
    settings: zeroSettings({ speedPitch: 1.25, reverb: 20 }),
  },
  {
    id: "p_distortion",
    name: "Distortion",
    settings: zeroSettings({ distortion: 75, volume: 1.25 }),
  },
];

const numberOr = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

/**
 * Melo's `normalizePreset`: anything saved by an older build (or hand-edited
 * storage) is repaired field by field instead of being dropped whole.
 */
export function normalizeMeloPreset(raw: unknown): MeloPreset | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.id !== "string" || !record.id) return null;
  const source =
    (record.settings as Record<string, unknown> | undefined) ??
    (record.values as Record<string, unknown> | undefined) ??
    {};
  const eq = (source.eq as Record<string, unknown> | undefined) ?? {};
  const bands = Array.isArray(source.eqBands) && source.eqBands.length === 10
    ? source.eqBands.map((value) => numberOr(value, 0))
    : [...ZERO_BANDS];
  return {
    id: record.id,
    name: typeof record.name === "string" && record.name ? record.name : "preset",
    settings: {
      speed: numberOr(source.speed, 1.0),
      speedPitch: numberOr(source.speedPitch, 1.0),
      pitch: numberOr(source.pitch, numberOr(source.pitchSemitones, 0)),
      reverb: numberOr(source.reverb, 0),
      distortion: numberOr(source.distortion, 0),
      volume: numberOr(source.volume, numberOr(source.gain, 1.0)),
      echo: numberOr(source.echo, 0),
      eq: {
        low: numberOr(eq.low, 0),
        mid: numberOr(eq.mid, 0),
        high: numberOr(eq.high, 0),
      },
      eqBands: bands,
    },
  };
}

export function readCustomPresets(): MeloPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeMeloPreset)
      .filter((preset): preset is MeloPreset => preset !== null);
  } catch {
    return [];
  }
}

export function writeCustomPresets(presets: MeloPreset[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    /* storage full or blocked — the session keeps its presets in memory */
  }
}

export function createCustomPreset(name: string): MeloPreset {
  return {
    id: `custom_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    name: name.trim(),
    settings: snapshotAudioSettings(),
  };
}

/** The current sound, in the shape melo saves into a preset. */
export function snapshotAudioSettings(
  audio: AudioSettings = useAudioSettingsStore.getState().audio,
): MeloPresetSettings {
  return {
    speed: audio.speed,
    speedPitch: audio.speedPitch,
    pitch: audio.pitch,
    reverb: audio.reverb,
    distortion: audio.distortion,
    volume: audio.volumeGain / 100,
    echo: audio.echo,
    eq: {
      low: audio.eqBass,
      mid: audio.eqBands[EQ_BAND_INDEX_MID] ?? 0,
      high: audio.eqTreble,
    },
    eqBands: [...audio.eqBands],
  };
}

/** 500 Hz — the band melo's 3-band "mid" lands on. */
const EQ_BAND_INDEX_MID = 4;

/**
 * The ten band targets a preset asks for. SYNQ has one mid band where melo's
 * snapshot keeps a 3-band mid next to the ten bands, so a non-zero mid rides
 * on the 500 Hz band. Both applying and matching use this one mapping.
 */
export function presetEqBands(settings: MeloPresetSettings): number[] {
  return settings.eqBands.map((value, index) =>
    index === EQ_BAND_INDEX_MID && settings.eq.mid !== 0
      ? settings.eq.mid
      : value,
  );
}

/**
 * Applies a preset through the store's own setters. Speed and tape speed are
 * mutually exclusive in SYNQ (melo's model keeps both), so the preset picks
 * whichever one it moves and leaves the other at 1.00x.
 */
export function applyMeloPreset(preset: MeloPreset): void {
  const { settings } = preset;
  const store = useAudioSettingsStore.getState();

  if (settings.speedPitch !== 1) {
    store.setSpeed(1);
    store.setSpeedPitch(settings.speedPitch);
  } else {
    store.setSpeedPitch(1);
    store.setSpeed(settings.speed);
  }

  store.setPitch(settings.pitch);
  store.setReverb(settings.reverb);
  store.setDistortion(settings.distortion);
  store.setEcho(settings.echo);
  store.setVolumeGain(Math.round(settings.volume * 100));

  const bands = presetEqBands(settings);
  // A flat band set that lands on one of SYNQ's shipped shelf curves keeps the
  // EQ panel's own label instead of reading "Custom" for an untouched curve.
  const shipped = bands.every((value) => value === 0)
    ? EQ_PRESETS.find(
        (candidate) =>
          candidate.bass === settings.eq.low &&
          candidate.treble === settings.eq.high,
      )
    : undefined;
  const before = store.audio;
  if (shipped) {
    store.setEqPreset(shipped.id);
    if (before.eqBands.some((value) => value !== 0)) store.resetEqBands();
    return;
  }

  bands.forEach((value, index) => {
    if (before.eqBands[index] !== value) store.setEqBand(index, value);
  });
  store.setEqBass(settings.eq.low);
  store.setEqTreble(settings.eq.high);
}

const nearly = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;

/** Whether the preset's sound is exactly what is playing now. Melo persists
 * an active id; deriving it from the settings survives a reload too and
 * clears the moment a slider moves off the preset. */
export function presetIsActive(
  preset: MeloPreset,
  audio: AudioSettings,
): boolean {
  const current = snapshotAudioSettings(audio);
  const target = preset.settings;
  const bands = presetEqBands(target);
  const shelvesMatch =
    nearly(current.eq.low, target.eq.low) &&
    nearly(current.eq.mid, target.eq.mid) &&
    nearly(current.eq.high, target.eq.high);
  return (
    shelvesMatch &&
    nearly(current.speed, target.speed) &&
    nearly(current.speedPitch, target.speedPitch) &&
    nearly(current.pitch, target.pitch) &&
    nearly(current.reverb, target.reverb) &&
    nearly(current.distortion, target.distortion) &&
    nearly(current.volume, target.volume) &&
    nearly(current.echo, target.echo) &&
    bands.every((value, index) =>
      nearly(current.eqBands[index] ?? 0, value),
    )
  );
}
