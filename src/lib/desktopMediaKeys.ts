/**
 * Global media keys, renderer side.
 *
 * The main process owns the registration (see `electron/media-keys.cjs`); this
 * module is the narrow contract in front of it. Everything degrades to a no-op
 * outside the desktop shell, so the same app code runs on the web, Android and
 * in Electron without a platform check at every call site.
 *
 * The action names are shared with the main process and validated on the way
 * in: an IPC message is still untrusted input, and an unknown action must never
 * reach the player store.
 */

export type MediaKeyAction = "play-pause" | "next" | "previous" | "stop";

export const MEDIA_KEY_ACTIONS: readonly MediaKeyAction[] = [
  "play-pause",
  "next",
  "previous",
  "stop",
];

export function isMediaKeyAction(value: unknown): value is MediaKeyAction {
  return (
    typeof value === "string" &&
    (MEDIA_KEY_ACTIONS as readonly string[]).includes(value)
  );
}

interface MediaKeysBridge {
  setEnabled: (enabled: boolean) => void;
}

function bridge(): MediaKeysBridge | null {
  if (typeof window === "undefined") return null;
  const desktop = (
    window as Window & {
      synqDesktop?: { isDesktop?: boolean; mediaKeys?: MediaKeysBridge };
    }
  ).synqDesktop;
  if (desktop?.isDesktop !== true) return null;
  if (typeof desktop.mediaKeys?.setEnabled !== "function") return null;
  return desktop.mediaKeys;
}

/** True only in the desktop shell, with a bridge that can take the choice. */
export function desktopMediaKeysSupported(): boolean {
  return bridge() !== null;
}

/**
 * Tell the shell whether to hold the media keys.
 * Returns whether a shell was there to be told.
 */
export function setDesktopMediaKeysEnabled(enabled: boolean): boolean {
  const b = bridge();
  if (!b) return false;
  try {
    b.setEnabled(Boolean(enabled));
    return true;
  } catch {
    return false;
  }
}

/**
 * Subscribe to media-key actions. Returns an unsubscribe function, and a no-op
 * one when there is no shell.
 *
 * The listener is filtered here so a malformed message cannot reach the store.
 */
export function subscribeDesktopMediaKeys(
  listener: (action: MediaKeyAction) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const desktop = (
    window as Window & {
      synqDesktop?: {
        onMediaKeyAction?: (
          cb: (action: unknown) => void,
        ) => () => void;
      };
    }
  ).synqDesktop;
  if (typeof desktop?.onMediaKeyAction !== "function") return () => {};
  try {
    return desktop.onMediaKeyAction((action) => {
      if (isMediaKeyAction(action)) listener(action);
    });
  } catch {
    return () => {};
  }
}
