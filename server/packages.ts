/**
 * Server-side loader for Dota-style self-contained Custom Game addon packages (`addons/<name>/`).
 *
 * Loads:
 * - Validated `scrim.json` manifest (v2 or v1)
 * - Optional custom map (`maps/*.scrimmap.json`) parsed via `parseJsonMap`
 * - Optional static data (`data/attributes.json`, `data/teams.json`)
 * - Server-only scripts (`scripts/*.ts|js` or v1 `entry`) compiled via Bun's transpiler — NEVER packed for clients!
 * - Client-safe compressed `.scrimpack` bundle served via `PackDownload` at `/packs/<sha256>.scrimpack`
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseJsonMap } from "../src/maps/json-map";
import {
  isPackageMapPath,
  MAX_PACKAGE_PATH_DEPTH,
  mergePackageMatchConfig,
  normalizeClientPackPath,
  normalizeUiTsPath,
  PACK_FILES_MAX,
  PACK_UNCOMPRESSED_MAX,
  PACKAGE_MANIFEST,
  PACKAGE_MANIFEST_BYTES_MOST,
  packClientBundle,
  parseAttributesData,
  parseItemsData,
  parseModelsData,
  parsePackageManifest,
  parseTeamsData,
  type CustomItemSpec,
  type PackageAttributesData,
  type PackageDataBundle,
  type PackageManifest,
  type PackageMatchConfig,
  type PackageModelsData,
  type PackedBundle,
  type TeamDisplayOverride,
} from "../src/packages";
import type { ScriptSource } from "../src/script/host/host";
import type { MapDef } from "../src/sim/map-types";
import { modes } from "../src/sim/teams/modes";
import type { ServerConfig } from "./config";
import { PackDownload } from "./pack-download";
import { ADDONS_DIR, readPackageScripts } from "./scripts";

/** A fully loaded Custom Game package ready to boot on a dedicated or hosted server. */
export interface LoadedServerPackage {
  readonly name: string;
  readonly dir: string;
  readonly manifest: PackageManifest;
  readonly matchConfig: PackageMatchConfig;
  readonly customMap?: MapDef;
  readonly data?: PackageDataBundle;
  /** SERVER-ONLY scripts (never sent to clients). */
  readonly scripts: readonly ScriptSource[];
  /** Client-safe compressed `.scrimpack` bundle. */
  readonly pack: PackedBundle;
  readonly download: PackDownload;
}

function isInside(base: string, target: string): boolean {
  const rel = relative(base, target);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** Resolve an addon package directory by bare name in `addons/` first, else relative/absolute path from `root`. */
export function resolvePackageDir(root: string, name: string): string {
  const trimmed = name.trim();
  if (trimmed === "" || trimmed.includes("\0")) throw new Error(`Invalid addon package name "${name}"`);
  const bare = !trimmed.includes("/") && !trimmed.includes("\\") && basename(trimmed) === trimmed;
  const inAddons = join(root, ADDONS_DIR, trimmed);
  if (bare && existsSync(inAddons)) return inAddons;
  return isAbsolute(trimmed) ? trimmed : resolve(root, trimmed);
}

/** Walk `realPkgDir` and collect ONLY client-safe files (refuses symlinks, hidden files, `scripts/**`, and code files). */
function collectClientFiles(realPkgDir: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let totalBytes = 0;

  const walk = (dir: string, prefix: string, depth: number): void => {
    if (depth > MAX_PACKAGE_PATH_DEPTH) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      const lstat = lstatSync(full);
      if (lstat.isSymbolicLink()) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (lstat.isDirectory()) {
        if (depth === 0 && entry.name.toLowerCase() === "scripts") continue;
        walk(full, rel, depth + 1);
        continue;
      }
      if (!lstat.isFile()) continue;
      const norm = normalizeClientPackPath(rel) ?? normalizeUiTsPath(rel);
      if (!norm || norm === PACKAGE_MANIFEST) continue;
      if (files.size >= PACK_FILES_MAX - 1) {
        throw new Error(`${realPkgDir}: too many client files (max ${PACK_FILES_MAX})`);
      }
      const realFile = realpathSync(full);
      if (!isInside(realPkgDir, realFile)) continue;
      if (totalBytes + lstat.size > PACK_UNCOMPRESSED_MAX) {
        throw new Error(`${realPkgDir}: client package exceeds ${PACK_UNCOMPRESSED_MAX} byte limit`);
      }
      const bytes = new Uint8Array(readFileSync(realFile));
      totalBytes += bytes.byteLength;
      files.set(norm, bytes);
    }
  };

  walk(realPkgDir, "", 0);
  return files;
}

/** Load, validate, compile server scripts, and pack the compressed client `.scrimpack` for addon `name`. */
export async function loadAddonPackage(root: string, name: string): Promise<LoadedServerPackage> {
  const candidate = resolvePackageDir(root, name);
  if (!existsSync(candidate)) throw new Error(`addon "${name}": folder not found at ${candidate}`);
  const realPkgDir = realpathSync(candidate);
  if (!statSync(realPkgDir).isDirectory()) throw new Error(`addon "${name}": not a directory`);

  const manifestPath = join(realPkgDir, PACKAGE_MANIFEST);
  if (!existsSync(manifestPath)) throw new Error(`addon "${name}": missing ${PACKAGE_MANIFEST}`);
  const realManifest = realpathSync(manifestPath);
  if (!isInside(realPkgDir, realManifest)) throw new Error(`addon "${name}": ${PACKAGE_MANIFEST} escapes package root`);
  const mStat = statSync(realManifest);
  if (!mStat.isFile() || mStat.size > PACKAGE_MANIFEST_BYTES_MOST) {
    throw new Error(`addon "${name}": ${PACKAGE_MANIFEST} is invalid or too large`);
  }

  const folderName = basename(realPkgDir);
  const parsed = parsePackageManifest(folderName, readFileSync(realManifest, "utf8"));
  if (!parsed.ok) throw new Error(`addon "${name}": ${parsed.error}`);
  const manifest = parsed.manifest;

  const clientFiles = collectClientFiles(realPkgDir);

  let customMap: MapDef | undefined;
  if (isPackageMapPath(manifest.map)) {
    const mapBytes = clientFiles.get(manifest.map!);
    if (!mapBytes) throw new Error(`addon "${name}": declared map "${manifest.map}" not found inside package`);
    customMap = parseJsonMap(new TextDecoder("utf-8", { fatal: true }).decode(mapBytes));
  }

  let attributes: PackageAttributesData | undefined;
  if (manifest.data?.attributes) {
    const attrBytes = clientFiles.get(manifest.data.attributes);
    if (!attrBytes) throw new Error(`addon "${name}": declared data "${manifest.data.attributes}" not found inside package`);
    attributes = parseAttributesData(new TextDecoder("utf-8", { fatal: true }).decode(attrBytes));
  }

  let teams: readonly TeamDisplayOverride[] | undefined;
  if (manifest.data?.teams) {
    const teamBytes = clientFiles.get(manifest.data.teams);
    if (!teamBytes) throw new Error(`addon "${name}": declared data "${manifest.data.teams}" not found inside package`);
    teams = parseTeamsData(new TextDecoder("utf-8", { fatal: true }).decode(teamBytes));
  }

  let items: readonly CustomItemSpec[] | undefined;
  if (manifest.data?.items) {
    const itemBytes = clientFiles.get(manifest.data.items);
    if (!itemBytes) throw new Error(`addon "${name}": declared data "${manifest.data.items}" not found inside package`);
    items = parseItemsData(new TextDecoder("utf-8", { fatal: true }).decode(itemBytes));
  }

  let models: PackageModelsData | undefined;
  if (manifest.data?.models) {
    const modelBytes = clientFiles.get(manifest.data.models);
    if (!modelBytes) throw new Error(`addon "${name}": declared data "${manifest.data.models}" not found inside package`);
    models = parseModelsData(new TextDecoder("utf-8", { fatal: true }).decode(modelBytes));
  }

  const data: PackageDataBundle | undefined =
    attributes || teams || items || models
      ? {
          ...(attributes ? { attributes } : {}),
          ...(teams ? { teams } : {}),
          ...(items ? { items } : {}),
          ...(models ? { models } : {}),
        }
      : undefined;
  const matchConfig = mergePackageMatchConfig(manifest, data);
  const scripts = manifest.scripts.length > 0 ? readPackageScripts(realPkgDir) : [];
  const pack = await packClientBundle(manifest, clientFiles);
  const download = new PackDownload(pack);

  return {
    name: folderName,
    dir: realPkgDir,
    manifest,
    matchConfig,
    ...(customMap ? { customMap } : {}),
    ...(data ? { data } : {}),
    scripts,
    pack,
    download,
  };
}

/**
 * Layer a loaded addon package's defaults underneath explicitly provided CLI / `server.json` options.
 * Explicit operator overrides (`explicit` keys) always win over package defaults.
 */
export function applyAddonToConfig(
  config: ServerConfig,
  pkg: LoadedServerPackage,
  explicit: ReadonlySet<string> = new Set(),
): ServerConfig {
  const mc = pkg.matchConfig;
  const hasMode = explicit.has("mode");
  const mode = !hasMode && Object.hasOwn(modes(), mc.baseMode) ? mc.baseMode : config.mode;
  const modeDef = modes()[mode]!;
  const teamCount = modeDef.teams.length;

  let bots = config.bots;
  if (!explicit.has("bots")) {
    if (mc.bots && mc.bots.length > 0) {
      bots = Array.from({ length: teamCount }, (_, t) => mc.bots![t] ?? mc.bots![mc.bots!.length - 1] ?? 0);
    } else if (!hasMode && mode !== config.mode) {
      bots = Array.from({ length: teamCount }, (_, t) => modeDef.bots?.[t] ?? 0);
    }
  }

  let map = config.map;
  if (!explicit.has("map")) {
    if (pkg.customMap) map = pkg.customMap.id;
    else if (pkg.manifest.map) map = pkg.manifest.map;
  }

  const maxPlayers = !explicit.has("maxPlayers") && mc.maxPlayers !== undefined ? mc.maxPlayers : config.maxPlayers;
  const hour = !explicit.has("time") && !explicit.has("hour") && mc.hour !== undefined ? mc.hour : config.hour;
  const weather = !explicit.has("weather") && mc.weather !== undefined ? mc.weather : config.weather;
  const rules = { ...mc.rules, ...config.rules };
  const modeOptions = { ...mc.modeOptions, ...config.modeOptions };
  const name = !explicit.has("name") ? pkg.manifest.title : config.name;

  return {
    ...config,
    name,
    mode,
    map,
    bots,
    maxPlayers,
    hour,
    weather,
    rules,
    modeOptions,
  };
}
