/**
 * The UI kit's switch (fields.css `.k-toggle`): a small frame with a knob
 * that slides across it — off at the left, on at the right, in gold. It shows
 * what it is told and reports the pointer: over it, a click.
 */
import { el } from "../dom";
import { setFocusMark } from "./button";

export interface ToggleView {
  readonly on: boolean;
  /** What it switches, for a reader. */
  readonly label: string;
  readonly disabled?: boolean;
}

export interface ToggleHandlers {
  point(): void;
  press(): void;
}

export class KitToggle {
  readonly root: HTMLButtonElement;

  constructor(handlers: ToggleHandlers) {
    this.root = el("button", "k-toggle");
    this.root.type = "button";
    this.root.tabIndex = -1;
    this.root.setAttribute("role", "switch");
    this.root.append(el("i", "k-toggle-knob"));
    this.root.addEventListener("pointermove", () => handlers.point());
    this.root.addEventListener("click", () => handlers.press());
  }

  render(view: ToggleView): void {
    this.root.classList.toggle("is-on", view.on);
    this.root.setAttribute("aria-checked", String(view.on));
    this.root.setAttribute("aria-label", view.label);
    this.root.disabled = view.disabled === true;
  }

  setFocus(on: boolean): void {
    setFocusMark(this.root, on);
  }
}
