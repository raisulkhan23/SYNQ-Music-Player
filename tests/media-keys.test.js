import { beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

/**
 * Global media keys (melo's `melo_global_media_keys`).
 *
 * The registrar is tested against a fake `globalShortcut`, because the property
 * that matters is not "Electron was called" but "the choice is respected": OFF
 * registers nothing, ON maps each accelerator onto the renderer's action, a key
 * another app owns is reported instead of silently assumed, and quitting
 * releases everything.
 */

const win = new Window({ url: "https://example.test/" });
globalThis.window = win;
globalThis.document = win.document;

const mediaKeys = (await import("../electron/media-keys.cjs")).default;
const desktop = await import("../src/lib/desktopMediaKeys.ts");

function fakeShortcut({ refuse = [] } = {}) {
  const handlers = new Map();
  return {
    handlers,
    register(accelerator, callback) {
      if (refuse.includes(accelerator)) return false;
      handlers.set(accelerator, callback);
      return true;
    },
    unregister(accelerator) {
      handlers.delete(accelerator);
    },
  };
}

let active = null;

beforeEach(() => {
  // Module-level state: release whatever the previous test captured.
  if (active) mediaKeys.unregister(active);
  active = fakeShortcut();
});

describe("global media keys (main process)", () => {
  test("the default is OFF — nothing is captured from other applications", () => {
    const sent = [];
    const result = mediaKeys.setEnabled(active, (a) => sent.push(a), false);
    expect(result.registered).toBe(false);
    expect(active.handlers.size).toBe(0);
    expect(sent).toEqual([]);
  });

  test("enabling registers every media key and routes it to the renderer", () => {
    const sent = [];
    const result = mediaKeys.setEnabled(active, (a) => sent.push(a), true);
    expect(result.registered).toBe(true);
    expect(result.failures).toEqual([]);
    expect([...active.handlers.keys()].sort()).toEqual(
      ["MediaNextTrack", "MediaPlayPause", "MediaPreviousTrack", "MediaStop"],
    );

    active.handlers.get("MediaPlayPause")();
    active.handlers.get("MediaNextTrack")();
    active.handlers.get("MediaPreviousTrack")();
    expect(sent).toEqual(["play-pause", "next", "previous"]);
  });

  test("a key another app already owns is reported, not fought over", () => {
    active = fakeShortcut({ refuse: ["MediaPlayPause"] });
    const result = mediaKeys.setEnabled(active, () => {}, true);
    expect(result.registered).toBe(true);
    expect(result.failures).toEqual(["play-pause"]);
    // The rest still work.
    expect(active.handlers.has("MediaNextTrack")).toBe(true);
  });

  test("turning it off, or quitting, releases every accelerator", () => {
    mediaKeys.setEnabled(active, () => {}, true);
    expect(active.handlers.size).toBe(4);
    mediaKeys.unregister(active);
    expect(active.handlers.size).toBe(0);

    // …and re-enabling still works afterwards.
    const again = mediaKeys.setEnabled(active, () => {}, true);
    expect(again.registered).toBe(true);
    expect(active.handlers.size).toBe(4);
  });

  test("a throwing send never takes the shortcut host down", () => {
    mediaKeys.setEnabled(
      active,
      () => {
        throw new Error("window is gone");
      },
      true,
    );
    expect(() => active.handlers.get("MediaStop")()).not.toThrow();
  });
});

describe("global media keys (renderer contract)", () => {
  test("unknown actions are rejected before they can reach the player", () => {
    expect(desktop.isMediaKeyAction("play-pause")).toBe(true);
    expect(desktop.isMediaKeyAction("next")).toBe(true);
    expect(desktop.isMediaKeyAction("delete-everything")).toBe(false);
    expect(desktop.isMediaKeyAction(42)).toBe(false);
  });

  test("outside the desktop shell every call is an honest no-op", () => {
    expect(desktop.desktopMediaKeysSupported()).toBe(false);
    expect(desktop.setDesktopMediaKeysEnabled(true)).toBe(false);
    // A subscription that has nothing to subscribe to is still safe to call.
    const unsubscribe = desktop.subscribeDesktopMediaKeys(() => {
      throw new Error("must never fire without a shell");
    });
    expect(typeof unsubscribe).toBe("function");
    unsubscribe();
  });
});
