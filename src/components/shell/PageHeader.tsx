import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/**
 * The header every content page shares.
 *
 * One pattern: a title, an optional line of plain description, and the page's
 * actions on the same baseline. No eyebrow label above the title, no icon in a
 * tinted square, no decorative rule. The section accent lives in the actions
 * and states, not in the typography, so a screen keeps one colour and the type
 * stays neutral enough to read at a glance.
 */
export function PageHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-wrap items-end justify-between gap-x-6 gap-y-4",
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="font-display text-[26px] leading-[1.08] font-semibold tracking-[-0.025em] text-balance sm:text-[32px]">
          {title}
        </h1>
        {description ? (
          <p className="mt-2 max-w-[58ch] text-sm leading-6 text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  );
}

/**
 * The one filled button a page gets. Flat against the surface, in the page's
 * accent, with no glow and no scale-on-hover: the shape already says it is the
 * primary action.
 */
export const primaryActionClass =
  "inline-flex shrink-0 items-center gap-2 rounded-full bg-[rgb(var(--area))] px-4 py-2.5 text-sm font-semibold text-[rgb(var(--area-ink))] transition-colors duration-150 hover:brightness-105 active:brightness-95 disabled:pointer-events-none disabled:opacity-40";

/** The secondary: a hairline outline that fills in slightly on hover. */
export const quietActionClass =
  "inline-flex shrink-0 items-center gap-2 rounded-full border border-white/10 px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:border-white/20 hover:text-foreground disabled:pointer-events-none disabled:opacity-40";

/** A section header inside a page. Same type as the page title, one step down. */
export function SectionHeader({
  title,
  detail,
  action,
  className,
}: {
  title: ReactNode;
  detail?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mb-3 flex flex-wrap items-end justify-between gap-3",
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="font-display text-base font-semibold tracking-[-0.01em] sm:text-lg">
          {title}
        </h2>
        {detail ? (
          <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
