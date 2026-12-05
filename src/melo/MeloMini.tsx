import { useEffect, useRef, type CSSProperties } from "react";
import {
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { usePlayerStore } from "@/store/player";
import type { TrackLyricLine } from "@/components/player/useTrackLyrics";
import { Artwork } from "./MeloDetail";
import type { Track } from "./meloData";

/**
 * Melo's compact mini player.
 *
 * Melo renders this as a 380×160 compact window (`toggle-mini-window` resizes
 * the BrowserWindow to exactly that; mini lyrics grow it to 360 tall). In a
 * browser we cannot resize the OS window, so the same window is rendered as a
 * floating 380px card over the shell with the reference's own dimensions,
 * titlebar height (28px), artwork sizes (24vmin), transport sizes (32/40px)
 * and scrubber (18px tall) reproduced at that size.
 *
 * Every control is a real one: the transport, seek and volume drive SYNQ's
 * player store, and the lyrics strip reads SYNQ's real synced lyrics. Melo's
 * mini player hides shuffle, repeat, favourite and queue, so those stay out.
 */

export function CompactMiniIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <rect x="11" y="11" width="8" height="8" rx="1" />
    </svg>
  );
}

export type MeloMiniLyrics = {
  lines: TrackLyricLine[] | null;
  /** False when SYNQ only has estimates spread over the track. */
  synced: boolean;
  loading: boolean;
  /** The line being sung now, or -1. */
  activeIndex: number;
};

export function MeloMiniPlayer({
  track,
  lyrics,
  lyricsOn,
  starting,
  onToggleLyrics,
  onExpand,
  onClose,
}: {
  track: Track | null;
  lyrics: MeloMiniLyrics;
  lyricsOn: boolean;
  /** A deck-owned track is still resolving its stream. */
  starting: boolean;
  onToggleLyrics: () => void;
  onExpand: () => void;
  onClose: () => void;
}) {
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const next = usePlayerStore((s) => s.next);
  const prev = usePlayerStore((s) => s.prev);
  const seek = usePlayerStore((s) => s.seek);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);

  const lyricsRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  // Where the last press started. A press that moved is a drag (text
  // selection or scrolling the lyric list), not a request to expand.
  const pressRef = useRef<{ x: number; y: number } | null>(null);

  // Melo centres the active mini lyric line on every change:
  // `targetY = activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2`.
  useEffect(() => {
    if (!lyricsOn) return;
    const list = lyricsRef.current;
    const line = activeLineRef.current;
    if (!list || !line) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = Math.max(
      0,
      line.offsetTop - list.clientHeight / 2 + line.clientHeight / 2,
    );
    list.scrollTo({ top: target, behavior: reduced ? "auto" : "smooth" });
  }, [lyricsOn, lyrics.activeIndex, track?.id]);

  const hasTimedLyrics =
    lyrics.synced && lyrics.lines !== null && lyrics.lines.length > 0;
  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <section
      className="melo-mini"
      role="region"
      aria-label="Mini player"
      data-lyrics={lyricsOn ? "on" : undefined}
      onPointerDown={(e) => {
        pressRef.current = { x: e.clientX, y: e.clientY };
      }}
      onClick={(e) => {
        const press = pressRef.current;
        pressRef.current = null;
        if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) {
          return;
        }
        // Controls keep their own job; everything else is the card's empty
        // space and opens the maximized player.
        const target = e.target as Element | null;
        if (target?.closest("button, input, a, select, textarea")) return;
        onExpand();
      }}
      onKeyDown={(e) => {
        // The card floats over the shell, so Escape dismisses it the way the
        // shell's own overlays dismiss — but only while focus is inside it.
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="melo-mini-titlebar">
        <div className="melo-titlebar-logo">
          <span className="dot" />
          melo
        </div>
        <div className="melo-titlebar-actions">
          <button
            type="button"
            className={`melo-window-btn${lyricsOn ? " active" : ""}`}
            title="Lyrics"
            aria-label="Lyrics"
            aria-pressed={lyricsOn}
            onClick={onToggleLyrics}
          >
            <Music2 size={14} />
          </button>
          <button
            type="button"
            className="melo-window-btn"
            title="Compact mini player"
            aria-label="Compact mini player"
            aria-pressed
            onClick={onExpand}
          >
            <CompactMiniIcon />
          </button>
          <button
            type="button"
            className="melo-window-btn"
            title="Minimize"
            aria-label="Minimize"
            disabled
          >
            <svg
              width={14}
              height={14}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
          <button
            type="button"
            className="melo-window-btn"
            title="Maximize"
            aria-label="Maximize"
            onClick={onExpand}
          >
            <svg
              width={14}
              height={14}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <rect x="4" y="4" width="16" height="16" rx="2" />
            </svg>
          </button>
          <button
            type="button"
            className="melo-window-btn close"
            title="Close"
            aria-label="Close mini player"
            onClick={onClose}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="melo-mini-body">
        <div className="melo-mini-main">
          {track ? (
            <Artwork
              url={track.coverUrl}
              className="melo-mini-art"
              size={18}
            />
          ) : (
            <div className="melo-mini-art">
              <Music2 size={18} />
            </div>
          )}

          <div className="melo-mini-meta">
            <strong>{track?.title ?? "No track playing"}</strong>
            <span>
              {track
                ? starting
                  ? "Starting…"
                  : [track.artistName, track.albumName]
                      .filter(Boolean)
                      .join(" · ")
                : "Select a track to listen"}
            </span>
          </div>

          <div className="melo-mini-transport">
            <button
              type="button"
              className="melo-mini-control"
              title="Previous"
              aria-label="Previous"
              disabled={!track}
              onClick={prev}
            >
              <SkipBack size={14} />
            </button>
            <button
              type="button"
              className="melo-mini-play"
              title="Play or pause"
              aria-label={
                starting ? "Starting track" : isPlaying ? "Pause" : "Play"
              }
              aria-busy={starting}
              disabled={!track}
              onClick={togglePlay}
            >
              {starting ? (
                <span className="melo-spinner" aria-hidden="true" />
              ) : isPlaying ? (
                <Pause size={16} />
              ) : (
                <Play size={16} />
              )}
            </button>
            <button
              type="button"
              className="melo-mini-control"
              title="Next"
              aria-label="Next"
              disabled={!track}
              onClick={next}
            >
              <SkipForward size={14} />
            </button>
          </div>
        </div>

        <div className="melo-mini-bottom">
          <div className="melo-mini-scrub">
            <input
              type="range"
              className="melo-range melo-mini-range"
              min={0}
              max={Math.max(duration, 0.01)}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              aria-label="Seek"
              disabled={!track}
              style={
                { "--melo-mini-progress": `${progress}%` } as CSSProperties
              }
              onChange={(e) => seek(Number(e.target.value))}
            />
          </div>

          <div className="melo-mini-volume">
            <button
              type="button"
              className="melo-mini-volume-btn"
              title="Mute or unmute"
              aria-label={muted ? "Unmute" : "Mute"}
              onClick={toggleMute}
            >
              {muted || volume === 0 ? (
                <VolumeX size={14} />
              ) : (
                <Volume2 size={14} />
              )}
            </button>
            <input
              type="range"
              className="melo-mini-volume-range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              aria-label="Volume"
              style={
                { "--melo-mini-volume": `${volume * 100}%` } as CSSProperties
              }
              onChange={(e) => {
                const next = Number(e.target.value);
                setVolume(next);
                if (muted && next > 0) toggleMute();
              }}
            />
          </div>
        </div>

        {lyricsOn ? (
          <div
            className="melo-mini-lyrics"
            ref={lyricsRef}
            aria-label="Lyrics"
          >
            {!track ? (
              <p className="melo-mini-lyrics-empty">No lyrics</p>
            ) : lyrics.loading ? (
              <p className="melo-mini-lyrics-empty">Loading lyrics…</p>
            ) : lyrics.lines && lyrics.lines.length > 0 ? (
              <>
                {!lyrics.synced ? (
                  <p className="melo-mini-lyrics-note">No synced lyrics</p>
                ) : null}
                {lyrics.lines.map((line, index) =>
                  line.blank ? (
                    <span
                      key={`gap-${index}`}
                      className="melo-mini-lyric-gap"
                      aria-hidden="true"
                    >
                      <i />
                      <i />
                      <i />
                    </span>
                  ) : hasTimedLyrics ? (
                    <button
                      key={`${index}-${line.t}`}
                      type="button"
                      ref={index === lyrics.activeIndex ? activeLineRef : null}
                      className={`melo-mini-lyric${
                        index === lyrics.activeIndex ? " active" : ""
                      }`}
                      aria-current={
                        index === lyrics.activeIndex ? "true" : undefined
                      }
                      onClick={() => seek(line.t)}
                    >
                      {line.text}
                    </button>
                  ) : (
                    <span key={`${index}-${line.t}`} className="melo-mini-lyric">
                      {line.text}
                    </span>
                  ),
                )}
              </>
            ) : (
              <p className="melo-mini-lyrics-empty">No lyrics</p>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
