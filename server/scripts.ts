/**
 * A server's scripts from its disk (M10 SC3/SC6): the loader seam's file side (src/script/host/host.ts `ScriptSource`).
 *
 * - **Which**: those `--script=FILE` names (again for more; `"scripts"` in server.json), and those its console loads
 *   or reloads while it runs (`script.load`, `script.reload`, server.cfg's lines too). Supports both single-file
 *   scripts (`foo.ts`/`foo.js`) and folder addon packages (`addons/<folder>/scrim.json` -> entry script). A name with
 *   no folder is looked for in `addons/` beside the server first, then as it is.
 * - **What**: a `.js` or `.mjs` file is its code as it is; a `.ts` or `.mts` file is compiled first (Bun's
 *   transpiler: the types go, the code stays — `import … from "scrim"` included). Folder packages validate `scrim.json`
 *   and strictly confine `entry` and relative imports inside the package directory.
 * - **Saved stores** (the scripts' `saved`) are files in `script-data/` beside the server, one a script, JSON.
 */
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileHttp } from "./script-http";
import { sqliteDatabases } from "./sqlite";
import { ADDON_MANIFEST, ADDON_MANIFEST_BYTES_MOST, normalizeManifestEntry, parseAddonManifest } from "../src/client/addon-meta";
import { isAddonPackageName } from "../src/client/desktop-api";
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
 * Where a script named `name` is: in `addons/` under `root` when it has no folder and is there (file or folder package),
 * else as named (from `root`). By default (runtime `script.load` / `script.reload`), the resolved path (following symlinks)
 * must stay inside `root`; CLI startup (`hostScripts`) passes `allowOutside: true` so operators may pass paths outside
 * the server folder.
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

/** Resolve sibling module imports inside a folder addon package, strictly confined to `realPkgDir`. */
function packageModules(realPkgDir: string): (name: string) => string | null {
  return (specifier: string): string | null => {
    const normalized = normalizeManifestEntry(specifier);
    if (!normalized) return null;
    const candidate = resolve(realPkgDir, normalized);
    if (!isInside(realPkgDir, candidate) || !existsSync(candidate)) return null;
    let realTarget: string;
    try {
      realTarget = realpathSync(candidate);
    } catch {
      return null;
    }
    if (!isInside(realPkgDir, realTarget)) return null;
    const stat = statSync(realTarget);
    if (!stat.isFile() || stat.size > SCRIPT_BYTES_MOST) return null;
    return scriptCode(normalized, readFileSync(realTarget, "utf8"));
  };
}

/** Read and compile all server-only scripts declared by a folder addon package (`<pkgDir>/scrim.json`). */
export function readPackageScripts(pkgDir: string): ScriptSource[] {
  const realPkgDir = realpathSync(pkgDir);
  const folderName = basename(pkgDir);
  const manifestPath = join(realPkgDir, ADDON_MANIFEST);
  if (!existsSync(manifestPath)) throw new Error(`${pkgDir}: missing ${ADDON_MANIFEST}`);
  const realManifest = realpathSync(manifestPath);
  if (!isInside(realPkgDir, realManifest)) throw new Error(`${manifestPath}: manifest must stay inside its package folder`);
  const mStat = statSync(realManifest);
  if (!mStat.isFile() || mStat.size > ADDON_MANIFEST_BYTES_MOST) throw new Error(`${manifestPath}: invalid or oversized manifest`);
  const parsed = parseAddonManifest(folderName, readFileSync(realManifest, "utf8"));
  if (!parsed.ok) throw new Error(`${manifestPath}: ${parsed.error}`);

  const scriptEntries = parsed.packageManifest.scripts;
  const out: ScriptSource[] = [];
  const mods = packageModules(realPkgDir);
  const baseId = parsed.manifest.id ?? scriptIdOf(folderName);

  for (let i = 0; i < scriptEntries.length; i++) {
    const entry = scriptEntries[i]!;
    const entryCandidate = resolve(realPkgDir, entry);
    if (!isInside(realPkgDir, entryCandidate)) {
      throw new Error(`${manifestPath}: script "${entry}" must stay inside its package folder`);
    }
    if (!existsSync(entryCandidate)) throw new Error(`${manifestPath}: script "${entry}" not found`);
    const realEntry = realpathSync(entryCandidate);
    if (!isInside(realPkgDir, realEntry)) {
      throw new Error(`${manifestPath}: script "${entry}" escapes its package folder`);
    }
    const eStat = statSync(realEntry);
    if (!eStat.isFile()) throw new Error(`${realEntry}: not a file`);
    if (eStat.size > SCRIPT_BYTES_MOST) throw new Error(`${realEntry}: larger than a script may be`);
    const id = i === 0 ? baseId : `${baseId}-${scriptIdOf(basename(entry))}`;
    out.push({
      id,
      file: `${folderName}/${entry}`,
      code: scriptCode(entry, readFileSync(realEntry, "utf8")),
      modules: mods,
    });
  }
  return out;
}

/** Read and validate a folder addon package (`<pkgDir>/scrim.json` -> primary entry script), strictly confined inside `pkgDir`. */
function readPackageScript(pkgDir: string): ScriptSource {
  const all = readPackageScripts(pkgDir);
  if (all.length === 0) throw new Error(`${pkgDir}: package declares no server scripts`);
  return all[0]!;
}

/** The script in file or folder package `path`: its source. Throws, saying why, for anything invalid. */
export function readScript(path: string): ScriptSource {
  if (!existsSync(path)) throw new Error(`${path}: no such file`);
  const stat = statSync(path);
  if (stat.isDirectory()) return readPackageScript(path);
  if (basename(path) === ADDON_MANIFEST) return readPackageScript(dirname(path));
  if (!SCRIPT_FILE.test(path)) throw new Error(`${path}: a script is a .ts or .js file (or a folder package with ${ADDON_MANIFEST})`);
  if (!stat.isFile()) throw new Error(`${path}: not a file`);
  if (stat.size > SCRIPT_BYTES_MOST) throw new Error(`${path}: larger than a script may be`);
  const file = basename(path);
  return { id: scriptIdOf(file), file, code: scriptCode(file, readFileSync(path, "utf8")) };
}

/** The scripts and folder packages in `addons/` under `root` (the host setup's Scripts row lists them), by name. */
export function addonScripts(root: string): string[] {
  const dir = join(root, ADDONS_DIR);
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isFile() && SCRIPT_FILE.test(entry.name)) {
      out.push(entry.name);
      continue;
    }
    if (entry.isDirectory() && isAddonPackageName(entry.name)) {
      try {
        if (lstatSync(full).isSymbolicLink()) continue;
        readPackageScripts(full);
        out.push(entry.name);
      } catch {
        // Invalid or incomplete package folders are skipped during discovery.
      }
    }
  }
  return out.sort();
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
 * addons/ first — single-file or folder package), their saved stores in script-data/ beside it, their reports in its
 * log, the wall clock's backstop on, a name of the console's own refused (`taken`). A script that cannot be read is
 * said in the log and left out. Its first match's engines are made before it answers: they are attached as that match
 * is made, at its tick 0.
 */
export async function hostScripts(names: readonly string[], log: (line: string) => void, taken: (name: string) => boolean, root = process.cwd(), builtins: readonly ScriptSource[] = []): Promise<ScriptHost> {
  const sources: ScriptSource[] = [...builtins];
  for (const name of names) {
    try {
      const p = scriptPath(root, name, { allowOutside: true });
      const loaded: ScriptSource[] =
        !existsSync(p) && basename(name) === name
          ? (() => {
              const starter = starterCustomScript(name);
              return starter ? [starter] : [readScript(p)];
            })()
          : statSync(p).isDirectory()
            ? readPackageScripts(p)
            : [readScript(p)];
      for (const s of loaded) {
        if (sources.some((o) => o.id === s.id)) log(`script ${name}: another script is called ${s.id} — left out`);
        else sources.push(s);
      }
    } catch (e) {
      log(`script ${name}: ${e instanceof Error ? e.message : String(e)} — left out`);
    }
  }
  const host = new ScriptHost(sources, { report: (r) => log(reportLine(r)), saved: fileStores(join(root, SCRIPT_DATA_DIR), log), database: sqliteDatabases(join(root, SCRIPT_DATA_DIR, "sqlite")), http: await fileHttp(root, log), clock: () => performance.now() }, taken);
  await host.ready();
  return host;
}
