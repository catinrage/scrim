/**
 * The DOM's own focus, for the panels that still walk it (the sandbox panel,
 * the take-control picker: ui/game-ui.ts gives them the arrows and a gamepad's
 * d-pad): the controls that can take it, the next one round, and a step on
 * the one that has it — a kit slider or choice (ui/kit) by its own step, a
 * native range by a twentieth of it.
 *
 * The kit's screens keep their focus in a model instead (ui/kit/README.md).
 */

/** Buttons, inputs and the kit's sliders that can take focus in `root`, in order. */
export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("button, input, .k-slider")].filter((n) => !(n as HTMLButtonElement).disabled && n.tabIndex >= 0 && n.offsetParent !== null);
}

/** Slider steps per full range for a key press or a d-pad tap. */
const NUDGE_STEPS = 24;

/** What a kit control hears when it is to step by itself (the panels' sliders listen for it). */
export const STEP_EVENT = "kit:step";

/**
 * ← / → (or the d-pad) on a focused control: a slider moves by a step of its own (a kit slider is told to, a native
 * range moves by 1/24 of its range, snapped to its step, firing "input" as a drag does); in a choice the next option
 * is focused and chosen. Returns false for anything else.
 */
export function nudge(node: HTMLElement, dir: 1 | -1): boolean {
  if (node.classList.contains("k-slider")) {
    node.dispatchEvent(new CustomEvent(STEP_EVENT, { detail: dir }));
    return true;
  }
  if (node instanceof HTMLInputElement && node.type === "range") {
    const min = Number(node.min);
    const max = Number(node.max);
    const step = Number(node.step) || 1;
    const by = Math.max(step, Math.round((max - min) / NUDGE_STEPS / step) * step);
    const value = Math.min(max, Math.max(min, Number(node.value) + dir * by));
    if (value === Number(node.value)) return true;
    node.value = String(value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  // A choice that acts at once (the game mode: it starts another match) is pressed, never nudged into.
  const row = node.closest(".k-choice, .segmented");
  if (!row || row.closest("[data-no-nudge]")) return false;
  const options = [...row.querySelectorAll<HTMLElement>(".k-seg, .segment")];
  const next = options[options.indexOf(node) + dir];
  if (next) {
    next.focus({ preventScroll: false });
    next.click();
  }
  return true;
}

/** Move focus by `dir` through `root`'s controls (wrapping). */
export function moveFocus(root: HTMLElement, dir: 1 | -1): void {
  const items = focusables(root);
  if (items.length === 0) return;
  const idx = items.indexOf(document.activeElement as HTMLElement);
  const next = items[(idx + dir + items.length) % items.length]!;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: "nearest" });
}
