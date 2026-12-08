/**
 * Local "Export Bug Report" collector & writer (`desktop/bug-report.ts`):
 * writes a zero-telemetry, 100% opt-in ZIP archive to `<userData>/bug-reports/scrim-bug-report-<timestamp>.zip`
 * containing:
 *   - `report.json` (version/build, runtime, GPU config/status, install integrity status, sanitized settings)
 *   - `scrim.log` (sanitized tail of `main.log`, bounded to 128 KB)
 *   - latest `.scrim-replay` file (optional/best-effort if present and <= 2 MB)
 */
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BugReportClientContext, BugReportResult, IntegrityReport } from "../src/client/desktop-api";
import {
  bugReportFilename,
  buildBugReportJson,
  buildBugReportReadme,
  createStoreZip,
  LOG_TAIL_MAX_BYTES,
  prepareLogTail,
  REPLAY_ATTACH_MAX_BYTES,
  type ZipEntry,
} from "./bug-report-core";
import type { GpuFallback, GpuFeatures, GpuPlan } from "./gpu-config";
import { switchText } from "./gpu-config";
import type { ReplayFolder } from "./replays";

/** Folder created inside `<userData>` for exported bug report archives. */
export const BUG_REPORTS_DIR = "bug-reports";
/** Read at most 2x the tail cap from disk so oversized logs never spike memory. */
const LOG_READ_CAP_BYTES = LOG_TAIL_MAX_BYTES * 2;
const NOFOLLOW = constants.O_NOFOLLOW ?? 0;
const READ_FLAGS = constants.O_RDONLY | NOFOLLOW | (constants.O_NONBLOCK ?? 0);
const utf8 = new TextEncoder();

export interface BugReportCollectOptions {
  readonly userDataDir: string;
  readonly logFile: string;
  readonly replays?: ReplayFolder;
  readonly version: string;
  readonly commit: string;
  readonly built: string;
  readonly buildLabel: string;
  readonly packaged: boolean;
  readonly toolsMode: boolean;
  readonly gpuPlan: GpuPlan;
  readonly gpuFallback: GpuFallback | null;
  readonly gpuFeatures: GpuFeatures | null;
  readonly integrity: IntegrityReport | null;
  readonly client: BugReportClientContext;
  readonly now?: Date;
}

/** Safely read the last `maxBytes` of a regular file without following symlinks; returns "" if missing or unreadable. */
function readFileTailUtf8(filePath: string, maxBytes: number): string {
  let fd: number | undefined;
  try {
    if (NOFOLLOW === 0 && lstatSync(filePath).isSymbolicLink()) return "";
    fd = openSync(filePath, READ_FLAGS);
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size <= 0) return "";
    const want = Math.min(stat.size, maxBytes);
    const offset = Math.max(0, stat.size - want);
    const buf = new Uint8Array(want);
    let readTotal = 0;
    while (readTotal < want) {
      const n = readSync(fd, buf, readTotal, want - readTotal, offset + readTotal);
      if (n <= 0) break;
      readTotal += n;
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(buf.subarray(0, readTotal));
  } catch {
    return "";
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        // Already closed.
      }
    }
  }
}

/** Pick the newest replay file within `REPLAY_ATTACH_MAX_BYTES` (best-effort, never throws). */
function pickLatestReplay(replays: ReplayFolder | undefined): { readonly name: string; readonly bytes: Uint8Array } | { readonly skippedReason: string } {
  if (!replays) return { skippedReason: "replays folder unavailable" };
  try {
    const list = replays.list();
    if (list.length === 0) return { skippedReason: "no replays found" };
    const latest = list[0]!;
    if (latest.size > REPLAY_ATTACH_MAX_BYTES) {
      return { skippedReason: `latest replay "${latest.name}" exceeds 2 MB cap (${(latest.size / 1048576).toFixed(2)} MB)` };
    }
    const bytes = replays.read(latest.name);
    if (!bytes || bytes.length === 0) return { skippedReason: `could not read latest replay "${latest.name}"` };
    if (bytes.length > REPLAY_ATTACH_MAX_BYTES) {
      return { skippedReason: `latest replay "${latest.name}" exceeds 2 MB cap` };
    }
    return { name: latest.name, bytes };
  } catch {
    return { skippedReason: "failed to inspect replays folder" };
  }
}

/** Collect diagnostics, write `<userData>/bug-reports/scrim-bug-report-<timestamp>.zip`, and return the file path. */
export function exportLocalBugReport(opts: BugReportCollectOptions): BugReportResult {
  try {
    const now = opts.now ?? new Date();
    const rawLog = readFileTailUtf8(opts.logFile, LOG_READ_CAP_BYTES);
    const logTail = prepareLogTail(rawLog, LOG_TAIL_MAX_BYTES);
    const logBytes = utf8.encode(logTail.text);
    const replayPick = pickLatestReplay(opts.replays);

    const reportObj = buildBugReportJson({
      generatedAt: now.toISOString(),
      version: opts.version,
      commit: opts.commit,
      built: opts.built,
      buildLabel: opts.buildLabel,
      packaged: opts.packaged,
      toolsMode: opts.toolsMode,
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron ?? "",
      chrome: process.versions.chrome ?? "",
      node: process.versions.node ?? "",
      gpuPlan: {
        backend: opts.gpuPlan.backend,
        own: opts.gpuPlan.own,
        why: opts.gpuPlan.why,
        switches: switchText(opts.gpuPlan.switches),
      },
      gpuFallback: opts.gpuFallback,
      gpuFeatures: opts.gpuFeatures,
      integrity: opts.integrity,
      client: opts.client,
      attachments: {
        logBytes: logBytes.length,
        logTruncated: logTail.truncated,
        replayIncluded: "name" in replayPick ? replayPick.name : null,
        ...("skippedReason" in replayPick ? { replaySkippedReason: replayPick.skippedReason } : {}),
      },
    });

    const baseName = bugReportFilename(now);
    const reportBytes = utf8.encode(`${JSON.stringify(reportObj, null, 2)}\n`);
    const readmeBytes = utf8.encode(
      buildBugReportReadme({
        platform: process.platform,
        version: opts.buildLabel || opts.version,
        filename: baseName,
        ...(opts.client.gpuFacts ? { gpuFacts: opts.client.gpuFacts } : {}),
      }),
    );
    const entries: ZipEntry[] = [
      { name: "README.txt", data: readmeBytes, mtime: now },
      { name: "report.json", data: reportBytes, mtime: now },
      { name: "scrim.log", data: logBytes, mtime: now },
    ];
    if ("name" in replayPick) {
      entries.push({ name: replayPick.name, data: replayPick.bytes, mtime: now });
    }

    const zipBytes = createStoreZip(entries, now);
    const outDir = join(opts.userDataDir, BUG_REPORTS_DIR);
    mkdirSync(outDir, { recursive: true });

    let filename = baseName;
    let outPath = join(outDir, filename);
    let written = false;
    for (let suffix = 0; suffix < 100; suffix++) {
      filename = suffix === 0 ? baseName : baseName.replace(/\.zip$/, `-${suffix}.zip`);
      outPath = join(outDir, filename);
      try {
        writeFileSync(outPath, zipBytes, { flag: "wx" });
        written = true;
        break;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "EEXIST") throw err;
      }
    }
    if (!written) return { ok: false, error: "Could not allocate a unique bug report filename." };
    return { ok: true, path: outPath, filename, bytes: zipBytes.length };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
