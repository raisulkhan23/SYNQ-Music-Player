/**
 * Interface personalization — melo's "Interface" category.
 *
 * TWO CONTROLS, both real:
 *
 *  - `panelRadius` — the corner of the floating surfaces (content card, playbar,
 *    drawer). melo exposes this as a single radius slider; SYNQ derives the card
 *    and cover corners from it so the composition stays consistent instead of
 *    one surface rounding differently from its neighbours.
 *  - `fontScale` — the app's type size. melo calls this Font scale; here it is
 *    the root font size in percent, so every rem-based size (which is all of
 *    Tailwind's spacing and type scale) scales together.
 *
 * WHY A MODULE AND NOT JUST STORE FIELDS. The radius and the type size have to
 * be applied BEFORE the first paint, or a returning user sees one frame at the
 * defaults and then a jump. Boot, the store and the settings UI all need the
 * same clamping and the same CSS writes, so that logic lives here once.
 *
 * The radius is written in PIXELS, deliberately: font scale changes the rem
 * base, and a rem radius would therefore change the corner whenever the user
 * touched the type size — two settings silently driving each other.
 */

export const PANEL_RADIUS_KEY = "ss.interface.panelRadius";
export const FONT_SCALE_KEY = "ss.interface.fontScale";

/** melo's slider spans a barely-there 8px up to a soft 40px pill. */
export const MIN_PANEL_RADIUS = 8;
export const MAX_PANEL_RADIUS = 40;
export const DEFAULT_PANEL_RADIUS = 28;

export const MIN_FONT_SCALE = 85;
export const MAX_FONT_SCALE = 125;
export const FONT_SCALE_STEP = 5;
export const DEFAULT_FONT_SCALE = 100;

export interface InterfacePrefs {
  panelRadius: number;
  fontScale: number;
}

export const DEFAULT_INTERFACE_PREFS: InterfacePrefs = {
  panelRadius: DEFAULT_PANEL_RADIUS,
  fontScale: DEFAULT_FONT_SCALE,
};

/** Clamp to the slider's range. A non-number is the default, never NaN. */
export function clampPanelRadius(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PANEL_RADIUS;
  return Math.min(
    MAX_PANEL_RADIUS,
    Math.max(MIN_PANEL_RADIUS, Math.round(value)),
  );
}

export function clampFontScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_FONT_SCALE;
  return Math.min(MAX_FONT_SCALE, Math.max(MIN_FONT_SCALE, Math.round(value)));
}

/**
 * The stored preferences.
 *
 * Read defensively: storage can be unavailable (private mode, blocked
 * cookies) and a corrupted value must fall back to the default instead of
 * throwing during boot.
 */
export function readInterfacePrefs(): InterfacePrefs {
  try {
    const radius = localStorage.getItem(PANEL_RADIUS_KEY);
    const scale = localStorage.getItem(FONT_SCALE_KEY);
    return {
      panelRadius:
        radius === null
          ? DEFAULT_PANEL_RADIUS
          : clampPanelRadius(Number(radius)),
      fontScale:
        scale === null ? DEFAULT_FONT_SCALE : clampFontScale(Number(scale)),
    };
  } catch {
    return { ...DEFAULT_INTERFACE_PREFS };
  }
}

/** What is currently on the DOM, so a one-field update does not reset the other. */
let applied: InterfacePrefs | null = null;

function currentPrefs(): InterfacePrefs {
  if (!applied) applied = readInterfacePrefs();
  return applied;
}

/**
 * Write the preferences onto `<html>` and remember what was applied.
 *
 * A partial update merges with the applied values, so the settings UI can move
 * one slider without having to know the other. Returns the values that were
 * ACTUALLY applied, so the caller persists what the user can see.
 */
export function applyInterfacePrefs(
  next: Partial<InterfacePrefs> = {},
): InterfacePrefs {
  const base = currentPrefs();
  const merged: InterfacePrefs = {
    panelRadius: clampPanelRadius(next.panelRadius ?? base.panelRadius),
    fontScale: clampFontScale(next.fontScale ?? base.fontScale),
  };
  applied = merged;

  if (typeof document !== "undefined") {
    const root = document.documentElement;
    const radius = merged.panelRadius;
    // The card and cover keep their existing proportions to the panel (28px
    // panel → 16px card → 14px cover, melo's composition).
    root.style.setProperty("--radius-panel", `${radius}px`);
    root.style.setProperty("--radius-card", `${Math.round(radius * 0.571)}px`);
    root.style.setProperty("--radius-cover", `${Math.round(radius * 0.5)}px`);
    // 100% is the browser default, so restore it rather than pinning 100%:
    // a user who raised their own browser default font size keeps it.
    root.style.fontSize =
      merged.fontScale === DEFAULT_FONT_SCALE ? "" : `${merged.fontScale}%`;
  }

  return merged;
}

/** Land every interface preference back at its default. */
export function resetInterfacePrefs(): InterfacePrefs {
  applied = { ...DEFAULT_INTERFACE_PREFS };
  return applyInterfacePrefs(applied);
}
