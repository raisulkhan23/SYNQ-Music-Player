import { describe, expect, test } from "bun:test";
import {
  buildSignInEmail,
  formatExpiry,
} from "../src/convex/auth/signInEmail";
import { signInSender } from "../src/convex/auth/emailOtp";

const NOW = new Date("2026-11-29T12:00:00.000Z");

function message(overrides = {}) {
  return buildSignInEmail({
    token: "482916",
    expires: new Date(NOW.getTime() + 15 * 60 * 1000),
    recipient: "listener@example.com",
    now: NOW,
    ...overrides,
  });
}

describe("branded sign-in email", () => {
  test("renders the provider token, not a baked-in code", () => {
    const first = message({ token: "482916" });
    const second = message({ token: "731204" });

    expect(first.html).toContain(">482916</td>");
    expect(first.text).toContain("\n482916\n");
    expect(second.html).toContain(">731204</td>");
    expect(second.html).not.toContain("482916");
  });

  test("uses the provider expiry instead of a fixed duration", () => {
    expect(message().html).toContain("This code expires in 15 minutes.");
    expect(
      message({ expires: new Date(NOW.getTime() + 30 * 60 * 1000) }).html,
    ).toContain("This code expires in 30 minutes.");
    expect(
      message({ expires: new Date(NOW.getTime() + 45 * 1000) }).html,
    ).toContain("This code expires in 1 minute.");
  });

  test("formats the expiry as rounded-up whole minutes", () => {
    expect(
      formatExpiry(new Date(NOW.getTime() + 14 * 60 * 1000 + 58 * 1000), NOW),
    ).toBe("15 minutes");
    expect(formatExpiry(new Date(NOW.getTime() + 60 * 1000), NOW)).toBe(
      "1 minute",
    );
  });

  test("keeps the template mobile-aware and email-client-safe", () => {
    const { html } = message();

    expect(html).toContain('name="viewport"');
    expect(html).toContain("@media only screen and (max-width: 600px)");
    expect(html).toContain('role="presentation"');
    expect(html).toContain('alt="SYNQ"');
    expect(html).toContain("https://synqmusic.pages.dev/icons/icon-192.png");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("@import");
    expect(html).not.toContain("linear-gradient");
  });

  test("escapes values that are interpolated into HTML", () => {
    const { html } = message({
      recipient: 'a&b"<c>@example.com',
    });

    expect(html).toContain("a&amp;b&quot;&lt;c&gt;@example.com");
    expect(html).not.toContain('a&b"<c>@example.com');
  });
});

describe("sign-in email sender", () => {
  test("sends a display name with an address, never a bare name", () => {
    const sender = signInSender();
    // `Client <address>` is the only form the gateway keeps. A bare name was
    // dropped, and the inbox fell back to the generated project mailbox.
    expect(sender).toMatch(/^SynqMusic <[^<>@\s]+@[^<>\s]+>$/);
    expect(sender).toContain("@auth.freebuff.app");
  });

  test("the app name comes from the deployment, with a SynqMusic fallback", () => {
    const previous = process.env.VLY_APP_NAME;
    try {
      process.env.VLY_APP_NAME = "SynqMusic";
      expect(signInSender().startsWith("SynqMusic ")).toBe(true);
      delete process.env.VLY_APP_NAME;
      expect(signInSender().startsWith("SynqMusic ")).toBe(true);
    } finally {
      if (previous === undefined) delete process.env.VLY_APP_NAME;
      else process.env.VLY_APP_NAME = previous;
    }
  });
});
