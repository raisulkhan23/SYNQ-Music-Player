import { useSyncExternalStore } from "react";

export type MeloEngineButtons = "full" | "compact" | "hidden";
export type MeloSearchbarPosition = "left" | "middle" | "right";
export type MeloUiScale = 0.9 | 1 | 1.1;

export interface MeloUiPrefs {
  engineButtons: MeloEngineButtons;
  showArtistsInSearch: boolean;
  showMyFiles: boolean;
  showAlbums: boolean;
  noHandCursor: boolean;
  highlightButtons: boolean;
  progressKnob: boolean;
  progressBackground: boolean;
  uiScale: MeloUiScale;
  searchbarPosition: MeloSearchbarPosition;
  playbarVisualizerOpacity: number;
  playbarVisualizerSensitivity: number;
  playbarVisualizerSmoothness: number;
}

const KEY = "melo.uiPrefs.v1";

const DEFAULTS: MeloUiPrefs = {
  engineButtons: "full",
  showArtistsInSearch: true,
  showMyFiles: true,
  showAlbums: true,
  noHandCursor: false,
  highlightButtons: false,
  progressKnob: true,
  progressBackground: true,
  uiScale: 1,
  searchbarPosition: "left",
  // 45% is low enough to stay behind the scrub row and high enough that the
  // wave is visible the moment someone switches it on.
  playbarVisualizerOpacity: 45,
  playbarVisualizerSensitivity: 100,
  playbarVisualizerSmoothness: 55,
};

function clampNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
}

function readPrefs(): MeloUiPrefs {
  if (typeof localStorage === "undefined") return DEFAULTS;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const saved = JSON.parse(raw) as Partial<MeloUiPrefs>;
    return {
      ...DEFAULTS,
      ...saved,
      engineButtons:
        saved.engineButtons === "compact" || saved.engineButtons === "hidden"
          ? saved.engineButtons
          : "full",
      uiScale: saved.uiScale === 0.9 || saved.uiScale === 1.1 ? saved.uiScale : 1,
      searchbarPosition:
        saved.searchbarPosition === "middle" || saved.searchbarPosition === "right"
          ? saved.searchbarPosition
          : "left",
      playbarVisualizerOpacity: clampNumber(
        saved.playbarVisualizerOpacity,
        DEFAULTS.playbarVisualizerOpacity,
        0,
        100,
      ),
      playbarVisualizerSensitivity: clampNumber(
        saved.playbarVisualizerSensitivity,
        DEFAULTS.playbarVisualizerSensitivity,
        0,
        200,
      ),
      playbarVisualizerSmoothness: clampNumber(
        saved.playbarVisualizerSmoothness,
        DEFAULTS.playbarVisualizerSmoothness,
        0,
        100,
      ),
    };
  } catch {
    return DEFAULTS;
  }
}

let current = readPrefs();
const listeners = new Set<() => void>();

export function setMeloUiPrefs(patch: Partial<MeloUiPrefs>): void {
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* storage blocked */
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useMeloUiPrefs(): MeloUiPrefs {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => DEFAULTS,
  );
}
