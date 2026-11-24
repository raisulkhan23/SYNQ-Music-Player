import { create } from "zustand";

/**
 * The reference's "Smooth preset transitions" switch (`melo_smooth_presets`).
 *
 * Melo glides the sound between two presets instead of jumping, and ships the
 * switch ON — the value is read at apply time, so a preset changed from the
 * drawer respects the setting without any plumbing through the rail. Only an
 * explicit `false` (or a falsy stored string) turns it off; a missing or
 * corrupt value keeps melo's default.
 */

export const SMOOTH_PRESETS_KEY = "melo_smooth_presets";

export function readSmoothPresets(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(SMOOTH_PRESETS_KEY);
    if (raw === null) return true;
    return !["false", "0", "off"].includes(raw.trim().toLowerCase());
  } catch {
    return true;
  }
}

export function writeSmoothPresets(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SMOOTH_PRESETS_KEY, enabled ? "true" : "false");
  } catch {
    /* storage blocked — the session keeps the switch in memory */
  }
}

interface SmoothPresetsStore {
  enabled: boolean;
  setEnabled(enabled: boolean): void;
}

export const useMeloSmoothPresets = create<SmoothPresetsStore>()((set) => ({
  enabled: readSmoothPresets(),
  setEnabled(enabled) {
    writeSmoothPresets(enabled);
    set({ enabled });
  },
}));
