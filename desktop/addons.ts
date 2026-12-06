/**
 * The profile's addons/ folder (M10 SC3/SC6: scripts & folder packages; %APPDATA%\Scrim\addons): what single player
 * hosts in the page and the host setup's Scripts row lists — a hosted game's server finds the same files/packages by
 * name, running in the profile (server/scripts.ts). The page reaches it by the bridge (desktop/bridge.ts), by an
 * addon's bare name alone (src/client/desktop-api.ts `isAddonName`): never a path.
 *
 * Supports both:
 * - Single-file scripts: `addons/foo.ts` / `addons/foo.js`
 * - Folder addon packages: `addons/my-mod/scrim.json` -> entry script strictly confined inside `addons/my-mod/`
 *
 * A TypeScript file is handed over with its types stripped (Node's own `stripTypeScriptTypes`: the types go, the code
 * and its places stay — what a modder writes against scrim.d.ts needs nothing more); where this Node has none, a
 * `.ts` file is not listed.
 */
import { ADDON_MANIFEST, ADDON_MANIFEST_BYTES_MOST, parseAddonManifest, parseAddonMeta, type AddonManifest, type AddonMeta } from "../src/client/addon-meta";
import { ADDON_BYTES_MOST, isAddonFileName, isAddonName, isAddonPackageName } from "../src/client/desktop-api";

/** What the folder is read through (the app's: Node's; a test's: its own). */
export interface AddonFs {
  exists(dir: string): boolean;
  /** The plain files in `dir`, by name. */
  files(dir: string): string[];
  /** Optional: the non-symlink subdirectories in `dir`, by name (for `scrim.json` folder packages). */
  dirs?(dir: string): string[];
  /** Optional: whether `path` is a real non-symlink directory. */
  isDir?(path: string): boolean;
  size(path: string): number;
  /** Read a plain file's UTF-8 text (bounded by `maxBytes` when supported; null if missing, symlink, non-file, or too large). */
  read(path: string, maxBytes?: number): string | null;
}

const CHUNK_BYTES = 64 * 1024;

/** Open `path` without following symlinks, verify `fstatSync(fd).isFile()` and `size <= maxBytes`, and read bounded bytes directly from `fd`. */
function readBoundedText(fs: typeof import("node:fs"), path: string, maxBytes: number): string | null {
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
    if (chunks.length === 0) return "";
    const out = chunks.length === 1 ? chunks[0]! : new Uint8Array(total);
    if (chunks.length > 1) {
      let at = 0;
      for (const chunk of chunks) {
        out.set(chunk, at);
        at += chunk.length;
      }
    }
    return new TextDecoder().decode(out);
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
    size: (path) => {
      const stat = fs.lstatSync(path);
      return stat.isFile() ? stat.size : Number.POSITIVE_INFINITY;
    },
    read: (path, maxBytes = ADDON_BYTES_MOST) => readBoundedText(fs, path, maxBytes),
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

interface ResolvedPackage {
  readonly manifest: AddonManifest;
  readonly meta: AddonMeta;
  readonly entryPath: string;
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

  /** Validate and resolve a folder package `addons/<name>/scrim.json` -> entry path, refusing symlinks & traversal. */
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
    if (this.strip === null && /\.m?ts$/i.test(parsed.manifest.entry)) return null;
    // Verify every intermediate directory inside the package is a real (non-symlink) directory.
    const segments = parsed.manifest.entry.split("/");
    if (this.fs.isDir) {
      let cur = pkgDir;
      for (let i = 0; i < segments.length - 1; i++) {
        cur = this.join(cur, segments[i]!);
        if (!this.fs.isDir(cur)) return null;
      }
    }
    const entryPath = this.join(pkgDir, ...segments);
    return { manifest: parsed.manifest, meta: parsed.meta, entryPath };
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
        return Number.isFinite(this.fs.size(pkg.entryPath));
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

  /** Script `name`'s code as JS, or null: none of that name, too large, invalid manifest, or a TypeScript one this runtime cannot strip. */
  read(name: string): string | null {
    if (!isAddonName(name) || !this.list().includes(name)) return null;
    if (isAddonPackageName(name)) {
      const pkg = this.resolvePackage(name);
      if (!pkg) return null;
      let text: string | null;
      try {
        if (this.fs.size(pkg.entryPath) > ADDON_BYTES_MOST) return null;
        text = this.fs.read(pkg.entryPath, ADDON_BYTES_MOST);
      } catch {
        return null;
      }
      if (text === null) return null;
      if (!/\.m?ts$/i.test(pkg.manifest.entry)) return text;
      return this.strip ? this.strip(text) : null;
    }
    const path = this.join(this.dir, name);
    let text: string | null;
    try {
      if (this.fs.size(path) > ADDON_BYTES_MOST) return null;
      text = this.fs.read(path, ADDON_BYTES_MOST);
    } catch {
      return null;
    }
    if (text === null) return null;
    if (!/\.m?ts$/i.test(name)) return text;
    return this.strip ? this.strip(text) : null;
  }
}
