import { useAction } from "convex/react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { downloadAvailability, downloadTargetId } from "@/lib/downloadAuth";
import {
  requestAuthorizedDownload,
  requestStreamDownload,
} from "@/lib/authorizedDownload";
import { youTubeVideoId } from "@/lib/localStream";
import { nativeDownloadsSupported } from "@/lib/nativeDownloads";
import { buildTrackShareUrl } from "@/lib/shareLink";
import { copyText } from "@/lib/clipboard";
import type { Playable } from "@/lib/playable";

/**
 * The file-level actions for one track: save a copy, copy its share link.
 *
 * Kept apart from the rest of the track menu because the playbar offers the
 * same two actions as buttons. Both surfaces therefore ask the same question
 * ("may this be saved?") the same way, and a track can never be downloadable
 * from the menu but not from the bar, or vice versa.
 */
export interface TrackFileTarget {
  /** The playable id (a YouTube video id, `sc:<n>` or `jamendo:<n>`). */
  id: string;
  title: string;
  artist: string;
  thumbnail?: string;
  duration?: number;
  jamendoId?: string | null;
}

export function useTrackFileActions(target: TrackFileTarget, track: Playable) {
  const navigate = useNavigate();
  const authorizeDownload = useAction(api.downloads.authorizeDownload);

  /**
   * Whether this track can be saved at all.
   *
   * A playable audioUrl is not permission to make a copy: almost everything
   * SYNQ plays is a stream it may only PLAY. A granting provider (Jamendo,
   * SoundCloud) asks the server for the licensed file; a plain YouTube track
   * is saved with the listener's own local yt-dlp. The website/PWA gets
   * neither, because the platform check is the native bridge, not a
   * viewport guess.
   */
  const availability = nativeDownloadsSupported()
    ? downloadAvailability(target.id, target.jamendoId)
    : null;
  const canDownload =
    Boolean(availability?.allowed) ||
    (nativeDownloadsSupported() && youTubeVideoId(target.id) !== null);

  const startDownload = async () => {
    const result = availability?.allowed
      ? await requestAuthorizedDownload(
          authorizeDownload,
          downloadTargetId(target.id, target.jamendoId) ??
            target.id,
          // The copy is stored under the PLAYABLE's id (the YouTube upload
          // offline playback looks up), while authorization is granted for the
          // licensed release.
          target.jamendoId ? { storageKey: target.id } : undefined,
        )
      : await requestStreamDownload({
          trackId: target.id,
          title: target.title,
          artist: target.artist,
          ...(target.thumbnail ? { artworkUrl: target.thumbnail } : {}),
          ...(target.duration
            ? { durationMs: Math.round(target.duration * 1000) }
            : {}),
        });
    if (result.started) toast.success("Download started");
    else if (result.refusal.retryable) {
      toast.error(result.refusal.message, {
        description: "Try again in a moment.",
      });
    } else toast.error(result.refusal.message);
    navigate("/downloads");
  };

  const copyLink = () => {
    void copyText(buildTrackShareUrl(window.location.origin, track)).then(
      (ok) => {
        if (ok) toast.success("Song link copied");
        else toast.error("Couldn't copy the link");
      },
    );
  };

  return { availability, canDownload, startDownload, copyLink };
}
