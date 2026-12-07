/**
 * Metadata parsed from community custom games in `%APPDATA%\Scrim\addons\`:
 *
 * 1. **Single-file scripts** (`foo.ts` / `foo.js`): authors may declare optional `@title`, `@blurb`, `@mode`, and
 *    `@map` tags in comments near the top of the file:
 *      // @title Gun Game
 *      // @blurb Climb through every weapon — one kill per tier, finish with the knife.
 *      // @mode dm
 *      // @map dust-yard
 *
 * 2. **Dota-style folder addon packages** (`addons/<folder>/scrim.json`): a validated v2 (or v1) JSON manifest
 *    declaring title, blurb, version, author, baseMode/mode, built-in or package map (`maps/*.scrimmap.json`),
 *    defaultHour, defaultWeather, bots, maxPlayers, rules, modeOptions, server-only scripts/entry, data, and assets.
 */
import {
  isPackageMapPath,
  normalizeScriptPath,
  PACKAGE_MANIFEST,
  PACKAGE_MANIFEST_BYTES_MOST,
  parsePackageManifest,
  parseSafeJson,
  type PackageAssetRefs,
  type PackageDataRefs,
  type PackageManifest,
} from "../packages/manifest";
import type { PackageUiRefs } from "../packages/ui";
import type { SimRules } from "../sim/state";
import type { WeatherKind } from "../sim/weather-mix";

/** Manifest filename inside a folder addon package (`addons/<folder>/scrim.json`). */
export const ADDON_MANIFEST = PACKAGE_MANIFEST;
/** Largest manifest file accepted (bytes). */
export const ADDON_MANIFEST_BYTES_MOST = PACKAGE_MANIFEST_BYTES_MOST;

export interface AddonMeta {
  /** Bare filename (`"gun-game.ts"`) or folder package name (`"my-mod"`) in `addons/`. */
  readonly file: string;
  readonly title: string;
  readonly blurb: string;
  /** Preferred base mode id (validated against registered modes by callers; default `"dm"`). */
  readonly mode: string;
  /** Preferred built-in map id (or custom package map path `maps/*.scrimmap.json`); absent: base mode's default. */
  readonly map?: string;
  /** Optional explicit package/script id declared by `scrim.json`. */
  readonly id?: string;
  /** Optional package version string declared by `scrim.json`. */
  readonly version?: string;
  /** Optional author string declared by `scrim.json`. */
  readonly author?: string;
  /** Optional default bots per team declared by `scrim.json` (e.g. `[4, 4]` or `[6]`). */
  readonly bots?: readonly number[];
  /** Optional max players declared by `scrim.json`. */
  readonly maxPlayers?: number;
  /** Optional default opening hour (0..24) declared by `scrim.json`. */
  readonly defaultHour?: number;
  /** Optional default weather preset declared by `scrim.json`. */
  readonly defaultWeather?: WeatherKind;
  /** Optional sim rule overrides declared by `scrim.json`. */
  readonly rules?: Partial<SimRules>;
  /** Optional mode option overrides declared by `scrim.json`. */
  readonly modeOptions?: Readonly<Record<string, number>>;
  /** True when the package includes a custom `.scrimmap.json` map file. */
  readonly hasCustomMap?: boolean;
  /** Safe relative path to the package's custom map (`maps/*.scrimmap.json`), when present. */
  readonly customMapPath?: string;
  /** True when loaded from a folder package (`addons/<folder>/scrim.json`). */
  readonly isPackage?: boolean;
  /** Optional data file references declared by `scrim.json`. */
  readonly data?: PackageDataRefs;
  /** Optional client-safe asset references declared by `scrim.json`. */
  readonly assets?: PackageAssetRefs;
  /** Optional sandboxed custom UI entry (`ui/`). */
  readonly ui?: PackageUiRefs;
}

/** Validated `scrim.json` package manifest (v2, backwards-compatible with v1 `entry` + `mode`). */
export interface AddonManifest {
  readonly id?: string;
  readonly title: string;
  readonly blurb?: string;
  readonly version?: string;
  readonly author?: string;
  /** Normalized safe relative path of primary script (v1 `entry` or first of `scripts`; empty for scriptless packages). */
  readonly entry: string;
  /** All server-only script paths declared in v2 `scripts` (omitted for pure v1 manifests). */
  readonly scripts?: readonly string[];
  readonly mode?: string;
  readonly baseMode?: string;
  readonly map?: string;
  readonly defaultHour?: number;
  readonly defaultWeather?: WeatherKind;
  readonly bots?: readonly number[];
  readonly maxPlayers?: number;
  readonly rules?: Partial<SimRules>;
  readonly modeOptions?: Readonly<Record<string, number>>;
  readonly data?: PackageDataRefs;
  readonly assets?: PackageAssetRefs;
  readonly ui?: PackageUiRefs;
}

export type AddonManifestResult =
  | { readonly ok: true; readonly manifest: AddonManifest; readonly packageManifest: PackageManifest; readonly meta: AddonMeta }
  | { readonly ok: false; readonly error: string };

const DEFAULT_BLURB = "Community custom script from your addons folder.";
const DEFAULT_BASE_MODE = "dm";
const HEADER_LINES = 40;
const TAG_RE = /(?:^|\s)@(title|blurb|mode|map)\s+([^\r\n*]+)/i;

/** Turn `"gun-game.ts"`, `"zombie_siege.js"`, or `"my-mod"` into `"Gun Game"` / `"Zombie Siege"` / `"My Mod"`. */
export function titleFromFile(file: string): string {
  const stem = file.replace(/\.m?[jt]s$/i, "").replace(/[-_]+/g, " ").trim();
  if (stem === "") return file;
  return stem.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

/**
 * Validate and normalize a `scrim.json` script `entry` path so it can never escape its package folder.
 * Rejects `..`, absolute paths, Windows drive letters, backslashes, null bytes, control chars, hidden segments,
 * and non-script extensions. Allows an optional leading `./` (stripped).
 */
export function normalizeManifestEntry(raw: unknown): string | null {
  return normalizeScriptPath(raw);
}

/** Parse and strictly validate a folder addon package's `scrim.json` (v2 and backwards-compatible v1). */
export function parseAddonManifest(folderName: string, rawJson: string): AddonManifestResult {
  const res = parsePackageManifest(folderName, rawJson);
  if (!res.ok) return res;
  const pkg = res.manifest;

  let rawObj: Record<string, unknown> = {};
  try {
    const parsed = parseSafeJson(rawJson);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) rawObj = parsed as Record<string, unknown>;
  } catch {
    // Already validated by parsePackageManifest.
  }

  const hasExplicitId = rawObj.id !== undefined;
  const hasExplicitVersion = rawObj.version !== undefined;
  const hasV2Scripts = rawObj.scripts !== undefined;
  const hasV2BaseMode = rawObj.baseMode !== undefined;
  const customMap = isPackageMapPath(pkg.map);

  const manifest: AddonManifest = {
    ...(hasExplicitId ? { id: pkg.id } : {}),
    title: pkg.title,
    ...(pkg.blurb ? { blurb: pkg.blurb } : {}),
    ...(hasExplicitVersion ? { version: pkg.version } : {}),
    ...(pkg.author ? { author: pkg.author } : {}),
    entry: pkg.scripts[0] ?? "",
    ...(hasV2Scripts ? { scripts: pkg.scripts } : {}),
    ...(pkg.baseMode ? (hasV2BaseMode ? { baseMode: pkg.baseMode, mode: pkg.baseMode } : { mode: pkg.baseMode }) : {}),
    ...(pkg.map ? { map: pkg.map } : {}),
    ...(pkg.defaultHour !== undefined ? { defaultHour: pkg.defaultHour } : {}),
    ...(pkg.defaultWeather ? { defaultWeather: pkg.defaultWeather } : {}),
    ...(pkg.bots ? { bots: pkg.bots } : {}),
    ...(pkg.maxPlayers !== undefined ? { maxPlayers: pkg.maxPlayers } : {}),
    ...(pkg.rules ? { rules: pkg.rules } : {}),
    ...(pkg.modeOptions ? { modeOptions: pkg.modeOptions } : {}),
    ...(pkg.data ? { data: pkg.data } : {}),
    ...(pkg.assets ? { assets: pkg.assets } : {}),
    ...(pkg.ui ? { ui: pkg.ui } : {}),
  };

  const meta: AddonMeta = {
    file: folderName,
    title: pkg.title,
    blurb: pkg.blurb ?? DEFAULT_BLURB,
    mode: pkg.baseMode ?? DEFAULT_BASE_MODE,
    ...(pkg.map ? { map: pkg.map } : {}),
    ...(hasExplicitId ? { id: pkg.id } : {}),
    ...(hasExplicitVersion ? { version: pkg.version } : {}),
    ...(pkg.author ? { author: pkg.author } : {}),
    ...(pkg.bots ? { bots: pkg.bots } : {}),
    ...(pkg.maxPlayers !== undefined ? { maxPlayers: pkg.maxPlayers } : {}),
    ...(pkg.defaultHour !== undefined ? { defaultHour: pkg.defaultHour } : {}),
    ...(pkg.defaultWeather ? { defaultWeather: pkg.defaultWeather } : {}),
    ...(pkg.rules ? { rules: pkg.rules } : {}),
    ...(pkg.modeOptions ? { modeOptions: pkg.modeOptions } : {}),
    ...(customMap ? { hasCustomMap: true, customMapPath: pkg.map } : {}),
    ...(pkg.data ? { data: pkg.data } : {}),
    ...(pkg.assets ? { assets: pkg.assets } : {}),
    ...(pkg.ui ? { ui: pkg.ui } : {}),
    isPackage: true,
  };

  return { ok: true, manifest, packageManifest: pkg, meta };
}

/** Extract optional `@title`, `@blurb`, `@mode`, `@map` tags from the top of `code`. */
export function parseAddonMeta(file: string, code: string): AddonMeta {
  let title = "";
  let blurb = "";
  let mode = "";
  let map = "";
  const lines = code.split(/\r?\n/, HEADER_LINES);
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("//") && !trimmed.startsWith("/*") && !trimmed.startsWith("*")) continue;
    const m = TAG_RE.exec(trimmed);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const val = m[2]!.replace(/\*\/.*$/, "").trim();
    if (!val) continue;
    if (key === "title" && !title) title = val.slice(0, 48);
    else if (key === "blurb" && !blurb) blurb = val.slice(0, 120);
    else if (key === "mode" && !mode) mode = val.split(/\s+/)[0]!.toLowerCase();
    else if (key === "map" && !map) map = val.split(/\s+/)[0]!.toLowerCase();
  }
  return {
    file,
    title: title || titleFromFile(file),
    blurb: blurb || DEFAULT_BLURB,
    mode: mode || DEFAULT_BASE_MODE,
    ...(map ? { map } : {}),
  };
}
