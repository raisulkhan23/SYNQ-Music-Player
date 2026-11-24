import { create } from "zustand";

/**
 * Local track-title overrides.
 *
 * Melo lets you rename a track you have in your own library. SYNQ's catalogue
 * is a read-only view of other people's uploads, so a rename can never change
 * the source record — it is a display override kept on this device. It is
 * keyed by track id and applied wherever the track is rendered: lists, the
 * player bar, the now-playing panel, the queue and the Melo shell.
 *
 * The rules are deliberately strict about emptiness: an override must contain
 * at least one non-space character. A rejected rename leaves the previous
 * title (override or source) untouched, because the store only writes after
 * validation succeeds.
 */

const TITLES_KEY = "synq.trackTitles";

/** Matches the catalogue titles the app already renders without truncation. */
export const MAX_TRACK_TITLE_LENGTH = 160;

export type TitleOverrides = Record<string, string>;

/** Collapse whitespace so "  Song   name " and "Song name" are the same name. */
export function normalizeTrackTitle(raw: string): string {
  return (raw ?? "").replace(/\s+/g, " ").trim();
}

/** A rename is only valid when it is non-empty and inside the length budget. */
export function isValidTrackTitle(raw: string): boolean {
  const value = normalizeTrackTitle(raw);
  return value.length > 0 && value.length <= MAX_TRACK_TITLE_LENGTH;
}

function readStoredTitles(): TitleOverrides {
  try {
    const raw = localStorage.getItem(TITLES_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: TitleOverrides = {};
    for (const [id, title] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof title === "string" && isValidTrackTitle(title)) {
        out[id] = normalizeTrackTitle(title);
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredTitles(titles: TitleOverrides): void {
  try {
    localStorage.setItem(TITLES_KEY, JSON.stringify(titles));
  } catch {
    /* storage unavailable — the in-memory override still applies */
  }
}

interface TrackTitlesState {
  titles: TitleOverrides;
  /** Returns false (and changes nothing) when the name is empty. */
  renameTrack: (trackId: string, title: string) => boolean;
  clearTitle: (trackId: string) => void;
}

export const useTrackTitles = create<TrackTitlesState>()((set, get) => ({
  titles: readStoredTitles(),
  renameTrack: (trackId, title) => {
    if (!trackId) return false;
    if (!isValidTrackTitle(title)) return false;
    const next: TitleOverrides = {
      ...get().titles,
      [trackId]: normalizeTrackTitle(title),
    };
    set({ titles: next });
    writeStoredTitles(next);
    return true;
  },
  clearTitle: (trackId) => {
    const current = get().titles;
    if (!(trackId in current)) return;
    const next = { ...current };
    delete next[trackId];
    set({ titles: next });
    writeStoredTitles(next);
  },
}));

/** Subscribe to the whole override map (lists that render many rows). */
export function useTrackTitleMap(): TitleOverrides {
  return useTrackTitles((s) => s.titles);
}

/** Reactive display title for one track — updates the moment it is renamed. */
export function useTrackTitle(
  track: { id: string; title: string } | null | undefined,
): string {
  const overrides = useTrackTitles((s) => s.titles);
  if (!track) return "";
  return overrides[track.id] ?? track.title;
}

/** The override for a track, if one exists. */
export function titleOverride(
  trackId: string | null | undefined,
): string | undefined {
  if (!trackId) return undefined;
  return useTrackTitles.getState().titles[trackId];
}

/** Display title for a track without subscribing to the store. */
export function displayTitle(track: {
  id: string;
  title: string;
}): string {
  return titleOverride(track.id) ?? track.title;
}
