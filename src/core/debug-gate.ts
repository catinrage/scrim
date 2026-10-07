/**
 * Is this build one with the debug harness (docs/plan track S.1: no debug interface in a production page)? A release
 * — the production bundle (`bun run build`: tools/build-game.ts) and the desktop app made of it — defines
 * `globalThis.SCRIM_DEBUG_API` as false, and what stands behind it is cut out of the bundle: `window.__scrim` and its
 * helpers (src/main.ts, client/debug.ts, client/debug-ext.ts), the page's server taking its harness's pokes
 * (server/policy.ts `harness`: client/listen.ts). A check build (the bundle the desktop checks package:
 * `bun tools/build.ts --checks`) defines it as true; the dev server, the tests and the tools define nothing, and have
 * the harness.
 *
 * Fixed when the bundle is made: no address, setting or console line of a page turns it on — the bundler writes the
 * word into the code (a page that sets the global itself changes nothing: the code no longer reads it).
 *
 * Where the harness's code is to be cut out, test `globalThis.SCRIM_DEBUG_API !== false` there, as written (the bundler
 * folds that expression, not a constant imported from here: `DEBUG_API` is for what only needs the answer).
 */

declare global {
  /** Defined by a bundle as `true` or `false` (see the header); undefined anywhere else. */
  var SCRIM_DEBUG_API: boolean | undefined;
}

/** The debug harness is in this build (see the header). */
export const DEBUG_API: boolean = globalThis.SCRIM_DEBUG_API !== false;
