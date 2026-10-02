/**
 * The build menu (Buildings: client/build/plan.ts keeps its state; ui/build-menu-model.ts its rows), in the UI
 * kit's style (ui/kit/): what the builder's kit can put up as a list of large entries, one in focus — the keyboard,
 * a gamepad and the pointer all move the same focus —, each with the player's count of it against its cap; under
 * the list the entry in focus: its icon, its line, how many stand and what it costs. It lies down the left of the
 * screen on a wash of ink that fades toward the play, which goes on behind it.
 *
 * A DOM element built once; `render` fills it only when what it shows has changed.
 */
import { el, show } from "./dom";
import { atCap, countText, type BuildRow } from "./build-menu-model";
import { glyphSvg } from "./glyphs";
import { keyHint } from "./kit/button";
import { KitList, type ListHandlers } from "./kit/list";
import type { NavDevice } from "./kit/nav";

const two = (n: number): string => String(n).padStart(2, "0");

export class BuildMenuView {
  readonly root: HTMLElement;
  private readonly list: KitList;
  private readonly icon: HTMLElement;
  private readonly blurb: HTMLElement;
  private readonly standing: HTMLElement;
  private readonly standingFact: HTMLElement;
  private readonly price: HTMLElement;
  /** What the list was last filled with, and the row whose card is shown. */
  private filled = "";
  private card = "";

  constructor(mount: HTMLElement, handlers: ListHandlers) {
    this.root = el("div", "kit buildmenu");
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "Build");
    const head = el("div", "buildmenu-head");
    head.append(el("span", "buildmenu-title", "Build"), el("span", "k-label k-label--dim", "Builder's kit"));
    this.list = new KitList("buildmenu-list", handlers);
    const card = el("div", "buildmenu-card");
    this.icon = el("span", "buildmenu-icon");
    this.blurb = el("p", "buildmenu-blurb");
    const facts = el("div", "buildmenu-facts");
    this.standingFact = el("div", "buildmenu-fact");
    this.standing = el("b");
    this.standingFact.append(el("span", "k-label", "Standing"), this.standing);
    const cost = el("div", "buildmenu-fact");
    this.price = el("b");
    cost.append(el("span", "k-label", "Cost"), this.price);
    facts.append(this.standingFact, cost);
    card.append(this.icon, this.blurb, facts);
    const hints = el("div", "buildmenu-hints");
    hints.append(keyHint(["up", "down"], "Select"), keyHint(["Enter"], "Build"), keyHint(["RMB"], "Close"));
    this.root.append(head, this.list.root, card, hints);
    mount.append(this.root);
  }

  /** Show the menu with `rows`, row `focus` in focus, the device in hand `device` — or hide it (null). */
  render(rows: readonly BuildRow[] | null, focus: number, device: NavDevice): void {
    show(this.root, rows !== null);
    if (!rows) {
      this.filled = "";
      this.card = "";
      return;
    }
    if (this.root.dataset.nav !== device) this.root.dataset.nav = device;
    const key = rows.map((r) => `${r.id}:${r.standing}/${r.cap}`).join("|");
    if (key !== this.filled) {
      this.filled = key;
      this.card = "";
      this.list.setItems(rows.map((r, i) => ({ index: two(i + 1), label: r.name })));
      this.list.root.querySelectorAll<HTMLButtonElement>(".k-entry").forEach((b, i) => {
        const r = rows[i]!;
        b.append(el("span", "buildmenu-count", countText(r)));
        b.classList.toggle("is-full", atCap(r));
      });
    }
    this.list.setFocus(focus, false);
    const row = rows[focus];
    if (!row) return;
    const card = `${row.id}:${row.standing}/${row.cap}`;
    if (card === this.card) return;
    this.card = card;
    this.icon.innerHTML = glyphSvg(row.icon, "buildmenu-svg");
    this.blurb.textContent = row.blurb;
    this.standing.textContent = atCap(row) ? `${countText(row)} — cap reached` : countText(row);
    this.standingFact.classList.toggle("is-full", atCap(row));
    this.price.textContent = String(row.price);
  }

  dispose(): void {
    this.root.remove();
  }
}
