import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const indexCss = readFileSync(path.join(root, "src/index.css"), "utf8");
const blurLib = readFileSync(path.join(root, "src/lib/glassBlur.ts"), "utf8");

const DESKTOP = 1440;
const PHONE = 390;

/**
 * Minimal cascade reader, enough for the rules this test cares about.
 *
 * It walks the stylesheet, follows `@media`/`@layer`/`@supports` nesting, and
 * keeps the declarations of the rules whose selector list contains a given
 * selector, in source order (later wins). Conditions other than width
 * (`hover`, `prefers-reduced-motion`, ...) are treated as matching, because a
 * width is the only axis being tested here.
 */
function parseBlocks(source, media = null, out = []) {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, "");
  let buffer = "";
  let i = 0;
  while (i < text.length) {
    if (text[i] !== "{") {
      buffer += text[i];
      i += 1;
      continue;
    }
    const prelude = buffer.trim();
    buffer = "";
    let depth = 1;
    let j = i + 1;
    while (j < text.length && depth > 0) {
      if (text[j] === "{") depth += 1;
      else if (text[j] === "}") depth -= 1;
      j += 1;
    }
    const body = text.slice(i + 1, j - 1);
    if (prelude.startsWith("@media")) {
      parseBlocks(body, prelude, out);
    } else if (prelude.startsWith("@layer") || prelude.startsWith("@supports")) {
      parseBlocks(body, media, out);
    } else if (!prelude.startsWith("@")) {
      out.push({
        selectors: prelude.split(",").map((part) => part.trim().replace(/\s+/g, " ")),
        media,
        body,
      });
    }
    i = j;
  }
  return out;
}

const rules = parseBlocks(indexCss);

function mediaMatches(media, width) {
  if (!media) return true;
  // User preferences are opt-in. A browser with default settings reports none
  // of them, and the `prefers-reduced-transparency` rules drop the blur
  // entirely, so they must not win here.
  if (/prefers-/.test(media)) return false;
  const max = /max-width:\s*(\d+)px/.exec(media);
  const min = /min-width:\s*(\d+)px/.exec(media);
  if (max && width > Number(max[1])) return false;
  if (min && width < Number(min[1])) return false;
  return true;
}

function declarationsOf(body) {
  return body
    .split(";")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const at = entry.indexOf(":");
      return [entry.slice(0, at).trim(), entry.slice(at + 1).trim()];
    });
}

/** Winning declarations for one selector at a viewport width. */
function resolveAt(selector, width) {
  const resolved = new Map();
  for (const rule of rules) {
    if (!rule.selectors.includes(selector)) continue;
    if (!mediaMatches(rule.media, width)) continue;
    for (const [property, value] of declarationsOf(rule.body)) {
      resolved.set(property, value);
    }
  }
  return resolved;
}

/** `calc(var(--glass-blur-liquid, 24px) * 0.92)` at a given slider radius. */
function resolveRadius(expression, liquidPx) {
  const substituted = expression.replace(
    /var\(--glass-blur-liquid,\s*24px\)/g,
    `${liquidPx}px`,
  );
  const calc = /^calc\(\s*([\d.]+)px\s*\*\s*([\d.]+)\s*\)$/.exec(substituted);
  if (!calc) return Number.NaN;
  return Number(calc[1]) * Number(calc[2]);
}

describe("settings glass reads the blur slider at every width", () => {
  // The slider writes --glass-blur-liquid; 100 is the shipped default (24px)
  // and 0 must mean 0px, not "still 22px because the rule hardcoded it".
  const atDefault = 24;
  const atZero = 0;

  for (const [label, width] of [
    ["desktop", DESKTOP],
    ["phone", PHONE],
  ]) {
    test(`${label}: the panel and jump bar take their radius from the variable`, () => {
      for (const selector of [
        ".settings-liquid-glass",
        ".settings-jump-bar",
        ".settings-jump-glass",
      ]) {
        const declarations = resolveAt(selector, width);
        const backdrop = declarations.get("backdrop-filter");
        expect(`${selector} ${label}: ${backdrop}`).toContain(
          `${selector} ${label}: blur(var(--settings-glass-blur))`,
        );
        // A numeric radius here is the bug: it ignores the slider.
        expect(backdrop).not.toMatch(/blur\(\d/);
        // The radius itself must be expressed through the slider's variable.
        expect(declarations.get("--settings-glass-blur")).toBe(
          `calc(var(--glass-blur-liquid, 24px) * ${
            label === "phone" ? "0.67" : selector === ".settings-liquid-glass" ? "0.92" : "0.75"
          })`,
        );
      }
    });

    test(`${label}: 0% removes the blur, 100% keeps the shipped look`, () => {
      const panelRadius = resolveRadius(
        resolveAt(".settings-liquid-glass", width).get("--settings-glass-blur"),
        atZero,
      );
      const panelDefault = resolveRadius(
        resolveAt(".settings-liquid-glass", width).get("--settings-glass-blur"),
        atDefault,
      );
      const jumpDefault = resolveRadius(
        resolveAt(".settings-jump-glass", width).get("--settings-glass-blur"),
        atDefault,
      );

      expect(panelRadius).toBe(0);
      // 22px on desktop, 16px on phones, matching what shipped before the
      // slider existed and the mobile radius treatment in glass.css.
      const expected = label === "phone" ? 16.08 : 22.08;
      expect(panelDefault).toBeCloseTo(expected, 1);
      if (label === "desktop") expect(jumpDefault).toBeCloseTo(18, 1);
    });
  }

  test("the settings rules rely on the build's own prefixing, not a manual twin", () => {
    // A hand-written `-webkit-backdrop-filter` copy of the same declaration
    // makes Tailwind's minifier keep the prefixed one and drop the standard
    // property, which Chrome ignores: the panel then shipped with no blur at
    // all. The build adds the prefix itself, so the source must not.
    for (const selector of [
      ".settings-liquid-glass",
      ".settings-jump-bar",
      ".settings-jump-glass",
    ]) {
      const bodies = rules
        .filter((r) => r.selectors.includes(selector))
        .map((r) => r.body);
      expect(bodies.length).toBeGreaterThan(0);
      expect(bodies.join("\n")).toContain(
        "backdrop-filter: blur(var(--settings-glass-blur))",
      );
      // `none !important` twins in the no-glass rules are fine; a prefixed
      // copy of the blur declaration is what loses the standard property.
      expect(bodies.join("\n")).not.toContain("-webkit-backdrop-filter: blur(");
    }
  });

  test("the slider is what writes the variable these rules read", () => {
    expect(blurLib).toContain('"--glass-blur-liquid"');
    expect(blurLib).toContain("BASE_LIQUID * m");
    // 0 is the only value that must collapse the radius completely.
    expect(blurLib).toContain("MIN_GLASS_BLUR = 0");
  });

  test("no settings rule keeps a hardcoded blur radius", () => {
    const offenders = rules
      .filter((rule) =>
        rule.selectors.some((selector) => selector.includes(".settings-")),
      )
      .flatMap((rule) =>
        declarationsOf(rule.body)
          .filter(([property, value]) =>
            property.endsWith("backdrop-filter") &&
            /blur\(\s*\d/.test(value) &&
            !value.startsWith("none"),
          )
          .map(([, value]) => `${rule.selectors.join(", ")} -> ${value}`),
      );
    expect(offenders).toEqual([]);
  });
});
