/**
 * Package the desktop app for Windows x64, from WSL (`bun run desktop:build`, which bundles the game first):
 *
 *  1. the app's own files staged in release/stage (desktop/stage.ts): the main process and the window's preload,
 *     each bundled into one file, stamped with the game's build number (dist/build.json: the app's log and its
 *     boot check say which build it is);
 *  2. the game's bundle (dist/, `bun run build`) copied in as release/stage/game/;
 *  3. the icon (desktop/icon.ts, from assets/branding) downscaled into release/icon/scrim.ico: the exe's, and
 *     beside it in resources\ for the window and the shortcuts; the third-party notices of the game's build
 *     (dist/THIRD-PARTY-NOTICES.md) beside it too — and the server program (release/server/scrim-server.exe,
 *     `bun run server:build`: what the app hosts a game with, desktop/host.ts);
 *  4. @electron/packager: Electron for win32-x64 (downloaded once into ~/.cache/electron) around the stage (as an
 *     asar) → release/Scrim-win32-x64/Scrim.exe. No Wine: the exe's icon and details are written by resedit;
 *  5. what was packaged, held to the list of what ships (tools/shipped.ts): Electron's own files, the app's asar,
 *     the icon, the notices and the server program — and Electron's and Chromium's licences, without which it is
 *     not a release.
 *
 * `bun run desktop:install` then puts it on Windows (desktop/install.ts); `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64
 * bun run desktop:check` boots it without installing it (desktop/boot-check.ts).
 *
 * The app's name (args.ts APP_NAME) is everything Windows and Electron call it by: the exe and the packaged folder
 * (windows.ts), the exe's details, and `productName` — which Electron names the profile folder after (%APPDATA%\Scrim).
 * Whose it is — the exe's company name and its copyright line — is package.json's `author` (tools/copyright.ts).
 */
import { packager } from "@electron/packager";
import { rm } from "node:fs/promises";
import { SERVER_DIR, SERVER_EXE } from "../server/program";
import { buildLabel, parseBuild } from "../src/core/build-info";
import { BUILD_FILE, readPackage } from "../tools/build-info";
import { NOTICES_FILE } from "../tools/notices";
import { filesUnder, lacking, PACKAGE_FILES, PACKAGE_REQUIRED, refuseStrangers } from "../tools/shipped";
import { decodePng } from "../tools/png";
import { APP_NAME, ICON_FILE } from "./args";
import { ICON_SOURCE, iconIco } from "./icon";
import { LEGACY_PACKAGED_DIR } from "./legacy";
import { exeDetails, stageApp } from "./stage";
import { CHECK_PACKAGED_DIR, PACKAGED_DIR } from "./windows";

/**
 * `--checks`: package a check app instead (`bun run desktop:build:check`) — the game's check build (dist-check/,
 * `bun tools/build.ts --checks`: the debug harness in its page, what the desktop checks drive) into
 * release/check/Scrim-win32-x64. Never installed: a release is what players get (src/core/debug-gate.ts).
 */
const checks = process.argv.includes("--checks");
const DIST = checks ? "dist-check" : "dist";
const STAGE = checks ? "release/stage-check" : "release/stage";
const OUT = checks ? "release/check" : "release";
const PACKAGED = checks ? CHECK_PACKAGED_DIR : PACKAGED_DIR;
const ICON_DIR = "release/icon";
const ICON = `${ICON_DIR}/${ICON_FILE}`;

/** Say why there is nothing to package, and stop. */
function giveUp(why: string): never {
  console.error(why);
  process.exit(1);
}

// The game's build, by its number: what the app is stamped with.
const build = parseBuild(await Bun.file(`${DIST}/${BUILD_FILE}`).text().catch(() => null));
if (!build) giveUp(`no ${DIST}/${BUILD_FILE}: bundle the game first (\`bun run build\`${checks ? " --checks" : ""}; \`bun run desktop:build${checks ? ":check" : ""}\` does both)`);
const SERVER = `${SERVER_DIR}/${SERVER_EXE}`;
if (!(await Bun.file(SERVER).exists())) giveUp(`no ${SERVER}: build the server program first (\`bun run server:build\`; \`bun run desktop:build\` does all of it)`);
const electronVersion = ((await Bun.file("node_modules/electron/package.json").json()) as { version: string }).version;
const { author } = await readPackage();

// What earlier builds left: the stage, the icon, and what was packaged under the app's old name.
for (const stale of [STAGE, ICON_DIR, LEGACY_PACKAGED_DIR]) await rm(stale, { recursive: true, force: true });
await stageApp(STAGE, DIST, build, checks).catch((err: unknown) => {
  for (const log of err instanceof AggregateError ? err.errors : []) console.error(log);
  giveUp(err instanceof Error ? err.message : String(err));
});
await Bun.write(ICON, iconIco(decodePng(new Uint8Array(await Bun.file(ICON_SOURCE).arrayBuffer()))));

await packager({
  dir: STAGE,
  out: OUT,
  name: APP_NAME,
  platform: "win32",
  arch: "x64",
  electronVersion,
  overwrite: true,
  asar: true,
  prune: false,
  icon: ICON,
  extraResource: [ICON, `${DIST}/${NOTICES_FILE}`, SERVER],
  ...exeDetails(build, author),
  quiet: true,
});
const packaged = await filesUnder(PACKAGED);
try {
  refuseStrangers(PACKAGED, packaged, PACKAGE_FILES);
} catch (err) {
  giveUp(err instanceof Error ? err.message : String(err));
}
const lacks = lacking(packaged, PACKAGE_REQUIRED);
if (lacks.length > 0) giveUp(`${PACKAGED} lacks ${lacks.join(", ")}: the app, the notices, and the licences of what it is built on must be in it`);
const size = (await Bun.$`du -sm ${PACKAGED}`.quiet().text()).split("\t")[0];
const asar = Bun.file(`${PACKAGED}/resources/app.asar`).size;
const server = Bun.file(`${PACKAGED}/resources/${SERVER_EXE}`).size;
console.log(`\n  packaged ${PACKAGED}/${checks ? " — a check app (the debug harness in its page): the desktop checks run it" : ""} (Electron ${electronVersion}, build ${buildLabel(build, true)}): ${packaged.length} files, ${size} MB; the app's own code and the game in it, resources/app.asar: ${(asar / 1024).toFixed(0)} KB; the server it hosts with, resources/${SERVER_EXE}: ${(server / 1048576).toFixed(1)} MB`);
