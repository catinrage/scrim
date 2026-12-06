/**
 * Is this a Dev build (`bun run dev`, `bun run build:dev`, `bun run desktop:build:dev`, or `--checks`) vs the Main
 * public release (`bun run build`, `bun run desktop:build`)?
 *
 * Main production releases define `globalThis.SCRIM_DEV` as `false` (tools/build-info.ts `devDefine`): they include
 * the full multiplayer/server/replays/console experience and core Modes + shipped Scenarios + Custom Games, while
 * hiding experimental dev-only modes (`Base War`, `Shardfall`). Dev builds and the local dev server set `DEV = true`
 * (pass `?main` on the dev server URL to preview the Main build without rebuilding).
 */

declare global {
  /** Defined by a bundle as `true` (dev/check build) or `false` (Main release); undefined on the dev server and in tests. */
  var SCRIM_DEV: boolean | undefined;
}

/** The page's address asks to preview the Main release on the dev server (bundles decide at build time). */
const mainAsked = (): boolean => typeof location !== "undefined" && new URLSearchParams(location.search).has("main");

/** This is a Dev build (experimental modes and dev tools enabled). Main production releases set `SCRIM_DEV = false`. */
export const DEV: boolean = globalThis.SCRIM_DEV === true || (globalThis.SCRIM_DEV === undefined && !mainAsked());
