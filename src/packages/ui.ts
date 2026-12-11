/**
 * Sandboxed Custom UI ("Scrim Surface") package support (`ui/` inside `.scrimpack`).
 *
 * Packages may include a client-side `ui/` directory rendered inside a strictly sandboxed
 * `<iframe sandbox="allow-scripts">` with a locked-down Content Security Policy (`connect-src 'none'`).
 *
 * Security boundaries:
 * - Only explicitly allowlisted static UI extensions (`.html`, `.css`, `.js`, `.svg`, `.png`,
 *   `.webp`, `.jpg`, `.woff2`, `.json`) are allowed, and ONLY under `ui/`.
 * - TypeScript UI sources (`ui/*.ts`, excluding `.d.ts`) are transpiled/stripped to `ui/*.js`
 *   before packing into `.scrimpack`; raw `.ts` files are never accepted by the client unpacker.
 * - Server-only `scripts/**` and executable extensions outside `ui/` remain strictly excluded.
 */
/** Maximum directory nesting depth allowed inside a `.scrimpack` archive. */
export const MAX_PACKAGE_PATH_DEPTH = 8;

/** Default HTML entry point when a package ships `ui/` without specifying `ui.entry`. */
export const DEFAULT_UI_ENTRY = "ui/index.html";
/** Normalized directory prefix for all Surface custom UI assets. */
export const UI_DIR_PREFIX = "ui/";
/** Maximum individual UI file byte length (2 MB). */
export const UI_FILE_BYTES_MOST = 2 * 1024 * 1024;

/** Client-safe extensions allowed ONLY under `ui/` inside a `.scrimpack` archive. */
export const UI_SAFE_EXT_RE = /\.(?:html|css|js|svg|png|webp|jpg|woff2|json)$/i;
/** HTML entry point extension under `ui/`. */
export const UI_ENTRY_EXT_RE = /\.html$/i;
/** TypeScript source under `ui/` compiled to `.js` during packing (never `.d.ts`). */
export const UI_TS_EXT_RE = /(?<!\.d)\.ts$/i;
/** TypeScript declaration files (IDE-only, never packed). */
export const UI_DTS_EXT_RE = /\.d\.ts$/i;

const PATH_SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._ -]{0,62}$/;
const WINDOWS_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

function isSafePathSegment(seg: string): boolean {
  if (seg === "" || seg === "." || seg === ".." || seg.includes("..")) return false;
  if (seg.endsWith(".") || seg.endsWith(" ")) return false;
  if (WINDOWS_RESERVED_RE.test(seg)) return false;
  return PATH_SEGMENT_RE.test(seg);
}

/** How a package's UI interacts with Scrim's standard tactical Surface HUD. */
export type PackageHudMode = "default" | "replace" | "overlay" | "none";

/** Optional `ui` section inside `scrim.json`. */
export interface PackageUiRefs {
  /** Safe relative path to the HTML entry under `ui/` (default `"ui/index.html"`). */
  readonly entry?: string;
  /** How this package's UI relates to Scrim's standard Surface HUD ("overlay" default when custom `ui/` is present; "replace" replaces std/hud; "none" hides all gameplay HUD). */
  readonly hud?: PackageHudMode;
  /** Sections of the default tactical HUD to hide (e.g. `["radar", "arms", "killfeed"]`). */
  readonly hideHud?: readonly string[];
  /** Show or hide the native cursor crosshair (default true). */
  readonly crosshair?: boolean;
}

/** Validated custom UI bundle extracted from a `.scrimpack` or local folder package. */
export interface PackageUiBundle {
  readonly entry: string;
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly hud?: PackageHudMode;
  readonly hideHud?: readonly string[];
  readonly crosshair?: boolean;
}

/** Safe MIME types for `ui/` assets served via sandboxed object URLs. */
export const UI_MIME_TYPES: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  webp: "image/webp",
  jpg: "image/jpeg",
  woff2: "font/woff2",
  json: "application/json; charset=utf-8",
};

/** Resolve a safe MIME type for a validated `ui/` asset path. */
export function mimeForUiPath(relPath: string): string {
  const dot = relPath.lastIndexOf(".");
  if (dot < 0) return "application/octet-stream";
  const ext = relPath.slice(dot + 1).toLowerCase();
  return UI_MIME_TYPES[ext] ?? "application/octet-stream";
}

function normalizeUnderUi(raw: unknown): string | null {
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
  if (parts.length < 2 || parts.length > MAX_PACKAGE_PATH_DEPTH) return null;
  if (parts[0]!.toLowerCase() !== "ui") return null;
  for (const seg of parts) {
    if (!isSafePathSegment(seg)) return null;
  }
  // Canonicalize top-level segment to lowercase "ui".
  parts[0] = "ui";
  return parts.join("/");
}

/** True when a normalized relative path points inside the `ui/` directory. */
export function isUiPath(relPath: string): boolean {
  const slash = relPath.indexOf("/");
  return slash > 0 && relPath.slice(0, slash).toLowerCase() === "ui";
}

/** Validate a `scrim.json` `ui.entry` path (must be a safe `.html` file under `ui/`). */
export function normalizeUiEntryPath(raw: unknown): string | null {
  const norm = normalizeUnderUi(raw);
  if (!norm || !UI_ENTRY_EXT_RE.test(norm)) return null;
  return norm;
}

/** Validate a client-safe `.scrimpack` asset path under `ui/` (strict allowlist; rejects `.ts`). */
export function normalizeUiAssetPath(raw: unknown): string | null {
  const norm = normalizeUnderUi(raw);
  if (!norm || UI_DTS_EXT_RE.test(norm) || !UI_SAFE_EXT_RE.test(norm)) return null;
  return norm;
}

/** Validate a TypeScript source file under `ui/` that will be transpiled to `.js` before packing. */
export function normalizeUiTsPath(raw: unknown): string | null {
  const norm = normalizeUnderUi(raw);
  if (!norm || UI_DTS_EXT_RE.test(norm) || !UI_TS_EXT_RE.test(norm)) return null;
  return norm;
}

/** Validate any author-editable source file under `ui/` (safe UI assets or `.ts` sources). */
export function normalizeUiSourcePath(raw: unknown): string | null {
  return normalizeUiAssetPath(raw) ?? normalizeUiTsPath(raw);
}

/** Resolve a relative URL (e.g. `"./main.js"`, `"icons/sword.svg"`) from `basePath` inside `ui/`, rejecting escapes. */
export function resolveUiRelativePath(basePath: string, href: string): string | null {
  const trimmed = href.trim();
  if (!trimmed) return null;
  // Reject schemes, protocol-relative URLs, fragments, and absolute root paths.
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) || trimmed.startsWith("//") || trimmed.startsWith("/") || trimmed.startsWith("#")) {
    return null;
  }
  // Strip query/hash suffix for archive lookup.
  const clean = trimmed.split(/[?#]/, 1)[0] ?? "";
  if (!clean || clean.includes("\\") || clean.includes("\0")) return null;
  const baseParts = basePath.split("/");
  baseParts.pop(); // directory of basePath
  for (const seg of clean.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (baseParts.length <= 1) return null; // cannot escape ui/
      baseParts.pop();
    } else {
      if (!isSafePathSegment(seg)) return null;
      baseParts.push(seg);
    }
  }
  if (baseParts.length < 2 || baseParts[0]!.toLowerCase() !== "ui") return null;
  return normalizeUiAssetPath(baseParts.join("/"));
}

/** Determine the active custom UI HTML entry path from manifest + unpacked `ui/` files. */
export function resolveUiEntry(
  manifest: { readonly ui?: PackageUiRefs },
  uiFiles: ReadonlyMap<string, Uint8Array>,
): string | null {
  if (uiFiles.size === 0) return null;
  if (manifest.ui?.entry) {
    return uiFiles.has(manifest.ui.entry) ? manifest.ui.entry : null;
  }
  return uiFiles.has(DEFAULT_UI_ENTRY) ? DEFAULT_UI_ENTRY : null;
}

/** Function that transpiles/strips TypeScript UI source into browser-runnable JavaScript. */
export type UiTsTranspiler = (code: string, path: string) => string;

/** Default TypeScript-to-JavaScript transpiler using Bun's built-in transpiler when running in Bun. */
export function defaultUiTsTranspiler(): UiTsTranspiler | null {
  const bunGlobal = (globalThis as { Bun?: { Transpiler?: new (opts: { loader: "ts"; target: "browser" }) => { transformSync(code: string): string } } }).Bun;
  if (bunGlobal?.Transpiler) {
    const transpiler = new bunGlobal.Transpiler({ loader: "ts", target: "browser" });
    return (code: string) => transpiler.transformSync(code);
  }
  return null;
}

/**
 * Full TypeScript declarations for `scrim-ui.d.ts` scaffolded into custom game packages with `ui/`.
 * Declares both the global `ScrimUI` runtime inside the sandboxed iframe and `declare module "scrim/ui"` types.
 */
export const SCRIM_UI_DTS = `// Scrim Surface — Sandboxed Custom UI Client SDK type definitions (never shipped to clients).
// Place this file beside your package's ui/ folder for full TypeScript autocomplete.

declare module "scrim/ui" {
  export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
  export type Unsubscribe = () => void;

  export interface HitRegion {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  }

  export interface SelfSnapshot {
    readonly id: number;
    readonly name: string;
    readonly team: number;
    readonly alive: boolean;
    readonly hp: number;
    readonly hpMax: number;
    readonly armour: number;
    readonly x: number;
    readonly y: number;
    readonly angle: number;
    readonly held: string | null;
    readonly ammo: number;
    readonly reserve: number;
    readonly money: number;
    readonly kills: number;
    readonly deaths: number;
  }

  export interface MatchSnapshot {
    readonly mode: string;
    readonly map: string;
    readonly phase: string;
    readonly round: number;
    readonly time: number;
    readonly scores: readonly number[];
  }

  export interface RosterEntry {
    readonly id: number;
    readonly name: string;
    readonly team: number;
    readonly alive: boolean;
    readonly kills: number;
    readonly deaths: number;
    readonly assists: number;
    readonly ping?: number;
    /** World X coordinate — ONLY present for players visible to the local client (zero fog-of-war leak). */
    readonly x?: number;
    /** World Y coordinate — ONLY present for players visible to the local client (zero fog-of-war leak). */
    readonly y?: number;
  }

  export interface ScreenPoint {
    readonly x: number;
    readonly y: number;
    readonly visible: boolean;
  }

  export interface SyncTablesClient {
    /** Read a single key from a replicated SyncTable (owner > team > public). */
    get<T extends Json = Json>(table: string, key: string): T | undefined;
    /** Read a shallow copy of all visible keys in a replicated SyncTable. */
    all(table: string): Readonly<Record<string, Json>>;
    /** Subscribe to updates on a SyncTable; invoked immediately if data exists and on every change. */
    subscribe(table: string, fn: (table: string, data: Readonly<Record<string, Json>>) => void): Unsubscribe;
  }

  export interface ScrimUIApi {
    readonly tables: SyncTablesClient;
    /** Send a typed event to the authoritative server script (payload <= 4 KB JSON, rate-limited). */
    send(event: string, payload?: Json): void;
    /** Listen for typed server -> client events sent via \`ui.send\`, \`ui.sendTeam\`, or \`ui.broadcast\`. */
    on<T extends Json = Json>(event: string, fn: (payload: T) => void): Unsubscribe;
    /** Current replica-safe snapshot of the local player (null when spectating). */
    self(): SelfSnapshot | null;
    /** Current replica-safe snapshot of match mode, phase, round, clock, and scores. */
    match(): MatchSnapshot;
    /** Current replica-safe roster (fog-of-war safe: hidden enemies omit x/y). */
    roster(): readonly RosterEntry[];
    /** Current replica-safe tactical HUD snapshot (vitals, arms, slots, radar, feed, match bar, respawn, config). */
    hud(): Record<string, Json> | null;
    /** Static compact radar wall grid for canvas radar rendering (sent once on init). */
    radarMap(): { readonly w: number; readonly h: number; readonly cols: number; readonly rows: number; readonly tiles: string } | null;
    /** Current player keybinding labels (automatically updates when player rebinds controls). */
    keys(): Readonly<Record<string, string>>;
    /** Subscribe to ~30 Hz HUD/frame snapshot updates. */
    onFrame(fn: (hud: Record<string, Json> | null, self: SelfSnapshot | null, match: MatchSnapshot, roster: readonly RosterEntry[]) => void): Unsubscribe;
    /** Project a world coordinate (meters) into viewport CSS pixels using the current camera. */
    worldToScreen(x: number, y: number, z?: number): ScreenPoint;
    /** Resolve a local \`ui/\` package asset path (e.g. \`"icons/gold.svg"\`) to its sandboxed URL. */
    assetUrl(relPath: string): string | null;
    /** Capture full pointer & keyboard focus for modals/menus (Escape always releases to the pause menu). */
    setInteractive(on: boolean): void;
    /** Register manual screen-space hit rectangles that capture pointer clicks while empty space passes through. */
    setHitRegions(rects: readonly HitRegion[]): void;
  }
}

interface Window {
  readonly ScrimUI: import("scrim/ui").ScrimUIApi;
}
declare const ScrimUI: import("scrim/ui").ScrimUIApi;
`;
