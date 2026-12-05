/**
 * Global media keys (desktop shell).
 *
 * Melo exposes this as `melo_global_media_keys`: while the app is in the
 * background, the keyboard's play/pause and track keys still reach the player
 * instead of going to whichever window has focus.
 *
 * WHY OPT-IN. Electron's `globalShortcut.register` takes the key from EVERY
 * application on the machine. A music app that grabs the media keys without
 * being asked is the reason people turn the feature off everywhere else, so the
 * default is off and the renderer sends the user's choice explicitly.
 *
 * Deliberately DEPENDENCY-FREE: this only translates four documented
 * accelerators onto the renderer's action names. Registration failures are
 * reported rather than thrown — a key already owned by another app, or a
 * platform that has none, must not break startup.
 *
 * The module is a function of an injected `globalShortcut`, so the behaviour is
 * testable without an Electron process.
 */

/** Renderer-facing action names, one per accelerator. */
const ACCELERATORS = {
  "play-pause": "MediaPlayPause",
  next: "MediaNextTrack",
  previous: "MediaPreviousTrack",
  stop: "MediaStop",
};

let registered = false;

/**
 * Register (or release) the media keys.
 *
 * Returns what actually happened: `failures` lists the actions whose
 * accelerator was refused, so the caller can log honestly instead of claiming
 * every key works.
 */
function setEnabled(globalShortcut, send, enabled) {
  if (!globalShortcut) return { registered: false, failures: [] };
  if (!enabled) {
    unregister(globalShortcut);
    return { registered: false, failures: [] };
  }
  if (registered) return { registered: true, failures: [] };

  const failures = [];
  for (const [action, accelerator] of Object.entries(ACCELERATORS)) {
    let ok = false;
    try {
      ok = globalShortcut.register(accelerator, () => {
        try {
          send(action);
        } catch {
          // A dead window must not take the shortcut host down with it.
        }
      });
    } catch {
      ok = false;
    }
    if (!ok) failures.push(action);
  }
  registered = true;
  return { registered: true, failures };
}

function unregister(globalShortcut) {
  if (!globalShortcut) return;
  for (const accelerator of Object.values(ACCELERATORS)) {
    try {
      globalShortcut.unregister(accelerator);
    } catch {
      /* already gone */
    }
  }
  registered = false;
}

module.exports = { ACCELERATORS, setEnabled, unregister };
