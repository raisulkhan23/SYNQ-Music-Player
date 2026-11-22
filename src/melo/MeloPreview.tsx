import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  Clock3,
  Disc3,
  Download,
  FolderOpen,
  Heart,
  Home,
  ListMusic,
  Maximize2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Search,
  Settings,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { usePlayerStore, readPlayHistory } from "@/store/player";
import type { Playable } from "@/lib/playable";
import { useShellStore } from "@/lib/shell";
import { useTrackLyrics } from "@/components/player/useTrackLyrics";
import { LYRICS_SOURCES, LYRICS_SOURCE_META } from "@/lib/lyricsSource";
import { ANIMATION_LEVELS, ANIMATION_LEVEL_META } from "@/lib/motion";
import "./melo.css";

/**
 * Melo — the redesign surface.
 *
 * A faithful Material 3 shell built from the reverse-engineering blueprint in
 * `docs/melo-reverse-engineering.md`: titlebar, search + platform switch, icon
 * rail, content views, right lyrics panel and a fixed playbar. It reuses SYNQ's
 * playback engine (the store) and lyric pipeline rather than duplicating them;
 * nothing here writes its own audio.
 *
 * Mounted at `/melo` so the redesign can be reviewed without touching the
 * existing shell; promoting it is a router + navigation decision, not a rewrite.
 */

type Track = {
  id: string;
  title: string;
  artistName: string;
  albumName?: string;
  coverUrl?: string;
  duration?: number;
};

type ViewId =
  | "home"
  | "favorites"
  | "albums"
  | "local"
  | "history"
  | "queue"
  | "playlists"
  | "settings";

const NAV: Array<{ id: ViewId; label: string; icon: typeof Home }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "favorites", label: "Favorites", icon: Heart },
  { id: "albums", label: "Albums", icon: Disc3 },
  { id: "local", label: "My files", icon: FolderOpen },
  { id: "history", label: "History", icon: Clock3 },
  { id: "queue", label: "Queue", icon: ListMusic },
  { id: "playlists", label: "Playlists", icon: Music2 },
];

const PLATFORMS = [
  { id: "youtube", label: "YouTube" },
  { id: "ytmusic", label: "YouTube Music" },
  { id: "soundcloud", label: "SoundCloud" },
] as const;

type PlatformId = (typeof PLATFORMS)[number]["id"];

function readPlatform(): PlatformId {
  try {
    const saved = localStorage.getItem("melo.platform");
    if (saved === "youtube" || saved === "ytmusic" || saved === "soundcloud") {
      return saved;
    }
  } catch {
    /* storage blocked */
  }
  return "ytmusic";
}

function fmt(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function asTrack(t: Playable | Track): Track {
  return {
    id: t.id,
    title: t.title,
    artistName: t.artistName,
    albumName: (t as Track).albumName,
    coverUrl: (t as Track).coverUrl,
    duration: (t as Track).duration,
  };
}

function Cover({ track, className }: { track: Track; className?: string }) {
  return (
    <div className={className}>
      {track.coverUrl ? (
        <img src={track.coverUrl} alt="" loading="lazy" />
      ) : (
        <Music2 size={20} />
      )}
    </div>
  );
}

function TrackRow({
  track,
  index,
  playing,
  liked,
  onSelect,
  onToggleLike,
}: {
  track: Track;
  index: number;
  playing: boolean;
  liked: boolean;
  onSelect: () => void;
  onToggleLike: () => void;
}) {
  return (
    <div
      className={`melo-row${playing ? " playing" : ""}`}
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <span className="melo-row-index">{playing ? "▶" : index + 1}</span>
      <Cover track={track} className="melo-row-art" />
      <div className="melo-row-title">
        <strong>{track.title}</strong>
        <span>{track.artistName}</span>
      </div>
      <span className="melo-row-album">{track.albumName || "—"}</span>
      <span className="melo-row-time">{fmt(track.duration ?? 0)}</span>
      <button
        type="button"
        className={`melo-icon-btn${liked ? " liked" : ""}`}
        title={liked ? "Remove from favorites" : "Add to favorites"}
        aria-label={liked ? "Remove from favorites" : "Add to favorites"}
        onClick={(e) => {
          e.stopPropagation();
          onToggleLike();
        }}
      >
        <Heart size={16} fill={liked ? "currentColor" : "none"} />
      </button>
    </div>
  );
}

export default function MeloPreview() {
  const navigate = useNavigate();

  const current = usePlayerStore((s) => s.current);
  const queue = usePlayerStore((s) => s.queue);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const muted = usePlayerStore((s) => s.muted);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const liked = usePlayerStore((s) => s.liked);
  const history = usePlayerStore((s) => s.history);

  const playTrack = usePlayerStore((s) => s.playTrack);
  const playListOrdered = usePlayerStore((s) => s.playListOrdered);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const next = usePlayerStore((s) => s.next);
  const prev = usePlayerStore((s) => s.prev);
  const seek = usePlayerStore((s) => s.seek);
  const setVolume = usePlayerStore((s) => s.setVolume);
  const toggleMute = usePlayerStore((s) => s.toggleMute);
  const cycleShuffle = usePlayerStore((s) => s.cycleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const toggleLike = usePlayerStore((s) => s.toggleLike);

  const themeMode = usePlayerStore((s) => s.themeMode);
  const setThemeMode = usePlayerStore((s) => s.setThemeMode);
  const performanceMode = usePlayerStore((s) => s.performanceMode);
  const togglePerformanceMode = usePlayerStore((s) => s.togglePerformanceMode);
  const animationLevel = usePlayerStore((s) => s.animationLevel);
  const setAnimationLevel = usePlayerStore((s) => s.setAnimationLevel);
  const lyricsSource = usePlayerStore((s) => s.lyricsSource);
  const setLyricsSource = usePlayerStore((s) => s.setLyricsSource);
  const discordPresence = usePlayerStore((s) => s.discordPresence);
  const toggleDiscordPresence = usePlayerStore((s) => s.toggleDiscordPresence);

  const setSearchSource = useShellStore((s) => s.setSearchSource);

  const [view, setView] = useState<ViewId>("home");
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<PlatformId>(readPlatform);
  const [panelOpen, setPanelOpen] = useState(true);
  const [lyricsMode, setLyricsMode] = useState<"word" | "line">("word");

  const { lines, activeIndex, loading: lyricsLoading } = useTrackLyrics(
    true,
    panelOpen,
  );

  // Keep SYNQ's search source in step with Melo's narrower pair, so a search
  // started here queries the same provider the pills advertise.
  useEffect(() => {
    setSearchSource(platform === "soundcloud" ? "soundcloud" : "youtube");
    try {
      localStorage.setItem("melo.platform", platform);
    } catch {
      /* storage blocked */
    }
  }, [platform, setSearchSource]);

  const played = readPlayHistory();

  const tracks = useMemo<Track[]>(() => {
    const seen = new Set<string>();
    const out: Track[] = [];
    const push = (t: Playable | Track | null | undefined) => {
      if (!t || !t.id || seen.has(t.id)) return;
      seen.add(t.id);
      out.push(asTrack(t));
    };
    push(current);
    for (const t of queue) push(t);
    for (const t of played) push(t as unknown as Track);
    for (const t of history) push(t);
    return out;
  }, [current, queue, played, history]);

  const favorites = useMemo(
    () => tracks.filter((t) => liked[t.id] !== undefined),
    [tracks, liked],
  );

  const albums = useMemo(() => {
    const map = new Map<string, { name: string; artist: string; tracks: Track[]; cover?: string }>();
    const all = [...played, ...history] as unknown as Track[];
    for (const t of all) {
      const name = (t as Track).albumName?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      const entry = map.get(key) ?? {
        name,
        artist: t.artistName,
        tracks: [],
        cover: t.coverUrl,
      };
      if (!entry.tracks.some((x) => x.id === t.id)) entry.tracks.push(asTrack(t as Track));
      map.set(key, entry);
    }
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [played, history]);

  const artists = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ name: string; cover?: string }> = [];
    for (const t of tracks) {
      const name = t.artistName?.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({ name, cover: t.coverUrl });
    }
    return out.slice(0, 10);
  }, [tracks]);

  const currentTrack = current ? asTrack(current) : null;
  const currentLiked = current ? liked[current.id] !== undefined : false;

  function playOne(track: Track) {
    const playable = (queue.find((q) => q.id === track.id) ??
      played.find((p) => p.id === track.id) ??
      history.find((h) => h.id === track.id) ??
      current) as Playable | null;
    if (playable) playTrack(playable, tracks as unknown as Playable[]);
  }

  function submitSearch() {
    const q = query.trim();
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
  }

  const title = (id: ViewId) =>
    id === "home"
      ? "Home"
      : id === "favorites"
        ? "Favorites"
        : id === "albums"
          ? "Albums"
          : id === "local"
            ? "My files"
            : id === "history"
              ? "History"
              : id === "queue"
                ? "Playback queue"
                : id === "playlists"
                  ? "Playlists"
                  : "Settings";

  const subtitle = (id: ViewId) =>
    id === "home"
      ? "Your music, uninterrupted"
      : id === "favorites"
        ? `${favorites.length} tracks saved`
        : id === "albums"
          ? `${albums.length} albums`
          : id === "local"
            ? "Tracks stored on this device"
            : id === "history"
              ? `${played.length} recently played`
              : id === "queue"
                ? `${queue.length} tracks`
                : id === "playlists"
                  ? "Collections you own"
                  : "Make SYNQ yours";

  return (
    <div className="melo-app">
      {/* ---------- titlebar ---------- */}
      <div className="melo-titlebar">
        <div className="melo-titlebar-logo">
          <span className="dot" />
          melo
        </div>
        <div className="melo-titlebar-actions">
          <button
            type="button"
            className="melo-window-btn"
            title="Lyrics"
            aria-label="Lyrics"
            onClick={() => setPanelOpen((v) => !v)}
          >
            <Music2 size={14} />
          </button>
          <button type="button" className="melo-window-btn" title="Minimize">
            <span style={{ width: 10, height: 2, background: "currentColor" }} />
          </button>
          <button type="button" className="melo-window-btn" title="Maximize">
            <span
              style={{
                width: 10,
                height: 10,
                border: "1.5px solid currentColor",
                borderRadius: 2,
              }}
            />
          </button>
          <button
            type="button"
            className="melo-window-btn close"
            title="Close"
            onClick={() => window.history.back()}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* ---------- top nav ---------- */}
      <div className="melo-topnav">
        <div className="melo-search">
          <Search size={18} style={{ opacity: 0.55 }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") submitSearch();
            }}
            placeholder="Search tracks, artists, or albums..."
            aria-label="Search"
            autoComplete="off"
          />
          {query && (
            <button
              type="button"
              className="melo-icon-btn"
              title="Clear"
              aria-label="Clear search"
              onClick={() => setQuery("")}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="melo-platform" role="group" aria-label="Music source">
          {PLATFORMS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={platform === p.id ? "active" : ""}
              aria-pressed={platform === p.id}
              onClick={() => setPlatform(p.id)}
            >
              <span style={{ fontSize: 11, fontWeight: 700 }}>
                {p.id === "soundcloud" ? "SC" : p.id === "youtube" ? "YT" : "YTM"}
              </span>
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ---------- workspace ---------- */}
      <div className={`melo-workspace${panelOpen ? "" : " panel-closed"}`}>
        <nav className="melo-rail" aria-label="Primary">
          {NAV.map(({ id, label, icon: Icon }) => {
            const count =
              id === "favorites"
                ? favorites.length
                : id === "queue"
                  ? queue.length
                  : id === "history"
                    ? played.length
                    : id === "albums"
                      ? albums.length
                      : 0;
            return (
              <button
                key={id}
                type="button"
                className={`melo-rail-item${view === id ? " active" : ""}`}
                title={label}
                aria-label={label}
                aria-pressed={view === id}
                onClick={() => setView(id)}
              >
                <Icon size={21} />
                {count > 0 && <span className="melo-rail-badge">{count}</span>}
              </button>
            );
          })}
          <div className="melo-rail-divider" />
          <button
            type="button"
            className="melo-rail-item"
            title="Audio presets"
            aria-label="Audio presets"
            onClick={() => navigate("/settings")}
          >
            <Sparkles size={20} />
          </button>
          <div className="melo-rail-spacer" />
          <button
            type="button"
            className={`melo-rail-item${view === "settings" ? " active" : ""}`}
            title="Settings"
            aria-label="Settings"
            onClick={() => setView("settings")}
          >
            <Settings size={20} />
          </button>
        </nav>

        <main className="melo-main" data-app-scroll>
          {view !== "settings" && (
            <div className="melo-view-head">
              <div>
                <h2>{title(view)}</h2>
                <span className="melo-view-sub">{subtitle(view)}</span>
              </div>
              {view === "favorites" && favorites.length > 0 && (
                <button
                  type="button"
                  className="melo-pill primary"
                  onClick={() => playListOrdered(favorites[0] as unknown as Playable, favorites as unknown as Playable[])}
                >
                  <Play size={14} /> Play all
                </button>
              )}
              {view === "queue" && queue.length > 0 && (
                <button
                  type="button"
                  className="melo-pill"
                  onClick={() => usePlayerStore.setState({ queue: [], queueIndex: -1 })}
                >
                  Clear queue
                </button>
              )}
            </div>
          )}

          {view === "home" && (
            <>
              <section className="melo-section">
                <div className="melo-section-head">
                  <Sparkles size={16} />
                  <h3>For you</h3>
                  <div className="spacer" />
                  <button
                    type="button"
                    className="melo-icon-btn"
                    title="Refresh wave"
                    aria-label="Refresh wave"
                    onClick={() => setView("home")}
                  >
                    <RefreshCw size={16} />
                  </button>
                  <button
                    type="button"
                    className="melo-pill primary"
                    onClick={() => {
                      if (tracks[0]) playOne(tracks[0]);
                    }}
                  >
                    <Play size={13} /> Radio
                  </button>
                </div>
                {tracks.length === 0 ? (
                  <div className="melo-empty">
                    <strong>Nothing here yet</strong>
                    <span>Play a track and it will start shaping your wave.</span>
                    <button
                      type="button"
                      className="melo-pill primary"
                      onClick={() => navigate("/search")}
                    >
                      Find music
                    </button>
                  </div>
                ) : (
                  <div className="melo-carousel">
                    {tracks.slice(0, 12).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className="melo-card"
                        onClick={() => playOne(t)}
                      >
                        <Cover track={t} className="melo-art" />
                        <span className="melo-card-title">{t.title}</span>
                        <span className="melo-card-sub">{t.artistName}</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {played.length > 0 && (
                <section className="melo-section">
                  <div className="melo-section-head">
                    <Clock3 size={16} />
                    <h3>Jump back in</h3>
                  </div>
                  <div className="melo-carousel">
                    {played.slice(0, 12).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className="melo-card"
                        onClick={() =>
                          playTrack(p as unknown as Playable, played as unknown as Playable[])
                        }
                      >
                        <Cover track={asTrack(p as unknown as Track)} className="melo-art" />
                        <span className="melo-card-title">{p.title}</span>
                        <span className="melo-card-sub">{p.artistName}</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {artists.length > 0 && (
                <section className="melo-section">
                  <div className="melo-section-head">
                    <Heart size={16} />
                    <h3>Favorite artists</h3>
                  </div>
                  <div className="melo-carousel">
                    {artists.map((a) => (
                      <button
                        key={a.name}
                        type="button"
                        className="melo-card"
                        onClick={() =>
                          navigate(`/artist/${encodeURIComponent(a.name)}`)
                        }
                      >
                        {a.cover ? (
                          <div className="melo-art" style={{ borderRadius: 999 }}>
                            <img src={a.cover} alt="" />
                          </div>
                        ) : (
                          <div className="melo-art" style={{ borderRadius: 999 }}>
                            <Music2 size={20} />
                          </div>
                        )}
                        <span className="melo-card-title">{a.name}</span>
                        <span className="melo-card-sub">Artist</span>
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {view === "favorites" &&
            (favorites.length === 0 ? (
              <div className="melo-empty">
                <strong>No favorite tracks yet</strong>
                <span>
                  Click the heart icon on any song to save it.
                </span>
              </div>
            ) : (
              <div className="melo-list">
                {favorites.map((t, i) => (
                  <TrackRow
                    key={t.id}
                    track={t}
                    index={i}
                    playing={current?.id === t.id}
                    liked
                    onSelect={() =>
                      playListOrdered(t as unknown as Playable, favorites as unknown as Playable[])
                    }
                    onToggleLike={() => toggleLike(t.id)}
                  />
                ))}
              </div>
            ))}

          {view === "albums" &&
            (albums.length === 0 ? (
              <div className="melo-empty">
                <strong>No saved albums yet</strong>
                <span>Albums appear here as you listen.</span>
              </div>
            ) : (
              <div className="melo-carousel" style={{ gridAutoColumns: "190px" }}>
                {albums.map((a) => (
                  <button
                    key={a.name}
                    type="button"
                    className="melo-card"
                    onClick={() =>
                      playListOrdered(a.tracks[0] as unknown as Playable, a.tracks as unknown as Playable[])
                    }
                  >
                    <Cover track={a.tracks[0]} className="melo-art" />
                    <span className="melo-card-title">{a.name}</span>
                    <span className="melo-card-sub">{a.artist}</span>
                  </button>
                ))}
              </div>
            ))}

          {view === "local" && (
            <div className="melo-empty">
              <strong>No local tracks in library yet</strong>
              <span>Downloaded tracks are cached and play without a connection.</span>
              <button
                type="button"
                className="melo-pill primary"
                onClick={() => navigate("/downloads")}
              >
                <Download size={14} /> Add files
              </button>
            </div>
          )}

          {view === "history" &&
            (played.length === 0 ? (
              <div className="melo-empty">
                <strong>No recently played tracks</strong>
                <span>Your listening history will show up here.</span>
              </div>
            ) : (
              <div className="melo-list">
                {played.map((p, i) => (
                  <TrackRow
                    key={`${p.id}-${p.at}`}
                    track={asTrack(p as unknown as Track)}
                    index={i}
                    playing={current?.id === p.id}
                    liked={liked[p.id] !== undefined}
                    onSelect={() =>
                      playTrack(p as unknown as Playable, played as unknown as Playable[])
                    }
                    onToggleLike={() => toggleLike(p.id)}
                  />
                ))}
              </div>
            ))}

          {view === "queue" &&
            (queue.length === 0 ? (
              <div className="melo-empty">
                <strong>Queue is empty</strong>
                <span>Play a track to start.</span>
              </div>
            ) : (
              <div className="melo-list">
                {queue.map((t, i) => (
                  <TrackRow
                    key={`${t.id}-${i}`}
                    track={asTrack(t)}
                    index={i}
                    playing={current?.id === t.id}
                    liked={liked[t.id] !== undefined}
                    onSelect={() => playTrack(t, queue)}
                    onToggleLike={() => toggleLike(t.id)}
                  />
                ))}
              </div>
            ))}

          {view === "playlists" && (
            <div className="melo-empty">
              <strong>Your playlists live in SYNQ</strong>
              <span>Open the library to create, import and share playlists.</span>
              <button
                type="button"
                className="melo-pill primary"
                onClick={() => navigate("/playlists")}
              >
                <ListMusic size={14} /> Open playlists
              </button>
            </div>
          )}

          {view === "settings" && (
            <div className="melo-settings">
              <div className="melo-view-head" style={{ padding: "14px 10px 6px" }}>
                <div>
                  <h2>Settings</h2>
                  <span className="melo-view-sub">Make SYNQ yours</span>
                </div>
              </div>

              <div className="melo-settings-group">
                <h3>Appearance</h3>
                <div className="melo-setting">
                  <div className="melo-setting-text">
                    <strong>Theme mode</strong>
                    <span>Dark, light, or follow the system</span>
                  </div>
                  <div className="melo-seg">
                    {["dark", "light", "system"].map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={themeMode === m ? "on" : ""}
                        onClick={() => setThemeMode(m)}
                      >
                        {m[0].toUpperCase() + m.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="melo-setting">
                  <div className="melo-setting-text">
                    <strong>Performance mode</strong>
                    <span>Turn off the expensive visual effects</span>
                  </div>
                  <button
                    type="button"
                    className={`melo-switch${performanceMode ? " on" : ""}`}
                    role="switch"
                    aria-checked={performanceMode}
                    aria-label="Performance mode"
                    onClick={togglePerformanceMode}
                  />
                </div>
                <div className="melo-setting">
                  <div className="melo-setting-text">
                    <strong>Motion</strong>
                    <span>Full, reduced, or off</span>
                  </div>
                  <div className="melo-seg">
                    {ANIMATION_LEVELS.map((level) => (
                      <button
                        key={level}
                        type="button"
                        className={animationLevel === level ? "on" : ""}
                        onClick={() => setAnimationLevel(level)}
                      >
                        {ANIMATION_LEVEL_META[level].label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="melo-settings-group">
                <h3>Lyrics</h3>
                <div className="melo-setting">
                  <div className="melo-setting-text">
                    <strong>Lyrics source</strong>
                    <span>Where line and word timings come from</span>
                  </div>
                  <div className="melo-seg">
                    {LYRICS_SOURCES.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className={lyricsSource === id ? "on" : ""}
                        onClick={() => setLyricsSource(id)}
                      >
                        {LYRICS_SOURCE_META[id].label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="melo-settings-group">
                <h3>Integrations</h3>
                <div className="melo-setting">
                  <div className="melo-setting-text">
                    <strong>Discord Rich Presence</strong>
                    <span>Show what you&apos;re listening to on your profile</span>
                  </div>
                  <button
                    type="button"
                    className={`melo-switch${discordPresence ? " on" : ""}`}
                    role="switch"
                    aria-checked={discordPresence}
                    aria-label="Discord Rich Presence"
                    onClick={toggleDiscordPresence}
                  />
                </div>
              </div>

              <div className="melo-settings-group">
                <h3>Advanced</h3>
                <div className="melo-setting">
                  <div className="melo-setting-text">
                    <strong>Full SYNQ settings</strong>
                    <span>EQ, imports, storage, downloads and everything else</span>
                  </div>
                  <button
                    type="button"
                    className="melo-pill"
                    onClick={() => navigate("/settings")}
                  >
                    Open
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>

        {/* ---------- right panel ---------- */}
        <aside className="melo-panel" aria-label="Now playing and lyrics">
          <div className="melo-panel-head">
            <div className="melo-seg">
              <button
                type="button"
                className={lyricsMode === "word" ? "on" : ""}
                onClick={() => setLyricsMode("word")}
              >
                Word
              </button>
              <button
                type="button"
                className={lyricsMode === "line" ? "on" : ""}
                onClick={() => setLyricsMode("line")}
              >
                Line
              </button>
            </div>
            <div className="grow" />
            <button
              type="button"
              className="melo-icon-btn"
              title="Fullscreen karaoke"
              aria-label="Fullscreen karaoke"
              onClick={() => usePlayerStore.getState().setFullscreen(true)}
            >
              <Maximize2 size={16} />
            </button>
            <button
              type="button"
              className="melo-icon-btn"
              title="Close panel"
              aria-label="Close panel"
              onClick={() => setPanelOpen(false)}
            >
              <X size={16} />
            </button>
          </div>

          {currentTrack ? (
            <>
              <Cover track={currentTrack} className="melo-panel-art" />
              <div className="melo-panel-meta">
                <h3>{currentTrack.title}</h3>
                <span>{currentTrack.artistName}</span>
              </div>
            </>
          ) : (
            <div className="melo-empty" style={{ margin: "10px 16px" }}>
              <strong>No track playing</strong>
              <span>Select a track to listen</span>
            </div>
          )}

          <div className="melo-lyrics" id="lyrics-container">
            {!currentTrack ? null : lyricsLoading ? (
              <p style={{ color: "var(--m-faint)", fontSize: 13 }}>Loading lyrics…</p>
            ) : lines && lines.length > 0 ? (
              lines.map((line, i) =>
                line.blank ? (
                  <span key={`b-${i}`} className="melo-lyric blank">
                    ·
                  </span>
                ) : (
                  <button
                    key={`${i}-${line.t}`}
                    type="button"
                    className={`melo-lyric${i === activeIndex ? " active" : ""}${
                      lyricsMode === "line" ? "" : ""
                    }`}
                    onClick={() => seek(line.t)}
                  >
                    {line.text}
                  </button>
                ),
              )
            ) : (
              <p style={{ color: "var(--m-faint)", fontSize: 13 }}>
                No lyrics for this track yet.
              </p>
            )}
          </div>
        </aside>
      </div>

      {/* ---------- playbar ---------- */}
      <footer className="melo-playbar">
        <div className="melo-playbar-left">
          {currentTrack ? (
            <Cover track={currentTrack} className="melo-playbar-art" />
          ) : (
            <div className="melo-playbar-art">
              <Music2 size={20} />
            </div>
          )}
          <div className="melo-playbar-meta">
            <strong>{currentTrack?.title ?? "No track playing"}</strong>
            <span>{currentTrack?.artistName ?? "Select a track to listen"}</span>
          </div>
          <button
            type="button"
            className={`melo-icon-btn${currentLiked ? " liked" : ""}`}
            title="Favorite"
            aria-label="Favorite"
            disabled={!currentTrack}
            onClick={() => currentTrack && toggleLike(currentTrack.id)}
          >
            <Heart size={16} fill={currentLiked ? "currentColor" : "none"} />
          </button>
          <button
            type="button"
            className="melo-icon-btn"
            title="Download track"
            aria-label="Download track"
            onClick={() => currentTrack && navigate("/downloads")}
          >
            <Download size={16} />
          </button>
          <button
            type="button"
            className="melo-icon-btn"
            title="Copy share link"
            aria-label="Copy share link"
            onClick={() => currentTrack && navigate(`/t/${currentTrack.id}`)}
          >
            <Share2 size={16} />
          </button>
        </div>

        <div className="melo-playbar-center">
          <div className="melo-transport">
            <button
              type="button"
              className={`melo-icon-btn${shuffle ? " on" : ""}`}
              title="Shuffle"
              aria-label="Shuffle"
              onClick={cycleShuffle}
            >
              <Shuffle size={17} />
            </button>
            <button
              type="button"
              className="melo-icon-btn"
              title="Previous"
              aria-label="Previous"
              onClick={prev}
            >
              <SkipBack size={19} />
            </button>
            <button
              type="button"
              className="melo-play"
              title="Play or pause"
              aria-label={isPlaying ? "Pause" : "Play"}
              onClick={togglePlay}
            >
              {isPlaying ? <Pause size={21} /> : <Play size={21} />}
            </button>
            <button
              type="button"
              className="melo-icon-btn"
              title="Next"
              aria-label="Next"
              onClick={next}
            >
              <SkipForward size={19} />
            </button>
            <button
              type="button"
              className={`melo-icon-btn${repeat !== "off" ? " on" : ""}`}
              title={`Repeat: ${repeat}`}
              aria-label={`Repeat: ${repeat}`}
              onClick={cycleRepeat}
            >
              <Repeat size={16} />
            </button>
          </div>
          <div className="melo-scrub">
            <span>{fmt(currentTime)}</span>
            <input
              type="range"
              className="melo-range"
              min={0}
              max={Math.max(duration, 0.01)}
              step={0.1}
              value={Math.min(currentTime, duration || 0)}
              aria-label="Seek"
              onChange={(e) => seek(Number(e.target.value))}
            />
            <span>{fmt(duration)}</span>
          </div>
        </div>

        <div className="melo-playbar-right">
          <button
            type="button"
            className="melo-icon-btn"
            title="Toggle lyrics"
            aria-label="Toggle lyrics"
            onClick={() => setPanelOpen((v) => !v)}
          >
            <Music2 size={17} />
          </button>
          <button
            type="button"
            className="melo-icon-btn"
            title="Audio"
            aria-label="Audio"
            onClick={() => navigate("/settings")}
          >
            <Sparkles size={17} />
          </button>
          <div className="melo-volume">
            <button
              type="button"
              className="melo-icon-btn"
              title="Mute or unmute"
              aria-label={muted ? "Unmute" : "Mute"}
              onClick={toggleMute}
            >
              {muted || volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <input
              type="range"
              className="melo-range"
              min={0}
              max={1}
              step={0.01}
              value={muted ? 0 : volume}
              aria-label="Volume"
              onChange={(e) => setVolume(Number(e.target.value))}
            />
          </div>
        </div>
      </footer>
    </div>
  );
}
