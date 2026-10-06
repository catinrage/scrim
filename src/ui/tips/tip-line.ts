/**
 * A tip on a loading screen (ui/tips/tips.ts; its look ui/css/tips.css): a note in the page's margin, under a hairline
 * of its own — "Tip" in small gold print and its place in the pool, the sentence in the text face, each key it names
 * as a key cap printed with the player's own binding. It changes every few seconds while the wait lasts
 * (`TIP_MS`): the tip goes out, the next comes in.
 *
 * Every wait the player sees has one: the page's first loading screen (ui/loading-screen.ts), the curtain between two
 * worlds (ui/shell/curtain.ts), the join screen while a server is asked or a game started (ui/shell/join-screen.ts).
 * They share one deck (ui/tips/deck.ts), so one load after another goes on through the tips.
 *
 * It never speaks to a screen reader by itself (the screens' own status does), and on the shot harness's page, or for
 * a player who asked for less motion, nothing moves: a tip is simply replaced (the harness's never is).
 */
import type { Bindings } from "../../core/bindings";
import { el } from "../dom";
import { prefersReducedMotion } from "../kit/transitions";
import { TIP_MS, tipParts, type TipDeck } from "./deck";

/** A tip goes out in this long (ms; ui/css/tips.css has the same) before the next comes in. */
export const TIP_SWAP_MS = 240;

export interface TipLineOptions {
  /** The page's deck: whose turn it is. */
  readonly deck: TipDeck;
  /** The player's bindings now (client/config: `SettingsHost.bindings`). */
  bindings(): Bindings;
  /** The shot harness's page: one tip, and it stays. */
  readonly still: boolean;
}

const two = (n: number): string => String(n).padStart(2, "0");

export class TipLine {
  readonly root: HTMLElement;
  private readonly count: HTMLElement;
  private readonly text: HTMLElement;
  /** Whose tips show: a mode's (null: the general ones); undefined: none — it is down. */
  private mode: string | null | undefined = undefined;
  private timer: ReturnType<typeof setInterval> | null = null;
  private swap: ReturnType<typeof setTimeout> | null = null;

  constructor(
    parent: HTMLElement,
    private readonly o: TipLineOptions,
  ) {
    const root = (this.root = el("aside", "tip"));
    root.hidden = true;
    root.setAttribute("aria-label", "Tip");
    root.setAttribute("aria-live", "off");
    const head = el("p", "tip-head k-label k-label--gold");
    this.count = el("span", "tip-count");
    head.append(el("span", "", "Tip"), this.count);
    this.text = el("p", "tip-text");
    root.append(head, this.text);
    parent.append(root);
  }

  /** Is a tip up? */
  get showing(): boolean {
    return this.mode !== undefined && !this.root.hidden;
  }

  /** The tips of `mode` (null: the general ones), one after another until `stop`; the same again changes nothing. */
  start(mode: string | null): void {
    if (this.mode === mode) return;
    this.stop();
    this.mode = mode;
    if (!this.print()) return;
    this.root.hidden = false;
    if (!this.o.still) this.timer = setInterval(() => this.turn(), TIP_MS);
  }

  /** No more tips: it goes. */
  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    if (this.swap !== null) clearTimeout(this.swap);
    this.timer = this.swap = null;
    this.mode = undefined;
    this.root.hidden = true;
    this.root.classList.remove("is-out");
  }

  /** The next tip: the one up goes out, then the next comes in (at once, for a player who asked for less motion). */
  private turn(): void {
    if (this.mode === undefined || this.swap !== null) return;
    if (prefersReducedMotion()) {
      this.print();
      return;
    }
    this.root.classList.add("is-out");
    this.swap = setTimeout(() => {
      this.swap = null;
      this.print();
      this.root.classList.remove("is-out");
    }, TIP_SWAP_MS);
  }

  /** Print the deck's next tip for the mode; false: it has none. */
  private print(): boolean {
    const next = this.o.deck.next(this.mode ?? null);
    if (!next) return false;
    this.root.dataset.tip = next.tip.id;
    this.count.textContent = `${two(next.index)} / ${two(next.count)}`;
    // (The kit's own key caps — `k-key` — are never relabelled by the HUD: these print the binding already.)
    const parts = tipParts(next.tip.text, this.o.bindings()).map((p) => ("key" in p ? el("kbd", "k-key tip-key", p.key) : p.text));
    this.text.replaceChildren(...parts);
    return true;
  }
}
