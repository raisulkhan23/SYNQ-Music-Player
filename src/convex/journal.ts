import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";

/**
 * Track journal: timestamped notes the listener writes against a moment in a
 * song. Private to its owner. Nothing else in the app reads these.
 */

const MAX_BODY = 500;
const LIST_LIMIT = 200;

export const add = mutation({
  args: {
    trackId: v.string(),
    title: v.string(),
    artistName: v.string(),
    coverUrl: v.optional(v.string()),
    youtubeId: v.optional(v.string()),
    atSeconds: v.number(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) {
      throw new ConvexError("Sign in to keep a journal");
    }
    const body = args.body.trim().slice(0, MAX_BODY);
    if (!body) throw new ConvexError("Write a note first");
    const atSeconds = Number.isFinite(args.atSeconds)
      ? Math.max(0, args.atSeconds)
      : 0;
    return await ctx.db.insert("trackNotes", {
      userId,
      trackId: args.trackId,
      title: args.title.slice(0, 200),
      artistName: args.artistName.slice(0, 200),
      ...(args.coverUrl ? { coverUrl: args.coverUrl } : {}),
      ...(args.youtubeId ? { youtubeId: args.youtubeId } : {}),
      atSeconds,
      body,
      createdAt: Date.now(),
    });
  },
});

export const mine = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return [];
    const notes = await ctx.db
      .query("trackNotes")
      .withIndex("by_user_createdAt", (q) => q.eq("userId", userId))
      .order("desc")
      .take(LIST_LIMIT);
    return notes.map((note) => ({
      _id: note._id,
      trackId: note.trackId,
      title: note.title,
      artistName: note.artistName,
      coverUrl: note.coverUrl ?? null,
      youtubeId: note.youtubeId ?? null,
      atSeconds: note.atSeconds,
      body: note.body,
      createdAt: note.createdAt,
    }));
  },
});

export const remove = mutation({
  args: { noteId: v.id("trackNotes") },
  handler: async (ctx, { noteId }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new ConvexError("Sign in first");
    const note = await ctx.db.get(noteId);
    if (note === null || note.userId !== userId) {
      throw new ConvexError("Note not found");
    }
    await ctx.db.delete(noteId);
  },
});
