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
 * `--dev` (`bun run desktop:build:dev`, `bun run desktop:build:dev:linux`): a Dev build (src/core/dev-gate.ts) with
 * experimental modes enabled for developers; Main releases omit `--dev`. Both include the standalone server binary.
 *
 * `bun run desktop:install` then puts it on Windows (desktop/install.ts); `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64
 * bun run desktop:check` boots it without installing it (desktop/boot-check.ts).
 *
 * The app's name (args.ts APP_NAME) is everything Windows and Electron call it by: the exe and the packaged folder
 * (windows.ts), the exe's details, and `productName` — which Electron names the profile folder after (%APPDATA%\Scrim).
 * Whose it is — the exe's company name and its copyright line — is package.json's `author` (tools/copyright.ts).
 */
import { packager } from "@electron/packager";
import { readdir, rm } from "node:fs/promises";
import { SERVER_BIN, SERVER_DIR, SERVER_EXE } from "../server/program";
import { buildLabel, parseBuild } from "../src/core/build-info";
import { BUILD_FILE, readPackage } from "../tools/build-info";
import { NOTICES_FILE } from "../tools/notices";
import { filesUnder, lacking, packageFiles, packageRequired, refuseStrangers } from "../tools/shipped";
import { decodePng } from "../tools/png";
import { APP_NAME, ICON_FILE, LINUX_ICON_FILE, TOOLS_LINUX_LAUNCHER, TOOLS_NAME, TOOLS_WIN_LAUNCHER } from "./args";
import { hardenElectronBinary } from "./fuses";
import { ICON_SOURCE, iconIco, iconPng } from "./icon";
import { writeInstallIntegrityManifest } from "./integrity";
import { LEGACY_PACKAGED_DIR } from "./legacy";
import { exeDetails, stageApp } from "./stage";
import { CHECK_PACKAGED_DIR, PACKAGED_DIR } from "./windows";

const ICON_DIR = "release/icon";
/** The Linux app's Electron binary: its launcher script takes the app's name (see the top). */
const LINUX_BINARY = "scrim-app";

/** Resolved inputs, resources, permissions, and shipped-file checks for one desktop packaging run. */
export interface PackagePlan {
  /**
   * `--checks`: package a check app instead (`bun run desktop:build:check`) — the game's check build (dist-check/,
   * `bun tools/build.ts --checks`: the debug harness in its page, what the desktop checks drive) into
   * release/check/Scrim-win32-x64. Never installed: a release is what players get (src/core/debug-gate.ts).
   */
  readonly checks: boolean;
  readonly linux: boolean;
  /** `--dev`: package a Dev build (`bun run desktop:build:dev`) with experimental modes enabled (src/core/dev-gate.ts). */
  readonly dev: boolean;
  readonly dist: string;
  readonly stage: string;
  readonly out: string;
  readonly packaged: string;
  readonly icon: string;
  readonly serverFile: string | null;
  readonly server: string | null;
  readonly extraResource: readonly string[];
  readonly chmodFiles: readonly string[];
  readonly allowedFiles: readonly RegExp[];
  readonly requiredFiles: readonly string[];
}

/** Build the packaging plan from CLI arguments (`--checks`, `--linux`, `--dev`). */
export function packagePlan(argv: readonly string[]): PackagePlan {
  const checks = argv.includes("--checks");
  const linux = argv.includes("--linux");
  const dev = argv.includes("--dev");
  const dist = checks ? "dist-check" : "dist";
  const stage = checks ? "release/stage-check" : "release/stage";
  const out = checks ? "release/check" : "release";
  const packaged = linux ? `${out}/${APP_NAME}-linux-x64` : checks ? CHECK_PACKAGED_DIR : PACKAGED_DIR;
  const icon = `${ICON_DIR}/${linux ? LINUX_ICON_FILE : ICON_FILE}`;
  const serverFile = linux ? SERVER_BIN : SERVER_EXE;
  const server = `${SERVER_DIR}/${serverFile}`;
  const extraResource = [icon, `${dist}/${NOTICES_FILE}`, server];
  const chmodFiles = linux ? [`${packaged}/${APP_NAME}`, `${packaged}/${TOOLS_LINUX_LAUNCHER}`, `${packaged}/${LINUX_BINARY}`, `${packaged}/resources/${serverFile}`] : [];
  return {
    checks,
    linux,
    dev,
    dist,
    stage,
    out,
    packaged,
    icon,
    serverFile,
    server,
    extraResource,
    chmodFiles,
    allowedFiles: packageFiles({ linux }),
    requiredFiles: packageRequired({ linux }),
  };
}

/** Say why there is nothing to package, and stop. */
function giveUp(why: string): never {
  console.error(why);
  process.exit(1);
}

async function main(): Promise<void> {
  const plan = packagePlan(process.argv.slice(2));
  const { checks, linux, dev, dist: DIST, stage: STAGE, out: OUT, packaged: PACKAGED, icon: ICON } = plan;

  // The game's build, by its number: what the app is stamped with.
  const build = parseBuild(await Bun.file(`${DIST}/${BUILD_FILE}`).text().catch(() => null));
  if (!build) giveUp(`no ${DIST}/${BUILD_FILE}: bundle the game first (\`bun run build${dev ? ":dev" : ""}\`${checks ? " --checks" : ""}; \`bun run desktop:build${checks ? ":check" : dev ? ":dev" : ""}\` does both)`);
  if (plan.server && !(await Bun.file(plan.server).exists())) giveUp(`no ${plan.server}: build the server program first (\`bun run server:build\`; \`bun run desktop:build\` does all of it)`);
  const electronVersion = ((await Bun.file("node_modules/electron/package.json").json()) as { version: string }).version;
  const { author } = await readPackage();

  // What earlier builds left: the stage, the icon, and what was packaged under the app's old name.
  for (const stale of [STAGE, ICON_DIR, LEGACY_PACKAGED_DIR]) await rm(stale, { recursive: true, force: true });
  await stageApp(STAGE, DIST, build, checks, dev).catch((err: unknown) => {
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
    extraResource: [...plan.extraResource],
    ...exeDetails(build, author),
    quiet: true,
  });
  // Strip unused Chromium browser-chrome locale packs (~48 MB); keep en-US.pak (icudtl.dat handles all Unicode/i18n).
  const localesDir = `${PACKAGED}/locales`;
  for (const file of await readdir(localesDir)) {
    if (file !== "en-US.pak") await rm(`${localesDir}/${file}`, { force: true });
  }
  const binaryPath = `${PACKAGED}/${linux ? LINUX_BINARY : `${APP_NAME}.exe`}`;
  await hardenElectronBinary(binaryPath, { linux });
  const integrity = await writeInstallIntegrityManifest(PACKAGED, DIST, buildLabel(build, false), plan.serverFile);
  if (linux) {
    const launcher = `${PACKAGED}/${APP_NAME}`;
    const toolsLauncher = `${PACKAGED}/${TOOLS_LINUX_LAUNCHER}`;
    await Bun.write(launcher, `#!/bin/sh\n# ${APP_NAME}: the app, without Chromium's sandbox (desktop/build.ts says why).\nexec "$(dirname "$(readlink -f "$0")")/${LINUX_BINARY}" --no-sandbox "$@"\n`);
    await Bun.write(toolsLauncher, `#!/bin/sh\n# ${TOOLS_NAME}: the studio app, without Chromium's sandbox (desktop/build.ts says why).\nexec "$(dirname "$(readlink -f "$0")")/${LINUX_BINARY}" --no-sandbox --tools "$@"\n`);
    await Bun.$`chmod 755 ${plan.chmodFiles}`.quiet();
  } else {
    const toolsLauncher = `${PACKAGED}/${TOOLS_WIN_LAUNCHER}`;
    await Bun.write(toolsLauncher, `@echo off\r\nstart "" "%~dp0${APP_NAME}.exe" --tools %*\r\n`);
  }
  const packaged = await filesUnder(PACKAGED);
  try {
    refuseStrangers(PACKAGED, packaged, plan.allowedFiles);
  } catch (err) {
    giveUp(err instanceof Error ? err.message : String(err));
  }
  const lacks = lacking(packaged, plan.requiredFiles);
  if (lacks.length > 0) giveUp(`${PACKAGED} lacks ${lacks.join(", ")}: the app, the notices, and the licences of what it is built on must be in it`);
  const size = Math.round(packaged.reduce((n, f) => n + Bun.file(`${PACKAGED}/${f}`).size, 0) / 1048576);
  const asar = Bun.file(`${PACKAGED}/resources/app.asar`).size;
  const kindNote = checks ? " — a check app (the debug harness in its page): the desktop checks run it" : dev ? " — dev build" : "";
  const serverNote = plan.serverFile
    ? `; the server it hosts with, resources/${plan.serverFile}: ${(Bun.file(`${PACKAGED}/resources/${plan.serverFile}`).size / 1048576).toFixed(1)} MB`
    : "";
  console.log(`\n  packaged ${PACKAGED}/${kindNote} (Electron ${electronVersion}, build ${buildLabel(build, true)}, fuses hardened, bundle ${integrity.bundleHash.slice(0, 12)}): ${packaged.length} files, ${size} MB; the app's own code and the game in it, resources/app.asar: ${(asar / 1024).toFixed(0)} KB${serverNote}`);
}

if (import.meta.main) await main();
