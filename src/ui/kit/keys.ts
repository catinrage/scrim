/**
 * The UI kit's key slots and key capture (fields.css `.k-keys`): an action's
 * keys as caps in a row — two of the keyboard, the mouse or the wheel, one of
 * a gamepad (core/bindings.ts) — each a slot that can be rebound by pressing
 * the new key.
 *
 * - `KitKeys` shows the slots it is told (a cap, or a dash for an empty one;
 *   which is in focus, which waits for a key, which clashes) and reports the
 *   pointer: over a slot, a click on it, a right click to clear it.
 * - `KeyCapture` hears the next key, mouse button, wheel notch or gamepad
 *   button — before anything else on the page does, and instead of it — and
 *   hands over its token (core/bindings.ts). Escape cancels. While an overlay
 *   holds the screens' devices (nav.ts `holdNav`: the console, over the
 *   settings page) it hears nothing: the wait goes on once the overlay has gone.
 */
import { el } from "../dom";
import { navHeld } from "./nav";

export type SlotState = "rest" | "focus" | "capture";

export interface KeySlotView {
  /** The cap's print ("W", "LMB", "RT"); "": nothing bound. */
  readonly label: string;
  readonly state: SlotState;
  /** Another action holds the same key. */
  readonly clash?: boolean;
  /** What the slot is, for a reader: "Key 1", "Gamepad". */
  readonly name: string;
}

export interface KeysHandlers {
  point(slot: number): void;
  press(slot: number): void;
  clear(slot: number): void;
}

/** What an empty slot prints, and one that waits for a key. */
export const EMPTY_SLOT = "—";
export const WAITING_SLOT = "Press";

export class KitKeys {
  readonly root: HTMLElement;
  private readonly slots: HTMLButtonElement[] = [];

  constructor(count: number, handlers: KeysHandlers) {
    this.root = el("span", "k-keys");
    for (let i = 0; i < count; i++) {
      const b = el("button", "k-slot");
      b.type = "button";
      b.tabIndex = -1;
      b.addEventListener("pointermove", () => handlers.point(i));
      b.addEventListener("click", () => handlers.press(i));
      b.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        handlers.clear(i);
      });
      this.slots.push(b);
    }
    this.root.append(...this.slots);
  }

  render(views: readonly KeySlotView[]): void {
    this.slots.forEach((b, i) => {
      const v = views[i];
      if (!v) return;
      const text = v.state === "capture" ? WAITING_SLOT : v.label || EMPTY_SLOT;
      if (b.textContent !== text) b.textContent = text;
      b.classList.toggle("is-focus", v.state === "focus");
      b.classList.toggle("is-capture", v.state === "capture");
      b.classList.toggle("is-empty", v.label === "" && v.state !== "capture");
      b.classList.toggle("is-clash", v.clash === true);
      b.setAttribute("aria-label", `${v.name}: ${v.label || "not bound"}`);
    });
  }

  /** The slot's element (the focus goes to it for the keyboard and the gamepad). */
  slot(i: number): HTMLElement | undefined {
    return this.slots[i];
  }
}

/** The token of a mouse button as a pointer event numbers it (0 left, 1 middle, 2 right, 3 back, 4 forward), or "". */
export function mouseToken(button: number, alt: boolean): string {
  const n = [1, 3, 2, 4, 5][button];
  return n === undefined ? "" : `${alt ? "Alt+" : ""}Mouse${n}`;
}

export interface CaptureHandlers {
  /** The key, button or notch pressed, as a token (core/bindings.ts). */
  token(token: string): void;
  /** Escape: the capture is given up. */
  cancel(): void;
}

/** A click that follows a captured mouse button is swallowed for this long (ms): it was the binding's, not a click on what lies under the pointer. */
const SWALLOW_MS = 350;

interface CaptureTarget {
  addEventListener(type: string, handler: EventListener, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, handler: EventListener, options?: boolean | EventListenerOptions): void;
}

export class KeyCapture {
  private on = false;
  /** The gamepad's buttons held as the capture began, or pressed and not yet let go: only a fresh press counts. */
  private padHeld = 0;
  private swallowUntil = 0;
  /** When the wait began (the page's clock): the key that began it is not the key waited for. */
  private since = 0;
  /** An overlay held the devices as the gamepad was last read: a button that goes down as it lets go was the overlay's (its B closed it). */
  private overlaid = false;

  constructor(
    private readonly handlers: CaptureHandlers,
    private readonly target: CaptureTarget | null = typeof window === "undefined" ? null : window,
    private readonly clock: () => number = () => performance.now(),
  ) {
    // (Heard in the capture phase, so the page's own listeners — the game's input, a menu's — never see the key.)
    target?.addEventListener("keydown", this.onKey as EventListener, true);
    target?.addEventListener("pointerdown", this.onPointer as EventListener, true);
    target?.addEventListener("wheel", this.onWheel as EventListener, { capture: true, passive: false });
    for (const type of ["click", "auxclick", "contextmenu", "mousedown"]) target?.addEventListener(type, this.onClick, true);
  }

  /** Is it waiting for a key? */
  get active(): boolean {
    return this.on;
  }

  /** Wait for the next key, button or notch. `pad`: the gamepad as it is now (what it holds is not a press). */
  start(pad: Pick<Gamepad, "buttons"> | null = null): void {
    this.on = true;
    this.padHeld = held(pad);
    this.since = this.clock();
  }

  stop(): void {
    this.on = false;
  }

  /** Once a frame while it waits: a gamepad's button newly pressed is the token. */
  poll(pad: Pick<Gamepad, "buttons"> | null): void {
    const now = held(pad);
    const fresh = now & ~this.padHeld;
    this.padHeld = now;
    const was = this.overlaid;
    this.overlaid = navHeld();
    if (!this.on || fresh === 0 || was || this.overlaid) return;
    this.handlers.token(`Pad${31 - Math.clz32(fresh & -fresh)}`);
  }

  dispose(): void {
    this.on = false;
    this.target?.removeEventListener("keydown", this.onKey as EventListener, true);
    this.target?.removeEventListener("pointerdown", this.onPointer as EventListener, true);
    this.target?.removeEventListener("wheel", this.onWheel as EventListener, true);
    for (const type of ["click", "auxclick", "contextmenu", "mousedown"]) this.target?.removeEventListener(type, this.onClick, true);
  }

  private take(e: Event): void {
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  /** Is it waiting, with the devices its own (no overlay holds them)? */
  private get hearing(): boolean {
    return this.on && !navHeld();
  }

  /** Is `e` an event of the wait: made after it began (Enter on a slot begins it, and is still on its way through the page)? */
  private mine(e: Event): boolean {
    return this.hearing && !(typeof e.timeStamp === "number" && e.timeStamp < this.since);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.mine(e)) return;
    this.take(e);
    if (e.repeat) return;
    if (e.code === "Escape") this.handlers.cancel();
    else this.handlers.token(e.code);
  };

  private onPointer = (e: PointerEvent): void => {
    if (!this.mine(e)) return;
    const token = mouseToken(e.button, e.altKey);
    if (token === "") return;
    this.take(e);
    this.swallowUntil = this.clock() + SWALLOW_MS;
    this.handlers.token(token);
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.mine(e) || e.deltaY === 0) return;
    this.take(e);
    this.handlers.token(e.deltaY < 0 ? "WheelUp" : "WheelDown");
  };

  /** The click of a button just captured goes nowhere. */
  private onClick = (e: Event): void => {
    if (this.hearing || this.clock() < this.swallowUntil) this.take(e);
  };
}

/** A gamepad's pressed buttons as bits (button n: bit n). */
function held(pad: Pick<Gamepad, "buttons"> | null): number {
  let bits = 0;
  if (pad) for (let i = 0; i < pad.buttons.length && i < 31; i++) if (pad.buttons[i]?.pressed) bits |= 1 << i;
  return bits;
}
