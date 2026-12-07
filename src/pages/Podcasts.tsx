import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { ChevronDown, Loader2, Mic, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PageHeader, primaryActionClass } from "@/components/shell/PageHeader";
import { usePlayerStore } from "@/store/player";
import { toPlayablePodcast } from "@/lib/playable";
import { formatTime } from "@/lib/format";

/**
 * Podcasts.
 *
 * A show is an RSS feed, parsed once on add and stored with its episodes, so
 * this page keeps working when the publisher's server does not. Episodes play
 * on the same audio deck as everything else, which means speed, sleep timer
 * and resume position apply without a second player.
 */
type Episode = {
  id: string;
  title: string;
  audioUrl: string;
  duration: number;
  publishedAt?: number;
  image?: string;
};

type Show = {
  _id: Id<"podcastShows">;
  feedUrl: string;
  title: string;
  description?: string;
  image?: string;
  episodes: Episode[];
};

function episodeDate(ms?: number): string {
  if (!ms) return "";
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

export default function Podcasts() {
  const shows = useQuery(api.podcasts.myShows) as Show[] | undefined;
  const fetchFeed = useAction(api.podcastFeed.fetchFeed);
  const saveShow = useMutation(api.podcasts.saveShow);
  const removeShow = useMutation(api.podcasts.removeShow);
  const playTrack = usePlayerStore((s) => s.playTrack);

  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  async function addShow() {
    const trimmed = url.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      const feed = await fetchFeed({ url: trimmed });
      await saveShow({
        feedUrl: feed.feedUrl,
        title: feed.title,
        ...(feed.description ? { description: feed.description } : {}),
        ...(feed.image ? { image: feed.image } : {}),
        episodes: feed.episodes,
      });
      setUrl("");
      toast.success(`Following "${feed.title}"`);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't add that feed",
      );
    } finally {
      setBusy(false);
    }
  }

  function playEpisode(show: Show, episode: Episode) {
    playTrack(
      toPlayablePodcast({
        id: episode.id,
        title: episode.title,
        audioUrl: episode.audioUrl,
        duration: episode.duration,
        ...(episode.image ? { image: episode.image } : {}),
        showTitle: show.title,
      }),
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Podcasts"
        description="Follow any RSS feed. Episodes play on the same deck, so speed and resume work."
      />

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && void addShow()}
          placeholder="https://example.com/feed.xml"
          className="min-w-0 flex-1 rounded-full border border-white/[0.08] bg-white/[0.04] px-4 py-2 text-sm outline-none placeholder:text-muted-foreground/60 focus:border-[rgb(var(--area)_/_0.5)]"
        />
        <button
          type="button"
          onClick={() => void addShow()}
          disabled={busy || !url.trim()}
          className={primaryActionClass}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Plus className="size-4" />
          )}
          Add feed
        </button>
      </div>

      {shows === undefined ? (
        <div className="h-32 animate-pulse rounded-2xl bg-white/[0.05]" />
      ) : shows.length === 0 ? (
        <div className="rounded-2xl border border-white/[0.07] p-10 text-center">
          <Mic className="mx-auto size-8 text-muted-foreground/50" />
          <p className="mt-3 font-display text-lg font-semibold">
            No podcasts yet
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Paste a feed address above to follow a show.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {shows.map((show) => {
            const open = openId === show._id;
            return (
              <section
                key={show._id}
                className="overflow-hidden rounded-2xl border border-white/[0.07]"
              >
                <div className="flex items-center gap-3 p-4">
                  {show.image ? (
                    <img
                      src={show.image}
                      alt=""
                      loading="lazy"
                      className="size-12 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                    />
                  ) : (
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] ring-1 ring-white/10">
                      <Mic className="size-5 text-muted-foreground" />
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpenId(open ? null : show._id)}
                    className="min-w-0 flex-1 text-left"
                    aria-expanded={open}
                  >
                    <p className="truncate text-sm font-semibold">{show.title}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {show.episodes.length}{" "}
                      {show.episodes.length === 1 ? "episode" : "episodes"}
                      {show.description ? ` · ${show.description}` : ""}
                    </p>
                  </button>
                  <ChevronDown
                    className={
                      open
                        ? "size-4 shrink-0 rotate-180 text-muted-foreground transition-transform"
                        : "size-4 shrink-0 text-muted-foreground transition-transform"
                    }
                  />
                  <button
                    type="button"
                    aria-label={`Unfollow ${show.title}`}
                    onClick={() =>
                      void removeShow({ showId: show._id }).catch(() =>
                        toast.error("Couldn't remove that show"),
                      )
                    }
                    className="shrink-0 rounded p-1.5 text-muted-foreground/60 transition-colors hover:text-rose-400"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>

                {open ? (
                  <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
                    {show.episodes.map((episode) => (
                      <li
                        key={episode.id}
                        className="flex items-center gap-3 px-4 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => playEpisode(show, episode)}
                          aria-label={`Play ${episode.title}`}
                          className="flex size-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-muted-foreground transition-colors hover:bg-white/[0.1] hover:text-foreground"
                        >
                          <Play className="size-3.5 fill-current" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm">{episode.title}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {[
                              episodeDate(episode.publishedAt),
                              episode.duration > 0
                                ? formatTime(episode.duration)
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
