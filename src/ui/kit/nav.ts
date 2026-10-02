/**
 * The UI kit's navigation: one small set of actions every screen understands
 * — up, down, left, right, accept, back, and for a screen with tabs and
 * values of its own: the tab before, the tab after, back to the default,
 * clear — and how each device gives them:
 *
 * - the keyboard: the arrows or WASD, Enter or Space, Escape or Backspace,
 *   Tab (on; with Shift, back), Q and E or Page Up and Page Down (the tabs),
 *   R (the default) and Delete (clear) — `keyAction`;
 * - a gamepad: the d-pad, A and B (core/input.ts's menu actions), polled once
 *   a frame — `padActions` —, the left stick, which repeats while it is
 *   held over as a held key does — `StickRepeat` —, and its shoulders, X and
 *   Y, read off the pad itself whatever the player has bound them to in play
 *   — `PadExtras`;
 * - the pointer: a screen's own controls report it (ui/kit/list.ts,
 *   option.ts): a row under a moving pointer takes the focus, a click accepts.
 *
 * The last device used is the screen's `data-nav` (keys, pad, pointer): the
 * focus ring shows for the first two (tokens.css). `NavDevices` is all of it
 * for a screen: the keyboard's and the pointer's listeners, the gamepad's
 * poll, the device in hand.
 */
import type { Action, InputSource } from "../../core/input";
import type { ListenTarget } from "../../core/scope";

/** What a menu understands, whatever the device. */
export type NavAction = "up" | "down" | "left" | "right" | "accept" | "back" | "prev" | "next" | "reset" | "clear";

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
  KeyQ: "prev",
  PageUp: "prev",
  KeyE: "next",
  PageDown: "next",
  KeyR: "reset",
  Delete: "clear",
};

/** The action of a key (a KeyboardEvent's `code`; `shift`: held), or null: not a menu's key. */
export function keyAction(code: string, shift = false): NavAction | null {
  if (code === "Tab") return shift ? "up" : "down";
  return KEYS[code] ?? null;
}

/** An action that may come again while its key is held (the keyboard's own repeat): moving and stepping, nothing else. */
export const repeats = (action: NavAction): boolean => action === "up" || action === "down" || action === "left" || action === "right";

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

  /** The stick is at rest (not held over to a side). */
  get resting(): boolean {
    return this.held === null;
  }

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

/** A gamepad's buttons a menu reads off the pad itself (the standard mapping): the shoulders, X and Y. */
const EXTRAS: readonly (readonly [number, NavAction])[] = [
  [4, "prev"],
  [5, "next"],
  [3, "reset"],
  [2, "clear"],
];

/** The first connected gamepad, or null (none, or outside a browser). */
export function firstPad(): Gamepad | null {
  if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return null;
  for (const pad of navigator.getGamepads()) if (pad?.connected) return pad;
  return null;
}

/** The shoulders, X and Y of a gamepad as a menu's actions: each as it goes down, whatever it is bound to in play. */
export class PadExtras {
  private held = 0;

  /** The actions of the buttons pressed since the last call, appended to `out`. */
  poll(pad: Pick<Gamepad, "buttons"> | null = firstPad(), out: NavAction[] = []): NavAction[] {
    let now = 0;
    if (pad) for (const [button, action] of EXTRAS) {
      if (!pad.buttons[button]?.pressed) continue;
      now |= 1 << button;
      if ((this.held & (1 << button)) === 0) out.push(action);
    }
    this.held = now;
    return out;
  }
}

/** How many overlays hold every screen's devices (`holdNav`). */
let navHolds = 0;

/**
 * Take the devices from every screen of the kit — the console is up, over whatever screen shows: until the hold is
 * let go no screen's `NavDevices` acts on a key, a button or a stick (each is as if its screen were not live).
 * Returns the way to let go (a second call of it does nothing).
 */
export function holdNav(): () => void {
  navHolds++;
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    navHolds--;
  };
}

/** Does an overlay hold every screen's devices now (`holdNav`)? For what hears a device outside a screen's `NavDevices` (keys.ts `KeyCapture`). */
export const navHeld = (): boolean => navHolds > 0;

/** Who a screen's devices speak to. */
export interface NavSink {
  /** An action, as a device gave it. */
  act(action: NavAction): void;
  /** The device in hand changed. */
  device(device: NavDevice): void;
  /** May the screen take input now (false: a key goes on to whoever else listens)? */
  live(): boolean;
  /** Does the screen take this action from this device (absent: all)? False: it is left to whoever else listens. */
  takes?(action: NavAction, device: NavDevice): boolean;
}


/**
 * A screen's devices: the keyboard (heard before anyone else on the page, and kept from them while the screen is
 * live: a key that moves a menu is not also a key of the game), the pointer (which only says it is the device in
 * hand: the controls report what it does), and the gamepad, polled once a frame (`update`).
 */
export class NavDevices {
  private readonly stick = new StickRepeat();
  private readonly extras = new PadExtras();
  private readonly actions: NavAction[] = [];
  private current: NavDevice = "keys";
  /** The keys that went down while the screen was live: only those repeat (a key held from play is not the screen's). */
  private readonly down = new Set<string>();
  /** The stick has been held over since before the screen came up: it is not the screen's until it is let back. */
  private stickStale = false;

  constructor(
    private readonly sink: NavSink,
    /** What it listens on (the window). */
    private readonly target: ListenTarget | null = typeof window === "undefined" ? null : window,
  ) {
    target?.addEventListener("keydown", this.onKey as EventListener, true);
    target?.addEventListener("keyup", this.onKeyUp as EventListener, true);
    target?.addEventListener("blur", this.onBlur);
    target?.addEventListener("pointermove", this.onPointerMove as EventListener, { passive: true });
    target?.addEventListener("pointerdown", this.onPointerDown, { passive: true });
  }

  /** The device last used. */
  get device(): NavDevice {
    return this.current;
  }

  /** Once a frame: what a gamepad gave since the last (its buttons through `input`, its stick and shoulders off the pad). */
  update(input: Pick<InputSource, "pressed">, dt: number): void {
    const actions = this.actions;
    actions.length = 0;
    if (!this.live()) {
      // (The shoulders' edges and the stick are still read: a button held, a stick pushed as the screen comes up is
      // not a press of it.)
      this.extras.poll(firstPad(), actions);
      const pushed = leftStick();
      this.stick.update(pushed.x, pushed.y, 0, actions);
      actions.length = 0;
      this.stickStale = !this.stick.resting;
      return;
    }
    padActions(input, actions);
    const stick = leftStick();
    const before = actions.length;
    this.stick.update(stick.x, stick.y, dt, actions);
    // (Pushed since before the screen came up: it acts once it has been let back, not by repeating.)
    if (this.stickStale) {
      actions.length = before;
      this.stickStale = !this.stick.resting;
    }
    this.extras.poll(firstPad(), actions);
    if (actions.length === 0) return;
    this.use("pad");
    for (const a of actions) if (this.sink.takes?.(a, "pad") !== false) this.sink.act(a);
  }

  /**
   * The screen came up by a key or a button, not by the pointer (Escape in a match, a gamepad's Start): that device is
   * the one in hand — the gamepad if one of its buttons is down now, else the keyboard — until the pointer moves.
   */
  wake(): void {
    this.use(firstPad()?.buttons.some((b) => b.pressed) ? "pad" : "keys");
  }

  dispose(): void {
    this.target?.removeEventListener("keydown", this.onKey as EventListener, true);
    this.target?.removeEventListener("keyup", this.onKeyUp as EventListener, true);
    this.target?.removeEventListener("blur", this.onBlur);
    this.target?.removeEventListener("pointermove", this.onPointerMove as EventListener);
    this.target?.removeEventListener("pointerdown", this.onPointerDown);
  }

  /** May the screen take input now: it is live, and no overlay holds the devices? */
  private live(): boolean {
    return navHolds === 0 && this.sink.live();
  }

  private use(device: NavDevice): void {
    if (device === this.current) return;
    this.current = device;
    this.sink.device(device);
  }

  /**
   * Would this key be the screen's now? No side effects: for whoever must stand back from such a key (the game's own
   * input: core/input.ts `claimKeys`).
   */
  claims(e: Pick<KeyboardEvent, "code" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey">): boolean {
    if (!this.live() || e.altKey || e.ctrlKey || e.metaKey) return false;
    const action = keyAction(e.code, e.shiftKey);
    return action !== null && this.sink.takes?.(action, "keys") !== false;
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.live()) {
      this.down.clear();
      return;
    }
    const action = this.claims(e) ? keyAction(e.code, e.shiftKey) : null;
    if (!action) return;
    // A key held since before the screen came up (running with W, then Escape) keeps repeating: it is the screen's
    // to swallow, never to act on — only a key that went down here moves anything.
    if (!e.repeat) this.down.add(e.code);
    else if (!this.down.has(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    // The screen's key: not the game's, nor the browser's (nor another listener's on the window itself: the game's
    // input listens there too, and a key sent to the window directly reaches both).
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat && !repeats(action)) return;
    this.use("keys");
    this.sink.act(action);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(e.code);
  };

  /** The window lost the keyboard: what was down is not known to be down any more. */
  private onBlur = (): void => this.down.clear();

  private onPointerMove = (e: PointerEvent): void => {
    if (navHolds === 0 && (e.movementX !== 0 || e.movementY !== 0)) this.use("pointer");
  };

  private onPointerDown = (): void => {
    if (navHolds === 0) this.use("pointer");
  };
}
