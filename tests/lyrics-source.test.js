import { beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

/**
 * Lyrics source preference.
 *
 * The value decides which provider SYNQ contacts, so these pin the properties
 * that matter: a first run is `auto` (today's behaviour, not a surprise), a
 * corrupt value cannot select a provider that does not exist, and every
 * selectable value has copy to explain it.
 */

const win = new Window({ url: "https://example.test/" });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

import { readSource } from "./helpers/tailwind-css.js";

const source = await import("../src/lib/lyricsSource.ts");

beforeEach(() => {
  win.localStorage.clear();
});

describe("lyrics source preference", () => {
  test("a first run uses automatic, which is the existing behaviour", () => {
    expect(source.readLyricsSource()).toBe("auto");
  });

  test("each real choice is accepted", () => {
    for (const id of source.LYRICS_SOURCES) {
      win.localStorage.setItem(source.LYRICS_SOURCE_KEY, id);
      expect(source.readLyricsSource()).toBe(id);
    }
  });

  test("an unknown or empty value falls back to automatic", () => {
    win.localStorage.setItem(source.LYRICS_SOURCE_KEY, "spotify");
    expect(source.readLyricsSource()).toBe("auto");
    win.localStorage.setItem(source.LYRICS_SOURCE_KEY, "");
    expect(source.readLyricsSource()).toBe("auto");
    expect(source.isLyricsSource("spotify")).toBe(false);
    expect(source.isLyricsSource(null)).toBe(false);
  });

  test("switching sources re-arms the word-lyrics lookup", () => {
    // `wordTriedRef` means "this track's NetEase lookup already ran". Leaving it
    // set when the listener switched away and back meant karaoke stayed off for
    // the rest of the song.
    const hook = readSource("src/components/player/useTrackLyrics.ts");
    const reset = hook.slice(
      hook.indexOf("Word lyrics are per-track AND per-source"),
      hook.indexOf("Word lyrics are per-track AND per-source") + 700,
    );
    expect(reset).toMatch(/wordTriedRef\.current = ""/);
    expect(reset).toMatch(/\[key, lyricsSource\]/);
  });

  test("every selectable source has a label and a description", () => {
    for (const id of source.LYRICS_SOURCES) {
      const meta = source.LYRICS_SOURCE_META[id];
      expect(meta.label.length).toBeGreaterThan(0);
      expect(meta.description.length).toBeGreaterThan(0);
    }
  });
});
