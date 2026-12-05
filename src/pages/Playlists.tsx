import { useState } from "react";
import { Link } from "react-router";
import { PlaylistCard } from "@/components/playlists/PlaylistCard";
import { PlaylistDialog } from "@/components/playlists/PlaylistDialog";
import { LikedSongsCard } from "@/components/playlists/LikedSongsCard";
import { SmartPlaylists } from "@/components/playlists/SmartPlaylists";
import { SharedWithMe } from "@/components/playlists/SharedWithMe";
import {
  PageHeader,
  primaryActionClass,
} from "@/components/shell/PageHeader";
import { api } from "@/convex/_generated/api";
import { useQuery } from "convex/react";
import { useLocation } from "react-router";
import { BarChart3, History, Plus, Radio } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * A shortcut row for the destinations a listener is most likely to want next
 * from the Library page, so history, rooms and stats are one tap away rather
 * than only reachable from the navigation. Liked Songs is deliberately absent:
 * it already has its own pinned card below.
 */
const LIBRARY_SHORTCUTS = [
  {
    to: "/recent",
    label: "Recently played",
    detail: "Your listening history, newest first",
    icon: History,
  },
  {
    to: "/social",
    label: "Listening rooms",
    detail: "Listen in sync with friends",
    icon: Radio,
  },
  {
    to: "/stats",
    label: "Listening stats",
    detail: "Top songs, artists and habits",
    icon: BarChart3,
  },
] as const;

export default function Playlists() {
  const playlists = useQuery(api.playlists.myPlaylists);
  const location = useLocation();
  const [dialogOpen, setDialogOpen] = useState(false);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Playlists"
        description="Your custom collections, built from the demo catalog."
        actions={
          <button
            type="button"
            onClick={() => setDialogOpen(true)}
            className={primaryActionClass}
          >
            <Plus className="size-4" />
            New playlist
          </button>
        }
      />

      <nav className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {LIBRARY_SHORTCUTS.map(({ to, label, detail, icon: Icon }) => {
          const isActive = location.pathname === to;
          return (
            <Link
              key={to}
              to={to}
              className={cn(
                "group flex items-center gap-3 rounded-2xl border px-4 py-3 transition-colors",
                isActive
                  ? "border-[rgb(var(--area)_/_0.3)] bg-[rgb(var(--area)_/_0.08)]"
                  : "border-white/[0.06] hover:border-white/[0.14] hover:bg-white/[0.03]",
              )}
            >
              <Icon className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-[rgb(var(--area))]" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">
                  {label}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {detail}
                </span>
              </span>
            </Link>
          );
        })}
      </nav>

      <SharedWithMe />

      <SmartPlaylists />

      {/* Liked Songs is pinned above the user's own playlists. */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
        <LikedSongsCard />
        {playlists?.map((p) => (
          <PlaylistCard key={p._id} playlist={p} />
        ))}
        {playlists === undefined &&
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="w-full">
              <div className="aspect-square animate-pulse rounded-xl bg-white/[0.05]" />
              <div className="mt-2.5 h-4 w-2/3 animate-pulse rounded bg-white/[0.05]" />
              <div className="mt-1.5 h-3 w-1/2 animate-pulse rounded bg-white/[0.05]" />
            </div>
          ))}
      </div>

      {playlists !== undefined && playlists.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-white/[0.07] py-20 text-center">
          <div>
            <p className="font-display text-lg font-semibold tracking-[-0.01em]">
              No playlists yet
            </p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              Create one and add songs from any search result or album.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDialogOpen(true)}
            className={`mt-2 ${primaryActionClass}`}
          >
            Create your first playlist
          </button>
        </div>
      ) : null}

      <PlaylistDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </div>
  );
}
