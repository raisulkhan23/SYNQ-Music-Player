import { useState } from "react";
import { Download, Heart, Pencil, Share2 } from "lucide-react";
import { toast } from "sonner";

import { RenameTrackDialog } from "@/components/tracks/RenameTrackDialog";
import { useTrackFileActions } from "@/components/tracks/useTrackFileActions";
import { useTrackTitle } from "@/lib/trackTitles";
import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/player";

/**
 * melo's playbar actions, in melo's order: favourite, edit, download, share,
 * sitting directly after the now-playing text as 36px pills.
 *
 * All four are the same actions the track menu offers, so they share its
 * implementation (`useTrackFileActions`, the liked store, the rename dialog)
 * rather than growing a second, divergent copy in the bar.
 */
export function PlaybarActions() {
  const current = usePlayerStore((s) => s.current);
  const liked = usePlayerStore((s) => s.liked);
  const toggleLike = usePlayerStore((s) => s.toggleLike);
  const displayTitle = useTrackTitle(current);
  const [pulse, setPulse] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);

  const title = displayTitle || current?.title || "";
  const { canDownload, startDownload, copyLink } = useTrackFileActions(
    {
      id: current?.youtubeId ?? current?.id ?? "",
      title,
      artist: current?.artistName ?? "",
      thumbnail: current?.coverUrl,
      duration: current?.duration,
      jamendoId: current?.jamendoId,
    },
    current ?? ({} as never),
  );

  const isLiked = current ? liked[current.id] !== undefined : false;

  return (
    <>
      <div className="melo-bar-actions">
        <button
          type="button"
          aria-label={
            isLiked ? "Remove from liked songs" : "Add to liked songs"
          }
          title={isLiked ? "Remove from Liked songs" : "Add to Liked songs"}
          data-on={isLiked ? "true" : undefined}
          disabled={!current}
          onClick={() => {
            if (!current) return;
            toggleLike(current.id);
            setPulse(true);
            setTimeout(() => setPulse(false), 400);
          }}
          className="melo-bar-heart"
        >
          <Heart
            className={cn(
              "size-[18px] transition-transform duration-200",
              isLiked && "scale-110 fill-current",
              pulse && "animate-ping-once",
            )}
          />
        </button>
        <button
          type="button"
          aria-label="Edit track title and artist"
          title="Edit track title and artist"
          disabled={!current}
          onClick={() => setRenameOpen(true)}
          className="mpb-pill mpb-edit"
        >
          <Pencil className="size-[15px]" />
        </button>
        {canDownload ? (
          <button
            type="button"
            aria-label="Download track"
            title="Download track"
            onClick={() => void startDownload()}
            className="mpb-pill"
          >
            <Download className="size-[18px]" />
          </button>
        ) : null}
        <button
          type="button"
          aria-label="Copy share link"
          title="Copy share link"
          disabled={!current}
          onClick={copyLink}
          className="mpb-pill"
        >
          <Share2 className="size-[17px]" />
        </button>
      </div>

      {current ? (
        <RenameTrackDialog
          open={renameOpen}
          onOpenChange={setRenameOpen}
          trackId={current.id}
          initialTitle={title}
          onRenamed={(name) => toast.success(`Renamed to "${name}"`)}
        />
      ) : null}
    </>
  );
}
