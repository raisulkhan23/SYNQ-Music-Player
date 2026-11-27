import { useAction } from "convex/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePlayerStore } from "@/store/player";
import {
  cacheLyrics,
  readCachedLyrics,
  type CachedWordLine,
} from "@/lib/lyricsCache";
import { api } from "@/convex/_generated/api";
import type { WordLyricLine } from "@/lib/yrcParse";
import { applyLineOffsets, lyricClock, useLyricSync } from "@/lib/lyricSync";
import { scrollWithinContainer } from "@/lib/scrollWithin";
import { useLyricOverrides } from "@/lib/meloLyricsOverride";

/** One line of lyrics. `blank` marks a section break, not a word. */
export interface TrackLyricLine {
  t: number;
  text: string;
  blank?: boolean;
}

export interface UseTrackLyrics {
  lines: TrackLyricLine[] | null;
  /** False when the timings are guesses spread over the track, not real. */
  synced: boolean;
  loading: boolean;
  /** Index of the line being sung right now, or -1. Never a blank. */
  activeIndex: number;
  /** The text of that line, or "" before the first line is reached. */
  activeLine: string;
  /** The line before / after it, skipping section breaks. "" at the edges. */
  prevLine: string;
  nextLine: string;
  /**
   * Word-timed lines, when the source (NetEase YRC) had real per-word
   * timings for this track. When present, these REPLACE `lines` — a karaoke
   * view renders from one consistent line set, not from line lyrics matched
   * onto word timings by timestamp.
   */
  wordLines: WordLyricLine[] | null;
  /** Attach to the scrolling panel so the active line can follow along. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /**
   * Playback time for lyric rendering, already shifted by the global lyric
   * offset. Word fill must use this (not the raw store time) so the karaoke
   * layer and the highlight agree about where the song is.
   */
  time: number;
}

/**
 * YouTube titles/channel names don't match lyrics databases directly — strip
 * the noise ("(Official Video)", "- Topic", "VEVO", ...) before lookup.
 *
 * This moved here with the fetch. It is NOT a cosmetic helper: lyrics
 * providers key on the song name, and "Song Name (Official Video)" misses
 * where "Song Name" hits.
 */
export function cleanLyricsQuery(raw: string | null | undefined): string {
  return (raw ?? "")
    .replace(/\s*[-–]\s*(Topic|VEVO|Official)\s*$/i, "")
    .replace(
      /\s*\([^)]*(official|video|audio|lyrics|hd|hq|mv|visualizer|remaster|lyric)[^)]*\)/gi,
      "",
    )
    .replace(
      /\s*\[[^\]]*(official|video|audio|lyrics|hd|hq|mv|visualizer|remaster|lyric)[^\]]*\]/gi,
      "",
    )
    .replace(/\s*【[^】]*】/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Lyrics for the currently loaded track, plus which line is playing now.
 *
 * This used to live inside `LyricsPanel`, which meant the fetch only happened
 * once the panel was already open. The fullscreen player now shows the current
 * line in the gap between the artwork and the title, so the lyrics have to be
 * available before the panel is ever opened — and both surfaces must share ONE
 * fetch. Two components each calling the action would double every request and
 * could disagree about which line is active for a few frames.
 *
 * `enabled` is not an optimisation, it is the whole reason this is safe to call
 * from the player: `FullscreenPlayer` is mounted permanently at the shell
 * level and simply renders nothing when closed. Without the gate, every track
 * change would fire a lyrics lookup for users who never open the player at all.
 */
export function useTrackLyrics(
  enabled: boolean,
  /**
   * Whether the scrolling panel is currently mounted.
   *
   * Needed because the panel only renders once it is opened, so the ref
   * attaches AFTER the hook's effects for this track already ran. Without
   * this signal the panel opened scrolled to the top of the song no matter
   * where playback actually was, and then lurched down to the current line a
   * few seconds later when the next lyric arrived. That jump-on-open is what
   * read as the panel "bugging out".
   */
  panelOpen = false,
): UseTrackLyrics {
  const current = usePlayerStore((s) => s.current);
  const currentTime = usePlayerStore((s) => s.currentTime);
  // Which pipeline the listener chose. "lrclib" means NetEase is never
  // contacted; "netease" fetches word timings even before the panel opens.
  const lyricsSource = usePlayerStore((s) => s.lyricsSource);
  const fetchLyrics = useAction(api.lyrics.fetchLyrics);
  const fetchWordLyrics = useAction(api.wordLyrics.fetchWordLyrics);
  const offsetMs = useLyricSync((s) => s.offsetMs);
  const lineOffsets = useLyricSync((s) =>
    current ? s.lineOffsets[current.id] : undefined,
  );
  // A track with a custom or tap-synced lyric set uses it instead of whatever
  // the providers returned — see `meloLyricsOverride`.
  const override = useLyricOverrides((s) =>
    current ? s.byTrack[current.id] : undefined,
  );

  const [lines, setLines] = useState<TrackLyricLine[] | null>(null);
  const [synced, setSynced] = useState(true);
  const [loading, setLoading] = useState(false);
  /**
   * Word-timed lines from NetEase YRC. Fetched lazily — the karaoke layer is
   * only worth its request when the panel is actually open, so a listener who
   * never opens lyrics never pays for it. When it lands, it REPLACES the
   * per-line lyrics (see wordLines' doc above).
   */
  const [wordLines, setWordLines] = useState<WordLyricLine[] | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  /** True once the panel has been centred on the active line for this open. */
  const hasCentredRef = useRef(false);
  /** The track key the word-lyrics lookup already attempted, so one miss does not retry per frame. */
  const wordTriedRef = useRef("");

  const key = current
    ? `${current.title}|${current.artistName}|${current.albumName}`
    : "";

  // Reset the previous track's result whenever the identity changes. Derived
  // purely from deps, so it is safe outside the fetch effect.
  useEffect(() => {
    if (!enabled || !key) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when a new track loads
    setLines(null);
    // The flag belongs to the previous track's result; leaving it behind would
    // make the next track claim to be unsynced before it has loaded.
    setSynced(true);
    setLoading(true);
  }, [enabled, key]);

  // Word lyrics are per-track AND per-source, so one effect owns both resets.
  //
  // It also has to clear `wordTriedRef`: that marker means "this track's
  // NetEase lookup already ran". Switching to LRCLIB cleared the lines but left
  // the marker behind, so switching back to Automatic for the same song found
  // `wordTriedRef === key`, skipped the fetch, and left karaoke off until the
  // next track.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- track or source changed
    setWordLines(null);
    wordTriedRef.current = "";
  }, [key, lyricsSource]);

  useEffect(() => {
    if (!enabled || !current) return;
    const trackId = current.id;
    let cancelled = false;

    // Offline (or no network): never hit Convex; serve whatever we cached for
    // this track, which exists for downloaded tracks and for anything played
    // online before. A miss leaves the lines null and stops loading.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      void readCachedLyrics(trackId).then((cached) => {
        if (cancelled) return;
        if (cached) {
          setLines(cached.lines as TrackLyricLine[] | null);
          setSynced(cached.synced);
          if (cached.wordLines) {
            setWordLines(cached.wordLines as unknown as WordLyricLine[]);
          }
        } else {
          setLines(null);
        }
        setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }

    fetchLyrics({
      title: cleanLyricsQuery(current.title),
      artist: cleanLyricsQuery(current.artistName),
      album: current.albumName ? cleanLyricsQuery(current.albumName) : undefined,
      duration: current.duration,
    })
      .then(async (res) => {
        if (cancelled) return;
        // A cached miss comes back empty rather than null.
        const newLines = res && res.lines.length > 0 ? res.lines : null;
        const newSynced = res?.synced ?? true;
        setLines(newLines);
        setSynced(newSynced);
        // Only our half of the record. The cache merges it atomically, so the
        // word-lyrics effect writing at the same time cannot be wiped out.
        await cacheLyrics(trackId, { lines: newLines, synced: newSynced });
      })
      .catch(async () => {
        if (cancelled) return;
        // Network dropped mid-request: fall back to the cache, if any.
        const cached = await readCachedLyrics(trackId);
        if (cached) {
          setLines(cached.lines as TrackLyricLine[] | null);
          setSynced(cached.synced);
          if (cached.wordLines) {
            setWordLines(cached.wordLines as unknown as WordLyricLine[]);
          }
        } else {
          setLines(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // `key` is the track identity (title|artist|album) and is what makes this
    // run per song. It must stay in the deps: without it the state reset above
    // cleared the lines on a track change and nothing ever refetched, so every
    // song after the first sat on "loading" forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, fetchLyrics, key]);

  // Word lyrics: fetched once per track, only while the panel is open (the
  // karaoke layer is the sole consumer). A null result is final for this
  // track — the per-line lyrics stay, karaoke simply never lights up.
  useEffect(() => {
    if (!enabled || !current) return;
    // LRCLIB-only: never contact NetEase.
    if (lyricsSource === "lrclib") return;
    // Otherwise the karaoke layer is only worth its request when it will be
    // used — unless the listener explicitly asked NetEase to lead.
    if (!panelOpen && lyricsSource !== "netease") return;
    if (wordLines !== null || wordTriedRef.current === key) return;
    wordTriedRef.current = key;
    let cancelled = false;
    void fetchWordLyrics({
      title: cleanLyricsQuery(current.title),
      artist: cleanLyricsQuery(current.artistName),
      duration: current.duration > 0 ? current.duration * 1000 : undefined,
    })
      .then(async (res) => {
        if (cancelled || !res?.words || res.words.length === 0) return;
        setWordLines(res.words);
        // Only our half of the record; the cache merges it atomically so a
        // concurrent line-lyrics write keeps its lines.
        await cacheLyrics(current.id, {
          wordLines: res.words as unknown as CachedWordLine[],
        });
      })
      .catch(() => {
        /* per-line lyrics remain; karaoke stays off */
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, panelOpen, key, lyricsSource, fetchWordLyrics]);

  // Word-timed lines REPLACE per-line lyrics when present: one consistent
  // line set for every consumer (the karaoke fill, the active-line search and
  // the prev/next stack all read the same rows).
  //
  // Per-line nudges are applied here, once, so every surface sees the same
  // corrected timings and a mid-song correction shifts the highlight rather
  // than only the row's label.
  const effectiveLines = useMemo<TrackLyricLine[] | null>(() => {
    const base = override
      ? override.lines
      : wordLines && wordLines.length > 0
        ? wordLines.map((line) => ({ t: line.t, text: line.text }))
        : lines;
    if (!base) return null;
    return applyLineOffsets(base, lineOffsets);
  }, [override, wordLines, lines, lineOffsets]);

  // Word timings need the same per-line correction, or a nudged karaoke line
  // would fill in the old place while the highlight moved.
  const effectiveWordLines = useMemo<WordLyricLine[] | null>(() => {
    // A custom set has no word timings, and mixing the two would show the
    // provider's words over the listener's lines.
    if (override) return null;
    if (!wordLines || wordLines.length === 0) return null;
    if (!lineOffsets || Object.keys(lineOffsets).length === 0) return wordLines;
    return wordLines.map((line, index) => {
      const shift = lineOffsets[index];
      if (!shift) return line;
      return {
        ...line,
        t: line.t + shift,
        end: line.end + shift,
        words: line.words.map((word) => ({
          ...word,
          t0: word.t0 + shift,
          t1: word.t1 + shift,
        })),
      };
    });
  }, [override, wordLines, lineOffsets]);

  const lyricTime = lyricClock(currentTime, offsetMs);

  const activeIndex = useMemo(() => {
    if (!effectiveLines) return -1;
    let idx = -1;
    for (let i = 0; i < effectiveLines.length; i++) {
      // A section break is not a lyric. Highlighting it would flash an empty
      // gap between two words.
      if (effectiveLines[i].blank) continue;
      if (effectiveLines[i].t <= lyricTime + 0.2) idx = i;
      else break;
    }
    return idx;
  }, [effectiveLines, lyricTime]);

  const activeLine =
    activeIndex >= 0 && effectiveLines
      ? (effectiveLines[activeIndex]?.text ?? "")
      : "";

  // The lines either side of the current one, for the player's three-line
  // stack. Section breaks are skipped in both directions: showing an empty
  // gap where a word should be is worse than showing nothing.
  const { prevLine, nextLine } = useMemo(() => {
    if (!effectiveLines || activeIndex < 0) return { prevLine: "", nextLine: "" };
    let p = activeIndex - 1;
    while (p >= 0 && effectiveLines[p]?.blank) p--;
    let n = activeIndex + 1;
    while (n < effectiveLines.length && effectiveLines[n]?.blank) n++;
    return {
      prevLine: p >= 0 ? (effectiveLines[p]?.text ?? "") : "",
      nextLine: n < effectiveLines.length ? (effectiveLines[n]?.text ?? "") : "",
    };
  }, [effectiveLines, activeIndex]);

  // Follow the active line in the scrolling panel. Skipped for unsynced
  // lyrics: their timings are guesses spread across the track, so following
  // them drifts a line at a time through the song and reads as broken.
  //
  // The FIRST scroll after the panel opens is instant, not smooth. Opening
  // the panel mid-song means jumping from the top of the lyrics to the middle
  // of the song; animating that move is a visible fly-through of a dozen
  // lines, which is exactly the "it bugged out" lurch. Only the subsequent
  // line-to-line follow is animated, where a short glide is the point.
  useEffect(() => {
    if (!panelOpen) {
      // Re-arm for the next time the panel is opened.
      hasCentredRef.current = false;
      return;
    }
    if (!enabled || !synced) return;
    const el = containerRef.current?.querySelector<HTMLElement>(
      "[data-active='true']",
    );
    if (!el) return;
    const first = !hasCentredRef.current;
    hasCentredRef.current = true;
    // Only the lyrics box scrolls: `scrollIntoView` also moved every scrollable
    // ancestor, which is what shifted the whole app (player bar included) when
    // a new line became active.
    const smooth =
      !first &&
      (typeof window === "undefined" ||
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    scrollWithinContainer(containerRef.current, el, smooth);
  }, [enabled, panelOpen, activeIndex, synced]);

  return {
    lines: effectiveLines,
    synced: override ? override.synced : synced,
    loading: override ? false : loading,
    activeIndex,
    activeLine,
    prevLine,
    nextLine,
    wordLines: effectiveWordLines,
    containerRef,
    time: lyricTime,
  };
}