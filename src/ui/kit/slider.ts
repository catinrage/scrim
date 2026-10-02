/**
 * The UI kit's slider (fields.css `.k-slider`): a ruled track with a gold
 * stroke for its thumb — a volume, a scale, an hour. Like every control of
 * the kit it shows what it is told (`render`) and reports the pointer: over
 * it, and where along the track it pressed or dragged to (0..1). Whoever
 * owns it turns that into a value, and gives the keyboard's and the gamepad's
 * steps to it by itself.
 */
import { el } from "../dom";
import { setFocusMark } from "./button";

export interface SliderView {
  /** How far along the track the value is, 0..1. */
  readonly fraction: number;
  /** What it sets, and its value as print, for a reader: "Master", "80 %". */
  readonly label: string;
  readonly text: string;
  readonly disabled?: boolean;
}

export interface SliderHandlers {
  point(): void;
  /** The pointer pressed on, or dragged to, this far along the track (0..1). */
  drag(fraction: number): void;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export class KitSlider {
  readonly root: HTMLElement;
  private readonly track: HTMLElement;
  private shown = -1;
  private dragging = false;

  constructor(private readonly handlers: SliderHandlers) {
    this.root = el("div", "k-slider");
    this.root.setAttribute("role", "slider");
    this.root.setAttribute("aria-valuemin", "0");
    this.root.setAttribute("aria-valuemax", "100");
    this.root.tabIndex = -1;
    this.track = el("span", "k-slider-track");
    this.track.append(el("i", "k-slider-fill"), el("i", "k-slider-thumb"));
    this.root.append(this.track);
    this.root.addEventListener("pointermove", (e) => {
      if (this.dragging) this.handlers.drag(this.at(e));
      else this.handlers.point();
    });
    this.root.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || this.root.classList.contains("is-disabled")) return;
      this.dragging = true;
      // The drag is the slider's until the button comes up, wherever the pointer goes.
      this.root.setPointerCapture?.(e.pointerId);
      this.root.classList.add("is-dragging");
      this.handlers.drag(this.at(e));
    });
    const end = (): void => {
      this.dragging = false;
      this.root.classList.remove("is-dragging");
    };
    this.root.addEventListener("pointerup", end);
    this.root.addEventListener("pointercancel", end);
    this.root.addEventListener("lostpointercapture", end);
  }

  render(view: SliderView): void {
    const f = clamp01(view.fraction);
    if (f !== this.shown) {
      this.shown = f;
      this.root.style.setProperty("--k-fill", f.toFixed(4));
      this.root.setAttribute("aria-valuenow", String(Math.round(f * 100)));
    }
    this.root.setAttribute("aria-label", view.label);
    this.root.setAttribute("aria-valuetext", view.text);
    this.root.classList.toggle("is-disabled", view.disabled === true);
  }

  setFocus(on: boolean): void {
    setFocusMark(this.root, on);
  }

  /** How far along the track the pointer is (the track's own box: its ends are the range's). */
  private at(e: { clientX: number }): number {
    const box = this.track.getBoundingClientRect();
    return box.width > 0 ? clamp01((e.clientX - box.left) / box.width) : 0;
  }
}
