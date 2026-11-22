import { beforeEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";

/**
 * Interface personalization (melo's "Interface" category).
 *
 * These pin the two properties that make the controls real rather than
 * decorative: the values reach the CSS the layout is built from, and a
 * partial update cannot silently reset the setting the user did not touch.
 */

const win = new Window({ url: "https://example.test/" });
globalThis.window = win;
globalThis.document = win.document;
globalThis.localStorage = win.localStorage;

const prefs = await import("../src/lib/interfacePrefs.ts");

beforeEach(() => {
  win.localStorage.clear();
  win.document.documentElement.removeAttribute("style");
  prefs.resetInterfacePrefs();
});

describe("interface preferences", () => {
  test("a first run lands on melo's defaults", () => {
    const read = prefs.readInterfacePrefs();
    expect(read.panelRadius).toBe(28);
    expect(read.fontScale).toBe(100);
  });

  test("out-of-range and non-numeric values clamp instead of poisoning the layout", () => {
    expect(prefs.clampPanelRadius(-50)).toBe(prefs.MIN_PANEL_RADIUS);
    expect(prefs.clampPanelRadius(9999)).toBe(prefs.MAX_PANEL_RADIUS);
    expect(prefs.clampPanelRadius(Number.NaN)).toBe(prefs.DEFAULT_PANEL_RADIUS);
    expect(prefs.clampFontScale(1)).toBe(prefs.MIN_FONT_SCALE);
    expect(prefs.clampFontScale(1000)).toBe(prefs.MAX_FONT_SCALE);
    expect(prefs.clampFontScale(Number.NaN)).toBe(prefs.DEFAULT_FONT_SCALE);
  });

  test("applying writes the CSS the surfaces are actually built from", () => {
    const applied = prefs.applyInterfacePrefs({ panelRadius: 36 });
    expect(applied.panelRadius).toBe(36);
    const style = win.document.documentElement.style;
    expect(style.getPropertyValue("--radius-panel")).toBe("36px");
    // Derived corners keep their proportion to the panel.
    expect(style.getPropertyValue("--radius-card")).toBe("21px");
    expect(style.getPropertyValue("--radius-cover")).toBe("18px");
  });

  test("font scale reaches the root font size, and 100% restores the default", () => {
    prefs.applyInterfacePrefs({ fontScale: 115 });
    expect(win.document.documentElement.style.fontSize).toBe("115%");
    prefs.applyInterfacePrefs({ fontScale: 100 });
    // Empty means "unset", so a user's own browser default survives.
    expect(win.document.documentElement.style.fontSize).toBe("");
  });

  test("a partial update leaves the other preference alone", () => {
    prefs.applyInterfacePrefs({ panelRadius: 20, fontScale: 110 });
    const after = prefs.applyInterfacePrefs({ panelRadius: 24 });
    expect(after.panelRadius).toBe(24);
    expect(after.fontScale).toBe(110);
    expect(win.document.documentElement.style.fontSize).toBe("110%");
  });

  test("secondary text opacity reaches the muted-foreground variable", () => {
    prefs.applyInterfacePrefs({ textOpacity: 70 });
    expect(
      win.document.documentElement.style.getPropertyValue("--ui-text-alpha"),
    ).toBe("0.7");
    // Clamped, never an invalid CSS value.
    prefs.applyInterfacePrefs({ textOpacity: 5 });
    expect(
      win.document.documentElement.style.getPropertyValue("--ui-text-alpha"),
    ).toBe(String(prefs.MIN_TEXT_OPACITY / 100));
  });

  test("stored preferences are read back, and a corrupt entry falls back to the default", () => {
    win.localStorage.setItem(prefs.PANEL_RADIUS_KEY, "18");
    win.localStorage.setItem(prefs.FONT_SCALE_KEY, "95");
    expect(prefs.readInterfacePrefs()).toEqual({
      panelRadius: 18,
      fontScale: 95,
      textOpacity: 100,
    });

    win.localStorage.setItem(prefs.FONT_SCALE_KEY, "not-a-number");
    expect(prefs.readInterfacePrefs().fontScale).toBe(prefs.DEFAULT_FONT_SCALE);
  });

  test("reset returns both values to the defaults on the DOM", () => {
    prefs.applyInterfacePrefs({ panelRadius: 40, fontScale: 125 });
    const reset = prefs.resetInterfacePrefs();
    expect(reset).toEqual({ panelRadius: 28, fontScale: 100, textOpacity: 100 });
    expect(
      win.document.documentElement.style.getPropertyValue("--radius-panel"),
    ).toBe("28px");
    expect(win.document.documentElement.style.fontSize).toBe("");
  });
});
