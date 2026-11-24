import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Music2, Sparkles, X } from "lucide-react";
import { usePlayerStore } from "@/store/player";
import type { TrackLyricLine } from "@/components/player/useTrackLyrics";
import type { WordLyricLine } from "@/lib/yrcParse";
import { wordFill } from "@/lib/yrcParse";
import { gradientStops, lyricTransitionMs, useLyricSync } from "@/lib/lyricSync";
import { VisualizerCanvas } from "@/components/player/VisualizerCanvas";
import { useMeloTvKaraoke } from "@/lib/meloTvKaraoke";
import { Artwork } from "./MeloDetail";
import type { Track } from "./meloData";
import "./meloTv.css";

/**
 * Melo's TV karaoke surface — the reference's `#tvk-panel`, opened from the
 * right panel's `btn-tv-karaoke` ("Fullscreen karaoke").
 *
 * What the reference confirms: it is a transient full-bleed panel driven by the
 * playing track, with an ambient glow backdrop, a visualizer in full karaoke
 * mode, shaped covers, word-karaoke lyrics, and three of its own settings
 * (visualizer, visualizer-behind-lyrics, visualizer opacity) plus its own
 * `melo_tvk*` storage. What it does NOT confirm — the exact internal layout,
 * whether it has transport buttons, how long its chrome takes to hide — is
 * implemented as the closest honest match and called out in the notes below:
 *
 *  - layout: cover + title/artist + progress on one side, the lyric column on
 *    the other, at TV type sizes. Ultrawide keeps the same two columns with a
 *    wider gutter, so nothing stretches or clips;
 *  - chrome auto-hides after 2.8s of no pointer/keyboard input while a track is
 *    playing, and comes back on the first movement. It never hides with an
 *    empty stage, so the exit control is always reachable;
 *  - Escape exits. It carries no transport of its own (the reference's panel is
 *    a display), but a lyric line is a seek target exactly as it is in the
 *    panel, and the progress readout is live.
 */

export type MeloTvLyrics = {
  lines: TrackLyricLine[] | null;
  wordLines: WordLyricLine[] | null;
  synced: boolean;
  loading: boolean;
  activeIndex: number;
  time: number;
};

function formatClock(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const minutes = Math.floor(safe / 60);
  return `${minutes}:${String(safe % 60).padStart(2, "0")}`;
}

export function MeloTvKaraoke({
  track,
  title,
  lyrics,
  mode,
  onExit,
}: {
  track: Track | null;
  /** The rename-aware display title. */
  title: string;
  lyrics: MeloTvLyrics;
  mode: "word" | "line";
  onExit: () => void;
}) {
  const prefs = useMeloTvKaraoke((s) => s.prefs);
  const nudgeScale = useMeloTvKaraoke((s) => s.nudgeScale);
  const setPrefs = useMeloTvKaraoke((s) => s.setPrefs);
  const tuning = useLyricSync((s) => s.tuning);
  const tightness = tuning.tightness;
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const seek = usePlayerStore((s) => s.seek);

  const scrollRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  // Chrome state is "has the idle timer fired", not "is the chrome visible":
  // visibility is derived below, so a track that stops while the chrome is
  // hidden brings it straight back without a setState in an effect.
  const [chromeIdle, setChromeIdle] = useState(false);
  const idleTimer = useRef<number | null>(null);

  const wordLines = lyrics.wordLines;
  const showWords =
    mode === "word" && wordLines !== null && wordLines.length > 0;
  const rows: Array<TrackLyricLine | WordLyricLine> = showWords
    ? wordLines ?? []
    : lyrics.lines ?? [];
  const hasLyrics = rows.length > 0;

  const progress =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  /** The idle timer only ever runs while a track is actually playing. */
  const armIdle = useCallback(() => {
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    if (!track || !isPlaying) return;
    idleTimer.current = window.setTimeout(() => {
      // Never hide the exit control out from under a keyboard user.
      const focused = document.activeElement;
      if (focused && scrollRef.current?.contains(focused)) return;
      setChromeIdle(true);
    }, 2800);
  }, [track, isPlaying]);

  useEffect(() => {
    armIdle();
    return () => {
      if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    };
  }, [armIdle]);

  // Any pointer or key activity brings the chrome back and restarts the timer.
  useEffect(() => {
    const wake = () => {
      setChromeIdle(false);
      armIdle();
    };
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    window.addEventListener("focusin", wake);
    return () => {
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      window.removeEventListener("focusin", wake);
    };
  }, [armIdle]);

  const chromeHidden = chromeIdle && Boolean(track) && isPlaying;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onExit();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onExit]);

  // The active lyric line is centred, the same way the panel and the mini
  // player follow the song.
  useEffect(() => {
    const list = scrollRef.current;
    const line = activeLineRef.current;
    if (!list || !line) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const target = Math.max(
      0,
      line.offsetTop - list.clientHeight / 2 + line.clientHeight / 2,
    );
    list.scrollTo({ top: target, behavior: reduced ? "auto" : "smooth" });
  }, [lyrics.activeIndex, showWords, track?.id]);

  const visualizerOpacity = useMemo(() => {
    if (!prefs.visualizer) return 0;
    // "Visualizer behind lyrics" off means it only shows when there is nothing
    // to read — otherwise the lyrics own the glass.
    if (!prefs.visualizerLyrics && hasLyrics) return 0;
    return prefs.visualizerOpacity;
  }, [prefs.visualizer, prefs.visualizerLyrics, prefs.visualizerOpacity, hasLyrics]);

  return (
    <section
      className="melo-tvk"
      role="region"
      aria-label="TV karaoke"
      id="tvk-panel"
      data-chrome={chromeHidden ? "hidden" : "shown"}
      data-playing={isPlaying ? "on" : undefined}
      style={
        {
          "--m-lyric-dur": `${lyricTransitionMs(tuning.speed)}ms`,
          "--melo-tvk-scale": prefs.scale,
          "--melo-tvk-vis-opacity": visualizerOpacity,
        } as CSSProperties
      }
    >
      <div
        className="melo-tvk-glow"
        aria-hidden="true"
        style={
          track?.coverUrl
            ? { backgroundImage: `url("${track.coverUrl}")` }
            : undefined
        }
      />
      <div className="melo-tvk-vignette" aria-hidden="true" />

      {prefs.visualizer ? (
        <VisualizerCanvas
          className="melo-tvk-visualizer"
          active={isPlaying && visualizerOpacity > 0}
        />
      ) : null}

      <header className="melo-tvk-chrome melo-tvk-head">
        <div className="melo-tvk-brand">
          <span className="dot" />
          <span>TV karaoke</span>
        </div>
        <div className="melo-tvk-controls">
          <button
            type="button"
            className={`melo-tvk-btn${prefs.visualizer ? " on" : ""}`}
            aria-pressed={prefs.visualizer}
            title={prefs.visualizer ? "Visualizer: on" : "Visualizer: off"}
            onClick={() => setPrefs({ visualizer: !prefs.visualizer })}
          >
            <Sparkles size={16} />
            <span>Visualizer</span>
          </button>
          <div className="melo-tvk-scale" role="group" aria-label="Lyric size">
            <button
              type="button"
              aria-label="Smaller lyrics"
              title="Smaller lyrics"
              disabled={prefs.scale <= 0.75}
              onClick={() => nudgeScale(-1)}
            >
              A−
            </button>
            <output aria-live="polite">{Math.round(prefs.scale * 100)}%</output>
            <button
              type="button"
              aria-label="Larger lyrics"
              title="Larger lyrics"
              disabled={prefs.scale >= 1.75}
              onClick={() => nudgeScale(1)}
            >
              A+
            </button>
          </div>
          <button
            type="button"
            className="melo-tvk-btn exit"
            title="Exit TV karaoke (Esc)"
            aria-label="Exit TV karaoke"
            onClick={onExit}
          >
            <X size={16} />
            <span>Exit</span>
          </button>
        </div>
      </header>

      {track ? (
        <div className="melo-tvk-body">
          <div className="melo-tvk-track">
            <Artwork url={track.coverUrl} className="melo-tvk-art" size={64} />
            <div className="melo-tvk-meta">
              <h2>{title}</h2>
              <p>{track.artistName}</p>
            </div>
            <div
              className="melo-tvk-progress"
              role="progressbar"
              aria-label="Playback progress"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration) || 0}
              aria-valuenow={Math.round(Math.min(currentTime, duration || 0))}
            >
              <div className="melo-tvk-progress-track">
                <div
                  className="melo-tvk-progress-fill"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <div className="melo-tvk-times">
                <span>{formatClock(currentTime)}</span>
                <span>{formatClock(duration)}</span>
              </div>
            </div>
          </div>

          <div className="melo-tvk-lyrics" ref={scrollRef} aria-label="Lyrics">
            {lyrics.loading ? (
              <p className="melo-tvk-note">Loading lyrics…</p>
            ) : hasLyrics ? (
              <>
                {!showWords && !lyrics.synced ? (
                  <p className="melo-tvk-note">No synced lyrics</p>
                ) : null}
                {rows.map((line, index) => {
                  const active = index === lyrics.activeIndex;
                  if ("blank" in line && line.blank) {
                    return (
                      <span
                        key={`gap-${index}`}
                        className="melo-tvk-line blank"
                        aria-hidden="true"
                      >
                        <i />
                        <i />
                        <i />
                      </span>
                    );
                  }
                  return (
                    <button
                      key={`${index}-${line.t}`}
                      type="button"
                      ref={active ? activeLineRef : null}
                      className={`melo-tvk-line${active ? " active" : ""}`}
                      aria-current={active ? "true" : undefined}
                      onClick={() => seek(line.t)}
                    >
                      <span style={{ whiteSpace: "pre-wrap" }}>
                        {showWords && "words" in line
                          ? line.words.map((word, w) => {
                              const fill = wordFill(word, lyrics.time);
                              const sung = fill >= 1;
                              const wipe = gradientStops(fill, tightness);
                              return (
                                <span
                                  key={`${word.t0}-${w}`}
                                  style={
                                    sung
                                      ? { color: "rgb(var(--m-accent))" }
                                      : fill > 0
                                        ? {
                                            backgroundImage: `linear-gradient(90deg, rgb(var(--m-accent)) 0 ${wipe.from}%, currentColor ${wipe.to}% 100%)`,
                                            WebkitBackgroundClip: "text",
                                            backgroundClip: "text",
                                            color: "transparent",
                                          }
                                        : undefined
                                  }
                                >
                                  {word.text}
                                </span>
                              );
                            })
                          : line.text}
                      </span>
                    </button>
                  );
                })}
              </>
            ) : (
              <p className="melo-tvk-note">No lyrics for this track yet.</p>
            )}
          </div>
        </div>
      ) : (
        <div className="melo-tvk-idle">
          <div className="melo-tvk-idle-art">
            <Music2 size={72} />
          </div>
          <h2>Nothing playing</h2>
          <p>Pick a track and the karaoke view will follow it.</p>
        </div>
      )}

      <footer className="melo-tvk-chrome melo-tvk-foot">
        <span>Click a line to seek</span>
        <span className="sep" aria-hidden="true">
          ·
        </span>
        <span>Esc to exit</span>
      </footer>
    </section>
  );
}
