/**
 * The UI kit's choice among a few (fields.css `.k-choice`): its options side
 * by side as words in small print, the chosen one struck under in gold — a
 * weather, a difficulty, a time of day. (A choice that is stepped through,
 * one value shown at a time, is the option row: option.ts.) It shows what it
 * is told and reports the pointer: over it, a click on an option.
 */
import { el } from "../dom";
import { setFocusMark } from "./button";

export interface ChoiceView {
  /** The options' labels, in order, and which is chosen (−1: none). */
  readonly options: readonly string[];
  readonly at: number;
  /** What is chosen among, for a reader. */
  readonly label: string;
}

export interface ChoiceHandlers {
  point(): void;
  pick(index: number): void;
}

export class KitChoice {
  readonly root: HTMLElement;
  private buttons: HTMLButtonElement[] = [];
  private labels = "";

  constructor(private readonly handlers: ChoiceHandlers) {
    this.root = el("div", "k-choice");
    this.root.setAttribute("role", "radiogroup");
    this.root.addEventListener("pointermove", () => handlers.point());
    this.root.addEventListener("click", (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".k-seg") : null;
      const i = b ? this.buttons.indexOf(b) : -1;
      if (i >= 0 && !b!.disabled) this.handlers.pick(i);
    });
  }

  /** The options' buttons, in order (a panel names them for its scenarios). */
  get options(): readonly HTMLButtonElement[] {
    return this.buttons;
  }

  render(view: ChoiceView): void {
    const labels = view.options.join("\u0000");
    if (labels !== this.labels) {
      this.labels = labels;
      this.buttons = view.options.map((text) => {
        const b = el("button", "k-seg", text);
        b.type = "button";
        b.setAttribute("role", "radio");
        return b;
      });
      this.root.replaceChildren(...this.buttons);
    }
    this.root.setAttribute("aria-label", view.label);
    this.buttons.forEach((b, i) => {
      const on = i === view.at;
      if (b.classList.contains("is-on") !== on) b.classList.toggle("is-on", on);
      b.setAttribute("aria-checked", String(on));
      // One stop for the Tab key: the chosen option (the first when none is).
      b.tabIndex = on || (view.at < 0 && i === 0) ? 0 : -1;
    });
  }

  setFocus(on: boolean): void {
    setFocusMark(this.root, on);
  }
}
