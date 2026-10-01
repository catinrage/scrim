/**
 * The UI kit's navigation: one small set of actions every screen understands
 * — up, down, left, right, accept, back — and how each device gives them:
 *
 * - the keyboard: the arrows or WASD, Enter or Space, Escape or Backspace,
 *   and Tab (on; with Shift, back) — `keyAction`;
 * - a gamepad: the d-pad, A and B (core/input.ts's menu actions), polled once
 *   a frame — `padActions` — and the left stick, which repeats while it is
 *   held over as a held key does — `StickRepeat`;
 * - the pointer: a screen's own controls report it (ui/kit/list.ts,
 *   option.ts): a row under a moving pointer takes the focus, a click accepts.
 *
 * The last device used is the screen's `data-nav` (keys, pad, pointer): the
 * focus ring shows for the first two (tokens.css).
 */
import type { Action, InputSource } from "../../core/input";

/** What a menu understands, whatever the device. */
export type NavAction = "up" | "down" | "left" | "right" | "accept" | "back";

/** The device last used. */
export type NavDevice = "keys" | "pad" | "pointer";

const KEYS: Readonly<Record<string, NavAction>> = {
  ArrowUp: "up",
  KeyW: "up",
  ArrowDown: "down",
  KeyS: "down",
  ArrowLeft: "left",
  KeyA: "left",
  ArrowRight: "right",
  KeyD: "right",
  Enter: "accept",
  NumpadEnter: "accept",
  Space: "accept",
  Escape: "back",
  Backspace: "back",
};

/** The action of a key (a KeyboardEvent's `code`; `shift`: held), or null: not a menu's key. */
export function keyAction(code: string, shift = false): NavAction | null {
  if (code === "Tab") return shift ? "up" : "down";
  return KEYS[code] ?? null;
}

/** An action that may come again while its key is held (the keyboard's own repeat): moving and stepping, never accepting or going back. */
export const repeats = (action: NavAction): boolean => action !== "accept" && action !== "back";

const PAD: readonly (readonly [Action, NavAction])[] = [
  ["menuUp", "up"],
  ["menuDown", "down"],
  ["menuLeft", "left"],
  ["menuRight", "right"],
  ["menuAccept", "accept"],
  ["menuBack", "back"],
];

/** The actions a gamepad's buttons gave this frame (pressed since the last), appended to `out`. */
export function padActions(input: Pick<InputSource, "pressed">, out: NavAction[] = []): NavAction[] {
  for (const [button, action] of PAD) if (input.pressed(button)) out.push(action);
  return out;
}

export const STICK = {
  /** Pushed this far it acts; let back to this it rests. */
  on: 0.6,
  off: 0.35,
  /** Seconds held before it repeats, and between repeats. */
  delay: 0.38,
  every: 0.13,
} as const;

/** A stick as a held key: an action as it is pushed over, again after a moment, then at a steady rate until it is let go. */
export class StickRepeat {
  private held: NavAction | null = null;
  private wait = 0;

  /** The stick at (x, y) (−1..1, y down) for `dt` seconds: its actions, appended to `out`. */
  update(x: number, y: number, dt: number, out: NavAction[] = []): NavAction[] {
    const ax = Math.abs(x);
    const ay = Math.abs(y);
    const strength = Math.max(ax, ay);
    const toward: NavAction = ay >= ax ? (y < 0 ? "up" : "down") : x < 0 ? "left" : "right";
    if (this.held === null) {
      if (strength < STICK.on) return out;
      this.held = toward;
      this.wait = STICK.delay;
      out.push(toward);
      return out;
    }
    if (strength < STICK.off) {
      this.held = null;
      return out;
    }
    if (strength >= STICK.on && toward !== this.held) {
      // Swung straight to another side: that side at once.
      this.held = toward;
      this.wait = STICK.delay;
      out.push(toward);
      return out;
    }
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait += STICK.every;
      if (this.wait <= 0) this.wait = STICK.every;
      out.push(this.held);
    }
    return out;
  }
}

const stick = { x: 0, y: 0 };

/** The left stick of the first connected gamepad (at rest without one, or outside a browser). One object, refilled. */
export function leftStick(): { readonly x: number; readonly y: number } {
  stick.x = 0;
  stick.y = 0;
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return stick;
  for (const pad of navigator.getGamepads()) {
    if (!pad?.connected) continue;
    stick.x = pad.axes[0] ?? 0;
    stick.y = pad.axes[1] ?? 0;
    break;
  }
  return stick;
}

/** Give `node` the focus without scrolling anything to it. */
export function focusQuietly(node: HTMLElement | null | undefined): void {
  node?.focus({ preventScroll: true });
}
