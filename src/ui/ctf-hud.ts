/**
 * Capture the Flag's own instruments (ui/ctf-model.ts says what they say; css/ctf.css sets them in the UI kit's print:
 * Tektur, bone, the logo's gold), under the mode bar's captures and clock:
 *
 * - **the flags**: a card a flag, in its team's colour — whose it is to the player, and its state: home, taken and by
 *   whom, or down with the seconds before it goes home, a hairline draining under it;
 * - **the news**: a flag taken, down, returned, captured — a headline for a few seconds, toned by whose news it is;
 * - **the carrier's line**, while the player carries a flag.
 *
 * Markup comes from pure functions (tested); the DOM is written only when a value changes.
 */
import { escapeHtml, fromHtml, part, replay, safeCssColor, show, styleColorAttr, Writer } from "./dom";
import type { CtfPanel, FlagCard, FlagHeadline } from "./ctf-model";
import { FLAG_ICON } from "../client/looks/ctf/looks";

const MARKUP = /* html */ `
<section class="ctf-hud kit" data-ui="ctf-hud" aria-label="Flags" hidden>
  <div class="ctf-flags" data-ui="ctf-flags" data-hud-band></div>
  <p class="ctf-carry" data-ui="ctf-carry" data-hud-band hidden></p>
  <p class="ctf-news" data-ui="ctf-news" data-hud-band data-tone="" hidden><span class="ctf-news-eyebrow" data-ui="ctf-news-eyebrow"></span><span class="ctf-news-line" data-ui="ctf-news-line"></span></p>
</section>`;

/** "0:14", "14". */
const seconds = (s: number): string => String(Math.ceil(s));

/** A flag's card (see the header). */
export function flagCardHtml(f: FlagCard): string {
  const color = styleColorAttr("--team", f.color);
  const clock = f.clock ? `<span class="ctf-flag-clock" style="--left:${f.clock.share.toFixed(3)}"></span>` : "";
  const time = f.clock ? `<span class="ctf-flag-time">${seconds(f.clock.left)}</span>` : "";
  return (
    `<div class="ctf-flag${f.mine ? " is-mine" : ""}" data-state="${escapeHtml(f.state)}"${color}>` +
    `<svg class="ctf-flag-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${FLAG_ICON}" fill-rule="evenodd"/></svg>` +
    `<span class="ctf-flag-text"><span class="ctf-flag-whose">${escapeHtml(f.whose)}</span><span class="ctf-flag-word">${escapeHtml(f.word)}${time}</span></span>` +
    clock +
    `</div>`
  );
}

export class CtfHud {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  /** The headline shown last (its line comes in again only when a new one is given). */
  private shownNews: FlagHeadline | null = null;

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["ctf-flags", "ctf-carry", "ctf-news", "ctf-news-eyebrow", "ctf-news-line"]) this.p[name] = part(this.root, name);
  }

  /** Show the panel (null: none — no match of Capture the Flag) and the headline up now (null: none). */
  render(panel: CtfPanel | null, news: FlagHeadline | null): void {
    show(this.root, panel !== null);
    if (!panel) return;
    this.w.html(this.p["ctf-flags"]!, panel.flags.map(flagCardHtml).join(""));
    const carry = this.p["ctf-carry"]!;
    show(carry, panel.carry !== "");
    this.w.text(carry, panel.carry);
    const node = this.p["ctf-news"]!;
    show(node, news !== null);
    if (!news || news === this.shownNews) return;
    this.shownNews = news;
    this.w.text(this.p["ctf-news-eyebrow"]!, news.eyebrow);
    this.w.text(this.p["ctf-news-line"]!, news.line);
    this.w.data(node, "tone", news.tone);
    const safeNewsColor = safeCssColor(news.color);
    if (safeNewsColor) this.w.prop(node, "--team", safeNewsColor);
    // A new one steps in.
    replay(node, "is-in");
  }

  dispose(): void {
    this.root.remove();
  }
}
