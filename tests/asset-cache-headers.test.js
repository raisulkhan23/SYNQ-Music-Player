import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const headers = readFileSync(path.join(root, "public/_headers"), "utf8");
const indexHtml = readFileSync(path.join(root, "index.html"), "utf8");

/**
 * Two measured first-load costs, pinned so they cannot quietly come back:
 *
 * 1. Pages serves every file with `max-age=0, must-revalidate`, including the
 *    content-hashed bundles. That means each reload and navigation re-checks
 *    the whole JS/CSS payload over the network. A hashed URL is a new URL when
 *    the content changes, so it can be cached for a year.
 * 2. The web fonts were @import-ed from src/index.css, which serialises the
 *    font stylesheet behind the app stylesheet.
 */

function headerBlockFor(rulePath) {
  // A rule is its path line followed by indented header lines.
  const lines = headers.split("\n");
  const at = lines.findIndex((line) => line.trim() === rulePath);
  if (at === -1) return "";
  const block = [];
  for (const line of lines.slice(at + 1)) {
    if (!line.startsWith(" ") && line.trim() !== "") break;
    block.push(line.trim());
  }
  return block.join("\n");
}

describe("first-load delivery is cacheable and not serialised", () => {
  test("hashed bundles are immutable for a year", () => {
    const block = headerBlockFor("/assets/*");
    expect(block).toContain("max-age=31536000");
    expect(block).toContain("immutable");
  });

  test("the document itself still revalidates", () => {
    // It names the current asset hashes, so it must not be cached for long.
    expect(headers).not.toMatch(/^\/\*\s*$/m);
    expect(indexHtml).toContain('rel="stylesheet"');
  });

  test("the font stylesheet is linked, not @import-ed from the app CSS", () => {
    const css = readFileSync(path.join(root, "src/index.css"), "utf8");
    expect(css).not.toMatch(/@import\s+url\(\s*["']?https?:\/\//);
    expect(indexHtml).toContain("fonts.googleapis.com/css2?family=Inter");
    expect(indexHtml).toContain('rel="preconnect" href="https://fonts.gstatic.com"');
  });

  test("the headers file is published with the build", () => {
    // It lives in /public, which Vite copies to dist, where Pages reads it.
    expect(existsSync(path.join(root, "public/_headers"))).toBe(true);
    // Installers get their own, shorter policy: an old APK is a wrong download.
    expect(headerBlockFor("/installers/*")).toContain("max-age=86400");
  });
});
