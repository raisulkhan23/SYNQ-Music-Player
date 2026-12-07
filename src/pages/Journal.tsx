import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { NotebookPen, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PageHeader, primaryActionClass } from "@/components/shell/PageHeader";
import { usePlayerStore } from "@/store/player";
import { SOUNDCLOUD_RESOLVE_MARKER, type Playable } from "@/lib/playable";
import { formatTime } from "@/lib/format";

/**
 * Track journal.
 *
 * A note is written against the track that is playing and the exact second it
 * was playing at, so "this drop" or "the line I keep mishearing" stays attached
 * to the moment it refers to. Notes are private to the listener.
 */
type Note = {
  _id: Id<"trackNotes">;
  trackId: string;
  title: string;
  artistName: string;
  coverUrl: string | null;
  youtubeId: string | null;
  atSeconds: number;
  body: string;
  createdAt: number;
};

function playableFromNote(note: Note): Playable | null {
  if (note.trackId.startsWith("sc:")) {
    return {
      id: note.trackId,
      title: note.title,
      artistName: note.artistName,
      albumName: "",
      coverUrl: note.coverUrl ?? "",
      audioUrl: SOUNDCLOUD_RESOLVE_MARKER,
      duration: 0,
      source: "soundcloud",
      soundcloudId: note.trackId.slice(3),
    };
  }
  if (note.youtubeId) {
    return {
      id: note.trackId,
      title: note.title,
      artistName: note.artistName,
      albumName: "",
      coverUrl: note.coverUrl ?? "",
      audioUrl: "",
      duration: 0,
      source: "youtube",
      youtubeId: note.youtubeId,
    };
  }
  return null;
}

export default function Journal() {
  const notes = useQuery(api.journal.mine) as Note[] | undefined;
  const add = useMutation(api.journal.add);
  const remove = useMutation(api.journal.remove);

  const current = usePlayerStore((s) => s.current);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const seek = usePlayerStore((s) => s.seek);

  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function addNote() {
    if (!current) {
      toast.error("Play something first");
      return;
    }
    if (!body.trim()) return;
    setBusy(true);
    try {
      await add({
        trackId: current.id,
        title: current.title,
        artistName: current.artistName,
        ...(current.coverUrl ? { coverUrl: current.coverUrl } : {}),
        ...(current.youtubeId ? { youtubeId: current.youtubeId } : {}),
        atSeconds: Math.floor(currentTime),
        body,
      });
      setBody("");
      toast.success(`Noted at ${formatTime(Math.floor(currentTime))}`);
    } catch {
      toast.error("Couldn't save that note");
    } finally {
      setBusy(false);
    }
  }

  function openNote(note: Note) {
    const playable = playableFromNote(note);
    if (!playable) {
      toast.error("This note has no playable source");
      return;
    }
    const state = usePlayerStore.getState();
    if (state.current?.id === note.trackId) {
      seek(note.atSeconds);
      return;
    }
    playTrack(playable, [playable]);
    // The deck needs a moment before a seek is honoured; the guard keeps a
    // late timer from seeking whatever track replaced this one.
    window.setTimeout(() => {
      if (usePlayerStore.getState().current?.id === note.trackId) {
        seek(note.atSeconds);
      }
    }, 700);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Journal"
        description="Notes pinned to a track and a second. Private to your account."
      />

      <section className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <NotebookPen className="size-4 text-[rgb(var(--area))]" />
          {current ? (
            <p className="min-w-0 flex-1 truncate">
              <span className="font-medium">{current.title}</span>
              <span className="text-muted-foreground">
                {" "}
                at {formatTime(Math.floor(currentTime))}
              </span>
            </p>
          ) : (
            <p className="text-muted-foreground">
              Play a song to write against it.
            </p>
          )}
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={500}
            rows={2}
            placeholder="This drop. The line I keep mishearing. The bass at 1:40."
            className="min-h-11 flex-1 resize-none rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus:border-[rgb(var(--area)_/_0.5)]"
          />
          <button
            type="button"
            onClick={() => void addNote()}
            disabled={busy || !current || !body.trim()}
            className={primaryActionClass}
          >
            Save note
          </button>
        </div>
      </section>

      {notes === undefined ? (
        <div className="h-32 animate-pulse rounded-2xl bg-white/[0.05]" />
      ) : notes.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.07] p-10 text-center">
          <p className="font-display text-lg font-semibold">Nothing noted yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Write your first note while something is playing.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {notes.map((note) => (
            <li
              key={note._id}
              className="flex items-start gap-3 rounded-2xl border border-white/[0.07] p-3"
            >
              {note.coverUrl ? (
                <img
                  src={note.coverUrl}
                  alt=""
                  loading="lazy"
                  className="size-11 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                />
              ) : (
                <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] ring-1 ring-white/10">
                  <NotebookPen className="size-4 text-muted-foreground" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{note.body}</p>
                <button
                  type="button"
                  onClick={() => openNote(note)}
                  className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Play className="size-3 fill-current" />
                  {note.title}
                  <span className="tabular-nums">
                    · {formatTime(note.atSeconds)}
                  </span>
                </button>
              </div>
              <button
                type="button"
                aria-label="Delete note"
                onClick={() => void remove({ noteId: note._id })}
                className="shrink-0 rounded p-1.5 text-muted-foreground/60 transition-colors hover:text-rose-400"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
