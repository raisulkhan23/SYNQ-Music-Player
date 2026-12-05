/**
 * How bright is the personal wallpaper?
 *
 * The glass tiers are tuned for a dark or mid-tone wallpaper: at 64% the
 * frosted surface still lets about a third of the background through, which is
 * what makes it read as glass. A very bright photo (a white studio backdrop, a
 * snowfield, a blown-out sky) lets enough light through that muted copy on top
 * of it stops being legible.
 *
 * This module answers that question ONCE, when the wallpaper changes, by
 * drawing it into a 16x16 canvas and averaging its relative luminance. There is
 * deliberately no per-frame sampling and no pixel reads from the live render:
 * the result is a single data attribute on <html> that glass.css turns into
 * denser surface tokens.
 */

/** Side of the thumbnail the wallpaper is averaged down to. 256 pixels is
 *  enough to classify a photo and cheap enough to run on a low-end phone. */
const SAMPLE_SIZE = 16;

/** Average relative luminance at or above which a wallpaper counts as bright. */
export const BRIGHT_WALLPAPER_LUMA = 0.55;

/** Attribute glass.css keys off. Absent means "normal wallpaper". */
export const WALLPAPER_LUMA_ATTRIBUTE = "wallpaperLuma";

function channelToLinear(value: number): number {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of an sRGB triple, 0 (black) to 1 (white). */
export function relativeLuminance(r: number, g: number, b: number): number {
  return (
    0.2126 * channelToLinear(r) +
    0.7152 * channelToLinear(g) +
    0.0722 * channelToLinear(b)
  );
}

function once(target: HTMLImageElement | HTMLVideoElement, event: string) {
  return new Promise<void>((resolve, reject) => {
    const ok = () => {
      cleanup();
      resolve();
    };
    const fail = () => {
      cleanup();
      reject(new Error(`wallpaper could not be read (${event})`));
    };
    const cleanup = () => {
      target.removeEventListener(event, ok);
      target.removeEventListener("error", fail);
    };
    target.addEventListener(event, ok, { once: true });
    target.addEventListener("error", fail, { once: true });
  });
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  // Without this, a remote wallpaper taints the canvas and getImageData
  // throws. Servers that send no CORS headers simply produce null below.
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.src = src;
  await once(img, "load");
  return img;
}

async function loadVideoFrame(src: string): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.crossOrigin = "anonymous";
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = src;
  await once(video, "loadeddata");
  // The first frame is often black while the decoder warms up. A small seek
  // lands on real content; it is one seek per wallpaper change, not a loop.
  try {
    video.currentTime = Math.min(0.25, (video.duration || 1) / 4);
    await once(video, "seeked");
  } catch {
    /* keep the first frame */
  }
  return video;
}

/**
 * Average relative luminance of a wallpaper, or null when the pixel data
 * cannot be read (a cross-origin asset without CORS, a codec the browser
 * cannot decode, a detached blob).
 *
 * Never throws: an unreadable wallpaper is simply "not bright", which leaves
 * the current glass untouched.
 */
export async function measureWallpaperLuminance(
  src: string,
  kind: "image" | "video" = "image",
): Promise<number | null> {
  if (typeof document === "undefined" || !src) return null;
  let source: HTMLImageElement | HTMLVideoElement | null = null;
  try {
    source = kind === "video" ? await loadVideoFrame(src) : await loadImage(src);
    const canvas = document.createElement("canvas");
    canvas.width = SAMPLE_SIZE;
    canvas.height = SAMPLE_SIZE;
    const ctx = canvas.getContext("2d", { willReadFrequently: false });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    const { data } = ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += relativeLuminance(data[i], data[i + 1], data[i + 2]);
    }
    const sampled = data.length / 4;
    return sampled > 0 ? sum / sampled : null;
  } catch {
    return null;
  } finally {
    if (source instanceof HTMLVideoElement) {
      source.pause();
      source.removeAttribute("src");
      source.load();
    }
  }
}

/**
 * Publish the measured luminance to CSS.
 *
 * `null` removes the attribute entirely, so clearing or disabling the
 * wallpaper restores the standard tiers.
 */
export function applyWallpaperLuminance(luma: number | null): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (luma === null || !Number.isFinite(luma)) {
    delete root.dataset[WALLPAPER_LUMA_ATTRIBUTE];
    return;
  }
  root.dataset[WALLPAPER_LUMA_ATTRIBUTE] =
    luma >= BRIGHT_WALLPAPER_LUMA ? "bright" : "normal";
}
