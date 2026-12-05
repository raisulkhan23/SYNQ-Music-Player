import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { readSource } from "./helpers/tailwind-css.js";

/**
 * Discord Rich Presence foundation.
 *
 * Nothing here needs Discord to be running: the frame encoding, the activity
 * payload and the "inert without a client id" contract are all pure. What is
 * NOT proven here is a live handshake with a real Discord client — that needs a
 * client id and the desktop app, and is called out in the report.
 */

const win = new Window({ url: "https://example.test/" });
globalThis.window = win;
globalThis.document = win.document;

const presence = (await import("../electron/discord-presence.cjs")).default;
const renderer = await import("../src/lib/discordPresence.ts");

const TRACK = {
  title: "We Don't Talk Anymore",
  artist: "Charlie Puth",
  isPlaying: true,
  positionMs: 60_000,
  durationMs: 219_000,
  artworkUrl: "https://example.test/cover.jpg",
};

describe("discord presence — frame encoding", () => {
  test("the header is little-endian op + byte length, then UTF-8 JSON", () => {
    const frame = presence.encodeFrame(0, { v: 1, client_id: "abc" });
    expect(frame.readUInt32LE(0)).toBe(0);
    const json = JSON.stringify({ v: 1, client_id: "abc" });
    expect(frame.readUInt32LE(4)).toBe(Buffer.byteLength(json, "utf8"));
    expect(frame.subarray(8).toString("utf8")).toBe(json);
  });

  test("an activity frame uses op 1", () => {
    const frame = presence.encodeFrame(1, { cmd: "SET_ACTIVITY" });
    expect(frame.readUInt32LE(0)).toBe(1);
  });

  test("the declared length matches the body even for multi-byte text", () => {
    const payload = { details: "রাত জাগা গান — ünïcode" };
    const frame = presence.encodeFrame(1, payload);
    const json = JSON.stringify(payload);
    expect(frame.readUInt32LE(4)).toBe(Buffer.byteLength(json, "utf8"));
    expect(JSON.parse(frame.subarray(8).toString("utf8"))).toEqual(payload);
  });
});

describe("discord presence — activity payload", () => {
  test("a track produces details, state and a running clock", () => {
    const now = 1_700_000_000_000;
    const activity = presence.buildActivity(TRACK, now);
    expect(activity.details).toBe(TRACK.title);
    expect(activity.state).toBe(TRACK.artist);
    // Resuming one minute in means the clock started a minute ago, not now.
    expect(activity.timestamps.start).toBe(now - 60_000);
    expect(activity.timestamps.end).toBe(now - 60_000 + 219_000);
    expect(activity.assets).toEqual({
      large_image: TRACK.artworkUrl,
      large_text: TRACK.title,
    });
    expect(activity.instance).toBe(false);
    // A track is listened to, not played, and the card carries the site CTA.
    expect(activity.type).toBe(2);
    expect(activity.buttons).toEqual([
      { label: "Open SynqMusic", url: "https://synqmusic.pages.dev" },
    ]);
  });

  test("a paused track carries no timestamps", () => {
    const activity = presence.buildActivity({ ...TRACK, isPlaying: false }, 0);
    expect(activity.timestamps).toBeUndefined();
    expect(activity.details).toBe(TRACK.title);
  });

  test("text is clamped to Discord's 128-character limit", () => {
    const activity = presence.buildActivity(
      { ...TRACK, title: "x".repeat(400) },
      0,
    );
    expect(activity.details.length).toBeLessThanOrEqual(presence.MAX_FIELD);
  });

  test("a track with no title, or no track, produces nothing", () => {
    expect(presence.buildActivity({ ...TRACK, title: "   " }, 0)).toBeNull();
    expect(presence.buildActivity(null, 0)).toBeNull();
  });

  test("only https artwork is offered as an image", () => {
    const activity = presence.buildActivity(
      { ...TRACK, artworkUrl: "http://example.test/x.jpg" },
      0,
    );
    expect(activity.assets).toBeUndefined();
  });
});

describe("discord presence — inert without a client id", () => {
  test("no id means disabled, and update() never dials", () => {
    let dialed = 0;
    const client = presence.createPresence({
      clientId: "",
      connect: () => {
        dialed += 1;
        throw new Error("must not connect");
      },
      logger: { warn() {} },
    });
    expect(client.isEnabled()).toBe(false);
    expect(client.update({ details: "x" })).toBe(false);
    expect(client.clear()).toBe(false);
    expect(dialed).toBe(0);
    client.destroy();
  });

  test("with an id it reports enabled (the socket is best-effort)", () => {
    const client = presence.createPresence({
      clientId: "123456789012345678",
      connect: () => {
        const fake = new (require("node:events").EventEmitter)();
        fake.write = () => true;
        fake.destroy = () => {};
        // Never emits connect: the module must not throw without Discord.
        return fake;
      },
      logger: { warn() {} },
    });
    expect(client.isEnabled()).toBe(true);
    expect(() => client.destroy()).not.toThrow();
  });
});

describe("discord presence — pipe discovery", () => {
  test("Windows probes the named pipes in order", () => {
    const paths = presence.pipeCandidates("win32", {});
    expect(paths[0]).toBe("\\\\?\\pipe\\discord-ipc-0");
    expect(paths.length).toBe(10);
  });

  test("POSIX uses the runtime dir when there is one", () => {
    const paths = presence.pipeCandidates("linux", {
      XDG_RUNTIME_DIR: "/run/user/1000/",
    });
    expect(paths[0]).toBe("/run/user/1000/discord-ipc-0");
  });
});

describe("discord presence — renderer contract", () => {
  test("outside the desktop shell every call is an honest no-op", async () => {
    expect(renderer.discordPresenceSupported()).toBe(false);
    expect(renderer.pushDiscordPresence(TRACK)).toBe(false);
    expect(await renderer.checkDiscordPresenceAvailable()).toBe(false);
  });

  test("availability is asked once and shared by both callers", async () => {
    // The settings row and the publisher both ask. One IPC round trip, not one
    // per mount — the answer is an environment fact that cannot change.
    let calls = 0;
    win.synqDesktop = {
      isDesktop: true,
      presence: {
        isAvailable: async () => {
          calls += 1;
          return true;
        },
        set: () => {},
      },
    };
    expect(await renderer.checkDiscordPresenceAvailable()).toBe(true);
    expect(await renderer.checkDiscordPresenceAvailable()).toBe(true);
    expect(calls).toBe(1);
    delete win.synqDesktop;
  });
});

describe("discord presence — socket frames", () => {
  const fakeSocket = () => {
    const { EventEmitter } = require("node:events");
    const socket = new EventEmitter();
    socket.writes = [];
    socket.write = (buffer) => {
      socket.writes.push(buffer);
      return true;
    };
    socket.destroy = () => {};
    return socket;
  };

  const open = (socket) => {
    const client = presence.createPresence({
      clientId: "123456789012345678",
      connect: () => socket,
      logger: { warn() {} },
    });
    client.update({ details: "x" });
    socket.emit("connect");
    return client;
  };

  test("a ping is answered with a pong so Discord keeps the pipe open", () => {
    const socket = fakeSocket();
    const client = open(socket);
    socket.writes = [];
    socket.emit("data", presence.encodeFrame(3, {}));
    const pong = socket.writes.find((frame) => frame.readUInt32LE(0) === 4);
    expect(pong).toBeDefined();
    client.destroy();
  });

  test("an invalid client id is reported and stops the reconnect loop", () => {
    const socket = fakeSocket();
    const warnings = [];
    const client = presence.createPresence({
      clientId: "000000000000000000",
      connect: () => socket,
      logger: { warn: (message) => warnings.push(message) },
    });
    client.update({ details: "x" });
    socket.emit("connect");
    socket.emit(
      "data",
      presence.encodeFrame(2, { code: 4000, message: "Invalid Client ID" }),
    );
    expect(warnings.join(" ")).toContain("Invalid Client ID");
    // A bad id can never succeed, so update() must stop pretending otherwise.
    expect(client.update({ details: "y" })).toBe(false);
    client.destroy();
  });
});

describe("discord presence — the socket is replaceable", () => {
  test("a closed pipe is dropped so presence can come back", () => {
    // Discord quitting closes the pipe. Keeping the dead socket meant every
    // later publish wrote into nothing and presence stayed gone until restart.
    const source = readSource("electron/discord-presence.cjs");
    expect(source).toMatch(/candidate\.once\("close"/);
    const close = source.slice(
      source.indexOf('candidate.once("close"'),
      source.indexOf('candidate.once("close"') + 500,
    );
    expect(close).toMatch(/socket = null/);
    expect(close).toMatch(/scheduleRetry\(\)/);
  });
});
