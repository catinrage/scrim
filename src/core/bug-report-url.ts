/**
 * Prefilled GitHub Bug Report Issue Form URL builder (`.github/ISSUE_TEMPLATE/bug_report.yml`).
 * Pure module shared by the desktop zip collector (`desktop/bug-report.ts`) and the Settings UI
 * (`src/ui/settings/screen.ts`). Never embeds local filesystem paths or credentials.
 */

export const BUG_REPORT_ISSUES_BASE = "https://github.com/catinrage/scrim/issues/new";
export const BUG_REPORT_TEMPLATE = "bug_report.yml";
export const BUG_REPORT_ISSUES_URL = `${BUG_REPORT_ISSUES_BASE}?template=${BUG_REPORT_TEMPLATE}`;

/** Exact dropdown option labels defined in `.github/ISSUE_TEMPLATE/bug_report.yml`. */
export const ISSUE_PLATFORM = {
  windowsDesktop: "Windows Desktop App (Electron / Vulkan)",
  linuxDesktop: "Linux Desktop App (Electron)",
  browser: "Browser (WebGL2)",
} as const;

export interface BugReportIssueUrlOptions {
  /** Exact `platform` dropdown option (use `issuePlatformFor(...)`). */
  readonly platform: string;
  /** Build version/commit string (e.g. `0.4.1.2 (abcd1234, 2026-12-08)`). */
  readonly version: string;
  /** Exported `.zip` basename (never a full local directory path). */
  readonly filename?: string;
  /** Short hardware/GPU summary lines (e.g. renderer + resolution). */
  readonly gpuFacts?: readonly string[];
}

/** Map desktop/OS/UA info onto the exact dropdown value in `.github/ISSUE_TEMPLATE/bug_report.yml`. */
export function issuePlatformFor(opts: { readonly desktop: boolean; readonly platform?: string; readonly userAgent?: string }): string {
  if (!opts.desktop) return ISSUE_PLATFORM.browser;
  const plat = (opts.platform ?? "").toLowerCase();
  if (plat === "win32") return ISSUE_PLATFORM.windowsDesktop;
  if (plat === "linux") return ISSUE_PLATFORM.linuxDesktop;
  const ua = opts.userAgent ?? "";
  if (/windows/i.test(ua)) return ISSUE_PLATFORM.windowsDesktop;
  if (/linux/i.test(ua)) return ISSUE_PLATFORM.linuxDesktop;
  return ISSUE_PLATFORM.windowsDesktop;
}

/** Build a GitHub Issue Form URL prefilling `template=bug_report.yml`, `platform`, `version`, and `attachments`. */
export function buildBugReportIssueUrl(opts: BugReportIssueUrlOptions): string {
  const params = new URLSearchParams();
  params.set("template", BUG_REPORT_TEMPLATE);
  if (opts.platform.trim() !== "") params.set("platform", opts.platform.trim());
  if (opts.version.trim() !== "") params.set("version", opts.version.trim().slice(0, 120));

  const lines: string[] = [];
  if (opts.filename && opts.filename.trim() !== "") {
    lines.push(`Diagnostic archive: ${opts.filename.trim().slice(0, 128)} (attach the exported .zip file here)`);
  }
  if (opts.gpuFacts && opts.gpuFacts.length > 0) {
    const cleanFacts = opts.gpuFacts.map((s) => s.trim()).filter((s) => s !== "").slice(0, 4);
    if (cleanFacts.length > 0) lines.push(`Environment: ${cleanFacts.join(" | ").slice(0, 260)}`);
  }
  if (lines.length > 0) params.set("attachments", lines.join("\n"));

  return `${BUG_REPORT_ISSUES_BASE}?${params.toString()}`;
}
