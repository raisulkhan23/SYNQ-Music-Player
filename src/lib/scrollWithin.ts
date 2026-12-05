/** True when the listener asked the OS for less motion. */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * Centre `el` inside `container` — and ONLY inside it.
 *
 * `el.scrollIntoView()` walks up the tree and scrolls EVERY scrollable
 * ancestor it finds, including the document itself. In the shell that meant
 * the active lyric line scrolling the whole window: the top bar slid away and
 * the player bar was dragged into the middle of the screen, which reads as the
 * app "randomly full-screening" itself. The lyrics box is the only thing that
 * should ever move, so it is scrolled by hand here.
 */
export function scrollWithinContainer(
  container: HTMLElement | null | undefined,
  el: HTMLElement | null | undefined,
  smooth = false,
): void {
  if (!container || !el) return;
  const box = container.getBoundingClientRect();
  const target = el.getBoundingClientRect();
  const delta = target.top - box.top - (box.height - target.height) / 2;
  // Sub-pixel deltas are already centred; scrolling for them would only
  // restart a smooth animation every time the line re-rendered.
  if (!Number.isFinite(delta) || Math.abs(delta) < 1) return;
  container.scrollTo({
    top: container.scrollTop + delta,
    behavior: smooth ? "smooth" : "auto",
  });
}

/**
 * Bring the container's active lyric line to its centre.
 *
 * Every lyric surface (right panel, fullscreen, mini player) marks the current
 * line with `data-active`, so they all find it the same way and all obey the
 * same reduced-motion rule. `smooth` is the caller's intent; motion preference
 * is applied here so no surface can forget it.
 */
export function centreActiveLine(
  container: HTMLElement | null | undefined,
  smooth: boolean,
): void {
  const el = container?.querySelector<HTMLElement>("[data-active='true']");
  scrollWithinContainer(container, el, smooth && !prefersReducedMotion());
}
