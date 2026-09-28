/**
 * Form controls in Sonic Sense's style (thin sliders with a glowing thumb,
 * pill switches, keycap-like segmented buttons, steppers), each bound to a
 * value by a getter and a setter. `sync()` pulls the current values back in
 * when a panel opens or something else changed them (the debug API).
 */
import { el, paintSlider } from "./dom";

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
  /** Small print under the buttons. */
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

let uid = 0;
const slug = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function slider(spec: SliderSpec): Control {
  const id = `ui-slider-${++uid}`;
  const node = el("div", "field field--slider");
  const head = el("label", "field-head");
  head.htmlFor = id;
  const name = el("span", "field-label", spec.label);
  const value = el("span", "field-value");
  head.append(name, value);
  const input = el("input");
  input.type = "range";
  input.id = id;
  input.min = String(spec.min);
  input.max = String(spec.max);
  input.step = String(spec.step);
  input.dataset.control = slug(spec.label);
  node.append(head, input);
  const sync = () => {
    const v = spec.get();
    input.value = String(v);
    value.textContent = spec.format(v);
    paintSlider(input);
  };
  input.addEventListener("input", () => {
    spec.set(Number(input.value));
    sync();
  });
  sync();
  return { node, key: slug(spec.label), sync };
}

export function toggle(spec: ToggleSpec): Control {
  const node = el("label", "field field--toggle");
  const text = el("span", "field-text");
  text.append(el("span", "field-label", spec.label));
  if (spec.note) text.append(el("span", "field-note", spec.note));
  const input = el("input");
  input.type = "checkbox";
  input.dataset.control = slug(spec.label);
  node.append(text, input);
  const sync = () => {
    input.checked = spec.get();
    node.classList.toggle("is-on", input.checked);
  };
  input.addEventListener("change", () => {
    spec.set(input.checked);
    sync();
  });
  sync();
  return { node, key: slug(spec.label), sync };
}

export function choice<T>(spec: ChoiceSpec<T>): Control {
  const node = el("div", "field field--choice");
  node.setAttribute("role", "radiogroup");
  node.setAttribute("aria-label", spec.label);
  node.append(el("span", "field-label", spec.label));
  const row = el("div", "segmented");
  const buttons = spec.options.map((o) => {
    const b = el("button", "segment", o.label);
    b.type = "button";
    b.dataset.control = `${slug(spec.label)}-${o.key ?? slug(o.label)}`;
    b.addEventListener("click", () => {
      spec.set(o.value);
      sync();
    });
    row.append(b);
    return b;
  });
  node.append(row);
  if (spec.note) node.append(el("span", "field-note", spec.note));
  const sync = () => {
    const v = spec.get();
    spec.options.forEach((o, i) => {
      const on = o.value === v;
      buttons[i]!.classList.toggle("is-on", on);
      buttons[i]!.setAttribute("aria-checked", String(on));
    });
  };
  sync();
  return { node, key: slug(spec.label), sync };
}

export function stepper(spec: StepperSpec): Control {
  const node = el("div", "field field--stepper");
  const name = el("span", "field-label", spec.label);
  if (spec.color) node.style.setProperty("--team", spec.color);
  const less = el("button", "step-button", "−");
  const count = el("span", "step-count");
  const more = el("button", "step-button", "+");
  less.type = more.type = "button";
  less.dataset.control = `${slug(spec.label)}-remove`;
  more.dataset.control = `${slug(spec.label)}-add`;
  less.setAttribute("aria-label", `Remove from ${spec.label}`);
  more.setAttribute("aria-label", `Add to ${spec.label}`);
  const box = el("span", "stepper");
  box.append(less, count, more);
  node.append(name, box);
  const sync = () => {
    const n = spec.get();
    count.textContent = String(n);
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
  return { node, key: slug(spec.label), sync };
}

/** A titled group of controls. */
export function group(title: string, controls: readonly Control[], className = ""): HTMLElement {
  const box = el("fieldset", `group ${className}`.trim());
  box.append(el("legend", "group-title", title));
  for (const c of controls) box.append(c.node);
  return box;
}

export const percent = (v: number): string => `${Math.round(v * 100)} %`;
