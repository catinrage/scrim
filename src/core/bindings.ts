/**
 * What the input devices' keys, buttons and wheel do (core/input.ts reads a
 * compiled table of it): each action a player may bind holds up to three
 * **tokens** — two of the keyboard, the mouse or the wheel, one of a gamepad —
 * written as a string, so a binding is one plain value a setting can hold
 * (client/config: `bind.<action>`), a console can print and storage can
 * keep:
 *
 *   KeyW  ShiftLeft  Digit4  F1     a key, by its KeyboardEvent code
 *   Mouse1 … Mouse5                 left, right, middle, back, forward
 *   Alt+Mouse1                      a mouse button pressed with Alt held
 *   WheelUp  WheelDown              a notch of the wheel
 *   Pad0 … Pad16                    a gamepad's button (the standard mapping)
 *
 * Pure: the defaults, a token's kind and its print, the edits a settings page
 * makes (a slot rebound, cleared, a conflict found and resolved), and the
 * table the devices are read by. What a menu needs of a gamepad and the keys
 * that always pause and confirm are fixed (`FIXED`): no binding takes them.
 */
import type { Action } from "./input";

/** The actions a player may bind, in the order the settings page lists them. */
export const BINDABLE = [
  "up",
  "down",
  "left",
  "right",
  "walk",
  "crouch",
  "fire",
  "alt",
  "reload",
  "last",
  "next",
  "prev",
  "slot1",
  "slot2",
  "slot3",
  "slot4",
  "slot5",
  "slot6",
  "slot7",
  "slot8",
  "holster",
  "use",
  "drop",
  "dropGear",
  "flashlight",
  "gadget",
  "mask",
  "nightVision",
  "armGear",
  "detonate",
  "buy",
  "ping",
  "pingWheel",
  "scoreboard",
  "radar",
  "horn",
  "respawn",
  "panel",
  // appended (spectating): keys of their own while the player is down, so they may be the same as play's (`CONTEXT`)
  "spectateNext",
  "spectatePrev",
  "spectateMode",
  "spectateFast",
  // appended (the team menu: ui/team-menu.ts)
  "teamMenu",
  // appended (chat: ui/chat/)
  "chatAll",
  "chatTeam",
  // appended (a vehicle's engine: sim/vehicles/switches.ts)
  "engine",
  // appended (hands up: sim/hands-up.ts)
  "handsUp",
  // appended (a game's brief: ui/mode-brief.ts)
  "brief",
] as const satisfies readonly Action[];

export type BindableAction = (typeof BINDABLE)[number];

const BINDABLE_SET: ReadonlySet<string> = new Set(BINDABLE);

/** Is `name` an action a player may bind? */
export const isBindable = (name: string): name is BindableAction => BINDABLE_SET.has(name);

/** An action's tokens, as one string: "KeyW ArrowUp", "Mouse1 Pad7", "" (nothing bound). */
export type BindingText = string;

/** Every bindable action's tokens. */
export type Bindings = Readonly<Record<BindableAction, BindingText>>;

/** What each action is bound to until the player says otherwise. */
export const DEFAULT_BINDINGS: Bindings = {
  up: "KeyW ArrowUp",
  down: "KeyS ArrowDown",
  left: "KeyA ArrowLeft",
  right: "KeyD ArrowRight",
  walk: "ShiftLeft ShiftRight Pad10",
  // Crouch on C, not Ctrl: Ctrl+W closes a browser's tab, and a page cannot stop it.
  crouch: "KeyC Pad11",
  fire: "Mouse1 Pad7",
  alt: "Mouse2 Pad6",
  reload: "KeyR Pad2",
  last: "KeyQ Pad3",
  next: "WheelDown Pad5",
  prev: "WheelUp",
  slot1: "Digit1",
  slot2: "Digit2",
  slot3: "Digit3",
  slot4: "Digit4 Pad4",
  slot5: "Digit5",
  slot6: "Digit6",
  slot7: "Digit7",
  slot8: "Digit8",
  holster: "Digit0",
  use: "KeyE Pad1",
  drop: "KeyG Pad13",
  // (Tapped, the first piece worn; held with X, N or T, that slot's.)
  dropGear: "KeyK",
  flashlight: "KeyF Pad12",
  gadget: "KeyV Pad15",
  mask: "KeyX",
  nightVision: "KeyN",
  armGear: "KeyT",
  // (Held 0.6 s: a key of its own, in reach of the left hand's but none of theirs — what it does cannot be taken back.)
  detonate: "KeyY",
  // (A gamepad's buttons are all taken: the buy list's own are the menu's.)
  buy: "KeyB",
  // The middle button, or the left one pressed with Alt held (Dota 2's); the d-pad's left on a gamepad.
  ping: "Mouse3 Alt+Mouse1 Pad14",
  pingWheel: "KeyZ",
  scoreboard: "Tab Pad8",
  // (M is the team menu's, as CS has it: the radar's zoom takes the P it left.)
  radar: "KeyP",
  horn: "KeyH",
  respawn: "Space Pad0",
  // (The backquote is the console's: ui/console.)
  panel: "F1",
  // Down, as CS has them: the fire buttons go to the next player and the one before, Space (its jump) to the free
  // camera and back, Shift moves that camera faster; the gamepad's triggers and Y.
  spectateNext: "Mouse1 Pad7",
  spectatePrev: "Mouse2 Pad6",
  spectateMode: "Space Pad3",
  spectateFast: "ShiftLeft ShiftRight Pad10",
  // CS's team menu, on its M: to pick a side (or to spectate). A gamepad's buttons are all taken: the pause menu's Team
  // is its way there.
  teamMenu: "KeyM",
  // Chat as CS has it: U to the side (its messagemode2). CS's Y to everyone is the vest's here: I, beside U.
  chatAll: "KeyI",
  chatTeam: "KeyU",
  // A driver's engine: O, on and off (CS has nothing on it; F at the wheel is the lights').
  engine: "KeyO",
  // Hands up: J, beside the horn's H (which a driver needs at any moment).
  handsUp: "KeyJ",
  // A game's brief, again: F2, beside the sandbox panel's F1.
  brief: "F2",
};

/**
 * The actions that are heard in a context of their own (spectating: only while the player is down), and so share keys
 * with play's without a clash (`conflictsOf`). Absent: play's.
 */
export const CONTEXT: Readonly<Partial<Record<BindableAction, string>>> = { spectateNext: "spectate", spectatePrev: "spectate", spectateMode: "spectate", spectateFast: "spectate" };

/** The context action `a` is heard in (`CONTEXT`). */
const contextOf = (a: BindableAction): string => CONTEXT[a] ?? "play";

/** What no binding changes: the keys that pause and confirm, and what a menu reads of a gamepad. */
export const FIXED: Readonly<Record<string, readonly Action[]>> = {
  Escape: ["pause"],
  Enter: ["confirm"],
  Space: ["confirm"],
  Pad9: ["pause"],
  Pad0: ["confirm", "menuAccept"],
  Pad1: ["menuBack"],
  Pad12: ["menuUp"],
  Pad13: ["menuDown"],
  Pad14: ["menuLeft"],
  Pad15: ["menuRight"],
};

/** Keys a player cannot bind: Escape pauses and backs out everywhere, the backquote opens the console over anything, the others are the app's and the system's. */
export const RESERVED: ReadonlySet<string> = new Set(["Escape", "Backquote", "F5", "F11", "F12", "MetaLeft", "MetaRight", "OSLeft", "OSRight", "ContextMenu", "Pad9", "Pad16", "Unidentified", ""]);

export type TokenKind = "key" | "mouse" | "wheel" | "pad";

/** The two classes of slot: the keyboard, the mouse and the wheel share two; a gamepad has one. */
export type SlotClass = "keys" | "pad";

/** Slots of an action, in order: two keys, one gamepad button. */
export const SLOTS: readonly SlotClass[] = ["keys", "keys", "pad"];

const MOUSE = /^(Alt\+)?Mouse([1-5])$/;
const PAD = /^Pad(\d|1[0-6])$/;
const KEY = /^(?!Mouse|Pad|Wheel)[A-Z][A-Za-z0-9]*$/;

/** What kind of token `token` is; null: not one. */
export function tokenKind(token: string): TokenKind | null {
  if (MOUSE.test(token)) return "mouse";
  if (token === "WheelUp" || token === "WheelDown") return "wheel";
  if (PAD.test(token)) return "pad";
  return KEY.test(token) ? "key" : null;
}

export const slotClass = (token: string): SlotClass => (tokenKind(token) === "pad" ? "pad" : "keys");

/** A gamepad button's number (Pad7 → 7), or −1. */
export const padButton = (token: string): number => (PAD.test(token) ? Number(token.slice(3)) : -1);

/** A mouse token's button (1 left … 5 forward) and whether it wants Alt held; null: not a mouse token. */
export function mouseButton(token: string): { readonly button: number; readonly alt: boolean } | null {
  const m = MOUSE.exec(token);
  return m ? { button: Number(m[2]), alt: m[1] !== undefined } : null;
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  ShiftLeft: "Shift",
  ShiftRight: "R Shift",
  ControlLeft: "Ctrl",
  ControlRight: "R Ctrl",
  AltLeft: "Alt",
  AltRight: "R Alt",
  Backquote: "`",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  CapsLock: "Caps",
  Backspace: "Bksp",
  Delete: "Del",
  Insert: "Ins",
  PageUp: "PgUp",
  PageDown: "PgDn",
  NumpadEnter: "Num Enter",
  NumpadAdd: "Num +",
  NumpadSubtract: "Num -",
  NumpadMultiply: "Num *",
  NumpadDivide: "Num /",
  NumpadDecimal: "Num .",
};
const MOUSE_NAMES = ["", "LMB", "RMB", "MMB", "Mouse 4", "Mouse 5"] as const;
const PAD_NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "Back", "Start", "L3", "R3", "D-pad ↑", "D-pad ↓", "D-pad ←", "D-pad →", "Home"] as const;

/** A token as a key cap prints it: "W", "Shift", "LMB", "Alt+LMB", "Wheel ↑", "RT". */
export function tokenLabel(token: string): string {
  const mouse = mouseButton(token);
  if (mouse) return `${mouse.alt ? "Alt+" : ""}${MOUSE_NAMES[mouse.button]}`;
  if (token === "WheelUp") return "Wheel ↑";
  if (token === "WheelDown") return "Wheel ↓";
  const pad = padButton(token);
  if (pad >= 0) return PAD_NAMES[pad]!;
  const named = KEY_NAMES[token];
  if (named !== undefined) return named;
  if (/^Key[A-Z]$/.test(token)) return token.slice(3);
  if (/^Digit\d$/.test(token)) return token.slice(5);
  if (/^Numpad\d$/.test(token)) return `Num ${token.slice(6)}`;
  return token;
}

/** The tokens of a binding's text, in order: only what is a token, each once. */
export function tokensOf(text: BindingText): string[] {
  const out: string[] = [];
  for (const t of text.split(/\s+/)) if (t !== "" && tokenKind(t) !== null && !out.includes(t)) out.push(t);
  return out;
}

/** A binding's three slots (SLOTS): its first two tokens of the keyboard's class, its first of a gamepad; "" where it has none. */
export function slotsOf(text: BindingText): [string, string, string] {
  const tokens = tokensOf(text);
  const keys = tokens.filter((t) => slotClass(t) === "keys");
  const pad = tokens.find((t) => slotClass(t) === "pad");
  return [keys[0] ?? "", keys[1] ?? "", pad ?? ""];
}

/** A binding's text from its slots: the keys closed up to the left, the gamepad's last. */
export const textOf = (slots: readonly string[]): BindingText => [slots[0], slots[1], slots[2]].filter((t) => t !== undefined && t !== "").join(" ");

/** A binding's text as it is kept: what `slotsOf` reads of it, and nothing else (a third key, a reserved one, a word that is no token). */
export const cleanBinding = (text: BindingText): BindingText => textOf(slotsOf(tokensOf(text).filter((t) => !RESERVED.has(t)).join(" ")));

/** May a player bind `token` into slot `slot` (0, 1: a key, a mouse button, the wheel; 2: a gamepad button)? */
export function fitsSlot(token: string, slot: number): boolean {
  return tokenKind(token) !== null && !RESERVED.has(token) && SLOTS[slot] === slotClass(token);
}

/** `bindings` with `action`'s slot `slot` set to `token` ("" clears it). The same object when nothing changes. */
export function withSlot(bindings: Bindings, action: BindableAction, slot: number, token: string): Bindings {
  const slots = slotsOf(bindings[action]);
  if (slot < 0 || slot >= SLOTS.length || (token !== "" && !fitsSlot(token, slot))) return bindings;
  // The same key in the action's other slot moves here: an action never holds one twice.
  for (let i = 0; i < slots.length; i++) if (i !== slot && token !== "" && slots[i] === token) slots[i] = "";
  slots[slot] = token;
  const text = textOf(slots);
  return text === bindings[action] ? bindings : { ...bindings, [action]: text };
}

/** The other actions of its context (`CONTEXT`) `token` is bound to: what binding it to `action` would clash with. */
export function conflictsOf(bindings: Bindings, action: BindableAction, token: string): BindableAction[] {
  if (token === "") return [];
  const context = contextOf(action);
  return BINDABLE.filter((a) => a !== action && contextOf(a) === context && tokensOf(bindings[a]).includes(token));
}

/** `bindings` with `token` taken from every action but `action` (a conflict resolved for `action`). */
export function withoutToken(bindings: Bindings, action: BindableAction, token: string): Bindings {
  let out = bindings;
  for (const other of conflictsOf(bindings, action, token)) {
    out = { ...out, [other]: textOf(slotsOf(out[other]).map((t) => (t === token ? "" : t))) };
  }
  return out;
}

/** The first token an action is bound to of a class ("" when it has none): what a hint prints for it. */
export function firstToken(bindings: Bindings, action: BindableAction, cls: SlotClass = "keys"): string {
  const slots = slotsOf(bindings[action]);
  return cls === "pad" ? slots[2] : slots[0] || slots[1];
}

/** The devices' keys, buttons and wheel, by what they do: what core/input.ts reads. */
export interface BindingTable {
  /** A key's actions, by its code. */
  readonly keys: ReadonlyMap<string, readonly Action[]>;
  /** A mouse button's actions (index 1..5), pressed plainly and pressed with Alt held (empty: as plainly). */
  readonly mouse: readonly (readonly Action[])[];
  readonly mouseAlt: readonly (readonly Action[])[];
  /** A notch of the wheel: away from the player, toward it. */
  readonly wheelUp: readonly Action[];
  readonly wheelDown: readonly Action[];
  /** A gamepad's buttons and what each does, a pair per action. */
  readonly pad: readonly (readonly [number, Action])[];
}

/** The table for `bindings`: every bound token and every fixed one. */
export function compileBindings(bindings: Bindings = DEFAULT_BINDINGS): BindingTable {
  const keys = new Map<string, Action[]>();
  const mouse: Action[][] = [[], [], [], [], [], []];
  const mouseAlt: Action[][] = [[], [], [], [], [], []];
  const wheelUp: Action[] = [];
  const wheelDown: Action[] = [];
  const pad: [number, Action][] = [];
  const put = (token: string, action: Action): void => {
    const m = mouseButton(token);
    if (m) {
      const list = (m.alt ? mouseAlt : mouse)[m.button]!;
      if (!list.includes(action)) list.push(action);
    } else if (token === "WheelUp" || token === "WheelDown") {
      const list = token === "WheelUp" ? wheelUp : wheelDown;
      if (!list.includes(action)) list.push(action);
    } else if (padButton(token) >= 0) {
      if (!pad.some(([b, a]) => b === padButton(token) && a === action)) pad.push([padButton(token), action]);
    } else {
      const list = keys.get(token);
      if (!list) keys.set(token, [action]);
      else if (!list.includes(action)) list.push(action);
    }
  };
  for (const action of BINDABLE) for (const token of tokensOf(bindings[action] ?? "")) if (!RESERVED.has(token)) put(token, action);
  for (const [token, actions] of Object.entries(FIXED)) for (const action of actions) put(token, action);
  return { keys, mouse, mouseAlt, wheelUp, wheelDown, pad };
}

/** The table of the defaults: what the devices do before any setting is read. */
export const DEFAULT_TABLE: BindingTable = compileBindings();
