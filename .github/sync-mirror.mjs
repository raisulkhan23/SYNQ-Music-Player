#!/usr/bin/env node
/**
 * Copy the canonical SYNQ repository into this mirror.
 *
 * `raisulkhan23/synqmusic` (branch `restoration/stash-features`) is the only
 * place SYNQ code, tags and releases come from. This repository exists so the
 * code can be read on a repository people already follow, so its tree is
 * replaced with the canonical tree on every sync. Do not edit it by hand:
 * hand edits are overwritten.
 *
 * The one directory this script never touches is `.github/`, which holds this
 * script and the workflow that runs it. That exception is what keeps the mirror
 * from growing a build, deploy or release pipeline of its own again.
 *
 * Usage, from the mirror checkout:
 *
 *   node .github/sync-mirror.mjs --dry-run
 *   node .github/sync-mirror.mjs
 *   node .github/sync-mirror.mjs --no-push
 *   node .github/sync-mirror.mjs --source D:/synqmusic/synqmusic --branch restoration/stash-features
 */
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const argv = process.argv.slice(2);

const hasFlag = (name) => argv.includes(`--${name}`);

function option(name, fallback) {
  const at = argv.indexOf(`--${name}`);
  if (at === -1) return fallback;
  const value = argv[at + 1];
  return value && !value.startsWith("--") ? value : fallback;
}

const SOURCE = option("source", process.env.SYNQ_SOURCE ?? "https://github.com/raisulkhan23/synqmusic.git");
const BRANCH = option("branch", process.env.SYNQ_SOURCE_BRANCH ?? "restoration/stash-features");
const TARGET_BRANCH = option("target-branch", process.env.SYNQ_TARGET_BRANCH ?? "main");
const dryRun = hasFlag("dry-run");
const noPush = dryRun || hasFlag("no-push");

/**
 * Paths that never reach a public repository, whatever the source tracks.
 * `.github/` is excluded from copying too, then exempted from deletion, so the
 * mirror keeps exactly one workflow: this one.
 */
const BLOCKED = [
  /(^|\/)\.github(\/|$)/,
  /(^|\/)\.git(\/|$)/,
  /(^|\/)node_modules(\/|$)/,
  /(^|\/)\.env$/,
  /(^|\/)\.env\.(?!example$|android$)[^/]+$/,
  /(^|\/)keystore\.properties$/,
  /(^|\/)local\.properties$/,
  /\.(jks|keystore|p12|pem|key)$/i,
];

const isBlocked = (relPath) => BLOCKED.some((rule) => rule.test(relPath));

function git(cwd, args, { capture = true } = {}) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: capture ? ["ignore", "pipe", "pipe"] : ["ignore", "inherit", "inherit"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

function trackedFiles(cwd) {
  return git(cwd, ["ls-files", "-z"]).split("\0").filter(Boolean);
}

function log(line) {
  console.log(line);
}

const work = mkdtempSync(path.join(os.tmpdir(), "synq-mirror-"));
const checkout = path.join(work, "source");

try {
  log(`Source: ${SOURCE} (${BRANCH})`);
  git(work, ["clone", "--quiet", "--depth", "1", "--branch", BRANCH, SOURCE, checkout]);

  const sha = git(checkout, ["rev-parse", "HEAD"]).trim();
  const subject = git(checkout, ["log", "-1", "--format=%s"]).trim();
  log(`Canonical commit: ${sha.slice(0, 7)} ${subject}`);

  const keep = new Set(trackedFiles(checkout).filter((rel) => !isBlocked(rel)));
  if (keep.size === 0) {
    throw new Error("The canonical checkout exposes no files; refusing to empty the mirror.");
  }

  // Files the mirror tracks but the canonical tree does not have any more.
  const removed = trackedFiles(ROOT).filter(
    (rel) => !keep.has(rel) && !rel.startsWith(".github/"),
  );
  for (const rel of removed) {
    if (!dryRun) unlinkSync(path.join(ROOT, rel));
  }

  let copied = 0;
  for (const rel of keep) {
    const from = path.join(checkout, rel);
    if (!existsSync(from)) continue;
    const to = path.join(ROOT, rel);
    if (!dryRun) {
      mkdirSync(path.dirname(to), { recursive: true });
      copyFileSync(from, to);
      // copyFileSync keeps the bytes, not necessarily the execute bit, and
      // `android/gradlew` needs it.
      if (statSync(from).mode & 0o111) chmodSync(to, 0o755);
    }
    copied += 1;
  }

  log(`Files copied: ${copied}, removed: ${removed.length}`);
  for (const rel of removed) log(`  removed ${rel}`);

  const status = git(ROOT, ["status", "--porcelain"]).trim();
  if (!status) {
    log("Mirror already matches the canonical tree. Nothing to commit.");
    process.exit(0);
  }

  if (dryRun) {
    log("");
    log("git status --porcelain:");
    log(status);
    log("");
    log("Dry run: nothing was written, committed or pushed.");
    process.exit(0);
  }

  git(ROOT, ["add", "--all", "--", "."], { capture: false });

  const message = [
    `Mirror of raisulkhan23/synqmusic@${sha.slice(0, 7)}`,
    "",
    subject,
    "",
    "Synced from the canonical repository by .github/sync-mirror.mjs.",
    "Edit the canonical repository instead; this tree is overwritten on the next sync.",
  ].join("\n");

  git(ROOT, ["commit", "--quiet", "--message", message], { capture: false });
  log(`Committed ${git(ROOT, ["rev-parse", "--short", "HEAD"]).trim()}.`);

  if (noPush) {
    log("Pushed: no (--no-push).");
    process.exit(0);
  }

  git(ROOT, ["push", "--quiet", "origin", `HEAD:${TARGET_BRANCH}`], { capture: false });
  log(`Pushed to origin/${TARGET_BRANCH}.`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
