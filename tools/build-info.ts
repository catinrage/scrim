/**
 * A build's number at the time it is made (src/core/build-info.ts reads it back in the bundle): package.json's
 * `version`, the short commit the tree is at (with a "+" when it holds changes not committed) and the time, UTC.
 * tools/build-game.ts defines it into the page's bundle and writes it beside it (dist/build.json), where the desktop
 * app's packaging takes it from: the app and the game in it say the same.
 */
import { resolve } from "node:path";
import type { BuildInfo } from "../src/core/build-info";

/** The repository: where package.json is. */
export const ROOT = resolve(import.meta.dir, "..");

/** The file a build leaves beside its bundle: its BuildInfo, as JSON. */
export const BUILD_FILE = "build.json";

/** What package.json says of the project (the fields a build reads). */
export interface PackageInfo {
  readonly version?: string;
  readonly author?: string | { readonly name?: string };
  readonly license?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
}

export const readPackage = async (root = ROOT): Promise<PackageInfo> => (await Bun.file(`${root}/package.json`).json()) as PackageInfo;

/** A moment as a build writes it: UTC, to the minute ("2026-10-02 11:08"). */
export const builtAt = (now: Date): string => now.toISOString().slice(0, 16).replace("T", " ");

/** The commit of the tree at `root`, short; with a "+" when it holds changes not committed; "unknown" outside a repository. */
export async function treeCommit(root = ROOT): Promise<string> {
  const git = (...args: string[]): Promise<string> => Bun.$`git ${args}`.cwd(root).quiet().nothrow().text();
  const commit = (await git("rev-parse", "--short", "HEAD")).trim();
  if (!commit) return "unknown";
  const dirty = (await git("status", "--porcelain", "--untracked-files=no")).trim() !== "";
  return `${commit}${dirty ? "+" : ""}`;
}

/** The number of a build made now from the tree at `root`. */
export async function readBuildInfo(root = ROOT, now = new Date()): Promise<BuildInfo> {
  const { version } = await readPackage(root);
  if (!version) throw new Error("package.json has no version: a build's number starts with it");
  return { version, commit: await treeCommit(root), built: builtAt(now) };
}

/** What the bundler defines for a build's modules to read their number (src/core/build-info.ts SCRIM_BUILD). */
export const buildDefine = (info: BuildInfo): Record<string, string> => ({ SCRIM_BUILD: JSON.stringify(JSON.stringify(info)) });

/** What the bundler defines for the debug harness (src/core/debug-gate.ts): a check build has it; a release does not. */
export const harnessDefine = (checks: boolean): Record<string, string> => ({ "globalThis.SCRIM_DEBUG_API": checks ? "true" : "false" });

/** What the bundler defines for Main vs Dev builds (src/core/dev-gate.ts): Dev/check builds have experimental modes; Main releases do not. */
export const devDefine = (dev: boolean): Record<string, string> => ({ "globalThis.SCRIM_DEV": dev ? "true" : "false" });
