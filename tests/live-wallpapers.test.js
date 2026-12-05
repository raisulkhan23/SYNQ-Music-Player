import { describe, expect, test } from "bun:test";
import {
  LIVE_PRESETS,
  LIVE_PRESET_BY_ID,
  LIVE_PARAM_META,
  LIVE_THEMES,
  createLiveConfig,
  hexToTint,
  parseRgb,
  tintToHex,
  tintString,
} from "../src/lib/liveWallpapers.ts";
import { ACCENT_TINTS } from "../src/lib/accentColors.ts";
import { PRESETS } from "../src/lib/presets.ts";

describe("live wallpaper presets", () => {
  test("there are nine, with unique ids", () => {
    expect(LIVE_PRESETS).toHaveLength(9);
    const ids = LIVE_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("every preset has a distinct visual signature, not a recolour", () => {
    // Two presets that differ only in colour would share every numeric
    // default. Comparing the parameter signature is what catches a ninth
    // gradient wearing a new name.
    const signatures = LIVE_PRESETS.map((preset) => {
      const { primary, secondary, accent, ...rest } = preset.defaults;
      return JSON.stringify(rest);
    });
    expect(new Set(signatures).size).toBe(LIVE_PRESETS.length);
  });

  test("controls are real parameter keys", () => {
    for (const preset of LIVE_PRESETS) {
      expect(preset.controls.length).toBeGreaterThan(0);
      for (const key of preset.controls) {
        expect(LIVE_PARAM_META[key]).toBeDefined();
        expect(typeof preset.defaults[key]).toBe("number");
      }
    }
  });

  test("defaults sit inside the ranges their sliders expose", () => {
    for (const preset of LIVE_PRESETS) {
      for (const [key, bounds] of Object.entries(LIVE_PARAM_META)) {
        const value = preset.defaults[key];
        expect(value).toBeGreaterThanOrEqual(bounds.min);
        expect(value).toBeLessThanOrEqual(bounds.max);
      }
    }
  });
});

describe("configuration creation", () => {
  test("a fresh config carries the preset's own defaults", () => {
    const config = createLiveConfig("synthwave");
    expect(config.preset).toBe("synthwave");
    expect(config.name).toBe(LIVE_PRESET_BY_ID.synthwave.name);
    expect(config.params.primary).toBe(
      LIVE_PRESET_BY_ID.synthwave.defaults.primary,
    );
    expect(config.background).toBeNull();
  });

  test("ids are unique per configuration", () => {
    const a = createLiveConfig("aurora");
    const b = createLiveConfig("aurora");
    expect(a.id).not.toBe(b.id);
  });

  test("overrides are applied without losing the rest", () => {
    const config = createLiveConfig("waves", { speed: 1.4, density: 80 });
    expect(config.params.speed).toBe(1.4);
    expect(config.params.density).toBe(80);
    expect(config.params.quality).toBe(
      LIVE_PRESET_BY_ID.waves.defaults.quality,
    );
  });
});

describe("colour helpers", () => {
  test("hex round-trips through the tint format the app stores", () => {
    for (const hex of ["#cbf48f", "#2368b1", "#000000", "#ffffff"]) {
      expect(tintToHex(hexToTint(hex))).toBe(hex);
    }
  });

  test("parseRgb clamps and rounds", () => {
    expect(parseRgb("300 -5 12.6")).toEqual({ r: 255, g: 0, b: 13 });
    expect(tintString(parseRgb("236 232 223"))).toBe("236 232 223");
  });
});

describe("coordinated themes", () => {
  test("every theme names a real preset", () => {
    for (const theme of LIVE_THEMES) {
      expect(LIVE_PRESET_BY_ID[theme.preset]).toBeDefined();
    }
  });

  test("every theme names an accent the palette actually ships", () => {
    for (const theme of LIVE_THEMES) {
      expect(ACCENT_TINTS[theme.accentTheme]).toBeDefined();
    }
  });

  test("every theme names a scene the preset catalog already uses", () => {
    const scenes = new Set(PRESETS.map((preset) => preset.scene).filter(Boolean));
    for (const theme of LIVE_THEMES) {
      expect(scenes.has(theme.scene)).toBe(true);
    }
  });
});
