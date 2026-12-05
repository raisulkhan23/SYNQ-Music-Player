import {
  isAllowedAudioContentType,
  providerForTrackId,
  safeDownloadStem,
  type DownloadProviderId,
} from "@/lib/downloadProviders";
import { LOCAL_STREAM_SOURCE, youTubeVideoId } from "@/lib/localStream";
import {
  downloadsPlatform,
  nativeDownloadsSupported,
  resolveNativeStreamUrl,
  startNativeDownload,
} from "@/lib/nativeDownloads";
import {
  DOWNLOAD_MESSAGES,
  refuse,
  type DownloadRefusal,
} from "@/lib/downloadAuth";

/**
 * Authorization -> validated native transfer.
 *
 * The Convex action is the authority on whether a track may be saved. This
 * module never fetches media itself and never constructs a URL from metadata:
 * it forwards the SYNQ track id, validates the server's grant shape, and hands
 * the granted URL to the platform's native queue. A web/PWA caller is refused
 * before any request is sent.
 */

export interface AuthorizationResult {
  downloadUrl: string;
  filename: string;
  contentType: string;
  licenseUrl: string;
  attribution: string;
  artworkUrl?: string;
  durationMs?: number;
  title?: string;
  artist?: string;
  provider?: DownloadProviderId;
}

export type AuthorizedDownloadResult =
  | { started: true }
  | { started: false; refusal: DownloadRefusal };

/** Both paths queue a transfer the same way, so both report it the same way. */
function outcomeOf(
  result: Awaited<ReturnType<typeof startNativeDownload>>,
): AuthorizedDownloadResult {
  if (result.started) return { started: true };
  return {
    started: false,
    refusal: refuse(
      result.reason === "unsupported-platform"
        ? "unsupported-platform"
        : "invalid-request",
      result.message || DOWNLOAD_MESSAGES["invalid-request"],
    ),
  };
}

export async function requestAuthorizedDownload(
  authorize: (args: { trackId: string }) => Promise<
    | ({ authorized: true } & AuthorizationResult)
    | { authorized: false; decision: DownloadRefusal }
  >,
  trackId: string,
  opts: {
    /**
     * The id the local copy is stored under when it differs from the licensed
     * release id. A Jamendo-discovered track plays through its YouTube upload
     * and offline playback looks it up by that playable id.
     */
    storageKey?: string;
  } = {},
): Promise<AuthorizedDownloadResult> {
  if (!nativeDownloadsSupported()) {
    return { started: false, refusal: refuse("unsupported-platform") };
  }

  const storageKey = opts.storageKey ?? trackId;
  if (!storageKey || !trackId) {
    return { started: false, refusal: refuse("invalid-request") };
  }

  let decision;
  try {
    decision = await authorize({ trackId });
  } catch {
    return { started: false, refusal: refuse("network") };
  }

  if (!decision.authorized) {
    return { started: false, refusal: decision.decision };
  }
  if (
    !decision.downloadUrl ||
    !/^https:\/\//i.test(decision.downloadUrl) ||
    !isAllowedAudioContentType(decision.contentType ?? "")
  ) {
    return { started: false, refusal: refuse("not-found") };
  }

  // The registry decides which prefix may be granted; an id with no registered
  // prefix is only acceptable when the server named the provider it granted.
  const provider = providerForTrackId(trackId)?.id ?? decision.provider;
  if (!provider) {
    return { started: false, refusal: refuse("not-authorized") };
  }

  const title = decision.title?.trim() ?? "";
  const artist = decision.artist?.trim() ?? "";
  const filename = safeDownloadStem(
    decision.filename?.trim() ?? "",
    artist,
    title,
    storageKey,
  );
  const licenseUrl = /^https:\/\//i.test(decision.licenseUrl ?? "")
    ? decision.licenseUrl
    : provider === "soundcloud"
      ? "https://soundcloud.com/"
      : `https://www.jamendo.com/track/${encodeURIComponent(
          trackId.replace(/^jamendo:/, ""),
        )}`;

  return outcomeOf(
    await startNativeDownload({
      trackId: storageKey,
      downloadUrl: decision.downloadUrl,
      filename,
      contentType: decision.contentType,
      provider,
      title,
      artist,
      ...(decision.artworkUrl ? { artworkUrl: decision.artworkUrl } : {}),
      ...(Number.isFinite(decision.durationMs)
        ? { durationMs: decision.durationMs }
        : {}),
      licenseUrl,
      attribution: decision.attribution?.trim() ?? "",
    }),
  );
}

/** Strip Electron's IPC wrapper so the user reads the shell's own sentence. */
function readableError(error: unknown): string {
  const raw = error instanceof Error ? error.message : "";
  return raw
    .replace(/^Error invoking remote method '[^']*':\s*(Error:\s*)?/, "")
    .trim();
}

/**
 * Save a track SYNQ may only stream, using the yt-dlp the listener already has
 * on their own computer.
 *
 * Deliberately a separate path from `requestAuthorizedDownload`: no provider
 * granted these bytes, so there is no grants check to pass. What happens
 * instead is exactly what the listener would get by running yt-dlp themselves —
 * the desktop shell resolves one already-muxed audio file and the same
 * validated download manager writes it to app storage.
 *
 * Every failure is reported verbatim (bot check, no audio stream, host not
 * allowed) rather than collapsed into "not offered for download".
 */
export async function requestStreamDownload(input: {
  trackId: string;
  title: string;
  artist: string;
  artworkUrl?: string;
  durationMs?: number;
}): Promise<AuthorizedDownloadResult> {
  // yt-dlp runs on the listener's desktop. Android has no local resolver, and a
  // browser has no shell at all, so neither is offered this path.
  if (downloadsPlatform() !== "electron") {
    return { started: false, refusal: refuse("unsupported-platform") };
  }
  const videoId = youTubeVideoId(input.trackId);
  if (!videoId) {
    return { started: false, refusal: refuse("invalid-request") };
  }

  let resolved;
  try {
    resolved = await resolveNativeStreamUrl(
      `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`,
    );
  } catch (error) {
    return {
      started: false,
      refusal: refuse(
        "network",
        readableError(error) || "The local downloader could not reach this track.",
      ),
    };
  }
  if (!resolved) {
    return {
      started: false,
      refusal: refuse(
        "not-configured",
        "This version of the desktop app has no local resolver. Update SYNQ to save this song.",
      ),
    };
  }

  return outcomeOf(
    await startNativeDownload({
      trackId: input.trackId,
      downloadUrl: resolved.url,
      filename: safeDownloadStem("", input.artist, input.title, input.trackId),
      contentType: resolved.contentType,
      provider: LOCAL_STREAM_SOURCE,
      title: input.title,
      artist: input.artist,
      ...(input.artworkUrl && /^https:\/\//i.test(input.artworkUrl)
        ? { artworkUrl: input.artworkUrl }
        : {}),
      ...(Number.isFinite(input.durationMs)
        ? { durationMs: input.durationMs }
        : {}),
      licenseUrl: "https://www.youtube.com/",
      attribution: "Resolved locally with yt-dlp at your request.",
    }),
  );
}
