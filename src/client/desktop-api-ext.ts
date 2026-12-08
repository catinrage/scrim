/**
 * Extended desktop IPC contract types & validators (`src/client/desktop-api.ts`):
 * click-to-update auto-updater state (`desktop/updater.ts`) and local zero-telemetry
 * bug-report export (`desktop/bug-report.ts`). Re-exported from `desktop-api.ts`.
 */

/** Phases of the desktop click-to-update auto-updater (`desktop/updater.ts`). */
export const UPDATE_PHASES = [
  "idle",
  "checking",
  "available",
  "downloading",
  "verifying",
  "extracting",
  "ready",
  "installing",
  "error",
] as const;

export type DesktopUpdatePhase = (typeof UPDATE_PHASES)[number];

/** Live state pushed from the desktop auto-updater to the Main Menu footer. */
export interface DesktopUpdateState {
  readonly phase: DesktopUpdatePhase;
  readonly version?: string;
  readonly url?: string;
  readonly percent?: number;
  readonly message?: string;
  readonly canInstall: boolean;
}

/** Click-to-update desktop auto-updater bridge (`desktop/updater.ts`). */
export interface UpdaterBridge {
  state(): Promise<DesktopUpdateState>;
  download(): Promise<DesktopUpdateState>;
  install(): Promise<boolean>;
  onState(listener: (state: DesktopUpdateState) => void): () => void;
}

const UPDATE_VERSION_RE = /^\d+\.\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?$/;

function cleanUpdateUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512) return undefined;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return undefined;
    if (u.hostname === "github.com" && u.pathname.startsWith("/catinrage/scrim/releases")) return u.toString();
    if (u.hostname === "itch.io" || u.hostname.endsWith(".itch.io")) return u.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

/** Validate and sanitize a `DesktopUpdateState` payload crossing from main to renderer; null if malformed. */
export function cleanDesktopUpdateState(raw: unknown): DesktopUpdateState | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<Record<keyof DesktopUpdateState, unknown>>;
  if (typeof r.phase !== "string" || !(UPDATE_PHASES as readonly string[]).includes(r.phase)) return null;
  if (typeof r.canInstall !== "boolean") return null;
  let version: string | undefined;
  if (r.version !== undefined) {
    if (typeof r.version !== "string" || r.version.length > 64 || !UPDATE_VERSION_RE.test(r.version)) return null;
    version = r.version;
  }
  const url = r.url !== undefined ? cleanUpdateUrl(r.url) : undefined;
  let percent: number | undefined;
  if (r.percent !== undefined) {
    if (typeof r.percent !== "number" || !Number.isFinite(r.percent)) return null;
    percent = Math.max(0, Math.min(100, Math.round(r.percent)));
  }
  let message: string | undefined;
  if (r.message !== undefined) {
    if (typeof r.message !== "string") return null;
    let out = "";
    for (const ch of r.message) out += ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f ? " " : ch;
    const cleaned = out.replace(/\s+/g, " ").trim().slice(0, 300).trim();
    if (cleaned !== "") message = cleaned;
  }
  return {
    phase: r.phase as DesktopUpdatePhase,
    ...(version !== undefined ? { version } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(percent !== undefined ? { percent } : {}),
    ...(message !== undefined ? { message } : {}),
    canInstall: r.canInstall,
  };
}

/** Client-supplied snapshot passed to `DesktopBridge.exportBugReport` (bounded and sanitized on both sides). */
export interface BugReportClientContext {
  readonly settings?: Readonly<Record<string, string | number | boolean>>;
  readonly gpuFacts?: readonly string[];
}

/** Result of exporting a local zero-telemetry bug-report zip archive (`desktop/bug-report.ts`). */
export type BugReportResult =
  | { readonly ok: true; readonly path: string; readonly filename: string; readonly bytes: number }
  | { readonly ok: false; readonly error: string };

/** Validate and bound a `BugReportClientContext` crossing the IPC bridge. */
export function cleanBugReportContext(raw: unknown): BugReportClientContext {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return {};
  const r = raw as Record<string, unknown>;
  const settings: Record<string, string | number | boolean> = {};
  if (r.settings && typeof r.settings === "object" && !Array.isArray(r.settings)) {
    let count = 0;
    for (const [k, v] of Object.entries(r.settings as Record<string, unknown>)) {
      if (count >= 256) break;
      if (k.length === 0 || k.length > 64) continue;
      if (typeof v === "boolean") {
        settings[k] = v;
        count++;
      } else if (typeof v === "number" && Number.isFinite(v)) {
        settings[k] = v;
        count++;
      } else if (typeof v === "string") {
        settings[k] = v.slice(0, 512);
        count++;
      }
    }
  }
  const gpuFacts: string[] = [];
  if (Array.isArray(r.gpuFacts)) {
    for (const item of r.gpuFacts) {
      if (gpuFacts.length >= 8) break;
      if (typeof item === "string" && item.trim() !== "") gpuFacts.push(item.slice(0, 200));
    }
  }
  return {
    ...(Object.keys(settings).length > 0 ? { settings } : {}),
    ...(gpuFacts.length > 0 ? { gpuFacts } : {}),
  };
}

/** Validate and sanitize a `BugReportResult` crossing from main to renderer. */
export function cleanBugReportResult(raw: unknown): BugReportResult {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Could not export bug report." };
  const r = raw as Record<string, unknown>;
  if (
    r.ok === true &&
    typeof r.path === "string" &&
    r.path !== "" &&
    typeof r.filename === "string" &&
    r.filename !== "" &&
    typeof r.bytes === "number" &&
    Number.isFinite(r.bytes) &&
    r.bytes >= 0
  ) {
    return { ok: true, path: r.path.slice(0, 1024), filename: r.filename.slice(0, 128), bytes: Math.floor(r.bytes) };
  }
  if (r.ok === false && typeof r.error === "string" && r.error !== "") {
    return { ok: false, error: r.error.slice(0, 300) };
  }
  return { ok: false, error: "Could not export bug report." };
}
