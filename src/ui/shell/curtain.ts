/**
 * The curtain between two worlds (docs/plan/milestones/shell.md SH.3; the
 * session's `CurtainPort`, client/session/session.ts): ink over everything
 * while one match ends and the next is made, and on it — in the kit's print —
 * where the player is going and how far the making has come.
 *
 *   closing   the ink comes down over whatever shows (the menu, a match)
 *   closed    nothing shows through: the worlds are swapped behind it; the
 *             card says what is being made, and a hairline fills as it goes
 *   opening   the ink lifts over the new world, which comes up out of black
 *   open      gone: the page is the world's
 *
 * The programs are built already, so the wait is short — but it is honest: the
 * step and the rule are read from what is really waited for (the level's
 * distance field on a big map, a shader a backend is still building), once a
 * frame while it is down. It stays down at least a moment (`CURTAIN.hold`),
 * so the card reads as a beat of the transition, not a flicker. When what is
 * waited for is the shaders, prepared for the first time on this machine, it
 * says so (as the page's first loading screen does: ui/loading-screen.ts).
 *
 * While it is down a tip shows in the page's margin, the match's mode's own
 * when it has some (ui/tips/tip-line.ts), and changes every few seconds.
 *
 * It is the page's (one element for its life), and it never takes the
 * keyboard: nobody has the input while it is down.
 */
import type { CurtainPort, LoadProgress } from "../../client/session/session";
import type { WorldLabel } from "../../client/session/spec";
import { el, Writer } from "../dom";
import { prefersReducedMotion } from "../kit/transitions";
import { FIRST_TIME } from "../loading-screen";
import { TipLine, type TipLineOptions } from "../tips/tip-line";

export const CURTAIN = {
  /** The ink comes down in this long, and lifts in this long (ms; ui/css/curtain.css has the same). */
  close: 320,
  open: 460,
  /** Down at least this long (ms) before it lifts. */
  hold: 380,
} as const;

type State = "open" | "closing" | "closed" | "opening";

export interface CurtainOptions {
  /** How far the world being made has come (the session's). */
  progress(): LoadProgress;
  /** The shot harness's page: nothing waits and nothing moves — it is closed and open again at once. */
  readonly still: boolean;
  /** The tips shown while it is down (none: no tips). */
  readonly tips?: Omit<TipLineOptions, "still">;
}

export class Curtain implements CurtainPort {
  readonly root: HTMLElement;
  private readonly note: HTMLElement;
  private readonly title: HTMLElement;
  private readonly step: HTMLElement;
  private readonly detail: HTMLElement;
  /** The first time this machine prepares the shaders: said under the step (ui/css/loading.css). */
  private readonly first: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly tip: TipLine | null;
  private readonly writer = new Writer();
  private state: State = "open";
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When it finished coming down (performance.now() ms). */
  private closedAt = 0;
  /** The rule never runs backwards while it is down. */
  private shown = 0;
  private polling = false;
  /** Debug (`hold`): a closing waits, down, for the word to go on. */
  private held = false;
  private waiting: (() => void) | null = null;

  constructor(
    parent: HTMLElement,
    private readonly o: CurtainOptions,
  ) {
    const root = (this.root = el("div", "kit curtain"));
    root.id = "curtain";
    root.dataset.state = this.state;
    root.setAttribute("role", "status");
    root.setAttribute("aria-live", "polite");
    root.inert = true;
    // The page's crop marks, as on the menu: the same sheet, another page of it.
    const marks = el("div", "curtain-marks");
    for (const corner of ["tl", "tr", "bl", "br"]) marks.append(el("i", `shell-mark shell-mark--${corner}`));
    const card = el("div", "curtain-card");
    this.note = el("p", "curtain-note k-label k-label--gold");
    this.title = el("p", "curtain-title");
    const rule = el("i", "curtain-rule");
    this.fill = el("i", "curtain-fill");
    rule.append(this.fill);
    this.step = el("p", "curtain-step k-label");
    this.detail = el("p", "curtain-detail k-label k-label--dim");
    this.first = el("p", "curtain-first");
    this.first.append(el("b", "", FIRST_TIME.heading), FIRST_TIME.text);
    this.first.hidden = true;
    card.append(this.note, this.title, rule, this.step, this.detail, this.first);
    root.append(marks, card);
    this.tip = o.tips ? new TipLine(root, { ...o.tips, still: o.still }) : null;
    parent.append(root);
  }

  /** Is anything of the page showing through (false while it is down)? */
  get clear(): boolean {
    return this.state === "open";
  }

  close(label: WorldLabel, done: () => void): void {
    this.cancel();
    this.writer.text(this.note, label.note);
    this.writer.text(this.title, label.title);
    // (A tip of the mode being made, or a general one: a new one each time it comes down.)
    if (this.state === "open" || this.state === "opening") this.tip?.stop();
    this.tip?.start(label.mode ?? null);
    this.shown = 0;
    this.print();
    const go = (): void => {
      this.print();
      if (this.held) this.waiting = done;
      else done();
    };
    const down = (): void => {
      this.closedAt = performance.now();
      this.set("closed");
      go();
    };
    if (this.instant) {
      this.set("closed");
      this.closedAt = performance.now() - CURTAIN.hold;
      go();
      return;
    }
    // Down already (a world asked for while the last was still under it): nothing to wait for.
    if (this.state === "closed") return down();
    this.set("closing");
    this.poll();
    this.timer = setTimeout(down, CURTAIN.close);
  }

  open(then: () => void = () => {}): void {
    this.cancel();
    const lift = (): void => {
      then();
      if (this.instant) return this.set("open");
      this.set("opening");
      this.timer = setTimeout(() => this.set("open"), CURTAIN.open);
    };
    const left = this.instant ? 0 : CURTAIN.hold - (performance.now() - this.closedAt);
    if (left <= 0) lift();
    else this.timer = setTimeout(lift, left);
  }

  /**
   * Debug (the shot harness's stills, the console): held, a curtain that comes down stays down — the world behind is
   * not swapped — until it is let go; so the loading state can be looked at.
   */
  hold(on: boolean): void {
    this.held = on;
    if (on) return;
    const go = this.waiting;
    this.waiting = null;
    go?.();
  }

  /** Nothing animates: the shot harness's page, or a player who asked for less motion. */
  private get instant(): boolean {
    return this.o.still || prefersReducedMotion();
  }

  private set(state: State): void {
    this.state = state;
    if (state === "open") this.tip?.stop();
    this.root.dataset.state = state;
    this.root.classList.toggle("is-still", this.instant);
  }

  private cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  /** While it is down: what is waited for, once a frame. */
  private poll(): void {
    if (this.polling || typeof requestAnimationFrame !== "function") return;
    this.polling = true;
    const frame = (): void => {
      if (this.state === "open" || this.state === "opening") {
        this.polling = false;
        return;
      }
      this.print();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  private print(): void {
    const p = this.o.progress();
    this.shown = Math.max(this.shown, Math.min(1, Math.max(0, p.fraction)));
    this.writer.text(this.step, p.step);
    this.writer.text(this.detail, p.detail);
    if (this.first.hidden === (p.first === true)) this.first.hidden = p.first !== true;
    this.writer.prop(this.fill, "--progress", this.shown.toFixed(3));
  }
}
