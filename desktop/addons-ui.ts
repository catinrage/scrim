/**
 * Custom UI (`ui/`) helpers for desktop `AddonFolder` (`desktop/addons.ts`):
 * - Syncs `scrim-ui.d.ts` (and `ui/tsconfig.json`) beside `scrim.d.ts` when a package contains `ui/`.
 * - Reads bounded, non-symlink `ui/` assets (transpiling `ui/*.ts` -> `ui/*.js` via `strip`) for
 *   local single-player play and Scrim Tools `.scrimpack` previews.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TOOLS_FILE_BYTES_MOST } from "../src/client/desktop-api";
import {
  DEFAULT_UI_ENTRY,
  MAX_PACKAGE_PATH_DEPTH,
  MAX_PACKAGE_SHADERS,
  normalizeUiAssetPath,
  normalizeUiSourcePath,
  normalizeUiTsPath,
  PACK_FILES_MAX,
  PACKAGE_SHADER_BYTES_MOST,
  SCRIM_UI_DTS,
  SHADER_FILE_RE,
  UI_FILE_BYTES_MOST,
  type PackageManifest,
} from "../src/packages";
import type { AddonFs, Strip } from "./addons";

/** Embedded at desktop bundle time by `desktop/stage.ts` from `types/scrim-ui.d.ts`. */
declare const __SCRIM_UI_DTS__: string | undefined;

let cachedScrimUiDts: string | null = null;

/** Full Scrim Panorama UI SDK declarations (`types/scrim-ui.d.ts`) for IDE autocomplete. */
export function scrimUiDts(): string {
  if (cachedScrimUiDts !== null) return cachedScrimUiDts;
  if (typeof __SCRIM_UI_DTS__ === "string" && __SCRIM_UI_DTS__.length > 0) {
    cachedScrimUiDts = Buffer.from(__SCRIM_UI_DTS__, "base64").toString("utf8");
    return cachedScrimUiDts;
  }
  try {
    const dtsPath = resolve(process.cwd(), "types", "scrim-ui.d.ts");
    cachedScrimUiDts = readFileSync(dtsPath, "utf8");
    return cachedScrimUiDts;
  } catch {
    return SCRIM_UI_DTS;
  }
}

/** Dedicated `ui/tsconfig.json` giving `ui/*.ts` full DOM + `ScrimUI` IntelliSense without polluting server `scripts/`. */
export const UI_TSCONFIG_JSON = `${JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      lib: ["ES2022", "DOM", "DOM.Iterable"],
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    },
    include: ["../scrim-ui.d.ts", "./**/*.ts"],
  },
  null,
  2,
)}\n`;

/** Ensure `scrim-ui.d.ts` (and `ui/tsconfig.json`) exist and stay fresh whenever a package has a `ui/` folder. */
export function ensureAddonUiTypeSupport(pkgDir: string, fs: AddonFs, join: (...parts: string[]) => string): void {
  if (!fs.write) return;
  const uiDir = join(pkgDir, "ui");
  if (fs.isSymlink?.(uiDir)) return;
  const hasUi = fs.isDir ? fs.isDir(uiDir) : fs.exists(uiDir);
  if (!hasUi) return;
  try {
    const uiDtsPath = join(pkgDir, "scrim-ui.d.ts");
    if (!fs.isSymlink?.(uiDtsPath) && !fs.isDir?.(uiDtsPath)) {
      const want = scrimUiDts();
      const existing = fs.exists(uiDtsPath) ? fs.read(uiDtsPath, TOOLS_FILE_BYTES_MOST) : null;
      if (existing !== want) fs.write(uiDtsPath, want);
    }
    const uiTsconfig = join(uiDir, "tsconfig.json");
    if (!fs.exists(uiTsconfig) && !fs.isSymlink?.(uiTsconfig) && !fs.isDir?.(uiTsconfig)) {
      fs.write(uiTsconfig, UI_TSCONFIG_JSON);
    }
  } catch {
    // Non-fatal: type-helper refresh must never block opening a project.
  }
}

const UI_TEXT_EXT_RE = /\.(?:html|css|ts|js|svg|json)$/i;
const UI_MAX_TOTAL_BYTES = 16 * 1024 * 1024;
const enc = new TextEncoder();

function encodeBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

function walkUiFiles(
  pkgDir: string,
  fs: AddonFs,
  join: (...parts: string[]) => string,
  visit: (rel: string, full: string) => void,
): void {
  const uiDir = join(pkgDir, "ui");
  if (fs.isSymlink?.(uiDir)) return;
  if (fs.isDir ? !fs.isDir(uiDir) : !fs.exists(uiDir)) return;
  let seen = 0;

  const walk = (dir: string, prefix: string, depth: number): void => {
    if (depth > MAX_PACKAGE_PATH_DEPTH || seen >= PACK_FILES_MAX) return;
    let files: string[];
    try {
      files = fs.files(dir);
    } catch {
      return;
    }
    for (const file of files) {
      if (file.startsWith(".") || seen >= PACK_FILES_MAX) continue;
      const full = join(dir, file);
      if (fs.isSymlink?.(full)) continue;
      seen++;
      visit(`${prefix}/${file}`, full);
    }
    let dirs: string[];
    try {
      dirs = fs.dirs?.(dir) ?? [];
    } catch {
      return;
    }
    for (const sub of dirs) {
      if (sub.startsWith(".") || seen >= PACK_FILES_MAX) continue;
      const full = join(dir, sub);
      if (fs.isSymlink?.(full)) continue;
      walk(full, `${prefix}/${sub}`, depth + 1);
    }
  };

  walk(uiDir, "ui", 1);
}

/**
 * Read client-safe `ui/` files for local single-player play (base64-encoded bytes, `ui/*.ts` stripped to `.js`).
 * Returns undefined if no valid HTML entry exists.
 */
export function readPackageUiPayload(
  pkgDir: string,
  manifest: PackageManifest,
  fs: AddonFs,
  join: (...parts: string[]) => string,
  strip: Strip | null,
): { readonly uiEntry: string; readonly uiFiles: Readonly<Record<string, string>> } | undefined {
  const rawFiles = new Map<string, Uint8Array>();
  const explicitJs = new Set<string>();
  const pendingTs: { readonly rel: string; readonly full: string }[] = [];
  let totalBytes = 0;

  walkUiFiles(pkgDir, fs, join, (rel, full) => {
    if (rel.toLowerCase() === "ui/tsconfig.json") return;
    const tsPath = normalizeUiTsPath(rel);
    if (tsPath) {
      pendingTs.push({ rel: tsPath, full });
      return;
    }
    const assetPath = normalizeUiAssetPath(rel);
    if (!assetPath) return;
    try {
      const sz = fs.size(full);
      if (!Number.isFinite(sz) || sz > UI_FILE_BYTES_MOST || totalBytes + sz > UI_MAX_TOTAL_BYTES) return;
      const bytes = fs.readBytes ? fs.readBytes(full, UI_FILE_BYTES_MOST) : (() => {
        const text = fs.read(full, UI_FILE_BYTES_MOST);
        return text === null ? null : enc.encode(text);
      })();
      if (!bytes) return;
      totalBytes += bytes.byteLength;
      rawFiles.set(assetPath, bytes);
      if (assetPath.endsWith(".js")) explicitJs.add(assetPath);
    } catch {
      // Skip unreadable file.
    }
  });

  if (strip) {
    for (const item of pendingTs) {
      const jsPath = item.rel.replace(/\.ts$/i, ".js");
      if (explicitJs.has(jsPath)) continue;
      try {
        const text = fs.read(item.full, UI_FILE_BYTES_MOST);
        if (text === null) continue;
        const compiled = enc.encode(strip(text));
        if (totalBytes + compiled.byteLength > UI_MAX_TOTAL_BYTES) continue;
        totalBytes += compiled.byteLength;
        rawFiles.set(jsPath, compiled);
      } catch {
        // Skip broken TS file.
      }
    }
  }

  const wantedEntry = manifest.ui?.entry ?? DEFAULT_UI_ENTRY;
  if (!rawFiles.has(wantedEntry)) return undefined;

  const uiFiles: Record<string, string> = {};
  for (const [k, v] of rawFiles) uiFiles[k] = encodeBase64(v);
  return { uiEntry: wantedEntry, uiFiles };
}

/** Read `ui/` file paths and UTF-8 text sources for Scrim Tools (`readProject`). */
export function readToolsUiSnapshot(
  pkgDir: string,
  fs: AddonFs,
  join: (...parts: string[]) => string,
): { readonly uiFiles?: readonly string[]; readonly uiSources?: Readonly<Record<string, string>> } {
  const uiFiles: string[] = [];
  const uiSources: Record<string, string> = {};
  let totalBytes = 0;

  walkUiFiles(pkgDir, fs, join, (rel, full) => {
    if (rel.toLowerCase() === "ui/tsconfig.json") return;
    const norm = normalizeUiSourcePath(rel);
    if (!norm) return;
    uiFiles.push(norm);
    if (UI_TEXT_EXT_RE.test(norm)) {
      try {
        const sz = fs.size(full);
        if (Number.isFinite(sz) && sz <= UI_FILE_BYTES_MOST && totalBytes + sz <= UI_MAX_TOTAL_BYTES) {
          const text = fs.read(full, UI_FILE_BYTES_MOST);
          if (text !== null) {
            totalBytes += text.length;
            uiSources[norm] = text;
          }
        }
      } catch {
        // Ignore unreadable UI source file.
      }
    }
  });

  uiFiles.sort();
  if (uiFiles.length === 0) return {};
  return {
    uiFiles,
    ...(Object.keys(uiSources).length > 0 ? { uiSources } : {}),
  };
}

/** Read bounded, non-symlink `shaders/*.frag` sources from a local folder package for single-player play. */
export function readPackageShadersPayload(
  pkgDir: string,
  fs: AddonFs,
  join: (...parts: string[]) => string,
): Readonly<Record<string, string>> | undefined {
  const shadersDir = join(pkgDir, "shaders");
  if (fs.isSymlink?.(shadersDir)) return undefined;
  if (!(fs.isDir ? fs.isDir(shadersDir) : fs.exists(shadersDir))) return undefined;
  let names: readonly string[];
  try {
    names = fs.files(shadersDir);
  } catch {
    return undefined;
  }
  const out: Record<string, string> = {};
  let count = 0;
  for (const name of [...names].sort()) {
    if (count >= MAX_PACKAGE_SHADERS) break;
    const rel = `shaders/${name}`;
    if (!SHADER_FILE_RE.test(rel)) continue;
    const full = join(shadersDir, name);
    if (fs.isSymlink?.(full)) continue;
    try {
      const sz = fs.size(full);
      if (!Number.isFinite(sz) || sz <= 0 || sz > PACKAGE_SHADER_BYTES_MOST) continue;
      const text = fs.read(full, PACKAGE_SHADER_BYTES_MOST);
      if (text !== null) {
        out[rel] = text;
        count++;
      }
    } catch {
      // Ignore unreadable shader file.
    }
  }
  return count > 0 ? out : undefined;
}
