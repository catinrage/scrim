/**
 * Form rows for the panels that lay themselves out (the sandbox panel and
 * its pickers): the UI kit's parts — its slider, its switch, its choice, its
 * chevrons (ui/kit) — each on a row with its label, bound to a value by a
 * getter and a setter. `sync()` pulls the current values back in when a panel
 * opens or something else changed them (the debug API, the settings page).
 *
 * A panel walks the DOM's own focus (ui/focus.ts: the arrows, a gamepad's
 * d-pad), so here every part can take it: a switch and a chevron are buttons,
 * a choice's chosen option is its stop, and a slider takes it itself and
 * steps when it is told to (`STEP_EVENT`).
 *
 * Each control is named for the scenarios and the console (`data-control`):
 * its label as a slug, a choice's options by theirs ("weather-storm").
 */
import { el, safeCssColor } from "./dom";
import { STEP_EVENT } from "./focus";
import { KitChoice } from "./kit/choice";
import { KitSlider } from "./kit/slider";
import { KitToggle } from "./kit/toggle";

export interface Bound<T> {
  get(): T;
  set(value: T): void;
}

export interface SliderSpec extends Bound<number> {
  label: string;
  min: number;
  max: number;
  step: number;
  /** Readout beside the label (e.g. "80 %", "18:00"). */
  format(value: number): string;
}

export interface ToggleSpec extends Bound<boolean> {
  label: string;
  /** Small print under the label. */
  note?: string;
}

export interface ChoiceSpec<T> extends Bound<T> {
  label: string;
  /** Small print under the options. */
  note?: string;
  /** `key` names the option's data-control when its label has no letters (e.g. "½×"). */
  options: readonly { value: T; label: string; key?: string }[];
}

export interface StepperSpec {
  label: string;
  /** CSS colour of the label (team). */
  color?: string;
  get(): number;
  min: number;
  max: number;
  add(): void;
  remove(): void;
}

/** A control's element plus how to refresh it from its value. */
export interface Control {
  readonly node: HTMLElement;
  readonly key: string;
  sync(): void;
}

/** A key press or a d-pad tap moves a slider by this share of its range, on its step. */
const NUDGE_SHARE = 1 / 24;

export const slug = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const round = (v: number): number => Math.round(v * 1e6) / 1e6;

/** `v` within the slider's range, on its step. */
export function snapped(v: number, spec: Pick<SliderSpec, "min" | "max" | "step">): number {
  const step = spec.step > 0 ? spec.step : 0;
  const on = step > 0 ? spec.min + Math.round((v - spec.min) / step) * step : v;
  return round(Math.min(spec.max, Math.max(spec.min, on)));
}

/** How far one step of the keyboard moves a slider: a twenty-fourth of its range, on its step, never less than one. */
export function nudgeBy(spec: Pick<SliderSpec, "min" | "max" | "step">): number {
  const span = spec.max - spec.min;
  const step = spec.step > 0 ? spec.step : span * NUDGE_SHARE;
  return Math.max(step, Math.round((span * NUDGE_SHARE) / step) * step);
}

export function slider(spec: SliderSpec): Control {
  const key = slug(spec.label);
  const node = el("div", "field field--slider");
  const head = el("div", "field-head");
  const value = el("span", "field-value");
  head.append(el("span", "field-label k-label", spec.label), value);
  const write = (v: number): void => {
    const to = snapped(v, spec);
    if (to !== spec.get()) spec.set(to);
    sync();
  };
  const part = new KitSlider({ point: () => {}, drag: (fraction) => write(spec.min + fraction * (spec.max - spec.min)) });
  const root = part.root;
  root.tabIndex = 0;
  root.dataset.control = key;
  // (For whoever drives it by its value — a scenario — and not by the pointer: what its track's ends are.)
  root.dataset.min = String(spec.min);
  root.dataset.max = String(spec.max);
  root.addEventListener(STEP_EVENT, (e) => write(spec.get() + ((e as CustomEvent<number>).detail < 0 ? -1 : 1) * nudgeBy(spec)));
  node.append(head, root);
  const sync = (): void => {
    const v = spec.get();
    const text = spec.format(v);
    const span = spec.max - spec.min;
    part.render({ fraction: span > 0 ? (v - spec.min) / span : 0, label: spec.label, text });
    if (value.textContent !== text) value.textContent = text;
  };
  sync();
  return { node, key, sync };
}

export function toggle(spec: ToggleSpec): Control {
  const key = slug(spec.label);
  const node = el("div", "field field--toggle");
  const text = el("span", "field-text");
  text.append(el("span", "field-label k-label", spec.label));
  if (spec.note) text.append(el("span", "field-note", spec.note));
  const flip = (): void => {
    spec.set(!spec.get());
    sync();
  };
  const part = new KitToggle({ point: () => {}, press: flip });
  part.root.tabIndex = 0;
  part.root.dataset.control = key;
  node.append(text, part.root);
  // The whole row flips it (the switch's own click is the switch's to report: once is enough).
  node.addEventListener("click", (e) => {
    if (!(e.target instanceof Element && e.target.closest(".k-toggle"))) flip();
  });
  const sync = (): void => {
    const on = spec.get();
    part.render({ on, label: spec.label });
    node.classList.toggle("is-on", on);
  };
  sync();
  return { node, key, sync };
}

export function choice<T>(spec: ChoiceSpec<T>): Control {
  const key = slug(spec.label);
  const node = el("div", "field field--choice");
  node.append(el("span", "field-label k-label", spec.label));
  const part = new KitChoice({
    point: () => {},
    pick: (i) => {
      const option = spec.options[i];
      if (!option) return;
      spec.set(option.value);
      sync();
    },
  });
  node.append(part.root);
  if (spec.note) node.append(el("span", "field-note", spec.note));
  const labels = spec.options.map((o) => o.label);
  const sync = (): void => {
    const v = spec.get();
    part.render({ options: labels, at: spec.options.findIndex((o) => o.value === v), label: spec.label });
    part.options.forEach((b, i) => {
      const o = spec.options[i]!;
      b.dataset.control ??= `${key}-${o.key ?? slug(o.label)}`;
    });
  };
  sync();
  return { node, key, sync };
}

export function stepper(spec: StepperSpec): Control {
  const key = slug(spec.label);
  const node = el("div", "field field--stepper");
  const safeColor = safeCssColor(spec.color);
  if (safeColor) node.style.setProperty("--team", safeColor);
  const arrow = (dir: 1 | -1, name: string, what: string): HTMLButtonElement => {
    const b = el("button", "k-chev");
    b.type = "button";
    b.dataset.dir = String(dir);
    b.dataset.control = `${key}-${name}`;
    b.setAttribute("aria-label", what);
    return b;
  };
  const less = arrow(-1, "remove", `Remove from ${spec.label}`);
  const count = el("span", "step-count");
  const more = arrow(1, "add", `Add to ${spec.label}`);
  const box = el("span", "stepper");
  box.append(less, count, more);
  node.append(el("span", "field-label k-label", spec.label), box);
  const sync = (): void => {
    const n = spec.get();
    const text = String(n);
    if (count.textContent !== text) count.textContent = text;
    less.disabled = n <= spec.min;
    more.disabled = n >= spec.max;
  };
  less.addEventListener("click", () => {
    spec.remove();
    sync();
  });
  more.addEventListener("click", () => {
    spec.add();
    sync();
  });
  sync();
  return { node, key, sync };
}

/** A titled group of controls: its title in the kit's small gold print, on a rule. */
export function group(title: string, controls: readonly Control[], className = ""): HTMLElement {
  const box = el("fieldset", `group ${className}`.trim());
  box.append(el("legend", "group-title k-label k-label--gold", title));
  for (const c of controls) box.append(c.node);
  return box;
}

export const percent = (v: number): string => `${Math.round(v * 100)} %`;
