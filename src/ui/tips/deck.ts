/**
 * The loading screens' tips (ui/tips/tips.ts), the pure half: which tips a wait shows, in what order, and how a tip
 * prints its keys.
 *
 * - **Which**: a mode that has tips of its own shows only those while it loads (Heist's while Heist loads); any other
 *   wait — the menu, a mode with none, a server not yet answered — shows the general ones (`poolOf`).
 * - **In what order**: each pool goes round in the list's order, from where it was left the last time a wait showed
 *   it (a place of the caller's choosing the first time: a random one on the page, the first on the shot harness's),
 *   so one load after another does not show the same tip again (`TipDeck`).
 * - **Keys**: a tip names an action in braces — `{crouch}` — and prints the key the player has for it now (the first
 *   key of its binding: core/bindings.ts), so a key rebound in the settings shows its new binding; a key no binding
 *   takes is named by its code (`{Backquote}`, the console's) and printed as a key cap prints it (`tipParts`).
 */
import { BINDABLE, FIXED, RESERVED, tokenKind, tokenLabel, tokensOf, type BindableAction, type Bindings } from "../../core/bindings";
import { UNBOUND_LABEL } from "../key-labels";

/** A tip: a sentence or two, true of the game as it is. */
export interface Tip {
  /** Unique, stable: a name, not a number. */
  readonly id: string;
  /** What it says; `{action}` prints that action's key, `{KeyCode}` a fixed key (ui/tips/deck.ts `tipParts`). */
  readonly text: string;
  /** Shown only while one of these modes loads (sim/teams/modes.ts ids); none: a general tip. */
  readonly modes?: readonly string[];
}

/** A piece of a tip as it prints: words, or a key cap. */
export type TipPart = { readonly text: string } | { readonly key: string };

/** A tip stays this long (ms) before the next takes its place, while the wait lasts. */
export const TIP_MS = 6500;

/** The tips a wait for `mode` shows (null: no mode — the menu, a server not yet answered), and the pool's name. */
export function poolOf(tips: readonly Tip[], mode: string | null): { readonly key: string; readonly tips: readonly Tip[] } {
  const own = mode === null ? [] : tips.filter((t) => t.modes?.includes(mode) === true);
  if (own.length > 0) return { key: `mode:${mode}`, tips: own };
  return { key: "general", tips: tips.filter((t) => t.modes === undefined || t.modes.length === 0) };
}

const BRACED = /\{([A-Za-z0-9]+)\}/g;

const isAction = (name: string): name is BindableAction => (BINDABLE as readonly string[]).includes(name);

/** A key no binding takes (the pause's, the console's: core/bindings.ts FIXED, RESERVED), as a key cap prints it. */
function fixedKey(code: string): string | null {
  if (tokenKind(code) !== "key" || !(code in FIXED || RESERVED.has(code))) return null;
  return code === "Escape" ? "Esc" : tokenLabel(code);
}

/** The key printed for `name` (an action, or a fixed key's code) under `bindings`; null: neither. */
export function keyOf(name: string, bindings: Bindings): string | null {
  if (!isAction(name)) return fixedKey(name);
  const key = tokensOf(bindings[name] ?? "").find((t) => tokenKind(t) !== "pad");
  return key === undefined ? UNBOUND_LABEL : tokenLabel(key);
}

/** `text` as it prints under `bindings`: its words, and a key cap for each `{name}` (a name that is no key stays as written). */
export function tipParts(text: string, bindings: Bindings): TipPart[] {
  const out: TipPart[] = [];
  let at = 0;
  for (const m of text.matchAll(BRACED)) {
    const key = keyOf(m[1]!, bindings);
    if (key === null) continue;
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ key });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** The names a tip puts in braces (a test holds every one to a key). */
export const tipNames = (text: string): string[] => [...text.matchAll(BRACED)].map((m) => m[1]!);

/**
 * The tips in turn: each pool goes round from where it was left. `first(n)` picks where a pool of `n` starts the first
 * time it is shown (0 … n − 1).
 */
export class TipDeck {
  private readonly at = new Map<string, number>();

  constructor(
    readonly tips: readonly Tip[],
    private readonly first: (count: number) => number = () => 0,
  ) {}

  /** The next tip of `mode`'s pool, with its place in it (1-based) and the pool's size; null: the pool is empty. */
  next(mode: string | null): { readonly tip: Tip; readonly index: number; readonly count: number } | null {
    const pool = poolOf(this.tips, mode);
    const n = pool.tips.length;
    if (n === 0) return null;
    const last = this.at.get(pool.key);
    const i = last === undefined ? Math.min(n - 1, Math.max(0, Math.floor(this.first(n)))) : (last + 1) % n;
    this.at.set(pool.key, i);
    return { tip: pool.tips[i]!, index: i + 1, count: n };
  }
}
