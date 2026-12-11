/**
 * Beacon's instruments on the HUD (ui/beacon-model.ts makes what they show), in the UI kit's family (css/beacon.css:
 * Tektur condensed, bone print, the logo's gold, hairlines, corners cut as the logo's strokes are), under the mode bar:
 *
 * - **the two bars** toward the limit, each in its team's colour, filling in from the outside toward the middle;
 * - **the ring's chip** between them: a small diamond (the light) and a word — yours in gold, theirs in the alarm's
 *   red, contested in bone, beating, unheld faint, moving dim — and "In the light" beside it while the player stands
 *   in the ring;
 * - **the move line** under it, in gold in the last seconds;
 * - **the callout**: the light's news in the middle of the screen, for a moment ("The beacon moves", "Beacon taken" …).
 *
 * The DOM is written only when a value changes; what moves, moves by transform and opacity.
 */
import type { BeaconCallout, BeaconPanel } from "./beacon-model";
import { fromHtml, part, replay, safeCssColor, show, Writer } from "./dom";

const MARKUP = /* html */ `
<div class="kit beacon" data-ui="beacon" hidden>
  <section class="bc-strip" aria-label="The beacon">
    <div class="bc-bars">
      <span class="bc-bar" data-ui="beacon-bar" data-side="0" data-fill="0"><span class="bc-bar-fill"></span></span>
      <p class="bc-ring" data-ui="beacon-ring" data-tone=""><span class="bc-ring-mark" aria-hidden="true"></span><span class="bc-ring-word" data-ui="beacon-ring-word"></span></p>
      <span class="bc-bar" data-ui="beacon-bar" data-side="1" data-fill="0"><span class="bc-bar-fill"></span></span>
    </div>
    <p class="bc-move" data-ui="beacon-move"></p>
    <p class="bc-lit" data-ui="beacon-lit" hidden>In the light</p>
  </section>
  <section class="bc-callout" data-ui="beacon-banner" data-tone="" aria-live="polite" hidden>
    <p class="bc-callout-title" data-ui="beacon-banner-title"></p>
    <p class="bc-callout-line" data-ui="beacon-banner-line"></p>
  </section>
</div>`;

/** How long a callout stays up (s), the last LEAVING of it fading out. */
export const CALLOUT_FOR = 2.4;
const LEAVING = 0.4;

export class BeaconHud {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly bars: HTMLElement[];
  private readonly ring: HTMLElement;
  private readonly word: HTMLElement;
  private readonly move: HTMLElement;
  private readonly lit: HTMLElement;
  private readonly callout: HTMLElement;
  private readonly title: HTMLElement;
  private readonly line: HTMLElement;
  /** Seconds the callout still shows (0: none). */
  private left = 0;
  /** The callout last shown (scenarios, tests). */
  last: BeaconCallout | null = null;

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    this.bars = [...this.root.querySelectorAll<HTMLElement>('[data-ui="beacon-bar"]')];
    this.ring = part(this.root, "beacon-ring");
    this.word = part(this.root, "beacon-ring-word");
    this.move = part(this.root, "beacon-move");
    this.lit = part(this.root, "beacon-lit");
    this.callout = part(this.root, "beacon-banner");
    this.title = part(this.root, "beacon-banner-title");
    this.line = part(this.root, "beacon-banner-line");
  }

  /** Show `c` in the middle of the screen for a moment. */
  say(c: BeaconCallout): void {
    this.last = c;
    this.left = CALLOUT_FOR;
    this.title.textContent = c.title;
    this.line.textContent = c.line;
    this.callout.dataset.tone = c.tone;
    this.callout.classList.remove("is-leaving");
    show(this.callout, true);
    replay(this.callout, "is-on");
  }

  /** The panel (null: none — no match of Beacon, or its end's banner is up); `dt` real s since the last frame. */
  render(p: BeaconPanel | null, dt: number): void {
    show(this.root, p !== null);
    if (this.left > 0) {
      this.left -= dt;
      if (this.left <= LEAVING) this.callout.classList.add("is-leaving");
      if (this.left <= 0) show(this.callout, false);
    }
    if (!p) return;
    p.bars.forEach((b, i) => {
      const bar = this.bars[i];
      if (!bar) return;
      this.w.data(bar, "fill", String(Math.round(b.fill * 1000) / 1000));
      this.w.data(bar, "mine", b.mine ? "1" : "");
      this.w.prop(bar, "--team", safeCssColor(b.color) ?? "var(--k-bone)");
      this.w.prop(bar, "--fill", b.fill.toFixed(3));
      const label = `${b.label}: ${b.score}`;
      if (bar.getAttribute("aria-label") !== label) bar.setAttribute("aria-label", label);
    });
    this.w.data(this.ring, "tone", p.ring.tone);
    this.w.text(this.word, p.ring.text);
    this.w.text(this.move, p.move);
    this.w.data(this.move, "urgent", p.urgent ? "1" : "");
    show(this.lit, p.inLight);
  }

  dispose(): void {
    this.root.remove();
  }
}
