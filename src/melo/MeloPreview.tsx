import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import { useNavigate } from "react-router";
import {
  Clock3,
  Disc3,
  Download,
  FolderOpen,
  Heart,
  Home,
  Keyboard,
  ListMusic,
  ListPlus,
  Maximize2,
  MoreHorizontal,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Settings,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  clearPlayHistory,
  readPlayHistory,
  subscribePlayHistory,
  usePlayerStore,
} from "@/store/player";
import { useAuthGate } from "@/store/authGate";
import type { Playable } from "@/lib/playable";
import { useShellStore } from "@/lib/shell";
import { useTrackLyrics } from "@/components/player/useTrackLyrics";
import {
  getWallpaperKey,
  getWallpaperUrl,
  saveWallpaperLibraryFile,
  wallpaperMarker,
} from "@/lib/wallpaperStorage";
import { buildTrackShareUrl } from "@/lib/shareLink";
import { downloadTargetId } from "@/lib/downloadAuth";
import { requestAuthorizedDownload } from "@/lib/authorizedDownload";
import { useArtistCatalog } from "@/hooks/useArtistCatalog";
import {
  asTrack,
  EMPTY_COPY,
  fmt,
  groupAlbums,
  playableFor,
  uniqueTracks,
  type AlbumTarget,
  type Track,
} from "./meloData";
import {
  Artwork,
  ArtistDetailView,
  AlbumDetailView,
  PlaylistDetailView,
  PlaylistGrid,
  type MeloActions,
} from "./MeloDetail";
import {
  AddToPlaylistDialog,
  ConfirmDialog,
  DownloadDialog,
  LyricsSourceDialog,
  PlaylistNameDialog,
  ShareDialog,
  ShortcutsDialog,
  ArtistBioDialog,
  type PlaylistSummary,
} from "./MeloDialogs";
import {
  MeloEmpty,
  MeloMenu,
  MeloToaster,
  type MeloMenuItem,
  type MeloTone,
  type MeloToast as ToastEntry,
} from "./MeloModal";
import { MeloAudioSheet, type MeloAudioTab } from "./MeloAudio";
import { CompactMiniIcon, MeloMiniPlayer } from "./MeloMini";
import {
  MeloSettingsSheet,
  type MeloBannerPrefs,
  type MeloSettingsCategory,
} from "./MeloSettings";
import "./melo.css";

/**
 * Melo — the redesign surface.
 *
 * A faithful Material 3 shell built from the reverse-engineering blueprint in
 * `docs/melo-reverse-engineering.md`: titlebar, search + platform switch, icon
 * rail, content views, right lyrics panel and a fixed playbar.
 *
 * The detail views and dialogs are real: they read SYNQ's Convex playlists and
 * artist catalogue, and they write through SYNQ's own mutations and store. No
 * second data layer, and no button that only looks like a button.
 *
 * Mounted at `/melo` so the redesign can be reviewed without touching the
 * existing shell; promoting it is a router + navigation decision, not a
 * rewrite.
 */

type ViewId =
  | "home"
  | "favorites"
  | "albums"
  | "local"
  | "history"
  | "queue"
  | "playlists"
  | "settings";

type Detail =
  | { kind: "playlist"; id: string }
  | { kind: "album"; album: AlbumTarget }
  | { kind: "artist"; name: string };

type Dialog =
  | { kind: "add-to-playlist"; track: Track }
  | {
      kind: "playlist-name";
      mode: "create" | "rename";
      playlistId?: string;
      initialName: string;
    }
  | { kind: "confirm-delete-playlist"; playlistId: string; name: string }
  | { kind: "confirm-clear-queue" }
  | { kind: "confirm-clear-history" }
  | { kind: "share"; track: Track }
  | { kind: "download"; track: Track }
  | { kind: "bio"; name: string }
  | { kind: "lyrics" }
  | { kind: "shortcuts" }
  | null;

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

/**
 * Melo remembers whether mini lyrics were on in `melo_mini_lyrics`, and the
 * compact window turns them back on when it opens. Same key, same `'1'`/`'0'`.
 */
function readMiniLyrics(): boolean {
  try {
    return localStorage.getItem("melo_mini_lyrics") === "1";
  } catch {
    return false;
  }
}

function shuffleCopy(list: Playable[]): Playable[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function TrackRow({
  track,
  index,
  playing,
  liked,
  onSelect,
  onToggleLike,
  onAddToQueue,
  onMenu,
}: {
  track: Track;
  index: number;
  playing: boolean;
  liked: boolean;
  onSelect: () => void;
  onToggleLike: () => void;
  onAddToQueue: () => void;
  onMenu: (at: { x: number; y: number }) => void;
}) {
  return (
    <div
      className={`melo-row${playing ? " playing" : ""}`}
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
        onMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <span className="melo-row-index">{playing ? "▶" : index + 1}</span>
      <Artwork url={track.coverUrl} className="melo-row-art" size={20} />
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
          title={liked ? "Remove from favorites" : "Add to favorites"}
          aria-label={liked ? "Remove from favorites" : "Add to favorites"}
          onClick={(event) => {
            event.stopPropagation();
            onToggleLike();
          }}
        >
          <Heart size={16} fill={liked ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          className="melo-icon-btn"
          title="Add to queue"
          aria-label="Add to queue"
          onClick={(event) => {
            event.stopPropagation();
            onAddToQueue();
          }}
        >
          <ListPlus size={16} />
        </button>
        <button
          type="button"
          className="melo-icon-btn"
          title="More actions"
          aria-label="More actions"
          onClick={(event) => {
            event.stopPropagation();
            const rect = event.currentTarget.getBoundingClientRect();
            onMenu({ x: rect.right - 232, y: rect.bottom + 4 });
          }}
        >
          <MoreHorizontal size={17} />
        </button>
      </div>
    </div>
  );
}

/**
 * The shared track menu's contents.
 *
 * Built outside the component so it is a pure function of the values it is
 * given — the row menus, the header menus and the queue all render the same
 * list, and none of them can quietly depend on a ref.
 */
function buildTrackMenuItems(args: {
  track: Track;
  playable: Playable | null;
  isLiked: boolean;
  playlistId?: string;
  queueIndex?: number;
  tracks: Track[];
  playNow: () => void;
  playNext: (playable: Playable) => void;
  addToQueue: (playable: Playable) => void;
  toggleLike: () => void;
  openAddToPlaylist: () => void;
  openShare: () => void;
  openDownload: () => void;
  openArtist: () => void;
  openAlbum: (album: AlbumTarget) => void;
  removeFromPlaylist: (playlistId: string) => void;
  removeFromQueue: (index: number) => void;
}): MeloMenuItem[] {
  const { track, playable } = args;
  const base: MeloMenuItem[] = [
    {
      id: "play",
      label: "Play now",
      icon: Play,
      disabled: !playable,
      onSelect: args.playNow,
    },
    {
      id: "next",
      label: "Play next",
      icon: SkipForward,
      disabled: !playable,
      onSelect: () => {
        if (playable) args.playNext(playable);
      },
    },
    {
      id: "queue",
      label: "Add to queue",
      icon: ListPlus,
      disabled: !playable,
      onSelect: () => {
        if (playable) args.addToQueue(playable);
      },
    },
    {
      id: "like",
      label: args.isLiked ? "Remove from favorites" : "Add to favorites",
      icon: Heart,
      onSelect: args.toggleLike,
    },
    {
      id: "playlist",
      label: "Add to playlist",
      icon: Plus,
      onSelect: args.openAddToPlaylist,
    },
    {
      id: "share",
      label: "Share",
      icon: Share2,
      onSelect: args.openShare,
    },
    {
      id: "download",
      label: "Download",
      icon: Download,
      onSelect: args.openDownload,
    },
    {
      id: "artist",
      label: "Go to artist",
      icon: Music2,
      onSelect: args.openArtist,
    },
    ...(track.albumName
      ? [
          {
            id: "album",
            label: "Go to album",
            icon: Disc3,
            onSelect: () =>
              args.openAlbum({
                title: track.albumName as string,
                artistName: track.artistName,
                coverUrl: track.coverUrl,
                tracks: args.tracks.filter(
                  (row) => row.albumName === track.albumName,
                ),
              }),
          } satisfies MeloMenuItem,
        ]
      : []),
  ];

  const playlistId = args.playlistId;
  const queueSlot = args.queueIndex;
  return [
    ...base,
    ...(playlistId
      ? [
          {
            id: "remove-from-playlist",
            label: "Remove from this playlist",
            icon: Trash2,
            danger: true,
            onSelect: () => args.removeFromPlaylist(playlistId),
          } satisfies MeloMenuItem,
        ]
      : []),
    ...(queueSlot !== undefined
      ? [
          {
            id: "remove-from-queue",
            label: "Remove from queue",
            icon: Trash2,
            danger: true,
            onSelect: () => args.removeFromQueue(queueSlot),
          } satisfies MeloMenuItem,
        ]
      : []),
  ];
}

/** The shell paints itself from `--m-accent`; these are the tints SYNQ's
 * accent setting already offers, expressed as the space-separated RGB triples
 * the token expects. "auto" falls back to the shell's brass until a track
 * palette arrives. */
const ACCENT_RGB: Record<string, string> = {
  auto: "214 197 160",
  lime: "203 244 143",
  violet: "167 139 250",
  blue: "96 165 250",
  rose: "251 113 133",
  amber: "251 191 36",
  teal: "45 212 191",
  orange: "251 146 60",
};

function clampPref(raw: string | null, fallback: number, min: number, max: number) {
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** Melo's background-media row drives SYNQ's wallpaper: the same stored file,
 * opacity and blur the main shell reads, so both surfaces agree after reload. */
function readBannerPrefs(): MeloBannerPrefs {
  return {
    opacity: clampPref(localStorage.getItem("ss.wallpaperOpacity"), 100, 20, 100),
    blur: clampPref(localStorage.getItem("ss.wallpaperBlurAmount"), 0, 0, 40),
  };
}

export default function MeloPreview() {
  const navigate = useNavigate();

  const current = usePlayerStore((s) => s.current);
  const queue = usePlayerStore((s) => s.queue);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  // While a deck-owned track resolves its stream (an EQ preset needs the deck,
  // which cannot start until the URL is in hand) there is no sound yet. Say so
  // instead of leaving a pause icon over a silent, apparently frozen bar.
  const isBuffering = usePlayerStore((s) => s.isBuffering);
  const starting = isBuffering && !isPlaying;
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
  const addToQueue = usePlayerStore((s) => s.addToQueue);
  const insertInQueue = usePlayerStore((s) => s.insertInQueue);
  const removeFromQueue = usePlayerStore((s) => s.removeFromQueue);
  const clearQueue = usePlayerStore((s) => s.clearQueue);

  const lyricsSource = usePlayerStore((s) => s.lyricsSource);
  const setLyricsSource = usePlayerStore((s) => s.setLyricsSource);
  const setSearchSource = useShellStore((s) => s.setSearchSource);
  const accentTheme = usePlayerStore((s) => s.accentTheme);
  const wallpaper = usePlayerStore((s) => s.wallpaper);
  const wallpaperRef = usePlayerStore((s) => s.wallpaperRef);
  const wallpaperType = usePlayerStore((s) => s.wallpaperType);
  const setWallpaper = usePlayerStore((s) => s.setWallpaper);
  const setWallpaperSessionOnly = usePlayerStore(
    (s) => s.setWallpaperSessionOnly,
  );

  const { isAuthenticated } = useConvexAuth();
  const playlists = useQuery(api.playlists.myPlaylists) as
    | PlaylistSummary[]
    | undefined;
  const createPlaylist = useMutation(api.playlists.create);
  const renamePlaylist = useMutation(api.playlists.rename);
  const removePlaylist = useMutation(api.playlists.remove);
  const addPlaylistTrack = useMutation(api.playlists.addTrack);
  const removePlaylistTrack = useMutation(api.playlists.removeTrack);
  const authorizeDownload = useAction(api.downloads.authorizeDownload);

  const [view, setView] = useState<ViewId>("home");
  const [detailStack, setDetailStack] = useState<Detail[]>([]);
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<PlatformId>(readPlatform);
  const [panelOpen, setPanelOpen] = useState(true);
  // The compact player is Melo's mini window: the reference hides the whole
  // shell and shows only the 380×160 surface. It is entered from the
  // titlebar, or by leaving the now-playing panel, and leaves the shell's
  // playbar to the compact surface while it is up.
  const [miniOpen, setMiniOpen] = useState(false);
  const [miniLyricsOn, setMiniLyricsOn] = useState(readMiniLyrics);
  // Below 1120px melo.css hides the now-playing panel outright, so "open the
  // lyrics panel" has to hand over to the compact surface instead of
  // toggling a panel nobody can see.
  const [panelDisplayable, setPanelDisplayable] = useState(
    () => !window.matchMedia("(max-width: 1120px)").matches,
  );
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1120px)");
    const sync = () => setPanelDisplayable(!mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const [lyricsMode, setLyricsMode] = useState<"word" | "line">("word");
  // Melo's Audio button opens a sheet over the app rather than leaving the
  // page. The sheet is mounted per open, so it always starts on the tab that
  // asked for it and re-reads the engine's failure flag.
  const [audioTab, setAudioTab] = useState<MeloAudioTab | null>(null);
  // Settings follows the same model: mounted per open, starting on the
  // category that asked for it, closed back to the shell you came from.
  const [settingsCategory, setSettingsCategory] =
    useState<MeloSettingsCategory | null>(null);
  const [bannerPrefs, setBannerPrefsState] = useState(readBannerPrefs);

  // The menu's contents are built when it opens, not on every render: they
  // depend on the row's liked state and the moment's queue position, and a
  // menu is a one-shot snapshot of both.
  const [menu, setMenu] = useState<{
    items: MeloMenuItem[];
    label: string;
    x: number;
    y: number;
  } | null>(null);
  const [playlistMenu, setPlaylistMenu] = useState<{
    playlist: { _id: string; name: string };
    x: number;
    y: number;
  } | null>(null);

  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [downloadStatus, setDownloadStatus] = useState<string>();
  const [pendingAdd, setPendingAdd] = useState<Track | null>(null);
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const toastId = useRef(0);

  const detail = detailStack[detailStack.length - 1] ?? null;

  const played = useSyncExternalStore(
    subscribePlayHistory,
    readPlayHistory,
    readPlayHistory,
  );

  const pushToast = useCallback((text: string, tone: MeloTone = "info") => {
    const id = (toastId.current += 1);
    setToasts((list) => [...list.slice(-2), { id, text, tone }]);
    window.setTimeout(() => {
      setToasts((list) => list.filter((entry) => entry.id !== id));
    }, 4200);
  }, []);

  // Wallpapers picked in an earlier session are persisted as an IndexedDB
  // marker, not a URL, so the runtime slot has to be re-resolved on entry.
  useEffect(() => {
    const key = getWallpaperKey(wallpaperRef);
    if (!key || wallpaper) return;
    let alive = true;
    void getWallpaperUrl(key)
      .then((url) => {
        if (alive && url) setWallpaperSessionOnly(url, wallpaperType);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [wallpaperRef, wallpaper, wallpaperType, setWallpaperSessionOnly]);

  const setBannerPrefs = useCallback((patch: Partial<MeloBannerPrefs>) => {
    setBannerPrefsState((previous) => {
      const next = { ...previous, ...patch };
      localStorage.setItem("ss.wallpaperOpacity", String(next.opacity));
      localStorage.setItem("ss.wallpaperBlurAmount", String(next.blur));
      return next;
    });
  }, []);

  const chooseWallpaper = useCallback(
    async (file: File) => {
      try {
        const record = await saveWallpaperLibraryFile(file);
        const url = await getWallpaperUrl(record.key);
        if (!url) throw new Error("wallpaper url unavailable");
        setWallpaper(
          url,
          record.type.startsWith("video/") ? "video" : "image",
          wallpaperMarker(record.key),
        );
        localStorage.setItem("ss.wallpaperEnabled", "1");
        pushToast("Background media updated", "success");
      } catch {
        pushToast("That image could not be stored", "error");
      }
    },
    [pushToast, setWallpaper],
  );

  const clearWallpaper = useCallback(() => {
    setWallpaper(null);
    pushToast("Background media removed", "info");
  }, [pushToast, setWallpaper]);

  const {
    lines,
    synced: lyricsSynced,
    activeIndex,
    loading: lyricsLoading,
  } = useTrackLyrics(true, panelOpen || miniLyricsOn);

  const bioName = dialog?.kind === "bio" ? dialog.name : "";
  const bioCatalog = useArtistCatalog(bioName);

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

  const tracks = useMemo<Track[]>(() => {
    const out: Track[] = [];
    if (current) out.push(asTrack(current));
    for (const item of queue) out.push(asTrack(item));
    for (const item of played) out.push(asTrack(item as unknown as Playable));
    for (const item of history) out.push(asTrack(item));
    return uniqueTracks(out);
  }, [current, queue, played, history]);

  /** Everything the store already knows how to play, for id lookups. */
  const pool = useMemo<Playable[]>(
    () => [
      ...(current ? [current] : []),
      ...queue,
      ...(played as unknown as Playable[]),
      ...history,
    ],
    [current, queue, played, history],
  );

  const favorites = useMemo(
    () => tracks.filter((track) => liked[track.id] !== undefined),
    [tracks, liked],
  );

  const albums = useMemo(
    () => groupAlbums([...played, ...history] as unknown as Track[]),
    [played, history],
  );

  const artists = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ name: string; cover?: string }> = [];
    for (const track of tracks) {
      const name = track.artistName?.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push({ name, cover: track.coverUrl });
    }
    return out.slice(0, 10);
  }, [tracks]);

  const currentTrack = current ? asTrack(current) : null;

  /** Leaving now-playing hands the player to Melo's compact surface. */
  const closeNowPlaying = useCallback(() => {
    setPanelOpen(false);
    if (current) setMiniOpen(true);
  }, [current]);

  const toggleNowPlaying = useCallback(() => {
    if (!panelDisplayable) {
      setPanelOpen(false);
      if (current) setMiniOpen(true);
      return;
    }
    if (panelOpen) {
      setPanelOpen(false);
      if (current) setMiniOpen(true);
    } else {
      setPanelOpen(true);
      setMiniOpen(false);
    }
  }, [panelDisplayable, panelOpen, current]);

  /** Maximize / compact restore the shell and return to now-playing. */
  const expandMini = useCallback(() => {
    setMiniOpen(false);
    setPanelOpen(true);
  }, []);

  const toggleMiniLyrics = useCallback(() => {
    setMiniLyricsOn((on) => {
      const next = !on;
      try {
        localStorage.setItem("melo_mini_lyrics", next ? "1" : "0");
      } catch {
        /* storage blocked */
      }
      return next;
    });
  }, []);
  const currentLiked = current ? liked[current.id] !== undefined : false;

  const openAlbum = useCallback((album: AlbumTarget) => {
    setDetailStack((stack) => [...stack, { kind: "album", album }]);
  }, []);

  const openArtist = useCallback((name: string) => {
    setDetailStack((stack) => [...stack, { kind: "artist", name }]);
  }, []);

  const playPlayable = useCallback(
    (track: Playable, list: Playable[], doShuffle = false) => {
      const ordered = doShuffle ? shuffleCopy(list) : list;
      const first =
        ordered.find((item) => item.id === track.id) ?? ordered[0] ?? track;
      playListOrdered(first, ordered.length > 0 ? ordered : [track]);
    },
    [playListOrdered],
  );

  const playOne = useCallback(
    (track: Track) => {
      const playable = playableFor(track, pool);
      if (!playable) {
        pushToast(`"${track.title}" has no playable source yet`, "error");
        return;
      }
      const list = tracks
        .map((row) => playableFor(row, pool))
        .filter((row): row is Playable => row !== null);
      playPlayable(playable, list.length > 0 ? list : [playable]);
    },
    [playPlayable, pool, pushToast, tracks],
  );

  const requireAccount = useCallback(() => {
    if (isAuthenticated) return true;
    // SYNQ's own deferred-auth prompt: it explains why, and returns the visitor
    // to this page after signing in.
    useAuthGate.getState().request("library", null);
    return false;
  }, [isAuthenticated]);

  const openTrackMenu = (
    track: Track,
    at: { x: number; y: number },
    context?: { playlistId?: string; queueIndex?: number },
  ) => {
    setMenu({
      x: at.x,
      y: at.y,
      label: `${track.title} actions`,
      items: buildTrackMenuItems({
        track,
        playable: playableFor(track, pool),
        isLiked: liked[track.id] !== undefined,
        playlistId: context?.playlistId,
        queueIndex: context?.queueIndex,
        tracks,
        playNow: () => playOne(track),
        playNext: (playable) => {
          insertInQueue(playable, Math.max(0, queueIndex + 1));
          pushToast(`"${track.title}" plays next`, "success");
        },
        addToQueue: (playable) => {
          addToQueue(playable);
          pushToast(`Added "${track.title}" to the queue`, "success");
        },
        toggleLike: () => toggleLike(track.id),
        openAddToPlaylist: () =>
          setDialog({ kind: "add-to-playlist", track }),
        openShare: () => setDialog({ kind: "share", track }),
        openDownload: () => {
          setDownloadStatus(undefined);
          setDialog({ kind: "download", track });
        },
        openArtist: () => openArtist(track.artistName),
        openAlbum: (album) => openAlbum(album),
        removeFromPlaylist: (playlistId) =>
          void handleRemoveFromPlaylist(playlistId, track.id),
        removeFromQueue: (index) => removeFromQueue(index),
      }),
    });
  };

  const actions: MeloActions = {
    playPlayable,
    isLiked: (id) => liked[id] !== undefined,
    toggleLike: (track) => toggleLike(track.id),
    addToQueue: (track) => {
      addToQueue(track);
      pushToast(`Added "${track.title}" to the queue`, "success");
    },
    openMenu: (track, at, context) => openTrackMenu(track, at, context),
    openArtist,
    openAlbum,
    openAddToPlaylist: (track) => {
      setPendingAdd(null);
      setDialog({ kind: "add-to-playlist", track });
    },
    openShare: (track) => setDialog({ kind: "share", track }),
    openDownload: (track) => {
      setDownloadStatus(undefined);
      setDialog({ kind: "download", track });
    },
    openArtistBio: (name) => setDialog({ kind: "bio", name }),
    toast: pushToast,
  };

  function submitSearch() {
    const value = query.trim();
    if (value) navigate(`/search?q=${encodeURIComponent(value)}`);
  }

  /* ---------------- playlist mutations ---------------- */

  async function handleCreatePlaylist(name: string) {
    if (!requireAccount()) return;
    setBusy(true);
    try {
      const id = await createPlaylist({ name });
      if (pendingAdd) {
        const playable = playableFor(pendingAdd, pool);
        await addPlaylistTrack({
          playlistId: id,
          trackId: pendingAdd.id,
          detail: pendingAdd.title,
          track: {
            id: pendingAdd.id,
            title: pendingAdd.title,
            artist: pendingAdd.artistName || "Unknown artist",
            album: pendingAdd.albumName || undefined,
            coverUrl: pendingAdd.coverUrl ?? "",
            duration: pendingAdd.duration ?? 0,
            youtubeId: pendingAdd.youtubeId || playable?.youtubeId || undefined,
          },
        });
        pushToast(`Created "${name}" with "${pendingAdd.title}"`, "success");
      } else {
        pushToast(`Created "${name}"`, "success");
      }
      setPendingAdd(null);
      setDialog(null);
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : "Could not create the playlist",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRenamePlaylist(playlistId: string, name: string) {
    if (!requireAccount()) return;
    setBusy(true);
    try {
      await renamePlaylist({
        playlistId: playlistId as Id<"playlists">,
        name,
      });
      pushToast(`Renamed to "${name}"`, "success");
      setDialog(null);
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : "Could not rename the playlist",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePlaylist(playlistId: string, name: string) {
    if (!requireAccount()) return;
    setBusy(true);
    try {
      await removePlaylist({ playlistId: playlistId as Id<"playlists"> });
      pushToast(`Deleted "${name}"`, "success");
      setDetailStack([]);
      setDialog(null);
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : "Could not delete the playlist",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleAddToPlaylist(playlistId: string, name: string) {
    const track = dialog?.kind === "add-to-playlist" ? dialog.track : null;
    if (!track) return;
    if (!requireAccount()) return;
    setBusy(true);
    try {
      const playable = playableFor(track, pool);
      await addPlaylistTrack({
        playlistId: playlistId as Id<"playlists">,
        trackId: track.id,
        detail: track.title,
        track: {
          id: track.id,
          title: track.title,
          artist: track.artistName || "Unknown artist",
          album: track.albumName || undefined,
          coverUrl: track.coverUrl ?? "",
          duration: track.duration ?? 0,
          youtubeId: track.youtubeId || playable?.youtubeId || undefined,
        },
      });
      pushToast(`Added "${track.title}" to ${name}`, "success");
      setDialog(null);
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : "Could not add the track",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveFromPlaylist(playlistId: string, trackId: string) {
    try {
      await removePlaylistTrack({
        playlistId: playlistId as Id<"playlists">,
        trackId,
      });
      pushToast("Removed from the playlist", "success");
    } catch (error) {
      pushToast(
        error instanceof Error ? error.message : "Could not remove the track",
        "error",
      );
    }
  }

  /* ---------------- download + export ---------------- */

  const downloadOne = useCallback(
    async (track: Track): Promise<boolean> => {
      const playable = playableFor(track, pool);
      if (!playable) {
        setDownloadStatus("This track has no source SYNQ can save.");
        return false;
      }
      const target = downloadTargetId(
        playable.id,
        playable.jamendoId,
        playable.soundcloudId,
      );
      if (!target) {
        setDownloadStatus(
          "SYNQ isn't licensed to distribute this track as a file.",
        );
        return false;
      }
      const result = await requestAuthorizedDownload(
        authorizeDownload as unknown as Parameters<
          typeof requestAuthorizedDownload
        >[0],
        target,
        playable.jamendoId ? { storageKey: playable.id } : undefined,
      );
      if (result.started) {
        setDownloadStatus("Download started. The app saves it.");
        return true;
      }
      setDownloadStatus(result.refusal.message);
      return false;
    },
    [authorizeDownload, pool],
  );

  async function handleDownloadCurrent(track: Track) {
    setBusy(true);
    setDownloadStatus(undefined);
    try {
      const started = await downloadOne(track);
      pushToast(
        started
          ? `Downloading "${track.title}"`
          : "That track can't be downloaded",
        started ? "success" : "error",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadAll(list: Track[]) {
    if (!requireAccount()) return;
    setBusy(true);
    let started = 0;
    try {
      for (const track of list.slice(0, 40)) {
        // Sequential on purpose: the native queue is a queue.
        if (await downloadOne(track)) started += 1;
      }
      pushToast(
        started > 0
          ? `Queued ${started} of ${list.length} tracks`
          : "None of these tracks can be downloaded",
        started > 0 ? "success" : "info",
      );
    } finally {
      setBusy(false);
    }
  }

  function handleExport(name: string, list: Track[]) {
    const payload = {
      name,
      exportedAt: new Date().toISOString(),
      tracks: list.map((track) => ({
        title: track.title,
        artist: track.artistName,
        album: track.albumName ?? null,
        duration: track.duration ?? 0,
        ...(track.youtubeId ? { youtubeId: track.youtubeId } : {}),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${name.replace(/[^\w\-. ]+/g, "-") || "playlist"}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    pushToast(`Exported "${name}"`, "success");
  }

  /* ---------------- menus ---------------- */

  const playlistMenuItems: MeloMenuItem[] = playlistMenu
    ? [
        {
          id: "open",
          label: "Open playlist",
          icon: Music2,
          onSelect: () =>
            setDetailStack([
              { kind: "playlist", id: playlistMenu.playlist._id },
            ]),
        },
        {
          id: "rename",
          label: "Rename",
          icon: Pencil,
          onSelect: () =>
            setDialog({
              kind: "playlist-name",
              mode: "rename",
              playlistId: playlistMenu.playlist._id,
              initialName: playlistMenu.playlist.name,
            }),
        },
        {
          id: "delete",
          label: "Delete",
          icon: Trash2,
          danger: true,
          onSelect: () =>
            setDialog({
              kind: "confirm-delete-playlist",
              playlistId: playlistMenu.playlist._id,
              name: playlistMenu.playlist.name,
            }),
        },
      ]
    : [];

  /* ---------------- share ---------------- */

  const shareTrack = dialog?.kind === "share" ? dialog.track : null;
  const shareUrl = useMemo(() => {
    if (!shareTrack) return "";
    const origin = window.location.origin;
    const playable = playableFor(shareTrack, pool) ?? playableFor(shareTrack);
    return playable
      ? buildTrackShareUrl(origin, playable)
      : `${origin}/t/${encodeURIComponent(shareTrack.id)}`;
  }, [pool, shareTrack]);

  /* ---------------- view copy ---------------- */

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
                  ? `${playlists?.length ?? 0} collections`
                  : "Make SYNQ yours";

  return (
    <div
      className="melo-app"
      data-wallpaper={wallpaper ? "on" : undefined}
      data-mini={miniOpen ? "on" : undefined}
      style={
        {
          "--m-accent": ACCENT_RGB[accentTheme] ?? ACCENT_RGB.auto,
          ...(wallpaper
            ? {
                "--melo-wallpaper": `url("${wallpaper}")`,
                "--melo-wallpaper-opacity": String(bannerPrefs.opacity / 100),
                "--melo-wallpaper-blur": `${bannerPrefs.blur}px`,
              }
            : {}),
        } as CSSProperties
      }
    >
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
            title="Keyboard shortcuts"
            aria-label="Keyboard shortcuts"
            onClick={() => setDialog({ kind: "shortcuts" })}
          >
            <Keyboard size={14} />
          </button>
          <button
            type="button"
            className="melo-window-btn"
            title="Lyrics"
            aria-label="Lyrics"
            onClick={toggleNowPlaying}
          >
            <Music2 size={14} />
          </button>
          <button
            type="button"
            className="melo-window-btn"
            title="Compact mini player"
            aria-label="Compact mini player"
            aria-pressed={miniOpen}
            onClick={() => {
              setPanelOpen(false);
              setMiniOpen(true);
            }}
          >
            <CompactMiniIcon />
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
                      : id === "playlists"
                        ? (playlists?.length ?? 0)
                        : 0;
            return (
              <button
                key={id}
                type="button"
                className={`melo-rail-item${view === id ? " active" : ""}`}
                title={label}
                aria-label={label}
                aria-pressed={view === id}
                onClick={() => {
                  setView(id);
                  setDetailStack([]);
                }}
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
            onClick={() => setAudioTab("eq")}
          >
            <Sparkles size={20} />
          </button>
          <div className="melo-rail-spacer" />
          <button
            type="button"
            className={`melo-rail-item${settingsCategory ? " active" : ""}`}
            title="Settings"
            aria-label="Settings"
            aria-haspopup="dialog"
            onClick={() => setSettingsCategory("interface")}
          >
            <Settings size={20} />
          </button>
        </nav>

        <main className="melo-main" data-app-scroll>
          {detail ? (
            <>
              {detail.kind === "playlist" ? (
                <PlaylistDetailView
                  key={detail.id}
                  playlistId={detail.id}
                  actions={actions}
                  onBack={() => setDetailStack((stack) => stack.slice(0, -1))}
                  onRename={(name) =>
                    setDialog({
                      kind: "playlist-name",
                      mode: "rename",
                      playlistId: detail.id,
                      initialName: name,
                    })
                  }
                  onDelete={() =>
                    setDialog({
                      kind: "confirm-delete-playlist",
                      playlistId: detail.id,
                      name:
                        playlists?.find((p) => p._id === detail.id)?.name ??
                        "this playlist",
                    })
                  }
                  onDownloadAll={(list) => void handleDownloadAll(list)}
                  onExport={handleExport}
                />
              ) : detail.kind === "album" ? (
                <AlbumDetailView
                  album={detail.album}
                  actions={actions}
                  onBack={() => setDetailStack((stack) => stack.slice(0, -1))}
                />
              ) : (
                <ArtistDetailView
                  name={detail.name}
                  actions={actions}
                  onBack={() => setDetailStack((stack) => stack.slice(0, -1))}
                />
              )}
            </>
          ) : (
            <>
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
                      onClick={() => playOne(favorites[0])}
                    >
                      <Play size={14} /> Play all
                    </button>
                  )}
                  {view === "queue" && queue.length > 0 && (
                    <button
                      type="button"
                      className="melo-pill"
                      onClick={() => setDialog({ kind: "confirm-clear-queue" })}
                    >
                      Clear queue
                    </button>
                  )}
                  {view === "history" && played.length > 0 && (
                    <button
                      type="button"
                      className="melo-pill"
                      onClick={() => setDialog({ kind: "confirm-clear-history" })}
                    >
                      Clear history
                    </button>
                  )}
                  {view === "playlists" && (
                    <button
                      type="button"
                      className="melo-pill primary"
                      onClick={() => {
                        // The name can be typed before signing in; the account
                        // prompt comes at submit, where it can explain itself.
                        setPendingAdd(null);
                        setDialog({
                          kind: "playlist-name",
                          mode: "create",
                          initialName: "",
                        });
                      }}
                    >
                      <Plus size={14} /> New playlist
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
                          const seed = tracks[0]
                            ? playableFor(tracks[0], pool)
                            : null;
                          if (seed) {
                            playPlayable(seed, pool, true);
                          } else {
                            pushToast("Play something first to start a radio");
                          }
                        }}
                      >
                        <Play size={13} /> Radio
                      </button>
                    </div>
                    {tracks.length === 0 ? (
                      <MeloEmpty copy={EMPTY_COPY.home}>
                        <button
                          type="button"
                          className="melo-pill primary"
                          onClick={() => navigate("/search")}
                        >
                          Find music
                        </button>
                      </MeloEmpty>
                    ) : (
                      <div className="melo-carousel">
                        {tracks.slice(0, 12).map((track) => (
                          <div key={track.id} className="melo-card-wrap">
                            <button
                              type="button"
                              className="melo-card"
                              onClick={() => playOne(track)}
                            >
                              <Artwork url={track.coverUrl} className="melo-art" size={22} />
                              <span className="melo-card-title">
                                {track.title}
                              </span>
                              <span className="melo-card-sub">
                                {track.artistName}
                              </span>
                            </button>
                            <button
                              type="button"
                              className="melo-icon-btn melo-card-more"
                              aria-label={`More actions for ${track.title}`}
                              title="More actions"
                              onClick={(event) => {
                                const rect =
                                  event.currentTarget.getBoundingClientRect();
                                openTrackMenu(track, {
                                  x: rect.right - 232,
                                  y: rect.bottom + 4,
                                });
                              }}
                            >
                              <MoreHorizontal size={16} />
                            </button>
                          </div>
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
                        {played.slice(0, 12).map((entry) => {
                          const track = asTrack(
                            entry as unknown as Playable,
                          );
                          return (
                            <button
                              key={`${entry.id}-${entry.at}`}
                              type="button"
                              className="melo-card"
                              onClick={() => playOne(track)}
                            >
                              <Artwork url={track.coverUrl} className="melo-art" size={22} />
                              <span className="melo-card-title">
                                {track.title}
                              </span>
                              <span className="melo-card-sub">
                                {track.artistName}
                              </span>
                            </button>
                          );
                        })}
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
                        {artists.map((artist) => (
                          <button
                            key={artist.name}
                            type="button"
                            className="melo-card"
                            onClick={() => openArtist(artist.name)}
                          >
                            {artist.cover ? (
                              <div
                                className="melo-art"
                                style={{ borderRadius: 999 }}
                              >
                                <img src={artist.cover} alt="" />
                              </div>
                            ) : (
                              <div
                                className="melo-art"
                                style={{ borderRadius: 999 }}
                              >
                                <Music2 size={20} />
                              </div>
                            )}
                            <span className="melo-card-title">
                              {artist.name}
                            </span>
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
                  <MeloEmpty copy={EMPTY_COPY.favorites} />
                ) : (
                  <div className="melo-list">
                    {favorites.map((track, index) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        index={index}
                        playing={current?.id === track.id}
                        liked
                        onSelect={() => playOne(track)}
                        onToggleLike={() => toggleLike(track.id)}
                        onAddToQueue={() => {
                          const playable = playableFor(track, pool);
                          if (!playable) {
                            pushToast("That track has no playable source", "error");
                            return;
                          }
                          addToQueue(playable);
                          pushToast(`Added "${track.title}" to the queue`, "success");
                        }}
                        onMenu={(at) => openTrackMenu(track, at)}
                      />
                    ))}
                  </div>
                ))}

              {view === "albums" &&
                (albums.length === 0 ? (
                  <MeloEmpty copy={EMPTY_COPY.albums} />
                ) : (
                  <div className="melo-release-grid">
                    {albums.map((album) => (
                      <button
                        key={`${album.title}-${album.artistName}`}
                        type="button"
                        className="melo-card"
                        onClick={() => openAlbum(album)}
                      >
                        <div className="melo-art">
                          {album.coverUrl ? (
                            <img src={album.coverUrl} alt="" loading="lazy" />
                          ) : (
                            <Disc3 size={22} />
                          )}
                        </div>
                        <span className="melo-card-title">{album.title}</span>
                        <span className="melo-card-sub">
                          {album.artistName}
                        </span>
                      </button>
                    ))}
                  </div>
                ))}

              {view === "local" && (
                <MeloEmpty copy={EMPTY_COPY.local}>
                  <button
                    type="button"
                    className="melo-pill primary"
                    onClick={() => navigate("/downloads")}
                  >
                    <Download size={14} /> Add files
                  </button>
                </MeloEmpty>
              )}

              {view === "history" &&
                (played.length === 0 ? (
                  <MeloEmpty copy={EMPTY_COPY.history} />
                ) : (
                  <div className="melo-list">
                    {played.map((entry, index) => {
                      const track = asTrack(entry as unknown as Playable);
                      return (
                        <TrackRow
                          key={`${entry.id}-${entry.at}`}
                          track={track}
                          index={index}
                          playing={current?.id === entry.id}
                          liked={liked[entry.id] !== undefined}
                          onSelect={() => playOne(track)}
                          onToggleLike={() => toggleLike(entry.id)}
                          onAddToQueue={() => {
                            const playable = playableFor(track, pool);
                            if (!playable) return;
                            addToQueue(playable);
                            pushToast(
                              `Added "${track.title}" to the queue`,
                              "success",
                            );
                          }}
                          onMenu={(at) => openTrackMenu(track, at)}
                        />
                      );
                    })}
                  </div>
                ))}

              {view === "queue" &&
                (queue.length === 0 ? (
                  <MeloEmpty copy={EMPTY_COPY.queue} />
                ) : (
                  <div className="melo-list">
                    {queue.map((item, index) => {
                      const track = asTrack(item);
                      return (
                        <TrackRow
                          key={`${item.id}-${index}`}
                          track={track}
                          index={index}
                          playing={current?.id === item.id}
                          liked={liked[item.id] !== undefined}
                          onSelect={() => playTrack(item, queue)}
                          onToggleLike={() => toggleLike(item.id)}
                          onAddToQueue={() => {
                            addToQueue(item);
                            pushToast(
                              `Added "${item.title}" to the queue`,
                              "success",
                            );
                          }}
                          onMenu={(at) =>
                            openTrackMenu(track, at, { queueIndex: index })
                          }
                        />
                      );
                    })}
                  </div>
                ))}

              {view === "playlists" && (
                <PlaylistGrid
                  playlists={playlists ?? []}
                  loading={playlists === undefined && isAuthenticated}
                  signedIn={isAuthenticated}
                  onOpen={(id) => setDetailStack([{ kind: "playlist", id }])}
                  onCreate={() => {
                    setPendingAdd(null);
                    setDialog({
                      kind: "playlist-name",
                      mode: "create",
                      initialName: "",
                    });
                  }}
                  onSignIn={() =>
                    useAuthGate.getState().request("library", null)
                  }
                  onMenu={(playlist, at) =>
                    setPlaylistMenu({ playlist, ...at })
                  }
                />
              )}

            </>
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
              onClick={closeNowPlaying}
            >
              <X size={16} />
            </button>
          </div>

          {currentTrack ? (
            <>
              <Artwork url={currentTrack.coverUrl} className="melo-panel-art" />
              <div className="melo-panel-meta">
                <h3>{currentTrack.title}</h3>
                <span>{currentTrack.artistName}</span>
              </div>
            </>
          ) : (
            <MeloEmpty
              copy={EMPTY_COPY.nowPlaying}
              style={{ margin: "10px 16px" }}
            />
          )}

          <div className="melo-lyrics" id="lyrics-container">
            {!currentTrack ? null : lyricsLoading ? (
              <p style={{ color: "var(--m-faint)", fontSize: 13 }}>
                Loading lyrics…
              </p>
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
                    className={`melo-lyric${i === activeIndex ? " active" : ""}`}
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
            <Artwork
              url={currentTrack.coverUrl}
              className="melo-playbar-art"
              size={20}
            />
          ) : (
            <div className="melo-playbar-art">
              <Music2 size={20} />
            </div>
          )}
          <div className="melo-playbar-meta">
            <strong>{currentTrack?.title ?? "No track playing"}</strong>
            <span>
              {currentTrack
                ? starting
                  ? "Starting…"
                  : currentTrack.artistName
                : "Select a track to listen"}
            </span>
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
            onClick={() =>
              currentTrack
                ? actions.openDownload(currentTrack)
                : pushToast("Nothing is playing")
            }
          >
            <Download size={16} />
          </button>
          <button
            type="button"
            className="melo-icon-btn"
            title="Share track"
            aria-label="Share track"
            onClick={() =>
              currentTrack
                ? actions.openShare(currentTrack)
                : pushToast("Nothing is playing")
            }
          >
            <Share2 size={16} />
          </button>
        </div>

        <div className="melo-playbar-center">
          <div className="melo-transport">
            <button
              type="button"
              className={`melo-icon-btn${shuffle ? " on" : ""}`}
              title={`Shuffle: ${shuffle ? "on" : "off"}`}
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
              aria-label={starting ? "Starting track" : isPlaying ? "Pause" : "Play"}
              aria-busy={starting}
              onClick={togglePlay}
            >
              {starting ? (
                <span className="melo-spinner" aria-hidden="true" />
              ) : isPlaying ? (
                <Pause size={21} />
              ) : (
                <Play size={21} />
              )}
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
            onClick={toggleNowPlaying}
          >
            <Music2 size={17} />
          </button>
          <button
            type="button"
            className="melo-icon-btn"
            title="Audio"
            aria-label="Audio"
            onClick={() => setAudioTab("speed")}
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
              {muted || volume === 0 ? (
                <VolumeX size={17} />
              ) : (
                <Volume2 size={17} />
              )}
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

      {/* ---------- mini player (Melo's compact window) ---------- */}
      {miniOpen ? (
        <MeloMiniPlayer
          track={currentTrack}
          lyrics={{
            lines,
            synced: lyricsSynced,
            loading: lyricsLoading,
            activeIndex,
          }}
          lyricsOn={miniLyricsOn}
          starting={starting}
          onToggleLyrics={toggleMiniLyrics}
          onExpand={expandMini}
          onClose={() => setMiniOpen(false)}
        />
      ) : null}

      {/* ---------- overlays ---------- */}
      {menu ? (
        <MeloMenu
          x={menu.x}
          y={menu.y}
          items={menu.items}
          label={menu.label}
          onClose={() => setMenu(null)}
        />
      ) : null}

      {playlistMenu ? (
        <MeloMenu
          x={playlistMenu.x}
          y={playlistMenu.y}
          items={playlistMenuItems}
          label="Playlist actions"
          onClose={() => setPlaylistMenu(null)}
        />
      ) : null}

      {/*
        Each dialog is mounted only while it is the active one. That is what
        gives it a fresh filter box, a fresh name field and a fresh "copied"
        state on every open — no effects copying props into state.
      */}
      {dialog?.kind === "add-to-playlist" ? (
        <AddToPlaylistDialog
          open
          onClose={() => setDialog(null)}
          track={dialog.track}
          playlists={playlists}
          busy={busy}
          onAdd={(playlistId) => {
            const name =
              playlists?.find((playlist) => playlist._id === playlistId)
                ?.name ?? "the playlist";
            void handleAddToPlaylist(playlistId, name);
          }}
          onCreateNew={() => {
            setPendingAdd(dialog.track);
            setDialog({
              kind: "playlist-name",
              mode: "create",
              initialName: "",
            });
          }}
        />
      ) : null}

      {dialog?.kind === "playlist-name" ? (
        <PlaylistNameDialog
          open
          mode={dialog.mode}
          initialName={dialog.initialName}
          busy={busy}
          onClose={() => {
            setPendingAdd(null);
            setDialog(null);
          }}
          onSubmit={(name) => {
            if (dialog.mode === "rename" && dialog.playlistId) {
              void handleRenamePlaylist(dialog.playlistId, name);
            } else {
              void handleCreatePlaylist(name);
            }
          }}
        />
      ) : null}

      {dialog?.kind === "confirm-delete-playlist" ? (
        <ConfirmDialog
          open
          title="Delete this playlist?"
          body={`"${dialog.name}" and its track list are removed. The songs stay in your library.`}
          confirmLabel="Delete playlist"
          danger
          busy={busy}
          onClose={() => setDialog(null)}
          onConfirm={() =>
            void handleDeletePlaylist(dialog.playlistId, dialog.name)
          }
        />
      ) : null}

      {dialog?.kind === "confirm-clear-queue" ? (
        <ConfirmDialog
          open
          title="Clear the queue?"
          body="Every track waiting to play is removed. The song playing now keeps playing."
          confirmLabel="Clear queue"
          danger
          onClose={() => setDialog(null)}
          onConfirm={() => {
            clearQueue();
            setDialog(null);
            pushToast("Queue cleared", "success");
          }}
        />
      ) : null}

      {dialog?.kind === "confirm-clear-history" ? (
        <ConfirmDialog
          open
          title="Clear the history?"
          body="Your recently played list is wiped. This cannot be undone."
          confirmLabel="Clear history"
          danger
          onClose={() => setDialog(null)}
          onConfirm={() => {
            clearPlayHistory();
            setDialog(null);
            pushToast("History cleared", "success");
          }}
        />
      ) : null}

      {dialog?.kind === "share" ? (
        <ShareDialog
          open
          onClose={() => setDialog(null)}
          track={dialog.track}
          url={shareUrl}
        />
      ) : null}

      {dialog?.kind === "download" ? (
        <DownloadDialog
          open
          onClose={() => {
            setDialog(null);
            setDownloadStatus(undefined);
          }}
          track={dialog.track}
          status={downloadStatus}
          busy={busy}
          onDownload={() => void handleDownloadCurrent(dialog.track)}
        />
      ) : null}

      {dialog?.kind === "bio" ? (
        <ArtistBioDialog
          open
          onClose={() => setDialog(null)}
          identity={bioCatalog.identity}
        />
      ) : null}

      {dialog?.kind === "lyrics" ? (
        <LyricsSourceDialog
          open
          onClose={() => setDialog(null)}
          value={lyricsSource}
          onChange={setLyricsSource}
        />
      ) : null}

      {audioTab ? (
        <MeloAudioSheet
          initialTab={audioTab}
          onClose={() => setAudioTab(null)}
          notify={(text) => pushToast(text, "success")}
        />
      ) : null}

      {settingsCategory ? (
        <MeloSettingsSheet
          initialCategory={settingsCategory}
          onClose={() => setSettingsCategory(null)}
          onOpenShortcuts={() => setDialog({ kind: "shortcuts" })}
          notify={pushToast}
          bannerPrefs={bannerPrefs}
          onBannerPrefs={setBannerPrefs}
          wallpaper={wallpaper}
          onChooseWallpaper={(file) => void chooseWallpaper(file)}
          onClearWallpaper={clearWallpaper}
        />
      ) : null}

      {/* After the sheet so its scrim and panel paint above it. */}
      {dialog?.kind === "shortcuts" ? (
        <ShortcutsDialog open onClose={() => setDialog(null)} />
      ) : null}

      <MeloToaster
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((list) => list.filter((entry) => entry.id !== id))
        }
      />
    </div>
  );
}
