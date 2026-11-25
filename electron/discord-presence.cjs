/**
 * Discord Rich Presence — dependency-free.
 *
 * Melo ships `discord-rpc` as a dependency for this. SYNQ does not need it: the
 * protocol is a local socket carrying length-prefixed JSON frames, and the only
 * two commands involved are the handshake and SET_ACTIVITY. Implementing those
 * directly keeps the installer free of a package that exists to wrap ~60 lines.
 *
 * THE FEATURE IS INERT WITHOUT A CLIENT ID. `SYNQ_DISCORD_CLIENT_ID` has to be
 * a Discord application id the owner created; without it there is nothing to
 * connect as, so `createPresence` reports itself disabled and every call is a
 * no-op rather than an error.
 *
 * Failure is expected and quiet: Discord may not be running, the socket may be
 * owned by another user, or the pipe numbering may differ. None of that may
 * disturb the player, so connection errors are logged once and playback
 * continues.
 */

const net = require("node:net");

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;
/** Discord's close code for a client id it does not recognise. */
const CLOSE_INVALID_CLIENT_ID = 4000;

/** Where the Rich Presence button sends listeners. */
const PRESENCE_BUTTON_URL = "https://synqmusic.pages.dev";
/** RPC activity types: 0 Playing, 2 Listening, 3 Watching, 5 Competing. */
const ACTIVITY_LISTENING = 2;

/** Discord's limit for `details` / `state` strings. */
const MAX_FIELD = 128;
/** How many pipe numbers to probe before giving up (Discord uses 0..9). */
const MAX_PIPES = 10;
const MAX_RETRIES = 3;

/**
 * A frame is an 8-byte little-endian header (op, length) followed by UTF-8 JSON.
 * Exported because the encoding is the one part of this module that must be
 * exactly right — Discord silently drops a frame with a bad header.
 */
function encodeFrame(op, payload) {
  const json = Buffer.from(JSON.stringify(payload), "utf8");
  const header = Buffer.alloc(8);
  header.writeUInt32LE(op, 0);
  header.writeUInt32LE(json.length, 4);
  return Buffer.concat([header, json]);
}

/** Candidate socket paths, in Discord's own numbering order. */
function pipeCandidates(platform = process.platform, env = process.env) {
  const paths = [];
  for (let i = 0; i < MAX_PIPES; i++) {
    if (platform === "win32") {
      paths.push(`\\\\?\\pipe\\discord-ipc-${i}`);
    } else {
      const base =
        env.XDG_RUNTIME_DIR ||
        env.TMPDIR ||
        env.TMP ||
        env.TEMP ||
        "/tmp";
      paths.push(`${base.replace(/\/$/, "")}/discord-ipc-${i}`);
    }
  }
  return paths;
}

function clampText(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length > MAX_FIELD ? `${trimmed.slice(0, MAX_FIELD - 1)}…` : trimmed;
}

function httpsUrl(value) {
  return typeof value === "string" && /^https:\/\//i.test(value.trim())
    ? value.trim()
    : "";
}

/**
 * The activity payload, built from what the app knows.
 *
 * Timestamps are derived from the CURRENT position rather than sent as "now":
 * Discord renders a live elapsed/remaining clock from them, so a track resumed
 * five minutes in must claim the earlier start time or the timer restarts.
 */
function buildActivity(track, now = Date.now()) {
  if (!track || typeof track !== "object") return null;
  const details = clampText(track.title);
  if (!details) return null;
  const state = clampText(track.artist);
  const positionMs = Number.isFinite(track.positionMs)
    ? Math.max(0, track.positionMs)
    : 0;
  const durationMs = Number.isFinite(track.durationMs)
    ? Math.max(0, track.durationMs)
    : 0;

  const activity = {
    type: ACTIVITY_LISTENING,
    details,
    buttons: [{ label: "Open SynqMusic", url: PRESENCE_BUTTON_URL }],
    instance: false,
  };
  if (state) activity.state = state;

  if (track.isPlaying && durationMs > 0) {
    const startedAt = now - positionMs;
    activity.timestamps = {
      start: Math.round(startedAt),
      end: Math.round(startedAt + durationMs),
    };
  }

  const artwork = httpsUrl(track.artworkUrl);
  if (artwork) {
    activity.assets = { large_image: artwork, large_text: details };
  }

  return activity;
}

/**
 * Create the presence client. Every dependency is injectable so the module is
 * testable without a socket, a clock or a running Discord.
 */
function createPresence({
  clientId = "",
  platform = process.platform,
  env = process.env,
  connect = (path) => net.connect(path),
  now = () => Date.now(),
  logger = console,
} = {}) {
  const id = typeof clientId === "string" ? clientId.trim() : "";
  const enabled = id.length > 0;

  let socket = null;
  let pending = null;
  let connecting = false;
  let retries = 0;
  let retryTimer = null;
  let destroyed = false;
  let warned = false;

  function warnOnce(message) {
    if (warned) return;
    warned = true;
    try {
      logger.warn(`[SYNQ] ${message}`);
    } catch {
      /* logging must never break playback */
    }
  }

  // Set when Discord rejects the handshake. Retrying an invalid client id can
  // never succeed, so it silences the reconnect loop instead of hammering the
  // pipe every few seconds.
  let fatal = false;

  function scheduleRetry() {
    if (destroyed || fatal || retries >= MAX_RETRIES) return;
    retries += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      dial();
    }, 1000 * retries);
    // A pending retry must never hold the process open on quit.
    if (typeof retryTimer.unref === "function") retryTimer.unref();
  }

  function send(activity) {
    if (!socket || socket.destroyed) return;
    try {
      socket.write(
        encodeFrame(OP_FRAME, {
          cmd: "SET_ACTIVITY",
          args: { pid: process.pid, activity: activity ?? {} },
          nonce: `${now()}-${Math.random().toString(36).slice(2, 10)}`,
        }),
      );
    } catch {
      /* the socket died between the check and the write */
    }
  }

  function dial() {
    if (destroyed || fatal || !enabled || connecting || socket) return;
    connecting = true;
    const paths = pipeCandidates(platform, env);

    const tryAt = (index) => {
      if (destroyed || index >= paths.length) {
        connecting = false;
        warnOnce("Discord Rich Presence unavailable (is Discord running?)");
        if (pending) scheduleRetry();
        return;
      }
      let candidate;
      try {
        candidate = connect(paths[index]);
      } catch {
        tryAt(index + 1);
        return;
      }
      const onError = () => {
        candidate.removeListener("connect", onConnect);
        try {
          candidate.destroy();
        } catch {
          /* already gone */
        }
        tryAt(index + 1);
      };
      function onConnect() {
        candidate.removeListener("error", onError);
        socket = candidate;
        connecting = false;
        retries = 0;
        warned = false;
        try {
          socket.write(
            encodeFrame(OP_HANDSHAKE, { v: 1, client_id: id }),
          );
        } catch {
          /* the handshake failed; the socket will emit close */
        }
        // Discord quitting or restarting closes the pipe. Without this the
        // module kept a dead socket forever: every later publish wrote into
        // nothing and presence stayed gone until the app itself restarted.
        candidate.once("close", () => {
          if (socket !== candidate) return;
          socket = null;
          if (destroyed || fatal || !pending) return;
          retries = 0;
          scheduleRetry();
        });
        // A connected socket that errors (Discord quitting mid-write) has no
        // other error listener once `onError` is removed above, and an
        // unhandled "error" event would crash the whole main process. The
        // close handler above owns the reconnect, so this only drains it.
        candidate.on("error", () => {
          try {
            candidate.destroy();
          } catch {
            /* already gone */
          }
        });
        // Discord sends PING frames and closes a silent connection; it also
        // reports a rejected handshake as a CLOSE frame (e.g. 4000 invalid
        // client id). Parse frames so the first is answered and the second is
        // reported instead of looking like a working-but-empty session.
        let incoming = Buffer.alloc(0);
        candidate.on("data", (chunk) => {
          incoming = Buffer.concat([incoming, chunk]);
          while (incoming.length >= 8) {
            const op = incoming.readUInt32LE(0);
            const length = incoming.readUInt32LE(4);
            if (incoming.length < 8 + length) break;
            const body = incoming.subarray(8, 8 + length).toString("utf8");
            incoming = incoming.subarray(8 + length);
            let parsed = null;
            try {
              parsed = JSON.parse(body);
            } catch {
              /* a close frame without JSON still means closed */
            }
            if (op === OP_PING) {
              try {
                candidate.write(encodeFrame(OP_PONG, {}));
              } catch {
                /* the socket died between the read and the pong */
              }
              continue;
            }
            if (op === OP_FRAME) {
              if (parsed && parsed.evt === "READY") {
                try {
                  logger.log?.("[SYNQ] Discord Rich Presence connected");
                } catch {
                  /* logging must never break playback */
                }
              } else if (
                parsed &&
                parsed.cmd === "SET_ACTIVITY" &&
                parsed.data &&
                parsed.data.message
              ) {
                warnOnce(
                  `Discord Rich Presence update rejected: ${parsed.data.message}`,
                );
              }
              continue;
            }
            if (op !== OP_CLOSE) continue;
            const code =
              parsed && typeof parsed.code === "number" ? parsed.code : 0;
            if (code === CLOSE_INVALID_CLIENT_ID) fatal = true;
            warnOnce(
              `Discord Rich Presence closed${parsed && parsed.message ? `: ${parsed.message}` : ""}`,
            );
            try {
              candidate.destroy();
            } catch {
              /* already gone */
            }
            return;
          }
        });
        if (pending) send(pending);
      }
      candidate.once("error", onError);
      candidate.once("connect", onConnect);
    };

    tryAt(0);
  }

  return {
    isEnabled: () => enabled,
    /** Publish (or clear, with null) the current activity. */
    update(activity) {
      if (!enabled || destroyed || fatal) return false;
      pending = activity ?? null;
      if (socket) send(pending);
      else dial();
      return true;
    },
    clear() {
      if (!enabled || destroyed) return false;
      pending = null;
      send(null);
      return true;
    },
    destroy() {
      destroyed = true;
      pending = null;
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (socket) {
        try {
          socket.destroy();
        } catch {
          /* already gone */
        }
        socket = null;
      }
    },
  };
}

module.exports = {
  MAX_FIELD,
  encodeFrame,
  pipeCandidates,
  buildActivity,
  createPresence,
};
