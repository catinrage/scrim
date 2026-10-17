/**
 * A server's scripts from its disk (M10 SC3): the loader seam's file side (src/script/host/host.ts `ScriptSource`).
 *
 * - **Which**: those `--script=FILE` names (again for more; `"scripts"` in server.json), and those its console loads
 *   while it runs (`script.load`, server.cfg's lines too). A name with no folder is looked for in `addons/` beside
 *   the server first, then as it is.
 * - **What**: a `.js` or `.mjs` file is its code as it is; a `.ts` or `.mts` file is compiled first (Bun's
 *   transpiler: the types go, the code stays — `import … from "scrim"` included). SC6's packages hand sources in the
 *   same way.
 * - **Saved stores** (the scripts' `saved`) are files in `script-data/` beside the server, one a script, JSON.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { scriptIdOf, type ScriptSource } from "../src/script/host/host";
import type { SavedStores } from "../src/script/host/options";
import type { Json } from "../src/sim/scripts/types";

/** The folder of addons beside the server, and of the scripts' saved stores. */
export const ADDONS_DIR = "addons";
export const SCRIPT_DATA_DIR = "script-data";
/** The files a script may be, and the largest one taken (bytes). */
const SCRIPT_FILE = /\.(m?[jt]s)$/i;
const SCRIPT_BYTES_MOST = 4_000_000;

const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser" });

/** `text` (a file `file`'s) as a script's JS: TypeScript compiled, JS as it is. */
export function scriptCode(file: string, text: string): string {
  return /\.m?ts$/i.test(file) ? transpiler.transformSync(text) : text;
}

/** Where a script named `name` is: in `addons/` under `root` when it has no folder and is there, else as named (from `root`). */
export function scriptPath(root: string, name: string): string {
  const bare = basename(name) === name;
  const inAddons = join(root, ADDONS_DIR, name);
  if (bare && existsSync(inAddons)) return inAddons;
  return isAbsolute(name) ? name : resolve(root, name);
}

/** The script in file `path`: its source (its id its file's name). Throws, saying why, for a file that is none. */
export function readScript(path: string): ScriptSource {
  if (!SCRIPT_FILE.test(path)) throw new Error(`${path}: a script is a .ts or .js file`);
  if (!existsSync(path)) throw new Error(`${path}: no such file`);
  if (statSync(path).size > SCRIPT_BYTES_MOST) throw new Error(`${path}: larger than a script may be`);
  const file = basename(path);
  return { id: scriptIdOf(file), file, code: scriptCode(file, readFileSync(path, "utf8")) };
}

/** The scripts in `addons/` under `root` (the host setup's Scripts row lists them), by file name. */
export function addonScripts(root: string): string[] {
  const dir = join(root, ADDONS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => SCRIPT_FILE.test(f) && statSync(join(dir, f)).isFile())
    .sort();
}

/** Saved stores as files under `dir` (made when first written): `<id>.json`, written whole (a file beside, then renamed). */
export function fileStores(dir: string, log: (line: string) => void = () => {}): SavedStores {
  const fileOf = (id: string): string => join(dir, `${scriptIdOf(id)}.json`);
  return {
    load(id) {
      const file = fileOf(id);
      if (!existsSync(file)) return {};
      try {
        const v = JSON.parse(readFileSync(file, "utf8")) as unknown;
        return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json>) : {};
      } catch (e) {
        log(`script ${id}: its saved store (${file}) is not JSON — it starts empty (${e instanceof Error ? e.message : String(e)})`);
        return {};
      }
    },
    save(id, values) {
      try {
        mkdirSync(dir, { recursive: true });
        const file = fileOf(id);
        writeFileSync(`${file}.new`, `${JSON.stringify(values, null, 1)}\n`);
        renameSync(`${file}.new`, file);
      } catch (e) {
        log(`script ${id}: its saved store could not be written (${e instanceof Error ? e.message : String(e)})`);
      }
    },
  };
}
