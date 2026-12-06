#!/usr/bin/env node
/**
 * Verify a release APK before anything is published with it.
 *
 * This exists because the release workflow used to fall back to a debug-signed
 * APK when the keystore secrets were absent, and that debug build then replaced
 * the signed APK attached to the release. A build that is only *called* a
 * release build is not publishing material. This checks the artifact itself:
 *
 *   - apksigner accepts it and reports an APK Signature Scheme (v2 or v3),
 *   - the signer is not the Android debug certificate,
 *   - the signer matches `SYNQ_CERT_DN` (default `CN=SYNQ`),
 *   - the package is `com.synq.music`,
 *   - versionName is the version in package.json and versionCode is derived
 *     from it the same way android/app/build.gradle derives it,
 *   - the manifest is not debuggable.
 *
 * Usage:
 *
 *   node scripts/verify-android-apk.mjs public/installers/synq-android-1.0.3.apk
 *   node scripts/verify-android-apk.mjs path/to/app-release.apk --client
 *   SYNQ_CERT_DN="CN=SYNQ, O=SYNQ" node scripts/verify-android-apk.mjs app.apk
 *
 * `--client` skips the version comparison. That is for a build produced for the
 * site's download link, which must still be signed but may be checked against a
 * different app version than the working tree.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXPECTED_PACKAGE = "com.synq.music";
const DEBUG_DN = /CN=Android Debug/i;

const argv = process.argv.slice(2);
const apkPath = argv.find((arg) => !arg.startsWith("--"));
const clientMode = argv.includes("--client");

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

function compareVersions(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Locate an SDK tool without assuming where the SDK is installed.
 *
 * CI installs build-tools under `$ANDROID_HOME/build-tools/<version>`, Windows
 * developer machines use the same layout under a different root, and a machine
 * that only has the tools on PATH still has to work. The newest build-tools
 * directory wins, because that is the one that matches what the build used.
 */
function resolveTool(name) {
  const roots = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, process.env.ANDROID_SDK]
    .filter(Boolean);
  for (const root of roots) {
    const buildTools = path.join(root, "build-tools");
    if (!existsSync(buildTools)) continue;
    const versions = readdirSync(buildTools).sort(compareVersions).reverse();
    for (const version of versions) {
      for (const candidate of [name, `${name}.exe`, `${name}.bat`]) {
        const full = path.join(buildTools, version, candidate);
        if (existsSync(full)) return full;
      }
    }
  }
  return name;
}

function quoteForCommand(shellValue) {
  return /[\s"]/.test(shellValue) ? `"${shellValue.replace(/"/g, '""')}"` : shellValue;
}

function run(tool, args) {
  const options = {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 32 * 1024 * 1024,
  };
  // A `.bat`/`.cmd` shim on Windows can only be launched through a shell.
  // `cmd.exe /c` is used directly instead of `shell: true`, which would pass
  // the arguments through Node's deprecated unescaped path.
  if (process.platform === "win32" && /\.(bat|cmd)$/i.test(tool)) {
    const command = [tool, ...args].map(quoteForCommand).join(" ");
    return execFileSync(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", command], options);
  }
  return execFileSync(tool, args, options);
}

/** major * 10000 + minor * 100 + patch, the scheme in android/app/build.gradle. */
function versionCodeFor(version) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(version.trim());
  if (!match) fail(`Version "${version}" is not major.minor.patch, so no Android versionCode can be derived from it.`);
  const [, major, minor, patch] = match.map(Number);
  if (minor > 99 || patch > 99) fail(`Version "${version}" cannot be expressed as a versionCode (minor and patch must stay under 100).`);
  return major * 10000 + minor * 100 + patch;
}

if (!apkPath) fail("Usage: node scripts/verify-android-apk.mjs <path/to.apk> [--client]");
if (!existsSync(apkPath)) fail(`No APK at ${apkPath}.`);

const apk = path.resolve(apkPath);
const size = statSync(apk).size;
const sha256 = createHash("sha256").update(readFileSync(apk)).digest("hex");

// ---------------------------------------------------------------------------
// 1. The signature itself.
// ---------------------------------------------------------------------------
const apksigner = resolveTool("apksigner");
let signOutput;
try {
  signOutput = run(apksigner, ["verify", "--verbose", "--print-certs", apk]);
} catch (error) {
  const detail = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim();
  fail(`apksigner rejected ${path.basename(apk)}. An unsigned or mis-signed APK cannot be published.\n${detail}`);
}

const schemes = {
  v1: /Verified using v1 scheme[^:]*:\s*(true|false)/i.exec(signOutput)?.[1] === "true",
  v2: /Verified using v2 scheme[^:]*:\s*(true|false)/i.exec(signOutput)?.[1] === "true",
  v3: /Verified using v3 scheme[^:]*:\s*(true|false)/i.exec(signOutput)?.[1] === "true",
};
if (!schemes.v2 && !schemes.v3) {
  fail(`apksigner reports no v2 or v3 signature scheme for ${path.basename(apk)}; current Android releases would refuse it.`);
}

const signerDns = [...signOutput.matchAll(/Signer #\d+ certificate DN:\s*(.+)/g)].map((match) => match[1].trim());
if (signerDns.length === 0) fail("apksigner reported no signer certificate.");
const debugSigners = signerDns.filter((dn) => DEBUG_DN.test(dn));
if (debugSigners.length > 0) {
  fail(
    `This APK is signed with the Android debug certificate (${debugSigners[0]}). ` +
      "A debug build must never be published as a release asset.",
  );
}

const expectedDn = (process.env.SYNQ_CERT_DN ?? "CN=SYNQ").trim();
if (expectedDn && !signerDns.some((dn) => dn.toLowerCase().includes(expectedDn.toLowerCase()))) {
  fail(`APK signer is "${signerDns[0]}", which does not match the expected SYNQ_CERT_DN "${expectedDn}".`);
}

// ---------------------------------------------------------------------------
// 2. The manifest: package, version, debuggable flag.
// ---------------------------------------------------------------------------
const aapt = resolveTool("aapt");
let badgingOutput;
try {
  badgingOutput = run(aapt, ["dump", "badging", apk]);
} catch (error) {
  const detail = `${error.stdout ?? ""}${error.stderr ?? ""}`.trim();
  fail(`aapt could not read ${path.basename(apk)}.\n${detail}`);
}

const packageLine = /^package: name='([^']+)' versionCode='([^']*)' versionName='([^']*)'/m.exec(badgingOutput);
if (!packageLine) fail("aapt reported no package line; this does not look like an APK.");
const [, packageName, versionCode, versionName] = packageLine;

if (packageName !== EXPECTED_PACKAGE) {
  fail(`APK package is "${packageName}", expected "${EXPECTED_PACKAGE}".`);
}
if (/^application-debuggable/m.test(badgingOutput)) {
  fail("The APK manifest is debuggable, so this is a debug build.");
}

if (!clientMode) {
  const declaredVersion = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).version;
  const expectedCode = versionCodeFor(declaredVersion);
  if (versionName !== declaredVersion) {
    fail(`APK versionName is "${versionName}" but package.json says "${declaredVersion}". The APK would be published under the wrong version.`);
  }
  if (Number(versionCode) !== expectedCode) {
    fail(`APK versionCode is "${versionCode}", expected ${expectedCode} for version ${declaredVersion}.`);
  }
}

console.log(`APK:        ${path.basename(apk)} (${size.toLocaleString("en-US")} bytes)`);
console.log(`SHA-256:    ${sha256}`);
console.log(`Package:    ${packageName}`);
console.log(`Version:    ${versionName} (versionCode ${versionCode})`);
console.log(`Signed by:  ${signerDns.join(", ")}`);
console.log(`Schemes:    ${Object.entries(schemes).filter(([, on]) => on).map(([name]) => name).join(", ") || "none"}`);
console.log("");
console.log("APK verified: signed by the release key, correct package and version. Safe to publish.");
