import type { DownloadProviderId } from "./downloadProviders";

/**
 * The local stream-to-file path.
 *
 * A bare YouTube video id is something SYNQ is allowed to STREAM and nothing
 * more: no rights holder granted a download, so there is no provider entry for
 * it in the grants registry. What produces the file instead is the `yt-dlp`
 * installed on the listener's own computer, invoked by the desktop shell — the
 * same tool they would run themselves. That is a local capability, not a
 * grant, which is exactly why it lives here and not in `DOWNLOAD_PROVIDERS`.
 */

/** Source id recorded on a file saved by the local resolver. */
export const LOCAL_STREAM_SOURCE = "stream" as const;

/**
 * Where a stored file came from: a provider that GRANTED the download, or the
 * listener's own local resolver.
 */
export type DownloadSourceId = DownloadProviderId | typeof LOCAL_STREAM_SOURCE;

/**
 * A bare YouTube video id.
 *
 * This is the one id shape SYNQ plays without a distribution grant, so it is
 * the only one the local resolver accepts.
 */
export function youTubeVideoId(trackId: string | null | undefined): string | null {
  if (!trackId) return null;
  const id = trackId.trim();
  return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** Watch page for a YouTube video id. */
export function youTubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
}
