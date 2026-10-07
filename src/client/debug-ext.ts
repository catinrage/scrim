/**
 * Per-track debug helpers, exposed as `window.__scrim.ext.<track>` for the shot
 * harness and the checks (e.g. `__scrim.ext.effects.explode(20, 10)`), in a build
 * with the debug harness alone (src/core/debug-gate.ts). A track
 * registers its helpers from its own system's attach(), so nobody edits
 * client/debug.ts to add one.
 *
 * The helpers read the match they were registered in — its sim, its systems —
 * so they are the match's: what a game's systems register as it is built is
 * collected for it (`collectDebug`) and taken out again as it ends, and
 * `__scrim.ext` never holds a helper of a match that is gone. Whoever
 * registers outside a game (the page's `perf`, the shell's own) keeps the
 * release `registerDebug` returns.
 */
import { debugAction, type DebugArgs, type DebugOp, type DebugResult } from "../sim/debug-ops";
import { requestOf, type ClientContext } from "./system";

export type DebugHelpers = Readonly<Record<string, (...args: never[]) => unknown>>;

const EXT: Record<string, DebugHelpers> = {};

/** The live registry (debug.ts exposes it as `__scrim.ext`). */
export const DEBUG_EXT: Readonly<Record<string, DebugHelpers>> = EXT;

/** The registrations being collected for an owner (`collectDebug`), the innermost last: only while its call runs. */
const collecting: Map<string, DebugHelpers>[] = [];

/** Take `track`'s helpers out, if they are still `helpers` (a later registration of the track is another owner's). */
function unregister(track: string, helpers: DebugHelpers): void {
  if (EXT[track] === helpers) delete EXT[track];
}

const NOTHING = (): void => {};

/**
 * Add (or replace) a track's helpers under `__scrim.ext[track]`. Returns the way to take them out again. In a build
 * without the debug harness (a release: src/core/debug-gate.ts) nothing is kept: there is no `__scrim` to reach them.
 */
export function registerDebug(track: string, helpers: DebugHelpers): () => void {
  if (globalThis.SCRIM_DEBUG_API === false) return NOTHING;
  EXT[track] = helpers;
  collecting.at(-1)?.set(track, helpers);
  return () => unregister(track, helpers);
}

/**
 * Run `fn` and return the way to take out every helper registered while it ran: a game's, as it builds and attaches
 * its systems (client/game.ts). A track someone else has registered since is left alone.
 */
export function collectDebug(fn: () => void): () => void {
  const mine = new Map<string, DebugHelpers>();
  collecting.push(mine);
  try {
    fn();
  } finally {
    collecting.pop();
  }
  return () => {
    for (const [track, helpers] of mine) unregister(track, helpers);
    mine.clear();
  };
}

/**
 * What a helper answers: the value itself where the match is stepped in this page, and a promise of it where its
 * server is elsewhere — its answer comes with the server's word. `await` reads either (so a scenario's
 * `page.evaluate` does).
 */
export type Answered<T> = T | Promise<T>;

/**
 * Run one of the sim's debug operations (sim/debug-ops.ts) from a helper: the `debug` action, asked through the
 * context like everything the client asks of the sim, and what it answered — at once from a match stepped in this
 * page (an operation that throws there throws here), as a promise from a server elsewhere (`Answered`).
 */
export function debugOp<K extends DebugOp>(ctx: Pick<ClientContext, "dispatch" | "request">, op: K, ...args: DebugArgs<K>): Answered<DebugResult<K>> {
  let known = false;
  let result: DebugResult<K> | undefined;
  let failed: string | undefined;
  let later: { readonly resolve: (value: DebugResult<K>) => void; readonly reject: (why: Error) => void } | null = null;
  requestOf(ctx)(debugAction(op, ...args), (answer, error) => {
    known = true;
    result = answer as DebugResult<K>;
    failed = error;
    if (!later) return;
    if (error !== undefined) later.reject(new Error(error));
    else later.resolve(answer as DebugResult<K>);
  });
  if (known) {
    if (failed !== undefined) throw new Error(failed);
    return result as DebugResult<K>;
  }
  return new Promise<DebugResult<K>>((resolve, reject) => (later = { resolve, reject }));
}

