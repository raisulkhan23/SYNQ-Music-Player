/**
 * Discord Rich Presence, renderer side.
 *
 * The shell owns the socket and the payload building; this module only forwards
 * what the player knows. Outside the desktop app (web, Android) every call is a
 * no-op, so the same component tree runs everywhere.
 *
 * `available` is asked of the main process rather than inferred: only it knows
 * whether `SYNQ_DISCORD_CLIENT_ID` was configured, and guessing would either
 * offer a toggle that does nothing or hide one that works.
 */

export interface DiscordTrackActivity {
  title: string;
  artist: string;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  artworkUrl?: string;
}

interface PresenceBridge {
  isAvailable: () => Promise<boolean>;
  set: (track: DiscordTrackActivity | null) => void;
}

function bridge(): PresenceBridge | null {
  if (typeof window === "undefined") return null;
  const desktop = (
    window as Window & {
      synqDesktop?: { isDesktop?: boolean; presence?: PresenceBridge };
    }
  ).synqDesktop;
  if (desktop?.isDesktop !== true) return null;
  if (typeof desktop.presence?.set !== "function") return null;
  return desktop.presence;
}

/** True when there is a shell that can carry presence at all. */
export function discordPresenceSupported(): boolean {
  return bridge() !== null;
}

/**
 * Whether the shell was configured with a client id.
 *
 * The answer is an environment fact that cannot change while the app runs, and
 * two components ask for it (the toggle and the publisher), so it is memoised:
 * one IPC round trip instead of one per mount. Only success is cached — a
 * failed invoke (the main process not listening yet) must be retryable.
 */
let availability: Promise<boolean> | null = null;

export function checkDiscordPresenceAvailable(): Promise<boolean> {
  const b = bridge();
  if (!b || typeof b.isAvailable !== "function") return Promise.resolve(false);
  if (!availability) {
    availability = b
      .isAvailable()
      .then((ok) => ok === true)
      .catch(() => {
        availability = null;
        return false;
      });
  }
  return availability;
}

/**
 * Publish the current track, or clear presence with `null`.
 * Returns whether a shell was there to receive it.
 */
export function pushDiscordPresence(
  track: DiscordTrackActivity | null,
): boolean {
  const b = bridge();
  if (!b) return false;
  try {
    b.set(track);
    return true;
  } catch {
    return false;
  }
}
