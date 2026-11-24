import { create } from "zustand";

/**
 * Per-track lyric overrides — the storage behind the reference's
 * `btn-add-custom-lyrics` (custom editor) and `btn-sync-lyrics` (tap-to-sync).
 *
 * Melo lets a listener paste or type lyrics for a track and then stamp each
 * line by tapping along with the song. Both ends write the same thing: a list
 * of `[mm:ss.xx] text` lines for that track, which then REPLACES whatever the
 * providers returned, everywhere lines are shown (panel, TV view, mini player).
 *
 * The override is device-local and keyed by track id, the same way the rename
 * table and the lyric nudges are. Every write is clamped: text length, line
 * count and timestamps all have hard bounds, and a corrupt blob is dropped
 * rather than half-applied.
 */

const KEY = "melo.lyricOverrides";

export const MAX_OVERRIDE_TEXT = 20000;
export const MAX_OVERRIDE_LINES = 500;
/** 24 h — longer than any track, so the clamp only ever catches garbage. */
export const MAX_OVERRIDE_TIME = 86400;

export interface LyricOverrideLine {
  t: number;
  text: string;
}

export interface LyricOverride {
  /** The lines as the listener left them, in `[mm:ss.xx] text` form. */
  text: string;
  lines: LyricOverrideLine[];
  /** False when the text had no timestamps at all. */
  synced: boolean;
  updatedAt: number;
}

/** `[ar:Artist]`, `[ti:Title]`, `[offset:+250]` … are tags, not lyrics. */
const META_TAG = /^\[(ar|ti|al|by|offset|re|ve|length):/i;
/** Accepts `[mm:ss]`, `[mm:ss.xx]`, `[mm:ss.xxx]` and the bracket-less form. */
const STAMPED =
  /^\s*\[?(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,3}))?\]?\s*(.*)$/;

function clampTime(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  return Math.min(MAX_OVERRIDE_TIME, Math.round(seconds * 1000) / 1000);
}

export function formatOverrideLine(line: LyricOverrideLine): string {
  const t = clampTime(line.t);
  const minutes = Math.floor(t / 60);
  const seconds = Math.floor(t % 60);
  const centis = Math.round((t - Math.floor(t)) * 100);
  return `[${String(minutes).padStart(2, "0")}:${String(seconds).padStart(
    2,
    "0",
  )}.${String(centis).padStart(2, "0")}] ${line.text}`;
}

export function formatOverrideText(lines: readonly LyricOverrideLine[]): string {
  return lines.map(formatOverrideLine).join("\n");
}

/**
 * Parse the editor's text into lines. Both stamped and plain text are
 * accepted: stamped lines keep their times, plain lines become an unsynced
 * lyric block starting at zero, which is exactly what a listener pasting
 * lyrics without timestamps has given us.
 */
export function parseOverrideText(text: string): {
  lines: LyricOverrideLine[];
  synced: boolean;
} {
  const rows = String(text ?? "").split(/\r?\n/);
  const stamped: LyricOverrideLine[] = [];
  const plain: string[] = [];
  for (const row of rows) {
    const trimmed = row.trim();
    if (!trimmed) continue;
    if (META_TAG.test(trimmed)) continue;
    const match = STAMPED.exec(trimmed);
    if (match) {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
      const body = (match[4] ?? "").trim();
      if (!body) continue;
      stamped.push({
        t: clampTime(minutes * 60 + seconds + fraction),
        text: body,
      });
      continue;
    }
    plain.push(trimmed);
  }
  if (stamped.length > 0) {
    return {
      lines: stamped
        .sort((a, b) => a.t - b.t)
        .slice(0, MAX_OVERRIDE_LINES),
      synced: true,
    };
  }
  return {
    lines: plain.slice(0, MAX_OVERRIDE_LINES).map((line) => ({ t: 0, text: line })),
    synced: false,
  };
}

function clampOverride(input: unknown): LyricOverride | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  const rawLines = Array.isArray(record.lines) ? record.lines : [];
  const lines: LyricOverrideLine[] = [];
  for (const entry of rawLines) {
    if (!entry || typeof entry !== "object") continue;
    const line = entry as Record<string, unknown>;
    const body = String(line.text ?? "").slice(0, 500);
    if (!body.trim()) continue;
    lines.push({ t: clampTime(Number(line.t)), text: body });
    if (lines.length >= MAX_OVERRIDE_LINES) break;
  }
  if (lines.length === 0) return null;
  const text = String(record.text ?? formatOverrideText(lines)).slice(
    0,
    MAX_OVERRIDE_TEXT,
  );
  return {
    text,
    lines,
    synced: record.synced === undefined ? true : Boolean(record.synced),
    updatedAt: Number.isFinite(Number(record.updatedAt))
      ? Number(record.updatedAt)
      : 0,
  };
}

export type LyricOverrideMap = Record<string, LyricOverride>;

export function clampOverrideMap(input: unknown): LyricOverrideMap {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const out: LyricOverrideMap = {};
  for (const [trackId, value] of Object.entries(
    input as Record<string, unknown>,
  )) {
    if (!trackId) continue;
    const override = clampOverride(value);
    if (override) out[trackId] = override;
  }
  return out;
}

export function readLyricOverrides(): LyricOverrideMap {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    return clampOverrideMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeLyricOverrides(all: LyricOverrideMap): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(clampOverrideMap(all)));
  } catch {
    /* storage unavailable */
  }
}

interface LyricOverrideState {
  byTrack: LyricOverrideMap;
  /** Save editor text for a track. Returns false when there is no lyric in it. */
  save: (trackId: string, text: string) => boolean;
  /** Save already-stamped lines (the tap-to-sync path). */
  saveLines: (trackId: string, lines: LyricOverrideLine[]) => boolean;
  clear: (trackId: string) => void;
}

export const useLyricOverrides = create<LyricOverrideState>()((set, get) => ({
  byTrack: readLyricOverrides(),
  save: (trackId, text) => {
    if (!trackId) return false;
    const parsed = parseOverrideText(text);
    if (parsed.lines.length === 0) return false;
    const override: LyricOverride = {
      text: String(text).slice(0, MAX_OVERRIDE_TEXT),
      lines: parsed.lines,
      synced: parsed.synced,
      updatedAt: Date.now(),
    };
    const next = { ...get().byTrack, [trackId]: override };
    set({ byTrack: next });
    writeLyricOverrides(next);
    return true;
  },
  saveLines: (trackId, lines) => {
    if (!trackId) return false;
    const cleaned = lines
      .map((line) => ({ t: clampTime(line.t), text: line.text.slice(0, 500) }))
      .filter((line) => line.text.trim().length > 0)
      .slice(0, MAX_OVERRIDE_LINES);
    if (cleaned.length === 0) return false;
    const override: LyricOverride = {
      text: formatOverrideText(cleaned).slice(0, MAX_OVERRIDE_TEXT),
      lines: cleaned,
      synced: true,
      updatedAt: Date.now(),
    };
    const next = { ...get().byTrack, [trackId]: override };
    set({ byTrack: next });
    writeLyricOverrides(next);
    return true;
  },
  clear: (trackId) => {
    const all = get().byTrack;
    if (!(trackId in all)) return;
    const next = { ...all };
    delete next[trackId];
    set({ byTrack: next });
    writeLyricOverrides(next);
  },
}));
