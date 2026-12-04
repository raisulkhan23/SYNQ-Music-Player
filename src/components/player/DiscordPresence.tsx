import { useEffect, useState } from "react";
import { usePlayerStore } from "@/store/player";
import {
  checkDiscordPresenceAvailable,
  pushDiscordPresence,
} from "@/lib/discordPresence";

/**
 * Publishes the current track to Discord (melo's Rich Presence).
 *
 * Renders nothing and is inert everywhere except the desktop shell with a
 * configured client id. The payload is pushed on the things Discord actually
 * renders differently — a new track, and playing vs paused — not on every
 * position tick: Discord counts its own clock from the timestamps, so a push
 * per second would be pure traffic.
 *
 * Position is read with `getState()` at push time rather than through a
 * subscription: subscribing to `currentTime` would re-render this component
 * four times a second for a value it only needs at the moment it sends.
 */
export function DiscordPresence() {
  const enabled = usePlayerStore((s) => s.discordPresence);
  // A primitive identity keeps this from re-running on every object update.
  const trackId = usePlayerStore((s) => s.current?.id ?? "");
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  // A seek moves the clock without touching track or play state, so it needs
  // its own signal; otherwise Discord keeps counting from the old position.
  const seekCount = usePlayerStore((s) => s.seekCount);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void checkDiscordPresenceAvailable().then((ok) => {
      if (!cancelled) setAvailable(ok);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!available) return;
    if (!enabled) {
      // Turning it off must actually remove the presence, not freeze the last
      // track on the profile as "still listening".
      pushDiscordPresence(null);
      return;
    }
    const player = usePlayerStore.getState();
    if (!player.current) {
      pushDiscordPresence(null);
      return;
    }
    pushDiscordPresence({
      title: player.current.title,
      artist: player.current.artistName,
      isPlaying: player.isPlaying,
      positionMs: Math.round((player.currentTime || 0) * 1000),
      durationMs: Math.round(
        (player.duration || player.current.duration || 0) * 1000,
      ),
      artworkUrl: player.current.coverUrl,
    });
  }, [available, enabled, trackId, isPlaying, seekCount]);

  return null;
}
