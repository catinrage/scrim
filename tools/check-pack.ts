#!/usr/bin/env bun
/**
 * Scrim Custom Game Package Validator (`bun run pack:check <dir>`).
 *
 * Performs beginner-friendly static + dry-run `.scrimpack` validation on any package folder:
 * - `scrim.json` schema & required fields
 * - Server scripts: file existence, TypeScript syntax, SDK import allowlist, determinism warnings
 * - Custom/built-in maps (`parseJsonMap` / `MAPS`)
 * - Data files (`attributes`, `teams`, `items`, `models`, `vfx`)
 * - Client assets (`icon`, `cover`, `sounds`) & GLSL shaders (`shaders/*.frag`)
 * - Sandboxed Scrim Surface UI (`ui/` entry, `.ts` transpilation, local `<script>`/`<link>` refs)
 * - Dry-run `.scrimpack` pack + unpack verifying size/file budgets & zero script leaks
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { MAPS } from "../src/maps";
import { parseJsonMap } from "../src/maps/json-map";
import {
  isPackageMapPath,
  isServerScriptPath,
  isUiPath,
  MAX_PACKAGE_PATH_DEPTH,
  normalizeClientPackPath,
  normalizeUiTsPath,
  PACK_COMPRESSED_MAX,
  PACK_FILES_MAX,
  PACK_UNCOMPRESSED_MAX,
  PACKAGE_MANIFEST,
  PACKAGE_MANIFEST_BYTES_MOST,
  packClientBundle,
  parseAttributesData,
  parseItemsData,
  parseModelsData,
  parsePackageManifest,
  parsePackageShaders,
  parseTeamsData,
  parseVfxData,
  resolveUiRelativePath,
  unpackClientBundle,
  type PackageManifest,
  type PackedBundle,
} from "../src/packages";

export type CheckSeverity = "error" | "warn";

export interface PackCheckIssue {
  readonly severity: CheckSeverity;
  readonly code: string;
  readonly path?: string;
  readonly message: string;
  readonly hint?: string;
}

export interface PackCheckReport {
  readonly ok: boolean;
  readonly dir: string;
  readonly manifest?: PackageManifest;
  readonly issues: readonly PackCheckIssue[];
  readonly errors: readonly PackCheckIssue[];
  readonly warnings: readonly PackCheckIssue[];
  readonly bundle?: {
    readonly hash: string;
    readonly compressedBytes: number;
    readonly uncompressedBytes: number;
    readonly fileCount: number;
    readonly files: readonly string[];
  };
}

const KNOWN_MAPS = new Set(MAPS.map((m) => m.id));
const ALLOWED_BARE_IMPORTS = new Set(["scrim", "scrim/std"]);
const TRANSCENDENTAL_RE = /\bMath\s*\.\s*(sin|cos|tan|atan|atan2|asin|acos|exp|log|pow|hypot|cbrt)\b/;
const NONDET_RE = /\b(Math\s*\.\s*random|Date\b|performance\s*\.\s*now)\b/;
const HTML_REF_RE = /<(?:script\b[^>]*\bsrc|link\b[^>]*\bhref)\s*=\s*["']([^"']+)["']/gi;
const tsTranspiler = new Bun.Transpiler({ loader: "ts" });
const dec = new TextDecoder("utf-8", { fatal: true });

function isInside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function stripCommentsAndStrings(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g, '""');
}

function collectClientFiles(realPkgDir: string, issues: PackCheckIssue[]): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let totalBytes = 0;

  const walk = (dir: string, prefix: string, depth: number): void => {
    if (depth > MAX_PACKAGE_PATH_DEPTH) {
      issues.push({
        severity: "warn",
        code: "path-depth",
        path: prefix,
        message: `Directory "${prefix}" exceeds max pack depth (${MAX_PACKAGE_PATH_DEPTH}) and will be skipped.`,
      });
      return;
    }
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      const lstat = lstatSync(full);
      if (lstat.isSymbolicLink()) {
        issues.push({
          severity: "warn",
          code: "symlink-ignored",
          path: prefix ? `${prefix}/${entry.name}` : entry.name,
          message: `Symlink "${entry.name}" is ignored when packing .scrimpack for security.`,
        });
        continue;
      }
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (lstat.isDirectory()) {
        if (depth === 0 && entry.name.toLowerCase() === "scripts") continue;
        walk(full, rel, depth + 1);
        continue;
      }
      if (!lstat.isFile()) continue;
      const norm = normalizeClientPackPath(rel) ?? normalizeUiTsPath(rel);
      if (!norm || norm === PACKAGE_MANIFEST) continue;
      const realFile = realpathSync(full);
      if (!isInside(realPkgDir, realFile)) continue;
      const bytes = new Uint8Array(readFileSync(realFile));
      totalBytes += bytes.byteLength;
      files.set(norm, bytes);
    }
  };

  walk(realPkgDir, "", 0);
  if (totalBytes > PACK_UNCOMPRESSED_MAX) {
    issues.push({
      severity: "error",
      code: "budget-uncompressed",
      message: `Uncompressed client files (${(totalBytes / (1024 * 1024)).toFixed(2)} MB) exceed the 32 MB .scrimpack cap.`,
      hint: "Compress audio/images or remove unused assets.",
    });
  } else if (totalBytes > PACK_UNCOMPRESSED_MAX * 0.8) {
    issues.push({
      severity: "warn",
      code: "budget-uncompressed-warn",
      message: `Uncompressed client files are at ${Math.round((totalBytes / PACK_UNCOMPRESSED_MAX) * 100)}% of the 32 MB cap.`,
    });
  }
  return files;
}

function checkServerScript(realPkgDir: string, relPath: string, issues: PackCheckIssue[]): void {
  const full = join(realPkgDir, relPath);
  if (!existsSync(full) || !statSync(full).isFile()) {
    issues.push({
      severity: "error",
      code: "script-missing",
      path: relPath,
      message: `Declared script "${relPath}" was not found.`,
      hint: `Create "${relPath}" or update the "scripts" array in scrim.json.`,
    });
    return;
  }
  const source = readFileSync(full, "utf8");
  if (source.trim().length === 0) {
    issues.push({
      severity: "warn",
      code: "script-empty",
      path: relPath,
      message: `Script "${relPath}" is empty.`,
    });
    return;
  }

  try {
    tsTranspiler.transformSync(source);
    const scanned = tsTranspiler.scan(source);
    for (const imp of scanned.imports) {
      const spec = imp.path;
      if (spec.startsWith("./") || spec.startsWith("../")) {
        const baseDir = resolve(full, "..");
        const candidates = [
          resolve(baseDir, spec),
          resolve(baseDir, `${spec}.ts`),
          resolve(baseDir, `${spec}.js`),
          resolve(baseDir, spec, "index.ts"),
        ];
        if (!candidates.some((c) => existsSync(c) && isInside(realPkgDir, realpathSync(c)))) {
          issues.push({
            severity: "error",
            code: "script-import-missing",
            path: relPath,
            message: `Relative import "${spec}" in "${relPath}" could not be resolved inside the package.`,
          });
        }
      } else if (!ALLOWED_BARE_IMPORTS.has(spec)) {
        issues.push({
          severity: "error",
          code: "script-import-disallowed",
          path: relPath,
          message: `Unsupported import "${spec}" in "${relPath}".`,
          hint: `QuickJS-NG server scripts may only import from "scrim", "scrim/std", or relative package files.`,
        });
      }
    }
  } catch (err) {
    issues.push({
      severity: "error",
      code: "script-syntax",
      path: relPath,
      message: `TypeScript syntax error in "${relPath}": ${err instanceof Error ? err.message : String(err)}`,
    });
    return;
  }

  const stripped = stripCommentsAndStrings(source);
  const nonDet = NONDET_RE.exec(stripped);
  if (nonDet) {
    issues.push({
      severity: "warn",
      code: "script-nondeterministic",
      path: relPath,
      message: `Detected "${nonDet[0]}" in "${relPath}" — server scripts run in a deterministic 64 Hz sandbox.`,
      hint: `Use dice.random()/dice.range() or seconds()/tick() from "scrim" instead.`,
    });
  }
  const trans = TRANSCENDENTAL_RE.exec(stripped);
  if (trans) {
    issues.push({
      severity: "warn",
      code: "script-transcendental-math",
      path: relPath,
      message: `Detected "Math.${trans[1]}" in "${relPath}" — use deterministic math.${trans[1]} from "scrim" for cross-engine bit parity.`,
    });
  }
}

function checkUiAssets(manifest: PackageManifest, clientFiles: ReadonlyMap<string, Uint8Array>, issues: PackCheckIssue[]): void {
  const uiEntries = [...clientFiles.keys()].filter((p) => isUiPath(p));
  const entry = manifest.ui?.entry;
  if (!entry && uiEntries.length === 0) return;

  const targetEntry = entry ?? (clientFiles.has("ui/index.html") ? "ui/index.html" : undefined);
  if (entry && !clientFiles.has(entry)) {
    issues.push({
      severity: "error",
      code: "ui-entry-missing",
      path: entry,
      message: `Declared UI entry "${entry}" was not found.`,
      hint: `Create "${entry}" or remove "ui.entry" from scrim.json.`,
    });
    return;
  }

  const compiledJs = new Set<string>();
  for (const path of uiEntries) {
    if (!normalizeUiTsPath(path)) continue;
    try {
      const code = dec.decode(clientFiles.get(path)!);
      tsTranspiler.transformSync(code);
      compiledJs.add(path.replace(/\.ts$/i, ".js"));
    } catch (err) {
      issues.push({
        severity: "error",
        code: "ui-ts-syntax",
        path,
        message: `UI TypeScript error in "${path}": ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  if (targetEntry && clientFiles.has(targetEntry)) {
    const html = dec.decode(clientFiles.get(targetEntry)!);
    HTML_REF_RE.lastIndex = 0;
    for (let m = HTML_REF_RE.exec(html); m; m = HTML_REF_RE.exec(html)) {
      const ref = m[1]!.trim();
      if (/^https?:\/\//i.test(ref)) {
        issues.push({
          severity: "warn",
          code: "ui-external-url",
          path: targetEntry,
          message: `External URL "${ref}" in "${targetEntry}" will be blocked by Scrim Surface's offline CSP.`,
          hint: "Bundle local assets inside ui/ and reference them with relative paths.",
        });
        continue;
      }
      const resolved = resolveUiRelativePath(targetEntry, ref);
      if (!resolved) {
        issues.push({
          severity: "error",
          code: "ui-ref-invalid",
          path: targetEntry,
          message: `Invalid relative asset reference "${ref}" in "${targetEntry}".`,
        });
        continue;
      }
      if (!clientFiles.has(resolved) && !compiledJs.has(resolved)) {
        issues.push({
          severity: "error",
          code: "ui-ref-missing",
          path: targetEntry,
          message: `Referenced UI asset "${ref}" (resolved to "${resolved}") is missing.`,
          hint: resolved.endsWith(".js")
            ? `Create "${resolved}" or "${resolved.replace(/\.js$/, ".ts")}" (auto-transpiled when packed).`
            : `Create "${resolved}" inside the package.`,
        });
      }
    }
  }
}

/** Validate a Scrim custom game package directory end-to-end (including dry-run `.scrimpack`). */
export async function checkPackageDir(inputDir: string): Promise<PackCheckReport> {
  const issues: PackCheckIssue[] = [];
  const absDir = resolve(inputDir);

  if (!existsSync(absDir) || !statSync(absDir).isDirectory()) {
    issues.push({
      severity: "error",
      code: "dir-missing",
      message: `Package folder not found: "${absDir}".`,
      hint: "Pass the path to a folder containing scrim.json (e.g. bun run pack:check addons/my-game).",
    });
    return finalizeReport(absDir, issues);
  }

  const realPkgDir = realpathSync(absDir);
  const manifestPath = join(realPkgDir, PACKAGE_MANIFEST);
  if (!existsSync(manifestPath) || !statSync(manifestPath).isFile()) {
    issues.push({
      severity: "error",
      code: "manifest-missing",
      path: PACKAGE_MANIFEST,
      message: `Missing required "${PACKAGE_MANIFEST}" at package root.`,
      hint: `Run "bun run pack:new <name>" to scaffold a complete package.`,
    });
    return finalizeReport(realPkgDir, issues);
  }

  const mSize = statSync(manifestPath).size;
  if (mSize === 0 || mSize > PACKAGE_MANIFEST_BYTES_MOST) {
    issues.push({
      severity: "error",
      code: "manifest-size",
      path: PACKAGE_MANIFEST,
      message: `${PACKAGE_MANIFEST} size (${mSize} bytes) must be between 1 and ${PACKAGE_MANIFEST_BYTES_MOST} bytes.`,
    });
    return finalizeReport(realPkgDir, issues);
  }

  const rawManifest = readFileSync(manifestPath, "utf8");
  const parsed = parsePackageManifest(basename(realPkgDir), rawManifest);
  if (!parsed.ok) {
    issues.push({
      severity: "error",
      code: "manifest-invalid",
      path: PACKAGE_MANIFEST,
      message: parsed.error,
      hint: "Check field names, path rules (relative paths only), and valid ranges in scrim.json.",
    });
    return finalizeReport(realPkgDir, issues);
  }
  const manifest = parsed.manifest;

  if (!manifest.author) {
    issues.push({
      severity: "warn",
      code: "manifest-no-author",
      path: PACKAGE_MANIFEST,
      message: `No "author" set in scrim.json.`,
      hint: `Add "author": "Your Name" so players see who created the game.`,
    });
  }
  if (!manifest.blurb) {
    issues.push({
      severity: "warn",
      code: "manifest-no-blurb",
      path: PACKAGE_MANIFEST,
      message: `No "blurb" description set in scrim.json.`,
      hint: `Add a short "blurb" describing how the mode plays.`,
    });
  }

  // 1. Server scripts
  for (const scriptRel of manifest.scripts) {
    checkServerScript(realPkgDir, scriptRel, issues);
  }

  // 2. Collect client-safe files
  const clientFiles = collectClientFiles(realPkgDir, issues);

  // 3. Map validation
  if (manifest.map) {
    if (isPackageMapPath(manifest.map)) {
      const mapBytes = clientFiles.get(manifest.map);
      if (!mapBytes) {
        issues.push({
          severity: "error",
          code: "map-missing",
          path: manifest.map,
          message: `Declared custom map "${manifest.map}" was not found.`,
        });
      } else {
        try {
          parseJsonMap(dec.decode(mapBytes));
        } catch (err) {
          issues.push({
            severity: "error",
            code: "map-invalid",
            path: manifest.map,
            message: `Invalid map "${manifest.map}": ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
    } else if (!KNOWN_MAPS.has(manifest.map)) {
      issues.push({
        severity: "error",
        code: "map-unknown",
        path: PACKAGE_MANIFEST,
        message: `Unknown built-in map "${manifest.map}".`,
        hint: `Known maps: ${[...KNOWN_MAPS].join(", ")} (or use a custom "maps/<name>.scrimmap.json").`,
      });
    }
  }

  // 4. Data file parsers
  const dataChecks: readonly [string | undefined, string, (raw: string) => unknown][] = [
    [manifest.data?.attributes, "attributes", parseAttributesData],
    [manifest.data?.teams, "teams", parseTeamsData],
    [manifest.data?.items, "items", parseItemsData],
    [manifest.data?.models, "models", parseModelsData],
    [manifest.data?.vfx, "vfx", parseVfxData],
  ];
  for (const [rel, label, parseFn] of dataChecks) {
    if (!rel) continue;
    const bytes = clientFiles.get(rel);
    if (!bytes) {
      issues.push({
        severity: "error",
        code: `data-${label}-missing`,
        path: rel,
        message: `Declared ${label} file "${rel}" was not found.`,
      });
      continue;
    }
    try {
      parseFn(dec.decode(bytes));
    } catch (err) {
      issues.push({
        severity: "error",
        code: `data-${label}-invalid`,
        path: rel,
        message: `Invalid ${label} data in "${rel}": ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  // 5. Declared client assets
  const assetRefs: [string, string][] = [];
  if (manifest.assets?.icon) assetRefs.push(["icon", manifest.assets.icon]);
  if (manifest.assets?.cover) assetRefs.push(["cover", manifest.assets.cover]);
  if (manifest.assets?.sounds) {
    for (const [k, v] of Object.entries(manifest.assets.sounds)) assetRefs.push([`sound:${k}`, v]);
  }
  for (const [label, rel] of assetRefs) {
    const bytes = clientFiles.get(rel);
    if (!bytes || bytes.byteLength === 0) {
      issues.push({
        severity: "error",
        code: "asset-missing",
        path: rel,
        message: `Declared asset "${label}" ("${rel}") is missing or empty.`,
      });
    }
  }

  // 6. Shaders validation
  try {
    parsePackageShaders(clientFiles);
  } catch (err) {
    issues.push({
      severity: "error",
      code: "shader-invalid",
      message: err instanceof Error ? err.message : String(err),
    });
  }

  // 7. Surface UI validation
  checkUiAssets(manifest, clientFiles, issues);

  // 8. Dry-run .scrimpack pack + unpack (only if no blocking errors so far)
  let bundleSummary: PackCheckReport["bundle"];
  const hasBlockingErrors = issues.some((i) => i.severity === "error");
  if (!hasBlockingErrors) {
    try {
      const packed: PackedBundle = await packClientBundle(manifest, clientFiles);
      await unpackClientBundle(packed.bytes, packed.hash);

      const leakedScripts = packed.files.filter((p) => isServerScriptPath(p));
      if (leakedScripts.length > 0) {
        issues.push({
          severity: "error",
          code: "pack-script-leak",
          message: `Unexpected server script file(s) in client bundle: ${leakedScripts.join(", ")}`,
        });
      }
      if (packed.files.length > PACK_FILES_MAX * 0.8) {
        issues.push({
          severity: "warn",
          code: "budget-files-warn",
          message: `Bundle contains ${packed.files.length}/${PACK_FILES_MAX} client files.`,
        });
      }
      if (packed.size > PACK_COMPRESSED_MAX * 0.8) {
        issues.push({
          severity: "warn",
          code: "budget-compressed-warn",
          message: `Compressed .scrimpack size is ${(packed.size / (1024 * 1024)).toFixed(2)} MB (limit: 16 MB).`,
        });
      }
      bundleSummary = {
        hash: packed.hash,
        compressedBytes: packed.size,
        uncompressedBytes: packed.uncompressedSize,
        fileCount: packed.files.length,
        files: packed.files,
      };
    } catch (err) {
      issues.push({
        severity: "error",
        code: "pack-failed",
        message: `Dry-run .scrimpack build failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return finalizeReport(realPkgDir, issues, manifest, bundleSummary);
}

function finalizeReport(
  dir: string,
  issues: readonly PackCheckIssue[],
  manifest?: PackageManifest,
  bundle?: PackCheckReport["bundle"],
): PackCheckReport {
  const errors = issues.filter((i) => i.severity === "error");
  const warnings = issues.filter((i) => i.severity === "warn");
  return {
    ok: errors.length === 0,
    dir,
    ...(manifest ? { manifest } : {}),
    issues,
    errors,
    warnings,
    ...(bundle ? { bundle } : {}),
  };
}

/** Format a human-readable CLI summary for `checkPackageDir`. */
export function formatCheckReport(report: PackCheckReport): string {
  const lines: string[] = [];
  const label = report.manifest ? `${report.manifest.title} (${report.manifest.id} v${report.manifest.version})` : report.dir;
  lines.push(report.ok ? `PASS  ${label}` : `FAIL  ${label}`);
  lines.push(`      dir: ${report.dir}`);

  if (report.bundle) {
    const compKb = (report.bundle.compressedBytes / 1024).toFixed(2);
    const rawKb = (report.bundle.uncompressedBytes / 1024).toFixed(2);
    lines.push(
      `      .scrimpack: ${compKb} KB gzip (${rawKb} KB raw) · ${report.bundle.fileCount} client file(s) · sha256 ${report.bundle.hash.slice(0, 12)}…`,
    );
  }

  for (const issue of report.issues) {
    const tag = issue.severity === "error" ? "ERR " : "WARN";
    const loc = issue.path ? ` [${issue.path}]` : "";
    lines.push(`  ${tag}${loc} ${issue.message}`);
    if (issue.hint) lines.push(`       ↳ ${issue.hint}`);
  }

  lines.push(`Summary: ${report.errors.length} error(s), ${report.warnings.length} warning(s).`);
  return lines.join("\n");
}

function usage(): string {
  return [
    "Usage: bun run pack:check <package-dir> [--json]",
    "",
    "Validates scrim.json, server scripts, maps, data files, shaders, Surface UI,",
    "and runs a full .scrimpack dry-run pack/unpack check.",
  ].join("\n");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("-h") || args.includes("--help")) {
    process.stdout.write(`${usage()}\n`);
    process.exit(args.length === 0 ? 1 : 0);
  }
  const asJson = args.includes("--json");
  const target = args.find((a) => !a.startsWith("-"));
  if (!target) {
    process.stderr.write(`Missing package directory.\n\n${usage()}\n`);
    process.exit(1);
  }
  const report = await checkPackageDir(target);
  if (asJson) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`${formatCheckReport(report)}\n`);
  }
  process.exit(report.ok ? 0 : 1);
}

if (import.meta.main) {
  void main();
}
