import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check,
  HardDrive,
  Image as ImageIcon,
  Info,
  LayoutGrid,
  Music2,
  Paintbrush,
  Palette,
  Plug,
  Puzzle,
  Settings as SettingsIcon,
  SlidersHorizontal,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { LYRICS_SOURCES, LYRICS_SOURCE_META } from "@/lib/lyricsSource";
import {
  lyricTransitionMs,
  LYRIC_SPEED_MAX,
  LYRIC_SPEED_MIN,
  LYRIC_TIGHTNESS_MAX,
  LYRIC_TIGHTNESS_MIN,
  useLyricSync,
} from "@/lib/lyricSync";
import { MAX_CUSTOM_CSS } from "@/lib/meloCustomCss";
import { useMeloSmoothPresets } from "@/lib/meloSmoothPresets";
import {
  MELO_TVK_OPACITY_MAX,
  MELO_TVK_OPACITY_MIN,
  useMeloTvKaraoke,
} from "@/lib/meloTvKaraoke";
import { useShellStore } from "@/lib/shell";
import { ACCENT_CHOICES } from "@/lib/accentColors";
import {
  setMeloUiPrefs,
  useMeloUiPrefs,
  type MeloEngineButtons,
} from "@/lib/meloUiPrefs";
import { usePlayerStore } from "@/store/player";
import { MeloModal, type MeloTone } from "./MeloModal";

/**
 * Melo's settings tree, as an in-shell surface.
 *
 * The reference is a full route with a sticky category rail and one card stack
 * per category. Here it is a sheet over the shell, because Melo is the app you
 * are already inside: closing settings returns you exactly where you were.
 *
 * The contract for every row:
 *  - SYNQ has the feature → the control reads and writes SYNQ's own store, and
 *    the value is the value SYNQ will use after a reload.
 *  - SYNQ does not → the row keeps Melo's label and control shape, is marked
 *    disabled, and says so. No row pretends.
 */

export type MeloSettingsCategory =
  | "interface"
  | "theme"
  | "banners"
  | "tracks"
  | "integrations"
  | "storage"
  | "advanced"
  | "about"
  | "custom-themes"
  | "plugins";

export type MeloBannerPrefs = { opacity: number; blur: number };

const CATEGORIES: {
  id: MeloSettingsCategory;
  label: string;
  icon: LucideIcon;
}[] = [
  { id: "interface", label: "Interface", icon: LayoutGrid },
  { id: "theme", label: "Theme", icon: Palette },
  { id: "banners", label: "Banners", icon: ImageIcon },
  { id: "tracks", label: "Tracks", icon: Music2 },
  { id: "integrations", label: "Integrations", icon: Plug },
  { id: "storage", label: "Storage", icon: HardDrive },
  { id: "advanced", label: "Advanced", icon: SlidersHorizontal },
  { id: "about", label: "About", icon: Info },
  { id: "custom-themes", label: "Custom themes", icon: Paintbrush },
  { id: "plugins", label: "Plugins", icon: Puzzle },
];

/** A did-nothing row is a broken promise, so every unavailable row says why. */
const UNAVAILABLE = "Not available in SYNQ yet.";

/* ------------------------------------------------------------------ rows */

function Row({
  label,
  hint,
  disabled,
  note,
  children,
}: {
  label: string;
  hint?: string;
  disabled?: boolean;
  note?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`melo-set-row${disabled ? " is-disabled" : ""}`}>
      <div className="melo-set-text">
        <strong>{label}</strong>
        {hint ? <span>{hint}</span> : null}
        {disabled && note !== "" ? (
          <em className="melo-set-note">{note ?? UNAVAILABLE}</em>
        ) : null}
      </div>
      {children ? <div className="melo-set-control">{children}</div> : null}
    </div>
  );
}

function Toggle({
  label,
  on,
  onChange,
  disabled,
}: {
  label: string;
  on: boolean;
  onChange?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`melo-switch${on ? " on" : ""}`}
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
    />
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange?: (id: T) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div className="melo-seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={value === option.id ? "on" : ""}
          aria-pressed={value === option.id}
          disabled={disabled}
          onClick={() => onChange?.(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function SelectRow({
  label,
  value,
  options,
  onChange,
  disabled,
  width,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange?: (value: string) => void;
  disabled?: boolean;
  width?: number;
}) {
  return (
    <select
      className="melo-select melo-set-select"
      aria-label={label}
      value={value}
      disabled={disabled}
      style={width ? { width } : undefined}
      onChange={(event) => onChange?.(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function RangeRow({
  label,
  hint,
  value,
  min,
  max,
  step,
  format,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange?: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className={`melo-set-row stack${disabled ? " is-disabled" : ""}`}>
      <div className="melo-set-range-head">
        <div className="melo-set-text">
          <strong>{label}</strong>
          {hint ? <span>{hint}</span> : null}
          {disabled ? <em className="melo-set-note">{UNAVAILABLE}</em> : null}
        </div>
        <output className="melo-set-value">{format(value)}</output>
      </div>
      <input
        type="range"
        className="melo-audio-range"
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(event) => onChange?.(Number(event.target.value))}
      />
    </div>
  );
}

function ActionRow({
  label,
  hint,
  action,
  onAction,
  disabled,
  note,
  secondary,
  onSecondary,
  secondaryLabel,
  secondaryDisabled,
}: {
  label: string;
  hint?: string;
  action: string;
  onAction?: () => void;
  disabled?: boolean;
  note?: string;
  secondary?: string;
  onSecondary?: () => void;
  secondaryLabel?: string;
  secondaryDisabled?: boolean;
}) {
  return (
    <Row label={label} hint={hint} disabled={disabled} note={note}>
      <div className="melo-set-actions">
        {secondary ? (
          <button
            type="button"
            className="melo-pill"
            onClick={onSecondary}
            disabled={secondaryDisabled}
            aria-label={secondaryLabel ?? secondary}
          >
            {secondary}
          </button>
        ) : null}
        <button
          type="button"
          className="melo-pill"
          onClick={onAction}
          disabled={disabled}
        >
          {action}
        </button>
      </div>
    </Row>
  );
}

function Group({ children }: { children: ReactNode }) {
  return <div className="melo-set-group">{children}</div>;
}

/* -------------------------------------------------------------- sections */

export const MELO_VERSION = "1.0.1";

export function MeloSettingsSheet({
  initialCategory,
  onClose,
  onOpenShortcuts,
  onOpenCache,
  onOpenUpdate,
  notify,
  bannerPrefs,
  onBannerPrefs,
  wallpaper,
  onChooseWallpaper,
  onClearWallpaper,
  customCss,
  onCustomCss,
}: {
  initialCategory: MeloSettingsCategory;
  onClose: () => void;
  onOpenShortcuts: () => void;
  onOpenCache: () => void;
  onOpenUpdate: () => void;
  notify: (text: string, tone?: MeloTone) => void;
  bannerPrefs: MeloBannerPrefs;
  onBannerPrefs: (patch: Partial<MeloBannerPrefs>) => void;
  wallpaper: string | null;
  onChooseWallpaper: (file: File) => void;
  onClearWallpaper: () => void;
  /** The custom stylesheet text, and its one writer. */
  customCss: string;
  onCustomCss: (css: string) => void;
}) {
  const [category, setCategory] = useState(initialCategory);
  const paneRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const themeMode = usePlayerStore((s) => s.themeMode);
  const setThemeMode = usePlayerStore((s) => s.setThemeMode);
  const accentTheme = usePlayerStore((s) => s.accentTheme);
  const setAccentTheme = usePlayerStore((s) => s.setAccentTheme);
  const meloUi = useMeloUiPrefs();
  const performanceMode = usePlayerStore((s) => s.performanceMode);
  const togglePerformanceMode = usePlayerStore((s) => s.togglePerformanceMode);
  const visualizerEnabled = usePlayerStore((s) => s.visualizerEnabled);
  const toggleVisualizer = usePlayerStore((s) => s.toggleVisualizer);
  const hideExplicit = usePlayerStore((s) => s.hideExplicit);
  const toggleHideExplicit = usePlayerStore((s) => s.toggleHideExplicit);
  const crossfade = usePlayerStore((s) => s.crossfade);
  const setCrossfade = usePlayerStore((s) => s.setCrossfade);
  const lyricsSource = usePlayerStore((s) => s.lyricsSource);
  const setLyricsSource = usePlayerStore((s) => s.setLyricsSource);
  const lyricTuning = useLyricSync((s) => s.tuning);
  const setLyricTuning = useLyricSync((s) => s.setTuning);
  const tvPrefs = useMeloTvKaraoke((s) => s.prefs);
  const setTvPrefs = useMeloTvKaraoke((s) => s.setPrefs);
  const discordPresence = usePlayerStore((s) => s.discordPresence);
  const toggleDiscordPresence = usePlayerStore((s) => s.toggleDiscordPresence);
  const animationLevel = usePlayerStore((s) => s.animationLevel);
  const setAnimationLevel = usePlayerStore((s) => s.setAnimationLevel);
  const panelRadius = usePlayerStore((s) => s.interfacePanelRadius);
  const setPanelRadius = usePlayerStore((s) => s.setInterfacePanelRadius);
  const fontScale = usePlayerStore((s) => s.interfaceFontScale);
  const setFontScale = usePlayerStore((s) => s.setInterfaceFontScale);
  const textOpacity = usePlayerStore((s) => s.interfaceTextOpacity);
  const setTextOpacity = usePlayerStore((s) => s.setInterfaceTextOpacity);
  const smoothPresets = useMeloSmoothPresets((s) => s.enabled);
  const setSmoothPresets = useMeloSmoothPresets((s) => s.setEnabled);
  const searchSource = useShellStore((s) => s.searchSource);
  const setSearchSource = useShellStore((s) => s.setSearchSource);

  useEffect(() => {
    paneRef.current?.scrollTo({ top: 0 });
  }, [category]);

  const chooseAccent = (id: string) => {
    setAccentTheme(id);
    const adaptive = id === "auto";
    localStorage.setItem("ss.trackPalettes", adaptive ? "1" : "0");
    window.dispatchEvent(
      new CustomEvent("synq:track-palettes-change", { detail: adaptive }),
    );
  };

  const setEngineButtons = (next: MeloEngineButtons) =>
    setMeloUiPrefs({ engineButtons: next });

  const copyDiagnostics = async () => {
    const report = [
      "SYNQ diagnostics",
      `Version ${MELO_VERSION}`,
      `Route ${window.location.pathname}`,
      `Theme ${themeMode} · accent ${accentTheme} · motion ${animationLevel}`,
      `Viewport ${window.innerWidth}×${window.innerHeight}`,
      navigator.userAgent,
    ].join("\n");
    try {
      await navigator.clipboard.writeText(report);
      notify("Diagnostics copied to the clipboard", "success");
    } catch {
      notify("The browser blocked clipboard access", "error");
    }
  };

  /* ---------------------------------------------------------- interface */

  const interfaceSection = (
    <>
      <Group>
        <Row
          label="Interface language"
          hint="English"
          disabled
          note="SYNQ ships in English only."
        >
          <SelectRow
            label="Interface language"
            value="en"
            options={[{ value: "en", label: "English" }]}
            disabled
          />
        </Row>
        <Row
          label="Hide top titlebar"
          disabled
          note="The browser cannot draw a custom window chrome."
        >
          <Toggle label="Hide top titlebar" on={false} disabled />
        </Row>
        <Row label="UI scale" hint="Scales the whole Melo shell">
          <Segmented
            label="UI scale"
            value={
              meloUi.uiScale === 0.9
                ? "small"
                : meloUi.uiScale === 1.1
                  ? "large"
                  : "default"
            }
            options={[
              { id: "small", label: "Small" },
              { id: "default", label: "Default" },
              { id: "large", label: "Large" },
            ]}
            onChange={(id) =>
              setMeloUiPrefs({
                uiScale: id === "small" ? 0.9 : id === "large" ? 1.1 : 1,
              })
            }
          />
        </Row>
        <RangeRow
          label="Font scale"
          value={fontScale}
          min={85}
          max={125}
          step={5}
          format={(value) => `${value}%`}
          onChange={setFontScale}
        />
        <Row label="Interface font" disabled note="The shell uses SYNQ's type.">
          <Segmented
            label="Interface font"
            value="system"
            options={[
              { id: "google", label: "Google Sans" },
              { id: "sf", label: "SF Pro" },
              { id: "system", label: "System" },
            ]}
            disabled
          />
        </Row>
        <Row label="Icon style" disabled note="The shell uses Lucide icons.">
          <SelectRow
            label="Icon style"
            value="lucide"
            options={[{ value: "lucide", label: "Lucide" }]}
            disabled
          />
        </Row>
        <Row label="Position of searchbar" hint="Where the search pill sits">
          <SelectRow
            label="Position of searchbar"
            value={meloUi.searchbarPosition}
            options={[
              { value: "left", label: "Left" },
              { value: "middle", label: "Middle" },
              { value: "right", label: "Right" },
            ]}
            onChange={(value) =>
              setMeloUiPrefs({
                searchbarPosition:
                  value === "middle"
                    ? "middle"
                    : value === "right"
                      ? "right"
                      : "left",
              })
            }
          />
        </Row>
        <Row label="Search engine" hint="Which service the search box asks">
          <SelectRow
            label="Search engine"
            value={searchSource}
            options={[
              { value: "youtube", label: "YouTube" },
              { value: "soundcloud", label: "SoundCloud" },
            ]}
            onChange={(value) =>
              setSearchSource(value === "soundcloud" ? "soundcloud" : "youtube")
            }
          />
        </Row>
        <Row label="Compact engine buttons" hint="Show only the source initials">
          <Toggle
            label="Compact engine buttons"
            on={meloUi.engineButtons === "compact"}
            onChange={() =>
              setEngineButtons(
                meloUi.engineButtons === "compact" ? "full" : "compact",
              )
            }
          />
        </Row>
        <Row label="Hide engine buttons" hint="Leave the source to the search setting">
          <Toggle
            label="Hide engine buttons"
            on={meloUi.engineButtons === "hidden"}
            onChange={() =>
              setEngineButtons(
                meloUi.engineButtons === "hidden" ? "full" : "hidden",
              )
            }
          />
        </Row>
        <RangeRow
          label="Corner radius"
          value={panelRadius}
          min={8}
          max={40}
          step={4}
          format={(value) => `${value}px`}
          onChange={setPanelRadius}
        />
        <RangeRow
          label="Interface opacity"
          value={100}
          min={20}
          max={100}
          step={5}
          format={(value) => `${value}%`}
          disabled
        />
        <RangeRow
          label="Text opacity"
          value={textOpacity}
          min={55}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          onChange={setTextOpacity}
        />
        <Row label="No-Hand cursor" hint="Use the arrow cursor on buttons">
          <Toggle
            label="No-Hand cursor"
            on={meloUi.noHandCursor}
            onChange={() =>
              setMeloUiPrefs({ noHandCursor: !meloUi.noHandCursor })
            }
          />
        </Row>
        <Row
          label="Show wave visualizer in bottom bar"
          hint="Reactive bars under the playbar"
        >
          <Toggle
            label="Show wave visualizer in bottom bar"
            on={visualizerEnabled}
            onChange={toggleVisualizer}
          />
        </Row>
        <Row label="Playbar visualizer position" disabled note={UNAVAILABLE}>
          <SelectRow
            label="Playbar visualizer position"
            value="icon"
            options={[{ value: "icon", label: "Icon" }]}
            disabled
          />
        </Row>
        <RangeRow
          label="Playbar visualizer opacity"
          value={meloUi.playbarVisualizerOpacity}
          min={0}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          onChange={(value) => setMeloUiPrefs({ playbarVisualizerOpacity: value })}
        />
        <RangeRow
          label="Playbar visualizer sensitivity"
          value={meloUi.playbarVisualizerSensitivity}
          min={0}
          max={200}
          step={1}
          format={(value) => `${value}%`}
          onChange={(value) =>
            setMeloUiPrefs({ playbarVisualizerSensitivity: value })
          }
        />
        <RangeRow
          label="Playbar visualizer smoothness"
          value={meloUi.playbarVisualizerSmoothness}
          min={0}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          onChange={(value) => setMeloUiPrefs({ playbarVisualizerSmoothness: value })}
        />
        <Row label="Connected liquid visualizer" disabled note={UNAVAILABLE}>
          <Toggle label="Connected liquid visualizer" on={false} disabled />
        </Row>
        <Row label="Shaped cover in the bottom bar" disabled note={UNAVAILABLE}>
          <Toggle label="Shaped cover in the bottom bar" on={false} disabled />
        </Row>
        <Row
          label="Shaped covers in Now Playing & Karaoke"
          disabled
          note={UNAVAILABLE}
        >
          <Toggle
            label="Shaped covers in Now Playing & Karaoke"
            on={false}
            disabled
          />
        </Row>
        <Row label="Show explicit tag [E] on tracks">
          <Toggle
            label="Show explicit tag [E] on tracks"
            on={!hideExplicit}
            onChange={toggleHideExplicit}
          />
        </Row>
        <Row label="Visualizer in full karaoke mode" disabled note={UNAVAILABLE}>
          <Toggle label="Visualizer in full karaoke mode" on={false} disabled />
        </Row>
        <Row label="Visualizer with lyrics" disabled note={UNAVAILABLE}>
          <Toggle label="Visualizer with lyrics" on={false} disabled />
        </Row>
        <RangeRow
          label="Visualizer opacity"
          value={40}
          min={0}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          disabled
        />
        <RangeRow
          label="Visualizer smoothness"
          value={60}
          min={0}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          disabled
        />
        <RangeRow
          label="Visualizer sensitivity"
          value={100}
          min={0}
          max={200}
          step={1}
          format={(value) => `${value}%`}
          disabled
        />
        <Row
          label="Performance mode"
          hint="Drop heavy effects to keep playback smooth"
        >
          <Toggle
            label="Performance mode"
            on={performanceMode}
            onChange={togglePerformanceMode}
          />
        </Row>
      </Group>
    </>
  );

  /* -------------------------------------------------------------- theme */

  const themeSection = (
    <>
      <Group>
        <Row
          label="Theme mode"
          hint="SYNQ has no album-auto mode, so AMOLED replaces it."
        >
          <Segmented
            label="Theme mode"
            value={
              themeMode === "light"
                ? "light"
                : themeMode === "amoled"
                  ? "amoled"
                  : "dark"
            }
            options={[
              { id: "light", label: "Light" },
              { id: "dark", label: "Dark" },
              { id: "amoled", label: "AMOLED" },
            ]}
            onChange={(value) => setThemeMode(value)}
          />
        </Row>
        <Row label="Palette style" disabled note="SYNQ builds one fixed palette.">
          <SelectRow
            label="Palette style"
            value="classic"
            options={[{ value: "classic", label: "Classic" }]}
            disabled
          />
        </Row>
        <div className="melo-set-row stack melo-set-swatches-row">
          <div className="melo-set-text">
            <strong>Accent color</strong>
            <span>Tints buttons, highlights and controls</span>
          </div>
          <div className="melo-set-swatches">
            {ACCENT_CHOICES.map((accent) => (
              <button
                key={accent.id}
                type="button"
                className={`melo-set-swatch${accentTheme === accent.id ? " on" : ""}`}
                aria-pressed={accentTheme === accent.id}
                onClick={() => chooseAccent(accent.id)}
              >
                <span
                  className="dot"
                  style={{
                    background: accent.swatch ?? `rgb(${accent.rgb})`,
                  }}
                  aria-hidden
                />
                {accent.label}
                {accentTheme === accent.id ? <Check size={12} /> : null}
              </button>
            ))}
          </div>
        </div>
        <RangeRow
          label="Hue"
          value={270}
          min={0}
          max={360}
          step={1}
          format={(value) => `${value}°`}
          disabled
        />
        <RangeRow
          label="Intensity"
          value={60}
          min={0}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          disabled
        />
        <Row
          label="Apply intensity to background"
          disabled
          note={UNAVAILABLE}
        >
          <Toggle label="Apply intensity to background" on={false} disabled />
        </Row>
        <RangeRow
          label="Brightness"
          value={100}
          min={0}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          disabled
        />
        <RangeRow
          label="Mesh gradient brightness"
          value={40}
          min={0}
          max={100}
          step={1}
          format={(value) => `${value}%`}
          disabled
        />
        <Row label="Highlight buttons" hint="Outline controls on hover">
          <Toggle
            label="Highlight buttons"
            on={meloUi.highlightButtons}
            onChange={() =>
              setMeloUiPrefs({ highlightButtons: !meloUi.highlightButtons })
            }
          />
        </Row>
      </Group>
      <Group>
        <ActionRow
          label="App icon on Home button"
          action="Choose icon"
          disabled
        />
      </Group>
    </>
  );

  /* ------------------------------------------------------------ banners */

  const bannersSection = (
    <>
      <Group>
        <Row
          label="Enable banners"
          disabled
          note="SYNQ has no track-banner shelf."
        >
          <Toggle label="Enable banners" on={false} disabled />
        </Row>
        <Row label="Track banners" disabled note={UNAVAILABLE}>
          <Toggle label="Track banners" on={false} disabled />
        </Row>
        <ActionRow label="Banner media" action="Choose media" disabled />
        <Row label="Banner fit" disabled note={UNAVAILABLE}>
          <SelectRow
            label="Banner fit"
            value="fit"
            options={[
              { value: "fit", label: "Fit" },
              { value: "zoom", label: "Zoom" },
              { value: "stretch", label: "Stretch" },
            ]}
            disabled
          />
        </Row>
        <RangeRow
          label="Banner blur"
          value={0}
          min={0}
          max={12}
          step={1}
          format={(value) => `${value}px`}
          disabled
        />
        <RangeRow
          label="Banner opacity"
          value={60}
          min={20}
          max={100}
          step={5}
          format={(value) => `${value}%`}
          disabled
        />
        <RangeRow
          label="Banner fade"
          value={60}
          min={20}
          max={100}
          step={2}
          format={(value) => `${value}%`}
          disabled
        />
      </Group>
      <Group>
        <ActionRow
          label="Background media"
          hint={
            wallpaper
              ? "Your image sits behind the whole shell"
              : "Choose an image to sit behind the shell"
          }
          action="Choose media"
          onAction={() => fileRef.current?.click()}
          secondary={wallpaper ? "Remove" : undefined}
          onSecondary={onClearWallpaper}
          secondaryLabel="Remove background media"
        />
        <RangeRow
          label="Opacity"
          value={bannerPrefs.opacity}
          min={20}
          max={100}
          step={5}
          format={(value) => `${value}%`}
          onChange={(value) => onBannerPrefs({ opacity: value })}
        />
        <RangeRow
          label="Blur"
          value={bannerPrefs.blur}
          min={0}
          max={40}
          step={1}
          format={(value) => `${value}px`}
          onChange={(value) => onBannerPrefs({ blur: value })}
        />
        <Row label="Cover background" disabled note={UNAVAILABLE}>
          <Toggle label="Cover background" on={false} disabled />
        </Row>
        <RangeRow
          label="Cover background brightness"
          value={30}
          min={5}
          max={100}
          step={5}
          format={(value) => `${value}%`}
          disabled
        />
      </Group>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="melo-set-file"
        aria-hidden
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onChooseWallpaper(file);
        }}
      />
    </>
  );

  /* ------------------------------------------------------------- tracks */

  const tracksSection = (
    <Group>
      <Row label="Show artists in search">
        <Toggle
          label="Show artists in search"
          on={meloUi.showArtistsInSearch}
          onChange={() =>
            setMeloUiPrefs({
              showArtistsInSearch: !meloUi.showArtistsInSearch,
            })
          }
        />
      </Row>
      <Row label="Show My files tab">
        <Toggle
          label="Show My files tab"
          on={meloUi.showMyFiles}
          onChange={() =>
            setMeloUiPrefs({ showMyFiles: !meloUi.showMyFiles })
          }
        />
      </Row>
      <Row label="Show Albums tab">
        <Toggle
          label="Show Albums tab"
          on={meloUi.showAlbums}
          onChange={() => setMeloUiPrefs({ showAlbums: !meloUi.showAlbums })}
        />
      </Row>
      <Row
        label="Smooth preset transitions"
        hint="Glide between sound presets over 400 ms instead of jumping"
      >
        <Toggle
          label="Smooth preset transitions"
          on={smoothPresets}
          onChange={() => setSmoothPresets(!smoothPresets)}
        />
      </Row>
      <Row
        label="Save sound settings"
        disabled
        note="SYNQ always remembers your audio settings."
      >
        <Toggle label="Save sound settings" on disabled />
      </Row>
      <Row label="Wavy progress bar" disabled note={UNAVAILABLE}>
        <Toggle label="Wavy progress bar" on={false} disabled />
      </Row>
      <Row label="Progress bar knob">
        <Toggle
          label="Progress bar knob"
          on={meloUi.progressKnob}
          onChange={() =>
            setMeloUiPrefs({ progressKnob: !meloUi.progressKnob })
          }
        />
      </Row>
      <Row label="Progress bar background">
        <Toggle
          label="Progress bar background"
          on={meloUi.progressBackground}
          onChange={() =>
            setMeloUiPrefs({ progressBackground: !meloUi.progressBackground })
          }
        />
      </Row>
      <RangeRow
        label="Crossfade"
        hint="Seconds of overlap between tracks"
        value={crossfade}
        min={0}
        max={12}
        step={1}
        format={(value) => `${value}s`}
        onChange={setCrossfade}
      />
      <Row label="Stream timeout" disabled note="The resolver times out at 9s.">
        <output className="melo-set-value">9s</output>
      </Row>
      <Row label="Lyrics translation" disabled note={UNAVAILABLE}>
        <Toggle label="Lyrics translation" on={false} disabled />
      </Row>
      <Row label="Translation language" disabled note={UNAVAILABLE}>
        <SelectRow
          label="Translation language"
          value="en"
          options={[{ value: "en", label: "English" }]}
          disabled
        />
      </Row>
      <Row label="Auto-translate" disabled note={UNAVAILABLE}>
        <Toggle label="Auto-translate" on={false} disabled />
      </Row>
      <Row label="Lyrics animation" disabled note={UNAVAILABLE}>
        <SelectRow
          label="Lyrics animation"
          value="inout"
          options={[{ value: "inout", label: "In-out" }]}
          disabled
        />
      </Row>
      <RangeRow
        label="Lyrics animation speed"
        hint={`Line transitions take ${lyricTransitionMs(lyricTuning.speed)} ms`}
        value={lyricTuning.speed}
        min={LYRIC_SPEED_MIN}
        max={LYRIC_SPEED_MAX}
        step={1}
        format={(value) => `${value}`}
        onChange={(value) => setLyricTuning({ speed: value })}
      />

      <Row
        label="Lyrics source"
        hint={LYRICS_SOURCE_META[lyricsSource].description}
      >
        <SelectRow
          label="Lyrics source"
          value={lyricsSource}
          options={LYRICS_SOURCES.map((id) => ({
            value: id,
            label: LYRICS_SOURCE_META[id].label,
          }))}
          onChange={(value) => setLyricsSource(value as typeof lyricsSource)}
        />
      </Row>
      <Row label="Word-by-word source" disabled note={UNAVAILABLE}>
        <SelectRow
          label="Word-by-word source"
          value="auto"
          options={[{ value: "auto", label: "Auto" }]}
          disabled
        />
      </Row>
      <Row label="Word mode style" disabled note={UNAVAILABLE}>
        <SelectRow
          label="Word mode style"
          value="gradient"
          options={[{ value: "gradient", label: "Gradient" }]}
          disabled
        />
      </Row>
      <RangeRow
        label="Gradient tightness"
        hint="Higher is a sharper word-fill edge. The lowest values smear."
        value={lyricTuning.tightness}
        min={LYRIC_TIGHTNESS_MIN}
        max={LYRIC_TIGHTNESS_MAX}
        step={2}
        format={(value) => `${value}`}
        onChange={(value) => setLyricTuning({ tightness: value })}
      />
      {/* The reference's TV-karaoke rows: btn-tvk-visualizer-setting,
          btn-tvk-visualizer-lyrics-setting, slider-tvk-vis-opacity-setting. */}
      <Row
        label="TV karaoke visualizer"
        hint="Draws the ambient spectrum behind the TV lyric view."
      >
        <Toggle
          label="TV karaoke visualizer"
          on={tvPrefs.visualizer}
          onChange={() => setTvPrefs({ visualizer: !tvPrefs.visualizer })}
        />
      </Row>
      <Row
        label="Visualizer behind lyrics"
        hint="Off hides it whenever the TV view has lyrics to read."
      >
        <Toggle
          label="Visualizer behind lyrics"
          on={tvPrefs.visualizerLyrics}
          onChange={() =>
            setTvPrefs({ visualizerLyrics: !tvPrefs.visualizerLyrics })
          }
        />
      </Row>
      <RangeRow
        label="TV visualizer opacity"
        hint="How strongly the spectrum shows on the TV view."
        value={tvPrefs.visualizerOpacity}
        min={MELO_TVK_OPACITY_MIN}
        max={MELO_TVK_OPACITY_MAX}
        step={0.05}
        format={(value) => `${Math.round(value * 100)}%`}
        onChange={(value) => setTvPrefs({ visualizerOpacity: value })}
      />
    </Group>
  );

  /* -------------------------------------------------------- integrations */

  const integrationsSection = (
    <Group>
      <Row
        label="Discord Rich Presence"
        hint="Show what you're listening to on your profile"
      >
        <Toggle
          label="Discord Rich Presence"
          on={discordPresence}
          onChange={toggleDiscordPresence}
        />
      </Row>
      <Row label="Last.fm Scrobbling" hint="Not connected" disabled>
        <button type="button" className="melo-pill" disabled>
          Configure
        </button>
      </Row>
      <Row
        label="Show artist in Discord status"
        hint='Display "Listening to Artist" instead of "Listening to melo" in compact profile status'
        disabled
      >
        <Toggle label="Show artist in Discord status" on disabled />
      </Row>
      {[
        ["Spotify", "Import your playlists"],
        ["YouTube", "Import your playlists"],
        ["YouTube Music", "Import your playlists"],
        ["SoundCloud", "Import your playlists"],
        ["Apple Music", "Import your playlists"],
        ["Yandex Music", "Import your playlists"],
        ["JSON Playlist", "Import from another player's JSON export"],
      ].map(([label, hint]) => (
        <Row key={label} label={label} hint={hint} disabled note={UNAVAILABLE}>
          <button type="button" className="melo-pill" disabled>
            Import
          </button>
        </Row>
      ))}
    </Group>
  );

  /* ------------------------------------------------------------ storage */

  const storageSection = (
    <Group>
      <Row
        label="Clear cache"
        hint="Cached lyrics, web cache and local site data, with their real sizes"
      >
        <button
          type="button"
          className="melo-pill"
          onClick={onOpenCache}
        >
          Open
        </button>
      </Row>
      <Row label="Required tools" hint="yt-dlp and ffmpeg" disabled>
        <button type="button" className="melo-pill" disabled>
          Download
        </button>
      </Row>
      <Row label="Offline library" hint="Not downloaded on this device" disabled>
        <button type="button" className="melo-pill" disabled>
          Clear
        </button>
      </Row>
      <Row label="Music folder" hint="Managed by your browser" disabled>
        <button type="button" className="melo-pill" disabled>
          Change
        </button>
      </Row>
      <Row label="Download folder" hint="Managed by your browser" disabled>
        <button type="button" className="melo-pill" disabled>
          Change
        </button>
      </Row>
      <Row
        label="Export all playlists (JSON)"
        hint="Backup all playlists to a JSON file"
        disabled
        note={UNAVAILABLE}
      >
        <button type="button" className="melo-pill" disabled>
          Export
        </button>
      </Row>
      <Row
        label="Import playlists (JSON)"
        hint="Restore playlists from exported JSON file"
        disabled
        note={UNAVAILABLE}
      >
        <button type="button" className="melo-pill" disabled>
          Import
        </button>
      </Row>
      <Row
        label="Export melo account (.rfacc)"
        hint="Backup full library, playlists, settings and history"
        disabled
        note={UNAVAILABLE}
      >
        <button type="button" className="melo-pill" disabled>
          Export
        </button>
      </Row>
      <Row
        label="Import melo account (.rfacc)"
        hint="Restore a full account backup"
        disabled
        note={UNAVAILABLE}
      >
        <button type="button" className="melo-pill" disabled>
          Import
        </button>
      </Row>
    </Group>
  );

  /* ----------------------------------------------------------- advanced */

  const advancedSection = (
    <Group>
      <Row label="Minimize to tray on close" disabled note="Desktop app only.">
        <Toggle label="Minimize to tray on close" on={false} disabled />
      </Row>
      <Row
        label="Capture media keys (Windows)"
        disabled
        note="Desktop app only."
      >
        <Toggle label="Capture media keys (Windows)" on={false} disabled />
      </Row>
      <Row label="Allow multiple instances" disabled note="Desktop app only.">
        <Toggle label="Allow multiple instances" on={false} disabled />
      </Row>
      <Row
        label="Online lyrics lookup"
        disabled
        note="SYNQ always looks lyrics up online."
      >
        <Toggle label="Online lyrics lookup" on disabled />
      </Row>
      <Row label="Karaoke word highlighting" disabled note={UNAVAILABLE}>
        <Toggle label="Karaoke word highlighting" on disabled />
      </Row>
      <Row label="Auto-scroll synced lyrics" disabled note={UNAVAILABLE}>
        <Toggle label="Auto-scroll synced lyrics" on disabled />
      </Row>
      <Row label="Background mesh gradient" disabled note={UNAVAILABLE}>
        <Toggle label="Background mesh gradient" on={false} disabled />
      </Row>
      <Row label="Mesh follows theme intensity" disabled note={UNAVAILABLE}>
        <Toggle label="Mesh follows theme intensity" on={false} disabled />
      </Row>
      <Row label="Mesh color from current cover" disabled note={UNAVAILABLE}>
        <Toggle label="Mesh color from current cover" on={false} disabled />
      </Row>
      <Row
        label="Lower interface opacity for backgrounds"
        disabled
        note={UNAVAILABLE}
      >
        <Toggle
          label="Lower interface opacity for backgrounds"
          on={false}
          disabled
        />
      </Row>
      <Row label="Clip effects to panels" disabled note={UNAVAILABLE}>
        <Toggle label="Clip effects to panels" on={false} disabled />
      </Row>
      <Row label="Albums" disabled note={UNAVAILABLE}>
        <Toggle label="Albums" on disabled />
      </Row>
      <Row label="Ambient light on home page" disabled note={UNAVAILABLE}>
        <Toggle label="Ambient light on home page" on={false} disabled />
      </Row>
      <Row
        label="Gradients & glow on Playlists, Artists, and Albums"
        disabled
        note={UNAVAILABLE}
      >
        <Toggle
          label="Gradients & glow on Playlists, Artists, and Albums"
          on={false}
          disabled
        />
      </Row>
      <Row label="My Wave recommendations" disabled note={UNAVAILABLE}>
        <Toggle label="My Wave recommendations" on={false} disabled />
      </Row>
      <Row label="Jump back in" disabled note={UNAVAILABLE}>
        <Toggle label="Jump back in" on disabled />
      </Row>
      <Row label="Favorite artists" disabled note={UNAVAILABLE}>
        <Toggle label="Favorite artists" on disabled />
      </Row>
      <Row label="Home layout" disabled note={UNAVAILABLE}>
        <SelectRow
          label="Home layout"
          value="default"
          options={[{ value: "default", label: "Default" }]}
          disabled
        />
      </Row>
      <Row
        label="Reduce motion"
        hint="Calmer transitions across the whole app"
      >
        <Toggle
          label="Reduce motion"
          on={animationLevel !== "full"}
          onChange={() =>
            setAnimationLevel(animationLevel === "full" ? "reduced" : "full")
          }
        />
      </Row>
      <Row label="Connected audio editor" disabled note={UNAVAILABLE}>
        <Toggle label="Connected audio editor" on={false} disabled />
      </Row>
      <ActionRow
        label="CSS editor"
        action="Open editor"
        onAction={() => setCategory("custom-themes")}
      />
    </Group>
  );

  /* -------------------------------------------------------------- about */

  const aboutSection = (
    <>
      <div className="melo-set-hero">
        <div className="melo-set-hero-mark">
          <span className="dot" />
        </div>
        <div className="melo-set-hero-word">
          <strong>melo</strong>
          <span>music player</span>
        </div>
      </div>
      <Group>
        <div className="melo-set-row">
          <div className="melo-set-app">
            <span className="melo-set-app-icon">
              <span className="dot" />
            </span>
            <div className="melo-set-text">
              <strong>melo</strong>
              <span>Version {MELO_VERSION} · updates ship with the app</span>
            </div>
          </div>
          <button
            type="button"
            className="melo-pill"
            onClick={onOpenUpdate}
          >
            Check for updates
          </button>
        </div>
        <Row label="Keyboard shortcuts">
          <button
            type="button"
            className="melo-pill"
            onClick={onOpenShortcuts}
          >
            Keyboard shortcuts
          </button>
        </Row>
        <Row label="Diagnostics">
          <button
            type="button"
            className="melo-pill"
            onClick={() => void copyDiagnostics()}
          >
            Copy diagnostics
          </button>
        </Row>
        <Row label="Logs" disabled note="No log folder in the browser.">
          <button type="button" className="melo-pill" disabled>
            Open logs folder
          </button>
        </Row>
      </Group>
    </>
  );

  /* ------------------------------------------------------ custom themes */

  const customThemesSection = (
    <>
      <div className="melo-set-intro">
        <p>Restyle melo with your own CSS.</p>
        <p>
          Melo loads .css files from a themes folder; a browser tab has no such
          folder, so the sheet lives here instead. It is applied live and kept
          on this device. Nothing is evaluated.
        </p>
        <p>
          Melo sets its colour variables from JavaScript, so a theme must use
          !important to override them (for example{" "}
          <code>--m-accent: 255 64 129 !important</code>).
        </p>
      </div>
      <textarea
        className="melo-css-editor"
        aria-label="Custom CSS"
        spellCheck={false}
        value={customCss}
        maxLength={MAX_CUSTOM_CSS}
        onChange={(event) => onCustomCss(event.target.value)}
        placeholder={".melo-panel {\n  --m-radius-xl: 24px;\n}"}
      />
      <div className="melo-set-toolbar">
        <span className="melo-set-note" aria-live="polite">
          {customCss.trim()
            ? `Applied · ${customCss.length} / ${MAX_CUSTOM_CSS} characters`
            : "No custom CSS. Anything you type applies immediately."}
        </span>
        <button
          type="button"
          className="melo-pill"
          disabled={customCss.length === 0}
          onClick={() => onCustomCss("")}
        >
          Clear
        </button>
      </div>
    </>
  );

  /* ------------------------------------------------------------ plugins */

  const pluginsSection = (
    <>
      <div className="melo-set-intro">
        <p>Plugins are JavaScript files with full access to melo.</p>
        <p>
          Only add plugins you trust. They live in the plugins folder: delete a
          file and the plugin is gone. Ctrl+Shift+R turns every plugin off.
        </p>
      </div>
      <div className="melo-set-toolbar">
        <button type="button" className="melo-pill" disabled>
          Open folder
        </button>
        <button type="button" className="melo-pill" disabled>
          Reload list
        </button>
        <button type="button" className="melo-pill primary" disabled>
          Add
        </button>
      </div>
      <div className="melo-set-empty">
        No plugins. Put .js files into the plugins folder or click Add.
      </div>
    </>
  );

  const sections: Record<MeloSettingsCategory, ReactNode> = {
    interface: interfaceSection,
    theme: themeSection,
    banners: bannersSection,
    tracks: tracksSection,
    integrations: integrationsSection,
    storage: storageSection,
    advanced: advancedSection,
    about: aboutSection,
    "custom-themes": customThemesSection,
    plugins: pluginsSection,
  };

  return (
    <MeloModal
      open
      onClose={onClose}
      title="Settings"
      icon={SettingsIcon}
      className="melo-settings-modal"
    >
      <div className="melo-set-layout">
        <nav className="melo-set-nav" aria-label="Settings categories">
          {CATEGORIES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`melo-set-nav-btn${category === id ? " active" : ""}`}
              aria-current={category === id ? "page" : undefined}
              onClick={() => setCategory(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="melo-set-pane" ref={paneRef}>
          <div className="melo-set-pane-head">
            <h3>{CATEGORIES.find((entry) => entry.id === category)?.label}</h3>
          </div>
          <div className="melo-set-stack" key={category}>
            {sections[category]}
          </div>
        </div>
      </div>
    </MeloModal>
  );
}
