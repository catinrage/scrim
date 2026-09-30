/**
 * Package the desktop app for Windows x64, from WSL (`bun run desktop:build`, which bundles the game first):
 *
 *  1. the main process (desktop/main.ts) bundled for Electron's Node into release/stage/main.js;
 *  2. the game's bundle (dist/, `bun run build`) copied in as release/stage/game/;
 *  3. the icon (desktop/icon.ts, from assets/branding) downscaled into release/icon/echo-strike.ico: the exe's, and
 *     beside it in resources\ for the window and the shortcuts;
 *  4. @electron/packager: Electron for win32-x64 (downloaded once into ~/.cache/electron) around the stage (as an
 *     asar) → release/EchoStrike-win32-x64/EchoStrike.exe. No Wine: the exe's icon and details are written by resedit.
 *
 * `bun run desktop:install` then puts it on Windows (desktop/install.ts).
 */
import { packager } from "@electron/packager";
import { cp, mkdir, rm } from "node:fs/promises";
import { decodePng } from "../tools/png";
import { ICON_FILE } from "./args";
import { ICON_SOURCE, iconIco } from "./icon";
import { PACKAGED_DIR } from "./windows";

const STAGE = "release/stage";
const ICON = `release/icon/${ICON_FILE}`;
const VERSION = "0.1.0";

if (!(await Bun.file("dist/index.html").exists())) {
  console.error("no dist/: bundle the game first (`bun run build`; `bun run desktop:build` does both)");
  process.exit(1);
}
const electronVersion = ((await Bun.file("node_modules/electron/package.json").json()) as { version: string }).version;
const commit = (await Bun.$`git rev-parse --short HEAD`.quiet().nothrow().text()).trim() || "unknown";
const dirty = (await Bun.$`git status --porcelain --untracked-files=no`.quiet().nothrow().text()).trim() !== "";
const build = `${commit}${dirty ? "+changes" : ""} ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;

await rm(STAGE, { recursive: true, force: true });
await mkdir(STAGE, { recursive: true });
const main = await Bun.build({
  entrypoints: ["desktop/main.ts"],
  outdir: STAGE,
  naming: "[name].js",
  target: "node",
  format: "cjs",
  external: ["electron"],
  define: { "process.env.ECHO_STRIKE_BUILD": JSON.stringify(build) },
});
if (!main.success) {
  for (const l of main.logs) console.error(l);
  process.exit(1);
}
await cp("dist", `${STAGE}/game`, { recursive: true });
await Bun.write(`${STAGE}/package.json`, `${JSON.stringify({ name: "echo-strike", productName: "Echo Strike", version: VERSION, private: true, main: "main.js" }, null, 2)}\n`);
await Bun.write(ICON, iconIco(decodePng(new Uint8Array(await Bun.file(ICON_SOURCE).arrayBuffer()))));

await packager({
  dir: STAGE,
  out: "release",
  name: "EchoStrike",
  platform: "win32",
  arch: "x64",
  electronVersion,
  overwrite: true,
  asar: true,
  prune: false,
  icon: ICON,
  extraResource: [ICON],
  appVersion: VERSION,
  win32metadata: { CompanyName: "Echo Strike", ProductName: "Echo Strike", FileDescription: "Echo Strike", InternalName: "EchoStrike" },
  quiet: true,
});
const size = (await Bun.$`du -sm ${PACKAGED_DIR}`.quiet().text()).split("\t")[0];
console.log(`\n  packaged ${PACKAGED_DIR}/ (Electron ${electronVersion}, build ${build}, ${size} MB)`);
