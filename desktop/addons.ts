/**
 * The profile's addons/ folder (M10 SC3: scripts; %APPDATA%\Scrim\addons): what single player hosts in the page and
 * the host setup's Scripts row lists — a hosted game's server finds the same files by name, running in the profile
 * (server/scripts.ts). The page reaches it by the bridge (desktop/bridge.ts), by an addon's bare name alone
 * (src/client/desktop-api.ts `isAddonName`): never a path.
 *
 * A TypeScript file is handed over with its types stripped (Node's own `stripTypeScriptTypes`: the types go, the code
 * and its places stay — what a modder writes against scrim.d.ts needs nothing more); where this Node has none, a
 * `.ts` file is not listed.
 */
import { ADDON_BYTES_MOST, isAddonName } from "../src/client/desktop-api";

/** What the folder is read through (the app's: Node's; a test's: its own). */
export interface AddonFs {
  exists(dir: string): boolean;
  /** The plain files in `dir`, by name. */
  files(dir: string): string[];
  size(path: string): number;
  read(path: string): string;
}

/** Node's: the app's. */
export function nodeAddonFs(fs: typeof import("node:fs")): AddonFs {
  return {
    exists: (dir) => fs.existsSync(dir),
    files: (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name),
    size: (path) => fs.statSync(path).size,
    read: (path) => fs.readFileSync(path, "utf8"),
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

export class AddonFolder {
  constructor(
    private readonly dir: string,
    private readonly fs: AddonFs,
    private readonly join: (...parts: string[]) => string,
    private readonly strip: Strip | null = nodeStrip(),
  ) {}

  /** The scripts there, by name, sorted (a `.ts` one only where it can be stripped). */
  list(): string[] {
    if (!this.fs.exists(this.dir)) return [];
    return this.fs
      .files(this.dir)
      .filter((f) => isAddonName(f) && (this.strip !== null || !/\.m?ts$/i.test(f)))
      .sort();
  }

  /** Script `name`'s code as JS, or null: none of that name, too large, or a TypeScript one this runtime cannot strip. */
  read(name: string): string | null {
    if (!isAddonName(name) || !this.list().includes(name)) return null;
    const path = this.join(this.dir, name);
    if (this.fs.size(path) > ADDON_BYTES_MOST) return null;
    const text = this.fs.read(path);
    if (!/\.m?ts$/i.test(name)) return text;
    return this.strip ? this.strip(text) : null;
  }
}
