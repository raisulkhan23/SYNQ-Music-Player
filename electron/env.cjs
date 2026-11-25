/**
 * A tiny, dependency-free `.env` reader for the desktop shell.
 *
 * The shell is plain CommonJS and deliberately has no build step, so pulling in
 * `dotenv` just to read a client id would be the only packaged dependency added
 * for one line of configuration. This parses the same `KEY=value` shape and
 * loads only `SYNQ_*` keys, which keeps backend secrets in `.env.local` out of
 * the main process's environment.
 *
 * A value already present in `process.env` always wins, so a shell export or a
 * CI variable can override the file without editing it.
 */

const fs = require("node:fs");
const path = require("node:path");

const PREFIX = "SYNQ_";

/** Parse the `SYNQ_*` entries out of an env file's text. */
function parseEnv(text) {
  const values = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key.startsWith(PREFIX)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

/**
 * Load `SYNQ_*` keys from `.env.local` and `.env` in each of `dirs`.
 *
 * Missing files are normal (a packaged install has none), so a read failure is
 * simply skipped. `dirs` is ordered most-specific first.
 */
function loadEnv(dirs) {
  const seen = new Set();
  for (const dir of dirs) {
    if (!dir) continue;
    for (const name of [".env.local", ".env"]) {
      const file = path.join(dir, name);
      if (seen.has(file)) continue;
      seen.add(file);
      let text;
      try {
        text = fs.readFileSync(file, "utf8");
      } catch {
        continue;
      }
      for (const [key, value] of Object.entries(parseEnv(text))) {
        if (process.env[key] === undefined) process.env[key] = value;
      }
    }
  }
}

module.exports = { parseEnv, loadEnv };
