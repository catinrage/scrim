/**
 * Pure local bug-report assembly, secret redaction, and uncompressed ZIP (Store, method 0) encoding (`desktop/bug-report.ts`).
 *
 * Zero telemetry, zero Electron imports, zero external dependencies: everything here is deterministic and unit-tested.
 */
import type { BugReportClientContext, IntegrityReport } from "../src/client/desktop-api";
import { BUG_REPORT_ISSUES_URL, buildBugReportIssueUrl, issuePlatformFor } from "../src/core/bug-report-url";
import type { GpuFallback, GpuFeatures, GpuPlan } from "./gpu-config";

export { BUG_REPORT_ISSUES_URL, buildBugReportIssueUrl, issuePlatformFor };

/** Maximum sanitized bytes of `main.log` included in a bug report (128 KB). */
export const LOG_TAIL_MAX_BYTES = 128 * 1024;
/** Maximum size of the latest `.scrim-replay` file attached automatically (2 MB). */
export const REPLAY_ATTACH_MAX_BYTES = 2 * 1024 * 1024;

/** Build plain-text instructions bundled as `README.txt` inside every exported bug-report zip. */
export function buildBugReportReadme(opts: {
  readonly platform?: string;
  readonly version?: string;
  readonly filename?: string;
  readonly gpuFacts?: readonly string[];
} = {}): string {
  const issueUrl = opts.version
    ? buildBugReportIssueUrl({
        platform: issuePlatformFor({ desktop: true, ...(opts.platform ? { platform: opts.platform } : {}) }),
        version: opts.version,
        ...(opts.filename ? { filename: opts.filename } : {}),
        ...(opts.gpuFacts ? { gpuFacts: opts.gpuFacts } : {}),
      })
    : BUG_REPORT_ISSUES_URL;
  return [
    "Scrim Diagnostic Bug Report",
    "===========================",
    "",
    "To report a bug, open this prefilled GitHub issue form and attach this .zip file:",
    `  ${issueUrl}`,
    "",
    "Please include:",
    "  1. What happened and what you expected to happen",
    "  2. Steps to reproduce (mode, map, solo or multiplayer)",
    "  3. This .zip archive (contains report.json, sanitized scrim.log, and latest replay if <= 2 MB)",
    "",
  ].join("\n");
}
/** Maximum total entries allowed in one archive. */
const MAX_ZIP_ENTRIES = 16;

const REDACTED = "[REDACTED]";
const utf8 = new TextEncoder();

/** Secret-bearing keys that must always be redacted inside structured JSON objects. */
const SENSITIVE_KEY_RE = /(?:^|[._-])(?:token|admin[_-]?token|password|passwd|pass|rcon(?:[_-]?password)?|secret|auth(?:orization)?|api[_-]?key|credential|cookie|private[_-]?key|session[_-]?key|reconnect[_-]?token)(?:$|[._-])/i;

/**
 * Redact tokens, passwords, RCON credentials, query secrets, authorization headers, and sensitive env assignments
 * from arbitrary log or command strings.
 */
export function sanitizeText(input: string): string {
  let text = input;
  // Query string secrets: ?token=..., &password=..., &admin_token=..., &rcon=..., &auth=..., &secret=..., &key=...
  text = text.replace(
    /([?&](?:admin[_-]?token|rcon(?:[_-]?password)?|reconnect(?:[_-]?token)?|token|password|passwd|pass|secret|auth|api[_-]?key|key|session)=)([^&\s"'<>]+)/gi,
    `$1${REDACTED}`,
  );
  // CLI flags: --admin-token=..., --admin-token ..., --password=..., --password ..., --rcon-password=...
  text = text.replace(
    /(--(?:admin-token|password|rcon-password|secret|auth-token)(?:=|\s+))([^\s"'`]+)/gi,
    `$1${REDACTED}`,
  );
  // Console / server.cfg commands: rcon_password <val>, sv.password <val>, sv_password <val>, sv.admin_token <val>
  text = text.replace(
    /\b((?:rcon_password|rcon\.password|sv[._]password|sv[._]admin_token|admin_token)\s+)(?:"[^"]*"|'[^']*'|[^\s;]+)/gi,
    `$1${REDACTED}`,
  );
  // Authorization headers: Authorization: Bearer <tok> / Basic <tok>
  text = text.replace(/\b(Authorization\s*:\s*(?:Bearer|Basic|Token)\s+)([^\s"',;]+)/gi, `$1${REDACTED}`);
  // Environment variable assignments: SCRIM_ADMIN_TOKEN=..., *_SECRET=..., *_TOKEN=..., *_PASSWORD=...
  text = text.replace(
    /\b([A-Z][A-Z0-9_]*(?:TOKEN|PASSWORD|PASSWD|SECRET|API_KEY|AUTH_KEY|PRIVATE_KEY)\s*=\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/g,
    `$1${REDACTED}`,
  );
  // JSON-like key/value pairs inside logs: "token":"...", "password": "...", "adminToken": "..."
  text = text.replace(
    /("(?:admin[_-]?token|adminToken|rcon(?:Password|_password)?|password|passwd|secret|authToken|auth_token|token|apiKey|api_key|reconnectToken|reconnect_token)"\s*:\s*)"([^"\\]*(?:\\.[^"\\]*)*)"/gi,
    `$1"${REDACTED}"`,
  );
  return text;
}

/** Recursively sanitize a plain JSON-compatible value, redacting sensitive keys and secrets embedded in string values. */
export function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return "[TRUNCATED]";
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string") return sanitizeText(value);
  if (Array.isArray(value)) return value.slice(0, 128).map((v) => sanitizeValue(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_RE.test(key)) out[key] = REDACTED;
      else out[key] = sanitizeValue(v, depth + 1);
    }
    return out;
  }
  return String(value);
}

/** Sanitize a settings snapshot map so passwords/tokens in console binds or keys can never leak. */
export function sanitizeSettings(settings: Readonly<Record<string, string | number | boolean>> | undefined): Record<string, string | number | boolean> {
  if (!settings) return {};
  const out: Record<string, string | number | boolean> = {};
  for (const [key, val] of Object.entries(settings)) {
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = REDACTED;
    } else if (typeof val === "string") {
      out[key] = sanitizeText(val);
    } else if (typeof val === "number") {
      if (Number.isFinite(val)) out[key] = val;
    } else if (typeof val === "boolean") {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Bound a log string to its last `maxBytes` UTF-8 bytes (snapping to the next newline when truncated)
 * and redact any credentials or tokens before packaging.
 */
export function prepareLogTail(rawLog: string, maxBytes = LOG_TAIL_MAX_BYTES): { readonly text: string; readonly truncated: boolean } {
  const sanitized = sanitizeText(rawLog);
  const rawBytes = utf8.encode(sanitized);
  if (rawBytes.length <= maxBytes) return { text: sanitized, truncated: false };
  const notice = `[... truncated to last ${Math.round(maxBytes / 1024)} KB ...]\n`;
  const noticeBytes = utf8.encode(notice).length;
  const budget = Math.max(0, maxBytes - noticeBytes);
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let slice = decoder.decode(rawBytes.subarray(rawBytes.length - budget));
  // Drop a potentially split first UTF-8 character / partial line when there is a newline soon after.
  const nl = slice.indexOf("\n");
  if (nl >= 0 && nl < slice.length - 1) slice = slice.slice(nl + 1);
  return { text: `${notice}${slice}`, truncated: true };
}

/** Format a filesystem-safe UTC timestamp for `scrim-bug-report-<timestamp>.zip`. */
export function bugReportFilename(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, "0");
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}-${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`;
  return `scrim-bug-report-${stamp}.zip`;
}

export interface BugReportMetadataInput {
  readonly generatedAt: string;
  readonly version: string;
  readonly commit: string;
  readonly built: string;
  readonly buildLabel: string;
  readonly packaged: boolean;
  readonly toolsMode: boolean;
  readonly platform: string;
  readonly arch: string;
  readonly electron: string;
  readonly chrome: string;
  readonly node: string;
  readonly gpuPlan: Pick<GpuPlan, "backend" | "own" | "why"> & { readonly switches: string };
  readonly gpuFallback: GpuFallback | null;
  readonly gpuFeatures: GpuFeatures | null;
  readonly integrity: IntegrityReport | null;
  readonly client: BugReportClientContext;
  readonly attachments: {
    readonly logBytes: number;
    readonly logTruncated: boolean;
    readonly replayIncluded: string | null;
    readonly replaySkippedReason?: string;
  };
}

/** Build the sanitized `report.json` object placed inside the bug-report archive. */
export function buildBugReportJson(input: BugReportMetadataInput): Record<string, unknown> {
  return {
    schema: 1,
    generatedAt: input.generatedAt,
    telemetry: "none (100% local opt-in export)",
    app: {
      version: input.version,
      commit: input.commit,
      built: input.built,
      build: input.buildLabel,
      packaged: input.packaged,
      toolsMode: input.toolsMode,
    },
    runtime: {
      platform: input.platform,
      arch: input.arch,
      electron: input.electron,
      chrome: input.chrome,
      node: input.node,
    },
    gpu: {
      plan: {
        backend: input.gpuPlan.backend,
        own: input.gpuPlan.own,
        why: sanitizeText(input.gpuPlan.why),
        switches: sanitizeText(input.gpuPlan.switches),
      },
      fallback: input.gpuFallback ? { build: input.gpuFallback.build, trouble: sanitizeText(input.gpuFallback.trouble) } : null,
      features: input.gpuFeatures ? sanitizeValue(input.gpuFeatures) : null,
      renderer: input.client.gpuFacts ? input.client.gpuFacts.map(sanitizeText) : [],
    },
    integrity: input.integrity
      ? {
          ok: input.integrity.ok,
          verified: input.integrity.verified,
          build: input.integrity.build,
          bundleHash: input.integrity.bundleHash,
          missing: [...input.integrity.missing],
          mismatched: [...input.integrity.mismatched],
          ...(input.integrity.reason ? { reason: sanitizeText(input.integrity.reason) } : {}),
        }
      : null,
    settings: sanitizeSettings(input.client.settings),
    attachments: input.attachments,
  };
}

// ---------------------------------------------------------------------------
// Standard uncompressed ZIP (Store, method 0) writer — zero dependencies
// ---------------------------------------------------------------------------

export interface ZipEntry {
  readonly name: string;
  readonly data: Uint8Array;
  readonly mtime?: Date;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

/** Standard IEEE 802.3 CRC-32 checksum used by ZIP headers. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { readonly time: number; readonly day: number } {
  const year = Math.min(2107, Math.max(1980, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const mins = date.getUTCMinutes();
  const secs = Math.floor(date.getUTCSeconds() / 2);
  return {
    time: ((hours & 0x1f) << 11) | ((mins & 0x3f) << 5) | (secs & 0x1f),
    day: (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f),
  };
}

function cleanZipPath(raw: string): string {
  const norm = raw.replaceAll("\\", "/").replace(/^\/+/, "");
  if (norm === "" || norm.includes("\0") || norm.split("/").some((s) => s === "" || s === "." || s === "..")) {
    throw new Error(`Invalid ZIP entry path: "${raw}"`);
  }
  return norm;
}

/**
 * Create a standards-compliant uncompressed ZIP archive (Store method 0, UTF-8 filenames, CRC-32).
 * Extractable by Windows Explorer, macOS Archive Utility, `unzip`, Python `zipfile`, and every standard tool.
 */
export function createStoreZip(entries: readonly ZipEntry[], defaultDate: Date = new Date()): Uint8Array {
  if (entries.length > MAX_ZIP_ENTRIES) throw new Error(`Too many ZIP entries (${entries.length} > ${MAX_ZIP_ENTRIES})`);
  const prepared = entries.map((entry) => {
    const name = cleanZipPath(entry.name);
    const nameBytes = utf8.encode(name);
    const dos = dosDateTime(entry.mtime ?? defaultDate);
    return { nameBytes, data: entry.data, crc: crc32(entry.data), dos };
  });

  let localSize = 0;
  let centralSize = 0;
  for (const e of prepared) {
    localSize += 30 + e.nameBytes.length + e.data.length;
    centralSize += 46 + e.nameBytes.length;
  }
  const totalSize = localSize + centralSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);

  let pos = 0;
  const offsets: number[] = [];
  for (const e of prepared) {
    offsets.push(pos);
    view.setUint32(pos, 0x04034b50, true); // Local file header signature
    view.setUint16(pos + 4, 20, true); // Version needed (2.0)
    view.setUint16(pos + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(pos + 8, 0, true); // Compression method 0 (Store)
    view.setUint16(pos + 10, e.dos.time, true);
    view.setUint16(pos + 12, e.dos.day, true);
    view.setUint32(pos + 14, e.crc, true);
    view.setUint32(pos + 18, e.data.length, true);
    view.setUint32(pos + 22, e.data.length, true);
    view.setUint16(pos + 26, e.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true);
    pos += 30;
    out.set(e.nameBytes, pos);
    pos += e.nameBytes.length;
    out.set(e.data, pos);
    pos += e.data.length;
  }

  const centralOffset = pos;
  for (let i = 0; i < prepared.length; i++) {
    const e = prepared[i]!;
    view.setUint32(pos, 0x02014b50, true); // Central directory file header signature
    view.setUint16(pos + 4, 20, true); // Version made by
    view.setUint16(pos + 6, 20, true); // Version needed
    view.setUint16(pos + 8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(pos + 10, 0, true); // Compression method 0 (Store)
    view.setUint16(pos + 12, e.dos.time, true);
    view.setUint16(pos + 14, e.dos.day, true);
    view.setUint32(pos + 16, e.crc, true);
    view.setUint32(pos + 20, e.data.length, true);
    view.setUint32(pos + 24, e.data.length, true);
    view.setUint16(pos + 28, e.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true); // Extra length
    view.setUint16(pos + 32, 0, true); // Comment length
    view.setUint16(pos + 34, 0, true); // Disk number start
    view.setUint16(pos + 36, 0, true); // Internal file attributes
    view.setUint32(pos + 38, 0, true); // External file attributes
    view.setUint32(pos + 42, offsets[i]!, true); // Relative offset of local header
    pos += 46;
    out.set(e.nameBytes, pos);
    pos += e.nameBytes.length;
  }

  // End of central directory record (EOCD)
  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, prepared.length, true);
  view.setUint16(pos + 10, prepared.length, true);
  view.setUint32(pos + 12, centralSize, true);
  view.setUint32(pos + 16, centralOffset, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}
