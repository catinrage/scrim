/**
 * The stealth instruments on the screen (docs/plan M14 "HUD"; the model is client/looks/mode-stealth.ts, filled by
 * the mode's HUD): printed in the UI kit's family (ui/kit: its tokens, its display face, its gold) at the HUD's own
 * scale.
 *
 * - **The job**, top centre, where the match bar is in other modes: small print over the step in hand in the display
 *   face, and under it one tick per step — done, in hand (gold), to come.
 * - **The alert strip**, across the very top while the guards are roused: red with its clock while the alarm is up —
 *   "they know you are here" —, a quiet gold line once they are only wary.
 * - **The light gem**, bottom centre, for the corner of the eye: a cut stone, dark when the thief is hidden, taking a
 *   cold sheen as light falls on him, and burning gold from the moment he can be seen from across the yard — a change
 *   of colour and a halo, not a level to read. One word under it says the same.
 * - **The loot carried**, beside the gem: a bag and how many.
 *
 * Markup comes from pure functions (tested); the DOM is written only when a value changes.
 */
import type { ModeHudModel } from "../client/looks/mode-huds";
import type { ModeAlert, ModeCameraLock, ModeCarry, ModeGem, ModeObjective } from "../client/looks/mode-stealth";
import { escapeHtml, fromHtml, part, replay, show, Writer } from "./dom";
import { clockText } from "./mode-hud";

/** The gem is drawn in this many steps of light (a step is under what the eye tells apart; fewer writes). */
export const GEM_STEPS = 40;

/**
 * The gem's facets in its 64 × 36 box — an emerald cut: the table in the middle, a step facet on each side, a corner
 * facet at each cut corner — each with how much of the light it takes (it falls from the top left).
 */
export const GEM_FACETS: readonly (readonly [points: string, tone: number])[] = [
  ["18,10 46,10 50,14 50,22 46,26 18,26 14,22 14,14", 0.62],
  ["8,1 56,1 46,10 18,10", 0.92],
  ["1,8 8,1 18,10 14,14", 1],
  ["1,28 1,8 14,14 14,22", 0.78],
  ["56,1 63,8 50,14 46,10", 0.56],
  ["8,35 1,28 14,22 18,26", 0.46],
  ["63,8 63,28 50,22 50,14", 0.36],
  ["56,35 8,35 18,26 46,26", 0.28],
  ["63,28 56,35 46,26 50,22", 0.2],
];
/** Its girdle: the stone's outline. */
const GEM_RIM = "8,1 56,1 63,8 63,28 56,35 8,35 1,28 1,8";

const GEM_SVG = /* html */ `<svg class="st-gem-svg" viewBox="0 0 64 36" aria-hidden="true">${GEM_FACETS.map(([points, tone]) => `<polygon class="st-facet" style="--tone:${tone}" points="${points}"/>`).join("")}<polygon class="st-gem-rim" points="${GEM_RIM}"/><path class="st-gem-glint" d="M19 5l1.1 3.4L23.5 9.5l-3.4 1.1L19 14l-1.1-3.4L14.5 9.5l3.4-1.1z"/></svg>`;

/** A sack tied at its neck (24 × 24). */
const BAG_SVG = /* html */ `<svg class="st-carry-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.2 7.4C8 5.9 8.3 4 9.9 3h4.2c1.6 1 1.9 2.9.7 4.4 3.2 1.9 5.2 5 5.2 8.4 0 3.4-2.6 5.2-8 5.2s-8-1.8-8-5.2c0-3.4 2-6.5 5.2-8.4z"/><path class="st-carry-tie" d="M8.6 7.6h6.8"/></svg>`;

const MARKUP = /* html */ `
<div class="kit stealth" data-ui="stealth">
  <section class="st-alert" data-ui="st-alert" role="status" aria-live="assertive" hidden></section>
  <section class="st-job" data-ui="st-job" aria-label="Objective" hidden></section>
  <section class="st-gem" data-ui="st-gem" aria-label="Light" hidden>
    <div class="st-gem-stone" data-ui="st-gem-stone"><span class="st-gem-halo"></span>${GEM_SVG}</div>
    <p class="k-label st-gem-word" data-ui="st-gem-word"></p>
  </section>
  <p class="st-carry" data-ui="st-carry" hidden></p>
  <p class="st-cam-warn" data-ui="st-cam-warn" role="status" hidden></p>
</div>`;

const two = (n: number): string => String(n).padStart(2, "0");

/** The job's markup: small print with which step it is of how many, the step in hand, a tick per step. */
export function jobHtml(o: ModeObjective): string {
  const now = o.steps.findIndex((s) => s.state === "now");
  const done = o.steps.filter((s) => s.state === "done").length;
  // "02 / 04" while a step is in hand; a job done reads as all of it.
  const at = o.steps.length === 0 ? "" : `<span class="st-job-count">${two(now >= 0 ? now + 1 : done)} / ${two(o.steps.length)}</span>`;
  const ticks = o.steps.length === 0 ? "" : `<ol class="st-steps">${o.steps.map((s) => `<li class="st-step is-${escapeHtml(s.state)}" title="${escapeHtml(s.label)}"></li>`).join("")}</ol>`;
  return `<p class="k-label st-job-eyebrow"><span>${escapeHtml(o.eyebrow)}</span>${at}</p><p class="st-job-line">${escapeHtml(o.line)}</p>${ticks}`;
}

/** The alert strip's markup: its title, its clock when it has one, its line. */
export function alertHtml(a: ModeAlert): string {
  const clock = a.seconds === null ? "" : `<span class="st-alert-clock">${clockText(a.seconds)}</span>`;
  return `<span class="st-alert-title">${escapeHtml(a.title)}</span>${clock}<span class="k-label st-alert-line">${escapeHtml(a.line)}</span>`;
}

/** The loot carried: the bag, how many, what it is. */
export function carryHtml(c: ModeCarry): string {
  return `${BAG_SVG}<span class="st-carry-count">${escapeHtml(String(c.count))}</span><span class="k-label st-carry-label">${escapeHtml(c.label)}</span>`;
}

/** Compact camera-lock / spotted warning indicator markup. */
export function cameraWarnHtml(c: ModeCameraLock): string {
  const pct = Math.round(Math.min(1, Math.max(0, c.level)) * 100);
  return `<span class="st-cam-dot" aria-hidden="true"></span><span class="k-label st-cam-label">${escapeHtml(c.label)}</span><span class="st-cam-pct">${pct}%</span>`;
}

/** The gem's light as it is drawn: in steps (0..1). */
export const gemLit = (g: ModeGem): number => Math.round(Math.min(1, Math.max(0, g.light)) * GEM_STEPS) / GEM_STEPS;

export class StealthHud {
  readonly root: HTMLElement;
  private readonly w = new Writer();
  private readonly p: Record<string, HTMLElement> = {};
  private line = "";
  private seen = false;
  private tone = "";

  constructor(private readonly mount: HTMLElement) {
    this.root = fromHtml(MARKUP);
    mount.append(this.root);
    for (const name of ["st-alert", "st-job", "st-gem", "st-gem-stone", "st-gem-word", "st-carry", "st-cam-warn"]) this.p[name] = part(this.root, name);
  }

  /** Show the mode's instruments now (a mode without them, or none: nothing). */
  render(m: ModeHudModel | null): void {
    this.job(m?.objective);
    this.alert(m?.alert);
    this.gem(m?.gem);
    this.carry(m?.carry);
    this.cameraWarn(m?.cameraLock);
  }

  dispose(): void {
    this.mount.classList.remove("has-alert");
    this.root.remove();
  }

  private job(o: ModeObjective | undefined): void {
    const node = this.p["st-job"]!;
    show(node, !!o);
    if (!o) return;
    this.w.html(node, jobHtml(o));
    // A new step in hand: the line comes up into place.
    if (o.line !== this.line) {
      if (this.line !== "") replay(node, "is-new");
      this.line = o.line;
    }
  }

  private alert(a: ModeAlert | undefined): void {
    const node = this.p["st-alert"]!;
    show(node, !!a);
    // The job steps down under the strip, and so do the sandbox's rule chips (css/stealth.css).
    this.root.classList.toggle("has-alert", !!a);
    this.mount.classList.toggle("has-alert", !!a);
    if (!a) {
      this.tone = "";
      return;
    }
    this.w.data(node, "tone", a.tone);
    this.w.html(node, alertHtml(a));
    // Raised, or stood down: the strip comes in afresh.
    if (a.tone !== this.tone) {
      this.tone = a.tone;
      replay(node, "is-in");
    }
  }

  private gem(g: ModeGem | undefined): void {
    const node = this.p["st-gem"]!;
    show(node, !!g);
    if (!g) {
      this.seen = false;
      return;
    }
    const stone = this.p["st-gem-stone"]!;
    this.w.prop(stone, "--lit", gemLit(g).toFixed(3));
    this.w.data(node, "state", g.seen ? "seen" : "hidden");
    this.w.text(this.p["st-gem-word"]!, g.word);
    // The moment it can be seen: the stone flares once (the eye's corner catches it).
    if (g.seen && !this.seen) replay(stone, "is-flare");
    this.seen = g.seen;
  }

  private carry(c: ModeCarry | undefined): void {
    const node = this.p["st-carry"]!;
    show(node, !!c);
    if (c) this.w.html(node, carryHtml(c));
  }

  private cameraWarn(c: ModeCameraLock | undefined): void {
    const node = this.p["st-cam-warn"]!;
    show(node, !!c);
    if (!c) return;
    this.w.data(node, "state", c.spotted ? "spotted" : "lock");
    this.w.html(node, cameraWarnHtml(c));
  }
}
