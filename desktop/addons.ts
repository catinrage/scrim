/**
 * The profile's addons/ folder (M10 SC3/SC6 + Dota-style Custom Game packages; %APPDATA%\Scrim\addons):
 * what single player hosts in the page and the host setup's Custom tab / Scripts row list — a hosted game's server
 * finds the same files/packages by name, running in the profile (server/scripts.ts, server/packages.ts).
 *
 * Supports:
 * - Single-file scripts: `addons/foo.ts` / `addons/foo.js`
 * - Dota-style folder addon packages: `addons/<pkg-id>/scrim.json` with custom maps (`maps/*.scrimmap.json`),
 *   static data (`data/*.json`), client-safe assets (`assets/*`), and server-only scripts (`scripts/*.ts|js`).
 * - Scaffolding new folder packages via `createAddonPackage({ id, title, baseMode, baseMap })`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ADDON_MANIFEST, ADDON_MANIFEST_BYTES_MOST, parseAddonManifest, parseAddonMeta, type AddonManifest, type AddonMeta } from "../src/client/addon-meta";
import {
  ADDON_BYTES_MOST,
  cleanCreateAddonPackage,
  cleanToolsProjectPath,
  isAddonFileName,
  isAddonName,
  isAddonPackageName,
  TOOLS_FILE_BYTES_MOST,
  type AddonPackagePayload,
  type AddonScriptEntry,
  type CreateAddonPackageRequest,
  type CreateAddonPackageResult,
  type ToolsPackageFiles,
  type WriteProjectFileResult,
} from "../src/client/desktop-api";
import { MAPS } from "../src/maps";
import { parseJsonMap, serializeMapDef } from "../src/maps/json-map";
import { MAP_BYTES_MOST } from "../src/maps/transfer";
import { isPackageMapPath, PACKAGE_DATA_BYTES_MOST, parseAttributesData, parseItemsData, parseModelsData, parseTeamsData, parseVfxData, type PackageManifest } from "../src/packages";
import { modes } from "../src/sim/teams/modes";
import { ensureAddonUiTypeSupport, readPackageShadersPayload, readPackageUiPayload, readToolsUiSnapshot } from "./addons-ui";

/** What the folder is read/written through (the app's: Node's; a test's: its own). */
export interface AddonFs {
  exists(dir: string): boolean;
  /** The plain files in `dir`, by name. */
  files(dir: string): string[];
  /** Optional: the non-symlink subdirectories in `dir`, by name (for `scrim.json` folder packages). */
  dirs?(dir: string): string[];
  /** Optional: whether `path` is a real non-symlink directory. */
  isDir?(path: string): boolean;
  /** Optional: whether `path` is a symbolic link (even if dangling). */
  isSymlink?(path: string): boolean;
  size(path: string): number;
  /** Read a plain file's UTF-8 text (bounded by `maxBytes` when supported; null if missing, symlink, non-file, or too large). */
  read(path: string, maxBytes?: number): string | null;
  /** Optional: read raw bounded bytes without following symlinks (for binary `ui/` assets). */
  readBytes?(path: string, maxBytes?: number): Uint8Array | null;
  /** Optional: create directory recursively (required for `createAddonPackage`). */
  mkdir?(path: string): void;
  /** Optional: write UTF-8 file text (required for `createAddonPackage`). */
  write?(path: string, text: string): void;
}

const CHUNK_BYTES = 64 * 1024;

/** Open `path` without following symlinks, verify `fstatSync(fd).isFile()` and `size <= maxBytes`, and read bounded bytes directly from `fd`. */
function readBoundedBytes(fs: typeof import("node:fs"), path: string, maxBytes: number): Uint8Array | null {
  if (!Number.isFinite(maxBytes) || maxBytes < 0) return null;
  const nofollow = fs.constants.O_NOFOLLOW ?? 0;
  const flags = fs.constants.O_RDONLY | nofollow | (fs.constants.O_NONBLOCK ?? 0);
  let fd: number | undefined;
  try {
    if (nofollow === 0 && fs.lstatSync(path).isSymbolicLink()) return null;
    fd = fs.openSync(path, flags);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    const cap = maxBytes + 1;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < cap) {
      const want = Math.min(CHUNK_BYTES, cap - total);
      const buf = new Uint8Array(want);
      const n = fs.readSync(fd, buf, 0, want, total);
      if (n <= 0) break;
      total += n;
      if (total > maxBytes) return null;
      chunks.push(n === want ? buf : buf.subarray(0, n));
    }
    if (chunks.length === 0) return new Uint8Array(0);
    const out = chunks.length === 1 ? chunks[0]! : new Uint8Array(total);
    if (chunks.length > 1) {
      let at = 0;
      for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
      }
    }
    return out;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Already closed.
      }
    }
  }
}

function readBoundedText(fs: typeof import("node:fs"), path: string, maxBytes: number): string | null {
  const out = readBoundedBytes(fs, path, maxBytes);
  return out === null ? null : new TextDecoder().decode(out);
}

/** Write UTF-8 text to `path` without following symlinks (refuses symlinks and directories). */
function writeSafeText(fs: typeof import("node:fs"), path: string, text: string): void {
  try {
    const st = fs.lstatSync(path);
    if (st.isSymbolicLink() || !st.isFile()) throw new Error("Target path is a symlink or not a regular file.");
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
  }
  const nofollow = fs.constants.O_NOFOLLOW ?? 0;
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC | nofollow;
  let fd: number | undefined;
  try {
    fd = fs.openSync(path, flags, 0o644);
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new Error("Target path is not a regular file.");
    fs.writeFileSync(fd, text, "utf8");
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Already closed.
      }
    }
  }
}

/** Node's: the app's. */
export function nodeAddonFs(fs: typeof import("node:fs")): AddonFs {
  return {
    exists: (dir) => fs.existsSync(dir),
    files: (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name),
    dirs: (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name),
    isDir: (path) => {
      try {
        return fs.lstatSync(path).isDirectory();
      } catch {
        return false;
      }
    },
    isSymlink: (path) => {
      try {
        return fs.lstatSync(path).isSymbolicLink();
      } catch {
        return false;
      }
    },
    size: (path) => {
      const stat = fs.lstatSync(path);
      return stat.isFile() ? stat.size : Number.POSITIVE_INFINITY;
    },
    read: (path, maxBytes = ADDON_BYTES_MOST) => readBoundedText(fs, path, maxBytes),
    readBytes: (path, maxBytes = ADDON_BYTES_MOST) => readBoundedBytes(fs, path, maxBytes),
    mkdir: (path) => void fs.mkdirSync(path, { recursive: true }),
    write: (path, text) => writeSafeText(fs, path, text),
  };
}

/** The types of a TypeScript text stripped, or null: this runtime cannot. */
export type Strip = (code: string) => string;

/** Node's own stripping (Node 22.13 and later: Electron's), or null. */
export function nodeStrip(): Strip | null {
  const m = (globalThis as { process?: { getBuiltinModule?: (n: string) => unknown } }).process?.getBuiltinModule?.("module") as { stripTypeScriptTypes?: (code: string, o?: { mode?: string }) => string } | undefined;
  const strip = m?.stripTypeScriptTypes;
  return strip ? (code) => strip(code, { mode: "strip" }) : null;
}

/** Embedded at desktop bundle time by `desktop/stage.ts` from `types/scrim.d.ts`. */
declare const __SCRIM_API_DTS__: string | undefined;

/** Minimal fallback if `types/scrim.d.ts` cannot be read in an unusual test harness. */
const FALLBACK_SCRIM_DTS = [
  `// Scrim Script API starter type definitions (never shipped to clients).`,
  `declare module "scrim" {`,
  `  export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };`,
  `  export type Off = () => void;`,
  `  export function on(event: string, handler: (payload: Record<string, unknown>) => void): Off;`,
  `}`,
  ``,
].join("\n");

let cachedScrimDts: string | null = null;

/** Full generated Scrim Script SDK declarations (`types/scrim.d.ts`) for IDE autocomplete. */
export function scrimApiDts(): string {
  if (cachedScrimDts !== null) return cachedScrimDts;
  if (typeof __SCRIM_API_DTS__ === "string" && __SCRIM_API_DTS__.length > 0) {
    cachedScrimDts = Buffer.from(__SCRIM_API_DTS__, "base64").toString("utf8");
    return cachedScrimDts;
  }
  try {
    const dtsPath = resolve(process.cwd(), "types", "scrim.d.ts");
    cachedScrimDts = readFileSync(dtsPath, "utf8");
    return cachedScrimDts;
  } catch {
    return FALLBACK_SCRIM_DTS;
  }
}

/** Zero-config `tsconfig.json` so VS Code / Cursor / TS servers resolve `import { ... } from "scrim"` out of the box. */
export const ADDON_TSCONFIG_JSON = `${JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      lib: ["ES2022"],
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    },
    include: ["scrim.d.ts", "scripts/**/*.ts"],
  },
  null,
  2,
)}\n`;

/** Keep `scrim.d.ts` synced with the full SDK and ensure `tsconfig.json` exists in a custom game package. */
export function ensureAddonTypeSupport(pkgDir: string, fs: AddonFs, join: (...parts: string[]) => string): void {
  if (!fs.write) return;
  try {
    const dtsPath = join(pkgDir, "scrim.d.ts");
    if (!fs.isSymlink?.(dtsPath) && !fs.isDir?.(dtsPath)) {
      const want = scrimApiDts();
      const existing = fs.exists(dtsPath) ? fs.read(dtsPath, TOOLS_FILE_BYTES_MOST) : null;
      if (existing !== want) fs.write(dtsPath, want);
    }
    const tsconfigPath = join(pkgDir, "tsconfig.json");
    if (!fs.exists(tsconfigPath) && !fs.isSymlink?.(tsconfigPath) && !fs.isDir?.(tsconfigPath)) {
      fs.write(tsconfigPath, ADDON_TSCONFIG_JSON);
    }
    ensureAddonUiTypeSupport(pkgDir, fs, join);
  } catch {
    // Non-fatal: type-helper refresh must never block opening a project.
  }
}

/** Scaffold a new Dota-style Custom Game package in `addonsDir/<id>/` with map, data, and starter script. */
export function createAddonPackage(
  addonsDir: string,
  req: CreateAddonPackageRequest,
  fs: AddonFs,
  join: (...parts: string[]) => string,
): CreateAddonPackageResult {
  if (!fs.mkdir || !fs.write) return { ok: false, error: "File creation is unavailable." };
  const clean = cleanCreateAddonPackage(req);
  if (!clean) return { ok: false, error: "Invalid package id, title, baseMode, or baseMap." };
  const modeDef = modes()[clean.baseMode];
  if (!modeDef) return { ok: false, error: `Unknown base mode "${clean.baseMode}".` };
  const mapDef = MAPS.find((m) => m.id === clean.baseMap);
  if (!mapDef) return { ok: false, error: `Unknown base map "${clean.baseMap}".` };

  const pkgDir = join(addonsDir, clean.id);
  if (fs.exists(pkgDir)) return { ok: false, error: `An addon named "${clean.id}" already exists.` };

  const bots = modeDef.teams.map((_, idx) => modeDef.bots?.[idx] ?? 2);
  const serialized = serializeMapDef(mapDef);
  const customMap = {
    ...serialized,
    id: `${clean.id}-map`,
    name: `${clean.title} Map`,
  };

  const manifest = {
    id: clean.id,
    title: clean.title,
    blurb: `Custom ${modeDef.name} game built on ${mapDef.name}.`,
    version: "1.0.0",
    ...(clean.author ? { author: clean.author } : {}),
    baseMode: clean.baseMode,
    map: "maps/main.scrimmap.json",
    defaultHour: 16.5,
    defaultWeather: "clear",
    bots,
    maxPlayers: 10,
    rules: {},
    modeOptions: {},
    scripts: ["scripts/main.ts"],
    data: {
      attributes: "data/attributes.json",
    },
  };

  const attributes = {
    rules: {
      respawnDelay: 3,
      damageScale: 1,
    },
    modeOptions: {
      scoreLimit: 25,
      timeLimit: 600,
    },
    player: {
      maxHp: 100,
    },
    weapons: {},
  };

  const starterScript = [
    `// ${clean.title} — server-only game logic (never sent to clients).`,
    `import { on, store } from "scrim";`,
    ``,
    `store.set("title", ${JSON.stringify(clean.title)});`,
    `store.set("kills", 0);`,
    ``,
    `on("death", () => {`,
    `  const prev = Number(store.get("kills") ?? 0);`,
    `  store.set("kills", prev + 1);`,
    `});`,
    ``,
  ].join("\n");

  try {
    fs.mkdir(join(pkgDir, "maps"));
    fs.mkdir(join(pkgDir, "data"));
    fs.mkdir(join(pkgDir, "scripts"));
    fs.write(join(pkgDir, ADDON_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
    fs.write(join(pkgDir, "maps", "main.scrimmap.json"), `${JSON.stringify(customMap, null, 2)}\n`);
    fs.write(join(pkgDir, "data", "attributes.json"), `${JSON.stringify(attributes, null, 2)}\n`);
    fs.write(join(pkgDir, "scripts", "main.ts"), starterScript);
    ensureAddonTypeSupport(pkgDir, fs, join);
    return { ok: true, id: clean.id, dir: pkgDir };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not scaffold package files." };
  }
}

interface ResolvedPackage {
  readonly pkgDir: string;
  readonly manifest: AddonManifest;
  readonly packageManifest: PackageManifest;
  readonly meta: AddonMeta;
  readonly scriptPaths: readonly { readonly rel: string; readonly full: string }[];
  readonly customMapFile?: string;
  readonly attributesFile?: string;
  readonly teamsFile?: string;
  readonly itemsFile?: string;
  readonly modelsFile?: string;
  readonly vfxFile?: string;
}

export class AddonFolder {
  constructor(
    private readonly dir: string,
    private readonly fs: AddonFs,
    private readonly join: (...parts: string[]) => string,
    private readonly strip: Strip | null = nodeStrip(),
  ) {}

  /** The folder path on disk (for the app to create and reveal in the file manager). */
  get folder(): string {
    return this.dir;
  }

  /** Verify every intermediate directory for `rel` inside `pkgDir` is a real (non-symlink) directory. */
  private resolveSafeSubpath(pkgDir: string, rel: string): string | null {
    const segments = rel.split("/");
    if (this.fs.isDir) {
      let cur = pkgDir;
      for (let i = 0; i < segments.length - 1; i++) {
        cur = this.join(cur, segments[i]!);
        if (!this.fs.isDir(cur)) return null;
      }
    }
    return this.join(pkgDir, ...segments);
  }

  /** Validate and resolve a folder package `addons/<name>/scrim.json`, refusing symlinks & traversal. */
  private resolvePackage(name: string): ResolvedPackage | null {
    if (!isAddonPackageName(name)) return null;
    const pkgDir = this.join(this.dir, name);
    if (this.fs.isDir && !this.fs.isDir(pkgDir)) return null;
    const manifestPath = this.join(pkgDir, ADDON_MANIFEST);
    let raw: string | null;
    try {
      raw = this.fs.read(manifestPath, ADDON_MANIFEST_BYTES_MOST);
    } catch {
      return null;
    }
    if (raw === null) return null;
    const parsed = parseAddonManifest(name, raw);
    if (!parsed.ok) return null;

    const scriptPaths: { readonly rel: string; readonly full: string }[] = [];
    for (const rel of parsed.packageManifest.scripts) {
      if (this.strip === null && /\.m?ts$/i.test(rel)) return null;
      const full = this.resolveSafeSubpath(pkgDir, rel);
      if (!full) return null;
      scriptPaths.push({ rel, full });
    }

    let customMapFile: string | undefined;
    if (isPackageMapPath(parsed.packageManifest.map)) {
      const full = this.resolveSafeSubpath(pkgDir, parsed.packageManifest.map!);
      if (!full) return null;
      customMapFile = full;
    }

    let attributesFile: string | undefined;
    if (parsed.packageManifest.data?.attributes) {
      const full = this.resolveSafeSubpath(pkgDir, parsed.packageManifest.data.attributes);
      if (!full) return null;
      attributesFile = full;
    }

    let teamsFile: string | undefined;
    if (parsed.packageManifest.data?.teams) {
      const full = this.resolveSafeSubpath(pkgDir, parsed.packageManifest.data.teams);
      if (!full) return null;
      teamsFile = full;
    }

    let itemsFile: string | undefined;
    if (parsed.packageManifest.data?.items) {
      const full = this.resolveSafeSubpath(pkgDir, parsed.packageManifest.data.items);
      if (!full) return null;
      itemsFile = full;
    }

    let modelsFile: string | undefined;
    if (parsed.packageManifest.data?.models) {
      const full = this.resolveSafeSubpath(pkgDir, parsed.packageManifest.data.models);
      if (!full) return null;
      modelsFile = full;
    }

    let vfxFile: string | undefined;
    if (parsed.packageManifest.data?.vfx) {
      const full = this.resolveSafeSubpath(pkgDir, parsed.packageManifest.data.vfx);
      if (!full) return null;
      vfxFile = full;
    }

    return {
      pkgDir,
      manifest: parsed.manifest,
      packageManifest: parsed.packageManifest,
      meta: parsed.meta,
      scriptPaths,
      ...(customMapFile ? { customMapFile } : {}),
      ...(attributesFile ? { attributesFile } : {}),
      ...(teamsFile ? { teamsFile } : {}),
      ...(itemsFile ? { itemsFile } : {}),
      ...(modelsFile ? { modelsFile } : {}),
      ...(vfxFile ? { vfxFile } : {}),
    };
  }

  /** The scripts and folder packages there, by name, sorted (a `.ts` one only where it can be stripped). */
  list(): string[] {
    if (!this.fs.exists(this.dir)) return [];
    const singles = this.fs
      .files(this.dir)
      .filter((f) => isAddonFileName(f) && (this.strip !== null || !/\.m?ts$/i.test(f)));
    const packages = (this.fs.dirs?.(this.dir) ?? []).filter((d) => {
      const pkg = this.resolvePackage(d);
      if (!pkg) return false;
      try {
        for (const s of pkg.scriptPaths) {
          if (!Number.isFinite(this.fs.size(s.full))) return false;
        }
        if (pkg.customMapFile && !Number.isFinite(this.fs.size(pkg.customMapFile))) return false;
        return true;
      } catch {
        return false;
      }
    });
    return [...new Set([...singles, ...packages])].sort();
  }

  /** Parsed metadata for addon `name` (from `scrim.json` for packages, or header tags for single-file scripts). */
  meta(name: string): AddonMeta | null {
    if (!isAddonName(name) || !this.list().includes(name)) return null;
    if (isAddonPackageName(name)) return this.resolvePackage(name)?.meta ?? null;
    const path = this.join(this.dir, name);
    let raw: string | null;
    try {
      if (this.fs.size(path) > ADDON_BYTES_MOST) return null;
      raw = this.fs.read(path, ADDON_BYTES_MOST);
    } catch {
      return null;
    }
    return raw === null ? null : parseAddonMeta(name, raw);
  }

  /** Read and compile one script file from disk (bounded, non-symlink, TS-stripped). */
  private readScriptFile(path: string, rel: string): string | null {
    let text: string | null;
    try {
      if (this.fs.size(path) > ADDON_BYTES_MOST) return null;
      text = this.fs.read(path, ADDON_BYTES_MOST);
    } catch {
      return null;
    }
    if (text === null) return null;
    if (!/\.m?ts$/i.test(rel)) return text;
    return this.strip ? this.strip(text) : null;
  }

  /** Primary script `name`'s code as JS, or null: none of that name, too large, invalid manifest, or unstrippable TS. */
  read(name: string): string | null {
    if (!isAddonName(name) || !this.list().includes(name)) return null;
    if (isAddonPackageName(name)) {
      const pkg = this.resolvePackage(name);
      const first = pkg?.scriptPaths[0];
      if (!first) return null;
      return this.readScriptFile(first.full, first.rel);
    }
    return this.readScriptFile(this.join(this.dir, name), name);
  }

  /** All compiled server scripts declared by a folder package (or the single script for a plain file). */
  readScripts(name: string): AddonScriptEntry[] | null {
    if (!isAddonName(name) || !this.list().includes(name)) return null;
    if (!isAddonPackageName(name)) {
      const code = this.readScriptFile(this.join(this.dir, name), name);
      return code === null ? null : [{ file: name, code }];
    }
    const pkg = this.resolvePackage(name);
    if (!pkg) return null;
    const out: AddonScriptEntry[] = [];
    for (const s of pkg.scriptPaths) {
      const code = this.readScriptFile(s.full, s.rel);
      if (code === null) return null;
      out.push({ file: `${name}/${s.rel}`, code });
    }
    return out;
  }

  /** Read a folder package's custom map (`maps/*.scrimmap.json`) and `data/*.json` files for local play. */
  packageData(name: string): AddonPackagePayload | null {
    if (!isAddonPackageName(name) || !this.list().includes(name)) return null;
    const pkg = this.resolvePackage(name);
    if (!pkg) return null;
    let mapJson: string | undefined;
    let attributesJson: string | undefined;
    let teamsJson: string | undefined;
    let itemsJson: string | undefined;
    let modelsJson: string | undefined;
    let vfxJson: string | undefined;
    try {
      if (pkg.customMapFile) {
        if (this.fs.size(pkg.customMapFile) > MAP_BYTES_MOST) return null;
        const text = this.fs.read(pkg.customMapFile, MAP_BYTES_MOST);
        if (text === null) return null;
        mapJson = text;
      }
      if (pkg.attributesFile) {
        if (this.fs.size(pkg.attributesFile) > PACKAGE_DATA_BYTES_MOST) return null;
        const text = this.fs.read(pkg.attributesFile, PACKAGE_DATA_BYTES_MOST);
        if (text === null) return null;
        attributesJson = text;
      }
      if (pkg.teamsFile) {
        if (this.fs.size(pkg.teamsFile) > PACKAGE_DATA_BYTES_MOST) return null;
        const text = this.fs.read(pkg.teamsFile, PACKAGE_DATA_BYTES_MOST);
        if (text === null) return null;
        teamsJson = text;
      }
      if (pkg.itemsFile) {
        if (this.fs.size(pkg.itemsFile) > PACKAGE_DATA_BYTES_MOST) return null;
        const text = this.fs.read(pkg.itemsFile, PACKAGE_DATA_BYTES_MOST);
        if (text === null) return null;
        itemsJson = text;
      }
      if (pkg.modelsFile) {
        if (this.fs.size(pkg.modelsFile) > PACKAGE_DATA_BYTES_MOST) return null;
        const text = this.fs.read(pkg.modelsFile, PACKAGE_DATA_BYTES_MOST);
        if (text === null) return null;
        modelsJson = text;
      }
      if (pkg.vfxFile) {
        if (this.fs.size(pkg.vfxFile) > PACKAGE_DATA_BYTES_MOST) return null;
        const text = this.fs.read(pkg.vfxFile, PACKAGE_DATA_BYTES_MOST);
        if (text === null) return null;
        vfxJson = text;
      }
    } catch {
      return null;
    }
    const uiPayload = readPackageUiPayload(pkg.pkgDir, pkg.packageManifest, this.fs, this.join, this.strip);
    const shaderFiles = readPackageShadersPayload(pkg.pkgDir, this.fs, this.join);
    return {
      ...(mapJson !== undefined ? { mapJson } : {}),
      ...(attributesJson !== undefined ? { attributesJson } : {}),
      ...(teamsJson !== undefined ? { teamsJson } : {}),
      ...(itemsJson !== undefined ? { itemsJson } : {}),
      ...(modelsJson !== undefined ? { modelsJson } : {}),
      ...(vfxJson !== undefined ? { vfxJson } : {}),
      ...(uiPayload ? { uiEntry: uiPayload.uiEntry, uiFiles: uiPayload.uiFiles } : {}),
      ...(shaderFiles ? { shaderFiles } : {}),
    };
  }

  /** Scaffold a new Dota-style Custom Game package inside this `addons/` folder. */
  createPackage(req: CreateAddonPackageRequest): CreateAddonPackageResult {
    return createAddonPackage(this.dir, req, this.fs, this.join);
  }

  /** Write a validated JSON v2 map directly back into an existing folder package's custom map file. */
  writePackageMap(name: string, json: string): boolean {
    if (!this.fs.write || !isAddonPackageName(name) || typeof json !== "string" || json.length === 0 || json.length > MAP_BYTES_MOST) return false;
    if (!this.list().includes(name)) return false;
    const pkg = this.resolvePackage(name);
    if (!pkg?.customMapFile) return false;
    try {
      // Strictly validate JSON Map Schema v2 before writing to disk.
      parseJsonMap(json);
      this.fs.write(pkg.customMapFile, json.endsWith("\n") ? json : `${json}\n`);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Resolve an existing package's directory on disk for `revealProject` (zero traversal, non-symlink dir with `scrim.json`).
   * Returns null if `name` is invalid, a symlink, or not a package folder.
   */
  projectDir(name: string): string | null {
    if (!isAddonPackageName(name)) return null;
    const pkgDir = this.join(this.dir, name);
    if (this.fs.isSymlink?.(pkgDir)) return null;
    if (this.fs.isDir ? !this.fs.isDir(pkgDir) : !this.fs.exists(pkgDir)) return null;
    const manifestPath = this.join(pkgDir, ADDON_MANIFEST);
    if (this.fs.isSymlink?.(manifestPath) || !this.fs.exists(manifestPath)) return null;
    return pkgDir;
  }

  /**
   * Read a Custom Game package's editable project files (`scrim.json`, `maps/*.scrimmap.json`,
   * `data/attributes.json`, `data/teams.json`, and script list) for Scrim Tools, refusing traversal and symlinks.
   */
  readProject(name: string): ToolsPackageFiles | null {
    const pkgDir = this.projectDir(name);
    if (!pkgDir) return null;
    ensureAddonTypeSupport(pkgDir, this.fs, this.join);
    const manifestPath = this.join(pkgDir, ADDON_MANIFEST);
    let manifestJson: string | null;
    try {
      manifestJson = this.fs.read(manifestPath, ADDON_MANIFEST_BYTES_MOST);
    } catch {
      return null;
    }
    if (manifestJson === null) return null;
    const parsed = parseAddonManifest(name, manifestJson);
    if (!parsed.ok) return null;

    let mapPath: string | undefined;
    let mapJson: string | undefined;
    if (isPackageMapPath(parsed.packageManifest.map)) {
      mapPath = parsed.packageManifest.map!;
      const full = this.resolveSafeSubpath(pkgDir, mapPath);
      if (full && !this.fs.isSymlink?.(full)) {
        try {
          const text = this.fs.read(full, MAP_BYTES_MOST);
          if (text !== null) mapJson = text;
        } catch {
          // Map file missing or unreadable; keep mapPath so Tools can show or recreate it.
        }
      }
    }

    const readOptionalJson = (rel: string): string | undefined => {
      const full = this.resolveSafeSubpath(pkgDir, rel);
      if (!full || this.fs.isSymlink?.(full)) return undefined;
      try {
        const text = this.fs.read(full, PACKAGE_DATA_BYTES_MOST);
        return text ?? undefined;
      } catch {
        return undefined;
      }
    };

    const attributesJson = readOptionalJson(parsed.packageManifest.data?.attributes ?? "data/attributes.json");
    const teamsJson = readOptionalJson(parsed.packageManifest.data?.teams ?? "data/teams.json");
    const itemsJson = readOptionalJson(parsed.packageManifest.data?.items ?? "data/items.json");
    const modelsJson = readOptionalJson(parsed.packageManifest.data?.models ?? "data/models.json");
    const vfxJson = readOptionalJson(parsed.packageManifest.data?.vfx ?? "data/vfx.json");

    const scriptSet = new Set<string>(parsed.packageManifest.scripts);
    const scriptsDir = this.join(pkgDir, "scripts");
    if (!this.fs.isSymlink?.(scriptsDir) && (this.fs.isDir ? this.fs.isDir(scriptsDir) : this.fs.exists(scriptsDir))) {
      try {
        for (const file of this.fs.files(scriptsDir)) {
          if (isAddonFileName(file)) scriptSet.add(`scripts/${file}`);
        }
      } catch {
        // Ignore unreadable scripts directory.
      }
    }

    const uiSnap = readToolsUiSnapshot(pkgDir, this.fs, this.join);

    return {
      id: parsed.packageManifest.id,
      dir: pkgDir,
      manifestJson,
      ...(mapPath ? { mapPath } : {}),
      ...(mapJson !== undefined ? { mapJson } : {}),
      ...(attributesJson !== undefined ? { attributesJson } : {}),
      ...(teamsJson !== undefined ? { teamsJson } : {}),
      ...(itemsJson !== undefined ? { itemsJson } : {}),
      ...(modelsJson !== undefined ? { modelsJson } : {}),
      ...(vfxJson !== undefined ? { vfxJson } : {}),
      scripts: [...scriptSet].sort(),
      ...uiSnap,
    };
  }

  /**
   * Safely write an allowlisted project file inside `addons/<name>/` (`scrim.json`, `maps/*.scrimmap.json`,
   * `data/attributes.json`, `data/teams.json`, `scripts/*.ts|js`). Rejects traversal, absolute paths, symlinks,
   * payloads over 4 MB, and invalid JSON schemas before touching disk.
   */
  writeProjectFile(name: string, relPath: string, content: string): WriteProjectFileResult {
    if (!this.fs.write) return { ok: false, error: "File writing is unavailable." };
    if (!isAddonPackageName(name)) return { ok: false, error: "Invalid project name." };
    const cleanRel = cleanToolsProjectPath(relPath);
    if (!cleanRel) return { ok: false, error: "Path is not an allowlisted project file." };
    if (typeof content !== "string") return { ok: false, error: "File content must be a string." };
    const byteLen = Buffer.byteLength(content, "utf8");
    if (byteLen > TOOLS_FILE_BYTES_MOST) return { ok: false, error: "File content exceeds the 4 MB limit." };

    const pkgDir = this.projectDir(name);
    if (!pkgDir) return { ok: false, error: `Project "${name}" was not found.` };

    // Validate structured JSON files before writing anything to disk.
    try {
      if (cleanRel === ADDON_MANIFEST) {
        if (byteLen > ADDON_MANIFEST_BYTES_MOST) return { ok: false, error: "scrim.json exceeds size limit." };
        const parsed = parseAddonManifest(name, content);
        if (!parsed.ok) return { ok: false, error: parsed.error };
      } else if (cleanRel.startsWith("maps/")) {
        if (byteLen > MAP_BYTES_MOST) return { ok: false, error: "Map file exceeds size limit." };
        parseJsonMap(content);
      } else if (cleanRel === "data/attributes.json") {
        if (byteLen > PACKAGE_DATA_BYTES_MOST) return { ok: false, error: "attributes.json exceeds size limit." };
        parseAttributesData(content);
      } else if (cleanRel === "data/teams.json") {
        if (byteLen > PACKAGE_DATA_BYTES_MOST) return { ok: false, error: "teams.json exceeds size limit." };
        parseTeamsData(content);
      } else if (cleanRel === "data/items.json") {
        if (byteLen > PACKAGE_DATA_BYTES_MOST) return { ok: false, error: "items.json exceeds size limit." };
        parseItemsData(content);
      } else if (cleanRel === "data/models.json") {
        if (byteLen > PACKAGE_DATA_BYTES_MOST) return { ok: false, error: "models.json exceeds size limit." };
        parseModelsData(content);
      } else if (cleanRel === "data/vfx.json") {
        if (byteLen > PACKAGE_DATA_BYTES_MOST) return { ok: false, error: "vfx.json exceeds size limit." };
        parseVfxData(content);
      }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Invalid file content." };
    }

    // Verify every intermediate directory is real (no symlinks), creating missing allowed subdirs safely.
    const segments = cleanRel.split("/");
    let cur = pkgDir;
    for (let i = 0; i < segments.length - 1; i++) {
      cur = this.join(cur, segments[i]!);
      if (this.fs.isSymlink?.(cur)) return { ok: false, error: "Symlinks are not allowed in project paths." };
      if (!this.fs.exists(cur)) {
        if (!this.fs.mkdir) return { ok: false, error: "Cannot create project subdirectory." };
        try {
          this.fs.mkdir(cur);
        } catch (err) {
          return { ok: false, error: err instanceof Error ? err.message : "Could not create project subdirectory." };
        }
      }
      if (this.fs.isDir && !this.fs.isDir(cur)) return { ok: false, error: "Target parent path is not a directory." };
    }

    const target = this.join(cur, segments[segments.length - 1]!);
    if (this.fs.isSymlink?.(target)) return { ok: false, error: "Refusing to write through a symlink." };
    if (this.fs.isDir?.(target)) return { ok: false, error: "Target path is a directory." };

    try {
      this.fs.write(target, content);
      if (cleanRel.startsWith("ui/")) ensureAddonUiTypeSupport(pkgDir, this.fs, this.join);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Could not write project file." };
    }
  }
}
