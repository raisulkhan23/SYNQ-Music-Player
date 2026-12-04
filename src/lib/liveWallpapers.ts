import { useSyncExternalStore } from "react";

/**
 * Live wallpapers: the model behind the Wallpaper Studio.
 *
 * A wallpaper is a PRESET plus a parameter set. The preset decides which
 * drawing routine runs and which controls are relevant; the parameters are the
 * same keys for every preset so a configuration survives being switched to a
 * different effect. Nothing here draws: the renderer in
 * `components/wallpaper/LiveWallpaperCanvas` owns the canvas, and this module
 * owns what is saved and what a preset means.
 */

export type LivePresetId =
  | "visualizer"
  | "waves"
  | "synthwave"
  | "aurora"
  | "fireflies"
  | "holographic"
  | "topographic"
  | "nightsky"
  | "ambient";

export type LiveQuality = "high" | "balanced" | "low";

/** Where the wallpaper's colours come from. */
export type LiveColorSource = "album" | "preset" | "custom";

export type LiveFit = "cover" | "contain" | "fill";

export type LiveParamKey =
  | "speed"
  | "intensity"
  | "density"
  | "blur"
  | "glow"
  | "brightness"
  | "opacity"
  | "sensitivity"
  | "bass"
  | "darkness"
  | "smoothness";

export interface LiveWallpaperParams {
  colorSource: LiveColorSource;
  /** Space-separated RGB triples, used when colorSource is not "album". */
  primary: string;
  secondary: string;
  accent: string;
  speed: number;
  /** 0–100. */
  intensity: number;
  /** 0–100, particle presets only. */
  density: number;
  /** px applied to the canvas as a CSS filter. */
  blur: number;
  /** 0–100. */
  glow: number;
  /** 20–140 (%). */
  brightness: number;
  /** 0–100 (%). */
  opacity: number;
  /** 20–200 (%). */
  sensitivity: number;
  /** 0–100: how much the low end drives the motion. */
  bass: number;
  /** 0–90: black wash over the wallpaper so the UI stays readable. */
  darkness: number;
  /** 0–100: FFT smoothing. */
  smoothness: number;
  quality: LiveQuality;
}

export interface LiveBackground {
  /** IndexedDB key from `wallpaperStorage`. */
  key: string;
  type: "image" | "video";
  fit: LiveFit;
}

export interface LiveWallpaperConfig {
  /** Stable id, so a saved wallpaper can be renamed/applied by identity. */
  id: string;
  preset: LivePresetId;
  name: string;
  params: LiveWallpaperParams;
  background: LiveBackground | null;
}

export interface LiveWallpaperState {
  /** The wallpaper the shell is drawing, or null when none is active. */
  active: LiveWallpaperConfig | null;
  /** Custom wallpapers the listener saved. */
  saved: LiveWallpaperConfig[];
}

export interface LivePreset {
  id: LivePresetId;
  name: string;
  tagline: string;
  /** CSS gradient for the gallery card, not a copy of the renderer. */
  preview: string;
  /** Which sliders make sense for this effect. */
  controls: readonly LiveParamKey[];
  defaults: LiveWallpaperParams;
}

const BASE_PARAMS: LiveWallpaperParams = {
  colorSource: "album",
  primary: "203 244 143",
  secondary: "143 169 161",
  accent: "236 232 223",
  speed: 0.8,
  intensity: 70,
  density: 55,
  blur: 8,
  glow: 55,
  brightness: 100,
  opacity: 100,
  sensitivity: 100,
  bass: 60,
  darkness: 40,
  smoothness: 60,
  quality: "balanced",
};

const COMMON_CONTROLS: readonly LiveParamKey[] = [
  "speed",
  "intensity",
  "blur",
  "glow",
  "brightness",
  "opacity",
  "sensitivity",
  "bass",
  "darkness",
  "smoothness",
];

const defaults = (overrides: Partial<LiveWallpaperParams>): LiveWallpaperParams => ({
  ...BASE_PARAMS,
  ...overrides,
});

export const LIVE_PRESETS: readonly LivePreset[] = [
  {
    id: "visualizer",
    name: "Visualizer",
    tagline: "Spectrum bars, particles and frequency motion",
    preview:
      "radial-gradient(120% 80% at 50% 100%, rgba(203,244,143,0.55), transparent 70%), linear-gradient(180deg,#0b0d08,#050604)",
    controls: [...COMMON_CONTROLS, "density"],
    defaults: defaults({
      primary: "203 244 143",
      secondary: "143 169 161",
      accent: "236 232 223",
      intensity: 85,
      density: 55,
      blur: 6,
      glow: 65,
      sensitivity: 120,
      bass: 70,
      darkness: 30,
      smoothness: 55,
    }),
  },
  {
    id: "waves",
    name: "Waves",
    tagline: "Layered swells that rise with the low end",
    preview:
      "linear-gradient(180deg,#04100f 0%,#0b2a2a 55%,#1d4a44 100%)",
    controls: COMMON_CONTROLS,
    defaults: defaults({
      primary: "93 178 164",
      secondary: "38 92 106",
      accent: "214 236 222",
      speed: 0.6,
      intensity: 60,
      blur: 14,
      glow: 40,
      brightness: 95,
      sensitivity: 90,
      bass: 75,
      darkness: 45,
      smoothness: 80,
    }),
  },
  {
    id: "synthwave",
    name: "Synthwave",
    tagline: "Neon grid, glowing horizon, retro sun",
    preview:
      "linear-gradient(180deg,#170a2b 0%,#3a1150 55%,#ff5f8f 78%,#1b0a2a 78%)",
    controls: COMMON_CONTROLS,
    defaults: defaults({
      primary: "255 95 143",
      secondary: "108 76 255",
      accent: "255 196 120",
      speed: 0.8,
      intensity: 75,
      blur: 5,
      glow: 75,
      brightness: 104,
      sensitivity: 100,
      bass: 60,
      darkness: 28,
      smoothness: 45,
    }),
  },
  {
    id: "aurora",
    name: "Aurora",
    tagline: "Slow northern-light ribbons",
    preview:
      "radial-gradient(90% 70% at 30% 20%, rgba(120,255,214,0.35), transparent 70%), radial-gradient(80% 60% at 70% 40%, rgba(167,139,250,0.4), transparent 70%), linear-gradient(180deg,#04100d,#0a1526)",
    controls: COMMON_CONTROLS,
    defaults: defaults({
      primary: "120 255 214",
      secondary: "124 92 255",
      accent: "180 255 236",
      speed: 0.35,
      intensity: 65,
      blur: 22,
      glow: 60,
      sensitivity: 70,
      bass: 45,
      darkness: 40,
      smoothness: 88,
    }),
  },
  {
    id: "fireflies",
    name: "Fireflies",
    tagline: "Warm drifting motes with soft trails",
    preview:
      "radial-gradient(60% 50% at 25% 65%, rgba(255,214,140,0.4), transparent 70%), radial-gradient(50% 40% at 75% 35%, rgba(180,255,160,0.25), transparent 70%), linear-gradient(180deg,#0a0f08,#050705)",
    controls: [...COMMON_CONTROLS, "density"],
    defaults: defaults({
      primary: "255 214 140",
      secondary: "180 255 160",
      accent: "255 246 200",
      speed: 0.5,
      intensity: 55,
      density: 65,
      blur: 3,
      glow: 80,
      sensitivity: 85,
      bass: 40,
      darkness: 55,
      smoothness: 65,
    }),
  },
  {
    id: "holographic",
    name: "Holographic",
    tagline: "Iridescent bands and shifting light",
    preview:
      "linear-gradient(115deg,#8de7ff 0%,#b7a4ff 35%,#ffb3d9 65%,#b9ffe3 100%)",
    controls: COMMON_CONTROLS,
    defaults: defaults({
      primary: "141 231 255",
      secondary: "183 164 255",
      accent: "255 179 217",
      speed: 0.7,
      intensity: 70,
      blur: 9,
      glow: 80,
      brightness: 104,
      sensitivity: 95,
      bass: 35,
      darkness: 35,
      smoothness: 50,
    }),
  },
  {
    id: "topographic",
    name: "Topographic",
    tagline: "Contour lines flowing like a living map",
    preview:
      "repeating-radial-gradient(circle at 40% 60%, rgba(203,244,143,0.25) 0 2px, transparent 2px 14px), linear-gradient(180deg,#0d130a,#070a05)",
    controls: COMMON_CONTROLS,
    defaults: defaults({
      primary: "203 244 143",
      secondary: "120 150 96",
      accent: "236 240 214",
      speed: 0.45,
      intensity: 60,
      blur: 4,
      glow: 30,
      brightness: 95,
      sensitivity: 80,
      bass: 70,
      darkness: 50,
      smoothness: 70,
    }),
  },
  {
    id: "nightsky",
    name: "Night Sky",
    tagline: "Stars, slow nebula light, quiet depth",
    preview:
      "radial-gradient(70% 50% at 70% 25%, rgba(120,150,255,0.35), transparent 70%), radial-gradient(60% 40% at 25% 70%, rgba(190,120,255,0.25), transparent 70%), linear-gradient(180deg,#04060f,#010206)",
    controls: [...COMMON_CONTROLS, "density"],
    defaults: defaults({
      primary: "198 214 255",
      secondary: "120 150 255",
      accent: "255 255 240",
      speed: 0.3,
      intensity: 50,
      density: 75,
      blur: 2,
      glow: 60,
      sensitivity: 60,
      bass: 35,
      darkness: 60,
      smoothness: 85,
    }),
  },
  {
    id: "ambient",
    name: "Ambient",
    tagline: "Barely-there light for long listening",
    preview:
      "radial-gradient(70% 60% at 30% 30%, rgba(214,197,160,0.2), transparent 70%), linear-gradient(180deg,#0a0a0b,#060607)",
    controls: COMMON_CONTROLS,
    defaults: defaults({
      primary: "214 197 160",
      secondary: "120 130 150",
      accent: "240 236 226",
      speed: 0.25,
      intensity: 40,
      blur: 26,
      glow: 35,
      brightness: 95,
      sensitivity: 50,
      bass: 30,
      darkness: 45,
      smoothness: 92,
    }),
  },
];

export const LIVE_PRESET_BY_ID: Readonly<Record<LivePresetId, LivePreset>> =
  Object.fromEntries(LIVE_PRESETS.map((preset) => [preset.id, preset])) as Record<
    LivePresetId,
    LivePreset
  >;

export const LIVE_PARAM_META: Record<
  LiveParamKey,
  { label: string; min: number; max: number; step: number; suffix: string }
> = {
  speed: { label: "Animation speed", min: 0.1, max: 2, step: 0.05, suffix: "×" },
  intensity: { label: "Intensity", min: 0, max: 100, step: 1, suffix: "%" },
  density: { label: "Particle density", min: 0, max: 100, step: 1, suffix: "%" },
  blur: { label: "Blur", min: 0, max: 40, step: 1, suffix: "px" },
  glow: { label: "Glow", min: 0, max: 100, step: 1, suffix: "%" },
  brightness: { label: "Brightness", min: 20, max: 140, step: 1, suffix: "%" },
  opacity: { label: "Opacity", min: 0, max: 100, step: 1, suffix: "%" },
  sensitivity: { label: "Audio sensitivity", min: 20, max: 200, step: 5, suffix: "%" },
  bass: { label: "Bass response", min: 0, max: 100, step: 1, suffix: "%" },
  darkness: { label: "Background darkness", min: 0, max: 90, step: 1, suffix: "%" },
  smoothness: { label: "Smoothness", min: 0, max: 100, step: 1, suffix: "%" },
};

/** Coordinated themes: wallpaper + accent + scene, applied only on request. */
export interface LiveTheme {
  id: string;
  name: string;
  tagline: string;
  preset: LivePresetId;
  accentTheme: string;
  scene: string;
}

export const LIVE_THEMES: readonly LiveTheme[] = [
  {
    id: "midnight-drive",
    name: "Midnight Drive",
    tagline: "Synthwave horizon with a denim accent",
    preset: "synthwave",
    accentTheme: "denim",
    scene: "synthwave",
  },
  {
    id: "northern-calm",
    name: "Northern Calm",
    tagline: "Aurora ribbons over a eucalyptus accent",
    preset: "aurora",
    accentTheme: "eucalyptus",
    scene: "aurora",
  },
  {
    id: "deep-field",
    name: "Deep Field",
    tagline: "Night sky with a graphite accent",
    preset: "nightsky",
    accentTheme: "graphite",
    scene: "midnight",
  },
  {
    id: "paper-lanterns",
    name: "Paper Lanterns",
    tagline: "Fireflies with a warm clay accent",
    preset: "fireflies",
    accentTheme: "clay",
    scene: "studio",
  },
];

// ---------------------------------------------------------------------------
// colours
// ---------------------------------------------------------------------------

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseRgb(value: string): Rgb {
  const parts = value.trim().split(/[\s,]+/).map(Number);
  const [r = 0, g = 0, b = 0] = parts;
  return {
    r: Math.max(0, Math.min(255, Math.round(r))),
    g: Math.max(0, Math.min(255, Math.round(g))),
    b: Math.max(0, Math.min(255, Math.round(b))),
  };
}

export function tintString(rgb: Rgb): string {
  return `${Math.round(rgb.r)} ${Math.round(rgb.g)} ${Math.round(rgb.b)}`;
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.max(0, Math.min(1, t));
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
  };
}

export function withAlpha(rgb: Rgb, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${Math.round(rgb.r)},${Math.round(rgb.g)},${Math.round(rgb.b)},${a})`;
}

function toHsl({ r, g, b }: Rgb) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return { h, s, l };
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const hue = ((h % 1) + 1) % 1;
  const sat = Math.max(0, Math.min(1, s));
  const light = Math.max(0, Math.min(1, l));
  if (sat === 0) {
    const v = Math.round(light * 255);
    return { r: v, g: v, b: v };
  }
  const q = light < 0.5 ? light * (1 + sat) : light + sat - light * sat;
  const p = 2 * light - q;
  const channel = (t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  return {
    r: Math.round(channel(hue + 1 / 3) * 255),
    g: Math.round(channel(hue) * 255),
    b: Math.round(channel(hue - 1 / 3) * 255),
  };
}

/** Rotate hue and nudge lightness to derive the secondary and accent. */
export function shiftHue(
  rgb: Rgb,
  degrees: number,
  lightnessDelta = 0,
  saturationScale = 1,
): Rgb {
  const { h, s, l } = toHsl(rgb);
  return fromHsl(h + degrees / 360, s * saturationScale, l + lightnessDelta);
}

export function hexToTint(hex: string): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return "203 244 143";
  return tintString(parseRgb(
    `${parseInt(clean.slice(0, 2), 16)} ${parseInt(clean.slice(2, 4), 16)} ${parseInt(clean.slice(4, 6), 16)}`,
  ));
}

export function tintToHex(tint: string): string {
  const { r, g, b } = parseRgb(tint);
  const part = (v: number) => v.toString(16).padStart(2, "0");
  return `#${part(r)}${part(g)}${part(b)}`;
}

// ---------------------------------------------------------------------------
// construction + validation
// ---------------------------------------------------------------------------

const QUALITIES: readonly LiveQuality[] = ["high", "balanced", "low"];
const COLOR_SOURCES: readonly LiveColorSource[] = ["album", "preset", "custom"];
const FITS: readonly LiveFit[] = ["cover", "contain", "fill"];

function clampNumber(value: unknown, min: number, max: number, fallback: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

function validTint(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const parts = value.trim().split(/\s+/);
  if (parts.length !== 3 || parts.some((part) => !/^\d{1,3}$/.test(part))) {
    return fallback;
  }
  return tintString(parseRgb(value));
}

export function newLiveId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `live-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A fresh configuration for a preset, optionally with overrides. */
export function createLiveConfig(
  preset: LivePresetId,
  overrides: Partial<LiveWallpaperParams> = {},
  name?: string,
): LiveWallpaperConfig {
  const meta = LIVE_PRESET_BY_ID[preset] ?? LIVE_PRESET_BY_ID.ambient;
  return {
    id: newLiveId(),
    preset: meta.id,
    name: name ?? meta.name,
    params: { ...meta.defaults, ...overrides },
    background: null,
  };
}

export function isLivePreset(value: unknown): value is LivePresetId {
  return typeof value === "string" && value in LIVE_PRESET_BY_ID;
}

/** Coerce anything found in storage back into a usable configuration. */
function sanitiseConfig(raw: unknown): LiveWallpaperConfig | null {
  if (!raw || typeof raw !== "object") return null;
  const candidate = raw as Partial<LiveWallpaperConfig>;
  if (!isLivePreset(candidate.preset)) return null;
  const meta = LIVE_PRESET_BY_ID[candidate.preset];
  const incoming = (candidate.params ?? {}) as Partial<LiveWallpaperParams>;
  const params: LiveWallpaperParams = {
    ...meta.defaults,
    colorSource: COLOR_SOURCES.includes(incoming.colorSource as LiveColorSource)
      ? (incoming.colorSource as LiveColorSource)
      : meta.defaults.colorSource,
    primary: validTint(incoming.primary, meta.defaults.primary),
    secondary: validTint(incoming.secondary, meta.defaults.secondary),
    accent: validTint(incoming.accent, meta.defaults.accent),
    quality: QUALITIES.includes(incoming.quality as LiveQuality)
      ? (incoming.quality as LiveQuality)
      : meta.defaults.quality,
  };
  for (const key of Object.keys(LIVE_PARAM_META) as LiveParamKey[]) {
    const bounds = LIVE_PARAM_META[key];
    params[key] = clampNumber(incoming[key], bounds.min, bounds.max, meta.defaults[key]);
  }
  const background = candidate.background;
  const validBackground =
    background &&
    typeof background.key === "string" &&
    background.key.length > 0 &&
    (background.type === "image" || background.type === "video")
      ? {
          key: background.key,
          type: background.type,
          fit: FITS.includes(background.fit as LiveFit)
            ? (background.fit as LiveFit)
            : "cover",
        }
      : null;

  return {
    id: typeof candidate.id === "string" && candidate.id ? candidate.id : newLiveId(),
    preset: candidate.preset,
    name:
      typeof candidate.name === "string" && candidate.name.trim()
        ? candidate.name.trim().slice(0, 60)
        : meta.name,
    params,
    background: validBackground,
  };
}

// ---------------------------------------------------------------------------
// persistence
// ---------------------------------------------------------------------------

const STORAGE_KEY = "ss.liveWallpaper.v1";

const EMPTY_STATE: LiveWallpaperState = { active: null, saved: [] };

function readState(): LiveWallpaperState {
  if (typeof localStorage === "undefined") return EMPTY_STATE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_STATE;
    const parsed = JSON.parse(raw) as {
      active?: unknown;
      saved?: unknown;
    };
    const saved = Array.isArray(parsed.saved)
      ? parsed.saved
          .map(sanitiseConfig)
          .filter((entry): entry is LiveWallpaperConfig => entry !== null)
          .slice(0, 40)
      : [];
    return { active: sanitiseConfig(parsed.active), saved };
  } catch {
    return EMPTY_STATE;
  }
}

let state: LiveWallpaperState = readState();
const listeners = new Set<() => void>();

function commit(next: LiveWallpaperState): void {
  state = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked: the session keeps working */
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLiveWallpaper(): LiveWallpaperState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => EMPTY_STATE,
  );
}

export function getLiveWallpaper(): LiveWallpaperState {
  return state;
}

/** Show this configuration in the shell (and persist the choice). */
export function applyLiveWallpaper(config: LiveWallpaperConfig): void {
  commit({ ...state, active: sanitiseConfig(config) });
}

/** Take the live wallpaper down; saved wallpapers stay. */
export function stopLiveWallpaper(): void {
  commit({ ...state, active: null });
}

/** Save (or overwrite) a configuration in the studio library. */
export function saveLiveWallpaper(config: LiveWallpaperConfig): void {
  const clean = sanitiseConfig(config);
  if (!clean) return;
  const saved = state.saved.some((entry) => entry.id === clean.id)
    ? state.saved.map((entry) => (entry.id === clean.id ? clean : entry))
    : [...state.saved, clean];
  const active =
    state.active && state.active.id === clean.id ? clean : state.active;
  commit({ active, saved });
}

export function deleteSavedLiveWallpaper(id: string): void {
  commit({
    active: state.active && state.active.id === id ? null : state.active,
    saved: state.saved.filter((entry) => entry.id !== id),
  });
}

export function renameSavedLiveWallpaper(id: string, name: string): void {
  const trimmed = name.trim().slice(0, 60);
  if (!trimmed) return;
  const rename = (entry: LiveWallpaperConfig) =>
    entry.id === id ? { ...entry, name: trimmed } : entry;
  commit({
    active: state.active ? rename(state.active) : null,
    saved: state.saved.map(rename),
  });
}
