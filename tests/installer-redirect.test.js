import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const redirects = readFileSync(path.join(root, "public/_redirects"), "utf8");
const version = JSON.parse(
  readFileSync(path.join(root, "package.json"), "utf8"),
).version;

/**
 * `/installers/synq-android.apk` used to be a real file, and the edge kept
 * serving it long after it was removed from the repository: a stale build with
 * a 7-day `s-maxage` in front of it. Installers carry their version in the file
 * name now, so that path must stay a redirect to the current build, not a
 * download.
 */

describe("the unversioned Android URL redirects to the current build", () => {
  test("there is a permanent redirect to the versioned file", () => {
    const rule = redirects.match(
      /^\/installers\/synq-android\.apk\s+\/installers\/synq-android-(\d+\.\d+\.\d+)\.apk\s+301$/m,
    );
    expect(rule).not.toBeNull();
    // Tied to package.json, so a version bump that forgets this line fails here
    // instead of shipping a download link to a build that no longer exists.
    expect(rule?.[1]).toBe(version);
  });

  test("the redirect is evaluated before the SPA fallback", () => {
    const ruleAt = redirects.indexOf("/installers/synq-android.apk");
    const fallbackAt = redirects.search(/^\/\*\s/m);
    expect(ruleAt).toBeGreaterThan(-1);
    expect(fallbackAt).toBeGreaterThan(-1);
    expect(ruleAt).toBeLessThan(fallbackAt);
  });

  test("the target exists and no unversioned APK is published", () => {
    expect(
      existsSync(path.join(root, `public/installers/synq-android-${version}.apk`)),
    ).toBe(true);
    expect(existsSync(path.join(root, "public/installers/synq-android.apk"))).toBe(
      false,
    );
  });

  test("the app links the versioned file, never the unversioned one", () => {
    for (const file of ["src/pages/Landing.tsx", "src/pages/DownloadHub.tsx"]) {
      const source = readFileSync(path.join(root, file), "utf8");
      expect(source).toContain(`installers/synq-android-${version}.apk`);
      expect(source).not.toContain('"installers/synq-android.apk"');
    }
  });
});
