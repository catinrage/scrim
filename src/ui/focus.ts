/**
 * The DOM's own focus, for the panels that still walk it (the sandbox panel,
 * the take-control picker: ui/game-ui.ts gives them the arrows and a gamepad's
 * d-pad): the controls that can take it, the next one round, and a step on
 * the one that has it — a kit slider or choice (ui/kit, on ui/form.ts's rows)
 * by its own step.
 *
 * The kit's screens keep their focus in a model instead (ui/kit/README.md).
 */

/** The buttons, inputs and kit sliders that can take the focus in `root`, in order: a choice's one stop is its chosen option. */
export function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("button, input, .k-slider")].filter((n) => !(n as HTMLButtonElement).disabled && n.tabIndex >= 0 && n.offsetParent !== null);
}

/** What a kit control hears when it is to step by itself (ui/form.ts: a panel's slider listens for it). */
export const STEP_EVENT = "kit:step";

/**
 * ← / → (or the d-pad) on a focused control: a slider steps by itself (it is told to); in a choice the next option
 * takes the focus and is chosen — or only takes the focus, where a pick acts at once (the game mode: it starts
 * another match; `data-no-nudge`), so Space, Enter or a click picks it. Returns false for anything else.
 */
export function nudge(node: HTMLElement, dir: 1 | -1): boolean {
  if (node.classList.contains("k-slider")) {
    node.dispatchEvent(new CustomEvent(STEP_EVENT, { detail: dir }));
    return true;
  }
  const row = node.closest(".k-choice");
  if (!row) return false;
  const options = [...row.querySelectorAll<HTMLElement>(".k-seg")];
  const next = options[options.indexOf(node) + dir];
  if (next) {
    next.focus({ preventScroll: false });
    if (!row.closest("[data-no-nudge]")) next.click();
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
