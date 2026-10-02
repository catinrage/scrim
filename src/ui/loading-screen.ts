/**
 * The loading screen's progress (load performance). Its markup is the page's own (src/index.html, in the kit's print:
 * ui/css/loading.css), on screen before any script runs; this writes the step being done ("Building Dust Valley…",
 * "Compiling shaders 12/40…"), a quieter detail under it (the shader being compiled) and fills the bar — never
 * backwards — then takes the screen away once the first frame is drawn. The first time a machine prepares the
 * shaders it says so (`firstTime`: client/boot/shader-history.ts). The texts are pure (`shaderStep`, `loadFraction`).
 */

/** What the loading states say under their progress the first time a machine prepares the shaders: a heading, a sentence. */
export const FIRST_TIME = { heading: "First start", text: "The shaders are being prepared for this machine. That happens once: the next start takes seconds." } as const;

/** Of the bar: the steps before the shaders (the map, the world), then the shaders' share. */
const BEFORE_SHADERS = 0.25;

/** The shader step's text: how many of those the first frame asked for are built so far. */
export function shaderStep(ready: number, wanted: number): string {
  if (wanted <= 0) return "Compiling shaders…";
  if (ready >= wanted) return "Drawing the first frame…";
  return `Compiling shaders ${ready}/${wanted}…`;
}

/** How far the load has come (0..1): `before` of the steps before the shaders done, then the shaders built. */
export function loadFraction(before: number, ready: number, wanted: number): number {
  const shaders = wanted > 0 ? Math.min(1, ready / wanted) : 0;
  return Math.min(1, Math.max(0, before) * BEFORE_SHADERS + shaders * (1 - BEFORE_SHADERS) * 0.98);
}

export class LoadingScreen {
  private fraction = 0;
  private readonly bar: HTMLElement | null;
  private readonly note: HTMLElement | null;
  private readonly detail: HTMLElement | null;
  private readonly first: HTMLElement | null;

  constructor(private readonly root: HTMLElement | null) {
    this.bar = root?.querySelector<HTMLElement>(".loading-bar") ?? null;
    this.note = root?.querySelector<HTMLElement>(".loading-note") ?? null;
    this.detail = root?.querySelector<HTMLElement>(".loading-detail") ?? null;
    this.first = root?.querySelector<HTMLElement>(".loading-first") ?? null;
  }

  /** The shaders are being prepared for the first time on this machine (or not): the screen says so. */
  firstTime(on: boolean): void {
    if (this.first && this.first.hidden === on) this.first.hidden = !on;
  }

  /** The step being done, how far the whole load has come (0..1, never backwards) and an optional detail. */
  show(step: string, fraction: number, detail = ""): void {
    this.fraction = Math.max(this.fraction, Math.min(1, fraction));
    if (this.note && this.note.textContent !== step) this.note.textContent = step;
    if (this.detail && this.detail.textContent !== detail) this.detail.textContent = detail;
    this.bar?.style.setProperty("--progress", this.fraction.toFixed(3));
  }

  hide(): void {
    this.root?.setAttribute("hidden", "");
  }
}
