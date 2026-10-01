/**
 * The UI kit's option row (controls.css `.k-option`): a value to step
 * through — a map, a count, an hour — with its label in small print and its
 * two arrows at the row's end. Like the list, it shows what it is told and reports the
 * pointer: over it, a click on an arrow (a step back or on), a click on the
 * value (a step on). A new value slides in from the side it was stepped to.
 */
import { el } from "../dom";
import { setFocusMark } from "./button";

export interface OptionView {
  readonly label: string;
  /** Smaller print under the label ("your side"); empty: none. */
  readonly note: string;
  readonly value: string;
  /** A step back and a step on are possible. */
  readonly less: boolean;
  readonly more: boolean;
}

export interface OptionHandlers {
  point(): void;
  step(dir: 1 | -1): void;
}

/** How far a new value slides in (em of the value), and for how long (ms). */
const SLIDE = { from: 0.35, ms: 150 } as const;

export class KitOption {
  readonly root: HTMLElement;
  private readonly label: HTMLElement;
  private readonly note: HTMLElement;
  private readonly value: HTMLElement;
  private readonly less: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private shown = "";

  constructor(handlers: OptionHandlers) {
    this.root = el("div", "k-option");
    this.root.setAttribute("role", "group");
    this.root.tabIndex = -1;
    const head = el("span", "k-option-label k-label");
    this.label = el("span");
    this.note = el("span", "k-option-note");
    head.append(this.label, this.note);
    this.less = this.arrow(-1, "Back");
    this.more = this.arrow(1, "On");
    const box = el("span", "k-option-value");
    this.value = el("span");
    box.append(this.value);
    this.root.append(head, box, this.less, this.more);
    this.root.addEventListener("pointermove", () => handlers.point());
    this.root.addEventListener("click", (e) => {
      const arrow = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".k-chev") : null;
      if (arrow?.disabled) return;
      handlers.step(arrow === this.less ? -1 : 1);
    });
  }

  /** Print the row; `dir`: the way its value was just stepped (it slides in from there), 0: no motion. */
  render(view: OptionView, dir: 1 | -1 | 0 = 0): void {
    if (this.label.textContent !== view.label) this.label.textContent = view.label;
    if (this.note.textContent !== view.note) this.note.textContent = view.note;
    this.note.hidden = view.note === "";
    this.less.disabled = !view.less;
    this.more.disabled = !view.more;
    this.root.setAttribute("aria-label", `${view.label}: ${view.value}`);
    if (view.value === this.shown) return;
    this.shown = view.value;
    this.value.textContent = view.value;
    if (dir !== 0 && typeof this.value.animate === "function") {
      this.value.animate([{ opacity: 0, transform: `translateX(${dir * SLIDE.from}em)` }, { opacity: 1, transform: "none" }], { duration: SLIDE.ms, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    }
  }

  setFocus(on: boolean): void {
    setFocusMark(this.root, on);
  }

  private arrow(dir: 1 | -1, name: string): HTMLButtonElement {
    const b = el("button", "k-chev");
    b.type = "button";
    b.tabIndex = -1;
    b.dataset.dir = String(dir);
    b.setAttribute("aria-label", name);
    return b;
  }
}
