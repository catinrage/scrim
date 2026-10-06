/**
 * Strike's own lines on the HUD (docs/plan M6: the plain HUD — the finished
 * one is another track's), in the HUD's own faces (css/strike.css), beside
 * what the generic mode bar says (client/looks/mode-hud-strike.ts): **the
 * purse**, over the vitals — where the player stands by the map's names (the
 * place line), its money, and, while it may buy, the key that opens the buy
 * list and what is left of buy time.
 *
 * Markup comes from pure functions (tested); the DOM is written only when a
 * value changes.
 */
import { escapeHtml, formatKeys, fromHtml, part, show, Writer } from "./dom";
import { priceText } from "./buy-menu-model";
import type { KeyLabels } from "./key-labels";
import { clockText } from "./mode-hud";
import type { BombLine } from "./bomb-model";

/** What the purse shows. */
export interface PurseModel {
  /** The player's money. */
  readonly money: number;
  /** Money does not run out (practice): no figure is shown. */
  readonly free: boolean;
  /** Where it stands, as the map names it ("": nowhere it has a name for). */
  readonly place: string;
  /** It may buy here and now; and the seconds of buy time left (Infinity: all round). */
  readonly buy: boolean;
  readonly left: number;
  /** What it knows of the bomb (ui/bomb-model.ts), or null: nothing to say of it. */
  readonly bomb?: BombLine | null;
}

/** The buy line: the key that opens the list and what is left of buy time ("": it may not buy now). */
export function buyLine(m: Pick<PurseModel, "buy" | "left">, labels: KeyLabels | null = null): string {
  if (!m.buy) return "";
  const left = Number.isFinite(m.left) ? ` · ${clockText(m.left)}` : "";
  return `${formatKeys("[B] Buy", labels)}${escapeHtml(left)}`;
}

const MARKUP = /* html */ `
<section class="strike-purse" data-ui="strike-purse" aria-label="Money" hidden>
  <p class="strike-place" data-ui="strike-place"></p>
  <p class="strike-bomb" data-ui="strike-bomb" data-tone="" hidden></p>
  <p class="strike-money" data-ui="strike-money"></p>
  <p class="strike-buy" data-ui="strike-buy"></p>
</section>`;

export class StrikeHud {
  readonly root: HTMLElement;
  /** What the key caps print (ui/key-labels.ts), when the player has bound the keys anew. */
  keys: KeyLabels | null = null;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["strike-place", "strike-bomb", "strike-money", "strike-buy"]) this.p[name] = part(this.root, name);
  }

  /** Show the purse (null: none — no local soldier in a match that has one). */
  render(purse: PurseModel | null): void {
    show(this.root, purse !== null);
    if (!purse) return;
    this.w.text(this.p["strike-place"]!, purse.place);
    const bomb = this.p["strike-bomb"]!;
    show(bomb, !!purse.bomb);
    this.w.text(bomb, purse.bomb?.text ?? "");
    this.w.data(bomb, "tone", purse.bomb?.tone ?? "");
    this.w.text(this.p["strike-money"]!, purse.free ? "" : priceText(purse.money));
    this.w.html(this.p["strike-buy"]!, buyLine(purse, this.keys));
  }

  dispose(): void {
    this.root.remove();
  }
}
