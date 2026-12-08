/**
 * Non-intrusive Main Menu update check (ui/shell/shell.ts, ui/shell/view.ts):
 * asynchronously checks the latest GitHub Release for Scrim with a short
 * timeout and a 12-hour `localStorage` cache. Strictly skipped in tests,
 * headless browsers, offline mode, and dev/check/shot-harness builds.
 *
 * When a newer stable semver tag exists than `APP_VERSION`, returns an
 * `UpdateNotice` so the Main Menu footer shows a subtle clickable badge
 * (`"vX.Y.Z available"`). Never throws and never logs to the console.
 */
import { APP_VERSION, BUILD } from "../core/build-info";
import { DEBUG_API } from "../core/debug-gate";
import { DEV } from "../core/dev-gate";
import { browserStorage, type SettingStorage } from "./config/store";

export const UPDATE_RELEASE_URL = "https://api.github.com/repos/catinrage/scrim/releases/latest";
export const UPDATE_RELEASES_PAGE = "https://github.com/catinrage/scrim/releases/latest";
export const UPDATE_CACHE_KEY = "scrim:update-check:v1";
export const UPDATE_CACHE_TTL_MS = 15 * 60 * 1000;
export const UPDATE_TIMEOUT_MS = 4000;

export interface Semver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly hotfix: number;
  readonly parts: 3 | 4;
  readonly pre: string | null;
}

export interface UpdateNotice {
  /** Normalized version string without leading `"v"`, e.g. `"0.4.1.1"` (or legacy `"0.4.0"`). */
  readonly version: string;
  /** Safe HTTPS URL for the release page. */
  readonly url: string;
}

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i;
const MAX_PART = 999_999;

/** Parse a 4-segment `A.B.C.D[-pre]` or legacy 3-segment `A.B.C[-pre]` tag. Returns null for invalid strings. */
export function parseSemver(raw: string): Semver | null {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed.length > 64) return null;
  const m = SEMVER_RE.exec(trimmed);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  const hasHotfix = m[4] !== undefined;
  const hotfix = hasHotfix ? Number(m[4]) : 0;
  if (!Number.isInteger(major) || !Number.isInteger(minor) || !Number.isInteger(patch) || !Number.isInteger(hotfix)) return null;
  if (major > MAX_PART || minor > MAX_PART || patch > MAX_PART || hotfix > MAX_PART) return null;
  const pre = m[5] ? m[5].trim() : null;
  if (pre !== null && (pre === "" || pre.startsWith(".") || pre.endsWith(".") || pre.includes(".."))) return null;
  return { major, minor, patch, hotfix, parts: hasHotfix ? 4 : 3, pre };
}

/** Format a parsed version cleanly without leading `"v"` (preserving 4-segment `A.B.C.D` vs legacy 3-segment `A.B.C` so GitHub asset names match exactly). */
export const formatSemver = (v: Semver): string => {
  const core = v.parts === 4 || v.hotfix > 0 ? `${v.major}.${v.minor}.${v.patch}.${v.hotfix}` : `${v.major}.${v.minor}.${v.patch}`;
  return `${core}${v.pre ? `-${v.pre}` : ""}`;
};

function comparePrerelease(a: string, b: string): -1 | 0 | 1 {
  const ap = a.split(".");
  const bp = b.split(".");
  const len = Math.max(ap.length, bp.length);
  for (let i = 0; i < len; i++) {
    const ai = ap[i];
    const bi = bp[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number(ai) - Number(bi);
      if (diff !== 0) return diff < 0 ? -1 : 1;
    } else if (aNum !== bNum) {
      return aNum ? -1 : 1;
    } else if (ai !== bi) {
      return ai < bi ? -1 : 1;
    }
  }
  return 0;
}

/** Compare two parsed versions (`-1`: a < b, `0`: equal, `1`: a > b). Legacy 3-segment `A.B.C` equals `A.B.C.0`. */
export function compareSemver(a: Semver, b: Semver): -1 | 0 | 1 {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  if (a.hotfix !== b.hotfix) return a.hotfix < b.hotfix ? -1 : 1;
  if (a.pre === b.pre) return 0;
  if (a.pre === null) return 1;
  if (b.pre === null) return -1;
  return comparePrerelease(a.pre, b.pre);
}

/** Return true iff `candidate` is a valid semver strictly newer than `current` (defaults to `APP_VERSION`). */
export function isNewerVersion(candidate: string, current: string = APP_VERSION): boolean {
  const a = parseSemver(candidate);
  const b = parseSemver(current);
  if (!a || !b) return false;
  return compareSemver(a, b) > 0;
}

/** Allow only trusted HTTPS release links (GitHub repo releases or itch.io); otherwise fall back to GitHub Releases. */
function safeReleaseUrl(raw: unknown): string {
  if (typeof raw !== "string") return UPDATE_RELEASES_PAGE;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return UPDATE_RELEASES_PAGE;
    if (u.hostname === "github.com" && u.pathname.startsWith("/catinrage/scrim/releases")) return u.toString();
    if (u.hostname === "itch.io" || u.hostname.endsWith(".itch.io")) return u.toString();
  } catch {
    // Fall through to default safe URL.
  }
  return UPDATE_RELEASES_PAGE;
}

/** Parse a GitHub `/releases/latest` JSON body into an `UpdateNotice` (skips drafts, prereleases, invalid tags). */
export function parseReleasePayload(raw: unknown): UpdateNotice | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.draft === true || r.prerelease === true) return null;
  if (typeof r.tag_name !== "string") return null;
  const parsed = parseSemver(r.tag_name);
  if (!parsed || parsed.pre !== null) return null;
  return { version: formatSemver(parsed), url: safeReleaseUrl(r.html_url) };
}

interface UpdateCacheEntry {
  readonly checkedAt: number;
  readonly latest: UpdateNotice | null;
}

function readCache(storage: SettingStorage | null): UpdateCacheEntry | null {
  if (!storage) return null;
  try {
    const text = storage.getItem(UPDATE_CACHE_KEY);
    if (!text) return null;
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    if (!raw || typeof raw !== "object" || typeof raw.checkedAt !== "number" || !Number.isFinite(raw.checkedAt)) return null;
    if (raw.latest === null) return { checkedAt: raw.checkedAt, latest: null };
    if (typeof raw.latest === "object" && raw.latest !== null) {
      const l = raw.latest as Record<string, unknown>;
      if (typeof l.version === "string" && parseSemver(l.version)) {
        return { checkedAt: raw.checkedAt, latest: { version: formatSemver(parseSemver(l.version)!), url: safeReleaseUrl(l.url) } };
      }
    }
    return null;
  } catch {
    return null;
  }
}

function writeCache(storage: SettingStorage | null, entry: UpdateCacheEntry): void {
  if (!storage) return;
  try {
    storage.setItem(UPDATE_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // Storage full or blocked: ignore silently.
  }
}

export interface UpdateCheckEnv {
  readonly still?: boolean;
  readonly dev?: boolean;
  readonly debugApi?: boolean;
  readonly hasBuild?: boolean;
  readonly hasWindow?: boolean;
  readonly online?: boolean;
  readonly webdriver?: boolean;
  readonly search?: string;
}

/** Decide whether the runtime should perform a background update check (strictly false in tests/headless/offline/dev). */
export function shouldCheckForUpdates(env: UpdateCheckEnv = {}): boolean {
  if (env.still === true) return false;
  if ((env.dev ?? DEV) === true) return false;
  if ((env.debugApi ?? DEBUG_API) === true) return false;
  if ((env.hasBuild ?? (BUILD !== null)) === false) return false;
  if ((env.hasWindow ?? (typeof window !== "undefined")) === false) return false;
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  if ((env.online ?? (nav?.onLine !== false)) === false) return false;
  if ((env.webdriver ?? (nav?.webdriver === true)) === true) return false;
  if (typeof process !== "undefined" && (process.env.NODE_ENV === "test" || process.env.BUN_ENV === "test")) return false;
  const search = env.search ?? (typeof location !== "undefined" ? location.search : "");
  if (search) {
    const params = new URLSearchParams(search);
    if (params.has("manual") || params.has("boot") || params.has("live") || params.has("testdefs")) return false;
  }
  return true;
}

export interface UpdateCheckOptions {
  /** Shot harness / still mode (`?manual`): skips check. */
  readonly still?: boolean;
  /** Override skip guards in unit tests. */
  readonly force?: boolean;
  /** Override current version for comparison (default `APP_VERSION`). */
  readonly currentVersion?: string;
  /** Override storage for 12-hour cache (default `browserStorage()`). */
  readonly storage?: SettingStorage | null;
  /** Override clock (ms, default `Date.now`). */
  readonly now?: () => number;
  /** Override cache TTL (ms, default 12 hours). */
  readonly ttlMs?: number;
  /** Override fetch timeout (ms, default 4 s). */
  readonly timeoutMs?: number;
  /** Override cache read so a manual "Check for updates" always queries GitHub live. */
  readonly bypassCache?: boolean;
  /** Override fetch implementation (tests). */
  readonly fetchFn?: typeof fetch;
  /** Override API endpoint URL (tests). */
  readonly endpoint?: string;
}

export type UpdateCheckDetail =
  | { readonly status: "available"; readonly notice: UpdateNotice }
  | { readonly status: "up-to-date"; readonly current: string }
  | { readonly status: "error"; readonly message: string };

/**
 * Check GitHub Releases for a newer Scrim version with a detailed result for manual checks
 * (Settings › Game › Check for updates). Uses the 15-minute cache unless `bypassCache` is true.
 */
export async function checkForUpdateDetailed(options: UpdateCheckOptions = {}): Promise<UpdateCheckDetail> {
  const current = options.currentVersion ?? APP_VERSION;
  if (!options.force && !shouldCheckForUpdates({ still: options.still })) {
    return { status: "up-to-date", current };
  }
  const now = options.now ?? (() => Date.now());
  const ttlMs = options.ttlMs ?? UPDATE_CACHE_TTL_MS;
  const timeoutMs = options.timeoutMs ?? UPDATE_TIMEOUT_MS;
  const storage = options.storage !== undefined ? options.storage : browserStorage();

  if (!options.bypassCache) {
    const cached = readCache(storage);
    if (cached !== null) {
      const age = now() - cached.checkedAt;
      if (age >= 0 && age < ttlMs) {
        if (cached.latest && isNewerVersion(cached.latest.version, current)) {
          return { status: "available", notice: cached.latest };
        }
        return { status: "up-to-date", current };
      }
    }
  }

  const fetchImpl = options.fetchFn ?? (typeof fetch === "function" ? fetch : null);
  if (!fetchImpl) return { status: "error", message: "Network fetch unavailable." };

  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(options.endpoint ?? UPDATE_RELEASE_URL, {
      method: "GET",
      headers: { accept: "application/vnd.github+json" },
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return { status: "error", message: `GitHub Releases returned HTTP ${res.status}.` };
    const payload = (await res.json()) as unknown;
    const latest = parseReleasePayload(payload);
    writeCache(storage, { checkedAt: now(), latest });
    if (latest && isNewerVersion(latest.version, current)) return { status: "available", notice: latest };
    return { status: "up-to-date", current };
  } catch {
    return { status: "error", message: "Could not reach GitHub Releases." };
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Check for a newer Scrim release on GitHub Releases (cached for 15 minutes).
 * Returns an `UpdateNotice` only when a newer stable version exists; otherwise null.
 */
export async function checkForUpdate(options: UpdateCheckOptions = {}): Promise<UpdateNotice | null> {
  const detail = await checkForUpdateDetailed(options);
  return detail.status === "available" ? detail.notice : null;
}
