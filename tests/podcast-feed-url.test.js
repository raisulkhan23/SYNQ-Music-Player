import { describe, expect, test } from "bun:test";
import {
  MAX_REDIRECTS,
  fetchFeedXml,
  guardFeedUrl,
  isBlockedAddress,
  isBlockedHostname,
} from "../src/lib/feedUrl";

/**
 * The podcast importer fetches user-supplied URLs on the server. These tests
 * pin the guard: no localhost, no private or reserved addresses, http(s) only,
 * every redirect hop re-checked, a bounded redirect chain and a bounded body.
 */

const publicResolve = async () => ["93.184.216.34"];
const resolveTo = (...addresses) => async () => addresses;

async function refusalOf(url, resolve = publicResolve) {
  try {
    await guardFeedUrl(url, resolve);
  } catch (error) {
    return error.message;
  }
  return null;
}

describe("feed URL guard — schemes", () => {
  test("accepts http and https", async () => {
    expect((await guardFeedUrl("https://example.com/feed.xml", publicResolve)).protocol).toBe(
      "https:",
    );
    expect((await guardFeedUrl("http://example.com/feed.xml", publicResolve)).protocol).toBe(
      "http:",
    );
  });

  test("refuses every non-http scheme", async () => {
    for (const url of [
      "file:///etc/passwd",
      "ftp://example.com/feed.xml",
      "javascript:fetch('/admin')",
      "data:text/xml,<rss/>",
      "gopher://127.0.0.1:70/_",
    ]) {
      expect(await refusalOf(url)).toBe("Feeds must be http or https");
    }
  });

  test("refuses text that is not a URL", async () => {
    expect(await refusalOf("not a url")).toBe("That isn't a valid feed address");
    expect(await refusalOf("")).toBe("That isn't a valid feed address");
  });
});

describe("feed URL guard — hosts and addresses", () => {
  test("refuses localhost and local-only names", async () => {
    for (const url of [
      "http://localhost/feed.xml",
      "http://LOCALHOST./feed.xml",
      "http://podcasts.localhost/feed.xml",
      "http://router.local/feed.xml",
      "http://metadata.internal/feed.xml",
      "http://printer.home.arpa/feed.xml",
    ]) {
      expect(await refusalOf(url)).toBe("That address points at a local network");
    }
  });

  test("refuses IPv4 loopback, private, link-local and reserved literals", async () => {
    for (const host of [
      "127.0.0.1",
      "127.9.9.9",
      "10.0.0.5",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.169.254",
      "0.0.0.0",
      "100.64.0.1",
      "192.0.2.10",
      "198.18.0.1",
      "224.0.0.1",
      "255.255.255.255",
    ]) {
      expect(await refusalOf(`http://${host}/feed.xml`)).toBe(
        "That address points at a private network",
      );
    }
  });

  test("refuses IPv6 loopback, unique-local, link-local and mapped addresses", async () => {
    for (const host of [
      "[::1]",
      "[::]",
      "[fd00::1]",
      "[fc12:3456::1]",
      "[fe80::1]",
      "[ff02::1]",
      "[::ffff:127.0.0.1]",
      "[::ffff:10.0.0.5]",
      "[::ffff:169.254.169.254]",
      "[64:ff9b::7f00:1]",
    ]) {
      expect(await refusalOf(`http://${host}/feed.xml`)).toBe(
        "That address points at a private network",
      );
    }
  });

  test("allows public addresses", async () => {
    expect(isBlockedAddress("93.184.216.34")).toBe(false);
    expect(isBlockedAddress("2606:4700:4700::1111")).toBe(false);
    expect(isBlockedAddress("::ffff:8.8.8.8")).toBe(false);
    expect(isBlockedHostname("example.com")).toBe(false);
    expect(await refusalOf("https://example.com/feed.xml")).toBeNull();
  });

  test("refuses a public name whose DNS answer includes a private address", async () => {
    expect(
      await refusalOf(
        "https://feeds.example.com/rss",
        resolveTo("93.184.216.34", "10.1.2.3"),
      ),
    ).toBe("That address points at a private network");
    expect(
      await refusalOf("https://feeds.example.com/rss", resolveTo("127.0.0.1")),
    ).toBe("That address points at a private network");
  });

  test("refuses a host that cannot be resolved", async () => {
    expect(
      await refusalOf("https://nope.example/rss", async () => {
        throw new Error("ENOTFOUND");
      }),
    ).toBe("Couldn't resolve that feed address");
    expect(
      await refusalOf("https://nope.example/rss", async () => []),
    ).toBe("Couldn't resolve that feed address");
  });
});

describe("feed URL guard — redirects and size", () => {
  test("re-validates every redirect and refuses one to a private address", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/admin" },
      });
    };
    await expect(
      fetchFeedXml("https://example.com/feed.xml", {
        resolve: publicResolve,
        fetchImpl,
      }),
    ).rejects.toThrow("That address points at a private network");
    expect(calls).toBe(1);
  });

  test("follows a normal redirect to a public feed", async () => {
    let calls = 0;
    const fetchImpl = async (url) => {
      calls += 1;
      if (calls === 1) {
        return new Response(null, {
          status: 301,
          headers: { location: "/moved/feed.xml" },
        });
      }
      return new Response("<rss><channel></channel></rss>", { status: 200 });
    };
    const result = await fetchFeedXml("https://example.com/feed.xml", {
      resolve: publicResolve,
      fetchImpl,
    });
    expect(result.finalUrl).toBe("https://example.com/moved/feed.xml");
    expect(result.xml).toContain("<rss>");
  });

  test("caps the redirect chain instead of looping forever", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return new Response(null, {
        status: 302,
        headers: { location: `https://example.com/hop-${calls}` },
      });
    };
    await expect(
      fetchFeedXml("https://example.com/feed.xml", {
        resolve: publicResolve,
        fetchImpl,
      }),
    ).rejects.toThrow("That feed redirects too many times");
    expect(calls).toBe(MAX_REDIRECTS + 1);
  });

  test("refuses a body declared larger than the limit", async () => {
    const fetchImpl = async () =>
      new Response("x", {
        status: 200,
        headers: { "content-length": "6000000" },
      });
    await expect(
      fetchFeedXml("https://example.com/feed.xml", {
        resolve: publicResolve,
        fetchImpl,
      }),
    ).rejects.toThrow("That feed is too large to import");
  });

  test("stops reading a streamed body once it passes the limit", async () => {
    const fetchImpl = async () =>
      new Response("x".repeat(64), { status: 200 });
    await expect(
      fetchFeedXml("https://example.com/feed.xml", {
        resolve: publicResolve,
        fetchImpl,
        maxBytes: 32,
      }),
    ).rejects.toThrow("That feed is too large to import");
  });

  test("refuses a non-2xx answer", async () => {
    const fetchImpl = async () => new Response("gone", { status: 500 });
    await expect(
      fetchFeedXml("https://example.com/feed.xml", {
        resolve: publicResolve,
        fetchImpl,
      }),
    ).rejects.toThrow("The feed answered 500");
  });
});
