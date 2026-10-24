/**
 * Is this the demo build (the itch.io demo: `bun run build:demo`)? A demo lists only the games marked for it
 * (client/looks/mode-huds.ts `ModeMenu.demo`, in that order: ui/shell/games.ts), offers no Join a server, Host a game
 * or Replays (ui/shell/model.ts), keeps the console's key to itself (ui/console/console.ts) and says "Demo" on its
 * version line. Nothing is taken out of the code: every other build is the whole game.
 *
 * Fixed when the bundle is made, as the debug harness is (core/debug-gate.ts): the bundler writes
 * `globalThis.SCRIM_DEMO` into the code (tools/build-info.ts `demoDefine`). Where nothing defines it — the dev
 * server — `?demo` on the page's address shows the demo, to try it without a build.
 */

declare global {
  /** Defined by a bundle as `true` or `false` (see the header); undefined anywhere else. */
  var SCRIM_DEMO: boolean | undefined;
}

/** The page's address asks for the demo (the dev server alone: a bundle has decided already). */
const asked = (): boolean => typeof location !== "undefined" && new URLSearchParams(location.search).has("demo");

/** This is the demo build (see the header). */
export const DEMO: boolean = globalThis.SCRIM_DEMO === true || (globalThis.SCRIM_DEMO === undefined && asked());
