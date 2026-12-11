/**
 * Complete Dota-style Custom Game Addon Package manifest schema (v2, backwards-compatible with v1).
 *
 * A package folder in `addons/<pkg-id>/` holds a validated `scrim.json` manifest:
 * - Server-only scripts (`scripts` string | string[], or v1 `entry`) are strictly stripped before packing for clients.
 * - `map` names either a built-in map id (`"dust-yard"`) or a package map (`"maps/arena.scrimmap.json"`).
 * - `data` names optional static JSON data (`attributes`, `teams`).
 * - `assets` names optional client-safe image/audio files (`.png`, `.webp`, `.jpg`, `.mp3`, `.ogg`, `.wav`).
 *
 * Every path inside a manifest is strictly checked to stay inside the package root (no `..`, no absolute paths,
 * no Windows drive letters, no backslashes, no hidden dot-segments, no control characters).
 */
import { cleanRules } from "../sim/rules-check";
import type { SimRules } from "../sim/state";
import { WEATHER_KINDS, type WeatherKind } from "../sim/weather-mix";
import { DEFAULT_UI_ENTRY, isUiPath, MAX_PACKAGE_PATH_DEPTH, normalizeUiAssetPath, normalizeUiEntryPath, type PackageHudMode, type PackageUiRefs } from "./ui";
export { MAX_PACKAGE_PATH_DEPTH };

/** Manifest filename at the root of every addon package folder. */
export const PACKAGE_MANIFEST = "scrim.json";
/** Maximum manifest byte size accepted. */
export const PACKAGE_MANIFEST_BYTES_MOST = 64 * 1024;

export const MAX_PACKAGE_SCRIPTS = 16;
export const MAX_PACKAGE_SOUNDS = 64;
export const MAX_PACKAGE_BOT_TEAMS = 8;
export const MAX_PACKAGE_PLAYERS = 64;
export const MAX_PACKAGE_MODE_OPTIONS = 32;

const MANIFEST_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const BUILTIN_ID_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const PATH_SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}$/;
const WINDOWS_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;
const MODE_OPTION_KEY_RE = /^[A-Za-z][A-Za-z0-9_]{0,31}$/;
const SOUND_KEY_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export const SCRIPT_EXT_RE = /\.(?:m?js|m?ts)$/i;
export const MAP_EXT_RE = /\.scrimmap\.json$/i;
export const JSON_EXT_RE = /\.json$/i;
export const IMAGE_EXT_RE = /\.(?:png|webp|jpg)$/i;
export const AUDIO_EXT_RE = /\.(?:mp3|ogg|wav)$/i;
export const SHADER_EXT_RE = /\.frag$/i;
export const CLIENT_SAFE_EXT_RE = /\.(?:json|png|webp|jpg|mp3|ogg|wav)$/i;

/** Optional package static JSON data references (`data/*.json`). */
export interface PackageDataRefs {
  readonly attributes?: string;
  readonly teams?: string;
  readonly items?: string;
  readonly models?: string;
  readonly vfx?: string;
}

/** Optional client-safe package asset references (`assets/*`). */
export interface PackageAssetRefs {
  readonly icon?: string;
  readonly cover?: string;
  readonly sounds?: Readonly<Record<string, string>>;
}

/** Full validated addon package manifest (v2, backwards-compatible with v1). */
export interface PackageManifest {
  readonly id: string;
  readonly title: string;
  readonly blurb?: string;
  readonly version: string;
  readonly author?: string;
  /** Underlying sim mode id (v2 `baseMode` or v1 `mode`; defaults to `"scripted"` when omitted). */
  readonly baseMode?: string;
  /** Optional team definition ids (`TEAMS`, e.g. `["raiders", "taskforce"]` or `["everyone"]`). */
  readonly teams?: readonly string[];
  /** Optional team relation preset (`"versus"` default, or `"ffa"` for free-for-all). */
  readonly relations?: "versus" | "ffa";
  /** Built-in map id (e.g. `"dust-yard"`) OR package map path (`"maps/arena.scrimmap.json"`). */
  readonly map?: string;
  readonly defaultHour?: number;
  readonly defaultWeather?: WeatherKind;
  readonly bots?: readonly number[];
  readonly maxPlayers?: number;
  readonly rules?: Partial<SimRules>;
  readonly modeOptions?: Readonly<Record<string, number>>;
  /** SERVER-ONLY script entry points (never included in client `.scrimpack` bundles). */
  readonly scripts: readonly string[];
  readonly data?: PackageDataRefs;
  readonly assets?: PackageAssetRefs;
  /** Optional sandboxed client custom UI (`ui/` directory, Surface runtime). */
  readonly ui?: PackageUiRefs;
}

/** Client-safe manifest carried inside `.scrimpack` (strictly omits server scripts). */
export type ClientPackageManifest = Omit<PackageManifest, "scripts">;

export type PackageManifestResult =
  | { readonly ok: true; readonly manifest: PackageManifest }
  | { readonly ok: false; readonly error: string };

/** Strip control characters, collapse whitespace, and cap length. */
export function cleanManifestText(raw: string, maxLen: number): string {
  let out = "";
  for (const ch of raw) out += ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f ? " " : ch;
  return out.replace(/\s+/g, " ").trim().slice(0, maxLen).trim();
}

/** Strict JSON parser that refuses prototype-pollution keys anywhere in the payload. */
export function parseSafeJson(raw: string): unknown {
  return JSON.parse(raw, (key, value) => {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      throw new Error(`reserved key "${key}"`);
    }
    return value;
  });
}

/** True when `map` references a custom map file inside the package (`maps/*.scrimmap.json`). */
export const isPackageMapPath = (map: string | undefined): boolean =>
  typeof map === "string" && MAP_EXT_RE.test(map);

/**
 * Validate and normalize a safe relative path inside a package folder.
 * Rejects `..`, leading `/`, Windows drive letters, backslashes, null bytes, control chars,
 * hidden dot-segments, excessive depth, and disallowed extensions.
 */
export function normalizePackagePath(raw: unknown, allowedExt?: RegExp): string | null {
  if (typeof raw !== "string") return null;
  if (raw === "" || raw !== raw.trim()) return null;
  if (raw.includes("\0") || raw.includes("\\") || raw.startsWith("/") || /^[a-zA-Z]:/.test(raw)) return null;
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) return null;
  }
  const stripped = raw.startsWith("./") ? raw.slice(2) : raw;
  if (stripped === "" || stripped.startsWith("/")) return null;
  const parts = stripped.split("/");
  if (parts.length < 1 || parts.length > MAX_PACKAGE_PATH_DEPTH) return null;
  for (const seg of parts) {
    if (
      seg === "" ||
      seg === "." ||
      seg === ".." ||
      seg.includes("..") ||
      seg.endsWith(".") ||
      seg.endsWith(" ") ||
      WINDOWS_RESERVED_RE.test(seg) ||
      !PATH_SEGMENT_RE.test(seg)
    ) {
      return null;
    }
  }
  const normalized = parts.join("/");
  if (allowedExt && !allowedExt.test(parts[parts.length - 1]!)) return null;
  return normalized;
}

export const normalizeScriptPath = (raw: unknown): string | null => normalizePackagePath(raw, SCRIPT_EXT_RE);
export const normalizeMapPath = (raw: unknown): string | null => normalizePackagePath(raw, MAP_EXT_RE);
export const normalizeDataPath = (raw: unknown): string | null => normalizePackagePath(raw, JSON_EXT_RE);
export const normalizeImagePath = (raw: unknown): string | null => normalizePackagePath(raw, IMAGE_EXT_RE);
export const normalizeAudioPath = (raw: unknown): string | null => normalizePackagePath(raw, AUDIO_EXT_RE);
export function normalizeShaderPath(raw: unknown): string | null {
  const normalized = normalizePackagePath(raw, SHADER_EXT_RE);
  if (!normalized) return null;
  const parts = normalized.split("/");
  return parts.length === 2 && parts[0] === "shaders" ? normalized : null;
}

/** True if a normalized path points into the server-only `scripts/` tree or is a non-`ui/` script file. */
export function isServerScriptPath(relPath: string): boolean {
  const parts = relPath.split("/");
  const first = parts[0]?.toLowerCase();
  if (first === "scripts") return true;
  if (first === "ui") return false;
  return SCRIPT_EXT_RE.test(relPath);
}

/** Local IDE / TypeScript config files kept beside server scripts, never shipped in `.scrimpack`. */
const DEV_CONFIG_FILES = new Set(["tsconfig.json", "jsconfig.json", "scrim.d.ts", "scrim-ui.d.ts"]);

/** Validate a client-safe relative path inside `.scrimpack` (strict allowlist, never `scripts/**`; `.frag` only under `shaders/`, safe UI assets ONLY under `ui/`). */
export function normalizeClientPackPath(raw: unknown): string | null {
  const shaderPath = normalizeShaderPath(raw);
  if (shaderPath) return shaderPath;
  if (typeof raw !== "string") return null;
  const trimmed = raw.startsWith("./") ? raw.slice(2) : raw;
  if (isUiPath(trimmed)) {
    const uiPath = normalizeUiAssetPath(raw);
    if (!uiPath) return null;
    if (DEV_CONFIG_FILES.has(uiPath.split("/").pop()!.toLowerCase())) return null;
    return uiPath;
  }
  const normalized = normalizePackagePath(raw, CLIENT_SAFE_EXT_RE);
  if (!normalized) return null;
  if (isServerScriptPath(normalized)) return null;
  if (DEV_CONFIG_FILES.has(normalized.toLowerCase())) return null;
  return normalized;
}

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function parseBots(raw: unknown): readonly number[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_PACKAGE_BOT_TEAMS) return null;
  const out: number[] = [];
  let sum = 0;
  for (const item of raw) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > MAX_PACKAGE_PLAYERS) return null;
    sum += item;
    if (sum > MAX_PACKAGE_PLAYERS) return null;
    out.push(item);
  }
  return out;
}

function parseModeOptions(raw: unknown): Readonly<Record<string, number>> | null {
  if (!isRecord(raw)) return null;
  const entries = Object.entries(raw);
  if (entries.length > MAX_PACKAGE_MODE_OPTIONS) return null;
  const out: Record<string, number> = {};
  for (const [k, v] of entries) {
    if (!MODE_OPTION_KEY_RE.test(k) || typeof v !== "number" || !Number.isFinite(v)) return null;
    out[k] = v;
  }
  return out;
}

function parseScripts(rawScripts: unknown, rawEntry: unknown): readonly string[] | null {
  const list: string[] = [];
  if (rawEntry !== undefined) {
    const entry = normalizeScriptPath(rawEntry);
    if (!entry) return null;
    list.push(entry);
  }
  if (rawScripts !== undefined) {
    const items = typeof rawScripts === "string" ? [rawScripts] : Array.isArray(rawScripts) ? rawScripts : null;
    if (!items || items.length > MAX_PACKAGE_SCRIPTS) return null;
    for (const item of items) {
      const norm = normalizeScriptPath(item);
      if (!norm) return null;
      if (!list.includes(norm)) list.push(norm);
    }
  }
  if (list.length > MAX_PACKAGE_SCRIPTS) return null;
  return list;
}

function parseDataRefs(raw: unknown): PackageDataRefs | null {
  if (!isRecord(raw)) return null;
  let attributes: string | undefined;
  let teams: string | undefined;
  let items: string | undefined;
  let models: string | undefined;
  let vfx: string | undefined;
  for (const [key, val] of Object.entries(raw)) {
    if (key === "attributes") {
      const p = normalizeDataPath(val);
      if (!p || isServerScriptPath(p)) return null;
      attributes = p;
    } else if (key === "teams") {
      const p = normalizeDataPath(val);
      if (!p || isServerScriptPath(p)) return null;
      teams = p;
    } else if (key === "items") {
      const p = normalizeDataPath(val);
      if (!p || isServerScriptPath(p)) return null;
      items = p;
    } else if (key === "models") {
      const p = normalizeDataPath(val);
      if (!p || isServerScriptPath(p)) return null;
      models = p;
    } else if (key === "vfx") {
      const p = normalizeDataPath(val);
      if (!p || isServerScriptPath(p)) return null;
      vfx = p;
    } else {
      return null;
    }
  }
  return {
    ...(attributes ? { attributes } : {}),
    ...(teams ? { teams } : {}),
    ...(items ? { items } : {}),
    ...(models ? { models } : {}),
    ...(vfx ? { vfx } : {}),
  };
}

function parseAssetRefs(raw: unknown): PackageAssetRefs | null {
  if (!isRecord(raw)) return null;
  let icon: string | undefined;
  let cover: string | undefined;
  let sounds: Record<string, string> | undefined;
  for (const [key, val] of Object.entries(raw)) {
    if (key === "icon") {
      const p = normalizeImagePath(val);
      if (!p || isServerScriptPath(p)) return null;
      icon = p;
    } else if (key === "cover") {
      const p = normalizeImagePath(val);
      if (!p || isServerScriptPath(p)) return null;
      cover = p;
    } else if (key === "sounds") {
      if (!isRecord(val)) return null;
      const entries = Object.entries(val);
      if (entries.length > MAX_PACKAGE_SOUNDS) return null;
      sounds = {};
      for (const [sk, sv] of entries) {
        if (!SOUND_KEY_RE.test(sk)) return null;
        const p = normalizeAudioPath(sv);
        if (!p || isServerScriptPath(p)) return null;
        sounds[sk] = p;
      }
    } else {
      return null;
    }
  }
  return {
    ...(icon ? { icon } : {}),
    ...(cover ? { cover } : {}),
    ...(sounds && Object.keys(sounds).length > 0 ? { sounds } : {}),
  };
}

const HUD_MODES = new Set<string>(["default", "replace", "overlay", "none"]);
const HUD_HIDE_RE = /^[a-z0-9_-]{1,24}$/;

function parseUiRefs(raw: unknown): PackageUiRefs | null {
  if (!isRecord(raw)) return null;
  let entry: string | undefined;
  let hud: PackageHudMode | undefined;
  let hideHud: string[] | undefined;
  let crosshair: boolean | undefined;
  for (const [key, val] of Object.entries(raw)) {
    if (key === "entry") {
      const p = normalizeUiEntryPath(val);
      if (!p) return null;
      entry = p;
    } else if (key === "hud") {
      if (typeof val !== "string" || !HUD_MODES.has(val)) return null;
      hud = val as PackageHudMode;
    } else if (key === "hideHud") {
      if (!Array.isArray(val) || val.length > 16) return null;
      const list: string[] = [];
      for (const item of val) {
        if (typeof item !== "string" || !HUD_HIDE_RE.test(item)) return null;
        if (!list.includes(item)) list.push(item);
      }
      hideHud = list;
    } else if (key === "crosshair") {
      if (typeof val !== "boolean") return null;
      crosshair = val;
    } else {
      return null;
    }
  }
  return {
    ...(entry || (!hud && !hideHud && crosshair === undefined) ? { entry: entry ?? DEFAULT_UI_ENTRY } : {}),
    ...(hud ? { hud } : {}),
    ...(hideHud ? { hideHud } : {}),
    ...(crosshair !== undefined ? { crosshair } : {}),
  };
}

/** Derive a canonical lowercase package id from a folder name. */
export function defaultPackageId(folderName: string): string {
  const clean = folderName.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  return MANIFEST_ID_RE.test(clean) ? clean : "custom-game";
}

function parseManifestObject(folderName: string, r: Record<string, unknown>, allowClientOnly: boolean): PackageManifestResult {
  if (typeof r.title !== "string") return { ok: false, error: `${PACKAGE_MANIFEST} requires a "title" string` };
  const title = cleanManifestText(r.title, 48);
  if (!title) return { ok: false, error: `${PACKAGE_MANIFEST} "title" must not be empty` };

  let id = defaultPackageId(folderName);
  if (r.id !== undefined) {
    if (typeof r.id !== "string" || !MANIFEST_ID_RE.test(r.id)) {
      return { ok: false, error: `${PACKAGE_MANIFEST} "id" must match ${MANIFEST_ID_RE.source}` };
    }
    id = r.id;
  }

  let blurb: string | undefined;
  if (r.blurb !== undefined) {
    if (typeof r.blurb !== "string") return { ok: false, error: `${PACKAGE_MANIFEST} "blurb" must be a string` };
    const cleaned = cleanManifestText(r.blurb, 160);
    if (cleaned) blurb = cleaned;
  }

  let version = "1.0.0";
  if (r.version !== undefined) {
    if (typeof r.version !== "string") return { ok: false, error: `${PACKAGE_MANIFEST} "version" must be a string` };
    const cleaned = cleanManifestText(r.version, 24);
    if (cleaned) version = cleaned;
  }

  let author: string | undefined;
  if (r.author !== undefined) {
    if (typeof r.author !== "string") return { ok: false, error: `${PACKAGE_MANIFEST} "author" must be a string` };
    const cleaned = cleanManifestText(r.author, 48);
    if (cleaned) author = cleaned;
  }

  let baseMode: string | undefined;
  const rawMode = r.baseMode !== undefined ? r.baseMode : r.mode;
  if (rawMode !== undefined) {
    if (typeof rawMode !== "string") return { ok: false, error: `${PACKAGE_MANIFEST} "baseMode" must be a string` };
    const cleaned = rawMode.trim().toLowerCase();
    if (!BUILTIN_ID_RE.test(cleaned)) return { ok: false, error: `${PACKAGE_MANIFEST} "baseMode" is invalid` };
    baseMode = cleaned;
  }

  let teams: readonly string[] | undefined;
  if (r.teams !== undefined) {
    if (!Array.isArray(r.teams) || r.teams.length < 1 || r.teams.length > MAX_PACKAGE_BOT_TEAMS) {
      return { ok: false, error: `${PACKAGE_MANIFEST} "teams" must be an array of 1..${MAX_PACKAGE_BOT_TEAMS} team ids` };
    }
    const parsedTeams: string[] = [];
    for (const item of r.teams) {
      if (typeof item !== "string") return { ok: false, error: `${PACKAGE_MANIFEST} "teams" entries must be strings` };
      const cleaned = item.trim().toLowerCase();
      if (!BUILTIN_ID_RE.test(cleaned)) return { ok: false, error: `${PACKAGE_MANIFEST} "teams" entry "${item}" is invalid` };
      parsedTeams.push(cleaned);
    }
    teams = parsedTeams;
  }

  let relations: "versus" | "ffa" | undefined;
  if (r.relations !== undefined) {
    if (r.relations !== "versus" && r.relations !== "ffa") {
      return { ok: false, error: `${PACKAGE_MANIFEST} "relations" must be "versus" or "ffa"` };
    }
    relations = r.relations;
  }

  let map: string | undefined;
  if (r.map !== undefined) {
    if (typeof r.map !== "string") return { ok: false, error: `${PACKAGE_MANIFEST} "map" must be a string` };
    const trimmed = r.map.trim();
    if (MAP_EXT_RE.test(trimmed)) {
      const normMap = normalizeMapPath(trimmed);
      if (!normMap || isServerScriptPath(normMap)) {
        return { ok: false, error: `${PACKAGE_MANIFEST} "map" must be a safe relative .scrimmap.json path` };
      }
      map = normMap;
    } else {
      const lowered = trimmed.toLowerCase();
      if (!BUILTIN_ID_RE.test(lowered)) {
        return { ok: false, error: `${PACKAGE_MANIFEST} "map" must be a built-in map id or a safe .scrimmap.json path` };
      }
      map = lowered;
    }
  }

  let defaultHour: number | undefined;
  if (r.defaultHour !== undefined) {
    if (typeof r.defaultHour !== "number" || !Number.isFinite(r.defaultHour) || r.defaultHour < 0 || r.defaultHour > 24) {
      return { ok: false, error: `${PACKAGE_MANIFEST} "defaultHour" must be a number between 0 and 24` };
    }
    defaultHour = r.defaultHour;
  }

  let defaultWeather: WeatherKind | undefined;
  if (r.defaultWeather !== undefined) {
    if (typeof r.defaultWeather !== "string" || !(WEATHER_KINDS as readonly string[]).includes(r.defaultWeather)) {
      return { ok: false, error: `${PACKAGE_MANIFEST} "defaultWeather" must be one of: ${WEATHER_KINDS.join(", ")}` };
    }
    defaultWeather = r.defaultWeather as WeatherKind;
  }

  let bots: readonly number[] | undefined;
  if (r.bots !== undefined) {
    const parsedBots = parseBots(r.bots);
    if (!parsedBots) {
      return { ok: false, error: `${PACKAGE_MANIFEST} "bots" must be an array of 1..${MAX_PACKAGE_BOT_TEAMS} non-negative integers summing to at most ${MAX_PACKAGE_PLAYERS}` };
    }
    bots = parsedBots;
  }

  let maxPlayers: number | undefined;
  if (r.maxPlayers !== undefined) {
    if (typeof r.maxPlayers !== "number" || !Number.isInteger(r.maxPlayers) || r.maxPlayers < 1 || r.maxPlayers > MAX_PACKAGE_PLAYERS) {
      return { ok: false, error: `${PACKAGE_MANIFEST} "maxPlayers" must be an integer between 1 and ${MAX_PACKAGE_PLAYERS}` };
    }
    maxPlayers = r.maxPlayers;
  }

  let rules: Partial<SimRules> | undefined;
  if (r.rules !== undefined) {
    if (!isRecord(r.rules)) return { ok: false, error: `${PACKAGE_MANIFEST} "rules" must be a JSON object` };
    const cleaned = cleanRules(r.rules);
    if (Object.keys(cleaned).length > 0) rules = cleaned;
  }

  let modeOptions: Readonly<Record<string, number>> | undefined;
  if (r.modeOptions !== undefined) {
    const parsedOpts = parseModeOptions(r.modeOptions);
    if (!parsedOpts) return { ok: false, error: `${PACKAGE_MANIFEST} "modeOptions" must be an object of finite numbers` };
    if (Object.keys(parsedOpts).length > 0) modeOptions = parsedOpts;
  }

  if (allowClientOnly && (r.scripts !== undefined || r.entry !== undefined)) {
    return { ok: false, error: `client ${PACKAGE_MANIFEST} must not declare server scripts` };
  }

  const scripts = parseScripts(r.scripts, r.entry);
  if (!scripts) {
    return { ok: false, error: `${PACKAGE_MANIFEST} "scripts" / "entry" must be safe relative .ts/.js paths inside the package folder` };
  }

  let data: PackageDataRefs | undefined;
  if (r.data !== undefined) {
    const parsedData = parseDataRefs(r.data);
    if (!parsedData) return { ok: false, error: `${PACKAGE_MANIFEST} "data" must only contain safe relative .json paths for attributes/teams/items/models/vfx` };
    if (parsedData.attributes || parsedData.teams || parsedData.items || parsedData.models || parsedData.vfx) data = parsedData;
  }

  let assets: PackageAssetRefs | undefined;
  if (r.assets !== undefined) {
    const parsedAssets = parseAssetRefs(r.assets);
    if (!parsedAssets) return { ok: false, error: `${PACKAGE_MANIFEST} "assets" must only contain safe relative image/audio paths` };
    if (parsedAssets.icon || parsedAssets.cover || parsedAssets.sounds) assets = parsedAssets;
  }

  let ui: PackageUiRefs | undefined;
  if (r.ui !== undefined) {
    const parsedUi = parseUiRefs(r.ui);
    if (!parsedUi) return { ok: false, error: `${PACKAGE_MANIFEST} "ui" must be an object with an optional safe "entry" HTML path under ui/` };
    ui = parsedUi;
  }

  // A package must supply at least one gameplay or UI component (script, custom map, baseMode, data, rules, or ui).
  if (!allowClientOnly && scripts.length === 0 && !baseMode && !isPackageMapPath(map) && !data && !rules && !ui) {
    return { ok: false, error: `${PACKAGE_MANIFEST} must declare "scripts"/"entry", "baseMode", a custom "map", "data", "rules", or "ui"` };
  }

  const manifest: PackageManifest = {
    id,
    title,
    ...(blurb ? { blurb } : {}),
    version,
    ...(author ? { author } : {}),
    ...(baseMode ? { baseMode } : {}),
    ...(teams ? { teams } : {}),
    ...(relations ? { relations } : {}),
    ...(map ? { map } : {}),
    ...(defaultHour !== undefined ? { defaultHour } : {}),
    ...(defaultWeather ? { defaultWeather } : {}),
    ...(bots ? { bots } : {}),
    ...(maxPlayers !== undefined ? { maxPlayers } : {}),
    ...(rules ? { rules } : {}),
    ...(modeOptions ? { modeOptions } : {}),
    scripts,
    ...(data ? { data } : {}),
    ...(assets ? { assets } : {}),
    ...(ui ? { ui } : {}),
  };

  return { ok: true, manifest };
}

/** Parse and strictly validate a full package `scrim.json` (v2 and backwards-compatible v1). */
export function parsePackageManifest(folderName: string, rawJson: string): PackageManifestResult {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > PACKAGE_MANIFEST_BYTES_MOST) {
    return { ok: false, error: `${PACKAGE_MANIFEST} is empty or exceeds size limit` };
  }
  let parsed: unknown;
  try {
    parsed = parseSafeJson(rawJson);
  } catch (e) {
    return { ok: false, error: `${PACKAGE_MANIFEST} is not valid JSON (${e instanceof Error ? e.message : String(e)})` };
  }
  if (!isRecord(parsed)) {
    return { ok: false, error: `${PACKAGE_MANIFEST} must be a JSON object` };
  }
  return parseManifestObject(folderName, parsed, false);
}

/** Parse and strictly validate a client-sanitized `scrim.json` extracted from a `.scrimpack`. */
export function parseClientPackageManifest(rawJson: string): { readonly ok: true; readonly manifest: ClientPackageManifest } | { readonly ok: false; readonly error: string } {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > PACKAGE_MANIFEST_BYTES_MOST) {
    return { ok: false, error: `${PACKAGE_MANIFEST} is empty or exceeds size limit` };
  }
  let parsed: unknown;
  try {
    parsed = parseSafeJson(rawJson);
  } catch (e) {
    return { ok: false, error: `${PACKAGE_MANIFEST} is not valid JSON (${e instanceof Error ? e.message : String(e)})` };
  }
  if (!isRecord(parsed)) {
    return { ok: false, error: `${PACKAGE_MANIFEST} must be a JSON object` };
  }
  const res = parseManifestObject(typeof parsed.id === "string" ? parsed.id : "pack", parsed, true);
  if (!res.ok) return res;
  return { ok: true, manifest: sanitizeManifestForClient(res.manifest) };
}

/** Strip server-only fields (`scripts`) from a manifest before bundling into `.scrimpack` for clients. */
export function sanitizeManifestForClient(manifest: PackageManifest): ClientPackageManifest {
  const { scripts: _serverOnly, ...clientSafe } = manifest;
  return clientSafe;
}
