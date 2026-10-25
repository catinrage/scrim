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
 * `--linux` (`bun run desktop:build:linux`): the same app for Linux x64 instead → release/Scrim-linux-x64/Scrim, with
 * the Linux server program (release/server/scrim-server) and a PNG for the window's icon (Linux reads no .ico). Its
 * launcher is a script, Scrim, starting the Electron binary (scrim-app) with `--no-sandbox`: Chromium's sandbox on
 * Linux wants a setuid-root helper, which no zip carries, or user namespaces some distributions forbid — without
 * either it will not start; the page is the app's own bundle (the GPU sandbox's reasoning: desktop/gpu-config.ts).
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
import { SERVER_BIN, SERVER_DIR, SERVER_EXE } from "../server/program";
import { buildLabel, parseBuild } from "../src/core/build-info";
import { BUILD_FILE, readPackage } from "../tools/build-info";
import { NOTICES_FILE } from "../tools/notices";
import { filesUnder, lacking, LINUX_PACKAGE_FILES, LINUX_PACKAGE_REQUIRED, PACKAGE_FILES, PACKAGE_REQUIRED, refuseStrangers } from "../tools/shipped";
import { decodePng } from "../tools/png";
import { APP_NAME, ICON_FILE, LINUX_ICON_FILE } from "./args";
import { ICON_SOURCE, iconIco, iconPng } from "./icon";
import { LEGACY_PACKAGED_DIR } from "./legacy";
import { exeDetails, stageApp } from "./stage";
import { CHECK_PACKAGED_DIR, PACKAGED_DIR } from "./windows";

/**
 * `--checks`: package a check app instead (`bun run desktop:build:check`) — the game's check build (dist-check/,
 * `bun tools/build.ts --checks`: the debug harness in its page, what the desktop checks drive) into
 * release/check/Scrim-win32-x64. Never installed: a release is what players get (src/core/debug-gate.ts).
 */
const checks = process.argv.includes("--checks");
const linux = process.argv.includes("--linux");
const DIST = checks ? "dist-check" : "dist";
const STAGE = checks ? "release/stage-check" : "release/stage";
const OUT = checks ? "release/check" : "release";
const PACKAGED = linux ? `${OUT}/${APP_NAME}-linux-x64` : checks ? CHECK_PACKAGED_DIR : PACKAGED_DIR;
const ICON_DIR = "release/icon";
const ICON = `${ICON_DIR}/${linux ? LINUX_ICON_FILE : ICON_FILE}`;
/** The Linux app's Electron binary: its launcher script takes the app's name (see the top). */
const LINUX_BINARY = "scrim-app";

/** Say why there is nothing to package, and stop. */
function giveUp(why: string): never {
  console.error(why);
  process.exit(1);
}

// The game's build, by its number: what the app is stamped with.
const build = parseBuild(await Bun.file(`${DIST}/${BUILD_FILE}`).text().catch(() => null));
if (!build) giveUp(`no ${DIST}/${BUILD_FILE}: bundle the game first (\`bun run build\`${checks ? " --checks" : ""}; \`bun run desktop:build${checks ? ":check" : ""}\` does both)`);
const SERVER_FILE = linux ? SERVER_BIN : SERVER_EXE;
const SERVER = `${SERVER_DIR}/${SERVER_FILE}`;
if (!(await Bun.file(SERVER).exists())) giveUp(`no ${SERVER}: build the server program first (\`bun run server:build\`; \`bun run desktop:build\` does all of it)`);
const electronVersion = ((await Bun.file("node_modules/electron/package.json").json()) as { version: string }).version;
const { author } = await readPackage();

// What earlier builds left: the stage, the icon, and what was packaged under the app's old name.
for (const stale of [STAGE, ICON_DIR, LEGACY_PACKAGED_DIR]) await rm(stale, { recursive: true, force: true });
await stageApp(STAGE, DIST, build, checks).catch((err: unknown) => {
  for (const log of err instanceof AggregateError ? err.errors : []) console.error(log);
  giveUp(err instanceof Error ? err.message : String(err));
});
const iconSource = decodePng(new Uint8Array(await Bun.file(ICON_SOURCE).arrayBuffer()));
await Bun.write(ICON, linux ? iconPng(iconSource) : iconIco(iconSource));

await packager({
  dir: STAGE,
  out: OUT,
  name: APP_NAME,
  ...(linux ? { executableName: LINUX_BINARY } : {}),
  platform: linux ? "linux" : "win32",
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
if (linux) {
  const launcher = `${PACKAGED}/${APP_NAME}`;
  await Bun.write(launcher, `#!/bin/sh\n# ${APP_NAME}: the app, without Chromium's sandbox (desktop/build.ts says why).\nexec "$(dirname "$(readlink -f "$0")")/${LINUX_BINARY}" --no-sandbox "$@"\n`);
  await Bun.$`chmod 755 ${launcher} ${PACKAGED}/${LINUX_BINARY} ${PACKAGED}/resources/${SERVER_FILE}`.quiet();
}
const packaged = await filesUnder(PACKAGED);
try {
  refuseStrangers(PACKAGED, packaged, linux ? LINUX_PACKAGE_FILES : PACKAGE_FILES);
} catch (err) {
  giveUp(err instanceof Error ? err.message : String(err));
}
const lacks = lacking(packaged, linux ? LINUX_PACKAGE_REQUIRED : PACKAGE_REQUIRED);
if (lacks.length > 0) giveUp(`${PACKAGED} lacks ${lacks.join(", ")}: the app, the notices, and the licences of what it is built on must be in it`);
const size = (await Bun.$`du -sm ${PACKAGED}`.quiet().text()).split("\t")[0];
const asar = Bun.file(`${PACKAGED}/resources/app.asar`).size;
const server = Bun.file(`${PACKAGED}/resources/${SERVER_FILE}`).size;
console.log(`\n  packaged ${PACKAGED}/${checks ? " — a check app (the debug harness in its page): the desktop checks run it" : ""} (Electron ${electronVersion}, build ${buildLabel(build, true)}): ${packaged.length} files, ${size} MB; the app's own code and the game in it, resources/app.asar: ${(asar / 1024).toFixed(0)} KB; the server it hosts with, resources/${SERVER_FILE}: ${(server / 1048576).toFixed(1)} MB`);
