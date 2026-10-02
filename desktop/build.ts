/**
 * Package the desktop app for Windows x64, from WSL (`bun run desktop:build`, which bundles the game first):
 *
 *  1. the main process (desktop/main.ts) bundled for Electron's Node into release/stage/main.js, and the window's
 *     preload (desktop/preload.ts) beside it as preload.js — a sandboxed preload is one file that requires nothing
 *     but `electron`;
 *  2. the game's bundle (dist/, `bun run build`) copied in as release/stage/game/;
 *  3. the icon (desktop/icon.ts, from assets/branding) downscaled into release/icon/scrim.ico: the exe's, and
 *     beside it in resources\ for the window and the shortcuts;
 *  4. @electron/packager: Electron for win32-x64 (downloaded once into ~/.cache/electron) around the stage (as an
 *     asar) → release/Scrim-win32-x64/Scrim.exe. No Wine: the exe's icon and details are written by resedit.
 *
 * `bun run desktop:install` then puts it on Windows (desktop/install.ts); `SCRIM_BOOT_APP_DIR=release/Scrim-win32-x64
 * bun run desktop:check` boots it without installing it (desktop/boot-check.ts).
 *
 * The app's name (args.ts APP_NAME) is everything Windows and Electron call it by: the exe and the packaged folder
 * (windows.ts), the exe's details, and `productName` — which Electron names the profile folder after (%APPDATA%\Scrim).
 */
import { packager } from "@electron/packager";
import { cp, mkdir, rm } from "node:fs/promises";
import { decodePng } from "../tools/png";
import { APP_NAME, ICON_FILE, PRELOAD_FILE } from "./args";
import { ICON_SOURCE, iconIco } from "./icon";
import { LEGACY_PACKAGED_DIR } from "./legacy";
import { PACKAGED_DIR } from "./windows";

const STAGE = "release/stage";
const ICON_DIR = "release/icon";
const ICON = `${ICON_DIR}/${ICON_FILE}`;
const VERSION = "0.1.0";

if (!(await Bun.file("dist/index.html").exists())) {
  console.error("no dist/: bundle the game first (`bun run build`; `bun run desktop:build` does both)");
  process.exit(1);
}
const electronVersion = ((await Bun.file("node_modules/electron/package.json").json()) as { version: string }).version;
const commit = (await Bun.$`git rev-parse --short HEAD`.quiet().nothrow().text()).trim() || "unknown";
const dirty = (await Bun.$`git status --porcelain --untracked-files=no`.quiet().nothrow().text()).trim() !== "";
const build = `${commit}${dirty ? "+changes" : ""} ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;

// What earlier builds left: the stage, the icon, and what was packaged under the app's old name.
for (const stale of [STAGE, ICON_DIR, LEGACY_PACKAGED_DIR]) await rm(stale, { recursive: true, force: true });
await mkdir(STAGE, { recursive: true });
const main = await Bun.build({
  entrypoints: ["desktop/main.ts", "desktop/preload.ts"],
  outdir: STAGE,
  naming: "[name].js",
  target: "node",
  format: "cjs",
  external: ["electron"],
  define: { "process.env.SCRIM_BUILD": JSON.stringify(build) },
});
if (!main.success) {
  for (const l of main.logs) console.error(l);
  process.exit(1);
}
// A sandboxed preload may require `electron` and nothing else: anything more would stop it, and the page would have no bridge.
const preloadRequires = [...(await Bun.file(`${STAGE}/${PRELOAD_FILE}`).text()).matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]).filter((name) => name !== "electron");
if (preloadRequires.length > 0) {
  console.error(`${PRELOAD_FILE} requires ${preloadRequires.join(", ")}: a sandboxed preload may require only electron`);
  process.exit(1);
}
await cp("dist", `${STAGE}/game`, { recursive: true });
await Bun.write(`${STAGE}/package.json`, `${JSON.stringify({ name: APP_NAME.toLowerCase(), productName: APP_NAME, version: VERSION, private: true, main: "main.js" }, null, 2)}\n`);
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
  extraResource: [ICON],
  appVersion: VERSION,
  win32metadata: { CompanyName: APP_NAME, ProductName: APP_NAME, FileDescription: APP_NAME, InternalName: APP_NAME },
  quiet: true,
});
const size = (await Bun.$`du -sm ${PACKAGED_DIR}`.quiet().text()).split("\t")[0];
console.log(`\n  packaged ${PACKAGED_DIR}/ (Electron ${electronVersion}, build ${build}, ${size} MB)`);
