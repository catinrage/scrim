/**
 * The UI kit's buttons (controls.css): the large entry of a list, the slab (a
 * screen's one filled control), the small text button, and a key cap. Each is
 * a real `<button>`; its looks and states are the stylesheet's. Text goes in
 * through textContent.
 */
import { el } from "../dom";

/** A large entry of a list (`KitList`): its number in small print and its label in the display face. */
export function entryButton(index: string, label: string, mark?: string): HTMLButtonElement {
  const b = el("button", "k-entry");
  b.type = "button";
  b.tabIndex = -1;
  b.append(el("span", "k-entry-index", index), el("span", "k-entry-label", label));
  if (mark) b.append(el("span", "k-entry-mark", mark));
  return b;
}

/** A slab: the one filled control of a screen ("Start"). */
export function slabButton(label: string): HTMLButtonElement {
  const b = el("button", "k-slab", label);
  b.type = "button";
  b.tabIndex = -1;
  return b;
}

/** A small control in print ("Main", with the kit's chevron before it). */
export function textButton(label: string): HTMLButtonElement {
  const b = el("button", "k-text", label);
  b.type = "button";
  b.tabIndex = -1;
  return b;
}

/** The arrow keys, drawn (a text face may not have the glyphs). */
const ARROWS: ReadonlySet<string> = new Set(["up", "down", "left", "right"]);

/** A key cap: "Enter", "Esc", "A" — or an arrow key, named `up`, `down`, `left` or `right`. */
export function keyCap(label: string): HTMLElement {
  if (!ARROWS.has(label)) return el("span", "k-key", label);
  const cap = el("span", "k-key k-key--arrow");
  cap.dataset.arrow = label;
  return cap;
}

/** A hint: key caps and what they do ("↑ ↓ Select"). */
export function keyHint(keys: readonly string[], what: string): HTMLElement {
  const hint = el("span", "k-hint");
  hint.append(...keys.map(keyCap), el("span", "k-label", what));
  return hint;
}

/** Light `node` as the control in focus, or not (the kit's `is-focus`: one control at a time, whatever the device). */
export function setFocusMark(node: HTMLElement, on: boolean): void {
  if (node.classList.contains("is-focus") !== on) node.classList.toggle("is-focus", on);
}
