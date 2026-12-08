/**
 * Renderer-side helper collecting the active settings snapshot and GPU summary for the desktop
 * local "Export bug report" action (`src/client/desktop-bridge.ts`, `desktop/bug-report.ts`).
 */
import type { SettingsHost } from "../../client/config/host";
import { canExportBugReport, exportBugReport, type BugReportClientContext, type BugReportResult } from "../../client/desktop-bridge";

/** Collect the current active settings and GPU summary facts for local diagnostics. */
export function bugReportClientContext(profile: SettingsHost, facts?: () => readonly string[]): BugReportClientContext {
  const settings: Record<string, string | number | boolean> = {};
  for (const def of profile.list()) {
    const val = profile.get(def.id);
    if (typeof val === "string" || typeof val === "number" || typeof val === "boolean") settings[def.id] = val;
  }
  const gpuFacts = facts ? [...facts()] : [];
  return {
    settings,
    ...(gpuFacts.length > 0 ? { gpuFacts } : {}),
  };
}

/** Build the `SettingsScreenOptions.exportBugReport` callback when running inside a desktop build that supports it. */
export function bugReportExporter(profile: SettingsHost, facts?: () => readonly string[]): (() => Promise<BugReportResult>) | undefined {
  if (!canExportBugReport()) return undefined;
  return () => exportBugReport(bugReportClientContext(profile, facts));
}
