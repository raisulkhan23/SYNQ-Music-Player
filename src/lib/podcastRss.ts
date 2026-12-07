/**
 * RSS parsing for podcast feeds.
 *
 * Kept separate from the Convex functions so the same parser can run in the
 * Node action that fetches the feed and in tests without a deployment.
 */

export const MAX_EPISODES = 300;

export interface ParsedEpisode {
  id: string;
  title: string;
  audioUrl: string;
  duration: number;
  publishedAt?: number;
  image?: string;
}

export interface ParsedFeed {
  title: string;
  description: string;
  image?: string;
  episodes: ParsedEpisode[];
}

function stripCdata(value: string): string {
  return value.replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "");
}

function decodeEntities(value: string): string {
  return stripCdata(value)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCharCode(Number(code)),
    )
    .replace(/&amp;/g, "&")
    .trim();
}

function firstTag(xml: string, tag: string): string | null {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = xml.match(
    new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)</${escaped}>`, "i"),
  );
  return match ? decodeEntities(match[1]) : null;
}

function attribute(xml: string, tag: string, attr: string): string | null {
  const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = xml.match(
    new RegExp(`<${escaped}\\b[^>]*\\b${attr}\\s*=\\s*["']([^"']+)["']`, "i"),
  );
  return match ? decodeEntities(match[1]) : null;
}

/** Parse an iTunes duration ("512", "12:34", "1:02:03") into seconds. */
function parseDuration(raw: string | null): number {
  if (!raw) return 0;
  const value = raw.trim();
  if (/^\d+(\.\d+)?$/.test(value)) return Math.round(Number(value));
  const parts = value.split(":").map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

/** Parse an RSS document into the shape stored with a show. */
export function parsePodcastFeed(xml: string): ParsedFeed {
  const channelMatch = xml.match(/<channel\b[^>]*>([\s\S]*?)<\/channel>/i);
  const channel = channelMatch ? channelMatch[1] : xml;
  const title = firstTag(channel, "title") ?? "Untitled podcast";
  const description =
    firstTag(channel, "description") ?? firstTag(channel, "itunes:summary") ?? "";
  const image =
    attribute(channel, "itunes:image", "href") ??
    firstTag(channel, "url") ??
    null;

  const itemChunks = channel.split(/<item\b/i).slice(1);
  const episodes: ParsedEpisode[] = [];

  for (const chunk of itemChunks.slice(0, MAX_EPISODES)) {
    const item = `item${chunk.split(/<\/item>/i)[0] ?? chunk}`;
    const audioUrl = attribute(item, "enclosure", "url");
    const episodeTitle = firstTag(item, "title");
    if (!audioUrl || !episodeTitle) continue;
    const guid = firstTag(item, "guid") ?? audioUrl;
    const publishedRaw = firstTag(item, "pubDate");
    const published = publishedRaw ? Date.parse(publishedRaw) : NaN;
    const episodeImage = attribute(item, "itunes:image", "href") ?? undefined;
    const duration = parseDuration(firstTag(item, "itunes:duration"));
    episodes.push({
      id: guid.slice(0, 200),
      title: episodeTitle.slice(0, 300),
      audioUrl,
      duration,
      ...(Number.isFinite(published) ? { publishedAt: published } : {}),
      ...(episodeImage ? { image: episodeImage } : {}),
    });
  }

  return {
    title: title.slice(0, 200),
    description: description.slice(0, 600),
    image: image ?? undefined,
    episodes,
  };
}
