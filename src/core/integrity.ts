/**
 * Client install integrity manifest & verification types (pure, zero Node/DOM deps).
 *
 * - `desktop/build.ts` writes `resources/integrity.json` beside `resources/app.asar` and `resources/scrim-server(.exe)`.
 * - `desktop/integrity.ts` verifies the files on disk against `integrity.json` at startup and on demand.
 * - `JoinMessage.integrity` carries the client's verified status + bundle hash for opt-in `sv.pure` servers.
 */

/** Manifest filename shipped inside the packaged desktop app's `resources/` directory. */
export const INTEGRITY_FILE = "integrity.json";

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const FILE_KEY_RE = /^[a-zA-Z0-9._-]{1,64}$/;

/** True when `v` is a lowercase 64-hex-char SHA-256 digest. */
export const isSha256Hex = (v: unknown): v is string => typeof v === "string" && SHA256_HEX_RE.test(v);

/** Build-time cryptographic manifest shipped in `resources/integrity.json`. */
export interface IntegrityManifest {
  readonly version: 1;
  /** Human-readable build label (e.g. `"0.4.0 (a1b2c3d4)"`). */
  readonly build: string;
  /** Deterministic SHA-256 digest over the compiled game bundle (`dist/`). */
  readonly bundleHash: string;
  /** Map of filename inside `resources/` (e.g. `"app.asar"`, `"scrim-server.exe"`) -> lowercase SHA-256 hex. */
  readonly files: Readonly<Record<string, string>>;
}

/** Result of verifying an installed desktop client against its `resources/integrity.json`. */
export interface IntegrityReport {
  /** True only when `integrity.json` parsed cleanly and every listed file matched its SHA-256 digest. */
  readonly ok: boolean;
  /** True when verification actually ran against a packaged desktop install (false in dev/browser). */
  readonly verified: boolean;
  /** Build label recorded in the manifest (empty when unavailable). */
  readonly build: string;
  /** Verified bundle SHA-256 digest (empty when unverified or failed). */
  readonly bundleHash: string;
  /** Filenames listed in the manifest that were missing from disk. */
  readonly missing: readonly string[];
  /** Filenames whose on-disk SHA-256 did not match the manifest. */
  readonly mismatched: readonly string[];
  /** Human-readable failure reason when `ok` is false. */
  readonly reason?: string;
}

/** Compact integrity claim sent in `JoinMessage.integrity` for `sv.pure` servers. */
export interface ClientIntegrityClaim {
  readonly verified: boolean;
  /** 64-char lowercase SHA-256 bundle hash (empty when unverified). */
  readonly hash: string;
}

/** Parse and strictly validate `resources/integrity.json`. Returns null on malformed input. */
export function parseIntegrityManifest(raw: string): IntegrityManifest | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const o = parsed as Record<string, unknown>;
  if (o.version !== 1) return null;
  if (typeof o.build !== "string" || o.build.trim() === "" || o.build.length > 128) return null;
  if (!isSha256Hex(o.bundleHash)) return null;
  if (!o.files || typeof o.files !== "object" || Array.isArray(o.files)) return null;
  const files: Record<string, string> = {};
  const entries = Object.entries(o.files as Record<string, unknown>);
  if (entries.length === 0 || entries.length > 32) return null;
  for (const [name, digest] of entries) {
    if (!FILE_KEY_RE.test(name) || name === "." || name === "..") return null;
    if (!isSha256Hex(digest)) return null;
    files[name] = digest;
  }
  return { version: 1, build: o.build.trim(), bundleHash: o.bundleHash, files };
}

/** Deterministic pretty-printed JSON serialization for `resources/integrity.json`. */
export function serializeIntegrityManifest(m: IntegrityManifest): string {
  const sorted: Record<string, string> = {};
  for (const k of Object.keys(m.files).sort()) sorted[k] = m.files[k]!;
  return `${JSON.stringify({ version: 1, build: m.build, bundleHash: m.bundleHash, files: sorted }, null, 2)}\n`;
}

/** Sanitize an untrusted IPC `IntegrityReport` object (returns null if invalid). */
export function cleanIntegrityReport(raw: unknown): IntegrityReport | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.ok !== "boolean" || typeof o.verified !== "boolean") return null;
  const build = typeof o.build === "string" ? o.build.slice(0, 128) : "";
  const bundleHash = isSha256Hex(o.bundleHash) ? o.bundleHash : "";
  const cleanNames = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && FILE_KEY_RE.test(x)).slice(0, 32) : [];
  const missing = cleanNames(o.missing);
  const mismatched = cleanNames(o.mismatched);
  const reason = typeof o.reason === "string" && o.reason.trim() !== "" ? o.reason.trim().slice(0, 240) : undefined;
  return { ok: o.ok, verified: o.verified, build, bundleHash, missing, mismatched, ...(reason ? { reason } : {}) };
}

/** Sanitize an untrusted `JoinMessage.integrity` claim from a connecting client. */
export function cleanClientIntegrityClaim(raw: unknown): ClientIntegrityClaim | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o.verified !== "boolean") return undefined;
  const hash = isSha256Hex(o.hash) ? o.hash : "";
  return { verified: o.verified && hash !== "", hash };
}
