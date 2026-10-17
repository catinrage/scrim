/**
 * The Controls tab's console binds (ui/css/settings.css `.settings-binds`): a
 * row of the page that is a list — each key that runs a console line, its cap
 * as the key slots print one, the line in the console's print, and a × that
 * takes it away. None: how one is made, in the console's words. The page's
 * model decides (model.ts: the one in focus, the one taken away); this prints
 * and reports the pointer. Lines are text, never markup.
 */
import { el } from "../dom";
import type { BindView } from "./rows";

export interface BindListHandlers {
  /** The pointer over a bind (its place in the list). */
  point(slot: number): void;
  /** Its × clicked (or a right click on it). */
  remove(slot: number): void;
}

/** What the list says with nothing in it. */
export const NO_BINDS = 'None yet. In the console: bind f "say_team rotate B" — lines apart by ;';

export class BindList {
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private shown = "";

  constructor(
    label: string,
    private readonly handlers: BindListHandlers,
  ) {
    this.root = el("div", "k-field settings-binds");
    this.root.tabIndex = -1;
    const head = el("span", "k-field-label k-label");
    head.append(el("span", "", label));
    this.list = el("ul", "settings-binds-list");
    this.root.append(head, this.list);
  }

  render(views: readonly BindView[]): void {
    const key = JSON.stringify(views);
    if (key === this.shown) return;
    this.shown = key;
    if (views.length === 0) {
      this.list.replaceChildren(el("li", "settings-binds-none", NO_BINDS));
      return;
    }
    this.list.replaceChildren(...views.map((v, i) => this.item(v, i)));
  }

  private item(v: BindView, i: number): HTMLElement {
    const li = el("li", `settings-bind${v.focus ? " is-focus" : ""}`);
    li.addEventListener("pointermove", () => this.handlers.point(i));
    li.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      this.handlers.remove(i);
    });
    const cap = el("span", "k-slot settings-bind-key", v.key);
    const line = el("span", "settings-bind-line", v.line);
    const x = el("button", "settings-bind-x", "×");
    x.type = "button";
    x.tabIndex = -1;
    x.setAttribute("aria-label", `Remove ${v.key}: ${v.line}`);
    x.addEventListener("click", () => this.handlers.remove(i));
    li.append(cap, line, x);
    return li;
  }
}
