/**
 * Shardfall's shop (css/shardfall.css), opened with the buy key while a round is prepared: three columns in their
 * colours — Weapon, Vitality, Spirit — each its items by tier, a card each (glyph, name, what it does, its price); the
 * shards (◆) to spend and the four slots along the bottom. A card is a button: buy; an item held, in its slot, sells
 * back for half.
 */
import { escapeHtml, fromHtml, part, styleColorAttr, Writer } from "../dom";
import { glyph } from "./icons";
import type { ShopModel } from "./model";
import { shopItemById } from "../../sim/content/shardfall";

const MARKUP = /* html */ `
<section class="sf-shop kit" data-ui="sf-shop" aria-label="Shop" hidden>
  <header class="sf-shop-head">
    <div><p class="sf-eyebrow">Shardfall · the shop</p><h2>Armory</h2></div>
    <p class="sf-shop-gold"><b data-ui="sf-shop-gold"></b><span>◆</span></p>
    <p class="sf-shop-clock" data-ui="sf-shop-clock"></p>
  </header>
  <div class="sf-columns" data-ui="sf-columns"></div>
  <footer class="sf-shop-foot">
    <ol class="sf-slots" data-ui="sf-slots"></ol>
    <p class="sf-shop-hint">Click to buy · click a held item to sell it for half · <kbd>B</kbd> close</p>
  </footer>
</section>`;

export class ShardfallShop {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};

  constructor(mount: HTMLElement, act: (what: "buy" | "sell", id: string) => void) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["sf-shop-gold", "sf-shop-clock", "sf-columns", "sf-slots"]) this.p[name] = part(this.root, name);
    this.p["sf-columns"]!.addEventListener("click", (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>("[data-item]");
      if (card && card.dataset.can === "1") act("buy", card.dataset.item!);
    });
    this.p["sf-slots"]!.addEventListener("click", (e) => {
      const slot = (e.target as HTMLElement).closest<HTMLElement>("[data-item]");
      if (slot) act("sell", slot.dataset.item!);
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  render(m: ShopModel | null, open: boolean): void {
    const on = open && m !== null;
    if (this.root.hidden === on) this.root.hidden = !on;
    if (!on || !m) return;
    this.w.text(this.p["sf-shop-gold"]!, m.gold.toLocaleString("en-US"));
    this.w.text(this.p["sf-shop-clock"]!, m.open ? `${Math.ceil(m.left)} s` : "Closed while the round is live");
    this.w.html(this.p["sf-columns"]!, m.columns.map((c) => `<div class="sf-column"${styleColorAttr("--tint", c.color)}>
        <p class="sf-column-head"><b>${escapeHtml(c.name)}</b><span>${escapeHtml(c.detail)}</span></p>
        ${c.rows.map((r) => `<button class="sf-item" data-item="${escapeHtml(r.id)}" data-tier="${r.tier}" data-owned="${r.owned ? 1 : 0}" data-can="${r.can ? 1 : 0}">
            <span class="sf-item-glyph">${glyph(r.icon, 24)}</span>
            <span class="sf-item-text"><b>${escapeHtml(r.name)}</b><em>${escapeHtml(r.detail)}</em></span>
            <span class="sf-item-price">${r.owned ? "✓" : `${r.price.toLocaleString("en-US")} ◆`}<i>${"I".repeat(r.tier)}</i></span>
          </button>`).join("")}
      </div>`).join(""));
    this.w.html(this.p["sf-slots"]!, m.slots.map((id) => {
      const item = id ? shopItemById(id) : undefined;
      return item
        ? `<li data-item="${escapeHtml(item.id)}" data-color="${escapeHtml(item.color)}" title="Sell ${escapeHtml(item.name)}">${glyph(item.icon, 22)}<b>${escapeHtml(item.name)}</b></li>`
        : `<li data-empty="1"><b>Empty</b></li>`;
    }).join(""));
  }

  dispose(): void {
    this.root.remove();
  }
}
