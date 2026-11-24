import { useCallback, useEffect, useState } from "react";
import { Languages, PenLine, Timer, X } from "lucide-react";
import { usePlayerStore } from "@/store/player";
import type { TrackLyricLine } from "@/components/player/useTrackLyrics";
import {
  formatOverrideText,
  MAX_OVERRIDE_TEXT,
  parseOverrideText,
  useLyricOverrides,
  type LyricOverrideLine,
} from "@/lib/meloLyricsOverride";
import { MeloModal } from "./MeloModal";

/**
 * The reference's three lyric actions, as real surfaces:
 *
 *  - `btn-add-custom-lyrics` → `custom-lyrics-modal` ("Custom lyrics editor"),
 *    which writes a per-track lyric override;
 *  - `btn-sync-lyrics` → `sync-mode-overlay`, tap-to-sync: play the song and
 *    stamp each line as it starts, then save the stamped set;
 *  - `btn-translate-lyrics` → a target-language list. No translation provider
 *    exists on this branch, so every language is listed with the reason
 *    instead of a control that would silently do nothing.
 */

function seconds(clock: number): string {
  const safe = Number.isFinite(clock) && clock > 0 ? clock : 0;
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${rest.toFixed(2).padStart(5, "0")}`;
}

/* ------------------------------------------------------------------ */
/* Custom lyrics editor                                                */
/* ------------------------------------------------------------------ */

export function CustomLyricsDialog({
  open,
  onClose,
  trackId,
  trackTitle,
  seedLines,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  trackId: string | null;
  trackTitle: string;
  /** The lyrics currently on screen, used as the starting text. */
  seedLines: readonly TrackLyricLine[] | null;
  notify: (text: string, tone?: "info" | "success" | "error") => void;
}) {
  const save = useLyricOverrides((s) => s.save);
  const clear = useLyricOverrides((s) => s.clear);
  const override = useLyricOverrides((s) =>
    trackId ? s.byTrack[trackId] : undefined,
  );
  // The dialog is mounted per open, so the seed is the initial value; editors
  // must never re-seed under the user's cursor.
  const [text, setText] = useState(() =>
    override?.text ?? (seedLines ? formatOverrideText(seedLines) : ""),
  );

  const parsed = parseOverrideText(text);

  return (
    <MeloModal
      open={open}
      onClose={onClose}
      wide
      className="melo-lyric-editor"
      title="Custom lyrics editor"
      description={
        trackTitle
          ? `Paste or type the lyrics for “${trackTitle}”. [mm:ss.xx] timings are optional.`
          : "Paste or type lyrics. [mm:ss.xx] timings are optional."
      }
      icon={PenLine}
      footer={
        <>
          {override ? (
            <button
              type="button"
              className="melo-btn ghost"
              onClick={() => {
                if (trackId) clear(trackId);
                setText("");
                notify("Custom lyrics removed", "info");
                onClose();
              }}
            >
              Remove
            </button>
          ) : null}
          <button type="button" className="melo-btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="melo-btn primary"
            disabled={!trackId || parsed.lines.length === 0}
            onClick={() => {
              if (!trackId) return;
              if (!save(trackId, text)) {
                notify("Add at least one lyric line", "error");
                return;
              }
              notify("Custom lyrics saved", "success");
              onClose();
            }}
          >
            Save lyrics
          </button>
        </>
      }
    >
      <textarea
        className="melo-textarea melo-lyric-editor-text"
        value={text}
        maxLength={MAX_OVERRIDE_TEXT}
        spellCheck={false}
        placeholder={"[00:12.40] First line\n[00:17.10] Second line"}
        aria-label="Lyrics text"
        onChange={(event) => setText(event.target.value)}
      />
      <p className="melo-lyric-editor-count">
        {parsed.lines.length} {parsed.lines.length === 1 ? "line" : "lines"}
        {parsed.lines.length > 0
          ? parsed.synced
            ? " · timed"
            : " · not timed yet, so it scrolls as plain text"
          : ""}
      </p>
    </MeloModal>
  );
}

/* ------------------------------------------------------------------ */
/* Tap-to-sync overlay                                                 */
/* ------------------------------------------------------------------ */

export function SyncLyricsOverlay({
  open,
  onClose,
  trackId,
  seedLines,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  trackId: string | null;
  seedLines: readonly TrackLyricLine[] | null;
  notify: (text: string, tone?: "info" | "success" | "error") => void;
}) {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const saveLines = useLyricOverrides((s) => s.saveLines);
  const [stamps, setStamps] = useState<number[]>([]);

  const texts = (seedLines ?? [])
    .filter((line) => !line.blank)
    .map((line) => line.text);

  const stamp = useCallback(() => {
    if (!open) return;
    const index = stamps.length;
    if (index >= texts.length) return;
    setStamps((prev) => [...prev, usePlayerStore.getState().currentTime]);
  }, [open, stamps.length, texts.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.code === "Space" || event.key === " ") {
        const target = event.target as HTMLElement | null;
        if (target && /INPUT|TEXTAREA/.test(target.tagName)) return;
        event.preventDefault();
        stamp();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, onClose, stamp]);

  if (!open) return null;
  const index = stamps.length;
  const done = index >= texts.length;
  const built: LyricOverrideLine[] = texts
    .slice(0, stamps.length)
    .map((text, i) => ({ t: stamps[i] ?? 0, text }));

  return (
    <div
      className="melo-sync-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Sync lyrics"
      id="melo-sync-overlay"
    >
      <div className="melo-sync-head">
        <span className="melo-sync-title">
          <Timer size={16} />
          Sync lyrics
        </span>
        <span className="melo-sync-clock" aria-live="off">
          {seconds(currentTime)}
        </span>
        <button
          type="button"
          className="melo-icon-btn"
          title="Close sync"
          aria-label="Close sync"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </div>

      <div className="melo-sync-stage">
        {texts.length === 0 ? (
          <p className="melo-sync-empty">
            No lyrics to sync yet — add them first with Edit lyrics.
          </p>
        ) : done ? (
          <p className="melo-sync-empty">
            All {texts.length} lines stamped. Save to keep this timing.
          </p>
        ) : (
          <>
            <p className="melo-sync-next">{texts[index]}</p>
            {texts[index + 1] ? (
              <p className="melo-sync-after">{texts[index + 1]}</p>
            ) : null}
          </>
        )}
      </div>

      <div className="melo-sync-controls">
        <button
          type="button"
          className="melo-btn ghost"
          disabled={isPlaying === undefined}
          onClick={() => togglePlay()}
        >
          {isPlaying ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          className="melo-btn primary melo-sync-tap"
          disabled={texts.length === 0 || done}
          onClick={stamp}
        >
          Tap to sync {texts.length > 0 ? `${Math.min(index + 1, texts.length)}/${texts.length}` : ""}
        </button>
        <button
          type="button"
          className="melo-btn ghost"
          disabled={stamps.length === 0}
          onClick={() => setStamps((prev) => prev.slice(0, -1))}
        >
          Undo
        </button>
      </div>

      <div className="melo-sync-list" aria-label="Stamped lines">
        {texts.map((text, i) => (
          <div
            key={`${i}-${text}`}
            className={`melo-sync-row${i < stamps.length ? " done" : ""}${
              i === index ? " current" : ""
            }`}
          >
            <span className="melo-sync-row-time">
              {i < stamps.length ? seconds(stamps[i] ?? 0) : "—"}
            </span>
            <span className="melo-sync-row-text">{text}</span>
          </div>
        ))}
      </div>

      <div className="melo-sync-foot">
        <span>Space stamps the current line · Esc cancels</span>
        <button
          type="button"
          className="melo-btn primary"
          disabled={!trackId || built.length === 0}
          onClick={() => {
            if (!trackId) return;
            if (!saveLines(trackId, built)) {
              notify("Nothing stamped yet", "error");
              return;
            }
            notify("Lyric timing saved", "success");
            onClose();
          }}
        >
          Save timing
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Translate                                                           */
/* ------------------------------------------------------------------ */

const TRANSLATION_LANGUAGES: ReadonlyArray<[string, string]> = [
  ["English", "en"],
  ["Spanish", "es"],
  ["French", "fr"],
  ["German", "de"],
  ["Portuguese", "pt"],
  ["Italian", "it"],
  ["Japanese", "ja"],
  ["Korean", "ko"],
  ["Chinese (Simplified)", "zh"],
  ["Hindi", "hi"],
  ["Arabic", "ar"],
  ["Russian", "ru"],
];

export function TranslateLyricsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title="Translate lyrics"
      description="Melo picks a target language and translates the synced lines. This build has no translation provider connected, so the list is shown for reference."
      icon={Languages}
      footer={
        <button type="button" className="melo-btn primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <ul className="melo-option-list" aria-label="Target language">
        {TRANSLATION_LANGUAGES.map(([label, code]) => (
          <li key={code} className="melo-option is-disabled">
            <span className="melo-option-mark" aria-hidden="true" />
            <span className="melo-option-text">
              <strong>{label}</strong>
              <span>Unavailable — no translation provider is configured.</span>
            </span>
          </li>
        ))}
      </ul>
    </MeloModal>
  );
}
