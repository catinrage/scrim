/**
 * A setup's Rules, as the menu prints them (ui/shell/rules.ts has their rows): the header stays among the setup's own
 * rows — "Rules · 22 rules", its note how many are changed — and, open, the rules' rows stand in a column of their own
 * in the margin beside them, under their groups' headings, on a pool of shade as the margin's print is, scrolled to
 * keep the row in focus in view. Play's setup and Host a game share it (view.ts, host-view.ts).
 *
 * It prints what it is told; the rows are the kit's option rows, made by whoever owns them.
 */
import { el } from "../dom";
import type { KitOption } from "../kit/option";
import { RULES_FIELD, ruleOfField } from "./rules";

export class RulesColumn {
  readonly root: HTMLElement;
  private readonly box: HTMLElement;
  private laid = "";

  constructor() {
    this.root = el("aside", "shell-rules");
    this.root.hidden = true;
    this.box = el("div", "shell-rules-box");
    this.root.append(el("p", "shell-rules-title k-label k-label--gold", "Rules"), this.box);
  }

  /**
   * Put each row where it stands: a rule's in the column, under its group's heading; every other in `main`, the
   * header marked as one. (Laid out again only when the rows are others.)
   */
  place(main: HTMLElement, fields: readonly string[], options: readonly KitOption[]): void {
    const key = fields.join(",");
    if (key === this.laid) return;
    this.laid = key;
    const own: HTMLElement[] = [];
    const column: HTMLElement[] = [];
    let group = "";
    fields.forEach((field, i) => {
      const root = options[i]!.root;
      const rule = ruleOfField(field);
      root.classList.toggle("shell-rules-head", field === RULES_FIELD);
      root.classList.toggle("shell-rule-row", rule !== undefined);
      if (!rule) return void own.push(root);
      if (rule.group !== group) {
        group = rule.group;
        column.push(el("p", "shell-rules-group k-label k-label--dim", group));
      }
      column.push(root);
    });
    main.replaceChildren(...own);
    this.box.replaceChildren(...column);
  }

  /** Open or closed (the header's state), and the row in focus (`focused`, when it is one of the column's) kept in view. */
  update(open: boolean, head: HTMLElement | null, focused: HTMLElement | null): void {
    this.root.hidden = !open;
    head?.classList.toggle("is-open", open);
    head?.setAttribute("aria-expanded", String(open));
    if (open && focused && this.box.contains(focused)) keepInView(this.box, focused);
    this.box.dataset.above = String(this.box.scrollTop > 1);
    this.box.dataset.below = String(this.box.scrollTop + this.box.clientHeight < this.box.scrollHeight - 1);
  }
}

/** Scroll `box` so that `row` is wholly in it, by as little as that takes (its neighbours peek in: a row's height of air). */
function keepInView(box: HTMLElement, row: HTMLElement): void {
  const air = row.offsetHeight;
  const top = row.offsetTop - air;
  const bottom = row.offsetTop + row.offsetHeight + air;
  if (top < box.scrollTop) box.scrollTop = Math.max(0, top);
  else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
}
