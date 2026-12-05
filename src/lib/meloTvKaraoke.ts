import { create } from "zustand";

/**
 * Preferences for Melo's TV karaoke surface (`#tvk-panel`).
 *
 * The reference keeps these under its own `melo_tvk*` keys and exposes three
 * controls for them in Settings — a visualizer toggle, a "visualizer behind the
 * lyrics" toggle and a visualizer-opacity slider — plus the surface's lyric
 * size. Only the control names are confirmed; the stored value ranges are not,
 * so each value here is clamped on read and on write, and every clamp is a
 * named constant so the surface and the settings sheet agree.
 */

const STORAGE_KEY = "melo_tvk";

export const MELO_TVK_SCALE_MIN = 0.75;
export const MELO_TVK_SCALE_MAX = 1.75;
export const MELO_TVK_SCALE_STEP = 0.125;

export const MELO_TVK_OPACITY_MIN = 0.1;
export const MELO_TVK_OPACITY_MAX = 0.9;

export interface MeloTvPrefs {
  /** Multiplier on the TV lyric type scale. */
  scale: number;
  /** Melo's `btn-tvk-visualizer-setting`: the ambient visualizer is on. */
  visualizer: boolean;
  /** Melo's `btn-tvk-visualizer-lyrics-setting`: it stays behind lyrics. */
  visualizerLyrics: boolean;
  /** Melo's `slider-tvk-vis-opacity-setting`. */
  visualizerOpacity: number;
}

export const MELO_TVK_DEFAULTS: MeloTvPrefs = {
  scale: 1,
  visualizer: true,
  visualizerLyrics: true,
  visualizerOpacity: 0.35,
};

export function clampMeloTvScale(value: unknown): number {
  if (value === null || value === undefined || value === "") {
    return MELO_TVK_DEFAULTS.scale;
  }
  const raw = Number(value);
  if (!Number.isFinite(raw)) return MELO_TVK_DEFAULTS.scale;
  const stepped = Math.round(raw / MELO_TVK_SCALE_STEP) * MELO_TVK_SCALE_STEP;
  return Math.min(
    MELO_TVK_SCALE_MAX,
    Math.max(MELO_TVK_SCALE_MIN, Math.round(stepped * 1000) / 1000),
  );
}

export function clampMeloTvOpacity(value: unknown): number {
  if (value === null || value === undefined || value === "") {
    return MELO_TVK_DEFAULTS.visualizerOpacity;
  }
  const raw = Number(value);
  if (!Number.isFinite(raw)) return MELO_TVK_DEFAULTS.visualizerOpacity;
  return Math.round(Math.min(MELO_TVK_OPACITY_MAX, Math.max(MELO_TVK_OPACITY_MIN, raw)) * 100) / 100;
}

function boolOr(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === "0" || value === 0) return false;
  if (value === "1" || value === 1) return true;
  return fallback;
}

/** Every field is optional and every field is clamped: a hand-edited blob can
 *  never put the surface into a size or opacity it has no layout for. */
export function clampMeloTvPrefs(input: unknown): MeloTvPrefs {
  const parsed =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};
  return {
    scale: clampMeloTvScale(parsed.scale ?? MELO_TVK_DEFAULTS.scale),
    visualizer: boolOr(parsed.visualizer, MELO_TVK_DEFAULTS.visualizer),
    visualizerLyrics: boolOr(
      parsed.visualizerLyrics,
      MELO_TVK_DEFAULTS.visualizerLyrics,
    ),
    visualizerOpacity: clampMeloTvOpacity(
      parsed.visualizerOpacity ?? MELO_TVK_DEFAULTS.visualizerOpacity,
    ),
  };
}

export function readMeloTvPrefs(): MeloTvPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...MELO_TVK_DEFAULTS };
    return clampMeloTvPrefs(JSON.parse(raw));
  } catch {
    return { ...MELO_TVK_DEFAULTS };
  }
}

export function writeMeloTvPrefs(prefs: MeloTvPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(clampMeloTvPrefs(prefs)));
  } catch {
    /* storage unavailable */
  }
}

interface MeloTvState {
  prefs: MeloTvPrefs;
  setPrefs: (patch: Partial<MeloTvPrefs>) => void;
  /** One step up or down the lyric-size scale, clamped. */
  nudgeScale: (direction: 1 | -1) => void;
}

export const useMeloTvKaraoke = create<MeloTvState>()((set, get) => ({
  prefs: readMeloTvPrefs(),
  setPrefs: (patch) => {
    const next = clampMeloTvPrefs({ ...get().prefs, ...patch });
    set({ prefs: next });
    writeMeloTvPrefs(next);
  },
  nudgeScale: (direction) => {
    const next = clampMeloTvScale(
      get().prefs.scale + direction * MELO_TVK_SCALE_STEP,
    );
    get().setPrefs({ scale: next });
  },
}));
