import { create } from "zustand";
import { cacheLyrics } from "@/lib/lyricsCache";

/**
 * Lyric timing controls.
 *
 * Two independent corrections, mirroring Melo's lyric settings:
 *
 *  - a GLOBAL offset, applied to every timed lyric surface (word fill, line
 *    highlight, auto-scroll). Positive values hold the lyrics back, negative
 *    values pull them forward;
 *  - PER-LINE nudges for the tracks whose file is genuinely wrong. They are
 *    keyed by track id and line index, and mirrored into the lyric cache
 *    record so the correction travels with the lyrics it describes.
 *
 * The offset is applied to the *comparison time* rather than baked into a
 * rendered string, so it shifts which line is highlighted and where the panel
 * scrolls — not just a number in the settings UI.
 */

const OFFSET_KEY = "synq.lyricOffsetMs";
const LINE_KEY = "synq.lyricLineOffsets";
const TUNING_KEY = "synq.lyricTuning";

export const LYRIC_OFFSET_STEP_MS = 250;
export const LYRIC_OFFSET_LIMIT_MS = 5000;

/** Melo's lyrics-speed range, and the transition it maps to. */
export const LYRIC_SPEED_MIN = 5;
export const LYRIC_SPEED_MAX = 25;
export const LYRIC_SPEED_DEFAULT = 15;
/** Melo's gradient-tightness range: higher is a sharper karaoke edge. */
export const LYRIC_TIGHTNESS_MIN = 2;
export const LYRIC_TIGHTNESS_MAX = 24;
export const LYRIC_TIGHTNESS_DEFAULT = 8;

/**
 * Higher speed = shorter line transition. 15 (Melo's default) lands on 280 ms,
 * inside the 150-300 ms band a UI transition should live in.
 */
export function lyricTransitionMs(speed: number): number {
  const value = Math.min(
    LYRIC_SPEED_MAX,
    Math.max(LYRIC_SPEED_MIN, Math.round(speed)),
  );
  return Math.round(520 - value * 16);
}

/**
 * The two stops of the karaoke wipe for a word at `fill` (0..1).
 * Tightness 24 is a hard edge; 2 is the widest, softest wipe.
 */
export function gradientStops(
  fill: number,
  tightness: number,
): { from: number; to: number } {
  const clamped = Math.max(0, Math.min(1, fill));
  const value = Math.max(
    LYRIC_TIGHTNESS_MIN,
    Math.min(LYRIC_TIGHTNESS_MAX, tightness),
  );
  const spread = ((LYRIC_TIGHTNESS_MAX - value) / 100) * 100;
  const percent = clamped * 100;
  return {
    from: Math.max(0, Math.round(percent - spread)),
    to: Math.min(100, Math.round(percent + spread)),
  };
}

export type LineOffsets = Record<number, number>;

export function clampOffsetMs(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(
    -LYRIC_OFFSET_LIMIT_MS,
    Math.min(LYRIC_OFFSET_LIMIT_MS, Math.round(value)),
  );
}

/** `0.00s`, `+0.25s`, `−0.50s` — the sign is the point of the control. */
export function formatOffset(ms: number): string {
  const safe = clampOffsetMs(ms);
  const seconds = Math.abs(safe) / 1000;
  const text = seconds.toFixed(2);
  if (safe === 0) return `${text}s`;
  return `${safe > 0 ? "+" : "−"}${text}s`;
}

/**
 * The clock the lyric comparison should use.
 *
 * A positive offset means "the lyrics are early, show them later", so the
 * lyric clock runs behind playback: `currentTime - offset`.
 */
export function lyricClock(currentTime: number, offsetMs: number): number {
  return currentTime - clampOffsetMs(offsetMs) / 1000;
}

/** Apply per-line nudges (in seconds) to a line list, leaving the input alone. */
export function applyLineOffsets<T extends { t: number }>(
  lines: readonly T[],
  offsets: LineOffsets | undefined,
): T[] {
  if (!offsets || Object.keys(offsets).length === 0) return lines.slice();
  return lines.map((line, index) => {
    const shift = offsets[index];
    if (!shift) return line;
    return { ...line, t: line.t + shift };
  });
}

export interface LyricTuning {
  /** Melo's lyrics-animation speed (5-25). */
  speed: number;
  /** Melo's gradient tightness (2-24); higher is a sharper wipe edge. */
  tightness: number;
}

function readTuning(): LyricTuning {
  try {
    const raw = localStorage.getItem(TUNING_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LyricTuning>;
      const speed = Number(parsed.speed);
      const tightness = Number(parsed.tightness);
      return {
        speed: Number.isFinite(speed)
          ? Math.min(LYRIC_SPEED_MAX, Math.max(LYRIC_SPEED_MIN, Math.round(speed)))
          : LYRIC_SPEED_DEFAULT,
        tightness: Number.isFinite(tightness)
          ? Math.min(
              LYRIC_TIGHTNESS_MAX,
              Math.max(LYRIC_TIGHTNESS_MIN, Math.round(tightness)),
            )
          : LYRIC_TIGHTNESS_DEFAULT,
      };
    }
  } catch {
    /* storage unavailable */
  }
  return {
    speed: LYRIC_SPEED_DEFAULT,
    tightness: LYRIC_TIGHTNESS_DEFAULT,
  };
}

function writeTuning(tuning: LyricTuning): void {
  try {
    localStorage.setItem(TUNING_KEY, JSON.stringify(tuning));
  } catch {
    /* storage unavailable */
  }
}

interface LyricSyncState {
  offsetMs: number;
  tuning: LyricTuning;
  setTuning: (patch: Partial<LyricTuning>) => void;
  /** trackId -> line index -> seconds. */
  lineOffsets: Record<string, LineOffsets>;
  setOffsetMs: (value: number) => void;
  nudgeOffset: (deltaMs: number) => void;
  resetOffset: () => void;
  nudgeLine: (trackId: string, index: number, deltaMs: number) => void;
  resetLines: (trackId: string) => void;
}

function readOffset(): number {
  try {
    const raw = Number(localStorage.getItem(OFFSET_KEY));
    return Number.isFinite(raw) ? clampOffsetMs(raw) : 0;
  } catch {
    return 0;
  }
}

function readLineOffsets(): Record<string, LineOffsets> {
  try {
    const raw = localStorage.getItem(LINE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, LineOffsets> = {};
    for (const [trackId, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (!value || typeof value !== "object" || Array.isArray(value)) continue;
      const lines: LineOffsets = {};
      for (const [index, shift] of Object.entries(
        value as Record<string, unknown>,
      )) {
        const lineIndex = Number(index);
        const seconds = Number(shift);
        if (Number.isInteger(lineIndex) && Number.isFinite(seconds)) {
          lines[lineIndex] = Math.max(-30, Math.min(30, seconds));
        }
      }
      if (Object.keys(lines).length > 0) out[trackId] = lines;
    }
    return out;
  } catch {
    return {};
  }
}

function writeOffset(offsetMs: number): void {
  try {
    localStorage.setItem(OFFSET_KEY, String(offsetMs));
  } catch {
    /* storage unavailable */
  }
}

function writeLineOffsets(all: Record<string, LineOffsets>): void {
  try {
    localStorage.setItem(LINE_KEY, JSON.stringify(all));
  } catch {
    /* storage unavailable */
  }
}

export const useLyricSync = create<LyricSyncState>()((set, get) => ({
  offsetMs: readOffset(),
  tuning: readTuning(),
  setTuning: (patch) => {
    const current = get().tuning;
    const speed = Number.isFinite(patch.speed)
      ? Math.min(
          LYRIC_SPEED_MAX,
          Math.max(LYRIC_SPEED_MIN, Math.round(patch.speed as number)),
        )
      : current.speed;
    const tightness = Number.isFinite(patch.tightness)
      ? Math.min(
          LYRIC_TIGHTNESS_MAX,
          Math.max(LYRIC_TIGHTNESS_MIN, Math.round(patch.tightness as number)),
        )
      : current.tightness;
    const tuning = { speed, tightness };
    set({ tuning });
    writeTuning(tuning);
  },
  lineOffsets: readLineOffsets(),
  setOffsetMs: (value) => {
    const offsetMs = clampOffsetMs(value);
    set({ offsetMs });
    writeOffset(offsetMs);
  },
  nudgeOffset: (deltaMs) => get().setOffsetMs(get().offsetMs + deltaMs),
  resetOffset: () => get().setOffsetMs(0),
  nudgeLine: (trackId, index, deltaMs) => {
    if (!trackId || !Number.isInteger(index) || index < 0) return;
    const all = get().lineOffsets;
    const track = { ...(all[trackId] ?? {}) };
    // Keep millisecond precision: repeated 250 ms nudges must not drift.
    const seconds = (track[index] ?? 0) + deltaMs / 1000;
    const next = Math.max(-30, Math.min(30, Math.round(seconds * 1000) / 1000));
    if (next === 0) delete track[index];
    else track[index] = next;
    const updated = { ...all };
    if (Object.keys(track).length === 0) delete updated[trackId];
    else updated[trackId] = track;
    set({ lineOffsets: updated });
    writeLineOffsets(updated);
    // Mirror into the lyric cache record so the correction lives with the
    // lyrics it describes, not only in a settings blob.
    void cacheLyrics(trackId, {
      lineOffsets: Object.keys(track).length > 0 ? track : null,
    });
  },
  resetLines: (trackId) => {
    const all = get().lineOffsets;
    if (!(trackId in all)) return;
    const updated = { ...all };
    delete updated[trackId];
    set({ lineOffsets: updated });
    writeLineOffsets(updated);
    void cacheLyrics(trackId, { lineOffsets: null });
  },
}));

/** Current offset without subscribing (for non-React callers). */
export function lyricOffsetMs(): number {
  return useLyricSync.getState().offsetMs;
}
