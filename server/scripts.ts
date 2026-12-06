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
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileHttp } from "./script-http";
import { sqliteDatabases } from "./sqlite";
import { starterCustomScript } from "../src/custom-games/catalog";
import { ScriptHost, scriptIdOf, type ScriptSource } from "../src/script/host/host";
import type { SavedStores, ScriptReport } from "../src/script/host/options";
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

function isInside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * Where a script named `name` is: in `addons/` under `root` when it has no folder and is there, else as named (from `root`).
 * By default (runtime `script.load`), the resolved path (following symlinks) must stay inside `root`; CLI startup
 * (`hostScripts`) passes `allowOutside: true` so operators may pass paths outside the server folder.
 */
export function scriptPath(root: string, name: string, options: { readonly allowOutside?: boolean } = {}): string {
  if (options.allowOutside === true) {
    const bare = basename(name) === name;
    const inAddons = join(root, ADDONS_DIR, name);
    if (bare && existsSync(inAddons)) return inAddons;
    return isAbsolute(name) ? name : resolve(root, name);
  }
  if (name === "" || name !== name.trim() || name.includes("\0") || name.includes("\\")) {
    throw new Error(`${name}: script path must stay inside the server's folder`);
  }
  const resolvedRoot = resolve(root);
  const realRoot = existsSync(resolvedRoot) ? realpathSync(resolvedRoot) : resolvedRoot;
  const bare = !name.includes("/") && basename(name) === name && name !== "." && name !== "..";
  const inAddons = resolve(resolvedRoot, ADDONS_DIR, name);
  const candidate = bare && existsSync(inAddons) ? inAddons : isAbsolute(name) ? resolve(name) : resolve(resolvedRoot, name);
  if (!isInside(resolvedRoot, candidate)) {
    throw new Error(`${name}: script path must stay inside the server's folder`);
  }
  if (existsSync(candidate)) {
    const realTarget = realpathSync(candidate);
    if (!isInside(realRoot, realTarget)) {
      throw new Error(`${name}: script path must stay inside the server's folder`);
    }
    return realTarget;
  }
  return candidate;
}

/** The script in file `path`: its source (its id its file's name). Throws, saying why, for a file that is none. */
export function readScript(path: string): ScriptSource {
  if (!SCRIPT_FILE.test(path)) throw new Error(`${path}: a script is a .ts or .js file`);
  if (!existsSync(path)) throw new Error(`${path}: no such file`);
  const stat = statSync(path);
  if (!stat.isFile()) throw new Error(`${path}: not a file`);
  if (stat.size > SCRIPT_BYTES_MOST) throw new Error(`${path}: larger than a script may be`);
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

/** The scripts' reports as the server's log has them: "script gun-game: …". */
export const reportLine = (r: ScriptReport): string => `script ${r.script}: ${r.level === "info" ? "" : `${r.level}: `}${r.text}`;

/**
 * The host of a server's scripts (server/main.ts): those `config` names, read from `root` (a bare name from its
 * addons/ first), their saved stores in script-data/ beside it, their reports in its log, the wall clock's backstop
 * on, a name of the console's own refused (`taken`). A script that cannot be read is said in the log and left out.
 * Its first match's engines are made before it answers: they are attached as that match is made, at its tick 0.
 */
export async function hostScripts(names: readonly string[], log: (line: string) => void, taken: (name: string) => boolean, root = process.cwd(), builtins: readonly ScriptSource[] = []): Promise<ScriptHost> {
  const sources: ScriptSource[] = [...builtins];
  for (const name of names) {
    try {
      const p = scriptPath(root, name, { allowOutside: true });
      const s = !existsSync(p) && basename(name) === name ? (starterCustomScript(name) ?? readScript(p)) : readScript(p);
      if (sources.some((o) => o.id === s.id)) log(`script ${name}: another script is called ${s.id} — left out`);
      else sources.push(s);
    } catch (e) {
      log(`script ${name}: ${e instanceof Error ? e.message : String(e)} — left out`);
    }
  }
  const host = new ScriptHost(sources, { report: (r) => log(reportLine(r)), saved: fileStores(join(root, SCRIPT_DATA_DIR), log), database: sqliteDatabases(join(root, SCRIPT_DATA_DIR, "sqlite")), http: await fileHttp(root, log), clock: () => performance.now() }, taken);
  await host.ready();
  return host;
}
