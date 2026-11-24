import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Heart,
  Keyboard,
  Link2,
  ListMusic,
  Music2,
  Pencil,
  Plus,
  Search,
  UserRound,
} from "lucide-react";
import { MeloModal } from "./MeloModal";
import { EMPTY_COPY, fmt, type Track } from "./meloData";
import type { CatalogIdentity } from "@/hooks/useArtistCatalog";
import {
  LYRICS_SOURCES,
  LYRICS_SOURCE_META,
  type LyricsSource,
} from "@/lib/lyricsSource";
import { copyText } from "@/lib/clipboard";
import { SHORTCUTS } from "@/lib/shortcuts";
import { downloadTargetId } from "@/lib/downloadAuth";
import { providerForTrackId } from "@/lib/downloadProviders";
import {
  defaultDownloadFormat,
  downloadFormatOptions,
  type DownloadFormatId,
} from "@/lib/downloadFormats";

/**
 * Every dialog the redesign needs, as presentation only.
 *
 * The rule these follow: a control in this file either calls a real SYNQ
 * function passed in by the caller, or it is visibly unavailable with the
 * reason on screen. None of them silently do nothing.
 */

export type PlaylistSummary = {
  _id: string;
  name: string;
  trackIds: string[];
};

const PICKER_ART = [
  "linear-gradient(135deg, rgba(203,244,143,0.55), rgba(120,180,255,0.25))",
  "linear-gradient(135deg, rgba(255,170,140,0.5), rgba(220,120,255,0.25))",
  "linear-gradient(135deg, rgba(120,200,255,0.5), rgba(90,255,200,0.22))",
  "linear-gradient(135deg, rgba(255,220,120,0.5), rgba(255,120,160,0.22))",
];

function pickerArt(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return PICKER_ART[hash % PICKER_ART.length];
}

/* ------------------------------------------------------------------ */
/* Add to playlist                                                     */
/* ------------------------------------------------------------------ */

export function AddToPlaylistDialog({
  open,
  onClose,
  track,
  playlists,
  onAdd,
  onCreateNew,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  track: Track | null;
  playlists: PlaylistSummary[] | undefined;
  onAdd: (playlistId: string) => void;
  onCreateNew: () => void;
  busy: boolean;
}) {
  // Remounted by the caller each time it opens, so the filter always starts
  // empty without an effect that copies props into state.
  const [filter, setFilter] = useState("");

  const rows = useMemo(() => {
    const query = filter.trim().toLocaleLowerCase();
    return (playlists ?? []).filter(
      (playlist) =>
        !query || playlist.name.toLocaleLowerCase().includes(query),
    );
  }, [filter, playlists]);

  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title="Add to playlist"
      description={track ? `Choose where "${track.title}" should go.` : undefined}
      icon={ListMusic}
    >
      <div className="melo-dialog-search">
        <Search size={16} />
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Find a playlist"
          aria-label="Find a playlist"
          autoComplete="off"
        />
      </div>

      <div className="melo-picker-list">
        <button
          type="button"
          className="melo-picker-row new"
          onClick={onCreateNew}
          disabled={busy}
        >
          <span className="melo-picker-art">
            <Plus size={17} />
          </span>
          <span className="melo-picker-text">
            <strong>New playlist</strong>
            <span>Start a collection with this song</span>
          </span>
        </button>

        {playlists === undefined ? (
          <p className="melo-dialog-note">Loading your playlists…</p>
        ) : rows.length === 0 ? (
          <p className="melo-dialog-note">
            {playlists.length === 0
              ? `${EMPTY_COPY.pickerEmpty.title}. ${EMPTY_COPY.pickerEmpty.body}`
              : `${EMPTY_COPY.pickerNoMatch.title}. ${EMPTY_COPY.pickerNoMatch.body}`}
          </p>
        ) : (
          rows.map((playlist) => {
            const already = track
              ? playlist.trackIds.includes(track.id)
              : false;
            return (
              <button
                key={playlist._id}
                type="button"
                className="melo-picker-row"
                disabled={already || busy}
                onClick={() => onAdd(playlist._id)}
              >
                <span
                  className="melo-picker-art"
                  style={{ background: pickerArt(playlist._id) }}
                >
                  <Music2 size={16} />
                </span>
                <span className="melo-picker-text">
                  <strong>{playlist.name}</strong>
                  <span>
                    {already
                      ? "Already in this playlist"
                      : `${playlist.trackIds.length} ${
                          playlist.trackIds.length === 1 ? "song" : "songs"
                        }`}
                  </span>
                </span>
                {already ? <Check size={16} /> : null}
              </button>
            );
          })
        )}
      </div>
    </MeloModal>
  );
}

/* ------------------------------------------------------------------ */
/* Create / rename playlist                                            */
/* ------------------------------------------------------------------ */

export function PlaylistNameDialog({
  open,
  mode,
  initialName,
  onClose,
  onSubmit,
  busy,
}: {
  open: boolean;
  mode: "create" | "rename";
  initialName: string;
  onClose: () => void;
  onSubmit: (name: string) => void;
  busy: boolean;
}) {
  const [name, setName] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);

  // Synchronously, so it lands before paint and does not depend on a frame
  // callback that a background tab may never schedule.
  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  const trimmed = name.trim();

  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title={mode === "create" ? "New playlist" : "Rename playlist"}
      description={
        mode === "create"
          ? "Give your playlist a name. You can add songs from any track's menu."
          : "The new name replaces the current one everywhere it appears."
      }
      icon={mode === "create" ? Plus : Pencil}
      footer={
        <>
          <button type="button" className="melo-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="melo-btn primary"
            disabled={!trimmed || busy}
            onClick={() => onSubmit(trimmed)}
          >
            {busy ? "Saving…" : mode === "create" ? "Create" : "Save"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed && !busy) onSubmit(trimmed);
        }}
      >
        <input
          ref={inputRef}
          className="melo-input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Late night drive"
          maxLength={80}
          aria-label="Playlist name"
          autoComplete="off"
        />
      </form>
    </MeloModal>
  );
}

/* ------------------------------------------------------------------ */
/* Confirm                                                             */
/* ------------------------------------------------------------------ */

/** Melo's "Save preset" / "Rename preset" dialog: one 28-character name
 * field and the two pill buttons from its reference modals. */
/**
 * Rename a track.
 *
 * Melo renames the track itself; SYNQ's catalogue is read-only, so this is a
 * local display name. The dialog cannot submit an empty name — the primary
 * button stays disabled — and the store rejects one as a second line of
 * defence, so a failed rename never clears the title you already had.
 */
export function TrackRenameDialog({
  open,
  track,
  initialTitle,
  onClose,
  onSubmit,
}: {
  open: boolean;
  track: Track | null;
  initialTitle: string;
  onClose: () => void;
  onSubmit: (title: string) => void;
}) {
  // Derived draft state: `null` means "show what the track is called now",
  // so reopening for another track never inherits a stale name and opening
  // needs no effect.
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? initialTitle;
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  const trimmed = name.trim();

  return (
    <MeloModal
      open={open}
      onClose={() => {
        setDraft(null);
        onClose();
      }}
      title="Rename track"
      description={
        track
          ? `Choose how "${initialTitle}" appears in your library, the player and the queue.`
          : "Nothing selected."
      }
      icon={Pencil}
      footer={
        <>
          <button type="button" className="melo-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="melo-btn primary"
            disabled={!track || !trimmed}
            onClick={() => trimmed && onSubmit(trimmed)}
          >
            Save
          </button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed) onSubmit(trimmed);
        }}
      >
        <input
          ref={inputRef}
          className="melo-input"
          value={name}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Track title"
          maxLength={160}
          aria-label="Track title"
          autoComplete="off"
        />
      </form>
      <p className="melo-dialog-note">
        {trimmed
          ? "Renames are stored on this device only — the catalogue entry itself is unchanged."
          : "A title cannot be empty. Cancel to keep the current one."}
      </p>
    </MeloModal>
  );
}

export function PresetNameDialog({
  open,
  mode,
  initialName,
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: "save" | "rename";
  initialName: string;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const [name, setName] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  const trimmed = name.trim();
  const saving = mode === "save";

  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title={saving ? "Save preset" : "Rename preset"}
      footer={
        <>
          <button type="button" className="melo-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="melo-btn primary"
            disabled={!trimmed}
            onClick={() => onSubmit(trimmed)}
          >
            {saving ? "Save preset" : "Save"}
          </button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (trimmed) onSubmit(trimmed);
        }}
      >
        <input
          ref={inputRef}
          className="melo-input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={saving ? "Preset name..." : "New preset name..."}
          maxLength={28}
          aria-label={saving ? "Preset name" : "New preset name"}
          autoComplete="off"
        />
      </form>
    </MeloModal>
  );
}

/* ------------------------------------------------------------------ */
/* Confirm                                                             */
/* ------------------------------------------------------------------ */

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel = "Cancel",
  danger,
  busy,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title={title}
      description={body}
      icon={danger ? AlertTriangle : undefined}
      footer={
        <>
          <button type="button" className="melo-btn" onClick={onClose}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`melo-btn${danger ? " danger" : " primary"}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? "Working…" : confirmLabel}
          </button>
        </>
      }
    />
  );
}

/* ------------------------------------------------------------------ */
/* Share                                                               */
/* ------------------------------------------------------------------ */

export function ShareDialog({
  open,
  onClose,
  track,
  url,
}: {
  open: boolean;
  onClose: () => void;
  track: Track | null;
  url: string;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title="Share track"
      description={
        track
          ? `Anyone with the link opens "${track.title}" and can play it.`
          : undefined
      }
      icon={Link2}
      footer={
        <>
          <button type="button" className="melo-btn" onClick={onClose}>
            Done
          </button>
          <button
            type="button"
            className="melo-btn primary"
            onClick={() =>
              void copyText(url).then((ok) => setCopied(ok))
            }
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </>
      }
    >
      <div className="melo-share">
        <span className="melo-share-art">
          {track?.coverUrl ? (
            <img src={track.coverUrl} alt="" />
          ) : (
            <Music2 size={20} />
          )}
        </span>
        <div className="melo-share-meta">
          <strong>{track?.title ?? "No track"}</strong>
          <span>{track?.artistName ?? ""}</span>
        </div>
      </div>
      <input
        className="melo-input mono"
        value={url}
        readOnly
        aria-label="Share link"
        onFocus={(event) => event.currentTarget.select()}
      />
    </MeloModal>
  );
}

/* ------------------------------------------------------------------ */
/* Download                                                            */
/* ------------------------------------------------------------------ */

export function DownloadDialog({
  open,
  onClose,
  track,
  status,
  busy,
  onDownload,
}: {
  open: boolean;
  onClose: () => void;
  track: Track | null;
  status?: string;
  busy: boolean;
  onDownload: () => void;
}) {
  const targetId = track ? downloadTargetId(track.id, track.jamendoId) : null;
  const providerId = targetId ? providerForTrackId(targetId)?.id : null;
  const options = useMemo(() => downloadFormatOptions(providerId), [providerId]);
  // Derived: the default is whatever the backend can actually produce, and a
  // click only has to record a deviation from it.
  const [chosenFormat, setChosenFormat] = useState<DownloadFormatId | null>(null);
  const formatId = chosenFormat ?? defaultDownloadFormat(providerId);

  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title="Download track"
      description={
        track
          ? `Save "${track.title}" for offline listening.`
          : "Nothing is playing."
      }
      icon={Download}
      footer={
        <>
          <button type="button" className="melo-btn" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="melo-btn primary"
            disabled={!track || busy}
            onClick={onDownload}
          >
            <Download size={15} />
            {busy ? "Starting…" : "Download"}
          </button>
        </>
      }
    >
      <dl className="melo-facts">
        <div>
          <dt>Track</dt>
          <dd>{track?.title ?? "No track playing"}</dd>
        </div>
        <div>
          <dt>Artist</dt>
          <dd>{track?.artistName ?? "—"}</dd>
        </div>
        <div>
          <dt>Length</dt>
          <dd>{fmt(track?.duration)}</dd>
        </div>
      </dl>

      <div
        className="melo-format-list"
        role="radiogroup"
        aria-label="Download format"
      >
        {options.map((option) => {
          const selected = option.id === formatId;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!option.available}
              data-selected={selected ? "on" : undefined}
              onClick={() => {
                if (option.available) setChosenFormat(option.id);
              }}
              className="melo-format-option"
            >
              <span className="melo-format-dot" aria-hidden="true" />
              <span className="melo-format-copy">
                <strong>
                  {option.label}
                  {option.available ? null : (
                    <em className="melo-format-unavailable">Unavailable</em>
                  )}
                </strong>
                <span>{option.detail}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="melo-dialog-note">
        The chosen format applies to this download. SYNQ never re-encodes a
        file it was not given permission to alter.
      </p>
      <p className="melo-dialog-note">
        Downloads are saved by the app, not the browser. Only tracks SYNQ is
        licensed to distribute can be saved. Everything else answers with the
        reason instead of a broken file.
      </p>
      {status ? <p className="melo-dialog-status">{status}</p> : null}
    </MeloModal>
  );
}

/* ------------------------------------------------------------------ */
/* Artist bio                                                          */
/* ------------------------------------------------------------------ */

export function ArtistBioDialog({
  open,
  onClose,
  identity,
}: {
  open: boolean;
  onClose: () => void;
  identity: CatalogIdentity | null | undefined;
}) {
  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title="About the artist"
      footer={
        <button type="button" className="melo-btn primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="melo-bio">
        <span className="melo-bio-art">
          {identity?.thumbnail ? (
            <img src={identity.thumbnail} alt="" />
          ) : (
            <UserRound size={26} />
          )}
        </span>
        <div>
          <strong>{identity?.name ?? "Unknown artist"}</strong>
          <span>
            {identity
              ? identity.exact
                ? "Artist"
                : "Closest match"
              : "Reading the catalogue…"}
          </span>
        </div>
      </div>
      {identity?.description ? (
        <p className="melo-bio-text">{identity.description}</p>
      ) : (
        <p className="melo-dialog-note">
          This artist has no biography in the catalogue.
        </p>
      )}
      {identity?.audience ? (
        <p className="melo-dialog-note">{identity.audience} listeners</p>
      ) : null}
      <div className="melo-unsupported">
        <Heart size={15} />
        <span>
          Following an artist isn&apos;t part of SYNQ yet. This is a label, not
          a button that pretends to work.
        </span>
      </div>
    </MeloModal>
  );
}

/* ------------------------------------------------------------------ */
/* Lyrics source                                                       */
/* ------------------------------------------------------------------ */

export function LyricsSourceDialog({
  open,
  onClose,
  value,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  value: LyricsSource;
  onChange: (source: LyricsSource) => void;
}) {
  return (
    <MeloModal
      open={open}
      onClose={onClose}
      title="Lyrics source"
      description="Where line and word timings come from."
      footer={
        <button type="button" className="melo-btn primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <div className="melo-option-list" role="radiogroup" aria-label="Lyrics source">
        {LYRICS_SOURCES.map((source) => (
          <button
            key={source}
            type="button"
            role="radio"
            aria-checked={value === source}
            className={`melo-option${value === source ? " on" : ""}`}
            onClick={() => onChange(source)}
          >
            <span className="melo-option-mark" aria-hidden="true" />
            <span className="melo-option-text">
              <strong>{LYRICS_SOURCE_META[source].label}</strong>
              <span>{LYRICS_SOURCE_META[source].description}</span>
            </span>
          </button>
        ))}
      </div>
    </MeloModal>
  );
}

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts                                                  */
/* ------------------------------------------------------------------ */

export function ShortcutsDialog({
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
      title="Keyboard shortcuts"
      description="Available when you aren't typing in a field."
      icon={Keyboard}
      footer={
        <button type="button" className="melo-btn primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <ul className="melo-shortcuts">
        {SHORTCUTS.map((shortcut) => (
          <li key={shortcut.label}>
            <span>{shortcut.label}</span>
            <span className="melo-keys">
              {shortcut.keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </MeloModal>
  );
}
