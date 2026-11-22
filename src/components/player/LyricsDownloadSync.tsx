import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { usePlayerStore } from "@/store/player";
import { api } from "@/convex/_generated/api";
import { useNativeDownloads } from "@/hooks/useNativeDownloads";
import { cacheLyrics, clearCachedLyrics } from "@/lib/lyricsCache";
import { cleanLyricsQuery } from "@/components/player/useTrackLyrics";

/**
 * Keeps the local lyric cache in step with the native download queue.
 *
 * A downloaded track played offline has no Convex access, so its lyrics must
 * already be on disk. This component watches the queue: when a download
 * completes it fetches that track's lyrics once and caches them; when a
 * download disappears it drops the cached payload. It renders nothing.
 *
 * On the web platform there are no downloads, so this is a no-op there.
 */
export function LyricsDownloadSync() {
  const { records } = useNativeDownloads(2000);
  const fetchLyrics = useAction(api.lyrics.fetchLyrics);
  const fetchWordLyrics = useAction(api.wordLyrics.fetchWordLyrics);
  const lyricsSource = usePlayerStore((s) => s.lyricsSource);

  // Track ids whose lyrics were fetched successfully, so a 2s poll does not
  // re-issue the same fetches forever. A fetch that THREW (offline, network
  // dropped, Convex unreachable) is deliberately NOT added: it must be retried
  // on a later poll or when connectivity returns, or that downloaded track
  // would stay uncached for good.
  const attemptedRef = useRef<Set<string>>(new Set());
  // Fetches currently running, so overlapping polls cannot double-fire them.
  const inFlightRef = useRef<Set<string>>(new Set());
  const previousIdsRef = useRef<Set<string>>(new Set());
  // Bumped when the browser regains connectivity, to retry immediately rather
  // than waiting for the next poll.
  const [onlineTick, setOnlineTick] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOnline = () => setOnlineTick((n) => n + 1);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);

  useEffect(() => {
    const completed = records.filter((r) => r.status === "completed");
    const currentIds = new Set(completed.map((r) => r.trackId));

    // Anything that was downloaded last poll but is gone now had its file (and
    // its right to cached lyrics) removed.
    for (const id of previousIdsRef.current) {
      if (!currentIds.has(id)) {
        void clearCachedLyrics(id);
        attemptedRef.current.delete(id);
      }
    }

    for (const record of completed) {
      if (attemptedRef.current.has(record.trackId)) continue;
      if (inFlightRef.current.has(record.trackId)) continue;
      inFlightRef.current.add(record.trackId);

      const title = record.metadata.title?.trim() ?? "";
      const artist = record.metadata.artist?.trim() ?? "";
      const duration = record.metadata.durationMs;
      void (async () => {
        let lines: unknown = null;
        let synced = true;
        let wordLines: unknown = null;
        // A throw means the request never completed (offline, network lost,
        // Convex unreachable), so the track is retryable. A successful request
        // that simply found no lyrics is final and not worth repeating.
        let lineFailed = false;
        let wordFailed = false;
        try {
          const res = await fetchLyrics({
            title: cleanLyricsQuery(title),
            artist: cleanLyricsQuery(artist),
            duration: duration ? duration / 1000 : undefined,
          });
          if (res && Array.isArray(res.lines) && res.lines.length > 0) {
            lines = res.lines;
            synced = res.synced ?? true;
          }
        } catch {
          lineFailed = true;
        }
        if (lyricsSource !== "lrclib") {
          try {
            const res = await fetchWordLyrics({
              title: cleanLyricsQuery(title),
              artist: cleanLyricsQuery(artist),
              duration: duration && duration > 0 ? duration : undefined,
            });
            if (res?.words && res.words.length > 0) {
              wordLines = res.words;
            }
          } catch {
            /* per-line lyrics remain; retried below */
            wordFailed = true;
          }
        }
        // Send only the halves that actually resolved. A failed word lookup
        // must not overwrite word lines another writer already cached, and a
        // failed line lookup must not wipe existing lines.
        const patch: {
          lines?: CachedLine[];
          synced?: boolean;
          wordLines?: CachedWordLine[];
        } = {};
        if (lines !== null) {
          patch.lines = lines as CachedLine[];
          patch.synced = synced;
        }
        if (wordLines !== null) {
          patch.wordLines = wordLines as CachedWordLine[];
        }
        if (patch.lines !== undefined || patch.wordLines !== undefined) {
          await cacheLyrics(record.trackId, patch);
        }
        // Cache what landed, but only mark the track done when every request we
        // attempted actually completed; otherwise leave it out of the set so
        // the next poll (or the online event) tries again.
        if (lineFailed || wordFailed) {
          attemptedRef.current.delete(record.trackId);
        } else {
          attemptedRef.current.add(record.trackId);
        }
      })().finally(() => inFlightRef.current.delete(record.trackId));
    }

    previousIdsRef.current = currentIds;
  }, [records, fetchLyrics, fetchWordLyrics, lyricsSource, onlineTick]);

  return null;
}

// Type-only aliases keep the component decoupled from the cache's exact shapes.
type CachedLine = { t: number; text: string; blank?: boolean };
type CachedWordLine = {
  t: number;
  end: number;
  words: { t: number; d: number; w: string }[];
  text: string;
};
