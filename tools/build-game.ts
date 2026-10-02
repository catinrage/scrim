/**
 * The production build of the game's page (`bun run build` → dist/; the desktop app packages the same files:
 * desktop/build.ts): src/index.html and everything it reaches, bundled and minified, with the shaders' comments taken
 * out (tools/glsl-strip.ts) and the build's number written in (tools/build-info.ts) — into the bundle, and beside it
 * as build.json. The page it makes is held to its content security policy wherever it is served from: the policy is
 * written into its head (src/client/page-policy.ts). The third-party notices go with it (tools/notices.ts), the
 * game's own copyright line in their header. tools/build.ts runs it; the tests of what a build makes run it into a
 * folder of their own.
 */
import type { BuildConfig } from "bun";
import { rm } from "node:fs/promises";
import { relative, resolve } from "node:path";
import { CONTENT_SECURITY_POLICY } from "../src/client/page-policy";
import type { BuildInfo } from "../src/core/build-info";
import { BUILD_FILE, buildDefine, readBuildInfo, ROOT } from "./build-info";
import { glslStrip } from "./glsl-strip";
import { NOTICES_FILE, shippedNotices } from "./notices";

/** A file of a build: its path under the build's folder, and its size. */
export interface BuiltFile {
  readonly path: string;
  readonly bytes: number;
}

/** A build made: its number and its files, by path. */
export interface GameBuild {
  readonly info: BuildInfo;
  readonly files: readonly BuiltFile[];
}

/** How production bundles the game's modules: what a build and a test of the bundled shaders share. */
export const productionBundle = (): Pick<BuildConfig, "minify" | "plugins"> => ({ minify: true, plugins: [glslStrip()] });

/** The page the bundle is loaded by. */
export const PAGE_FILE = "index.html";

/**
 * The built page with its policy in its head, right after its charset: before anything the page loads, so all of it
 * is held to it (a server's header says the same: desktop/bundle.ts, index.ts).
 */
export function withPolicy(html: string): string {
  const charset = /<meta charset="[^"]*"\s*\/?>/i.exec(html);
  if (!charset) throw new Error(`${PAGE_FILE} has no <meta charset>: the policy goes right after it`);
  const at = charset.index + charset[0].length;
  return `${html.slice(0, at)}\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />${html.slice(at)}`;
}

/** Write `text` as the build's file `path`. */
async function add(out: string, path: string, text: string): Promise<BuiltFile> {
  return { path, bytes: await Bun.write(`${out}/${path}`, text) };
}

/** Build the page into `outDir` (emptied first), as build `info` (default: the tree's, now). */
export async function buildGame(outDir: string, info?: BuildInfo): Promise<GameBuild> {
  const out = resolve(outDir);
  const build = info ?? (await readBuildInfo());
  await rm(out, { recursive: true, force: true });
  const result = await Bun.build({ entrypoints: [`${ROOT}/src/index.html`], outdir: out, ...productionBundle(), define: buildDefine(build) });
  if (!result.success) throw new AggregateError(result.logs, "the game's bundle failed");
  const page = withPolicy(await Bun.file(`${out}/${PAGE_FILE}`).text());
  const files = result.outputs.map((o) => ({ path: relative(out, o.path).replaceAll("\\", "/"), bytes: o.size })).filter((f) => f.path !== PAGE_FILE);
  files.push(await add(out, PAGE_FILE, page));
  files.push(await add(out, BUILD_FILE, `${JSON.stringify(build, null, 2)}\n`));
  files.push(await add(out, NOTICES_FILE, await shippedNotices()));
  return { info: build, files: files.sort((a, b) => a.path.localeCompare(b.path)) };
}
