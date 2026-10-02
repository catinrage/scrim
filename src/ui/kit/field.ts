/**
 * The UI kit's field (fields.css `.k-field`): one setting on one line — its
 * label in small print, what it is set to in the display face, and between
 * them the control its kind asks for:
 *
 *   step    a value stepped through, its two arrows at the line's end (as
 *           the option row: option.ts) — a preset, a mode, a kit
 *   switch  on or off: the kit's switch at the line's end (toggle.ts)
 *   range   a number: the kit's slider along the line (slider.ts)
 *
 * Like every control of the kit it shows what it is told (`render`) and
 * reports the pointer: over it, a click (a step on; a switch flipped), an
 * arrow's click, a drag along the slider. The screen that owns it keeps the
 * focus and the value.
 */
import { el } from "../dom";
import { setFocusMark } from "./button";
import { KitSlider } from "./slider";
import { KitToggle } from "./toggle";

export type FieldKind = "step" | "switch" | "range";

export interface FieldView {
  readonly label: string;
  /** Its value as print: "High", "On", "80 %". */
  readonly value: string;
  /** `step`: a step back and a step on are possible. */
  readonly less?: boolean;
  readonly more?: boolean;
  /** `switch`: it is on. */
  readonly on?: boolean;
  /** `range`: how far along its track the value is (0..1). */
  readonly fraction?: number;
  /** Not what it is by default: a small mark beside the label says so. */
  readonly changed?: boolean;
  /** A rule of the match (not the player's own): the label says so. */
  readonly tag?: string;
  /** A small picture of the value, before it (trusted markup: an SVG made from data); "": none. A row with one stands taller. */
  readonly figure?: string;
}

export interface FieldHandlers {
  point(): void;
  /** A step back (−1) or on (1): an arrow's click, a click on a stepped value. */
  step(dir: 1 | -1): void;
  /** A switch flipped. */
  press(): void;
  /** A slider pressed on, or dragged to, this far along its track (0..1). */
  drag(fraction: number): void;
}

/** How far a new value slides in (em of the value), and for how long (ms). */
const SLIDE = { from: 0.3, ms: 140 } as const;

export class KitField {
  readonly root: HTMLElement;
  private readonly label: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly value: HTMLElement;
  private readonly slider: KitSlider | null = null;
  private readonly toggle: KitToggle | null = null;
  private readonly less: HTMLButtonElement | null = null;
  private readonly more: HTMLButtonElement | null = null;
  /** The value's picture (made when a view first has one), and its markup as last written. */
  private figure: HTMLElement | null = null;
  private drawn = "";
  private readonly box: HTMLElement;
  private shown = "";

  constructor(
    readonly kind: FieldKind,
    handlers: FieldHandlers,
  ) {
    this.root = el("div", `k-field k-field--${kind}`);
    this.root.setAttribute("role", "group");
    this.root.tabIndex = -1;
    const head = el("span", "k-field-label k-label");
    this.label = el("span");
    this.tag = el("span", "k-field-tag");
    head.append(this.label, this.tag);
    const box = (this.box = el("span", "k-field-value"));
    this.value = el("span");
    box.append(this.value);
    this.root.append(head);
    if (kind === "range") {
      this.slider = new KitSlider({ point: () => handlers.point(), drag: (f) => handlers.drag(f) });
      this.root.append(this.slider.root, box);
    } else if (kind === "switch") {
      this.toggle = new KitToggle({ point: () => handlers.point(), press: () => handlers.press() });
      this.root.append(box, this.toggle.root);
    } else {
      this.less = this.arrow(-1, "Back");
      this.more = this.arrow(1, "On");
      this.root.append(box, this.less, this.more);
    }
    this.root.addEventListener("pointermove", () => handlers.point());
    this.root.addEventListener("click", (e) => {
      if (kind === "range") return;
      // (A click on the switch itself is the switch's to report: once is enough.)
      if (kind === "switch") return e.target instanceof Element && e.target.closest(".k-toggle") ? undefined : handlers.press();
      const arrow = e.target instanceof Element ? e.target.closest<HTMLButtonElement>(".k-chev") : null;
      if (arrow?.disabled) return;
      handlers.step(arrow === this.less ? -1 : 1);
    });
  }

  /** Print the field; `dir`: the way its value was just stepped (it slides in from there), 0: no motion. */
  render(view: FieldView, dir: 1 | -1 | 0 = 0): void {
    if (this.label.textContent !== view.label) this.label.textContent = view.label;
    const tag = view.tag ?? "";
    if (this.tag.textContent !== tag) this.tag.textContent = tag;
    this.tag.hidden = tag === "";
    this.root.classList.toggle("is-changed", view.changed === true);
    this.root.setAttribute("aria-label", `${view.label}: ${view.value}`);
    if (this.less) this.less.disabled = view.less === false;
    if (this.more) this.more.disabled = view.more === false;
    this.draw(view.figure ?? "");
    this.slider?.render({ fraction: view.fraction ?? 0, label: view.label, text: view.value });
    this.toggle?.render({ on: view.on === true, label: view.label });
    if (view.value === this.shown) return;
    this.shown = view.value;
    this.value.textContent = view.value;
    if (dir !== 0 && this.kind === "step" && typeof this.value.animate === "function") {
      this.value.animate([{ opacity: 0, transform: `translateX(${dir * SLIDE.from}em)` }, { opacity: 1, transform: "none" }], { duration: SLIDE.ms, easing: "cubic-bezier(0.16, 1, 0.3, 1)" });
    }
  }

  setFocus(on: boolean): void {
    setFocusMark(this.root, on);
  }

  /** The value's picture, before the value (written only when it changes). */
  private draw(figure: string): void {
    if (figure === this.drawn) return;
    this.drawn = figure;
    if (figure !== "" && !this.figure) {
      this.figure = el("i", "k-field-figure");
      this.figure.setAttribute("aria-hidden", "true");
      this.box.prepend(this.figure);
    }
    if (this.figure) this.figure.innerHTML = figure;
    this.root.classList.toggle("has-figure", figure !== "");
  }

  private arrow(dir: 1 | -1, name: string): HTMLButtonElement {
    const b = el("button", "k-chev");
    b.type = "button";
    b.tabIndex = -1;
    b.dataset.dir = String(dir);
    b.setAttribute("aria-label", name);
    return b;
  }
}
