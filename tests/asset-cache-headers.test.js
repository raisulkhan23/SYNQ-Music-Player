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

/** Every rule in the file, in order. Pages applies every rule that matches. */
function headerRules() {
  const out = [];
  let current = null;
  for (const raw of headers.split("\n")) {
    if (raw.trim() === "" || raw.trimStart().startsWith("#")) continue;
    if (!raw.startsWith(" ")) {
      current = { pattern: raw.trim(), headers: {} };
      out.push(current);
      continue;
    }
    if (!current) continue;
    const [name, ...rest] = raw.trim().split(":");
    current.headers[name.trim()] = rest.join(":").trim();
  }
  return out;
}

/** Pages allows one splat per pattern, and it matches anything. */
function patternMatches(pattern, urlPath) {
  const star = pattern.indexOf("*");
  if (star === -1) return pattern === urlPath;
  const head = pattern.slice(0, star);
  const tail = pattern.slice(star + 1);
  return (
    urlPath.length >= head.length + tail.length &&
    urlPath.startsWith(head) &&
    urlPath.endsWith(tail)
  );
}

/** The Cache-Control a request would receive, from every matching rule. */
function cacheControlFor(urlPath) {
  return headerRules()
    .filter((rule) => patternMatches(rule.pattern, urlPath))
    .map((rule) => rule.headers["Cache-Control"])
    .filter(Boolean)
    .join(", ");
}

/**
 * Extensions that can appear under /assets. Vite emits .js and .css today; the
 * rest are here so a future asset type does not silently lose its year.
 */
const ASSET_EXTENSIONS = [
  "js",
  "css",
  "woff2",
  "woff",
  "png",
  "jpg",
  "jpeg",
  "webp",
  "avif",
  "svg",
  "gif",
  "ico",
  "wasm",
  "mp4",
];

describe("first-load delivery is cacheable and not serialised", () => {
  test("hashed bundles are immutable for a year", () => {
    for (const file of [
      "/assets/index-DDY75jkF.js",
      "/assets/index-Bx8kd0Qz.css",
    ]) {
      expect(cacheControlFor(file)).toContain("max-age=31536000");
      expect(cacheControlFor(file)).toContain("immutable");
    }
  });

  test("only real asset extensions inherit the year", () => {
    const immutable = headerRules().filter((rule) =>
      (rule.headers["Cache-Control"] ?? "").includes("immutable"),
    );
    expect(immutable.length).toBeGreaterThan(0);
    for (const rule of immutable) {
      // Suffix match on a build-asset extension, nothing broader.
      expect(rule.pattern.startsWith("/assets/*.")).toBe(true);
      expect(ASSET_EXTENSIONS).toContain(rule.pattern.slice("/assets/*.".length));
    }
    // The two types Vite actually writes into dist/assets.
    const patterns = immutable.map((rule) => rule.pattern);
    expect(patterns).toContain("/assets/*.js");
    expect(patterns).toContain("/assets/*.css");
  });

  test("no bare /assets rule can cache the SPA shell", () => {
    // Pages answers a missing path under /assets with the app shell, and header
    // rules match the REQUEST path, not the file that ends up being served. A
    // bare `/assets/*` rule therefore handed index.html a year of immutable
    // caching under whatever URL was missing.
    expect(headerRules().some((rule) => rule.pattern === "/assets/*")).toBe(
      false,
    );
    for (const urlPath of [
      "/",
      "/home",
      "/about",
      "/assets/",
      "/assets/missing",
      "/assets/missing.html",
      "/assets/missing.json",
      "/assets/manifest.webmanifest",
    ]) {
      expect(cacheControlFor(urlPath)).toBe("");
    }
  });

  test("a missing asset answers with a 404 page, not the app shell", () => {
    // The residual case: a path that already claims to be a .js asset still
    // matches the .js rule. A 404.html INSIDE the asset directory makes Pages
    // answer 404 for those paths, so what a year of immutable caching can hold
    // is a small not-found page rather than the whole application. A nested
    // 404 only covers its own directory, so client-side routes still get the
    // shell; a top-level 404.html would disable the fallback entirely.
    expect(existsSync(path.join(root, "public/assets/404.html"))).toBe(true);
    expect(existsSync(path.join(root, "public/404.html"))).toBe(false);
    const page = readFileSync(path.join(root, "public/assets/404.html"), "utf8");
    expect(page).toContain("<!doctype html>");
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
