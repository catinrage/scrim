/**
 * The tile bar (bottom right, under the weapon line; its model: ui/tile-bar.ts): a group per key of the strip that holds
 * something — the key's cap over its tiles — and a tile per thing carried, its icon and a small count. The groups stand
 * in rows, so a full kit stays in its corner (ROWS: the guns and the blade, the throwables, the gear, the rest); a row
 * with nothing in it is not drawn. The tile in hand is lit and opens to its full name and count (a transition of the
 * CSS's, tile-bar.css); the others close to their icons. The groups and tiles are made again only when what is carried
 * changes, so a switch of hands animates.
 */
import { el, Writer } from "./dom";
import { countText, type StripKey } from "./format";
import { glyphSvg } from "./glyphs";
import { relabelKeys, type KeyLabels } from "./key-labels";
import type { BarTile } from "./tile-bar";

interface TileNode {
  node: HTMLElement;
  count: HTMLElement;
  badge: HTMLElement;
  glyph: SVGSVGElement | null;
  /** Its icon's viewBox has been cropped to the icon (fitGlyph). */
  fitted: boolean;
}

/** The row of the bar a category's group stands in (by its index; the last row takes every index after these). */
const ROWS: readonly number[] = [0, 0, 0, 1, 2, 2];
const rowOf = (index: number): number => ROWS[index] ?? 3;

/** The viewBox each icon is cropped to (by icon id), measured once in the page. */
const FITS = new Map<string, string>();

export class TileBar {
  private readonly w = new Writer();
  private readonly groups = new Map<number, HTMLElement>();
  private readonly tiles = new Map<number, TileNode>();
  /** What the bar was made for (the keys and the uids under each), to know when to make it again. */
  private madeFor = "";

  constructor(private readonly root: HTMLElement) {}

  render(strip: readonly StripKey[], bar: readonly BarTile[], slot: number, labels: KeyLabels): void {
    const shape = strip.map((k) => `${k.index}:${bar.filter((t) => t.slot === k.index).map((t) => t.uid).join(".")}`).join("|");
    if (shape !== this.madeFor) {
      this.madeFor = shape;
      this.make(strip, bar, labels);
    }
    for (const k of strip) {
      const group = this.groups.get(k.index);
      if (!group) continue;
      group.classList.toggle("is-active", slot === k.index);
      group.classList.toggle("is-empty", !k.owned);
    }
    for (const t of bar) {
      const tile = this.tiles.get(t.uid);
      if (!tile) continue;
      tile.node.classList.toggle("is-selected", t.selected);
      tile.node.classList.toggle("is-empty", t.count === 0);
      tile.node.classList.toggle("has-count", t.count !== null);
      const text = t.count === null ? "" : countText(t.count);
      this.w.text(tile.count, text);
      this.w.text(tile.badge, text);
      if (!tile.fitted) tile.fitted = fitGlyph(tile.glyph, t.glyph);
    }
  }

  private make(strip: readonly StripKey[], bar: readonly BarTile[], labels: KeyLabels): void {
    this.root.replaceChildren();
    this.groups.clear();
    this.tiles.clear();
    const rows = new Map<number, HTMLElement>();
    for (const k of strip) {
      const mine = bar.filter((t) => t.slot === k.index);
      if (mine.length === 0) continue;
      const group = el("div", "bar-group");
      group.dataset.slot = String(k.index);
      group.append(el("kbd", "", k.key));
      const tiles = el("div", "bar-tiles");
      for (const t of mine) tiles.append(this.tile(t));
      group.append(tiles);
      let row = rows.get(rowOf(k.index));
      if (!row) {
        row = el("div", "bar-row");
        rows.set(rowOf(k.index), row);
      }
      row.append(group);
      this.groups.set(k.index, group);
    }
    for (const [, row] of [...rows].sort(([a], [b]) => a - b)) this.root.append(row);
    // (New caps: printed by the keys their actions have now.)
    relabelKeys(this.root, labels);
  }

  private tile(t: BarTile): HTMLElement {
    const node = el("span", `tile tile--${t.kind}`);
    node.dataset.uid = String(t.uid);
    node.title = t.name;
    node.innerHTML = t.glyph ? glyphSvg(t.glyph, "tile-glyph") : "";
    const name = el("span", "tile-name");
    name.append(el("span", "tile-label", t.name));
    const count = el("span", "tile-count");
    name.append(count);
    const badge = el("span", "tile-badge");
    node.append(name, badge);
    const glyph = (node.querySelector?.("svg") ?? null) as SVGSVGElement | null;
    this.tiles.set(t.uid, { node, count, badge, glyph, fitted: !glyph });
    return node;
  }
}

/**
 * Crop an icon's viewBox (the icons' common 64 × 20) to the icon itself, so a grenade's fills its tile as a rifle's
 * does. Measured in the page (getBBox) once per icon; false while it cannot be (not laid out yet), to try again.
 */
function fitGlyph(svg: SVGSVGElement | null, icon: string | null): boolean {
  if (!svg || !icon) return true;
  let box = FITS.get(icon);
  if (!box) {
    const path = svg.firstElementChild as SVGGraphicsElement | null;
    if (typeof path?.getBBox !== "function") return true;
    const b = path.getBBox();
    if (b.width <= 0 || b.height <= 0) return false;
    box = `${(b.x - 0.6).toFixed(2)} ${(b.y - 0.6).toFixed(2)} ${(b.width + 1.2).toFixed(2)} ${(b.height + 1.2).toFixed(2)}`;
    FITS.set(icon, box);
  }
  svg.setAttribute("viewBox", box);
  return true;
}
