/**
 * The keys the game prints follow the bindings (docs/plan/milestones/shell.md
 * SH.4: "keys shown elsewhere in the game — hints, HUD key caps — follow the
 * bindings"). Every hint and every key cap in the HUD names an action by the
 * key it has at first ("[E] Pick up", the reminder's W A S D): that key's
 * label stands for the action. Once the player gives the action another key,
 * the label printed is that key's — `keyLabels` is the list of what changed,
 * `formatKeys` (ui/dom.ts) prints a hint through it, `relabelKeys` goes over
 * the key caps already on the page.
 *
 * Only the game's own keys are touched: the kit's menus print their own
 * (`.k-key`: Enter, Esc, the arrows — never rebound) and are left alone.
 * A key that is no action's at first ("Esc", "Wheel") is printed as written.
 */
import { BINDABLE, CONTEXT, DEFAULT_BINDINGS, tokenKind, tokenLabel, tokensOf, type BindableAction, type Bindings } from "../core/bindings";

/** What to print instead of an action's first key's label, by that label ("E" → "F"); a label not in it is printed as it is. */
export type KeyLabels = ReadonlyMap<string, string>;

/** Nothing rebound: every label as written. */
export const NO_KEY_LABELS: KeyLabels = new Map();

/** What an action with no key prints. */
export const UNBOUND_LABEL = "—";

/** The label of the first key (or mouse button, or wheel step) among an action's tokens: what a keyboard's player presses. "" when it has none. */
function firstKeyLabel(tokens: string): string {
  const key = tokensOf(tokens).find((t) => tokenKind(t) !== "pad");
  return key === undefined ? "" : tokenLabel(key);
}

/**
 * The labels that changed, for `bindings`: for every action whose first key is no longer the one it had at first, that
 * key's label → the label of the key it has now (`UNBOUND_LABEL` when it has none).
 */
export function keyLabels(bindings: Bindings): KeyLabels {
  const out = new Map<string, string>();
  for (const action of BINDABLE) {
    // (An action of a context of its own shares its first key with one of play's — the spectator's next with fire —:
    // what prints it asks for its key by the action, ui/spectate-bar.ts, and play's hints keep theirs.)
    if (CONTEXT[action] !== undefined) continue;
    const first = firstKeyLabel(DEFAULT_BINDINGS[action]);
    if (first === "") continue;
    const now = firstKeyLabel(bindings[action] ?? "") || UNBOUND_LABEL;
    if (now !== first) out.set(first, now);
  }
  return out;
}

/** What a key cap of `action` prints now, for `bindings`: its first key's label (`UNBOUND_LABEL` when it has none). */
export const actionKey = (bindings: Bindings, action: BindableAction): string => firstKeyLabel(bindings[action] ?? "") || UNBOUND_LABEL;

/** The label to print for `label` (a key as a hint writes it). */
export const keyLabel = (label: string, labels: KeyLabels): string => labels.get(label) ?? label;

/** A key cap's own label, kept on it the first time it is relabelled (`data-key`), so it can be printed afresh each time. */
const ownLabel = (cap: HTMLElement): string => (cap.dataset.key ??= cap.textContent ?? "");

/**
 * Print the key caps under `root` (`<kbd>`, the kit's own left out) through `labels`: each shows the key its action
 * has now. Safe to repeat: a cap remembers the label it was written with.
 */
export function relabelKeys(root: ParentNode, labels: KeyLabels): void {
  for (const cap of root.querySelectorAll<HTMLElement>("kbd")) {
    if (cap.classList.contains("k-key")) continue;
    const text = keyLabel(ownLabel(cap), labels);
    if (cap.textContent !== text) cap.textContent = text;
  }
}
