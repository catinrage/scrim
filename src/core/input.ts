/**
 * Keyboard, mouse and gamepad state (adapted from Sonic Sense).
 *
 * Actions are level-triggered (`isDown`) plus edge-triggered `pressed` /
 * `released`, which `endFrame()` clears. Wheel notches arrive as a press and a
 * release in the same frame. The mouse position is kept in canvas CSS pixels.
 *
 * What each key, button and notch does is a table (core/bindings.ts): the
 * defaults until the player's own bindings are set (`setBindings`: the
 * settings' `bind.<action>`, client/config).
 */
import { DEFAULT_TABLE, type BindingTable } from "./bindings";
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
  | "armGear"
  // appended (Strike: client/systems/strike/): the buy list, opened and shut, where a game has a shop
  | "buy"
  // appended (Strike's bomb): key 8, the bomb's own slot
  | "slot8"
  // appended (every item droppable; the owner's ask, 2026-10-07): 0 puts the hands away, and the drop-gear key takes
  // off and drops what is worn (tapped: the first piece; held with a worn slot's key: that one)
  | "holster"
  | "dropGear"
  // appended (spectating: client/systems/spectate.ts — CS's: while down, the left button the next player, the right
  // the one before, Space (CS's jump) follow ↔ free camera, Shift a free camera faster)
  | "spectateNext"
  | "spectatePrev"
  | "spectateMode"
  | "spectateFast"
  // appended (body armour: the blast vest, sim/armour/vest.ts): held, it arms the vest worn
  | "detonate"
  // appended (the team menu: ui/team-menu.ts — CS's M): a side, or spectate
  | "teamMenu"
  // appended (chat: ui/chat/ — CS's messagemode and messagemode2): a line to everyone, a line to the side
  | "chatAll"
  | "chatTeam"
  // appended (a vehicle's engine, sim/vehicles/switches.ts): at the wheel, the engine on and off
  | "engine"
  // appended (hands up: sim/hands-up.ts)
  | "handsUp"
  // appended (a game's brief, ui/mode-brief.ts): what the game in play is, how it is won, how to play it
  | "brief";

/**
 * Keyboard codes → actions, as the defaults have them (core/bindings.ts DEFAULT_BINDINGS and what is fixed). The mouse
 * gives fire / alt (buttons) and next / prev (wheel).
 */
export const KEY_BINDINGS: Readonly<Record<string, readonly Action[]>> = Object.fromEntries(DEFAULT_TABLE.keys);

/** Keys whose browser default (scrolling, focus change, help page) must never fire. */
const PREVENT_DEFAULT = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "F1", "Backquote", "AltLeft", "AltRight"]);
/** Keys a browser acts on by itself, kept from it once a player has bound one (a quick find, a page back, a menu). */
const PREVENT_WHEN_BOUND = new Set(["F2", "F3", "F4", "F6", "F7", "F8", "F9", "F10", "Backspace", "Slash", "Quote", "ControlLeft", "ControlRight"]);
/** Alt (Alt + left click pings): its key-up must not move the focus to the browser's menu either. */
const ALT_KEYS = new Set(["AltLeft", "AltRight"]);

/** Gamepad buttons (standard mapping) → actions, as the defaults have them. */
export const PAD_BINDINGS: readonly (readonly [number, Action])[] = DEFAULT_TABLE.pad;

/** The `buttons` bit of each mouse button, by its number (1 left, 2 right, 3 middle, 4 back, 5 forward). */
const MOUSE_BITS = [0, 1, 2, 4, 8, 16] as const;

const STICK_DEADZONE = 0.2;
const AIM_DEADZONE = 0.35;

/** What gameplay code reads from the input devices (implemented by Input; faked in tests). */
export interface InputSource {
  /** Additional game-specific bindings, after normal input ownership checks. */
  onPress?(fn: PressListener): () => void;
  /** A menu's keys stand back from the game (`Input.claimKeys`); absent on a source that hears no keys of its own (a test's). */
  claimKeys?(claim: (e: KeyboardEvent) => boolean): () => void;
  /** Take the devices from the game while an overlay has the keys (`Input.hold`: the chat box's line); absent on a test's source. */
  hold?(): () => void;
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

/**
 * A key, a mouse button or a notch of the wheel pressed for the game (core/bindings.ts tokens: the one it is, then any
 * it stands in for — Alt+Mouse1, then Mouse1 where Alt with it does nothing). True: it was taken (kept from the browser).
 */
export type PressListener = (tokens: readonly string[]) => boolean;

export class Input implements InputSource {
  /** Keys a menu takes before the game does (`claimKeys`). */
  private readonly keyClaims = new Set<(e: KeyboardEvent) => boolean>();
  /** Who hears a key, a button or a notch pressed for the game, by its tokens (`onPress`: the keys that run console lines). */
  private readonly pressHeard = new Set<PressListener>();
  /** The keys down whose press a listener took (their repeats are kept from the browser too). */
  private readonly listenedKeys = new Set<string>();
  private readonly down = new Set<Action>();
  private readonly pressedSet = new Set<Action>();
  private readonly releasedSet = new Set<Action>();
  private readonly keysDown = new Set<string>();
  /** Actions held by mouse buttons (fire, alt, ping). */
  private readonly mouseHeld = new Set<Action>();
  /** The mouse buttons that are down (the `buttons` mask last seen). */
  private mouseBits = 0;
  /**
   * Per button: it went down with Alt held and has something bound to that — Alt + left click pings, it does not
   * fire — until it comes up (team pings).
   */
  private readonly mouseAlt = [false, false, false, false, false, false];
  private readonly mouseWant = new Set<Action>();
  private padPrev = new Set<Action>();
  /** What each key, button and notch does (core/bindings.ts): the defaults until `setBindings`. */
  private table: BindingTable = DEFAULT_TABLE;

  mouseX = 0;
  mouseY = 0;
  mouseInside = false;
  mouseMoved = false;
  anyKeyPressed = false;
  /** When false, game actions are ignored (menus open). */
  enabled = true;
  /** How many overlays hold the devices (`hold`: the console): while one does, nothing is pressed for the game. */
  private holds = 0;

  /** The target's CSS size, measured only after it changes (no forced layout per frame). */
  private readonly size: ElementSize;

  constructor(private readonly target: HTMLElement) {
    this.size = new ElementSize(target);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    target.addEventListener("pointermove", this.onPointerMove);
    target.addEventListener("pointerdown", this.onPointerDown);
    const parent = target.parentElement;
    if (parent) {
      parent.addEventListener("pointermove", this.onMattePointerMove);
      parent.addEventListener("pointerdown", this.onMattePointerDown);
    }
    window.addEventListener("pointerup", this.onPointerUp);
    target.addEventListener("pointerleave", () => (this.mouseInside = false));
    target.addEventListener("contextmenu", (e) => e.preventDefault());
    // The middle button pings: never the browser's autoscroll.
    target.addEventListener("mousedown", (e) => {
      if (e.button === 1) e.preventDefault();
    });
    target.addEventListener("wheel", this.onWheel, { passive: false });
  }

  /**
   * The player's bindings (core/bindings.ts `compileBindings`): what the keys, the buttons and the wheel do from now
   * on. Whatever is held is let go first — a key that no longer means what it did must not stay down.
   */
  setBindings(table: BindingTable): void {
    if (table === this.table) return;
    this.letGo();
    this.table = table;
  }

  /** The table in use. */
  get bindings(): BindingTable {
    return this.table;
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
    const pad = this.holds > 0 ? null : this.gamepad();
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
    const pad = this.holds > 0 ? null : this.gamepad();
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

  /**
   * Take the devices from the game and from every screen that reads them here — the console is up, over whatever
   * the page shows: what is held comes up now, and until the hold is let go no key, button, wheel notch or gamepad
   * gives anything. Returns the way to let go (a second call of it does nothing).
   */
  hold(): () => void {
    this.holds++;
    this.letGo();
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.holds--;
    };
  }

  /** Is an overlay holding the devices (`hold`)? */
  get held(): boolean {
    return this.holds > 0;
  }

  /** Poll gamepad buttons once per frame (before reading input). */
  pollGamepad(): void {
    const pad = this.gamepad();
    if (!pad) return;
    const now = new Set<Action>();
    for (const [button, action] of this.table.pad) if (pad.buttons[button]?.pressed) now.add(action);
    // Held: nothing is pressed for the game — and a button still down as the hold is let go is no press until it has come up.
    if (this.holds === 0) {
      for (const a of now) if (!this.padPrev.has(a)) this.press(a);
      for (const a of this.padPrev) if (!now.has(a)) this.release(a);
    }
    this.padPrev = now;
  }

  private gamepad(): Gamepad | null {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return null;
    for (const pad of navigator.getGamepads()) if (pad && pad.connected) return pad;
    return null;
  }

  private keysHeldFor(action: Action): boolean {
    for (const code of this.keysDown) if (this.table.keys.get(code)?.includes(action)) return true;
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

  /**
   * A key `claim` answers true for is not the game's: its press is never read here, however the event reached the
   * page. (A menu hears its keys before the game does — ui/kit/nav.ts listens in the capture phase and stops the event
   * there — but a key sent to the window itself reaches the window's listeners in the order they were added, capture
   * or not: this is what keeps "a menu's key is never also the game's" true then too.) Returns the way to stop.
   */
  claimKeys(claim: (e: KeyboardEvent) => boolean): () => void {
    this.keyClaims.add(claim);
    return () => void this.keyClaims.delete(claim);
  }

  /**
   * Hear every key, mouse button and notch of the wheel pressed for the game — as the game's own actions are, never
   * while a menu claims the key, an overlay holds the devices or the game's input is off, and once a press (a key's
   * repeat is none) — by its tokens. Returns the way to stop.
   */
  onPress(fn: PressListener): () => void {
    this.pressHeard.add(fn);
    return () => void this.pressHeard.delete(fn);
  }

  /** `tokens` pressed: true when a listener took them. */
  private heard(tokens: readonly string[]): boolean {
    let taken = false;
    for (const fn of [...this.pressHeard]) taken = fn(tokens) || taken;
    return taken;
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    for (const claim of this.keyClaims) if (claim(e)) return;
    const actions = this.table.keys.get(e.code);
    if (this.holds > 0) return;
    if (PREVENT_DEFAULT.has(e.code) || (actions !== undefined && PREVENT_WHEN_BOUND.has(e.code))) e.preventDefault();
    if (!this.enabled) return;
    // (A key that runs a line is kept from the browser, its repeats too: Tab never moves the focus, F3 never finds.)
    if (this.pressHeard.size > 0 && (e.repeat ? this.listenedKeys.has(e.code) : this.heard([e.code]))) {
      this.listenedKeys.add(e.code);
      e.preventDefault();
    }
    if (e.repeat) return;
    this.keysDown.add(e.code);
    this.anyKeyPressed = true;
    if (actions) for (const action of actions) this.press(action);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    if (ALT_KEYS.has(e.code)) e.preventDefault();
    this.listenedKeys.delete(e.code);
    this.keysDown.delete(e.code);
    const actions = this.table.keys.get(e.code);
    // (Another key bound to the same action, or a mouse button, may still hold it.)
    if (actions) for (const action of actions) if (!this.keysHeldFor(action) && !this.mouseHeld.has(action)) this.release(action);
  };

  private onBlur = (): void => this.letGo();

  /** Everything held comes up: the window lost the keyboard, or the bindings changed under the keys. */
  private letGo(): void {
    for (const action of [...this.down]) this.release(action);
    this.keysDown.clear();
    this.listenedKeys.clear();
    this.mouseHeld.clear();
    this.mouseBits = 0;
    this.mouseAlt.fill(false);
    // (A gamepad's buttons are read afresh at the next poll.)
    this.padPrev = new Set();
  }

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

  /** In Fit 16:9 mode, flicking or clicking in the outer matte bars clamps cleanly to the 16:9 arena edge. */
  private onMattePointerMove = (e: PointerEvent): void => {
    if (e.target !== this.target.parentElement) return;
    if (!this.target.parentElement?.classList?.contains("viewport-fit")) return;
    const rect = this.target.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    this.mouseX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    this.mouseY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    this.mouseInside = true;
    this.mouseMoved = true;
    this.syncMouseButtons(e.buttons, e.altKey);
  };

  private onMattePointerDown = (e: PointerEvent): void => {
    this.onMattePointerMove(e);
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.syncMouseButtons(e.buttons, e.altKey);
  };

  /**
   * Mouse buttons from the `buttons` bitmask (1 left, 2 right, 4 middle, 8 back, 16 forward). Pointer events fire
   * pointerdown / pointerup only for the first button down and the last one up; chorded presses (hold right to scope,
   * click left to fire) arrive as pointermoves, so the mask is the only reliable source. What a button does is the
   * table's: by default the left fires, the right is the alternate, the middle pings — and so does the left when it
   * goes down with Alt held (Dota 2's), for as long as it stays down.
   */
  private syncMouseButtons(buttons: number, alt = false): void {
    const t = this.table;
    const want = this.mouseWant;
    want.clear();
    for (let b = 1; b < MOUSE_BITS.length; b++) {
      const bit = MOUSE_BITS[b]!;
      const down = (buttons & bit) !== 0;
      if (down && (this.mouseBits & bit) === 0) {
        this.mouseAlt[b] = alt && t.mouseAlt[b]!.length > 0;
        if (this.enabled && this.holds === 0 && this.pressHeard.size > 0) this.heard(alt ? [`Alt+Mouse${b}`, ...(this.mouseAlt[b] ? [] : [`Mouse${b}`])] : [`Mouse${b}`]);
      }
      if (!down) continue;
      for (const action of this.mouseAlt[b] ? t.mouseAlt[b]! : t.mouse[b]!) want.add(action);
    }
    this.mouseBits = buttons;
    // (A set may lose the member being visited: nothing is copied on a pointer's every move.)
    for (const action of this.mouseHeld) if (!want.has(action)) this.setMouseAction(action, false);
    for (const action of want) this.setMouseAction(action, true);
  }

  private setMouseAction(action: Action, down: boolean): void {
    if (down === this.mouseHeld.has(action)) return;
    if (down) {
      if (!this.enabled || this.holds > 0) return;
      this.mouseHeld.add(action);
      this.anyKeyPressed = true;
      this.press(action);
    } else {
      this.mouseHeld.delete(action);
      // (A key may hold the same action: it stays down until that comes up too.)
      if (!this.keysHeldFor(action)) this.release(action);
    }
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!this.enabled || this.holds > 0 || e.deltaY === 0) return;
    if (this.pressHeard.size > 0) this.heard([e.deltaY > 0 ? "WheelDown" : "WheelUp"]);
    for (const action of e.deltaY > 0 ? this.table.wheelDown : this.table.wheelUp) {
      this.press(action);
      this.release(action);
    }
  };
}
