import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";

/**
 * Cross-device resume.
 *
 * Each device writes a tiny record of what it is playing and where. Another
 * device reads the newest record that is not its own and offers to continue
 * from that position. This is deliberately not a remote control: there is no
 * command channel, and playback on the other device is never stopped or
 * started behind the listener's back.
 */

/** A record older than this is not worth offering to resume. */
export const RESUME_WINDOW_MS = 30 * 60 * 1000;

export const push = mutation({
  args: {
    deviceId: v.string(),
    trackId: v.string(),
    title: v.string(),
    artistName: v.string(),
    coverUrl: v.optional(v.string()),
    source: v.string(),
    youtubeId: v.optional(v.string()),
    soundcloudId: v.optional(v.string()),
    audioUrl: v.optional(v.string()),
    position: v.number(),
    duration: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return;
    const existing = await ctx.db
      .query("playbackStates")
      .withIndex("by_user_device", (q) =>
        q.eq("userId", userId).eq("deviceId", args.deviceId),
      )
      .collect();
    const row = {
      userId,
      deviceId: args.deviceId,
      trackId: args.trackId,
      title: args.title,
      artistName: args.artistName,
      ...(args.coverUrl ? { coverUrl: args.coverUrl } : {}),
      source: args.source,
      ...(args.youtubeId ? { youtubeId: args.youtubeId } : {}),
      ...(args.soundcloudId ? { soundcloudId: args.soundcloudId } : {}),
      ...(args.audioUrl ? { audioUrl: args.audioUrl } : {}),
      position: Number.isFinite(args.position) ? Math.max(0, args.position) : 0,
      duration:
        Number.isFinite(args.duration) && args.duration > 0
          ? args.duration
          : 0,
      updatedAt: Date.now(),
    };
    if (existing[0]) {
      await ctx.db.patch(existing[0]._id, row);
      return existing[0]._id;
    }
    return await ctx.db.insert("playbackStates", row);
  },
});

export const latest = query({
  args: { deviceId: v.string() },
  handler: async (ctx, { deviceId }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const cutoff = Date.now() - RESUME_WINDOW_MS;
    const rows = await ctx.db
      .query("playbackStates")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect();
    let best: (typeof rows)[number] | null = null;
    for (const row of rows) {
      if (row.deviceId === deviceId) continue;
      if (row.updatedAt < cutoff) continue;
      if (!best || row.updatedAt > best.updatedAt) best = row;
    }
    if (!best) return null;
    return {
      trackId: best.trackId,
      title: best.title,
      artistName: best.artistName,
      coverUrl: best.coverUrl ?? null,
      source: best.source,
      youtubeId: best.youtubeId ?? null,
      soundcloudId: best.soundcloudId ?? null,
      audioUrl: best.audioUrl ?? null,
      position: best.position,
      duration: best.duration,
      updatedAt: best.updatedAt,
    };
  },
});

export const clear = mutation({
  args: { deviceId: v.string() },
  handler: async (ctx, { deviceId }) => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) throw new ConvexError("Sign in first");
    const rows = await ctx.db
      .query("playbackStates")
      .withIndex("by_user_device", (q) =>
        q.eq("userId", userId).eq("deviceId", deviceId),
      )
      .collect();
    for (const row of rows) await ctx.db.delete(row._id);
  },
});
