/**
 * The UI kit's tabs (fields.css `.k-tabs`): a screen's sections as words in
 * the display face, side by side, each under its number; one is open, and a
 * gold bar travels to it under the row's rule; the keys that turn them
 * stand as caps at the row's ends. It shows what it is told and reports the
 * pointer: a click on a tab.
 */
import { el } from "../dom";
import { keyCap, setFocusMark } from "./button";

export interface TabItem {
  /** Small print over the word: "01". */
  readonly index: string;
  readonly label: string;
}

export interface TabsHandlers {
  press(tab: number): void;
}

export class KitTabs {
  readonly root: HTMLElement;
  private readonly mark: HTMLElement;
  private buttons: HTMLButtonElement[] = [];
  private at = -1;
  /** The keys that turn to the tab before and the tab after, as caps at the row's ends. */
  private readonly keys: [HTMLElement, HTMLElement] = [el("span", "k-tabs-key"), el("span", "k-tabs-key")];
  private keyed = "";

  constructor(private readonly handlers: TabsHandlers) {
    this.root = el("div", "k-tabs");
    this.root.setAttribute("role", "tablist");
    this.mark = el("i", "k-tabs-mark");
    this.root.addEventListener("click", (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".k-tab") : null;
      const i = b ? this.buttons.indexOf(b) : -1;
      if (i >= 0) this.handlers.press(i);
    });
  }

  setTabs(items: readonly TabItem[]): void {
    this.buttons = items.map((item) => {
      const b = el("button", "k-tab");
      b.type = "button";
      b.tabIndex = -1;
      b.setAttribute("role", "tab");
      b.append(el("span", "k-tab-index", item.index), el("span", "k-tab-label", item.label));
      return b;
    });
    this.root.replaceChildren(this.keys[0], ...this.buttons, this.keys[1], this.mark);
    this.at = -1;
  }

  /** Name the keys that turn the tabs ("Q" and "E", "LB" and "RB"); "": none shown. */
  setKeys(prev: string, next: string): void {
    const keyed = `${prev}|${next}`;
    if (keyed === this.keyed) return;
    this.keyed = keyed;
    [prev, next].forEach((label, i) => {
      this.keys[i]!.replaceChildren(...(label === "" ? [] : [keyCap(label)]));
      this.keys[i]!.hidden = label === "";
    });
    this.place();
  }

  /** Open tab `tab`; `focus`: the row of tabs itself is the control in focus. */
  setActive(tab: number, focus: boolean): void {
    if (tab !== this.at) {
      this.at = tab;
      this.buttons.forEach((b, i) => {
        b.classList.toggle("is-on", i === tab);
        b.setAttribute("aria-selected", String(i === tab));
      });
    }
    setFocusMark(this.root, focus);
    this.place();
  }

  /** Put the bar under the open tab (where the tab lies is the layout's to say: read after a resize too). */
  place(): void {
    const b = this.buttons[this.at];
    if (!b) return;
    const x = Number(b.offsetLeft) || 0;
    const w = Number(b.offsetWidth) || 0;
    this.mark.style.setProperty("--k-tab-x", `${x}px`);
    // (Its width as a plain number: the bar is one pixel wide, scaled.)
    this.mark.style.setProperty("--k-tab-w", String(w));
  }
}
