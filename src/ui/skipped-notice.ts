/**
 * The notice of what is off (plan principle 7: fail visible). When an optional shader program failed to build or to
 * draw, the game goes on without its effect (render/renderer-programs.ts, defect E2) — and the player is told, once:
 * a short card under the radar for about 8 seconds as the game starts (or when a program built later in the
 * background fails), which names the effects that are off in the player's words (the renderer's `skippedEffects`)
 * and points to the console, where each failed program has its line. An effect already named is not named again.
 *
 * The model and the markup are pure (`skippedNotice`, `newlySkipped`, `skippedNoticeHtml`: escaped); the view only
 * shows them, in the HUD's layer (`#ui`).
 */
import { el, escapeHtml, replay } from "./dom";

/** How long the notice stays (s). */
export const NOTICE_SECONDS = 8;
/** Its fade out, after that (ms; ui/css/notice.css). */
const LEAVE_MS = 700;
/** Effects named at most (the rest: "and N more"; the console has them all). */
const NAMED = 5;
/** The key that opens the console, in the browser and in the desktop app (desktop/window.ts). */
const CONSOLE_KEY = "F12";

export interface SkippedNoticeModel {
  readonly title: string;
  /** The effects that are off, the first few by name. */
  readonly effects: string;
  /** Why, and where the detail is (the console: `key` opens it). */
  readonly hint: string;
  readonly key: string;
}

/** The notice for these effects (the player's words for what is off); null when nothing is. */
export function skippedNotice(effects: readonly string[]): SkippedNoticeModel | null {
  if (effects.length === 0) return null;
  const named = effects.slice(0, NAMED);
  const more = effects.length - named.length;
  const list = [...named, ...(more > 0 ? [`and ${more} more`] : [])].join(" · ");
  const one = effects.length === 1;
  return {
    title: one ? "An effect is off" : "Some effects are off",
    effects: list.charAt(0).toUpperCase() + list.slice(1),
    hint: `${one ? "Its shader" : "Their shaders"} failed on this GPU. Details in the console`,
    key: CONSOLE_KEY,
  };
}

/** Of `effects`, the ones the player has not been told about yet (`told`), which are then told. */
export function newlySkipped(told: Set<string>, effects: readonly string[]): string[] {
  const fresh = effects.filter((e) => !told.has(e));
  for (const e of fresh) told.add(e);
  return fresh;
}

/** The notice's markup (everything escaped). */
export function skippedNoticeHtml(n: SkippedNoticeModel): string {
  return [
    `<p class="notice-title">${escapeHtml(n.title)}</p>`,
    `<p class="notice-effects">${escapeHtml(n.effects)}</p>`,
    `<p class="notice-hint">${escapeHtml(n.hint)} <kbd>${escapeHtml(n.key)}</kbd></p>`,
  ].join("");
}

export class SkippedNotice {
  readonly root: HTMLElement;
  private readonly told = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The last notice shown (scenarios, the console). */
  last: SkippedNoticeModel | null = null;

  constructor(mount: HTMLElement) {
    this.root = el("aside", "notice");
    this.root.setAttribute("role", "status");
    this.root.hidden = true;
    mount.append(this.root);
  }

  /** Tell the player which of `effects` are off that it has not been told yet; nothing new: nothing is shown. */
  show(effects: readonly string[]): void {
    const model = skippedNotice(newlySkipped(this.told, effects));
    if (!model) return;
    this.last = model;
    const { root } = this;
    root.innerHTML = skippedNoticeHtml(model);
    root.hidden = false;
    root.classList.remove("is-leaving");
    replay(root, "is-shown");
    if (this.timer !== null) clearTimeout(this.timer);
    // A timer, not the animation's end: reduced motion cuts every animation short, and the words must still stay.
    this.timer = setTimeout(() => {
      root.classList.add("is-leaving");
      this.timer = setTimeout(() => {
        root.hidden = true;
        this.timer = null;
      }, LEAVE_MS);
    }, NOTICE_SECONDS * 1000);
  }
}
