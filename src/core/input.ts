/**
 * Keyboard, mouse and gamepad state (adapted from Sonic Sense).
 *
 * Actions are level-triggered (`isDown`) plus edge-triggered `pressed` /
 * `released`, which `endFrame()` clears. Wheel notches arrive as a press and a
 * release in the same frame. The mouse position is kept in canvas CSS pixels.
 */
import { ElementSize } from "./element-size";
export type Action =
  | "up"
  | "down"
  | "left"
  | "right"
  | "fire"
  | "alt"
  | "reload"
  | "use"
  | "drop"
  | "walk"
  | "flashlight"
  | "slot1"
  | "slot2"
  | "slot3"
  | "slot4"
  | "next"
  | "prev"
  | "last"
  | "scoreboard"
  | "panel"
  // appended (Dust Valley): cycle the radar's zoom
  | "radar"
  | "pause"
  | "respawn"
  | "confirm"
  // Menu navigation from a gamepad (the keyboard uses the focused DOM controls).
  | "menuUp"
  | "menuDown"
  | "menuAccept"
  | "menuBack"
  | "menuLeft"
  | "menuRight"
  // appended (the crouch round): hold, or toggle (Settings), to crouch
  | "crouch"
  // appended (foundation P3b: the inventory by categories): keys 5–7, the heavy weapon, the deployables, the consumables
  | "slot5"
  | "slot6"
  | "slot7"
  // appended (foundation P3c): the gadget, the arm slot's action (the riot shield's bash)
  | "gadget"
  // appended (Phase 6: worn equipment): pull the gas mask on or off (the face slot), the goggles down or up (the eyes:
  // night vision or thermal)
  | "mask"
  | "nightVision"
  // appended (Phase 8: the vehicles): the driver's horn
  | "horn"
  // appended (team pings, client/pinging.ts): a ping where the pointer is (the middle button, Alt + left click, the
  // d-pad's left; held, the ping wheel), and the ping wheel at once (Z, held)
  | "ping"
  | "pingWheel"
  // appended (Arcana: equipment worn on the arm that is used, not switched — an hourglass): the arm slot's key
  | "armGear";

/** Keyboard codes → actions. The mouse gives fire / alt (buttons) and next / prev (wheel). */
export const KEY_BINDINGS: Readonly<Record<string, readonly Action[]>> = {
  KeyW: ["up"],
  ArrowUp: ["up"],
  KeyS: ["down"],
  ArrowDown: ["down"],
  KeyA: ["left"],
  ArrowLeft: ["left"],
  KeyD: ["right"],
  ArrowRight: ["right"],
  ShiftLeft: ["walk"],
  ShiftRight: ["walk"],
  KeyR: ["reload"],
  KeyE: ["use"],
  KeyG: ["drop"],
  KeyF: ["flashlight"],
  KeyQ: ["last"],
  Digit1: ["slot1"],
  Digit2: ["slot2"],
  Digit3: ["slot3"],
  Digit4: ["slot4"],
  Digit5: ["slot5"],
  Digit6: ["slot6"],
  Digit7: ["slot7"],
  Tab: ["scoreboard"],
  KeyM: ["radar"],
  F1: ["panel"],
  Backquote: ["panel"],
  Escape: ["pause"],
  Space: ["respawn", "confirm"],
  Enter: ["confirm"],
  // Crouch on C, not Ctrl: Ctrl+W closes the browser tab, and a page cannot stop it.
  KeyC: ["crouch"],
  // The gadget (foundation P3c): the arm slot's action.
  KeyV: ["gadget"],
  // Worn equipment (Phase 6): the gas mask on the face slot, the goggles on the eyes (night vision or thermal).
  KeyX: ["mask"],
  KeyN: ["nightVision"],
  // The driver's horn (Phase 8). Space, the respawn key, is its handbrake.
  KeyH: ["horn"],
  // The ping wheel (team pings): held, it opens at the pointer; let go over a ping to send it.
  KeyZ: ["pingWheel"],
  // What is worn on the arm (the third worn slot): used, or switched.
  KeyT: ["armGear"],
};

/** Keys whose browser default (scrolling, focus change, help page) must never fire. */
const PREVENT_DEFAULT = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "F1", "Backquote", "AltLeft", "AltRight"]);
/** Alt (Alt + left click pings): its key-up must not move the focus to the browser's menu either. */
const ALT_KEYS = new Set(["AltLeft", "AltRight"]);

/** Gamepad buttons (standard mapping) → actions. */
export const PAD_BINDINGS: readonly (readonly [number, Action])[] = [
  [7, "fire"], // RT
  [6, "alt"], // LT
  [2, "reload"], // X
  [1, "use"], // B
  [0, "respawn"], // A
  [0, "confirm"],
  [3, "last"], // Y
  [5, "next"], // RB
  [4, "slot4"], // LB: grenades
  [10, "walk"], // L3
  [12, "flashlight"], // d-pad up
  [13, "drop"], // d-pad down
  [8, "scoreboard"], // back
  [9, "pause"], // start
  [12, "menuUp"], // d-pad up / down move through a menu
  [13, "menuDown"],
  [0, "menuAccept"], // A presses the focused control
  [1, "menuBack"], // B backs out
  [14, "menuLeft"], // d-pad left / right move a slider or a choice
  [15, "menuRight"],
  [11, "crouch"], // R3: click the aiming stick
  [15, "gadget"], // d-pad right (it moves a slider in a menu, as up and down do both)
  [14, "ping"], // d-pad left: a ping where the aim is (it moves a slider in a menu)
];

const STICK_DEADZONE = 0.2;
const AIM_DEADZONE = 0.35;

/** What gameplay code reads from the input devices (implemented by Input; faked in tests). */
export interface InputSource {
  isDown(action: Action): boolean;
  pressed(action: Action): boolean;
  released(action: Action): boolean;
  /** Movement vector from keys / left stick, length <= 1 (x right, y down). */
  moveVector(): { x: number; y: number };
  /** Right-stick aim direction, or null when the stick rests. */
  aimStick(): { x: number; y: number } | null;
  /** Mouse position in canvas CSS pixels. */
  readonly mouseX: number;
  readonly mouseY: number;
  readonly mouseInside: boolean;
  /** Canvas size in CSS pixels (to normalise the mouse position). */
  readonly viewWidth: number;
  readonly viewHeight: number;
}

export class Input implements InputSource {
  private readonly down = new Set<Action>();
  private readonly pressedSet = new Set<Action>();
  private readonly releasedSet = new Set<Action>();
  private readonly keysDown = new Set<string>();
  /** Actions held by mouse buttons (fire, alt, ping). */
  private readonly mouseHeld = new Set<Action>();
  /** The left button is down, and went down with Alt held: a ping, not a shot, until it comes up (team pings). */
  private leftDown = false;
  private leftPings = false;
  private padPrev = new Set<Action>();

  mouseX = 0;
  mouseY = 0;
  mouseInside = false;
  mouseMoved = false;
  anyKeyPressed = false;
  /** When false, game actions are ignored (menus open). */
  enabled = true;

  /** The target's CSS size, measured only after it changes (no forced layout per frame). */
  private readonly size: ElementSize;

  constructor(private readonly target: HTMLElement) {
    this.size = new ElementSize(target);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    target.addEventListener("pointermove", this.onPointerMove);
    target.addEventListener("pointerdown", this.onPointerDown);
    window.addEventListener("pointerup", this.onPointerUp);
    target.addEventListener("pointerleave", () => (this.mouseInside = false));
    target.addEventListener("contextmenu", (e) => e.preventDefault());
    // The middle button pings: never the browser's autoscroll.
    target.addEventListener("mousedown", (e) => {
      if (e.button === 1) e.preventDefault();
    });
    target.addEventListener("wheel", this.onWheel, { passive: false });
  }

  get viewWidth(): number {
    return this.size.width;
  }

  get viewHeight(): number {
    return this.size.height;
  }

  isDown(action: Action): boolean {
    return this.down.has(action);
  }

  pressed(action: Action): boolean {
    return this.pressedSet.has(action);
  }

  released(action: Action): boolean {
    return this.releasedSet.has(action);
  }

  moveVector(): { x: number; y: number } {
    let x = (this.isDown("right") ? 1 : 0) - (this.isDown("left") ? 1 : 0);
    let y = (this.isDown("down") ? 1 : 0) - (this.isDown("up") ? 1 : 0);
    const pad = this.gamepad();
    if (pad) {
      const ax = pad.axes[0] ?? 0;
      const ay = pad.axes[1] ?? 0;
      if (Math.hypot(ax, ay) > STICK_DEADZONE) {
        x = ax;
        y = ay;
      }
    }
    const len = Math.hypot(x, y);
    return len > 1 ? { x: x / len, y: y / len } : { x, y };
  }

  aimStick(): { x: number; y: number } | null {
    const pad = this.gamepad();
    if (!pad) return null;
    const x = pad.axes[2] ?? 0;
    const y = pad.axes[3] ?? 0;
    const len = Math.hypot(x, y);
    return len > AIM_DEADZONE ? { x: x / len, y: y / len } : null;
  }

  /** Clear edge-triggered state; call once at the end of every rendered frame. */
  endFrame(): void {
    this.pressedSet.clear();
    this.releasedSet.clear();
    this.anyKeyPressed = false;
    this.mouseMoved = false;
  }

  /** Poll gamepad buttons once per frame (before reading input). */
  pollGamepad(): void {
    const pad = this.gamepad();
    if (!pad) return;
    const now = new Set<Action>();
    for (const [button, action] of PAD_BINDINGS) if (pad.buttons[button]?.pressed) now.add(action);
    for (const a of now) if (!this.padPrev.has(a)) this.press(a);
    for (const a of this.padPrev) if (!now.has(a)) this.release(a);
    this.padPrev = now;
  }

  private gamepad(): Gamepad | null {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return null;
    for (const pad of navigator.getGamepads()) if (pad && pad.connected) return pad;
    return null;
  }

  private keysHeldFor(action: Action): boolean {
    for (const code of this.keysDown) if (KEY_BINDINGS[code]?.includes(action)) return true;
    return false;
  }

  private press(action: Action): void {
    if (!this.down.has(action)) this.pressedSet.add(action);
    this.down.add(action);
  }

  private release(action: Action): void {
    if (this.down.has(action)) this.releasedSet.add(action);
    this.down.delete(action);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (PREVENT_DEFAULT.has(e.code)) e.preventDefault();
    if (!this.enabled || e.repeat) return;
    this.keysDown.add(e.code);
    this.anyKeyPressed = true;
    for (const action of KEY_BINDINGS[e.code] ?? []) this.press(action);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (ALT_KEYS.has(e.code)) e.preventDefault();
    this.keysDown.delete(e.code);
    for (const action of KEY_BINDINGS[e.code] ?? []) if (!this.keysHeldFor(action)) this.release(action);
  };

  private onBlur = (): void => {
    for (const action of [...this.down]) this.release(action);
    this.keysDown.clear();
    this.mouseHeld.clear();
    this.leftDown = false;
  };

  private onPointerMove = (e: PointerEvent): void => {
    const rect = this.target.getBoundingClientRect();
    this.mouseX = e.clientX - rect.left;
    this.mouseY = e.clientY - rect.top;
    this.mouseInside = true;
    this.mouseMoved = true;
    // A second button pressed or released while another is held arrives only as a pointermove.
    this.syncMouseButtons(e.buttons, e.altKey);
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.onPointerMove(e);
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.syncMouseButtons(e.buttons, e.altKey);
  };

  /**
   * Mouse buttons from the `buttons` bitmask (1 left, 2 right, 4 middle). Pointer events
   * fire pointerdown / pointerup only for the first button down and the last
   * one up; chorded presses (hold right to scope, click left to fire) arrive
   * as pointermoves, so the mask is the only reliable source. The middle button
   * pings, and so does the left one when it goes down with Alt held (Dota 2's).
   */
  private syncMouseButtons(buttons: number, alt = false): void {
    const left = (buttons & 1) !== 0;
    if (left && !this.leftDown) this.leftPings = alt;
    this.leftDown = left;
    this.setMouseAction("fire", left && !this.leftPings);
    this.setMouseAction("alt", (buttons & 2) !== 0);
    this.setMouseAction("ping", (buttons & 4) !== 0 || (left && this.leftPings));
  }

  private setMouseAction(action: Action, down: boolean): void {
    if (down === this.mouseHeld.has(action)) return;
    if (down) {
      if (!this.enabled) return;
      this.mouseHeld.add(action);
      this.anyKeyPressed = true;
      this.press(action);
    } else {
      this.mouseHeld.delete(action);
      this.release(action);
    }
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!this.enabled || e.deltaY === 0) return;
    const action: Action = e.deltaY > 0 ? "next" : "prev";
    this.press(action);
    this.release(action);
  };
}
