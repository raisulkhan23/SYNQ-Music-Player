import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { action, mutation, query } from "./_generated/server";

/**
 * Podcast subscriptions from RSS.
 *
 * The feed is parsed once, inside an action, and the episodes are stored with
 * the show. That keeps opening the page independent of the publisher's server
 * and avoids re-parsing a feed every time a listener looks at it.
 *
 * RSS only. Atom feeds exist but are rare for podcasts, and pretending to
 * support them with an RSS regex would produce empty shows rather than an
 * honest error.
 */

const MAX_EPISODES = 300;
const MAX_FEED_BYTES = 5_000_000;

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

function parseFeed(xml: string) {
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
  const episodes: Array<{
    id: string;
    title: string;
    audioUrl: string;
    duration: number;
    publishedAt?: number;
    image?: string;
  }> = [];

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

/** Fetch and parse a feed. Nothing is written until `saveShow` is called. */
export const fetchFeed = action({
  args: { url: v.string() },
  handler: async (_ctx, { url }) => {
    let parsed: URL;
    try {
      parsed = new URL(url.trim());
    } catch {
      throw new ConvexError("That isn't a valid feed address");
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new ConvexError("Feeds must be http or https");
    }
    let response: Response;
    try {
      response = await fetch(parsed.toString(), {
        headers: { accept: "application/rss+xml, application/xml, text/xml" },
      });
    } catch {
      throw new ConvexError("Couldn't reach that feed");
    }
    if (!response.ok) {
      throw new ConvexError(`The feed answered ${response.status}`);
    }
    const text = await response.text();
    if (text.length > MAX_FEED_BYTES) {
      throw new ConvexError("That feed is too large to import");
    }
    if (!/<rss\b/i.test(text)) {
      throw new ConvexError("That page isn't an RSS feed");
    }
    const feed = parseFeed(text);
    if (feed.episodes.length === 0) {
      throw new ConvexError("That feed has no playable episodes");
    }
    return { ...feed, feedUrl: parsed.toString() };
  },
});

export const saveShow = mutation({
  args: {
    feedUrl: v.string(),
    title: v.string(),
    description: v.optional(v.string()),
    image: v.optional(v.string()),
    episodes: v.array(
      v.object({
        id: v.string(),
        title: v.string(),
        audioUrl: v.string(),
        duration: v.number(),
        publishedAt: v.optional(v.number()),
        image: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { feedUrl, title, description, image, episodes }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new ConvexError("Sign in to follow a podcast");
    const existing = await ctx.db
      .query("podcastShows")
      .withIndex("by_user_feed", (q) =>
        q.eq("userId", userId).eq("feedUrl", feedUrl),
      )
      .collect();
    const row = existing[0];
    if (row) {
      await ctx.db.patch(row._id, {
        title,
        ...(description ? { description } : {}),
        ...(image ? { image } : {}),
        episodes,
      });
      return row._id;
    }
    return await ctx.db.insert("podcastShows", {
      userId,
      feedUrl,
      title,
      ...(description ? { description } : {}),
      ...(image ? { image } : {}),
      episodes,
      createdAt: Date.now(),
    });
  },
});

export const myShows = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    return await ctx.db
      .query("podcastShows")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .order("desc")
      .collect();
  },
});

export const removeShow = mutation({
  args: { showId: v.id("podcastShows") },
  handler: async (ctx, { showId }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new ConvexError("Sign in first");
    const row = await ctx.db.get(showId);
    if (row === null || row.userId !== userId) {
      throw new ConvexError("Show not found");
    }
    await ctx.db.delete(showId);
  },
});
