# Melo → SYNQ parity inventory (Phase 1 + Stage log)

Reference: **`D:\melo`** — Electron 41, MIT, `hakosworld-blip/melo` (upstream of the
`hakosworld/melo` repository the brief names), HEAD `5345f7b`.
Renderer is a single-page vanilla app: `app.js` 22,159 lines, `index.html` 3,537,
`styles.css` 9,155, `audio.js` 840. Main process: `main.js`, `discord.js`,
`launcher.js`, `plugins.js`, `themes.js`, `updater.js`, `preload.js` (2,181 lines).

Target: **SYNQ** — React 19 + Vite + Convex, 26 routes, 25 pages, Electron main
process (`electron/main.cjs`, `downloads.cjs`, `tray.cjs`, `oauth-deep-link.cjs`).

This document is the implementation checklist. Statuses are **evidence-based**: a
capability is "Missing" only when the search found nothing, and "Existing" only
when the module was read. Rows marked *not audited* still need a pass; they are
listed so they cannot be silently dropped.

---

## 1. Verification of the reference

| Check | Result |
|---|---|
| `package.json` name/version | `melo` 43.0.0, MIT, `author: hakosworld-blip` |
| Git remote | `origin → hakosworld-blip/melo` (the requested `hakosworld/melo` org) |
| Renderer entry | `src/renderer/index.html` + `app.js` |
| Audio engine | `src/renderer/audio.js` (Web Audio graph) |
| Desktop integrations | `src/main/{main,updater,discord,plugins,themes,preload}.js` |

Melo was **not modified**. It was inspected from source; it was not run (its
Electron spawn would need a display session, and every feature below is
derivable from the source with certainty).

---

## 2. Melo architecture overview

- **Shell** — title bar (optionally hidden), left rail + drawer, central pane,
  right panel (`melo_right_panel_width`), persistent playbar with a background
  visualizer canvas.
- **Views** — `data-view="albums|discover|favorites|history|local|queue|settings"`
  plus home, search, artist, album, playlist surfaces rendered into the pane.
- **State** — `localStorage` only, ~130 `melo_*` keys, no store library. Audio
  settings are one JSON blob (`melo_audio_settings`).
- **Audio** — one `HTMLAudioElement` into a Web Audio graph: 3-band EQ
  (lowshelf 200Hz / peaking 1kHz / highshelf 4kHz) plus parametric bands, an HQ
  chain (bass/vocal/air biquads + waveshaper saturation), distortion, delay/echo,
  convolver reverb, master + normalization gains, and a crossfade gain.
  `preservesPitch=false` toggles tape-style speed/pitch.
- **Downloads** — `melo_download_format` (mp3 by default) with a format/bitrate
  selector; local files view; storage category in settings.
- **Desktop** — tray on close, updater, Discord RPC, plugins, custom themes,
  global media keys.

---

## 3. Feature inventory and SYNQ status

### 3.1 Shell / navigation

| Feature | Melo location | SYNQ module | Status |
|---|---|---|---|
| Three-column desktop shell | rail + pane + right panel | `layout/AppShell.tsx` | **Existing** |
| Persistent right lyrics panel | right panel | `shell/RightPanel.tsx` | **Existing** |
| Collapsible left sidebar | rail toggle | `shell/TopBar.tsx` + `lib/shell.ts` | **Existing** (fixed this session) |
| Global search + source selector | search bar | `shell/TopBar.tsx` | **Existing** (centred this session) |
| Persistent playbar w/ bg visualizer | playbar | `player/PlayerBar.tsx`, `VisualizerCanvas.tsx` | **Existing** |
| Resizable right panel | `melo_right_panel_width` | — | **Missing** |
| Hideable title bar | `hide_titlebar` | — | **Not applicable** (SYNQ keeps the native frame deliberately) |
| Tooltips everywhere | native `title`/custom | Radix tooltip | **Existing** |

### 3.2 Pages

| Feature | Melo | SYNQ | Status |
|---|---|---|---|
| Home shelves | `home` pane, `melo_home_layout` | `pages/Home.tsx` | **Existing** |
| Search (tracks/artists/albums) | search pane, `melo_search_artists` | `pages/Search.tsx` + `search/SoundCloudResults.tsx` | **Existing** |
| Favorites | `favorites` view, `devsize_favorites` | `pages/Liked.tsx` | **Existing** |
| Albums | `albums` view, `melo_saved_albums` | `pages/Albums.tsx`, `Album.tsx` | **Existing** |
| History | `history` view, `devsize_history` | `pages/Recent.tsx` | **Existing** |
| Local files | `local` view, `melo_show_local` | `pages/ImportHub.tsx` | **Partial** — deferred by design |
| Playlists | `devsize_playlists` | `pages/Playlists.tsx`, `PlaylistDetail.tsx` | **Existing** |
| Artist page | artist pane | `pages/Artist.tsx` | **Existing** (tabs) |
| Queue view | `queue` view | `player/QueuePanel.tsx` | **Existing** |
| Discover | `discover` view | `pages/Discover.tsx` | **Existing** |
| Settings | `settings` view, 10 categories | `components/settings/SettingsDialog.tsx` | **Existing** (categories differ — see 3.6) |
| Stats / Recap / Social / Admin | — (Melo has none) | `pages/{Stats,Recap,Social,Admin}.tsx` | **SYNQ-only** |

### 3.3 Playback

| Feature | Melo | SYNQ | Status |
|---|---|---|---|
| Play/pause, prev/next, seek, volume, mute | playbar | `store/player.ts` | **Existing** |
| Shuffle / repeat | `melo_shuffle`, `melo_repeat` | `store/player.ts` | **Existing** |
| Queue reorder, play-next, clear | drawer | `player/QueuePanel.tsx` | **Existing** |
| Crossfade | `melo_crossfade` | `lib/transition.ts` | **Existing** (dual-deck) |
| Gapless | — | `lib/transition.ts` | **SYNQ-only** |
| Sleep timer | settings | `lib/sleepTimer.ts` | **Existing** |
| Speed / pitch (tape) | `melo_audio_settings` | `lib/audio.ts` | **Existing** |
| Media keys in-app | — | `lib/mediaSession.ts` | **Existing** |
| Global media keys | `melo_global_media_keys` | `electron/media-keys.cjs`, `lib/desktopMediaKeys.ts` | **Existing** — opt-in, OFF by default, releases on quit |
| Mini player | `melo_mini_lyrics` | — | **Missing** |
| Persist sound settings on exit | `melo_persist_sound_settings` | always-on via store | **Not applicable** |

### 3.4 Audio customization

| Feature | Melo | SYNQ | Status |
|---|---|---|---|
| EQ | 3-band + parametric bands | **10-band** + bass/treble shelves, Q 1.1 | **Existing, exceeds reference** |
| EQ presets | preset list | `lib/audioSettings.ts` presets | **Existing** |
| HQ / enhancer chain | bass/vocal/air + saturation | `lib/audio.ts` enhancer (harmonic/air/depth) | **Existing** |
| Distortion | waveshaper | `lib/audio.ts` cubic soft-clip | **Existing** |
| Echo / delay | delay + feedback | `lib/audio.ts` echo tap | **Existing** |
| Reverb | convolver | `lib/audio.ts` synthetic impulse | **Existing** |
| Normalization | `melo_audio_normalize` | RMS −18 dBFS + limiter | **Existing** |
| Volume gain | master gain | `volumeGain` pre-limiter | **Existing** |
| Balance / mono | — | `lib/audio.ts` | **SYNQ-only** |
| Offline render of effects for download tagging | `OfflineAudioContext` post-process | — | **Missing** (Melo bakes EQ/FX into downloaded files) |

### 3.5 Lyrics

| Feature | Melo | SYNQ | Status |
|---|---|---|---|
| Line lyrics | lyrics pane | `useTrackLyrics` | **Existing** |
| Word karaoke + gradient fill | `karaoke_words`, `melo_lyrics_word_style` | `lib/yrcParse.ts`, `RightPanel` | **Existing** |
| Lyrics source preference | `melo_lyrics_source` | `lib/lyricsSource.ts`, `useTrackLyrics` | **Existing** — auto / LRCLIB / NetEase, persisted |
| Word source preference | `melo_word_source` | — | **Missing** |
| Lyrics translation | `melo_tr_*`, `TRANSLATION_LANGUAGES` | — | **Missing** |
| TV karaoke visualizer | `#tvk-panel`, `melo_tvk*` | `melo/MeloTv.tsx` | **Existing** — full-bleed view from the right panel, `melo_tvk` prefs |
| Lyric speed/ease/tightness | `melo_lyrics_{speed,ease,gradient_tightness}` | `lib/lyricSync.ts`, Tracks settings | **Existing** — speed + tightness; "ease" is not a separate curve |
| Mini lyrics | `melo_mini_lyrics` | — | **Missing** |

### 3.6 Settings categories

Melo: `theme`, `interface`, `banners`, `tracks`, `integrations`, `storage`,
`advanced`, `plugins`, `custom-themes`, `about`.

| Category | SYNQ counterpart | Status |
|---|---|---|
| Theme (mode, accent, brightness, intensity, palette, font, icon pack) | theme mode + 39 accent presets + wallpapers | **Partial** — no font family, icon pack, brightness/intensity, palette style |
| Interface (ui scale, alpha, corner radius, text alpha, progress style) | corner radius + font scale + text opacity (this session) | **Partial** — no UI scale, progress-bar colour/knob, wavy progress |
| Banners (fit, blur, opacity, media) | wallpaper blur only | **Partial** |
| Tracks (renames, trims, explicit) | intro trim, hide explicit | **Partial** — no rename |
| Integrations (Last.fm, Discord, Spotify client id) | — | **Missing** |
| Storage (usage, location, clear) | download hub storage panel | **Partial** |
| Advanced (CSS editor, animation speed, reduce motion) | animation level (Full/Reduced/Off), performance mode | **Partial** — no CSS editor |
| Plugins | — | **Missing** (Melo's plugin host is its own subsystem) |
| Custom themes | preset selector | **Partial** |
| About (version, updates) | — | **Missing** (Electron updater exists, `electron/main.cjs`) |

### 3.7 Downloads and offline

| Feature | Melo | SYNQ | Status |
|---|---|---|---|
| Download manager UI | download drawer | `pages/DownloadHub.tsx` | **Existing** |
| Queue, progress, cancel, retry, remove | yes | `lib/nativeDownloads.ts` | **Existing** |
| Storage usage | storage category | DownloadHub storage panel | **Existing** |
| Download format selector | `melo_download_format` (mp3/aac/flac + bitrate) | — | **Missing** (COMPLETE) |
| Authorization by rights holder | not enforced (streams) | `convex/downloads.ts` | **SYNQ-only requirement, by design** |
| Offline playback | local files | `localAudioUrl` in `player.ts` | **Existing** |
| Metadata/artwork in file | ID3 tag writer | `lib/audioSettings.buildDownloadTag` | **Existing** |

> Melo downloads whatever it can stream. SYNQ deliberately does not: only
> Jamendo (`audiodownload_allowed`) and SoundCloud (`downloadable`) are
> authorized, re-verified server-side. This is a **deliberate divergence**, not a
> missing feature.

### 3.8 Desktop integration

| Feature | Melo | SYNQ | Status |
|---|---|---|---|
| Tray + close-to-tray | `melo_tray_on_close` | `electron/tray.cjs` | **Existing** |
| Auto-update | `updater.js`, electron-updater | `electron-builder` + release workflow | **Partial** — no in-app update check UI |
| Deep links | — | `electron/oauth-deep-link.cjs` | **SYNQ-only** |
| Discord Rich Presence | `src/main/discord.js`, `discord-rpc` | `electron/discord-presence.cjs` | **Existing, inert** — no dependency, needs `SYNQ_DISCORD_CLIENT_ID` |
| Global shortcuts | `globalShortcut` | `electron/media-keys.cjs` | **Existing** — media keys only, opt-in |
| App icon selection | `melo_app_icon` | — | **Missing** |
| Plugins host | `src/main/plugins.js` | — | **Missing** |

### 3.9 Mobile

Melo ships Android (`android/` present) with the same renderer. SYNQ has
Capacitor 8 + MediaSession + the `SynqDownloads` plugin. **Further Android
parity was not audited** — no device session was available.

---

## 4. What this session implemented

**Stage 0 — gates** (`feat/melo-parity` base commit)

- `npm run build` was failing: `main.tsx` cast the Convex options to `unknown`.
- `resolver-outage` pinned a retired 1.2s deadline; `desktop-oauth-deeplink`
  read the clock twice; `audio-startup-restore` inherited a previous test file's
  debounced save. All fixed, plus `resetAudioEngine()`.

**Stage 2b — text opacity** (same commit family)

- `textOpacity` (55–100%, default 100) added to `interfacePrefs`, applied as
  `--ui-text-alpha` on the four `--muted-foreground` tokens, so ONLY secondary
  text dims; titles keep full contrast.

**Stage 3 — global media keys**

- `electron/media-keys.cjs` — dependency-free registrar over an injected
  `globalShortcut`; reports keys another app already owns instead of failing.
- Main IPC `desktop:media-keys` + `media:action` push, preload `mediaKeys` /
  `onMediaKeyAction` (frozen bridge, action strings validated renderer-side).
- `DesktopMediaKeys` component forwards the preference and routes actions onto
  the player store; releases the keys on unmount and on quit.
- Setting is desktop-only and OFF by default.

**Stage 2 — interface personalization** (commit `8a8acf5`)

- `src/lib/interfacePrefs.ts` — clamp/read/apply/reset for `panelRadius`
  (8–40px, default 28) and `fontScale` (85–125%, default 100). Radius is written
  in px and card/cover corners are derived, so font scale cannot move them.
- Player store fields + actions, boot restore in `main.tsx` before first paint.
- Settings → Appearance: both sliders with live values and "Reset interface".
- `tests/interface-prefs.test.js` — 7 tests.

**Stage 4 — lyrics source + Discord presence**

- `src/lib/lyricsSource.ts` + store field + Settings radio group. `auto` keeps
  the old "line lyrics, upgrade to word timing" flow; `lrclib` never contacts
  NetEase; `netease` fetches word timings before the panel opens. No Convex
  change, so no redeploy and no credentials.
- `electron/discord-presence.cjs` — dependency-free IPC (frame encoding,
  activity payload, pipe discovery). The payload is built in MAIN from a
  validated track shape, so the renderer cannot inject an arbitrary activity.
  Inert without `SYNQ_DISCORD_CLIENT_ID`; the setting says "not configured".
- Verification in a real browser: 36px radius / 115% scale / 70% text alpha all
  resolve (`--radius-panel: 36px`, root `font-size: 18.4px`, muted text
  `oklch(… / 0.7)`). The Settings *panel* itself could not be looked at — it is
  behind auth and this session has no account.

---

## 5. Remaining gap list, ranked by user-visible value

1. **Last.fm scrobbling** — requires an API key + secret from the owner;
   implement the safe foundation and leave it disabled until configured.
2. **Lyrics translation** — needs a translation provider; the word/line
   pipelines are internal, a translator is not.
3. ~~**Lyric timing controls**~~ — DONE on `redesign/melo-reference`: a global
   ±5 s offset in 250 ms steps (applied to the lyric clock, so the highlight,
   karaoke fill and auto-scroll all move), per-line nudges persisted per track
   and mirrored into the lyric cache record, plus Melo's lyrics-animation
   speed (line-transition duration) and gradient tightness (karaoke wipe band)
   in Tracks settings. "Ease" as a separate curve is not exposed.
4. ~~**Custom CSS editor**~~ — DONE: Custom themes is a live textarea applied
   through a single `<style id="melo-custom-css">` element, persisted in
   `melo.customCss`, with a Clear action and `</style` neutralised. Melo's
   file-based theme folder and Ctrl+Shift+R kill switch are not replicated.
5. ~~**Download format selector**~~ — DONE as the honest half: the download
   dialog offers the original file (naming the real container when the
   provider serves exactly one) and lists every other container as
   unavailable with the reason, because the native agents save the granted
   file and never transcode. A real transcode choice needs a server-side
   encoder.
6. **Word source preference** (`melo_word_source`) — word timings currently come
   from NetEase only, so a preference needs a second provider first.
7. ~~**TV karaoke visualizer**~~ — DONE: `#tvk-panel` as a full-bleed surface
   opened from the right panel's `btn-tv-karaoke` ("Fullscreen karaoke"), with
   cover/title/artist/progress, word-karaoke lines driven by the same
   `--m-lyric-dur` / `gradientStops()` / offset + per-line nudges as the panel,
   an ambient cover glow, the visualizer behind the lyrics, chrome that
   auto-hides after 2.8 s of idle while playing, Escape and an Exit control,
   and an idle/empty stage. Preferences (`scale`, `visualizer`,
   `visualizerLyrics`, `visualizerOpacity`) live in `melo_tvk`, clamped on read
   and write, with the reference's three TV rows in Tracks settings. The
   reference's exact internal layout and whether it carries transport controls
   are unconfirmed, so the view is display-only and the layout is the closest
   honest match.
8. **Mini player + mini lyrics** — layout work over the existing shell.
9. **App icon selection** — Electron `nativeImage` + a bundled icon set.
10. **In-app update check UI** — the updater plumbing exists in Electron.
11. ~~**Track rename**~~ — DONE: a device-local override table, applied to the
   Melo rows/cards/panel/playbar, the shell player bar, the now-playing panel,
   the queue and the fullscreen player; empty names are rejected in the dialog
   and again in the store.
12. **Plugins** — Melo's plugin host is a large subsystem; needs its own design
    decision (SYNQ runs in a browser too, so a plugin host must be sandboxed).

## 6. Honest status of this program

Stages 1–4 are done and committed on `feat/melo-parity`. **The brief's later
stages are NOT done.** No parity claim is made: rows above are still Missing or
Partial, and Android parity is unaudited — there was no device session.

What was verified this session, in a real browser against the dev server:

- the `.ts`/`.tsx` build, the full `bun test` suite, and eslint on every changed
  file;
- corner radius, font scale and text opacity resolving on real computed styles,
  including the pre-paint restore path (values were seeded, reloaded, then read
  back from `getComputedStyle`);
- no console errors beyond the pre-existing `web-share` permissions warning.

What was NOT verified: the Settings panel itself (behind auth, no account in
this session), any pixel-level screenshot (the app window is not drawn, so
capture is blocked), a live Discord handshake (needs a client id and a running
Discord), the Electron shell end to end (no packaged build run), and Android.
