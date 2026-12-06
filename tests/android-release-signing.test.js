import { describe, expect, test } from "bun:test";
import { readSource } from "./helpers/tailwind-css.js";

const workflow = readSource(".github/workflows/release.yml");
const verifier = readSource("scripts/verify-android-apk.mjs");

/**
 * A release asset is installable material, not a build log.
 *
 * The workflow used to build a debug APK whenever the keystore secrets were
 * missing, attach it to the release, and overwrite the genuinely signed APK that
 * was already there. These assertions pin the two things that stop that:
 * the build cannot produce a debug APK, and nothing is attached until the
 * artifact itself has been checked.
 */

describe("the release workflow publishes only a signed, verified APK", () => {
  test("there is no debug build path", () => {
    expect(workflow).not.toContain("assembleDebug");
    expect(workflow).not.toMatch(/signed=false/);
    expect(workflow).not.toContain("gradle assembleDebug");
  });

  test("missing signing secrets stop the job instead of downgrading it", () => {
    expect(workflow).toContain("Missing release signing secrets");
    expect(workflow).toContain("SYNQ_KEYSTORE_BASE64");
    expect(workflow).toContain("SYNQ_KEYSTORE_PASSWORD");
    expect(workflow).toContain("SYNQ_KEY_PASSWORD");
    // The old fallback wrote an env flag and kept going.
    expect(workflow).not.toMatch(/echo "signed=false" >> \$GITHUB_ENV/);
    expect(workflow).not.toMatch(/No keystore secret found; building an unsigned debug APK/);
  });

  test("the APK is verified before any release-facing filename is created", () => {
    const verifyAt = workflow.indexOf("node scripts/verify-android-apk.mjs");
    const stageAt = workflow.indexOf("Stage APK (versioned + stable)");
    expect(verifyAt).toBeGreaterThan(-1);
    expect(stageAt).toBeGreaterThan(-1);
    expect(verifyAt).toBeLessThan(stageAt);
    // An unsigned artifact must also fail the job, not be copied and renamed.
    expect(workflow).toContain("assembleRelease produced no signed APK");
    expect(workflow).toMatch(/! -name '\*unsigned\*'/);
  });

  test("the publishing job re-verifies what it is about to attach", () => {
    const publishAt = workflow.indexOf("Create release and attach installers");
    expect(publishAt).toBeGreaterThan(-1);
    expect(workflow.indexOf("Re-verify the Android assets before publishing")).toBeGreaterThan(-1);
    expect(workflow.indexOf("Re-verify the Android assets before publishing")).toBeLessThan(publishAt);
    expect(workflow).toContain("attached no APK");
  });

  test("the verifier rejects a debug-signed certificate and a version mismatch", () => {
    expect(verifier).toContain("CN=Android Debug");
    expect(verifier).toContain("must never be published as a release asset");
    expect(verifier).toContain("versionName");
    expect(verifier).toContain("expectedCode");
    // The versionCode scheme has to match android/app/build.gradle's.
    expect(verifier).toContain("major * 10000 + minor * 100 + patch");
    expect(verifier).toContain("com.synq.music");
  });
});
