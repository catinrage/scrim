/**
 * Nightfall's own instruments on the HUD (css/nightfall.css), beside what the generic mode bar says
 * (client/looks/mode-hud-nightfall.ts: the survivors left, the Hollow, the time until dawn):
 *
 * - **the sky**, under the bar: a strip from dusk to dawn — the evening's last red, the night's black, the grey of first
 *   light — with the moon on it where the night is now, the hour beside it ("23:40"), and the wake marked;
 * - **the call**, at the top centre under the sky: what the night says to everyone, a moment large — "The Hollow wake",
 *   "Ada has turned", "Dawn" —, in the UI kit's print (its display face, its bone, a hairline), and gone;
 * - **the rise**, at the centre for a fallen player: "You rise Hollow in 3", "Back from the dark in 5".
 *
 * Markup comes from pure functions (tested); the DOM is written only when a value changes. What moves, moves by
 * transform and opacity.
 */
import { escapeHtml, fromHtml, part, show, Writer } from "./dom";

/** The sky strip: how much of the night has passed (0 dusk .. 1 dawn), the hour as printed, where the wake falls (0..1). */
export interface NightSkyModel {
  readonly share: number;
  readonly hour: string;
  readonly wake: number;
  /** The Hollow are awake. */
  readonly awake: boolean;
}

/** A call: a small line over a large one, in a tone (`turn`: someone turned; `wake`, `dawn`, `fallen`, `night`). */
export interface NightCall {
  readonly eyebrow: string;
  readonly title: string;
  readonly tone: string;
  /** Its colour (a side's CSS), or "": the kit's bone. */
  readonly color: string;
}

/** A fallen player's wait: what it comes back as, and in how long (s). */
export interface NightRise {
  readonly text: string;
  readonly seconds: number;
}

export interface NightHudModel {
  readonly sky: NightSkyModel | null;
  readonly call: NightCall | null;
  readonly rise: NightRise | null;
}

/** "19:30", "05:30": an hour of the clock (0..24) as a watch shows it. */
export function hourText(hour: number): string {
  const h = ((hour % 24) + 24) % 24;
  const m = Math.floor((h - Math.floor(h)) * 60 + 1e-6);
  return `${String(Math.floor(h)).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

const pct = (v: number): string => `${(Math.min(1, Math.max(0, v)) * 100).toFixed(2)}%`;

/** The sky strip's markup: the strip, the wake's mark, the moon where the night is, the hour. */
export function skyHtml(m: NightSkyModel): string {
  return (
    `<span class="nf-sky-end">Dusk</span>` +
    `<span class="nf-sky-strip"><span class="nf-sky-wake${m.awake ? " is-past" : ""}" style="left:${pct(m.wake)}"></span>` +
    `<span class="nf-sky-moon" style="left:${pct(m.share)}"></span></span>` +
    `<span class="nf-sky-end">Dawn</span><span class="nf-sky-hour">${escapeHtml(m.hour)}</span>`
  );
}

/** The call's markup. */
export function callHtml(c: NightCall): string {
  const color = c.color ? ` style="--nf-tone:${escapeHtml(c.color)}"` : "";
  return `<p class="nf-call-eyebrow">${escapeHtml(c.eyebrow)}</p><p class="nf-call-title"${color}>${escapeHtml(c.title)}</p>`;
}

/** The rise's markup: what it comes back as, and the seconds left (counting up to the next whole one). */
export function riseHtml(r: NightRise): string {
  return `${escapeHtml(r.text)} <span class="nf-rise-count">${Math.max(0, Math.ceil(r.seconds - 1e-9))}</span>`;
}

const MARKUP = /* html */ `
<section class="kit nightfall" data-ui="nightfall" aria-label="The night">
  <div class="nf-sky" data-ui="nf-sky" hidden></div>
  <div class="nf-call" data-ui="nf-call" aria-live="polite" hidden></div>
  <p class="nf-rise" data-ui="nf-rise" hidden></p>
</section>`;

export class NightfallHud {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly sky: HTMLElement;
  private readonly call: HTMLElement;
  private readonly rise: HTMLElement;
  /** The call shown last (a new one replays its entrance). */
  private shown: NightCall | null = null;

  constructor(mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    this.sky = part(this.root, "nf-sky");
    this.call = part(this.root, "nf-call");
    this.rise = part(this.root, "nf-rise");
  }

  render(m: NightHudModel | null): void {
    show(this.root, m !== null);
    if (!m) return;
    show(this.sky, m.sky !== null);
    if (m.sky) this.w.html(this.sky, skyHtml(m.sky));
    show(this.call, m.call !== null);
    if (m.call && m.call !== this.shown) {
      this.w.data(this.call, "tone", m.call.tone);
      this.w.html(this.call, callHtml(m.call));
      // Its entrance again, for a call that follows another at once.
      this.call.classList.remove("is-new");
      void this.call.offsetWidth;
      this.call.classList.add("is-new");
    }
    this.shown = m.call;
    show(this.rise, m.rise !== null);
    if (m.rise) this.w.html(this.rise, riseHtml(m.rise));
  }

  dispose(): void {
    this.root.remove();
  }
}
