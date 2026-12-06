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
 * 2. **Folder addon packages** (`addons/<folder>/scrim.json`): a validated JSON manifest declaring
 *    `{ id?, title, blurb?, version?, entry, mode?, map?, bots? }` where `entry` must be a safe relative `.ts`/`.js`
 *    path inside the package directory (never `..`, absolute paths, drive letters, backslashes, or hidden segments).
 */

/** Manifest filename inside a folder addon package (`addons/<folder>/scrim.json`). */
export const ADDON_MANIFEST = "scrim.json";
/** Largest manifest file accepted (bytes). */
export const ADDON_MANIFEST_BYTES_MOST = 64 * 1024;

export interface AddonMeta {
  /** Bare filename (`"gun-game.ts"`) or folder package name (`"my-mod"`) in `addons/`. */
  readonly file: string;
  readonly title: string;
  readonly blurb: string;
  /** Preferred base mode id (validated against registered modes by callers; default `"dm"`). */
  readonly mode: string;
  /** Preferred map id (validated against registered maps by callers; absent: base mode's default). */
  readonly map?: string;
  /** Optional explicit script id declared by `scrim.json`. */
  readonly id?: string;
  /** Optional package version string declared by `scrim.json`. */
  readonly version?: string;
  /** Optional default bots per team declared by `scrim.json` (e.g. `[4, 4]` or `[6]`). */
  readonly bots?: readonly number[];
  /** True when loaded from a folder package (`addons/<folder>/scrim.json`). */
  readonly isPackage?: boolean;
}

/** Validated `scrim.json` package manifest. */
export interface AddonManifest {
  readonly id?: string;
  readonly title: string;
  readonly blurb?: string;
  readonly version?: string;
  /** Normalized safe relative path inside the package directory (e.g. `"index.ts"` or `"src/main.ts"`). */
  readonly entry: string;
  readonly mode?: string;
  readonly map?: string;
  readonly bots?: readonly number[];
}

export type AddonManifestResult =
  | { readonly ok: true; readonly manifest: AddonManifest; readonly meta: AddonMeta }
  | { readonly ok: false; readonly error: string };

const DEFAULT_BLURB = "Community custom script from your addons folder.";
const DEFAULT_BASE_MODE = "dm";
const HEADER_LINES = 40;
const TAG_RE = /(?:^|\s)@(title|blurb|mode|map)\s+([^\r\n*]+)/i;
const MANIFEST_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const ENTRY_SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}$/;
const ENTRY_EXT_RE = /\.(?:m?js|m?ts)$/i;
const MODE_OR_MAP_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
const MAX_ENTRY_DEPTH = 8;
const MAX_BOT_TEAMS = 8;
const MAX_BOTS_TOTAL = 64;

/** Strip control characters, collapse whitespace, and cap length. */
function cleanText(raw: string, maxLen: number): string {
  let out = "";
  for (const ch of raw) out += ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f ? " " : ch;
  return out.replace(/\s+/g, " ").trim().slice(0, maxLen).trim();
}

/** Turn `"gun-game.ts"`, `"zombie_siege.js"`, or `"my-mod"` into `"Gun Game"` / `"Zombie Siege"` / `"My Mod"`. */
export function titleFromFile(file: string): string {
  const stem = file.replace(/\.m?[jt]s$/i, "").replace(/[-_]+/g, " ").trim();
  if (stem === "") return file;
  return stem.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

/**
 * Validate and normalize a `scrim.json` `entry` path so it can never escape its package folder.
 * Rejects `..`, absolute paths, Windows drive letters, backslashes, null bytes, control chars, hidden segments,
 * and non-script extensions. Allows an optional leading `./` (stripped).
 */
export function normalizeManifestEntry(raw: unknown): string | null {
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
  if (parts.length < 1 || parts.length > MAX_ENTRY_DEPTH) return null;
  for (const seg of parts) {
    if (seg === "" || seg === "." || seg === ".." || seg.includes("..") || !ENTRY_SEGMENT_RE.test(seg)) return null;
  }
  if (!ENTRY_EXT_RE.test(parts[parts.length - 1]!)) return null;
  return parts.join("/");
}

/** Validate optional `bots` array from `scrim.json` (1..8 non-negative integers, sum <= 64). */
function parseManifestBots(raw: unknown): readonly number[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_BOT_TEAMS) return null;
  const out: number[] = [];
  let sum = 0;
  for (const item of raw) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > MAX_BOTS_TOTAL) return null;
    sum += item;
    if (sum > MAX_BOTS_TOTAL) return null;
    out.push(item);
  }
  return out;
}

/** Parse and strictly validate a folder addon package's `scrim.json`. */
export function parseAddonManifest(folderName: string, rawJson: string): AddonManifestResult {
  if (typeof rawJson !== "string" || rawJson.length === 0 || rawJson.length > ADDON_MANIFEST_BYTES_MOST) {
    return { ok: false, error: `${ADDON_MANIFEST} is empty or exceeds size limit` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson) as unknown;
  } catch (e) {
    return { ok: false, error: `${ADDON_MANIFEST} is not valid JSON (${e instanceof Error ? e.message : String(e)})` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: `${ADDON_MANIFEST} must be a JSON object` };
  }
  const r = parsed as Record<string, unknown>;

  if (typeof r.title !== "string") return { ok: false, error: `${ADDON_MANIFEST} requires a "title" string` };
  const title = cleanText(r.title, 48);
  if (!title) return { ok: false, error: `${ADDON_MANIFEST} "title" must not be empty` };

  const entry = normalizeManifestEntry(r.entry);
  if (!entry) return { ok: false, error: `${ADDON_MANIFEST} "entry" must be a safe relative .ts/.js path inside the package folder` };

  let id: string | undefined;
  if (r.id !== undefined) {
    if (typeof r.id !== "string" || !MANIFEST_ID_RE.test(r.id)) {
      return { ok: false, error: `${ADDON_MANIFEST} "id" must match ${MANIFEST_ID_RE.source}` };
    }
    id = r.id;
  }

  let blurb: string | undefined;
  if (r.blurb !== undefined) {
    if (typeof r.blurb !== "string") return { ok: false, error: `${ADDON_MANIFEST} "blurb" must be a string` };
    const cleaned = cleanText(r.blurb, 120);
    if (cleaned) blurb = cleaned;
  }

  let version: string | undefined;
  if (r.version !== undefined) {
    if (typeof r.version !== "string") return { ok: false, error: `${ADDON_MANIFEST} "version" must be a string` };
    const cleaned = cleanText(r.version, 24);
    if (cleaned) version = cleaned;
  }

  let mode: string | undefined;
  if (r.mode !== undefined) {
    if (typeof r.mode !== "string") return { ok: false, error: `${ADDON_MANIFEST} "mode" must be a string` };
    const cleaned = r.mode.trim().toLowerCase();
    if (!MODE_OR_MAP_RE.test(cleaned)) return { ok: false, error: `${ADDON_MANIFEST} "mode" is invalid` };
    mode = cleaned;
  }

  let map: string | undefined;
  if (r.map !== undefined) {
    if (typeof r.map !== "string") return { ok: false, error: `${ADDON_MANIFEST} "map" must be a string` };
    const cleaned = r.map.trim().toLowerCase();
    if (!MODE_OR_MAP_RE.test(cleaned)) return { ok: false, error: `${ADDON_MANIFEST} "map" is invalid` };
    map = cleaned;
  }

  let bots: readonly number[] | undefined;
  if (r.bots !== undefined) {
    const parsedBots = parseManifestBots(r.bots);
    if (!parsedBots) return { ok: false, error: `${ADDON_MANIFEST} "bots" must be an array of 1..8 non-negative integers summing to at most 64` };
    bots = parsedBots;
  }

  const manifest: AddonManifest = {
    ...(id ? { id } : {}),
    title,
    ...(blurb ? { blurb } : {}),
    ...(version ? { version } : {}),
    entry,
    ...(mode ? { mode } : {}),
    ...(map ? { map } : {}),
    ...(bots ? { bots } : {}),
  };

  const meta: AddonMeta = {
    file: folderName,
    title,
    blurb: blurb ?? DEFAULT_BLURB,
    mode: mode ?? DEFAULT_BASE_MODE,
    ...(map ? { map } : {}),
    ...(id ? { id } : {}),
    ...(version ? { version } : {}),
    ...(bots ? { bots } : {}),
    isPackage: true,
  };

  return { ok: true, manifest, meta };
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
