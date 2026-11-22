/**
 * Lyrics source preference (melo's `lyrics_source`).
 *
 * SYNQ has TWO lyric pipelines and they are not interchangeable:
 *
 *  - `lrclib` — LRCLIB (with a lyrics.ovh plain-text fallback) returns LINE
 *    lyrics: a timestamp per line, no per-word timings.
 *  - `netease` — NetEase returns YRC word timings, which is what the karaoke
 *    fill and the "Word" mode consume.
 *
 * Until now the app always did "line lyrics first, then quietly upgrade to
 * word lyrics when NetEase had them", with no way to say which the listener
 * wanted. `auto` keeps exactly that behaviour; the explicit choices let a
 * listener either stay on LRCLIB (never issue a NetEase request) or prefer
 * NetEase even before the lyrics panel is opened.
 *
 * No credentials are involved: both pipelines are SYNQ's own Convex actions.
 */

export type LyricsSource = "auto" | "lrclib" | "netease";

export const LYRICS_SOURCE_KEY = "ss.lyricsSource";
export const DEFAULT_LYRICS_SOURCE: LyricsSource = "auto";

export const LYRICS_SOURCES: readonly LyricsSource[] = [
  "auto",
  "lrclib",
  "netease",
];

export function isLyricsSource(value: unknown): value is LyricsSource {
  return (
    typeof value === "string" &&
    (LYRICS_SOURCES as readonly string[]).includes(value)
  );
}

/** Read defensively: a corrupt or missing key is `auto`, never a crash. */
export function readLyricsSource(): LyricsSource {
  try {
    const saved = localStorage.getItem(LYRICS_SOURCE_KEY);
    return isLyricsSource(saved) ? saved : DEFAULT_LYRICS_SOURCE;
  } catch {
    return DEFAULT_LYRICS_SOURCE;
  }
}

/** Labels and honest descriptions for the settings control. */
export const LYRICS_SOURCE_META: Record<
  LyricsSource,
  { label: string; description: string }
> = {
  auto: {
    label: "Automatic",
    description: "Line lyrics, upgraded to word timing when NetEase has them",
  },
  lrclib: {
    label: "LRCLIB",
    description: "Line-synced lyrics only — NetEase is never contacted",
  },
  netease: {
    label: "NetEase",
    description: "Prefer word-timed lyrics; fall back to line lyrics",
  },
};
