/**
 * The production build of the game's page (`bun run build` → dist/; the desktop app packages the same files:
 * desktop/build.ts): src/index.html and everything it reaches, bundled and minified, with the shaders' comments taken
 * out (tools/glsl-strip.ts). tools/build.ts runs it; the tests of what a build makes run it into a folder of their own.
 */
import type { BuildConfig } from "bun";
import { rm } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { glslStrip } from "./glsl-strip";

/** The repository: where src/ is. */
const ROOT = resolve(import.meta.dir, "..");

/** A file of a build: its path under the build's folder, and its size. */
export interface BuiltFile {
  readonly path: string;
  readonly bytes: number;
}

/** How production bundles the game's modules: what a build and a test of the bundled shaders share. */
export const productionBundle = (): Pick<BuildConfig, "minify" | "plugins"> => ({ minify: true, plugins: [glslStrip()] });

/** Build the page into `outDir` (emptied first); the files it made, by path. */
export async function buildGame(outDir: string): Promise<BuiltFile[]> {
  const out = resolve(outDir);
  await rm(out, { recursive: true, force: true });
  const result = await Bun.build({ entrypoints: [`${ROOT}/src/index.html`], outdir: out, ...productionBundle() });
  if (!result.success) throw new AggregateError(result.logs, "the game's bundle failed");
  const files = result.outputs.map((o) => ({ path: relative(out, o.path).replaceAll("\\", "/"), bytes: o.size }));
  return files.sort((a, b) => a.path.localeCompare(b.path));
}
