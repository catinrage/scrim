/**
 * The notice of what is off (plan principle 7: fail visible). When an optional shader program failed to build or to
 * draw, the game goes on without its effect (render/renderer-programs.ts, defect E2) — and the player is told, once:
 * one of the kit's toasts (ui/kit/toast.ts) for about 8 seconds as the game starts (or when a program built later in
 * the background fails), which names the effects that are off in the player's words (the renderer's
 * `skippedEffects`) and points to the console, where each failed program has its line. An effect already named is
 * not named again.
 *
 * The model is pure (`skippedNotice`, `newlySkipped`, `skippedToast`); the toasts show it — the page's own, over
 * whatever screen is up: the menu, a match, the pause menu.
 */
import type { KitToasts, Toast } from "./kit/toast";

/** How long the notice stays (s). */
export const NOTICE_SECONDS = 8;
/** Effects named at most (the rest: "and N more"; the console has them all). */
const NAMED = 5;
/** The key that opens the game's console (ui/console), where each effect that is off and each failed program has its line. */
const CONSOLE_KEY = "`";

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

/** The notice as one of the kit's toasts: a warning (its stroke is the alarm's), its text the toast's own to escape. */
export function skippedToast(n: SkippedNoticeModel): Toast {
  return { title: n.title, text: n.effects, hint: n.hint, key: n.key, seconds: NOTICE_SECONDS, alarm: true };
}

export class SkippedNotice {
  private readonly told = new Set<string>();
  /** The last notice shown (scenarios, the console). */
  last: SkippedNoticeModel | null = null;

  /** `toasts`: where it is shown (the page's); `log`: where each effect that is off gets its line (the game's log). */
  constructor(
    private readonly toasts: Pick<KitToasts, "show">,
    private readonly log?: (line: string) => void,
  ) {}

  /** Tell the player which of `effects` are off that it has not been told yet; nothing new: nothing is shown. */
  show(effects: readonly string[]): void {
    const fresh = newlySkipped(this.told, effects);
    const model = skippedNotice(fresh);
    if (!model) return;
    this.last = model;
    this.toasts.show(skippedToast(model));
    for (const effect of fresh) this.log?.(`${effect.charAt(0).toUpperCase()}${effect.slice(1)} is off: its shader failed on this GPU.`);
  }
}
