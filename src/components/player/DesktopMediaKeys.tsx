import { useEffect } from "react";
import { usePlayerStore } from "@/store/player";
import {
  setDesktopMediaKeysEnabled,
  subscribeDesktopMediaKeys,
} from "@/lib/desktopMediaKeys";

/**
 * Wires the desktop shell's global media keys onto the ONE player store.
 *
 * Renders nothing and is inert outside the desktop shell. The preference is
 * forwarded every time it changes, including OFF on unmount, because a global
 * shortcut outlives a component: leaving without releasing it would keep the
 * machine's media keys pointing at a window that no longer listens.
 *
 * Actions read the store with `getState()` at call time rather than closing
 * over selected values: the keys fire from outside React's render cycle, so a
 * closed-over `isPlaying` would be as old as the last render.
 */
export function DesktopMediaKeys() {
  const enabled = usePlayerStore((s) => s.desktopMediaKeys);

  // Apply the preference whenever it changes. Kept separate from the unmount
  // cleanup below on purpose: a shared effect would run `false` as the cleanup
  // of every toggle and then immediately `true`, unregistering and re-registering
  // four global shortcuts to change nothing.
  useEffect(() => {
    setDesktopMediaKeysEnabled(enabled);
  }, [enabled]);

  // Unmount only. A global shortcut outlives the component, so it must never
  // stay captured by a window that stopped routing it.
  useEffect(
    () => () => {
      // Block body: the helper reports success, and a cleanup must return
      // nothing (React treats a returned value as a destructor).
      setDesktopMediaKeysEnabled(false);
    },
    [],
  );

  useEffect(
    () =>
      subscribeDesktopMediaKeys((action) => {
        const player = usePlayerStore.getState();
        if (action === "play-pause") {
          player.togglePlay();
          return;
        }
        if (action === "next") {
          player.next();
          return;
        }
        if (action === "previous") {
          player.prev();
          return;
        }
        // "stop" means stop, not pause-and-remember: pause where we are, so a
        // second press resumes rather than restarting the song.
        if (player.isPlaying) player.togglePlay();
      }),
    [],
  );

  return null;
}
