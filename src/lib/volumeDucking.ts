import { getAudio } from "@/lib/audio";

/**
 * Smart volume ducking.
 *
 * Briefly lowers the deck's output so a spoken interruption (a now-playing
 * notification, a system cue) is audible over the music, then restores the
 * exact level that was playing. The store's volume is untouched: the slider
 * does not move, the preference is not rewritten, and a duck cannot leave the
 * listener at a quieter level than they chose.
 */

export const DUCK_FACTOR = 0.32;
export const DUCK_DURATION_MS = 1_600;

let timer: ReturnType<typeof setTimeout> | null = null;
/** The level to restore. null means no duck is in flight. */
let restoreTo: number | null = null;

export function duckVolume(
  durationMs = DUCK_DURATION_MS,
  factor = DUCK_FACTOR,
): void {
  const audio = getAudio();
  if (restoreTo === null) restoreTo = audio.volume;
  const ducked = Math.max(0, Math.min(1, restoreTo * factor));
  try {
    audio.volume = ducked;
  } catch {
    /* a media element that refuses volume must not break playback */
  }
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    if (restoreTo !== null) {
      try {
        audio.volume = restoreTo;
      } catch {
        /* ignore */
      }
    }
    restoreTo = null;
    timer = null;
  }, durationMs);
}

/** True while the deck is being ducked. Exported for tests and diagnostics. */
export function isDucking(): boolean {
  return restoreTo !== null;
}
