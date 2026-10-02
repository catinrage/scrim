/**
 * Package the desktop app for Windows x64, from WSL (`bun run desktop:build`, which bundles the game first):
 *
 *  1. the app's own files staged in release/stage (desktop/stage.ts): the main process and the window's preload,
 *     each bundled into one file, stamped with the game's build number (dist/build.json: the app's log and its
 *     boot check say which build it is);
 *  2. the game's bundle (dist/, `bun run build`) copied in as release/stage/game/;
 *  3. the icon (desktop/icon.ts, from assets/branding) downscaled into release/icon/scrim.ico: the exe's, and
 *     beside it in resources\ for the window and the shortcuts; the third-party notices of the game's build
 *     (dist/THIRD-PARTY-NOTICES.md) beside it too;
 *  4. @electron/packager: Electron for win32-x64 (downloaded once into ~/.cache/electron) around the stage (as an
 *     asar) → release/Scrim-win32-x64/Scrim.exe. No Wine: the exe's icon and details are written by resedit;
 *  5. what was packaged, held to the list of what ships (tools/shipped.ts): Electron's own files, the app's asar,
 *     the icon and the notices — and Electron's and Chromium's licences, without which it is not a release.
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
import { buildLabel, parseBuild } from "../src/core/build-info";
import { BUILD_FILE, readPackage } from "../tools/build-info";
import { NOTICES_FILE } from "../tools/notices";
import { filesUnder, lacking, PACKAGE_FILES, PACKAGE_REQUIRED, refuseStrangers } from "../tools/shipped";
import { decodePng } from "../tools/png";
import { APP_NAME, ICON_FILE } from "./args";
import { ICON_SOURCE, iconIco } from "./icon";
import { LEGACY_PACKAGED_DIR } from "./legacy";
import { exeDetails, stageApp } from "./stage";
import { PACKAGED_DIR } from "./windows";

const DIST = "dist";
const STAGE = "release/stage";
const ICON_DIR = "release/icon";
const ICON = `${ICON_DIR}/${ICON_FILE}`;

/** Say why there is nothing to package, and stop. */
function giveUp(why: string): never {
  console.error(why);
  process.exit(1);
}

// The game's build, by its number: what the app is stamped with.
const build = parseBuild(await Bun.file(`${DIST}/${BUILD_FILE}`).text().catch(() => null));
if (!build) giveUp(`no ${DIST}/${BUILD_FILE}: bundle the game first (\`bun run build\`; \`bun run desktop:build\` does both)`);
const electronVersion = ((await Bun.file("node_modules/electron/package.json").json()) as { version: string }).version;
const { author } = await readPackage();

// What earlier builds left: the stage, the icon, and what was packaged under the app's old name.
for (const stale of [STAGE, ICON_DIR, LEGACY_PACKAGED_DIR]) await rm(stale, { recursive: true, force: true });
await stageApp(STAGE, DIST, build).catch((err: unknown) => {
  for (const log of err instanceof AggregateError ? err.errors : []) console.error(log);
  giveUp(err instanceof Error ? err.message : String(err));
});
await Bun.write(ICON, iconIco(decodePng(new Uint8Array(await Bun.file(ICON_SOURCE).arrayBuffer()))));

await packager({
  dir: STAGE,
  out: "release",
  name: APP_NAME,
  platform: "win32",
  arch: "x64",
  electronVersion,
  overwrite: true,
  asar: true,
  prune: false,
  icon: ICON,
  extraResource: [ICON, `${DIST}/${NOTICES_FILE}`],
  ...exeDetails(build, author),
  quiet: true,
});
const packaged = await filesUnder(PACKAGED_DIR);
try {
  refuseStrangers(PACKAGED_DIR, packaged, PACKAGE_FILES);
} catch (err) {
  giveUp(err instanceof Error ? err.message : String(err));
}
const lacks = lacking(packaged, PACKAGE_REQUIRED);
if (lacks.length > 0) giveUp(`${PACKAGED_DIR} lacks ${lacks.join(", ")}: the app, the notices, and the licences of what it is built on must be in it`);
const size = (await Bun.$`du -sm ${PACKAGED_DIR}`.quiet().text()).split("\t")[0];
const asar = Bun.file(`${PACKAGED_DIR}/resources/app.asar`).size;
console.log(`\n  packaged ${PACKAGED_DIR}/ (Electron ${electronVersion}, build ${buildLabel(build, true)}): ${packaged.length} files, ${size} MB; the app's own code and the game in it, resources/app.asar: ${(asar / 1024).toFixed(0)} KB`);
