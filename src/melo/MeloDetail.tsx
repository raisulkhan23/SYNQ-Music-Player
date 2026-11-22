import { useMemo, useState } from "react";
import {
  ArrowLeft,
  Disc3,
  Download,
  Heart,
  ListPlus,
  MoreHorizontal,
  Music2,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash2,
  UserRound,
} from "lucide-react";
import { useAction, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Playable } from "@/lib/playable";
import { useArtistCatalog, type CatalogRelease } from "@/hooks/useArtistCatalog";
import { usePlayerStore } from "@/store/player";
import { MeloMenu, type MeloMenuItem } from "./MeloModal";
import {
  fmt,
  playableFor,
  playableFromSearch,
  songCount,
  totalMinutes,
  trackFromSnapshot,
  type AlbumTarget,
  type PlaylistSnapshot,
  type Track,
} from "./meloData";

/**
 * The three Melo detail views: playlist, album and artist.
 *
 * They share the same header anatomy — large artwork, title, meta line, then
 * Play and Shuffle — because that is what makes a detail view feel like Melo
 * rather than like three unrelated screens. Rows always carry the same four
 * controls: favourite, add to queue, the context menu, and duration.
 */

export type MeloActions = {
  /** Play a resolved track, optionally shuffling the list it came from. */
  playPlayable: (track: Playable, list: Playable[], shuffle?: boolean) => void;
  isLiked: (id: string) => boolean;
  toggleLike: (track: Track) => void;
  addToQueue: (track: Playable) => void;
  openMenu: (
    track: Track,
    at: { x: number; y: number },
    context?: { playlistId?: string; queueIndex?: number },
  ) => void;
  openArtist: (name: string) => void;
  openAlbum: (album: AlbumTarget) => void;
  openAddToPlaylist: (track: Track) => void;
  openShare: (track: Track) => void;
  openDownload: (track: Track) => void;
  openArtistBio: (name: string) => void;
  toast: (text: string, tone?: "info" | "success" | "error") => void;
};

/* ------------------------------------------------------------------ */
/* Shared pieces                                                       */
/* ------------------------------------------------------------------ */

function Artwork({
  url,
  className,
  circle,
  icon,
}: {
  url?: string;
  className: string;
  circle?: boolean;
  icon?: "disc" | "user";
}) {
  const Icon = icon === "user" ? UserRound : icon === "disc" ? Disc3 : Music2;
  return (
    <div
      className={className}
      style={circle ? { borderRadius: 999 } : undefined}
    >
      {url ? <img src={url} alt="" loading="lazy" /> : <Icon size={34} />}
    </div>
  );
}

function DetailHeader({
  art,
  title,
  meta,
  circle,
  icon,
  playing,
  onPlay,
  onShuffle,
  onMenu,
  extra,
}: {
  art?: string;
  title: string;
  meta: string;
  circle?: boolean;
  icon?: "disc" | "user";
  playing: boolean;
  onPlay: () => void;
  onShuffle: () => void;
  onMenu?: (at: { x: number; y: number }) => void;
  extra?: React.ReactNode;
}) {
  return (
    <header className="melo-detail-head">
      <Artwork
        url={art}
        className="melo-detail-art"
        circle={circle}
        icon={icon}
      />
      <div className="melo-detail-copy">
        <h2>{title}</h2>
        <span className="melo-detail-meta">{meta}</span>
        <div className="melo-detail-actions">
          <button type="button" className="melo-pill primary" onClick={onPlay}>
            <Play size={15} fill="currentColor" />
            {playing ? "Playing" : "Play"}
          </button>
          <button type="button" className="melo-pill" onClick={onShuffle}>
            <Shuffle size={15} />
            Shuffle
          </button>
          {extra}
          {onMenu ? (
            <button
              type="button"
              className="melo-icon-btn melo-detail-more"
              aria-label="More actions"
              title="More actions"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu({ x: rect.right - 212, y: rect.bottom + 6 });
              }}
            >
              <MoreHorizontal size={19} />
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}

function DetailRow({
  track,
  index,
  actions,
  currentId,
  isPlaying,
  onSelect,
  playlistId,
}: {
  track: Track;
  index: number;
  actions: MeloActions;
  currentId?: string;
  isPlaying: boolean;
  onSelect: () => void;
  playlistId?: string;
}) {
  const liked = actions.isLiked(track.id);
  const playing = currentId === track.id;
  return (
    <div
      className={`melo-row detail${playing ? " playing" : ""}`}
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect();
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        actions.openMenu(
          track,
          { x: event.clientX, y: event.clientY },
          { playlistId },
        );
      }}
    >
      <span className="melo-row-index">
        {playing && isPlaying ? (
          <span className="melo-eq" aria-label="Playing">
            <i />
            <i />
            <i />
          </span>
        ) : (
          index + 1
        )}
      </span>
      <Artwork url={track.coverUrl} className="melo-row-art" />
      <div className="melo-row-title">
        <strong>{track.title}</strong>
        <span>{track.artistName}</span>
      </div>
      <span className="melo-row-album">{track.albumName || "—"}</span>
      <span className="melo-row-time">{fmt(track.duration)}</span>
      <div className="melo-row-controls">
        <button
          type="button"
          className={`melo-icon-btn${liked ? " liked" : ""}`}
          aria-label={liked ? "Remove from favorites" : "Add to favorites"}
          title={liked ? "Remove from favorites" : "Add to favorites"}
          onClick={(event) => {
            event.stopPropagation();
            actions.toggleLike(track);
          }}
        >
          <Heart size={16} fill={liked ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          className="melo-icon-btn"
          aria-label="Add to queue"
          title="Add to queue"
          onClick={(event) => {
            event.stopPropagation();
            const playable = playableFor(track);
            if (playable) actions.addToQueue(playable);
            else actions.toast("This track has no playable source yet", "error");
          }}
        >
          <ListPlus size={16} />
        </button>
        <button
          type="button"
          className="melo-icon-btn"
          aria-label="More actions"
          title="More actions"
          onClick={(event) => {
            event.stopPropagation();
            const rect = event.currentTarget.getBoundingClientRect();
            actions.openMenu(
              track,
              { x: rect.right - 232, y: rect.bottom + 4 },
              { playlistId },
            );
          }}
        >
          <MoreHorizontal size={17} />
        </button>
      </div>
    </div>
  );
}

function EmptyDetail({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="melo-empty">
      <strong>{title}</strong>
      <span>{body}</span>
      {children}
    </div>
  );
}

function BackButton({ onBack, label }: { onBack: () => void; label: string }) {
  return (
    <button type="button" className="melo-back" onClick={onBack}>
      <ArrowLeft size={16} />
      {label}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Playlist                                                            */
/* ------------------------------------------------------------------ */

export function PlaylistDetailView({
  playlistId,
  onBack,
  actions,
  onRename,
  onDelete,
  onDownloadAll,
  onExport,
}: {
  playlistId: string;
  onBack: () => void;
  actions: MeloActions;
  onRename: (name: string) => void;
  onDelete: () => void;
  onDownloadAll: (tracks: Track[]) => void;
  onExport: (name: string, tracks: Track[]) => void;
}) {
  const playlist = useQuery(api.playlists.get, {
    playlistId: playlistId as Id<"playlists">,
  });
  const searchYoutube = useAction(api.youtube.searchYoutube);
  const current = usePlayerStore((state) => state.current);
  const isPlaying = usePlayerStore((state) => state.isPlaying);

  const [resolving, setResolving] = useState<string | null>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);

  const tracks = useMemo<Track[]>(() => {
    const snapshots = (playlist?.trackSnapshots ?? []) as PlaylistSnapshot[];
    const byId = new Map(snapshots.map((snapshot) => [snapshot.id, snapshot]));
    return (playlist?.trackIds ?? []).map((trackId) => {
      const snapshot = byId.get(trackId);
      if (!snapshot) {
        return {
          id: trackId,
          title: "Unresolved track",
          artistName: "Not in the catalogue",
        } satisfies Track;
      }
      return trackFromSnapshot(snapshot);
    });
  }, [playlist]);

  const directList = useMemo(
    () =>
      tracks
        .map((track) => playableFor(track))
        .filter((track): track is Playable => track !== null),
    [tracks],
  );

  async function resolve(track: Track): Promise<Playable | null> {
    const direct = playableFor(track);
    if (direct) return direct;
    const query = `${track.title} ${track.artistName}`.trim();
    if (!query) return null;
    try {
      const { items } = await searchYoutube({ query });
      const best = items[0];
      if (!best) return null;
      return playableFromSearch(best, items.slice(1));
    } catch {
      return null;
    }
  }

  async function playTrack(track: Track) {
    if (resolving) return;
    setResolving(track.id);
    try {
      const playable = await resolve(track);
      if (!playable) {
        actions.toast(
          `Couldn't find a playable version of "${track.title}"`,
          "error",
        );
        return;
      }
      const list = directList.length > 0 ? directList : [playable];
      if (!list.some((row) => row.id === playable.id)) list.push(playable);
      actions.playPlayable(playable, list);
    } finally {
      setResolving(null);
    }
  }

  async function playAll(shuffle: boolean) {
    if (tracks.length === 0) return;
    const list = [...directList];
    if (list.length === 0) {
      const first = await resolve(tracks[0]);
      if (!first) {
        actions.toast("None of these tracks can be played yet", "error");
        return;
      }
      list.push(first);
    }
    const first = shuffle
      ? list[Math.floor(Math.random() * list.length)]
      : list[0];
    actions.playPlayable(first, list, shuffle);
  }

  if (playlist === undefined) {
    return (
      <div className="melo-detail">
        <BackButton onBack={onBack} label="Back" />
        <p className="melo-detail-loading">Opening playlist…</p>
      </div>
    );
  }

  if (playlist === null) {
    return (
      <div className="melo-detail">
        <BackButton onBack={onBack} label="Back" />
        <EmptyDetail
          title="This playlist isn't available"
          body="It may have been deleted, or it belongs to another account."
        />
      </div>
    );
  }

  const menuItems: MeloMenuItem[] = [
    {
      id: "rename",
      label: "Rename playlist",
      icon: Pencil,
      onSelect: () => onRename(playlist.name),
    },
    {
      id: "download",
      label: "Download all",
      icon: Download,
      hint: tracks.length > 0 ? `${tracks.length}` : undefined,
      disabled: tracks.length === 0,
      onSelect: () => onDownloadAll(tracks),
    },
    {
      id: "export",
      label: "Export as JSON",
      icon: Plus,
      disabled: tracks.length === 0,
      onSelect: () => onExport(playlist.name, tracks),
    },
    {
      id: "delete",
      label: "Delete playlist",
      icon: Trash2,
      danger: true,
      onSelect: onDelete,
    },
  ];

  return (
    <div className="melo-detail">
      <BackButton onBack={onBack} label="Playlists" />
      <DetailHeader
        art={tracks.find((track) => track.coverUrl)?.coverUrl}
        title={playlist.name}
        meta={`${songCount(tracks.length)} · ${totalMinutes(tracks)}`}
        playing={isPlaying && tracks.some((track) => track.id === current?.id)}
        onPlay={() => void playAll(false)}
        onShuffle={() => void playAll(true)}
        onMenu={setMenuAt}
      />

      {tracks.length === 0 ? (
        <EmptyDetail
          title="Nothing in this playlist yet"
          body="Add songs from any track's menu — open one and choose “Add to playlist”."
        />
      ) : (
        <div className="melo-list">
          {tracks.map((track, index) => (
            <DetailRow
              key={`${track.id}-${index}`}
              track={track}
              index={index}
              actions={actions}
              currentId={current?.id}
              isPlaying={isPlaying}
              playlistId={playlistId}
              onSelect={() => void playTrack(track)}
            />
          ))}
        </div>
      )}

      {menuAt ? (
        <MeloMenu
          x={menuAt.x}
          y={menuAt.y}
          items={menuItems}
          label={`${playlist.name} actions`}
          onClose={() => setMenuAt(null)}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Album                                                               */
/* ------------------------------------------------------------------ */

export function AlbumDetailView({
  album,
  onBack,
  actions,
}: {
  album: AlbumTarget;
  onBack: () => void;
  actions: MeloActions;
}) {
  const tracks = useMemo(() => album.tracks ?? [], [album]);
  const current = usePlayerStore((state) => state.current);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const likedAlbum = usePlayerStore((state) => state.likedAlbums);
  const toggleLikedAlbum = usePlayerStore((state) => state.toggleLikedAlbum);
  const albumId = `album:${album.artistName}:${album.title}`;
  const liked = Boolean(likedAlbum[albumId]);

  const playableList = useMemo(
    () =>
      tracks
        .map((track) => playableFor(track))
        .filter((track): track is Playable => track !== null),
    [tracks],
  );

  function play(shuffle: boolean) {
    if (playableList.length === 0) {
      actions.toast("This album has no playable tracks yet", "error");
      return;
    }
    const first = shuffle
      ? playableList[Math.floor(Math.random() * playableList.length)]
      : playableList[0];
    actions.playPlayable(first, playableList, shuffle);
  }

  return (
    <div className="melo-detail">
      <BackButton onBack={onBack} label="Albums" />
      <DetailHeader
        art={album.coverUrl}
        title={album.title}
        meta={[
          album.artistName,
          album.year,
          songCount(tracks.length),
          totalMinutes(tracks),
        ]
          .filter(Boolean)
          .join(" · ")}
        icon="disc"
        playing={isPlaying && tracks.some((track) => track.id === current?.id)}
        onPlay={() => play(false)}
        onShuffle={() => play(true)}
        extra={
          <button
            type="button"
            className={`melo-pill${liked ? " on" : ""}`}
            aria-pressed={liked}
            onClick={() => toggleLikedAlbum(albumId)}
          >
            <Heart size={15} fill={liked ? "currentColor" : "none"} />
            {liked ? "Saved" : "Save album"}
          </button>
        }
      />

      {tracks.length === 0 ? (
        <EmptyDetail
          title="No tracks in this album yet"
          body="Play something from it and its tracklist will fill in here."
        />
      ) : (
        <div className="melo-list">
          {tracks.map((track, index) => (
            <DetailRow
              key={`${track.id}-${index}`}
              track={track}
              index={index}
              actions={actions}
              currentId={current?.id}
              isPlaying={isPlaying}
              onSelect={() => {
                const playable = playableFor(track);
                if (!playable) {
                  actions.toast("This track has no playable source yet", "error");
                  return;
                }
                actions.playPlayable(
                  playable,
                  playableList.length > 0 ? playableList : [playable],
                );
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Artist                                                              */
/* ------------------------------------------------------------------ */

function releaseKindLabel(release: CatalogRelease): string {
  const kind =
    release.kind === "ep"
      ? "EP"
      : release.kind.charAt(0).toUpperCase() + release.kind.slice(1);
  return [kind, release.year].filter(Boolean).join(" · ");
}

function releaseTracks(release: CatalogRelease, cover?: string): Track[] {
  return (release.tracks ?? [])
    .filter((track) => track.videoId)
    .map((track) => ({
      id: track.videoId,
      title: track.title,
      artistName: track.artists[0] ?? release.title,
      albumName: track.album ?? release.title,
      coverUrl: release.thumbnail ?? cover,
      duration: track.duration,
      youtubeId: track.videoId,
    }));
}

export function ArtistDetailView({
  name,
  onBack,
  actions,
}: {
  name: string;
  onBack: () => void;
  actions: MeloActions;
}) {
  const catalog = useArtistCatalog(name);
  const current = usePlayerStore((state) => state.current);
  const isPlaying = usePlayerStore((state) => state.isPlaying);

  const catalogTracks = useMemo<Track[]>(
    () =>
      catalog.tracks.map(({ track, release }) => ({
        id: track.videoId,
        title: track.title,
        artistName: track.artists[0] ?? name,
        albumName: track.album ?? release.title,
        coverUrl: release.thumbnail ?? catalog.identity?.thumbnail,
        duration: track.duration,
        youtubeId: track.videoId,
      })),
    [catalog.tracks, catalog.identity?.thumbnail, name],
  );

  const playableList = useMemo(
    () =>
      catalogTracks
        .map((track) => playableFor(track))
        .filter((track): track is Playable => track !== null),
    [catalogTracks],
  );

  function play(shuffle: boolean) {
    if (playableList.length === 0) {
      actions.toast("Nothing from this artist is playable yet", "error");
      return;
    }
    const first = shuffle
      ? playableList[Math.floor(Math.random() * playableList.length)]
      : playableList[0];
    actions.playPlayable(first, playableList, shuffle);
  }

  const loading = catalog.identity === undefined || catalog.loadingReleases;

  return (
    <div className="melo-detail">
      <BackButton onBack={onBack} label="Back" />
      <DetailHeader
        art={catalog.identity?.thumbnail}
        title={catalog.identity?.name ?? name}
        meta={
          loading
            ? "Reading the catalogue…"
            : `${songCount(catalogTracks.length)} · ${catalog.releases.length} ${
                catalog.releases.length === 1 ? "release" : "releases"
              }`
        }
        circle
        icon="user"
        playing={isPlaying && catalogTracks.some((t) => t.id === current?.id)}
        onPlay={() => play(false)}
        onShuffle={() => play(true)}
        extra={
          <>
            <button
              type="button"
              className="melo-pill"
              onClick={() => actions.openArtistBio(name)}
            >
              <UserRound size={15} />
              About
            </button>
            <button
              type="button"
              className="melo-pill follow"
              disabled
              title="Following artists isn't part of SYNQ yet"
            >
              <Heart size={15} />
              Follow
            </button>
          </>
        }
      />

      <p className="melo-unsupported-line">
        Following an artist isn&apos;t available in SYNQ yet — the button is
        labelled, not pretending.
      </p>

      {catalog.identity === null ? (
        <EmptyDetail
          title="No artist found"
          body="The catalogue has no match for this name."
        />
      ) : catalogTracks.length > 0 ? (
        <section className="melo-section">
          <div className="melo-section-head">
            <Music2 size={16} />
            <h3>Popular</h3>
            <div className="spacer" />
            {catalog.hasMoreTracks ? (
              <button
                type="button"
                className="melo-pill"
                onClick={catalog.loadMore}
                disabled={catalog.loadingTracks}
              >
                {catalog.loadingTracks ? "Loading…" : "Load more songs"}
              </button>
            ) : null}
          </div>
          <div className="melo-list">
            {catalogTracks.slice(0, 10).map((track, index) => (
              <DetailRow
                key={track.id}
                track={track}
                index={index}
                actions={actions}
                currentId={current?.id}
                isPlaying={isPlaying}
                onSelect={() => {
                  const playable = playableFor(track);
                  if (!playable) return;
                  actions.playPlayable(
                    playable,
                    playableList.length > 0 ? playableList : [playable],
                  );
                }}
              />
            ))}
          </div>
        </section>
      ) : (
        <EmptyDetail
          title={loading ? "Reading the catalogue…" : "No songs yet"}
          body={
            loading
              ? "Releases and tracklists arrive a few at a time."
              : "This artist has no readable tracklist in the catalogue."
          }
        />
      )}

      {catalog.releases.length > 0 ? (
        <section className="melo-section">
          <div className="melo-section-head">
            <Disc3 size={16} />
            <h3>Discography</h3>
            <div className="spacer" />
            <span className="melo-view-sub">
              {catalog.hydrated} of {catalog.releases.length} read
            </span>
          </div>
          <div className="melo-release-grid">
            {catalog.releases.map((release) => (
              <button
                key={release.id}
                type="button"
                className="melo-card"
                onClick={() =>
                  actions.openAlbum({
                    title: release.title,
                    artistName: catalog.identity?.name ?? name,
                    coverUrl: release.thumbnail ?? catalog.identity?.thumbnail,
                    year: release.year,
                    kind: release.kind,
                    tracks: releaseTracks(release, catalog.identity?.thumbnail),
                  })
                }
              >
                <Artwork
                  url={release.thumbnail ?? catalog.identity?.thumbnail}
                  className="melo-art"
                  icon="disc"
                />
                <span className="melo-card-title">{release.title}</span>
                <span className="melo-card-sub">
                  {releaseKindLabel(release) || "Release"}
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Playlists index                                                     */
/* ------------------------------------------------------------------ */

export function PlaylistGrid({
  playlists,
  loading,
  onOpen,
  onCreate,
  onSignIn,
  onMenu,
  signedIn,
}: {
  playlists: Array<{
    _id: string;
    name: string;
    trackIds: string[];
    trackSnapshots?: PlaylistSnapshot[];
  }>;
  loading: boolean;
  onOpen: (id: string) => void;
  onCreate: () => void;
  onSignIn: () => void;
  onMenu: (
    playlist: { _id: string; name: string },
    at: { x: number; y: number },
  ) => void;
  signedIn: boolean;
}) {
  if (!signedIn) {
    return (
      <div className="melo-empty">
        <strong>Playlists need an account</strong>
        <span>
          Sign in to create playlists, add songs and sync them across devices.
        </span>
        <button type="button" className="melo-pill primary" onClick={onSignIn}>
          <Play size={14} />
          Sign in
        </button>
      </div>
    );
  }

  if (loading) {
    return <p className="melo-detail-loading">Loading your playlists…</p>;
  }

  if (playlists.length === 0) {
    return (
      <div className="melo-empty">
        <strong>No playlists yet</strong>
        <span>Create one, then add songs from any track&apos;s menu.</span>
        <button type="button" className="melo-pill primary" onClick={onCreate}>
          <Music2 size={14} />
          New playlist
        </button>
      </div>
    );
  }

  return (
    <div className="melo-release-grid">
      {playlists.map((playlist) => {
        const cover = playlist.trackSnapshots?.find(
          (snapshot) => snapshot.coverUrl,
        )?.coverUrl;
        return (
          <div key={playlist._id} className="melo-playlist-card">
            <button
              type="button"
              className="melo-card"
              onClick={() => onOpen(playlist._id)}
            >
              <Artwork url={cover} className="melo-art" icon="disc" />
              <span className="melo-card-title">{playlist.name}</span>
              <span className="melo-card-sub">
                {songCount(playlist.trackIds.length)}
              </span>
            </button>
            <button
              type="button"
              className="melo-icon-btn melo-playlist-more"
              aria-label={`More actions for ${playlist.name}`}
              title="More actions"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                onMenu(playlist, { x: rect.right - 200, y: rect.bottom + 6 });
              }}
            >
              <MoreHorizontal size={17} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="melo-card melo-new-card"
        onClick={onCreate}
      >
        <span className="melo-art new">
          <Music2 size={22} />
        </span>
        <span className="melo-card-title">New playlist</span>
        <span className="melo-card-sub">Start a collection</span>
      </button>
    </div>
  );
}
