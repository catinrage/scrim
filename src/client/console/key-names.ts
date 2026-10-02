/**
 * Keys by name, for the console (`bind f flashlight`, `bind.fire mouse1 pad7`):
 * what a player types for a key, a mouse button, a notch of the wheel or a
 * gamepad's button, as the token the bindings hold (core/bindings.ts) — the
 * token itself in any case ("keyf", "ShiftLeft"), a letter or a digit, the
 * word on the key ("space", "shift", "tab", "up"), or what a key cap prints
 * ("lmb", "rt").
 */
import { RESERVED, tokenKind, tokenLabel } from "../../core/bindings";

/** Every token a player may bind, in the order the console lists them. */
export const BINDABLE_TOKENS: readonly string[] = [
  ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((c) => `Key${c}`),
  ..."0123456789".split("").map((c) => `Digit${c}`),
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  ...["Space", "Tab", "Enter", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "CapsLock", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown"],
  ...["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
  ...["Minus", "Equal", "BracketLeft", "BracketRight", "Backslash", "Semicolon", "Quote", "Comma", "Period", "Slash"],
  ...["Mouse1", "Mouse2", "Mouse3", "Mouse4", "Mouse5", "Alt+Mouse1", "Alt+Mouse2", "WheelUp", "WheelDown"],
  ...Array.from({ length: 16 }, (_, i) => `Pad${i}`),
].filter((t) => tokenKind(t) !== null && !RESERVED.has(t));

/** Other words for a key: what is written on it. */
const WORDS: Readonly<Record<string, string>> = {
  shift: "ShiftLeft",
  ctrl: "ControlLeft",
  control: "ControlLeft",
  alt: "AltLeft",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  caps: "CapsLock",
  del: "Delete",
  ins: "Insert",
  pgup: "PageUp",
  pgdn: "PageDown",
  bksp: "Backspace",
  wheelup: "WheelUp",
  wheeldown: "WheelDown",
};

const BY_NAME = new Map<string, string>();
for (const token of BINDABLE_TOKENS) {
  // The cap's own print ("LMB", "RT", "D-pad ↑" …), then the token itself: the token's name wins where they clash.
  const label = tokenLabel(token).toLowerCase().replace(/\s+/g, "");
  if (!BY_NAME.has(label)) BY_NAME.set(label, token);
}
for (const token of BINDABLE_TOKENS) BY_NAME.set(token.toLowerCase(), token);
for (const [word, token] of Object.entries(WORDS)) BY_NAME.set(word, token);
for (const c of "abcdefghijklmnopqrstuvwxyz") BY_NAME.set(c, `Key${c.toUpperCase()}`);
for (const c of "0123456789") BY_NAME.set(c, `Digit${c}`);

/** Keys the list above leaves out that a keyboard may still have: the number pad's, a layout's own, the high function keys. */
const OTHER_KEYS = /^(?:Numpad[A-Za-z0-9]+|Intl[A-Za-z]+|F(?:1[3-9]|2[0-4]))$/;

/** The token `text` names (see the header), or null: no key a player may bind goes by that name. */
export function keyToken(text: string): string | null {
  const t = text.trim();
  const named = BY_NAME.get(t.toLowerCase());
  if (named) return named;
  return OTHER_KEYS.test(t) && tokenKind(t) !== null && !RESERVED.has(t) ? t : null;
}
