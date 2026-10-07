/**
 * The watch bar's timeline (ui/css/viewer.css `.spectate-track`): the
 * kit's slider grown the width of the screen — a hairline with a gold stroke
 * for the head, gold up to it — and over the line the marks of what happened:
 * a kill a short tick, a turn of the match (its end, its start, a heist's
 * alarm) a taller one in gold. The pointer over it is told the time there,
 * and what the tick it rests on stands for.
 *
 * Like every control of the kit it shows what it is told (`render`,
 * `setTicks`) and reports the pointer: where along the track it pressed,
 * dragged to and let go. Whoever owns it turns that into a place for the head.
 */
import { el, Writer } from "../dom";
import type { TrackTick } from "./model";

export interface TimelineView {
  /** How far along the track the head is — or is on its way to —, 0..1. */
  readonly fraction: number;
  /** The head is on its way there (a jump under way). */
  readonly seeking: boolean;
  /** The time at the head, and the length, for a reader: "0:42 of 4:12". */
  readonly text: string;
}

export type DragPhase = "start" | "move" | "end";

export interface TimelineHandlers {
  /** The pointer pressed on (`start`), dragged to (`move`) or let go at (`end`) this far along the track (0..1). */
  drag(fraction: number, phase: DragPhase): void;
  /** What the pointer over this far along the track is told: the time there, and a mark's words. */
  tip(fraction: number): string;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export class Timeline {
  readonly root: HTMLElement;
  private readonly track: HTMLElement;
  private readonly marks: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly writer = new Writer();
  private dragging = false;
  private last = 0;
  private ticked = "";

  constructor(private readonly handlers: TimelineHandlers) {
    this.root = el("div", "spectate-track");
    this.root.setAttribute("role", "slider");
    this.root.setAttribute("aria-label", "Timeline");
    this.root.setAttribute("aria-valuemin", "0");
    this.root.setAttribute("aria-valuemax", "100");
    this.root.tabIndex = -1;
    this.track = el("span", "spectate-rail");
    this.marks = el("span", "spectate-marks");
    this.tip = el("span", "spectate-tip k-label");
    this.tip.hidden = true;
    this.track.append(this.marks, el("i", "spectate-fill"), el("i", "spectate-head"), this.tip);
    this.root.append(this.track);
    this.root.addEventListener("pointermove", (e) => {
      const at = this.at(e);
      this.say(at);
      if (this.dragging) this.drag(at, "move");
    });
    this.root.addEventListener("pointerleave", () => {
      if (!this.dragging) this.tip.hidden = true;
    });
    this.root.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      // The drag is the track's until the button comes up, wherever the pointer goes.
      this.root.setPointerCapture?.(e.pointerId);
      this.root.classList.add("is-dragging");
      const at = this.at(e);
      this.say(at);
      this.drag(at, "start");
    });
    const end = (): void => {
      if (!this.dragging) return;
      this.dragging = false;
      this.root.classList.remove("is-dragging");
      this.tip.hidden = true;
      this.handlers.drag(this.last, "end");
    };
    this.root.addEventListener("pointerup", end);
    this.root.addEventListener("pointercancel", end);
    this.root.addEventListener("lostpointercapture", end);
  }

  /** The pointer has the head (pressed on the track, not yet let go). */
  get held(): boolean {
    return this.dragging;
  }

  /** The marks of what is watched, as ticks on the track (written when they change: a tape's are its own for its life). */
  setTicks(ticks: readonly TrackTick[]): void {
    const key = ticks.map((t) => `${t.at.toFixed(4)}${t.turn ? "t" : "k"}${t.n}`).join(",");
    if (key === this.ticked) return;
    this.ticked = key;
    this.marks.replaceChildren(
      ...ticks.map((t) => {
        const tick = el("i", t.turn ? "spectate-mark spectate-mark--turn" : t.n > 1 ? "spectate-mark is-many" : "spectate-mark");
        tick.style.setProperty("--at", t.at.toFixed(4));
        return tick;
      }),
    );
  }

  render(view: TimelineView): void {
    const f = clamp01(view.fraction);
    this.writer.prop(this.root, "--at", f.toFixed(4));
    const now = String(Math.round(f * 100));
    if (this.root.getAttribute("aria-valuenow") !== now) this.root.setAttribute("aria-valuenow", now);
    if (this.root.getAttribute("aria-valuetext") !== view.text) this.root.setAttribute("aria-valuetext", view.text);
    if (this.root.classList.contains("is-seeking") !== view.seeking) this.root.classList.toggle("is-seeking", view.seeking);
  }

  private drag(fraction: number, phase: DragPhase): void {
    this.last = fraction;
    this.handlers.drag(fraction, phase);
  }

  /** The line of print over the pointer: the time there, and what its tick stands for. */
  private say(fraction: number): void {
    this.writer.prop(this.tip, "--at", fraction.toFixed(4));
    this.writer.text(this.tip, this.handlers.tip(fraction));
    if (this.tip.hidden) this.tip.hidden = false;
  }

  /** How far along the track the pointer is (the rail's own box: its ends are the timeline's). */
  private at(e: { clientX: number }): number {
    const box = this.track.getBoundingClientRect();
    return box.width > 0 ? clamp01((e.clientX - box.left) / box.width) : 0;
  }
}
