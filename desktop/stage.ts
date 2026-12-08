/**
 * The desktop app's own files, staged for packaging (desktop/build.ts wraps the folder into the app's asar, as it
 * is): the main process (desktop/main.ts) bundled for Electron's Node into main.js and the window's preload
 * (desktop/preload.ts) beside it as preload.js — a sandboxed preload is one file that requires nothing but
 * `electron` —, the game's build (dist/, `bun run build`) as game/, and the package.json Electron starts from.
 *
 * The main process is stamped with the game's build number (src/core/build-info.ts; dist/build.json holds it): the
 * app and the game in it say the same. Both bundles are minified, like the game's, and the folder holds nothing the
 * list of what ships does not name (tools/shipped.ts): the asar is the bundle, its assets and the app's own code.
 */
import { cp, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import type { BuildInfo } from "../src/core/build-info";
import { buildDefine, devDefine, harnessDefine, type PackageInfo } from "../tools/build-info";
import { copyrightHolder, copyrightLine } from "../tools/copyright";
import { APP_FILES, filesUnder, refuseStrangers } from "../tools/shipped";
import { APP_NAME, PRELOAD_FILE } from "./args";

/** The main process's bundle, and the game's folder beside it (desktop/main.ts serves it on app://scrim/). */
export const MAIN_FILE = "main.js";
export const GAME_DIR = "game";

const HERE = import.meta.dir;

/**
 * What the exe says of itself (its version resource; @electron/packager's options): the build's version, and whose
 * it is — the company name and the copyright line are package.json's `author`'s (tools/copyright.ts).
 */
export function exeDetails(build: BuildInfo, author: PackageInfo["author"]): { appVersion: string; appCopyright: string; win32metadata: { CompanyName: string; ProductName: string; FileDescription: string; InternalName: string } } {
  return {
    appVersion: build.version,
    appCopyright: copyrightLine(author),
    win32metadata: { CompanyName: copyrightHolder(author), ProductName: APP_NAME, FileDescription: APP_NAME, InternalName: APP_NAME },
  };
}

/**
 * Stage the app into `stage` (emptied first) round the game built in `dist` as build `build`; `checks`: that game is a
 * check build (tools/build.ts --checks: the debug harness in it), and the main process is told so — a release's says,
 * in a test run, that it has nothing for a check to drive (src/core/debug-gate.ts; desktop/boot-report.ts).
 */
export async function stageApp(stage: string, dist: string, build: BuildInfo, checks = false, dev = false): Promise<void> {
  const out = resolve(stage);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const scrimApiDts = await Bun.file(resolve(HERE, "../types/scrim.d.ts")).text();
  const scrimUiDts = await Bun.file(resolve(HERE, "../types/scrim-ui.d.ts")).text();
  const bundled = await Bun.build({
    entrypoints: [`${HERE}/main.ts`, `${HERE}/preload.ts`],
    outdir: out,
    naming: "[name].js",
    target: "node",
    format: "cjs",
    external: ["electron"],
    minify: true,
    env: "disable",
    define: {
      ...buildDefine(build),
      ...harnessDefine(checks),
      ...devDefine(checks || dev),
      __SCRIM_API_DTS__: JSON.stringify(Buffer.from(scrimApiDts, "utf8").toString("base64")),
      __SCRIM_UI_DTS__: JSON.stringify(Buffer.from(scrimUiDts, "utf8").toString("base64")),
    },
  });
  if (!bundled.success) throw new AggregateError(bundled.logs, "the desktop app's bundle failed");
  // Main and preload are CommonJS bundles: any leftover `import.meta` triggers Node 22+'s ESM detector and breaks `require()`.
  for (const file of [MAIN_FILE, PRELOAD_FILE]) {
    const code = await Bun.file(`${out}/${file}`).text();
    if (/\bimport\.meta\b/.test(code)) throw new Error(`${file} contains import.meta inside a CommonJS bundle`);
  }
  // A sandboxed preload may require `electron` and nothing else: anything more would stop it, and the page would have no bridge.
  const preload = await Bun.file(`${out}/${PRELOAD_FILE}`).text();
  const requires = [...preload.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]!).filter((name) => name !== "electron");
  if (requires.length > 0) throw new Error(`${PRELOAD_FILE} requires ${requires.join(", ")}: a sandboxed preload may require only electron`);
  await cp(dist, `${out}/${GAME_DIR}`, { recursive: true });
  await Bun.write(`${out}/package.json`, `${JSON.stringify({ name: APP_NAME.toLowerCase(), productName: APP_NAME, version: build.version, private: true, type: "commonjs", main: MAIN_FILE }, null, 2)}\n`);
  refuseStrangers(stage, await filesUnder(out), APP_FILES);
}
