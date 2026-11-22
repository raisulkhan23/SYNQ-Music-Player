import { toPlayableYoutube, type Playable } from "@/lib/playable";
import { isTrackId } from "@/lib/shareLink";

/**
 * The row shape the Melo surface renders.
 *
 * It is deliberately a projection of `Playable`, not a second queue model: a
 * detail view needs the title/artist/album/cover/length plus enough identity to
 * find the real `Playable` in the store. Anything else stays in the store.
 */
export type Track = {
  id: string;
  title: string;
  artistName: string;
  albumName?: string;
  coverUrl?: string;
  duration?: number;
  youtubeId?: string;
  jamendoId?: string;
  soundcloudId?: string;
};

/** A snapshot as stored on a Convex playlist document. */
export type PlaylistSnapshot = {
  id: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
  duration?: number;
  youtubeId?: string;
};

/** What an album detail view needs to paint itself. */
export type AlbumTarget = {
  title: string;
  artistName: string;
  coverUrl?: string;
  year?: string;
  kind?: string;
  tracks?: Track[];
};

export function asTrack(track: Playable): Track {
  return {
    id: track.id,
    title: track.title,
    artistName: track.artistName,
    albumName: track.albumName || undefined,
    coverUrl: track.coverUrl || undefined,
    duration: Number.isFinite(track.duration) ? track.duration : undefined,
    youtubeId: track.youtubeId,
    jamendoId: track.jamendoId,
    soundcloudId: track.soundcloudId,
  };
}

export function trackFromSnapshot(snapshot: PlaylistSnapshot): Track {
  return {
    id: snapshot.id,
    title: snapshot.title || "Untitled",
    artistName: snapshot.artist || "Unknown artist",
    albumName: snapshot.album || undefined,
    coverUrl: snapshot.coverUrl || undefined,
    duration: Number.isFinite(snapshot.duration) ? snapshot.duration : undefined,
    youtubeId: snapshot.youtubeId,
  };
}

/** `3:07` — the playbar and every row use the same formatter. */
export function fmt(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** `42 min` — the coarse length a header meta line uses. */
export function totalMinutes(tracks: Track[]): string {
  const seconds = tracks.reduce((sum, track) => sum + (track.duration ?? 0), 0);
  if (seconds <= 0) return "0 min";
  const minutes = Math.round(seconds / 60);
  return `${minutes} min`;
}

/** `12 songs` / `1 song`. */
export function songCount(count: number): string {
  return `${count} ${count === 1 ? "song" : "songs"}`;
}

/**
 * The Playable a row should play.
 *
 * Order matters: a track already in the queue keeps its resolved stream (and
 * its `alternatives`), so pressing a row never re-resolves a song the player
 * already knows how to play. Only when nothing in the pool matches does this
 * build one from the row's own ids.
 */
export function playableFor(track: Track, pool: Playable[] = []): Playable | null {
  const known = pool.find((item) => item.id === track.id);
  if (known) return known;
  const youtubeId =
    track.youtubeId ?? (isTrackId(track.id) ? track.id : undefined);
  if (!youtubeId) return null;
  return toPlayableYoutube(
    {
      id: youtubeId,
      title: track.title,
      artist: track.artistName,
      duration: track.duration ?? 0,
      thumbnail: track.coverUrl ?? "",
      ...(track.albumName ? { album: track.albumName } : {}),
    },
    `https://youtu.be/${youtubeId}`,
  );
}

/** A Playable from a search result, used when a legacy row has no video id. */
export function playableFromSearch(
  item: {
    id: string;
    title: string;
    artist: string;
    duration: number;
    thumbnail: string;
    album?: string;
  },
  alternatives: Parameters<typeof toPlayableYoutube>[2] = [],
  jamendoId?: string,
): Playable {
  return toPlayableYoutube(
    item,
    `https://youtu.be/${item.id}`,
    alternatives,
    jamendoId,
  );
}

/** Deduplicate by id while preserving order. */
export function uniqueTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const track of tracks) {
    if (!track.id || seen.has(track.id)) continue;
    seen.add(track.id);
    out.push(track);
  }
  return out;
}

/** Group library tracks into albums, keyed case-insensitively by title. */
export function groupAlbums(tracks: Track[]): AlbumTarget[] {
  const map = new Map<string, AlbumTarget>();
  for (const track of tracks) {
    const name = track.albumName?.trim();
    if (!name) continue;
    const key = name.toLocaleLowerCase();
    const entry =
      map.get(key) ??
      ({
        title: name,
        artistName: track.artistName,
        coverUrl: track.coverUrl,
        tracks: [],
      } satisfies AlbumTarget);
    if (!entry.tracks?.some((row) => row.id === track.id)) {
      entry.tracks?.push(track);
    }
    if (!entry.coverUrl && track.coverUrl) entry.coverUrl = track.coverUrl;
    map.set(key, entry);
  }
  return [...map.values()].sort((a, b) => a.title.localeCompare(b.title));
}

/**
 * Melo's empty states, verbatim from the reference app.
 *
 * They live in one place because they are copy, and copy that appears twice
 * drifts. A view that has nothing to show says exactly what Melo says.
 */
export const EMPTY_COPY = {
  favorites: "No favorite tracks yet. Click the heart icon on any song to save it.",
  local: "No local tracks in library yet.",
  history: "No recently played tracks.",
  queue: "Queue is empty. Play a track to start.",
  nowPlaying: "No track playing",
  nowPlayingHint: "Select a track to listen",
} as const;
