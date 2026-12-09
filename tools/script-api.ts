/**
 * The script API's two made files (M10 SC3), from its one TypeScript source (src/script/guest/):
 *
 * - **src/script/guest/library.gen.ts**: the guest library — the API's code bundled into one script, smath with it —
 *   as text, which every script's engine evaluates before the script (src/script/host/load.ts). What a script runs on
 *   is this text exactly: its hash is part of the runtime a replay holds a script to.
 * - **types/scrim.d.ts**: the API's types for a modder (`import { on } from "scrim"`), made by `tsc` from the same
 *   files — never written by hand, so it cannot drift from what runs.
 *
 *   bun tools/script-api.ts           write both
 *   bun tools/script-api.ts --check   fail if either is not what the source makes (tests/script-api-compat.test.ts)
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const GUEST = join(ROOT, "src/script/guest");
export const LIBRARY_FILE = join(GUEST, "library.gen.ts");
export const DTS_FILE = join(ROOT, "types/scrim.d.ts");

/** The public files of the API, in the order the d.ts lists them (the `_` ones are the library's own). */
const PUBLIC = ["types", "version", "core", "events", "control-hooks", "hooks", "players", "bot", "world-tools", "widgets", "content", "input", "media", "graphics", "vfx", "world", "match", "rules", "store", "database", "fetch", "timers", "chat", "screen", "ui"];
const STD_PUBLIC = ["std", "std-economy", "std-storm", "std-waves"];

const SHARED = ["sim/script-content-spec", "sim/content/vfx-shapes"];

/** The guest library as JS text: one script, no imports. */
export async function bundleLibrary(): Promise<string> {
  const out = await Bun.build({ entrypoints: [join(GUEST, "_entry.ts")], target: "browser", format: "iife", minify: { whitespace: true, syntax: true, identifiers: false } });
  if (!out.success) throw new AggregateError(out.logs, "the guest library did not bundle");
  return (await out.outputs[0]!.text()).trim();
}

/** The library as the module that holds it. */
export const libraryModule = (js: string): string =>
  `// Made by tools/script-api.ts from src/script/guest/ — do not edit (bun tools/script-api.ts writes it again).\n/** The guest library (src/script/guest/_entry.ts, bundled): what every script's engine runs before the script. */\nexport const GUEST_LIBRARY = ${JSON.stringify(js)};\n`;

/** One emitted declaration file as part of the ambient module: no imports (the module is one scope), no `declare` (it is ambient already). */
function ambient(dts: string): string {
  for (const file of [...PUBLIC, ...STD_PUBLIC]) dts = dts.split(`import("./${file}").`).join("");
  return dts
    .split("\n")
    .filter((line) => !/^import\b/.test(line) && !/^export (type )?\{[^}]*\} from "\./.test(line) && line.trim() !== "export {};")
    .map((line) => line.replace(/^export declare /, "export ").replace(/^declare /, ""))
    .join("\n")
    .trim();
}

/** scrim.d.ts: tsc's declarations of the public files, as `declare module "scrim"`, and the global `scrim`. */
export async function makeDts(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "scrim-dts-"));
  try {
    const files = [...PUBLIC.map((f) => join(GUEST, `${f}.ts`)), ...STD_PUBLIC.map((f) => join(GUEST, `${f}.ts`)), ...SHARED.map(f => join(ROOT,"src",`${f}.ts`))];
    const tsc = Bun.spawnSync([join(ROOT, "node_modules/.bin/tsc"), ...files, "--declaration", "--emitDeclarationOnly", "--outDir", dir, "--rootDir", join(ROOT, "src"), "--target", "esnext", "--module", "preserve", "--moduleResolution", "bundler", "--strict", "--skipLibCheck", "--lib", "esnext", "--types", "", "--ignoreConfig"], { cwd: ROOT });
    if (tsc.exitCode !== 0) throw new Error(`tsc could not declare the API:\n${tsc.stdout.toString()}${tsc.stderr.toString()}`);
    const parts: string[] = [];
    for (const f of SHARED) parts.push(ambient(await readFile(join(dir,`${f}.d.ts`),"utf8")));
    for (const f of PUBLIC) parts.push(ambient(await readFile(join(dir, "script/guest", `${f}.d.ts`), "utf8")));
    const body = parts
      .join("\n\n")
      .split("\n")
      .map((l) => (l === "" ? l : `  ${l}`))
      .join("\n");
    const stdParts: string[] = [];
    for (const f of STD_PUBLIC) stdParts.push(ambient(await readFile(join(dir, "script/guest", `${f}.d.ts`), "utf8")));
    const stdBody = stdParts
      .join("\n\n")
      .split("\n")
      .map((l) => (l === "" ? l : `  ${l}`))
      .join("\n");
    return `// Made by tools/script-api.ts from src/script/guest/ (the API's own source) — do not edit.
// Scrim's script API v1: put this file beside your scripts (or name it in your tsconfig's "types").

declare module "scrim" {
${body}
}

declare module "scrim/std" {
  import type { Player, ScrimEvents, Vec } from "scrim";
${stdBody}
}

/** The API as a global, for a script that does not import it. */
declare const scrim: typeof import("scrim");
`;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Both files as the source makes them now. */
export async function madeFiles(): Promise<{ readonly library: string; readonly dts: string }> {
  return { library: libraryModule(await bundleLibrary()), dts: await makeDts() };
}

if (import.meta.main) {
  const made = await madeFiles();
  if (process.argv.includes("--check")) {
    const stale = [
      [LIBRARY_FILE, made.library],
      [DTS_FILE, made.dts],
    ].filter(([file, text]) => Bun.file(file!).size === 0 || text !== require("node:fs").readFileSync(file!, "utf8"));
    if (stale.length > 0) {
      console.error(`stale: ${stale.map(([f]) => f).join(", ")} — run bun tools/script-api.ts`);
      process.exit(1);
    }
    console.log("the script API's made files are up to date");
  } else {
    await Bun.write(LIBRARY_FILE, made.library);
    await Bun.write(DTS_FILE, made.dts);
    console.log(`wrote ${LIBRARY_FILE} (${made.library.length} chars) and ${DTS_FILE}`);
  }
}
