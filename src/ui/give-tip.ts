/**
 * The Give list's tooltip (the sandbox panel, ui/give-picker.ts): a card beside the panel, level with the item the
 * pointer rests on or the keyboard's focus is on — its name and family, and for an item that needs it (ui/item-guides.ts)
 * what it does and how it is used, its keys printed by the bindings (ui/key-labels.ts). It stands outside the panel,
 * to its left, so it never covers the list it explains. `giveTipHtml` and `tipTop` are the pure halves
 * (tests/ui-give-tip.test.ts), `GiveTip` the DOM.
 */
import { formatKeys, escapeHtml, el } from "./dom";
import { guideOf } from "./item-guides";
import { NO_KEY_LABELS, type KeyLabels } from "./key-labels";

/** The pointer rests this long (ms) before the card shows; a move to the next item while one shows changes it at once. */
export const GIVE_TIP_REST_MS = 220;
/** How long a card stays up once the pointer is off every item (ms). */
const GRACE_MS = 140;
/** The card keeps this far from the panel's top and foot (px). */
const MARGIN = 12;

/** The card's inner print for item `id`, called `name`, of family `family`. */
export function giveTipHtml(id: string, name: string, family: string, keys: KeyLabels = NO_KEY_LABELS): string {
  const guide = guideOf(id);
  const head = `<header class="give-tip-head"><span class="give-tip-name">${escapeHtml(name)}</span><span class="give-tip-family">${escapeHtml(family)}</span></header>`;
  if (!guide) return `${head}<p class="give-tip-foot">Click to give</p>`;
  const use = guide.use.map((line) => `<li>${formatKeys(line, keys)}</li>`).join("");
  return `${head}<p class="give-tip-does">${escapeHtml(guide.does)}</p><ul class="give-tip-use">${use}</ul><p class="give-tip-foot">Click to give</p>`;
}

/** Where the card's top goes in a panel `height` tall: level with the item's top, inside the panel's margins. */
export function tipTop(itemTop: number, tipHeight: number, height: number): number {
  return Math.max(MARGIN, Math.min(itemTop, height - tipHeight - MARGIN));
}

/** The card, on `panel` (the sandbox's aside: the card is placed against its left edge). */
export class GiveTip {
  /** What the keys print as (the bindings: ui/key-labels.ts). */
  keys: KeyLabels = NO_KEY_LABELS;
  private readonly card: HTMLElement;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private shown: HTMLElement | null = null;
  private disposed = false;
  private readonly onOver = (e: Event): void => this.toward(itemOf(e.target), false);
  private readonly onHide = (): void => this.hide();
  private readonly onFocusIn = (e: Event): void => {
    const item = itemOf(e.target);
    if (item?.matches(":focus-visible")) this.toward(item, true);
    else if (!item) this.hide();
  };
  private readonly onFocusOut = (e: Event): void => {
    if (!itemOf((e as FocusEvent).relatedTarget)) this.hide();
  };

  constructor(private readonly panel: HTMLElement) {
    this.card = el("div", "give-tip");
    this.card.setAttribute("role", "tooltip");
    this.card.id = "give-tip";
    this.card.hidden = true;
    panel.append(this.card);
    panel.addEventListener("pointerover", this.onOver);
    panel.addEventListener("pointerleave", this.onHide);
    panel.addEventListener("pointerdown", this.onHide);
    // The keyboard's and the gamepad's focus: the card follows it at once.
    panel.addEventListener("focusin", this.onFocusIn);
    panel.addEventListener("focusout", this.onFocusOut);
  }

  /** Hide the card (the panel closes, the pointer leaves). */
  hide(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.shown = null;
    this.card.hidden = true;
    this.card.innerHTML = "";
  }

  /** Cancel pending timers, detach event listeners, and remove the tooltip card. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hide();
    this.panel.removeEventListener("pointerover", this.onOver);
    this.panel.removeEventListener("pointerleave", this.onHide);
    this.panel.removeEventListener("pointerdown", this.onHide);
    this.panel.removeEventListener("focusin", this.onFocusIn);
    this.panel.removeEventListener("focusout", this.onFocusOut);
    this.card.remove();
  }

  /** Over `item` (null: off every item): show its card, after a rest unless one already shows or `now`. */
  private toward(item: HTMLElement | null, now: boolean): void {
    if (this.disposed || item === this.shown) return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.shown = item;
    if (!item) {
      // Off the items (the gap between two, a family's title): a moment's grace, so the next item's card follows at once.
      if (!this.card.hidden) this.timer = setTimeout(() => this.hide(), GRACE_MS);
      return;
    }
    if (now || !this.card.hidden) this.show(item);
    else this.timer = setTimeout(() => this.show(item), GIVE_TIP_REST_MS);
  }

  private show(item: HTMLElement): void {
    this.timer = null;
    if (this.disposed || !item.isConnected || item.hidden) return;
    const id = item.dataset.item ?? "";
    const family = item.closest<HTMLElement>(".give-family")?.dataset.family ?? "";
    this.card.innerHTML = giveTipHtml(id, item.dataset.name ?? id, family, this.keys);
    this.card.classList.toggle("is-plain", guideOf(id) === null);
    this.card.hidden = false;
    const box = this.panel.getBoundingClientRect();
    const at = item.getBoundingClientRect();
    const top = tipTop(at.top - box.top, this.card.getBoundingClientRect().height, box.height);
    this.card.style.top = `${Math.round(top)}px`;
  }
}

/** The Give list's item under `target`, if any. */
function itemOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(".give-item[data-item]") : null;
}
