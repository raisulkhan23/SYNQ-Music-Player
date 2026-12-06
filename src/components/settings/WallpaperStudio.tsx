import { useRef, useState } from "react";
import { Check, ImagePlus, Loader2, Play, RotateCcw, Save, Trash2, Upload } from "lucide-react";
import { LiveWallpaperSurface } from "@/components/wallpaper/LiveWallpaperCanvas";
import {
  LIVE_PARAM_META,
  LIVE_PRESETS,
  LIVE_PRESET_BY_ID,
  LIVE_THEMES,
  applyLiveWallpaper,
  createLiveConfig,
  deleteSavedLiveWallpaper,
  getLiveWallpaper,
  hexToTint,
  renameSavedLiveWallpaper,
  saveLiveWallpaper,
  stopLiveWallpaper,
  tintToHex,
  useLiveWallpaper,
  type LiveFit,
  type LiveParamKey,
  type LivePresetId,
  type LiveWallpaperConfig,
} from "@/lib/liveWallpapers";
import {
  deleteWallpaperFile,
  listWallpaperFiles,
  saveWallpaperLibraryFile,
  wallpaperKind,
} from "@/lib/wallpaperStorage";
import { cn } from "@/lib/utils";
import { usePlayerStore } from "@/store/player";

/**
 * The Wallpaper Studio.
 *
 * The draft is local state: sliders and colour changes repaint the preview
 * immediately and nothing reaches the shell (or storage) until Apply, so an
 * experiment cannot replace the wallpaper someone is listening behind. Apply
 * persists through the live-wallpaper store; Save adds the draft to the
 * library under its own id.
 */

const MAX_UPLOAD_BYTES = 30 * 1024 * 1024;

const FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--tint))]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const PRESS =
  "transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.97] motion-reduce:transform-none motion-reduce:transition-colors";
const GHOST = cn(
  "inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:border-white/30 hover:text-foreground disabled:opacity-50",
  PRESS,
  FOCUS,
);
const PRIMARY = cn(
  "inline-flex items-center gap-1.5 rounded-full bg-[rgb(var(--tint-fill))] px-3.5 py-1.5 text-xs font-semibold text-black disabled:opacity-50",
  PRESS,
  FOCUS,
);

function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onChange: (value: number) => void;
}) {
  // The same string the readout shows, so the spoken value carries the unit.
  const display = `${step < 1 ? value.toFixed(2) : Math.round(value)}${suffix}`;
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between text-[11px] font-semibold text-muted-foreground">
        {label}
        <span className="tabular-nums text-foreground/80">{display}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        aria-valuetext={display}
        onChange={(event) => onChange(Number(event.target.value))}
        className={cn(
          "h-1.5 w-full cursor-pointer appearance-none rounded-full bg-white/15 accent-[rgb(var(--tint))]",
          FOCUS,
        )}
      />
    </label>
  );
}

function ColorInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (tint: string) => void;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1.5 hover:border-white/25",
        PRESS,
      )}
    >
      <input
        type="color"
        value={tintToHex(value)}
        onChange={(event) => onChange(hexToTint(event.target.value))}
        className={cn("size-6 cursor-pointer rounded border-0 bg-transparent p-0", FOCUS)}
        aria-label={label}
      />
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
    </label>
  );
}

export function WallpaperStudio() {
  const { active, saved } = useLiveWallpaper();
  const setAccentTheme = usePlayerStore((s) => s.setAccentTheme);
  const [draft, setDraft] = useState<LiveWallpaperConfig>(
    () => active ?? saved[0] ?? createLiveConfig("visualizer"),
  );
  const [status, setStatus] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const meta = LIVE_PRESET_BY_ID[draft.preset];
  // "Live" means this exact config is what the shell draws, not just an id
  // match: editing a slider after Apply leaves the preview out of step.
  const isActive =
    !!active &&
    active.id === draft.id &&
    active.preset === draft.preset &&
    active.name === draft.name &&
    JSON.stringify(active.params) === JSON.stringify(draft.params) &&
    JSON.stringify(active.background) === JSON.stringify(draft.background);

  const setParam = <K extends LiveParamKey>(key: K, value: number) =>
    setDraft((prev) => ({ ...prev, params: { ...prev.params, [key]: value } }));

  const choosePreset = (preset: LivePresetId) => {
    setDraft((prev) => ({
      // A preset changes how it moves, not what sits under it.
      ...createLiveConfig(preset, {
        colorSource: prev.params.colorSource,
        primary: prev.params.primary,
        secondary: prev.params.secondary,
        accent: prev.params.accent,
        quality: prev.params.quality,
      }),
      background: prev.background,
    }));
    setStatus(null);
  };

  // A removed upload must keep working until the change is applied: the shell
  // may still be drawing that file. Only prune blobs nothing references any
  // more, and only the studio's own library keys.
  const pruneLibrary = async () => {
    const { active: live, saved: library } = getLiveWallpaper();
    const referenced = new Set<string>();
    for (const config of [live, draft, ...library]) {
      if (config?.background) referenced.add(config.background.key);
    }
    const files = await listWallpaperFiles();
    await Promise.all(
      files
        .filter((file) => file.key.startsWith("library-") && !referenced.has(file.key))
        .map((file) => deleteWallpaperFile(file.key)),
    );
  };

  const apply = () => {
    applyLiveWallpaper(draft);
    setStatus("Applied to the app background");
    void pruneLibrary().catch(() => undefined);
  };

  const reset = () => {
    setDraft((prev) => ({
      ...prev,
      params: { ...meta.defaults, quality: prev.params.quality },
      background: prev.background,
    }));
    setStatus("Reset to preset defaults");
  };

  const save = () => {
    saveLiveWallpaper(draft);
    setStatus("Saved to your wallpapers");
    void pruneLibrary().catch(() => undefined);
  };

  const duplicate = () => {
    const copy = { ...draft, id: createLiveConfig(draft.preset).id, name: `${draft.name} copy` };
    saveLiveWallpaper(copy);
    setDraft(copy);
    setStatus("Duplicated");
  };

  const commitName = () => {
    const trimmed = draft.name.trim();
    if (!trimmed) {
      setDraft((prev) => ({ ...prev, name: meta.name }));
      return;
    }
    if (saved.some((entry) => entry.id === draft.id)) {
      renameSavedLiveWallpaper(draft.id, trimmed);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    const isImage = file.type.startsWith("image/");
    const isVideo = file.type.startsWith("video/");
    if (!isImage && !isVideo) {
      setUploadError("That file is not an image or a video.");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setUploadError("Keep wallpaper files under 30 MB.");
      return;
    }
    setUploading(true);
    try {
      const record = await saveWallpaperLibraryFile(file);
      setDraft((prev) => ({
        ...prev,
        background: {
          key: record.key,
          type: wallpaperKind(record),
          fit: prev.background?.fit ?? "cover",
        },
      }));
      setStatus("Background added. Press Apply to use it.");
    } catch {
      setUploadError("That file could not be stored on this device.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const removeBackground = () => {
    setDraft((prev) => ({ ...prev, background: null }));
  };

  const applyTheme = (id: string) => {
    const theme = LIVE_THEMES.find((entry) => entry.id === id);
    if (!theme) return;
    setAccentTheme(theme.accentTheme);
    // The shell owns the `data-scene` attribute; it applies whatever this
    // event carries, so the theme never writes the DOM behind its back.
    window.dispatchEvent(new CustomEvent("synq:scene-change", { detail: theme.scene }));
    localStorage.setItem("ss.trackPalettes", "0");
    window.dispatchEvent(
      new CustomEvent("synq:track-palettes-change", { detail: false }),
    );
    const config = createLiveConfig(theme.preset);
    applyLiveWallpaper(config);
    setDraft(config);
    setStatus(`${theme.name} applied with its wallpaper, accent and scene.`);
    void pruneLibrary().catch(() => undefined);
  };

  return (
    <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.07] bg-white/[0.03]">
      {/* gallery */}
      <section className="p-3">
        <div className="mb-2.5 flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Live wallpapers</p>
            <p className="text-xs text-muted-foreground">
              Nine presets drawn behind the app. Each one follows the audio.
            </p>
          </div>
          {active ? (
            <button
              type="button"
              onClick={() => {
                stopLiveWallpaper();
                setStatus("Live wallpaper turned off");
              }}
              className={cn(GHOST, "shrink-0 px-2.5 py-1 text-[11px]")}
            >
              Turn off
            </button>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-2 min-[460px]:grid-cols-3 sm:grid-cols-5">
          {LIVE_PRESETS.map((preset) => {
            const selected = draft.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => choosePreset(preset.id)}
                aria-pressed={selected}
                className={cn(
                  "group relative flex flex-col overflow-hidden rounded-lg border text-left transition-[border-color,box-shadow,transform] duration-150 ease-out active:scale-[0.98] motion-reduce:transform-none",
                  FOCUS,
                  selected
                    ? "border-[rgb(var(--tint))] ring-1 ring-[rgb(var(--tint))]/50"
                    : "border-white/10 hover:border-white/25",
                )}
              >
                <span
                  className="block h-12 w-full"
                  style={{ background: preset.preview }}
                  aria-hidden="true"
                />
                <span className="flex items-center justify-between gap-1 px-2 py-1.5">
                  <span className="truncate text-[11px] font-semibold">{preset.name}</span>
                  {selected ? <Check className="size-3 shrink-0 text-[rgb(var(--tint))]" /> : null}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* preview + actions */}
      <section className="p-3">
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-sm font-medium">{draft.name}</p>
          <span className="text-[11px] text-muted-foreground">
            {isActive ? "Live on the app background" : "Preview"}
          </span>
        </div>
        <div className="relative aspect-video overflow-hidden rounded-lg border border-white/[0.08] bg-black">
          <LiveWallpaperSurface config={draft} className="absolute inset-0" />
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={apply} className={PRIMARY}>
            <Play className="size-3.5" />
            Apply
          </button>
          <button type="button" onClick={reset} className={GHOST}>
            <RotateCcw className="size-3.5" />
            Reset
          </button>
          <button type="button" onClick={save} className={GHOST}>
            <Save className="size-3.5" />
            Save
          </button>
          <button type="button" onClick={duplicate} className={GHOST}>
            <ImagePlus className="size-3.5" />
            Duplicate
          </button>
        </div>
        <p
          role="status"
          aria-live="polite"
          className="mt-2 min-h-4 text-[11px] font-medium text-[rgb(var(--tint))]"
        >
          {status}
        </p>
      </section>

      {/* colours */}
      <section className="p-3">
        <p className="mb-2 text-sm font-medium">Colours</p>
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-white/[0.07] bg-black/20 p-1">
          {(
            [
              ["album", "Album art"],
              ["preset", "Preset"],
              ["custom", "Custom"],
            ] as const
          ).map(([id, label]) => {
            const selected = draft.params.colorSource === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    params: { ...prev.params, colorSource: id },
                  }))
                }
                aria-pressed={selected}
                className={cn(
                  "rounded-md px-2 py-1.5 text-[11px] font-semibold",
                  PRESS,
                  FOCUS,
                  selected
                    ? "bg-white/[0.1] text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
        {draft.params.colorSource === "album" ? (
          <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
            The wallpaper uses the current cover's colours and crossfades when the track
            changes. If the artwork cannot be read, the preset colours are used.
          </p>
        ) : null}
        {draft.params.colorSource === "preset" ? (
          <div className="mt-2 flex items-center gap-1.5">
            {[meta.defaults.primary, meta.defaults.secondary, meta.defaults.accent].map(
              (tint) => (
                <span
                  key={tint}
                  className="size-5 rounded-full ring-1 ring-white/20"
                  style={{ background: `rgb(${tint.split(" ").join(", ")})` }}
                />
              ),
            )}
            <span className="text-[11px] text-muted-foreground">{meta.name} palette</span>
          </div>
        ) : null}
        {draft.params.colorSource === "custom" ? (
          <div className="mt-2 grid grid-cols-3 gap-1.5">
            <ColorInput
              label="Primary"
              value={draft.params.primary}
              onChange={(primary) =>
                setDraft((prev) => ({ ...prev, params: { ...prev.params, primary } }))
              }
            />
            <ColorInput
              label="Secondary"
              value={draft.params.secondary}
              onChange={(secondary) =>
                setDraft((prev) => ({ ...prev, params: { ...prev.params, secondary } }))
              }
            />
            <ColorInput
              label="Accent"
              value={draft.params.accent}
              onChange={(accent) =>
                setDraft((prev) => ({ ...prev, params: { ...prev.params, accent } }))
              }
            />
          </div>
        ) : null}
      </section>

      {/* effect controls */}
      <section className="p-3">
        <div className="mb-2 flex items-center justify-between">
          <p className="text-sm font-medium">{meta.name} settings</p>
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            Quality
            <select
              value={draft.params.quality}
              onChange={(event) =>
                setDraft((prev) => ({
                  ...prev,
                  params: {
                    ...prev.params,
                    quality: event.target.value as "high" | "balanced" | "low",
                  },
                }))
              }
              className={cn(
                "rounded-md border border-white/10 bg-black/40 px-1.5 py-1 text-[11px] text-foreground",
                FOCUS,
              )}
            >
              <option value="high">High</option>
              <option value="balanced">Balanced</option>
              <option value="low">Low</option>
            </select>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {meta.controls.map((key) => {
            const bounds = LIVE_PARAM_META[key];
            return (
              <Slider
                key={key}
                label={bounds.label}
                value={draft.params[key]}
                min={bounds.min}
                max={bounds.max}
                step={bounds.step}
                suffix={bounds.suffix}
                onChange={(value) => setParam(key, value)}
              />
            );
          })}
        </div>
      </section>

      {/* custom background */}
      <section className="p-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Your own background</p>
            <p className="text-xs text-muted-foreground">
              An image or looping video under the effect. Stored on this device.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className={cn(GHOST, "shrink-0 px-2.5 py-1 text-[11px]")}
          >
            {uploading ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Upload className="size-3.5" />
            )}
            Upload
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(event) => void upload(event.target.files?.[0])}
          />
        </div>
        {uploadError ? (
          <p className="mt-2 text-[11px] font-medium text-destructive">{uploadError}</p>
        ) : null}
        {draft.background ? (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-white/10 px-2 py-1 text-[11px] text-muted-foreground">
              {draft.background.type === "video" ? "Video" : "Image"} added
            </span>
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              Fit
              <select
                value={draft.background.fit}
                onChange={(event) =>
                  setDraft((prev) => ({
                    ...prev,
                    background: prev.background
                      ? { ...prev.background, fit: event.target.value as LiveFit }
                      : null,
                  }))
                }
                className={cn(
                  "rounded-md border border-white/10 bg-black/40 px-1.5 py-1 text-[11px] text-foreground",
                  FOCUS,
                )}
              >
                <option value="cover">Cover</option>
                <option value="contain">Contain</option>
                <option value="fill">Fill</option>
              </select>
            </label>
            <button
              type="button"
              onClick={removeBackground}
              className={cn(
                "inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground",
                PRESS,
                FOCUS,
              )}
            >
              <Trash2 className="size-3.5" /> Remove
            </button>
          </div>
        ) : null}
      </section>

      {/* saved + name */}
      <section className="p-3">
        <div className="flex items-center gap-2">
          <input
            value={draft.name}
            onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === "Enter") commitName();
            }}
            aria-label="Wallpaper name"
            className={cn(
              "min-w-0 flex-1 rounded-lg border border-white/10 bg-black/20 px-2.5 py-1.5 text-xs",
              FOCUS,
            )}
          />
          <span className="text-[11px] text-muted-foreground">
            {saved.some((entry) => entry.id === draft.id) ? "Saved" : "Not saved yet"}
          </span>
        </div>
        {saved.length > 0 ? (
          <ul className="mt-2.5 flex flex-col gap-1">
            {saved.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center gap-2 rounded-lg border border-white/[0.06] px-2 py-1.5"
              >
                <span
                  className="size-4 shrink-0 rounded-full ring-1 ring-white/20"
                  style={{ background: LIVE_PRESET_BY_ID[entry.preset].preview }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-[11px] font-medium">
                  {entry.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(entry);
                    applyLiveWallpaper(entry);
                    setStatus(`${entry.name} applied`);
                  }}
                  className={cn(
                    "text-[11px] font-semibold text-[rgb(var(--tint))]",
                    PRESS,
                    FOCUS,
                  )}
                >
                  Apply
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteSavedLiveWallpaper(entry.id);
                    if (draft.id === entry.id) setDraft(createLiveConfig(entry.preset));
                  }}
                  aria-label={`Delete ${entry.name}`}
                  className={cn(
                    "text-muted-foreground hover:text-foreground",
                    PRESS,
                    FOCUS,
                  )}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {/* coordinated themes */}
      <section className="p-3">
        <p className="text-sm font-medium">Coordinated themes</p>
        <p className="mb-2 text-xs text-muted-foreground">
          Set the wallpaper, accent and scene together. Choosing one replaces the current
          combination. Editing a wallpaper on its own leaves the theme alone.
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {LIVE_THEMES.map((theme) => (
            <button
              key={theme.id}
              type="button"
              onClick={() => applyTheme(theme.id)}
              className={cn(
                "rounded-lg border border-white/10 px-2.5 py-2 text-left hover:border-[rgb(var(--tint))]/50",
                PRESS,
                FOCUS,
              )}
            >
              <span className="block text-[11px] font-semibold">{theme.name}</span>
              <span className="mt-0.5 block text-[10px] leading-4 text-muted-foreground">
                {theme.tagline}
              </span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
