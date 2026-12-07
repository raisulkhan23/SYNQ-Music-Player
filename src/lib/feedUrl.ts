/**
 * Feed URL guard.
 *
 * Podcast feeds are user-supplied URLs fetched by a server action, which makes
 * them an SSRF surface: without a guard a listener could point the action at
 * localhost, a private network service, or the cloud metadata endpoint and use
 * the response as an oracle. This module refuses those before any request is
 * made, refuses them again on every redirect hop, caps the number of hops and
 * the number of bytes read.
 *
 * It is deliberately dependency-light so it can be unit tested without a
 * network: the resolver and fetch implementation are injected.
 */

import { lookup } from "node:dns/promises";

/** Redirects followed before the chain is refused. */
export const MAX_REDIRECTS = 5;
/** Largest feed body accepted. */
export const MAX_FEED_BYTES = 5_000_000;
/** Wall-clock budget for one hop. */
export const FEED_TIMEOUT_MS = 15_000;

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export class FeedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedUrlError";
  }
}

export type ResolveHost = (hostname: string) => Promise<string[]>;

export interface FetchFeedDeps {
  resolve?: ResolveHost;
  fetchImpl?: typeof fetch;
  maxBytes?: number;
  maxRedirects?: number;
}

function parseIPv4(value: string): number[] | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const bytes: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const byte = Number(part);
    if (byte > 255) return null;
    bytes.push(byte);
  }
  return bytes;
}

/** Expand an IPv6 literal to eight hextets, or null when it is malformed. */
function parseIPv6(value: string): number[] | null {
  let text = value.trim().toLowerCase();
  const zone = text.indexOf("%");
  if (zone !== -1) text = text.slice(0, zone);
  if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
  if (!text.includes(":")) return null;

  // Rewrite an embedded IPv4 tail (::ffff:127.0.0.1) as two hextets so the
  // normal expansion below handles every form.
  if (text.includes(".")) {
    const lastColon = text.lastIndexOf(":");
    if (lastColon === -1) return null;
    const v4 = parseIPv4(text.slice(lastColon + 1));
    if (!v4) return null;
    text =
      text.slice(0, lastColon + 1) +
      (((v4[0] << 8) | v4[1]).toString(16) +
        ":" +
        ((v4[2] << 8) | v4[3]).toString(16));
  }

  const halves = text.split("::");
  if (halves.length > 2) return null;
  const parseHalf = (half: string): number[] | null => {
    if (half === "") return [];
    const out: number[] = [];
    for (const group of half.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
      out.push(parseInt(group, 16));
    }
    return out;
  };
  const head = parseHalf(halves[0]);
  if (!head) return null;
  let groups: number[];
  if (halves.length === 2) {
    const rest = parseHalf(halves[1]);
    if (!rest) return null;
    const missing = 8 - head.length - rest.length;
    if (missing < 0) return null;
    groups = [...head, ...Array(missing).fill(0), ...rest];
  } else {
    groups = head;
  }
  return groups.length === 8 ? groups : null;
}

function isBlockedIPv4(bytes: number[]): boolean {
  const [a, b] = bytes;
  if (a === 0) return true; // 0.0.0.0/8 "this network"
  if (a === 10) return true; // private
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local + metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0) return true; // IETF protocol assignments
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51) return true; // documentation
  if (a === 203 && b === 0) return true; // documentation
  if (a >= 224) return true; // multicast + reserved + broadcast
  return false;
}

/** True for loopback, private, link-local, CGNAT, multicast and reserved IPs. */
export function isBlockedAddress(value: string): boolean {
  const v4 = parseIPv4(value);
  if (v4) return isBlockedIPv4(v4);
  const v6 = parseIPv6(value);
  if (!v6) return false;
  const [h0, h1, h2, h3, h4] = v6;
  if (v6.every((group) => group === 0)) return true; // ::
  if (v6.slice(0, 7).every((group) => group === 0) && v6[7] === 1) return true; // ::1
  if ((h0 & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((h0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((h0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (h0 === 0x2001 && h1 === 0x0db8) return true; // documentation
  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96) addresses.
  if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0) {
    return isBlockedIPv4([
      (v6[6] >> 8) & 0xff,
      v6[6] & 0xff,
      (v6[7] >> 8) & 0xff,
      v6[7] & 0xff,
    ]);
  }
  // NAT64 (64:ff9b::/96) embeds an IPv4 address in the last 32 bits.
  if (h0 === 0x0064 && h1 === 0xff9b) {
    return isBlockedIPv4([
      (v6[6] >> 8) & 0xff,
      v6[6] & 0xff,
      (v6[7] >> 8) & 0xff,
      v6[7] & 0xff,
    ]);
  }
  return false;
}

function normalizeHost(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
}

/** Localhost and names that only resolve on a local network. */
export function isBlockedHostname(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host === "home.arpa" || host.endsWith(".home.arpa")) return true;
  return false;
}

const defaultResolve: ResolveHost = async (hostname) => {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
};

/**
 * Validate one URL and every address its host resolves to.
 *
 * Every record is checked, not just the first: a name that resolves to one
 * public and one private address must not be usable as a coin flip.
 */
export async function guardFeedUrl(
  raw: string,
  resolve: ResolveHost = defaultResolve,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new FeedUrlError("That isn't a valid feed address");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FeedUrlError("Feeds must be http or https");
  }
  const host = normalizeHost(url.hostname);
  if (isBlockedHostname(host)) {
    throw new FeedUrlError("That address points at a local network");
  }
  // A literal IP is checked directly; a name is resolved and every record is
  // checked. Resolution failure is a refusal, not a pass.
  let addresses: string[];
  if (parseIPv4(host) || parseIPv6(host)) {
    addresses = [host];
  } else {
    try {
      addresses = await resolve(host);
    } catch {
      throw new FeedUrlError("Couldn't resolve that feed address");
    }
  }
  if (addresses.length === 0) {
    throw new FeedUrlError("Couldn't resolve that feed address");
  }
  for (const address of addresses) {
    if (isBlockedAddress(address)) {
      throw new FeedUrlError("That address points at a private network");
    }
  }
  return url;
}

/** Read a body while refusing to buffer more than `maxBytes`. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new FeedUrlError("That feed is too large to import");
  }
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new FeedUrlError("That feed is too large to import");
    }
    return text;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        /* the stream is already gone */
      }
      throw new FeedUrlError("That feed is too large to import");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

/**
 * Fetch a feed body, re-validating every redirect target and enforcing the
 * size cap while the body is read rather than after it is fully buffered.
 */
export async function fetchFeedXml(
  raw: string,
  {
    resolve = defaultResolve,
    fetchImpl = fetch,
    maxBytes = MAX_FEED_BYTES,
    maxRedirects = MAX_REDIRECTS,
  }: FetchFeedDeps = {},
): Promise<{ xml: string; finalUrl: string }> {
  let current = await guardFeedUrl(raw, resolve);
  let redirects = 0;

  for (;;) {
    let response: Response;
    try {
      response = await fetchImpl(current.toString(), {
        redirect: "manual",
        headers: { accept: "application/rss+xml, application/xml, text/xml" },
        signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
      });
    } catch {
      throw new FeedUrlError("Couldn't reach that feed");
    }

    if (REDIRECT_STATUSES.has(response.status)) {
      redirects += 1;
      if (redirects > maxRedirects) {
        throw new FeedUrlError("That feed redirects too many times");
      }
      const location = response.headers.get("location");
      if (!location) {
        throw new FeedUrlError("That feed redirected without a destination");
      }
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        throw new FeedUrlError("That feed redirected to an invalid address");
      }
      current = await guardFeedUrl(next.toString(), resolve);
      continue;
    }

    if (!response.ok) {
      throw new FeedUrlError(`The feed answered ${response.status}`);
    }

    const xml = await readCapped(response, maxBytes);
    return { xml, finalUrl: current.toString() };
  }
}
