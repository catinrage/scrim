/**
 * The ping wheel (client/pinging.ts): opened where the pointer was — a ring with the five pings round it, each its
 * icon and label in its colour ("Enemy here" at the top, then clockwise "Go here", "Defend here", "Need help",
 * "Danger"), the plain ping in the middle — and the one under the pointer lit, with a pointer from the middle toward
 * it. A DOM element built once, moved by a transform; only the lit option's class changes.
 */
import { pingIconSvg, pingLookOf } from "../client/looks/ping-looks";
import { PLAIN_PING, WHEEL, wheelAngle } from "../client/pinging";
import { el, show } from "./dom";

/** Radius of the options' ring (rem). */
const RADIUS_REM = 5.4;

export class PingWheelView {
  readonly root: HTMLElement;
  private readonly options = new Map<string, HTMLElement>();
  private readonly pointer: HTMLElement;
  private lit = "";

  constructor(mount: HTMLElement) {
    this.root = el("div", "pingwheel");
    this.root.setAttribute("aria-hidden", "true");
    this.root.hidden = true;
    this.root.append(el("div", "pingwheel-disc"));
    this.pointer = el("div", "pingwheel-pointer");
    this.root.append(this.pointer);
    WHEEL.forEach((kind, i) => {
      const a = wheelAngle(i);
      const opt = this.option(kind, "pingwheel-opt");
      opt.style.setProperty("--ox", `${(Math.cos(a) * RADIUS_REM).toFixed(3)}rem`);
      opt.style.setProperty("--oy", `${(Math.sin(a) * RADIUS_REM).toFixed(3)}rem`);
      this.root.append(opt);
    });
    const hub = this.option(PLAIN_PING, "pingwheel-hub");
    this.root.append(hub);
    mount.append(this.root);
  }

  /** Show the wheel at (x, y) CSS px with `choice` lit, or hide it (null). */
  render(at: { x: number; y: number } | null, choice: string): void {
    show(this.root, at !== null);
    if (!at) {
      this.lit = "";
      return;
    }
    this.root.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`;
    if (choice === this.lit) return;
    this.options.get(this.lit)?.classList.remove("is-on");
    this.options.get(choice)?.classList.add("is-on");
    this.lit = choice;
    const i = WHEEL.indexOf(choice as (typeof WHEEL)[number]);
    this.pointer.classList.toggle("is-on", i >= 0);
    if (i >= 0) {
      this.pointer.style.transform = `rotate(${wheelAngle(i).toFixed(3)}rad)`;
      this.pointer.style.setProperty("--ping", pingLookOf(choice).color);
    }
  }

  dispose(): void {
    this.root.remove();
  }

  private option(kind: string, cls: string): HTMLElement {
    const look = pingLookOf(kind);
    const opt = el("div", cls);
    opt.dataset.kind = kind;
    opt.style.setProperty("--ping", look.color);
    const icon = el("span", "pingwheel-icon");
    icon.innerHTML = pingIconSvg(look.icon, "pingwheel-svg");
    opt.append(icon, el("span", "pingwheel-label", kind === PLAIN_PING ? "Ping" : look.label));
    this.options.set(kind, opt);
    return opt;
  }
}
