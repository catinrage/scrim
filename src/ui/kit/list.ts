/**
 * The UI kit's list (controls.css `.k-list`): a column of large entries with
 * one in focus, a gold marker travelling to it. The list only shows what it
 * is told and reports what the pointer does — which row it moved over, which
 * it clicked: whoever owns the screen keeps the focus (a model), so the
 * keyboard, the gamepad and the pointer all move the same one.
 */
import { el } from "../dom";
import { entryButton, setFocusMark } from "./button";
import { focusQuietly } from "./nav";

export interface ListItem {
  /** Small print in front: "01". */
  readonly index: string;
  readonly label: string;
  readonly disabled?: boolean;
  // appended (the Tutorial's "Start here")
  /** A short word in small print after its label; absent: none. */
  readonly mark?: string;
}

export interface ListHandlers {
  /** The pointer moved over row `row`. */
  point(row: number): void;
  /** Row `row` was clicked. */
  press(row: number): void;
}

export class KitList {
  readonly root: HTMLUListElement;
  private buttons: HTMLButtonElement[] = [];
  private at = -1;

  constructor(
    className: string,
    private readonly handlers: ListHandlers,
  ) {
    this.root = el("ul", `k-list ${className}`.trim());
    this.root.setAttribute("role", "menu");
    // A moving pointer takes the focus; a list sliding under a still one does not.
    this.root.addEventListener("pointermove", (e) => {
      const row = this.rowOf(e.target);
      if (row >= 0 && row !== this.at) this.handlers.point(row);
    });
    this.root.addEventListener("click", (e) => {
      const row = this.rowOf(e.target);
      if (row >= 0) this.handlers.press(row);
    });
  }

  /** Fill the list (its rows are numbered in their own print). */
  setItems(items: readonly ListItem[]): void {
    this.buttons = items.map((item) => {
      const b = entryButton(item.index, item.label, item.mark);
      b.setAttribute("role", "menuitem");
      b.disabled = item.disabled === true;
      return b;
    });
    this.root.replaceChildren(
      ...this.buttons.map((b) => {
        const li = el("li");
        li.setAttribute("role", "none");
        li.append(b);
        return li;
      }),
    );
    this.root.style.setProperty("--k-n", String(items.length));
    this.at = -1;
  }

  /** Light row `row` and send the marker to it; `grab`: give it the keyboard's focus too. */
  setFocus(row: number, grab: boolean): void {
    if (row !== this.at) {
      this.buttons.forEach((b, i) => {
        setFocusMark(b, i === row);
        b.tabIndex = i === row ? 0 : -1;
      });
      this.root.style.setProperty("--k-at", String(Math.max(0, row)));
      this.at = row;
      this.buttons[row]?.scrollIntoView?.({ block: "nearest" });
    }
    if (grab) focusQuietly(this.buttons[row]);
  }

  private rowOf(target: EventTarget | null): number {
    const button = target instanceof Element ? target.closest<HTMLButtonElement>(".k-entry") : null;
    return button && !button.disabled ? this.buttons.indexOf(button) : -1;
  }
}
