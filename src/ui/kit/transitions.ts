/**
 * The UI kit's transitions between the levels of a screen: the level left
 * slides away and fades, the one entered comes in from the other side — to
 * the left going deeper, to the right coming back — so the motion says where
 * the player came from. Short, on transform and opacity only (the Web
 * Animations API: nothing to clean up in the stylesheet), and none at all
 * when the player prefers reduced motion.
 */

/** Deeper into the menu, or back out of it. */
export type Direction = "deeper" | "back";

export const SWAP = {
  /** How far a level slides (em of the panel). */
  distance: 2.4,
  /** The level left goes in this long (ms); the one entered starts a little before it is gone and takes this long. */
  out: 150,
  in: 300,
  overlap: 60,
} as const;

/**
 * The player has asked for less motion: their system (the media query), or the game itself (Settings › Accessibility ›
 * Reduce motion: a flag on the page's root, client/config).
 */
export const prefersReducedMotion = (): boolean =>
  (typeof document !== "undefined" && document.documentElement?.dataset?.motion !== undefined) || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);

const stop = (node: HTMLElement): void => {
  if (typeof node.getAnimations === "function") for (const a of node.getAnimations()) a.cancel();
};

/**
 * Show `to` in place of `from` (panels stacked in one spot; the rest of `all` stay hidden). `reduced`: no motion, the
 * swap at once. Safe to call again before it is done: what was under way is dropped.
 */
export function swapPanels(all: readonly HTMLElement[], from: HTMLElement | null, to: HTMLElement, dir: Direction, reduced = prefersReducedMotion()): void {
  for (const p of all) {
    stop(p);
    p.hidden = p !== to && p !== from;
    p.inert = p !== to;
  }
  to.hidden = false;
  if (!from || from === to || reduced || typeof to.animate !== "function") {
    if (from && from !== to) from.hidden = true;
    return;
  }
  const sign = dir === "deeper" ? 1 : -1;
  const leave = from.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateX(${-sign * SWAP.distance}em)` }], { duration: SWAP.out, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" });
  to.animate([{ opacity: 0, transform: `translateX(${sign * SWAP.distance}em)` }, { opacity: 1, transform: "none" }], { duration: SWAP.in, delay: SWAP.out - SWAP.overlap, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" });
  leave.finished.then(
    () => {
      from.hidden = true;
      leave.cancel();
    },
    // Cancelled by the next swap, which has set what is hidden itself.
    () => {},
  );
}
