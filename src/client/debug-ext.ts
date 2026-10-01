/**
 * Per-track debug helpers, exposed as `window.__scrim.ext.<track>` for the shot
 * harness and the console (e.g. `__scrim.ext.effects.explode(20, 10)`). A track
 * registers its helpers from its own system's attach(), so nobody edits
 * client/debug.ts to add one.
 */
import { debugAction, type DebugArgs, type DebugOp, type DebugResult } from "../sim/debug-ops";
import type { ClientContext } from "./system";

export type DebugHelpers = Readonly<Record<string, (...args: never[]) => unknown>>;

const EXT: Record<string, DebugHelpers> = {};

/** The live registry (debug.ts exposes it as `__scrim.ext`). */
export const DEBUG_EXT: Readonly<Record<string, DebugHelpers>> = EXT;

/** Add (or replace) a track's helpers under `__scrim.ext[track]`. */
export function registerDebug(track: string, helpers: DebugHelpers): void {
  EXT[track] = helpers;
}

/**
 * Run one of the sim's debug operations (sim/debug-ops.ts) from a helper: the `debug` action, dispatched through the
 * context like everything the client asks of the sim, and what it answered (the local sim takes it at once).
 */
export function debugOp<K extends DebugOp>(ctx: Pick<ClientContext, "dispatch">, op: K, ...args: DebugArgs<K>): DebugResult<K> {
  return ctx.dispatch(debugAction(op, ...args)) as DebugResult<K>;
}

