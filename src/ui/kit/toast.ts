/**
 * The UI kit's toast (overlays.css `.k-toasts`): a short word from the game
 * that asks for nothing — an effect that is off on this GPU, the bindings put
 * back, a setting that could not be kept. A card slides in at the page's
 * edge, stays a few seconds and goes; a second one stands under the first.
 *
 * Text goes in through textContent; a key named with it is drawn as a cap.
 * A timer, not an animation's end, takes it away: reduced motion cuts every
 * animation short, and the words must still stay their time.
 */
import { el } from "../dom";
import { keyCap } from "./button";

export interface Toast {
  /** Small print in gold: "Some effects are off". */
  readonly title: string;
  /** The line under it. */
  readonly text: string;
  /** Smaller still: why, and where the detail is; a key named after it is drawn as a cap. */
  readonly hint?: string;
  readonly key?: string;
  /** How long it stays (s; default TOAST_SECONDS). */
  readonly seconds?: number;
  /** A warning: its stroke is the alarm's. */
  readonly alarm?: boolean;
}

export const TOAST_SECONDS = 5;
/** Its fade out (ms; overlays.css). */
const LEAVE_MS = 500;
/** Shown at once at most: an older one makes room. */
const MAX_SHOWN = 3;

type Timer = ReturnType<typeof setTimeout>;

/** The stack each mount has (the last made there). */
const STACKS = new WeakMap<HTMLElement, KitToasts>();

/**
 * The toasts on `mount`: the stack that is there already, or one made now — whoever has a word for the player says
 * it in the page's one stack (two stacks on one mount would stand on each other).
 */
export function toastsOn(mount: HTMLElement): KitToasts {
  return STACKS.get(mount) ?? new KitToasts(mount);
}

export class KitToasts {
  readonly root: HTMLElement;
  private readonly timers = new Map<HTMLElement, Timer>();
  /** The last one shown (scenarios, the console). */
  last: Toast | null = null;

  constructor(private readonly mount: HTMLElement) {
    this.root = el("div", "kit k-toasts");
    this.root.setAttribute("role", "status");
    this.root.setAttribute("aria-live", "polite");
    mount.append(this.root);
    STACKS.set(mount, this);
  }

  /** How many are up. */
  get shown(): number {
    return this.timers.size;
  }

  show(toast: Toast): void {
    this.last = toast;
    const card = el("div", "k-toast");
    if (toast.alarm) card.classList.add("is-alarm");
    card.append(el("p", "k-toast-title k-label k-label--gold", toast.title), el("p", "k-toast-text", toast.text));
    if (toast.hint) {
      const hint = el("p", "k-toast-hint k-label k-label--dim", toast.hint);
      if (toast.key) hint.append(" ", keyCap(toast.key));
      card.append(hint);
    }
    this.root.append(card);
    while (this.timers.size >= MAX_SHOWN) this.drop(this.timers.keys().next().value as HTMLElement);
    this.timers.set(
      card,
      setTimeout(() => this.leave(card), (toast.seconds ?? TOAST_SECONDS) * 1000),
    );
  }

  /** Take every toast away now, and its timers with it. */
  clear(): void {
    for (const card of [...this.timers.keys()]) this.drop(card);
  }

  dispose(): void {
    this.clear();
    this.root.remove();
    if (STACKS.get(this.mount) === this) STACKS.delete(this.mount);
  }

  private leave(card: HTMLElement): void {
    card.classList.add("is-leaving");
    this.timers.set(
      card,
      setTimeout(() => this.drop(card), LEAVE_MS),
    );
  }

  private drop(card: HTMLElement): void {
    const timer = this.timers.get(card);
    if (timer !== undefined) clearTimeout(timer);
    this.timers.delete(card);
    card.remove();
  }
}
