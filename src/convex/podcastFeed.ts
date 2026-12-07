"use node";

import { ConvexError, v } from "convex/values";
import { action } from "./_generated/server";
import { FeedUrlError, fetchFeedXml } from "../lib/feedUrl";
import { parsePodcastFeed } from "../lib/podcastRss";

/**
 * Fetch and parse a feed. Nothing is written until `saveShow` is called.
 *
 * This lives in its own `"use node"` module because the URL guard resolves
 * hostnames with `node:dns`, and Convex only allows Node built-ins in files
 * that contain actions alone.
 *
 * The fetch itself is hardened against SSRF: http(s) only, localhost and
 * private or reserved addresses refused, every redirect hop re-validated,
 * redirects capped, and the body capped while it streams.
 */
export const fetchFeed = action({
  args: { url: v.string() },
  handler: async (_ctx, { url }) => {
    let result: { xml: string; finalUrl: string };
    try {
      result = await fetchFeedXml(url);
    } catch (error) {
      if (error instanceof FeedUrlError) throw new ConvexError(error.message);
      throw new ConvexError("Couldn't reach that feed");
    }
    if (!/<rss\b/i.test(result.xml)) {
      throw new ConvexError("That page isn't an RSS feed");
    }
    const feed = parsePodcastFeed(result.xml);
    if (feed.episodes.length === 0) {
      throw new ConvexError("That feed has no playable episodes");
    }
    return { ...feed, feedUrl: result.finalUrl };
  },
});
