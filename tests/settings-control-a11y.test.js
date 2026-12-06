import { describe, expect, test } from "bun:test";
import { readSource } from "./helpers/tailwind-css.js";

const settingsDialog = readSource("src/components/settings/SettingsDialog.tsx");
const sliderPrimitive = readSource("src/components/ui/slider.tsx");
const sections = {
  GlassBlurSection: readSource("src/components/settings/GlassBlurSection.tsx"),
  CardTransparencySection: readSource(
    "src/components/settings/CardTransparencySection.tsx",
  ),
  ExplorationSection: readSource("src/components/settings/ExplorationSection.tsx"),
  WallpaperStudio: readSource("src/components/settings/WallpaperStudio.tsx"),
};

/**
 * A switch whose state is only a colour is invisible to anybody using a screen
 * reader: "Smart shuffle" sounds the same on and off. A slider whose value is
 * only a number is nearly as bad, because the unit and the meaning are in the
 * markup beside it. These assertions pin the two pieces of ARIA that fix that.
 */

describe("settings controls announce their state and value", () => {
  test("every toggle row is a switch with an on/off state", () => {
    const toggleRow = settingsDialog.slice(
      settingsDialog.indexOf("function ToggleRow("),
    );
    expect(toggleRow.length).toBeGreaterThan(0);
    expect(toggleRow).toContain('role="switch"');
    expect(toggleRow).toContain("aria-checked={on}");
    // A button with aria-checked but no switch role is invalid ARIA and is
    // ignored, so the role is what makes the state count.
    expect(toggleRow.indexOf('role="switch"')).toBeLessThan(
      toggleRow.indexOf("aria-checked={on}"),
    );
  });

  test("the slider forwards aria-valuetext to the element that owns the role", () => {
    const thumb = sliderPrimitive.slice(
      sliderPrimitive.indexOf("SliderPrimitive.Thumb"),
    );
    expect(thumb).toContain('aria-valuetext={props["aria-valuetext"]}');
  });

  test("every settings slider gives a spoken value, not a bare number", () => {
    // The wallpaper studio wraps a native `<input type="range">` instead of the
    // shared slider, so it is checked where it is rendered below.
    const sources = {
      settingsDialog,
      GlassBlurSection: sections.GlassBlurSection,
      CardTransparencySection: sections.CardTransparencySection,
      ExplorationSection: sections.ExplorationSection,
    };
    for (const [name, source] of Object.entries(sources)) {
      // `<Slider` followed by whitespace, so `<SlidersHorizontal` is not a hit.
      const sliders = source.match(/<Slider\s[\s\S]*?\/>/g) ?? [];
      expect(`${name}: ${sliders.length}`).not.toBe(`${name}: 0`);
      for (const markup of sliders) {
        expect(`${name}: ${markup.includes("aria-valuetext")}`).toBe(
          `${name}: true`,
        );
      }
    }
  });

  test("the units the values carry are the ones the rows display", () => {
    expect(sections.GlassBlurSection).toContain("`${glassBlur}% blur`");
    expect(sections.CardTransparencySection).toContain(
      "`${cardTransparency}% see-through`",
    );
    // The exploration slider speaks the same plain-language band the row shows.
    expect(sections.ExplorationSection).toContain("describe(exploration, tuning)");
    // EqSlider reuses its visible readout for the spoken one.
    expect(settingsDialog).toContain("aria-valuetext={display}");
    // The wallpaper studio's native range input carries the unit too.
    const rangeInput = sections.WallpaperStudio.slice(
      sections.WallpaperStudio.indexOf('type="range"'),
    );
    expect(rangeInput).toContain("aria-valuetext={display}");
  });
});
