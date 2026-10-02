/**
 * The UI kit's tooltip (overlays.css `.k-tip`): a line of small print beside
 * what the pointer rests on — anything under the root that carries a
 * `data-tip`. One label for the page, shown after a moment's rest, gone as
 * the pointer leaves or presses. For the pointer alone: a screen says the
 * same to the keyboard and the gamepad where its focus is.
 */
import { el } from "../dom";

/** The pointer rests this long (ms) before the tip shows. */
export const TIP_REST_MS = 380;
/** The tip stands this far from what it names (px). */
const GAP = 10;

/** Where the tip goes for a target's box in a view `width` wide: over it, or under it when there is no room; inside the view. */
export function tipPlace(box: { left: number; top: number; bottom: number; width: number }, tip: { width: number; height: number }, width: number): { x: number; y: number; under: boolean } {
  const under = box.top - GAP - tip.height < 0;
  const x = Math.min(Math.max(GAP, box.left + box.width / 2 - tip.width / 2), Math.max(GAP, width - tip.width - GAP));
  return { x, y: under ? box.bottom + GAP : box.top - GAP - tip.height, under };
}

/** Show the tips of what lies under `root`; returns the way to stop (the label goes with it). */
export function attachTooltips(root: HTMLElement): () => void {
  const tip = el("div", "kit k-tip");
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  root.append(tip);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let shown: Element | null = null;
  const hide = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    shown = null;
    tip.hidden = true;
  };
  const show = (target: HTMLElement): void => {
    const text = target.dataset.tip ?? "";
    if (text === "" || !target.isConnected) return;
    tip.textContent = text;
    tip.hidden = false;
    const at = tipPlace(target.getBoundingClientRect(), tip.getBoundingClientRect(), typeof innerWidth === "number" ? innerWidth : 1280);
    tip.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    tip.classList.toggle("is-under", at.under);
  };
  const over = (e: Event): void => {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-tip]") : null;
    if (target === shown) return;
    hide();
    if (!target) return;
    shown = target;
    timer = setTimeout(() => show(target), TIP_REST_MS);
  };
  root.addEventListener("pointerover", over);
  root.addEventListener("pointerdown", hide);
  root.addEventListener("pointerleave", hide);
  return () => {
    hide();
    root.removeEventListener("pointerover", over);
    root.removeEventListener("pointerdown", hide);
    root.removeEventListener("pointerleave", hide);
    tip.remove();
  };
}
