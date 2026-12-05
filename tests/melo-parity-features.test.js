import { beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

/**
 * The three no-key Melo parity features, against the real modules.
 *
 *  - track rename: validation, rejection, persistence and the fact that a
 *    rejected rename never clears the title that was already there;
 *  - lyric timing: the global offset and per-line nudges must change WHICH
 *    line the highlight resolves to, not just a number in state;
 *  - download formats: only a format the backend can actually produce may be
 *    selectable, everything else is listed as unavailable.
 */

const win = new Window({ url: "https://example.test/" });
globalThis.window = win;
globalThis.document = win.document;
globalThis.navigator = win.navigator;
globalThis.localStorage = win.localStorage;

win.localStorage.clear();

const titles = await import("../src/lib/trackTitles.ts");
const sync = await import("../src/lib/lyricSync.ts");
const formats = await import("../src/lib/downloadFormats.ts");
const customCss = await import("../src/lib/meloCustomCss.ts");
const tvKaraoke = await import("../src/lib/meloTvKaraoke.ts");

beforeAll(() => {
  win.localStorage.clear();
  titles.useTrackTitles.setState({ titles: {} });
});

describe("track rename", () => {
  test("normalises whitespace and rejects an empty name", () => {
    expect(titles.normalizeTrackTitle("  Work   Song \n")).toBe("Work Song");
    expect(titles.isValidTrackTitle("   ")).toBe(false);
    expect(titles.isValidTrackTitle("")).toBe(false);
    expect(titles.isValidTrackTitle("Loser")).toBe(true);
  });

  test("renames, exposes the new title, and persists it", () => {
    const store = titles.useTrackTitles.getState();
    expect(store.renameTrack("yt:abc", "  My   Title ")).toBe(true);
    expect(titles.displayTitle({ id: "yt:abc", title: "Loser" })).toBe(
      "My Title",
    );
    const stored = JSON.parse(win.localStorage.getItem("synq.trackTitles"));
    expect(stored["yt:abc"]).toBe("My Title");
  });

  test("an empty rename is refused and the previous title survives", () => {
    const store = titles.useTrackTitles.getState();
    expect(store.renameTrack("yt:abc", "   ")).toBe(false);
    // Still the last good name, neither the empty string nor the old source.
    expect(titles.displayTitle({ id: "yt:abc", title: "Loser" })).toBe(
      "My Title",
    );
    expect(JSON.parse(win.localStorage.getItem("synq.trackTitles"))["yt:abc"]).toBe(
      "My Title",
    );
  });

  test("a cleared override falls back to the catalogue title", () => {
    titles.useTrackTitles.getState().clearTitle("yt:abc");
    expect(titles.displayTitle({ id: "yt:abc", title: "Loser" })).toBe("Loser");
  });
});

describe("lyric timing", () => {
  const lines = [
    { t: 0, text: "one" },
    { t: 10, text: "two" },
    { t: 20, text: "three" },
  ];

  /** The same loop useTrackLyrics runs, so this pins the real behaviour. */
  function activeIndex(list, clock) {
    let idx = -1;
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].t <= clock + 0.2) idx = i;
      else break;
    }
    return idx;
  }

  test("a positive offset holds the lyrics back, a negative pulls them forward", () => {
    expect(activeIndex(lines, sync.lyricClock(12, 0))).toBe(1);
    // +3s offset at t=12 compares as t=9: the line at 10 is not reached yet.
    expect(activeIndex(lines, sync.lyricClock(12, 3000))).toBe(0);
    // -3s offset at t=12 compares as t=15: still line 1, but close to line 2.
    expect(activeIndex(lines, sync.lyricClock(7, -3000))).toBe(1);
    // Same song, different offset, different highlighted line.
    expect(activeIndex(lines, sync.lyricClock(21, 0))).toBe(2);
    expect(activeIndex(lines, sync.lyricClock(21, 3000))).toBe(1);
  });

  test("offset formatting, clamping and step", () => {
    expect(sync.formatOffset(0)).toBe("0.00s");
    expect(sync.formatOffset(250)).toBe("+0.25s");
    expect(sync.formatOffset(-500)).toBe("−0.50s");
    expect(sync.clampOffsetMs(99999)).toBe(5000);
    expect(sync.clampOffsetMs(-99999)).toBe(-5000);
    expect(sync.LYRIC_OFFSET_STEP_MS).toBe(250);
  });

  test("the offset persists across a reload", () => {
    sync.useLyricSync.getState().nudgeOffset(500);
    expect(win.localStorage.getItem("synq.lyricOffsetMs")).toBe("500");
    sync.useLyricSync.getState().resetOffset();
    expect(win.localStorage.getItem("synq.lyricOffsetMs")).toBe("0");
  });

  test("a per-line nudge moves that line and is persisted with the track", () => {
    sync.useLyricSync.getState().nudgeLine("yt:abc", 1, 500);
    const shifted = sync.applyLineOffsets(lines, { 1: 0.5 });
    expect(shifted[1].t).toBe(10.5);
    expect(shifted[0].t).toBe(0);
    // It changes the answer for a time between the old and new stamp.
    expect(activeIndex(lines, 10.2)).toBe(1);
    expect(activeIndex(shifted, 10.2)).toBe(0);

    const stored = JSON.parse(win.localStorage.getItem("synq.lyricLineOffsets"));
    expect(stored["yt:abc"]["1"]).toBe(0.5);

    sync.useLyricSync.getState().resetLines("yt:abc");
    const cleared = JSON.parse(win.localStorage.getItem("synq.lyricLineOffsets"));
    expect(cleared["yt:abc"]).toBeUndefined();
  });
});

describe("lyric tuning", () => {
  test("speed maps to a real transition duration and clamps", () => {
    expect(sync.lyricTransitionMs(15)).toBe(280);
    expect(sync.lyricTransitionMs(5)).toBe(440);
    expect(sync.lyricTransitionMs(25)).toBe(120);
    expect(sync.lyricTransitionMs(999)).toBe(120);
  });

  test("tighter gradient means a narrower wipe band", () => {
    // 24 is a hard edge, 14 leaves a 10% band, 2 is the widest smear.
    expect(sync.gradientStops(0.5, 24)).toEqual({ from: 50, to: 50 });
    expect(sync.gradientStops(0.5, 14)).toEqual({ from: 40, to: 60 });
    expect(sync.gradientStops(0, 2)).toEqual({ from: 0, to: 22 });
    expect(sync.gradientStops(1, 2)).toEqual({ from: 78, to: 100 });
    expect(sync.gradientStops(-1, 24)).toEqual({ from: 0, to: 0 });
  });

  test("tuning is clamped and persisted", () => {
    sync.useLyricSync.getState().setTuning({ speed: 99, tightness: 99 });
    expect(sync.useLyricSync.getState().tuning).toEqual({
      speed: 25,
      tightness: 24,
    });
    const stored = JSON.parse(localStorage.getItem("synq.lyricTuning"));
    expect(stored).toEqual({ speed: 25, tightness: 24 });
  });
});

describe("custom css", () => {
  test("a closing style tag cannot break out of the sheet", () => {
    expect(customCss.normalizeCustomCss("a{}</style><script>")).toBe(
      "a{}<\\/style><script>",
    );
  });

  test("applies, updates and removes the stylesheet", () => {
    customCss.applyCustomCss(".melo-panel{--x:1}");
    const el = document.getElementById(customCss.customCssStyleId());
    expect(el?.textContent).toBe(".melo-panel{--x:1}");
    // Re-applying keeps ONE slot rather than stacking sheets.
    customCss.applyCustomCss("body{--y:2}");
    expect(document.querySelectorAll("#melo-custom-css")).toHaveLength(1);
    expect(el?.textContent).toBe("body{--y:2}");
    customCss.applyCustomCss("   ");
    expect(document.getElementById(customCss.customCssStyleId())).toBeNull();
  });

  test("persists only non-empty css", () => {
    customCss.writeCustomCss(".a{}");
    expect(localStorage.getItem("melo.customCss")).toBe(".a{}");
    customCss.writeCustomCss("");
    expect(localStorage.getItem("melo.customCss")).toBeNull();
  });
});

describe("download formats", () => {
  test("the original is the only producible choice", () => {
    const options = formats.downloadFormatOptions("jamendo");
    const available = options.filter((option) => option.available);
    expect(available).toHaveLength(1);
    expect(available[0].id).toBe("original");
    // The name is honest about the real container instead of listing a
    // second, identical-looking "MP3" radio button.
    expect(available[0].label).toBe("Original (MP3)");
  });

  test("every other container is listed but unavailable, with a reason", () => {
    const options = formats.downloadFormatOptions("soundcloud");
    const unavailable = options.filter((option) => !option.available);
    expect(unavailable.length).toBe(options.length - 1);
    for (const option of unavailable) {
      expect(option.detail).toContain("Not available");
    }
    expect(formats.defaultDownloadFormat("soundcloud")).toBe("original");
  });

  test("an unknown provider still defaults to the original", () => {
    expect(formats.defaultDownloadFormat(null)).toBe("original");
    expect(formats.downloadFormatOptions(null)[0].available).toBe(true);
  });
});

describe("tv karaoke preferences", () => {
  test("a hand-edited blob is clamped on read", () => {
    win.localStorage.setItem(
      "melo_tvk",
      JSON.stringify({
        scale: 99,
        visualizer: "0",
        visualizerLyrics: 0,
        visualizerOpacity: 12,
      }),
    );
    const prefs = tvKaraoke.readMeloTvPrefs();
    expect(prefs.scale).toBe(tvKaraoke.MELO_TVK_SCALE_MAX);
    expect(prefs.visualizer).toBe(false);
    expect(prefs.visualizerLyrics).toBe(false);
    expect(prefs.visualizerOpacity).toBe(tvKaraoke.MELO_TVK_OPACITY_MAX);
  });

  test("garbage falls back to the defaults instead of a broken view", () => {
    win.localStorage.setItem("melo_tvk", "{not json");
    expect(tvKaraoke.readMeloTvPrefs()).toEqual(tvKaraoke.MELO_TVK_DEFAULTS);
    win.localStorage.setItem("melo_tvk", JSON.stringify({ scale: "abc" }));
    expect(tvKaraoke.readMeloTvPrefs().scale).toBe(
      tvKaraoke.MELO_TVK_DEFAULTS.scale,
    );
  });

  test("the lyric-size scale stays on its step and clamps at both ends", () => {
    expect(tvKaraoke.clampMeloTvScale(1.03)).toBe(1);
    expect(tvKaraoke.clampMeloTvScale(99)).toBe(tvKaraoke.MELO_TVK_SCALE_MAX);
    expect(tvKaraoke.clampMeloTvScale(-5)).toBe(tvKaraoke.MELO_TVK_SCALE_MIN);
  });

  test("a change is written back as its clamped value", () => {
    tvKaraoke.useMeloTvKaraoke.setState({
      prefs: { ...tvKaraoke.MELO_TVK_DEFAULTS },
    });
    tvKaraoke.useMeloTvKaraoke
      .getState()
      .setPrefs({ scale: 5, visualizerOpacity: -1 });
    const stored = JSON.parse(win.localStorage.getItem("melo_tvk"));
    expect(stored.scale).toBe(tvKaraoke.MELO_TVK_SCALE_MAX);
    expect(stored.visualizerOpacity).toBe(tvKaraoke.MELO_TVK_OPACITY_MIN);
  });
});
