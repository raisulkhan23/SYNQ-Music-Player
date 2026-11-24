# Melo — Complete Reverse-Engineering Blueprint

> Source: local read-only checkout `D:\melo` (MIT, `hakosworld-blip/melo`, package v43.0.0).
> Renderer: `src/renderer/index.html` (3,537 lines), `app.js` (22,159), `styles.css` (9,155),
> `melo-theme.css` (739), `welcome.html` (2,429). Android is a separate Java surface.

This is the behavioural contract for the SYNQ redesign: every surface, control, piece of
copy and interaction the Melo renderer exposes, so the port is built and audited against
the source rather than from memory.

---

## 1. Information architecture

Single window: titlebar, top nav, three columns, fixed playbar.

```
titlebar  (drag · mini lyrics · mini player · minimize/maximize/close)
top nav   search box (left/centre/right) · platform switch YouTube / YouTube Music / SoundCloud
sidebar   Home · Favorites · Albums · My files · History · Queue · presets · playlists · Settings
content   discover · favorites · albums · local · history · queue · playlist · album · artist · settings
right     artwork + lyrics (word/line · edit · sync · translate · fullscreen karaoke)
playbar   artwork/meta/fav/edit/download/share · shuffle/prev/play/next/repeat · scrubber · visualizer/lyrics/audio/volume
```

Views are `section.content-view`; exactly one has `.active`. A click on
`button.nav-item[data-view]` swaps the active section and moves `#nav-active-indicator`.
There is no URL routing — the current view is memory, not the address bar.

### Sidebar navigation

- `nav-discover` → `discover` — "Home"
- `nav-favorites` → `favorites` — "Favorites"
- `nav-albums` → `albums` — "Albums"
- `nav-local` → `local` — "My files"
- `nav-history` → `history` — "History"
- `nav-queue` → `queue` — "Queue"
- `nav-settings` → `settings` — "Settings"
- `nav-settings` → `settings` — "Settings"

Rail extras: `btn-toggle-presets-drawer`, `btn-toggle-playlists-drawer` each open
`#rail-drawer` (`#presets-container`, `#playlists-list`), plus `btn-new-playlist` and
`btn-close-rail-drawer`. Favorites, albums, local, history and queue carry count badges.

### Presets drawer (`#presets-container`)

`btn-toggle-presets-drawer` opens the rail drawer with melo's six shipped presets
(Default, Speed up (orig pitch), Speed up, Slowed + reverb, Nightcore, Distortion)
followed by the listener's saved ones. Each chip applies a full sound snapshot
(speed, tape speed, pitch, reverb, distortion, output gain, echo, EQ) through the
existing audio setters. The lit chip is remembered in `melo_active_preset` and
clears for good once the sound moves off it. Saved presets are full snapshots in
`devsize_custom_presets`; save, rename and delete use melo's `save-preset-modal`,
`rename-preset-modal` and `delete-preset-modal` copy.

Saved chips can be dragged into a new order. Only the saved ones move: the six
shipped presets stay fixed at the head of the list. The reordered array is written
back to `devsize_custom_presets` on release, so the order survives a reload.
Assumption: the reference is a desktop app, so the drag is wired to mouse and pen
pointers only — a touch drag would fight the drawer's own scrolling.

`melo_smooth_presets` ("Smooth preset transitions") ships on. With it on, a
preset press glides the sound over 400 ms instead of jumping: rate, pitch,
reverb, distortion, echo, output gain and all ten EQ bands interpolate to the
preset's snapshot, and only the final frame is persisted (the glide itself
writes no storage). SYNQ's two rate sliders share one deck rate, so the glide
hands the deck to the slider the preset uses at frame zero, starting from the
rate that is audible now — moving between the preserving and tape controls
never doubles up and never jumps the rate. A hidden tab cannot animate frames,
so a preset pressed there lands immediately rather than crawling for a second.
Assumption: the reference's easing is linear over its 400 ms; that is what this
glide uses.

### Playlists drawer (`#playlists-list`)

The same `#rail-drawer`, second mode. Both sections stay mounted, as in the
reference, which keeps `#presets-container` and `#playlists-list` inside one
drawer; the active one is swapped with a 160 ms opacity / 220 ms translate fade —
presets leaves upward and playlists enters from below when its toggle is pressed,
and the reverse on the way back. The section carries its own header ("Playlists",
`btn-new-playlist`, `btn-close-rail-drawer`), a loading line while the query
resolves, the rows (name + song count, opening that playlist's detail view), and
a "no playlists yet" empty state. Signed out there are no server playlists to
list, so the drawer says that instead of pretending the account is empty.

### Platform switch

`button.platform-btn[data-platform]` — `youtube`, `ytmusic`, `soundcloud`; exactly one
`.active`. The choice persists and decides which provider search and row actions use.

---

## 2. Global chrome

### Titlebar

- `btn-mini-lyrics` — Lyrics
- `btn-mini-player` — Compact mini player
- `btn-minimize` — Minimize
- `btn-maximize` — Maximize
- `btn-close` — Close

### Top search

- `#search-input` — "Search tracks, artists, or albums..."
- `#search-icon-btn` submits, `#search-clear-btn` clears; typing swaps the main area to
  `#search-results-container` (artist card + albums row + `#search-tracks-list`).

### Right panel

- `btn-lyrics-mode` — Toggle line mode
- `btn-close-right-panel` — Close panel
- `btn-right-panel-art` — Change cover/banner for this track
- `btn-add-custom-lyrics` — Edit lyrics
- `btn-sync-lyrics` — Sync lyrics
- `btn-translate-lyrics` — Translate lyrics
- `btn-tv-karaoke` — Fullscreen karaoke
- `#right-panel-cover`, `#right-panel-fallback`, `#vinyl-overlay`; `#right-panel-title`,
  `#right-panel-artist`; `#lyrics-container`; resizable via `#panel-resize-edge`.

### Playbar

- `btn-toggle-fav` — Favorite
- `btn-edit-current-track` — Edit track title and artist
- `btn-playbar-more` — Download track
- `btn-playbar-share` — Copy share link
- `btn-shuffle` — Shuffle
- `btn-prev` — Previous
- `btn-play-pause` — Play or pause
- `btn-next` — Next
- `btn-repeat` — Repeat
- `btn-toggle-lyrics-panel` — Toggle lyrics
- `btn-open-settings` — Audio
- `btn-volume-mute` — Mute or unmute
- `volume-slider` — range

---

## 3. Content views

### `view-discover`

Headings: "For you"; "Home"; "Trending now"; "Favorite artists"

| id | element | copy / hint |
| --- | --- | --- |
| `btn-refresh-vibe` | button | title "Refresh wave" |
| `btn-play-my-wave` | button |  |
| `btn-regen-mixes` | button | title "Regenerate mixes" |

### `view-favorites`

Headings: "Favorites"

| id | element | copy / hint |
| --- | --- | --- |
| `favorites-sort` | select | title "Sort favorites" |
| `favorites-sort-trigger` | button |  |
| `favorites-search-input` | input | placeholder "Search favorites..." |

### `view-albums`


### `view-local`

Headings: "My files"

| id | element | copy / hint |
| --- | --- | --- |
| `btn-add-local-files` | button |  |
| `local-search-input` | input | placeholder "Search my files..." |
| `btn-add-local-files-empty` | button |  |

### `view-history`

Headings: "History"

| id | element | copy / hint |
| --- | --- | --- |
| `btn-clear-history` | button |  |

### `view-queue`

Headings: "Playback queue"

| id | element | copy / hint |
| --- | --- | --- |
| `btn-clear-queue` | button |  |

### `view-playlist-detail`

Headings: "Playlist title"

| id | element | copy / hint |
| --- | --- | --- |
| `btn-back-playlists` | button | title "Back" |
| `btn-play-playlist` | button |  |
| `playlist-sort` | select | title "Sort playlist" |
| `playlist-sort-trigger` | button |  |
| `btn-download-playlist` | button | title "Download all songs" |
| `btn-export-playlist` | button | title "Export as JSON" |
| `btn-delete-playlist` | button | title "Delete playlist" |
| `playlist-search-input` | input | placeholder "Search in playlist..." |

### `view-album`

Headings: "Album title"

| id | element | copy / hint |
| --- | --- | --- |
| `btn-back-album` | button | title "Back" |
| `album-detail-artist` | button |  |
| `btn-play-album` | button |  |
| `btn-save-album` | button | title "Save album" |
| `btn-dm-like` | button | title "I like this mix" |
| `btn-dm-dislike` | button | title "Not my taste" |

### `view-artist`

Headings: "Artist"; "Popular Songs"; "Albums"

| id | element | copy / hint |
| --- | --- | --- |
| `btn-back-artist` | button | title "Back" |
| `btn-artist-follow` | button |  |
| `btn-artist-bio-more` | button |  |
| `artist-tab-tracks` | button |  |
| `artist-tab-albums` | button |  |
| `btn-play-artist-tracks` | button |  |
| `btn-artist-tracks-toggle` | button |  |

### `view-settings`

Headings: "Settings"

| id | element | copy / hint |
| --- | --- | --- |
| `ui-lang-trigger` | button |  |
| `ui-lang-search` | input | placeholder "Search language..." |
| `btn-hide-titlebar` | button |  |
| `settings-slider-scale` | input |  |
| `slider-font-scale` | input |  |
| `font-opt-google` | button |  |
| `font-opt-sf` | button |  |
| `font-opt-system` | button |  |
| `icon-pack-trigger` | button |  |
| `select-search-pos` | select |  |
| `search-pos-trigger` | button |  |
| `select-engine-api` | select |  |
| `engine-api-trigger` | button |  |
| `btn-compact-engine-btns` | button |  |
| `btn-hide-engine-btns` | button |  |
| `slider-corner-radius` | input |  |
| `btn-reset-ui-alpha` | button |  |
| `slider-ui-alpha` | input |  |
| `btn-reset-text-alpha` | button |  |
| `slider-text-alpha` | input |  |
| `btn-no-hand-cursor` | button |  |
| `btn-bar-wave` | button |  |
| `slider-bar-viz-opacity` | input |  |
| `slider-bar-viz-sens` | input |  |
| `slider-bar-viz-smooth` | input |  |
| `btn-viz-connected` | button |  |
| `toggle-m3-cover` | button |  |
| `toggle-m3-hero-covers` | button |  |
| `toggle-explicit-tag` | button |  |
| `btn-tvk-visualizer-setting` | button |  |
| `btn-tvk-visualizer-lyrics-setting` | button |  |
| `slider-tvk-vis-opacity-setting` | input |  |
| `slider-viz-smooth` | input |  |
| `slider-viz-sens` | input |  |
| `btn-perf-mode` | button |  |
| `btn-add-theme` | button |  |
| `btn-plugins-folder` | button |  |
| `btn-plugins-reload` | button |  |
| `btn-add-plugin` | button |  |
| `palette-style-trigger` | button |  |
| `settings-custom-color-input` | input |  |
| `slider-theme-hue` | input |  |
| `slider-theme-intensity` | input |  |
| `btn-intensity-bg` | button |  |
| `slider-theme-brightness` | input |  |
| `btn-configure-mesh` | button |  |
| `slider-mesh-brightness` | input |  |
| `btn-highlight-buttons` | button |  |
| `btn-pick-custom-home-icon` | button |  |
| `btn-toggle-track-banners` | button |  |
| `btn-choose-banner-media` | button |  |
| `btn-reset-banner-media` | button |  |
| `select-banner-fit` | select |  |
| `banner-fit-trigger` | button |  |
| `slider-banner-blur` | input |  |
| `slider-banner-opacity` | input |  |
| `slider-banner-fade` | input |  |
| `btn-choose-custom-bg` | button |  |
| `btn-remove-custom-bg` | button |  |
| `slider-bg-opacity` | input |  |

_…55 more controls in this view._

---

## 4. Modals, sheets and overlays

Each `modal-backdrop` is a full-screen scrim with a centred Material 3 card, closed by
the scrim, a close button, or Escape.

- `cache-modal` — "Clear Cache"
- `audio-settings-modal` — "Audio"
- `rename-track-modal` — "Edit track info"
- `artist-bio-modal` — "Artist"
- `save-preset-modal` — "Save preset"
- `delete-preset-modal` — "Delete preset"
- `delete-playlist-modal` — "Delete playlist"
- `lang-restart-modal` — "Restart required"
- `mesh-customizer-modal` — "Mesh gradient"
- `tools-install-modal` — "Required tools"
- `rename-preset-modal` — "Rename preset"
- `create-playlist-modal` — "Create playlist"
- `spotify-import-modal` — "Import from Spotify"
- `apple-import-modal` — "Import from Apple Music"
- `link-import-modal` — "Import from link"
- `add-to-playlist-modal` — "Add to playlist"
- `clear-offline-modal` — "Clear offline library"
- `track-art-modal` — "Customize track art"
- `shortcuts-modal` — "Keyboard shortcuts"
- `download-modal` — "Download track"
- `custom-lyrics-modal` — "Custom lyrics editor"
- `update-modal` — "Update available"
- `sync-mode-overlay`
- `lastfm-modal` — "Last.fm Scrobbling"

Transient surfaces: `#rail-drawer`, `#right-panel`, `#track-loading-overlay`, `#tvk-panel`
(TV karaoke), `#ambient-glow-backdrop`, `#backdrop-blur-layer`, particle/CRT/grain overlays,
and the toast stack.

---

## 5. Settings tree

**All setting rows captured (131):**

- Interface language
- Hide top titlebar
- UI scale
- Font scale
- Interface font
- Icon style
- Position of searchbar
- Search engine
- Compact engine buttons
- Hide engine buttons
- Corner radius
- Interface opacity
- Text opacity
- No-Hand cursor
- Show wave visualizer in bottom bar
- Playbar visualizer position
- Playbar visualizer opacity
- Playbar visualizer sensitivity
- Playbar visualizer smoothness
- Connected liquid visualizer
- Shaped cover in the bottom bar
- Shaped covers in Now Playing & Karaoke
- Show explicit tag [E] on tracks
- Visualizer in full karaoke mode
- Visualizer with lyrics
- Visualizer opacity
- Visualizer smoothness
- Visualizer sensitivity
- Performance mode
- Theme mode
- Palette style
- Accent color
- Hue
- Intensity
- Apply intensity to background
- Brightness
- Mesh gradient brightness
- Highlight buttons
- App icon on Home button
- Enable banners
- Track banners
- Banner media
- Banner fit
- Banner blur
- Banner opacity
- Banner fade
- Background media
- Opacity
- Blur
- Cover background
- Cover background brightness
- Show artists in search
- Show My files tab
- Show Albums tab
- Smooth preset transitions
- Save sound settings
- Wavy progress bar
- Progress bar knob
- Progress bar background
- Crossfade
- Stream timeout
- Lyrics translation
- Translation language
- Auto-translate
- Lyrics animation
- Lyrics animation speed
- Lyrics source
- Word-by-word source
- Word mode style
- Gradient tightness
- Discord Rich Presence
- Last.fm Scrobbling
- Show artist in Discord status
- Spotify
- YouTube
- YouTube Music
- SoundCloud
- Apple Music
- Yandex Music
- JSON Playlist
- Clear cache
- Required tools
- Offline library
- Music folder
- Download folder
- Export all playlists (JSON)
- Import playlists (JSON)
- Export melo account (.rfacc)
- Import melo account (.rfacc)
- Minimize to tray on close
- Capture media keys (Windows)
- Allow multiple instances
- Online lyrics lookup
- Karaoke word highlighting
- Auto-scroll synced lyrics
- Background mesh gradient
- Mesh follows theme intensity
- Mesh color from current cover
- Lower interface opacity for backgrounds
- Clip effects to panels
- Albums
- Ambient light on home page
- Gradients & glow on Playlists, Artists, and Albums
- My Wave recommendations
- Jump back in
- Favorite artists
- Home layout
- Reduce motion
- Connected audio editor
- CSS editor
- melo
- Keyboard shortcuts
- Diagnostics
- Logs
- Sleep timer
- High Quality
- Vocal Clarity
- High-End Air
- Bass Depth
- Normalize volume
- Speed
- Speed (pitch)
- Pitch
- Volume gain
- Reverb
- Distortion
- Echo
- 10-band Equalizer
- Cover
- Banner
- Custom banner effects

Notable behaviours:

- Theme: dark/light/system, accent, hue, intensity, brightness, palette style, mesh gradient
  customiser, background media with fit/blur/opacity/fade, cover-derived background.
- Interface: language, hide titlebar, UI/font scale, font, icon pack, search position/engine,
  compact/hidden engine buttons, radius, opacity, text opacity, cursor, visualizers,
  shaped covers, explicit tag, performance and reduced motion.
- Playback: sound-settings save, wavy progress, knob, progress bg, crossfade, stream timeout,
  translation/source/word source/word style/animation, Discord, Last.fm, media keys, tray.
- Library/import: Spotify, YouTube, YouTube Music, SoundCloud, Apple Music, Yandex, JSON;
  music/download folders; export/import playlists and account.
- Data: clear cache (animated modal with audio/web size bars), offline library, logs,
  diagnostics, required tools. About: version, credits, update check.

---

## 6. Onboarding (`welcome.html`)

First-run document: brand intro, animated logo, feature cards, language and theme pickers,
account import (`.rfacc`), privacy copy, and a "Get started" path into the main window.

---

## 7. Behaviour map

### Navigation
- Sidebar click → activate the view, move the indicator; no URL change.
- Back buttons on playlist/album/artist return to the previous list.
- Search typing replaces discover content; clearing restores it.
- Row click → `playTrack(track, list)`; row menu → queue, playlist, download, art, rename.

### Library
- Heart on a row or playbar toggles favourite; badges recount.
- Favorites sort: manual / date added newest / oldest.
- Playlist: play all, sort, download all, export JSON, delete, rename, description.
- Album: play, save, artist link, daily-mix thumbs.
- Artist: follow, about expand, Tracks/Albums tabs, play popular, show all.
- My files: add files (native picker), search, empty-state add.
- History: clear all. Queue: clear, reorder, remove, jump.

### Playback / lyrics
- Playbar always mounted; right panel follows the current track.
- Lyrics fetched by title/artist/duration; line and word timings; click a line to seek.
- Edit → custom editor; Sync → tap-to-sync; Translate → target language; TV karaoke → panel.
- Word/Line mode persists; auto-scroll follows the active line.

---

## 8. SYNQ mapping

| Melo surface | SYNQ today | Redesign action |
| --- | --- | --- |
| Discover / Home | `/home`, `/discover` | Rebuild with Melo sections + copy |
| Favorites | `/liked` | Rename, add sort |
| Albums | `/albums` | Keep data, Melo grid |
| My files | `/downloads` + local library | Merge |
| History | `/recent` | Rename, clear action |
| Queue | queue sheet | Promote to view, keep sheet |
| Playlists | `/playlists` | Keep data, rail drawer |
| Artist / Album | `/artist`, `/album` | Restyle, keep data |
| Settings | `/settings` | Rebuild groups |
| Right panel / karaoke | `RightPanel`, `FullscreenPlayer` | Restyle, word/line |
| Playbar | `PlayerBar` | Restyle to Melo chrome |
| Platform switch | `searchSource` | Add YouTube Music semantics |

---

## 9. Copy inventory

- No favorite tracks yet. Click the heart icon on any song to save it.
- No local tracks in library yet.
- No recently played tracks.
- Queue is empty. Play a track to start.
- Search tracks, artists, or albums...
- Search favorites...
- Search my files...
- Search in playlist...
- No track playing
- Select a track to listen
- Add files
- Clear history
- Clear queue
- Play
- Download all
- Export as JSON
- Manual order
- Date added (newest)
- Date added (oldest)
- Try one of these
- Do you like these tracks?

---

_Generated from the Melo renderer; the port is tracked against this on `redesign/melo-reference`._