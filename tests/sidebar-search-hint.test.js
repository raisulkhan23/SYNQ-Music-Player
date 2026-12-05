import { describe, expect, test } from "bun:test";
import { readSource } from "./helpers/tailwind-css.js";

/**
 * Why the ⌘K hint was clipped, and where it lives now.
 *
 * `CommandPaletteHint` renders a `⌕ Search ⌘K` pill — a magnifier, the word
 * "Search" and a bordered `⌘K` badge, roughly 110px wide with its padding.
 *
 * It was originally mounted ONLY in a 72px collapsed rail, where it overflowed
 * and was sliced off; the fix introduced a width-aware `compact` form. The
 * sidebar was then reconstructed into a single 200px labelled layout, and the
 * rail came BACK (56px) — which re-opened the same bug: the full pill was
 * mounted again and its `⌘K` badge spilled past the rail's border. The mount
 * is now width-aware, so this file pins the invariant instead of a layout:
 * **the palette must be discoverable in the shell, the hint must drive the
 * same store as the ⌘K hotkey, and any rail narrower than the pill must use
 * the compact form.**
 */

const sidebar = readSource("src/components/layout/Sidebar.tsx");
const palette = readSource("src/components/core/CommandPalette.tsx");

describe("the ⌘K hint in the labelled sidebar", () => {
  test("the sidebar mounts exactly one hint, compact whenever the rail is narrow", () => {
    // One mount, and it is bound to the collapsed state rather than always
    // rendering the full pill. That binding is the fix: the full `Search ⌘K`
    // pill cannot fit the 56px rail.
    const mounts = sidebar.match(/<CommandPaletteHint[^>]*\/>/g) ?? [];
    expect(mounts.length).toBe(1);
    expect(mounts[0]).toMatch(/compact=\{sidebarCollapsed\}/);
  });

  test("the narrow rail and the compact form stay paired", () => {
    // The old bug: a ~110px pill inside a 56px rail. If a width below the
    // pill's own size exists, the mount above is what keeps it from clipping.
    const railWidth = /w-\[(\d+)px\]/.exec(sidebar);
    expect(railWidth).toBeTruthy();
    expect(Number(railWidth[1])).toBeLessThan(110);
    expect(sidebar).toMatch(/compact=\{sidebarCollapsed\}/);
  });

  test("the hint is placed above the account row, inside the sidebar", () => {
    // Discoverability: it sits in the sidebar's bottom cluster, adjacent to
    // the account menu, rather than buried in a route.
    const hintIdx = sidebar.indexOf("<CommandPaletteHint");
    const accountIdx = sidebar.indexOf("<AccountMenu");
    expect(hintIdx).toBeGreaterThan(-1);
    expect(accountIdx).toBeGreaterThan(hintIdx);
  });
});

describe("CommandPaletteHint is width-aware", () => {
  test("it takes a `compact` prop that defaults to the full pill", () => {
    expect(palette).toMatch(/compact = false/);
    // The full form has to stay the default so every other caller is
    // unaffected. The span carries a layout class, so match the element, not
    // the text.
    expect(palette).toMatch(/<span[^>]*>Search<\/span>/);
    // ⌘/Ctrl+K now focuses the global search; the palette moved to ⇧K.
    expect(palette).toMatch(/<kbd[^>]*>\s*⌘⇧K\s*<\/kbd>/);
  });

  test("the compact form stays a fixed square, for any future narrow mount", () => {
    expect(palette).toMatch(/if \(compact\) \{/);
    const compactBranch = palette.slice(
      palette.indexOf("if (compact) {"),
      palette.indexOf("if (compact) {") + 900,
    );
    expect(compactBranch).toMatch(/size-9/);
    expect(compactBranch).not.toMatch(/<span[^>]*>Search<\/span>/);
    expect(compactBranch).not.toMatch(/<kbd/);
  });

  test("both forms stay reachable and labelled for assistive tech", () => {
    const compactBranch = palette.slice(
      palette.indexOf("if (compact) {"),
      palette.indexOf("if (compact) {") + 900,
    );
    expect(compactBranch).toMatch(/aria-label="Open command palette"/);
    expect(compactBranch).toMatch(/title="Search \(⌘⇧K\)"/);
  });

  test("the mount drives the same store as the ⌘K hotkey", () => {
    expect(palette).toMatch(
      /export function CommandPaletteHint[\s\S]{0,400}usePalette\(\(s\) => s\.setOpen\)/,
    );
  });
});
