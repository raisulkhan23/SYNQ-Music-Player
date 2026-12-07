import { cn } from "@/lib/utils";
import { publicAsset } from "@/lib/publicAsset";
import { Link } from "react-router";

/** Versioned so a new mark is never served from a browser's cache.
 *
 *  The file lives in /public, so its URL never changes when the asset does —
 *  which means a browser (and any proxy in front of the preview) can happily
 *  keep showing the PREVIOUS logo long after the new one was deployed. Bumping
 *  this string is the whole fix: a changed query string is a different
 *  resource, so the old cached copy cannot be reused. Bump it whenever the
 *  mark itself changes.
 *
 *  Kept (and still exported) even though the in-app brand surface is now
 *  typographic: `youtubePlayer.ts`, the favicon and the manifest still
 *  reference the raster mark, and the logo-asset tests pin this string. */
export const LOGO_SRC = publicAsset("logo.png?v=6");

/** iconOnly renders just the collapsed-rail fallback — a bold "S" — used in
 *  the collapsed sidebar rail. Passing `onToggle` there turns it into the
 *  rail's expand control. */
export function Logo({
  to = "/home",
  className,
  iconOnly = false,
  onToggle,
}: {
  to?: string;
  className?: string;
  iconOnly?: boolean;
  /** Expand-only: the fallback in the collapsed rail reopens the sidebar. The
   *  expanded wordmark stays a plain link, because collapsing is the job of
   *  the dedicated control in the sidebar header. */
  onToggle?: () => void;
}) {
  if (iconOnly && onToggle) {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-label="Expand sidebar"
        title="Expand sidebar"
        className={cn(
          "group inline-flex size-7 items-center justify-center rounded-md font-display text-[15px] font-bold tracking-tight text-foreground transition-colors hover:bg-white/[0.06]",
          className,
        )}
      >
        S
      </button>
    );
  }

  if (iconOnly) {
    return (
      <Link
        to={to}
        className={cn(
          "group inline-flex size-7 items-center justify-center rounded-md font-display text-[15px] font-bold tracking-tight text-foreground",
          className,
        )}
      >
        S
      </Link>
    );
  }

  return (
    <Link
      to={to}
      className={cn("group inline-flex items-center gap-2.5", className)}
    >
      <span className="font-display text-[17px] font-bold tracking-tight">
        SYNQ
      </span>
      <span className="rounded-full border border-[rgb(var(--tint)/0.35)] bg-[rgb(var(--tint)/0.12)] px-1.5 py-px text-[9px] font-bold tracking-[0.08em] text-[rgb(var(--tint))] uppercase">
        Beta{" "}
      </span>
    </Link>
  );
}
