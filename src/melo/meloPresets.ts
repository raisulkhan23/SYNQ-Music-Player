import { EQ_PRESETS, type AudioSettings } from "@/lib/audioSettings";
import { useAudioSettingsStore } from "@/store/audioSettings";
import { useMeloSmoothPresets } from "@/lib/meloSmoothPresets";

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
      mid: audio.eqBands[PRESET_MID_BAND_INDEX] ?? 0,
      high: audio.eqTreble,
    },
    eqBands: [...audio.eqBands],
  };
}

/** 500 Hz — where a melo preset's 3-band "mid" is written in the 10 bands. */
const PRESET_MID_BAND_INDEX = 4;

/**
 * The ten band targets a preset asks for. SYNQ has one mid band where melo's
 * snapshot keeps a 3-band mid next to the ten bands, so a non-zero mid rides
 * on the 500 Hz band. Both applying and matching use this one mapping.
 */
export function presetEqBands(settings: MeloPresetSettings): number[] {
  return settings.eqBands.map((value, index) =>
    index === PRESET_MID_BAND_INDEX && settings.eq.mid !== 0
      ? settings.eq.mid
      : value,
  );
}

/** The reference's `melo_smooth_presets` move length. */
export const MELO_PRESET_TRANSITION_MS = 400;

let transitionFrame: number | null = null;
let transitionRun = 0;

/**
 * Frames come from `requestAnimationFrame` while the tab is visible, and from
 * a 16 ms timer while it is hidden — a background tab still plays audio, so a
 * preset press there must still glide rather than freeze half-way.
 */
function scheduleFrame(cb: (now: number) => void): number {
  if (typeof document !== "undefined" && document.visibilityState === "visible") {
    return requestAnimationFrame(cb);
  }
  return window.setTimeout(() => cb(performance.now()), 16);
}

function unscheduleFrame(id: number): void {
  cancelAnimationFrame(id);
  clearTimeout(id);
}

/** Stop an in-flight glide — a second preset press takes over from here. */
export function cancelPresetTransition(): void {
  transitionRun += 1;
  if (transitionFrame !== null) {
    unscheduleFrame(transitionFrame);
    transitionFrame = null;
  }
}

/**
 * Applies a preset the way the drawer does: a 400 ms glide unless the listener
 * turned `melo_smooth_presets` off, in which case it lands immediately.
 */
export function applyMeloPreset(preset: MeloPreset): void {
  cancelPresetTransition();
  // Browsers throttle frames in a hidden tab; a glide there would crawl for a
  // second and then jump, so a background preset press lands immediately.
  if (
    !useMeloSmoothPresets.getState().enabled ||
    (typeof document !== "undefined" && document.visibilityState !== "visible")
  ) {
    applyMeloPresetNow(preset);
    return;
  }
  glideToPreset(preset);
}

/** The preset's sound as stored values, before the setters normalize it. */
function presetTarget(preset: MeloPreset, start: AudioSettings): AudioSettings {
  const { settings } = preset;
  const tape = settings.speedPitch !== 1;
  return {
    ...start,
    speed: tape ? 1 : settings.speed,
    speedPitch: tape ? settings.speedPitch : 1,
    pitch: settings.pitch,
    reverb: settings.reverb,
    distortion: settings.distortion,
    echo: settings.echo,
    volumeGain: Math.round(settings.volume * 100),
    eqBass: settings.eq.low,
    eqTreble: settings.eq.high,
    eqBands: presetEqBands(settings),
  };
}

/**
 * Melo's smooth preset transition. Every frame writes an interpolated
 * snapshot through `applyAudioFrame` (engine + UI, no storage write) and the
 * last frame commits the preset exactly, so the EQ label and the persisted
 * blob are the same as an instant apply.
 *
 * SYNQ's two rate sliders share one deck rate (melo's model keeps both). The
 * glide therefore hands the deck to the slider the preset uses at frame zero,
 * starting at the rate that is audible right now; the retired slider reads
 * 1.00x for the whole move. No frame ever has both sliders set.
 */
function glideToPreset(preset: MeloPreset): void {
  const start = useAudioSettingsStore.getState().audio;
  const target = presetTarget(preset, start);
  const tape = target.speedPitch !== 1;
  const fromRate = tape
    ? start.speedPitch !== 1
      ? start.speedPitch
      : start.speed
    : start.speed !== 1
      ? start.speed
      : start.speedPitch;
  const toRate = tape ? target.speedPitch : target.speed;
  const run = (transitionRun += 1);
  let t0: number | null = null;

  const step = (now: number) => {
    if (run !== transitionRun) return;
    if (t0 === null) t0 = now;
    const t = Math.min(1, (now - t0) / MELO_PRESET_TRANSITION_MS);
    if (t >= 1) {
      transitionFrame = null;
      applyMeloPresetNow(preset);
      return;
    }
    const mix = (from: number, to: number) => from + (to - from) * t;
    const rate = mix(fromRate, toRate);
    const current = useAudioSettingsStore.getState().audio;
    useAudioSettingsStore.getState().applyAudioFrame({
      // Fields a preset does not own keep whatever the listener changed.
      ...current,
      speed: tape ? 1 : rate,
      speedPitch: tape ? rate : 1,
      pitch: mix(start.pitch, target.pitch),
      reverb: mix(start.reverb, target.reverb),
      distortion: mix(start.distortion, target.distortion),
      echo: mix(start.echo, target.echo),
      volumeGain: mix(start.volumeGain, target.volumeGain),
      eqBass: mix(start.eqBass, target.eqBass),
      eqTreble: mix(start.eqTreble, target.eqTreble),
      eqBands: start.eqBands.map((value, index) =>
        mix(value, target.eqBands[index] ?? 0),
      ),
    });
    transitionFrame = scheduleFrame(step);
  };
  transitionFrame = scheduleFrame(step);
}

/**
 * Applies a preset through the store's own setters. Speed and tape speed are
 * mutually exclusive in SYNQ (melo's model keeps both), so the preset picks
 * whichever one it moves and leaves the other at 1.00x.
 */
export function applyMeloPresetNow(preset: MeloPreset): void {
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
