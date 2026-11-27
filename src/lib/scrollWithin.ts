/**
 * Centre `el` inside `container` — and ONLY inside it.
 *
 * `el.scrollIntoView()` walks up the tree and scrolls EVERY scrollable
 * ancestor it finds, including the document itself. In the shell that meant
 * the active lyric line scrolling the whole window: the top bar slid away and
 * the player bar was dragged into the middle of the screen, which reads as the
 * app "randomly full-screening" itself. The lyrics box is the only thing that
 * should ever move, so it is scrolled by hand here.
 *
 * Returns true when the container actually moved, so callers can keep their
 * one-shot "centre it once, animate after that" logic honest.
 */
export function scrollWithinContainer(
  container: HTMLElement | null | undefined,
  el: HTMLElement | null | undefined,
  smooth = false,
): boolean {
  if (!container || !el) return false;
  const box = container.getBoundingClientRect();
  const target = el.getBoundingClientRect();
  const delta = target.top - box.top - (box.height - target.height) / 2;
  if (!Number.isFinite(delta) || Math.abs(delta) < 1) return false;
  container.scrollTo({
    top: container.scrollTop + delta,
    behavior: smooth ? "smooth" : "auto",
  });
  return true;
}
