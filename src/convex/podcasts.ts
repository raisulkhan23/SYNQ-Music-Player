import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";

/**
 * Podcast subscriptions from RSS.
 *
 * The feed is fetched and parsed once by `podcastFeed.fetchFeed`, then the
 * episodes are stored with the show. That keeps opening the page independent
 * of the publisher's server and avoids re-parsing a feed every time a listener
 * looks at it.
 *
 * RSS only. Atom feeds exist but are rare for podcasts, and pretending to
 * support them with an RSS regex would produce empty shows rather than an
 * honest error.
 */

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
