import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";

/**
 * Effect chain marketplace: listeners publish a chain they built, and other
 * listeners can install it into their own studio.
 *
 * The chain is stored opaquely (`v.any()`) because it is the same recipe shape
 * the built-in presets use; the client rebuilds and clamps it through
 * `makeChain()` before any node sees a value, so a malformed row can never push
 * an AudioParam out of range.
 */

const LIST_LIMIT = 100;
const NAME_MAX = 60;
const DESC_MAX = 240;
const MAX_TAGS = 5;

export const list = query({
  args: {},
  handler: async (ctx) => {
    const chains = await ctx.db
      .query("sharedChains")
      .withIndex("by_createdAt")
      .order("desc")
      .take(LIST_LIMIT);
    return chains.map((row) => ({
      _id: row._id,
      authorName: row.authorName ?? "A listener",
      name: row.name,
      description: row.description,
      chain: row.chain,
      tags: row.tags,
      uses: row.uses,
      createdAt: row.createdAt,
      isMine: false as boolean | null,
    }));
  },
});

export const publish = mutation({
  args: {
    name: v.string(),
    description: v.string(),
    chain: v.any(),
    tags: v.optional(v.array(v.string())),
  },
  handler: async (ctx, { name, description, chain, tags }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new ConvexError("Sign in to publish a chain");
    const me = await ctx.db.get(userId);
    const cleanName = name.trim().slice(0, NAME_MAX);
    if (!cleanName) throw new ConvexError("Give the chain a name");
    return await ctx.db.insert("sharedChains", {
      userId,
      authorName: me?.name ?? undefined,
      name: cleanName,
      description: description.trim().slice(0, DESC_MAX),
      chain,
      tags: (tags ?? [])
        .map((tag) => tag.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, MAX_TAGS),
      uses: 0,
      createdAt: Date.now(),
    });
  },
});

export const remove = mutation({
  args: { chainId: v.id("sharedChains") },
  handler: async (ctx, { chainId }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new ConvexError("Sign in first");
    const row = await ctx.db.get(chainId);
    if (row === null || row.userId !== userId) {
      throw new ConvexError("Chain not found");
    }
    await ctx.db.delete(chainId);
  },
});

/** Count an install so the directory can surface what people actually use. */
export const markUsed = mutation({
  args: { chainId: v.id("sharedChains") },
  handler: async (ctx, { chainId }) => {
    const row = await ctx.db.get(chainId);
    if (row === null) return;
    await ctx.db.patch(chainId, { uses: row.uses + 1 });
  },
});
