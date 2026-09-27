/**
 * Per-track debug helpers, exposed as `window.__echo.ext.<track>` for the shot
 * harness and the console (e.g. `__echo.ext.effects.explode(20, 10)`). A track
 * registers its helpers from its own system's attach(), so nobody edits
 * client/debug.ts to add one.
 */
export type DebugHelpers = Readonly<Record<string, (...args: never[]) => unknown>>;

const EXT: Record<string, DebugHelpers> = {};

/** The live registry (debug.ts exposes it as `__echo.ext`). */
export const DEBUG_EXT: Readonly<Record<string, DebugHelpers>> = EXT;

/** Add (or replace) a track's helpers under `__echo.ext[track]`. */
export function registerDebug(track: string, helpers: DebugHelpers): void {
  EXT[track] = helpers;
}
