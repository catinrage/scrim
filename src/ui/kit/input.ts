/**
 * The UI kit's text line (fields.css `.k-input`): something to type on a
 * rule — a server's address, a name — its label in small print before it and
 * the text in the display face, as the option row's value is. The rule under
 * it turns gold as it takes the focus, and the caret is gold.
 *
 * Like every control of the kit it shows what it is told (`render`) and
 * reports: the pointer over it, the text as it is typed, and the few keys
 * that are a screen's and not the text's — up, down (Tab too), Enter and
 * Escape — as the kit's actions. Every other key is the text's own, and none
 * goes on to the page behind: while the line has the keyboard (`typing`), a
 * screen's own keys (ui/kit/nav.ts) and the game's stand back.
 */
import { el } from "../dom";
import { setFocusMark } from "./button";
import type { NavAction } from "./nav";

export interface InputView {
  readonly label: string;
  /** What is typed. */
  readonly text: string;
  /** Shown while nothing is typed: what goes here ("host:port"). */
  readonly hint: string;
}

export interface InputHandlers {
  /** The pointer moved over it, or it took the keyboard (a click into it). */
  point(): void;
  /** The text, as it stands after a key, a paste or a cut. */
  change(text: string): void;
  /** A key that is the screen's: move up or down from the line, accept it, or go back. */
  key(action: NavAction): void;
}

/** A key that is the screen's while a line is typed in (a KeyboardEvent's `code`; `shift`: held), or null: the text's. */
export function inputKey(code: string, shift = false): NavAction | null {
  if (code === "Enter" || code === "NumpadEnter") return "accept";
  if (code === "Escape") return "back";
  if (code === "ArrowUp" || (code === "Tab" && shift)) return "up";
  if (code === "ArrowDown" || code === "Tab") return "down";
  return null;
}

export class KitInput {
  readonly root: HTMLElement;
  private readonly label: HTMLElement;
  private readonly input: HTMLInputElement;

  constructor(
    handlers: InputHandlers,
    /** The most characters taken. */
    max = 200,
  ) {
    this.root = el("label", "k-input");
    this.label = el("span", "k-input-label k-label");
    const input = (this.input = el("input", "k-input-text"));
    input.type = "text";
    input.maxLength = max;
    input.spellcheck = false;
    input.autocomplete = "off";
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("autocorrect", "off");
    this.root.append(this.label, input);
    this.root.addEventListener("pointermove", () => handlers.point());
    input.addEventListener("focus", () => handlers.point());
    input.addEventListener("input", () => handlers.change(input.value));
    input.addEventListener("keydown", (e) => {
      // The line's key, whatever it is: nothing behind the screen hears it.
      e.stopPropagation();
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const action = inputKey(e.code, e.shiftKey);
      if (!action) return;
      e.preventDefault();
      if (!e.repeat || action === "up" || action === "down") handlers.key(action);
    });
    input.addEventListener("keyup", (e) => e.stopPropagation());
  }

  /** Print the line (the text is written only where it differs: the caret stays where the player has it). */
  render(view: InputView): void {
    if (this.label.textContent !== view.label) this.label.textContent = view.label;
    if (this.input.value !== view.text) this.input.value = view.text;
    if (this.input.placeholder !== view.hint) this.input.placeholder = view.hint;
    this.input.setAttribute("aria-label", view.label);
  }

  /** Light it as the control in focus; `grab`: it takes the keyboard too (the caret at the text's end), else it lets go of it. */
  setFocus(on: boolean, grab: boolean): void {
    setFocusMark(this.root, on);
    const has = typeof document !== "undefined" && document.activeElement === this.input;
    if (on && grab && !has) {
      this.input.focus({ preventScroll: true });
      const end = this.input.value.length;
      this.input.setSelectionRange?.(end, end);
    } else if (!on && has) this.input.blur();
  }

  /** Does it have the keyboard (what is typed goes into it)? */
  get typing(): boolean {
    return typeof document !== "undefined" && document.activeElement === this.input;
  }

  /** What is typed is a secret (a server's password): shown as dots, never offered by the browser again. Returns itself. */
  conceal(): this {
    this.input.type = "password";
    this.input.autocomplete = "new-password";
    return this;
  }
}
