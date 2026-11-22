import { useEffect, useRef } from "react";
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

  // Track ids we have already attempted to cache, so a 2s poll does not
  // re-issue the same fetches forever.
  const attemptedRef = useRef<Set<string>>(new Set());
  const previousIdsRef = useRef<Set<string>>(new Set());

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
      attemptedRef.current.add(record.trackId);

      const title = record.metadata.title?.trim() ?? "";
      const artist = record.metadata.artist?.trim() ?? "";
      const duration = record.metadata.durationMs;
      void (async () => {
        let lines: unknown = null;
        let synced = true;
        let wordLines: unknown = null;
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
          /* offline at cache time: nothing to store */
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
            /* per-line lyrics remain */
          }
        }
        await cacheLyrics(record.trackId, {
          lines: lines as CachedLine[] | null,
          synced,
          wordLines: wordLines as CachedWordLine[] | null,
        });
      })();
    }

    previousIdsRef.current = currentIds;
  }, [records, fetchLyrics, fetchWordLyrics, lyricsSource]);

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
