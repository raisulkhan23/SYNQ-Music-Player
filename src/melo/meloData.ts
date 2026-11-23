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
 * Every empty state's copy, in one place.
 *
 * These are written to be read cold: a title that names the situation, a body
 * that says what to do next. They live together because copy duplicated across
 * seven components drifts — the History view used to promise "will show up
 * here" while the queue said "Play a track to start.", and both were right only
 * by luck.
 *
 * The first six are Melo's own wording; the rest describe states Melo does not
 * reach (a shared playlist that was revoked, a catalogue that refused).
 */
export type EmptyCopy = { title: string; body: string };

export const EMPTY_COPY = {
  home: {
    title: "Nothing here yet",
    body: "Play a track and it will start shaping your wave.",
  },
  favorites: {
    title: "No favorite tracks yet",
    body: "Click the heart icon on any song to save it.",
  },
  albums: {
    title: "No saved albums yet",
    body: "Albums appear here as you listen.",
  },
  local: {
    title: "No local tracks in library yet",
    body: "Downloaded tracks are cached and play without a connection.",
  },
  localSearch: {
    title: "No matching files",
    body: "Nothing in your downloads matches that search.",
  },
  favoritesSearch: {
    title: "No matching favorites",
    body: "Nothing in your favorites matches that search.",
  },
  search: {
    title: "Search your music",
    body: "Type in the box above to find tracks, artists, and albums.",
  },
  searchNone: {
    title: "No results",
    body: "Nothing matches that search. Try a different word.",
  },
  history: {
    title: "No recently played tracks",
    body: "Your listening history will show up here.",
  },
  queue: {
    title: "Queue is empty",
    body: "Play a track to start.",
  },
  nowPlaying: {
    title: "No track playing",
    body: "Select a track to listen",
  },
  playlistsSignedOut: {
    title: "Playlists need an account",
    body: "Sign in to create playlists, add songs and sync them across devices.",
  },
  playlistsNone: {
    title: "No playlists yet",
    body: "Create one, then add songs from any track's menu.",
  },
  playlistMissing: {
    title: "This playlist isn't available",
    body: "It may have been deleted, or it belongs to another account.",
  },
  playlistEmpty: {
    title: "Nothing in this playlist yet",
    body: "Add songs from any track's menu. Open one and choose \"Add to playlist\".",
  },
  albumEmpty: {
    title: "No tracks in this album yet",
    body: "Play something from it and its tracklist will fill in here.",
  },
  artistMissing: {
    title: "No artist found",
    body: "The catalogue has no match for this name.",
  },
  artistEmpty: {
    title: "No songs yet",
    body: "This artist has no readable tracklist in the catalogue.",
  },
  artistLoading: {
    title: "Reading the catalogue…",
    body: "Releases and tracklists arrive a few at a time.",
  },
  pickerEmpty: {
    title: "You don't have any playlists yet",
    body: "Create one to start collecting this song.",
  },
  pickerNoMatch: {
    title: "No playlist matches that name",
    body: "Try a shorter search, or create a new playlist.",
  },
} as const satisfies Record<string, EmptyCopy>;
