import { useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { usePlayerStore } from "@/store/player";
import {
  SOUNDCLOUD_RESOLVE_MARKER,
  type Playable,
} from "@/lib/playable";
import { formatTime } from "@/lib/format";

/**
 * Cross-device resume.
 *
 * Writes what this device is playing every 15 seconds and, once per session,
 * offers to continue whatever another device was playing. It never starts
 * playback on its own and never stops the other device: continuing is a click.
 */

const DEVICE_KEY = "ss.deviceId";
const OFFERED_KEY = "ss.resumeOffered";

function readDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY);
    if (existing) return existing;
    const id =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `device-${Date.now().toString(36)}`;
    localStorage.setItem(DEVICE_KEY, id);
    return id;
  } catch {
    return "device-unknown";
  }
}

type RemoteState = {
  trackId: string;
  title: string;
  artistName: string;
  coverUrl: string | null;
  source: string;
  youtubeId: string | null;
  soundcloudId: string | null;
  audioUrl: string | null;
  position: number;
  duration: number;
  updatedAt: number;
};

export function PlaybackSyncBridge() {
  const deviceId = useRef(readDeviceId()).current;
  const push = useMutation(api.playbackSync.push);
  const remote = useQuery(api.playbackSync.latest, { deviceId }) as
    | RemoteState
    | null
    | undefined;
  const offered = useRef(false);

  // Push the current position every 15 seconds while something is playing.
  // Reading the store inside the interval keeps this component from
  // re-rendering on every clock tick.
  useEffect(() => {
    const send = () => {
      const s = usePlayerStore.getState();
      const track = s.current;
      if (!track || !s.isPlaying) return;
      void push({
        deviceId,
        trackId: track.id,
        title: track.title,
        artistName: track.artistName,
        ...(track.coverUrl ? { coverUrl: track.coverUrl } : {}),
        source: track.source,
        ...(track.youtubeId ? { youtubeId: track.youtubeId } : {}),
        ...(track.soundcloudId ? { soundcloudId: track.soundcloudId } : {}),
        ...(track.audioUrl ? { audioUrl: track.audioUrl } : {}),
        position: s.currentTime,
        duration: s.duration || track.duration,
      }).catch(() => undefined);
    };
    const interval = window.setInterval(send, 15_000);
    return () => window.clearInterval(interval);
  }, [deviceId, push]);

  // Offer the remote track once per browser session.
  useEffect(() => {
    if (!remote || offered.current) return;
    offered.current = true;
    try {
      if (sessionStorage.getItem(OFFERED_KEY) === "1") return;
      sessionStorage.setItem(OFFERED_KEY, "1");
    } catch {
      /* storage unavailable: still offer once this mount */
    }
    if (remote.position < 5) return;

    const state = usePlayerStore.getState();
    if (state.current?.id === remote.trackId) return;

    const playable: Playable | null =
      remote.source === "podcast" && remote.audioUrl
        ? {
            id: remote.trackId,
            title: remote.title,
            artistName: remote.artistName,
            albumName: "",
            coverUrl: remote.coverUrl ?? "",
            audioUrl: remote.audioUrl,
            duration: remote.duration,
            source: "podcast",
          }
        : remote.source === "soundcloud" && remote.soundcloudId
          ? {
              id: remote.trackId,
              title: remote.title,
              artistName: remote.artistName,
              albumName: "",
              coverUrl: remote.coverUrl ?? "",
              audioUrl: SOUNDCLOUD_RESOLVE_MARKER,
              duration: remote.duration,
              source: "soundcloud",
              soundcloudId: remote.soundcloudId,
            }
          : remote.youtubeId
            ? {
                id: remote.trackId,
                title: remote.title,
                artistName: remote.artistName,
                albumName: "",
                coverUrl: remote.coverUrl ?? "",
                audioUrl: "",
                duration: remote.duration,
                source: "youtube",
                youtubeId: remote.youtubeId,
              }
            : null;

    if (!playable) return;

    toast(`Continue "${remote.title}"?`, {
      id: "resume-device",
      description: `Another device stopped at ${formatTime(remote.position)}.`,
      duration: 12_000,
      action: {
        label: "Resume",
        onClick: () => {
          usePlayerStore.getState().playTrack(playable);
          window.setTimeout(() => {
            if (usePlayerStore.getState().current?.id === playable.id) {
              usePlayerStore.getState().seek(remote.position);
            }
          }, 700);
        },
      },
    });
  }, [remote]);

  return null;
}
