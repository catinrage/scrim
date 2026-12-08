/**
 * Desktop click-to-update auto-updater orchestrator (`desktop/main.ts`, `desktop/bridge.ts`).
 *
 * Never auto-downloads on startup: downloads only start when the player clicks the footer update button
 * (`download()`). Verifies GitHub HTTPS host allowlist on every request & redirect hop, enforces a 600 MB cap,
 * verifies SHA-256 against `SHA256SUMS.txt`, extracts safely (blocking path traversal & symlink escapes),
 * runs `verifyInstallIntegrity` on the staged app before marking `"ready"`, and swaps/relaunches via a
 * detached OS script with automatic rollback (`install()`).
 */
import { execFile, spawn } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { dirname, join, sep } from "node:path";
import type { DesktopUpdateState } from "../src/client/desktop-api";
import { isNewerVersion, parseReleasePayload, UPDATE_RELEASE_URL, type UpdateNotice } from "../src/client/update-check";
import type { IntegrityReport } from "../src/core/integrity";
import { sha256File, verifyInstallIntegrity } from "./integrity";
import type { Log } from "./log";
import {
  canSelfUpdate,
  generateSwapScript,
  generateWinLauncherVbs,
  isAllowedDownloadUrl,
  lookupSha256Sum,
  parseReleaseUpdate,
  platformArchiveRootName,
  platformExeName,
  UPDATE_MAX_BYTES,
  type SelfUpdateFs,
} from "./updater-core";

const MAX_REDIRECTS = 5;
const CHECKSUMS_MAX_BYTES = 1024 * 1024;
const META_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
const DEFAULT_PROGRESS_THROTTLE_MS = 100;
const UPDATES_DIR_NAME = "updates";
const USER_AGENT = "Scrim-Desktop-Updater";
const DOTDOT_RE = /(?:^|[\\/])\.\.(?:$|[\\/])/;

interface StagedUpdate {
  readonly version: string;
  readonly url: string;
  readonly workDir: string;
  readonly stagedRoot: string;
}

export interface SpawnDetachedOptions {
  readonly command: string;
  readonly args: readonly string[];
  readonly scriptPath: string;
  readonly cwd?: string;
}

export interface DesktopUpdaterOptions {
  readonly currentVersion: string;
  readonly isPackaged: boolean;
  readonly dev: boolean;
  readonly debugApi: boolean;
  readonly platform: string;
  readonly arch: string;
  readonly installDir: string;
  readonly userDataDir: string;
  readonly pid: number;
  readonly onQuit: () => void;
  readonly log: Log;
  readonly endpoint?: string;
  readonly fetchFn?: typeof fetch;
  readonly fs?: SelfUpdateFs;
  readonly extractArchive?: (archivePath: string, destDir: string, platform: string) => Promise<void>;
  readonly verifyIntegrity?: (stagedRoot: string) => Promise<IntegrityReport>;
  readonly spawnDetached?: (req: SpawnDetachedOptions) => void;
  readonly now?: () => number;
  readonly progressThrottleMs?: number;
}

function runExecFile(cmd: string, args: readonly string[], env?: NodeJS.ProcessEnv): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolveExec, rejectExec) => {
    execFile(cmd, [...args], { maxBuffer: 16 * 1024 * 1024, ...(env ? { env } : {}) }, (err, stdout, stderr) => {
      if (err) rejectExec(err);
      else resolveExec({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

function safeEqualHex(actual: string, expected: string): boolean {
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(actual, "utf8"), Buffer.from(expected, "utf8"));
}

/** Perform a GET request validating initial URL and every redirect hop against `ALLOWED_DOWNLOAD_HOSTS`. */
async function safeHttpsGet(
  fetchFn: typeof fetch,
  initialUrl: string,
  accept: string,
  timeoutMs: number,
): Promise<Response> {
  let currentUrl = initialUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      if (!isAllowedDownloadUrl(currentUrl)) {
        throw new Error("Blocked update request to untrusted host.");
      }
      const res = await fetchFn(currentUrl, {
        method: "GET",
        headers: { accept, "user-agent": USER_AGENT },
        redirect: "manual",
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new Error(`Redirect (${res.status}) missing Location header.`);
        let nextUrl: string;
        try {
          nextUrl = new URL(loc, currentUrl).toString();
        } catch {
          throw new Error("Malformed redirect Location URL.");
        }
        if (!isAllowedDownloadUrl(nextUrl)) {
          throw new Error("Blocked update redirect to untrusted host.");
        }
        currentUrl = nextUrl;
        continue;
      }
      return res;
    }
    throw new Error("Too many redirects while downloading update.");
  } finally {
    clearTimeout(timer);
  }
}

/** Verify no extracted path or symlink escapes `destDir` and no special device/FIFO entries exist. */
export async function assertSafeExtractedTree(destDir: string): Promise<void> {
  const realRoot = await realpath(destDir);
  const rootPrefix = realRoot.endsWith(sep) ? realRoot : `${realRoot}${sep}`;

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.name || entry.name.includes("/") || entry.name.includes("\\") || entry.name.includes("\0") || entry.name === "..") {
        throw new Error("Extracted archive contains invalid filename.");
      }
      const full = join(dir, entry.name);
      const st = await lstat(full);
      if (st.isSymbolicLink()) {
        let target: string;
        try {
          target = await realpath(full);
        } catch {
          throw new Error(`Extracted archive contains broken symlink: ${entry.name}`);
        }
        if (target !== realRoot && !target.startsWith(rootPrefix)) {
          throw new Error(`Extracted archive symlink escapes staging directory: ${entry.name}`);
        }
      } else if (st.isDirectory()) {
        await walk(full);
      } else if (!st.isFile()) {
        throw new Error(`Extracted archive contains unsupported file type: ${entry.name}`);
      }
    }
  }

  await walk(realRoot);
}

/** Validate `tar` archive entries before extraction to defeat absolute paths, `..`, hardlinks, and escaping symlinks. */
async function verifyTarEntriesBeforeExtract(archivePath: string): Promise<void> {
  const listed = await runExecFile("tar", ["-tzf", archivePath]);
  const names = listed.stdout.split(/\r?\n/).filter((l) => l.length > 0);
  if (names.length === 0) throw new Error("Update archive is empty.");
  for (const name of names) {
    if (name.startsWith("/") || name.startsWith("\\") || name.includes("\0") || DOTDOT_RE.test(name)) {
      throw new Error(`Unsafe archive entry path: ${name}`);
    }
  }

  const verbose = await runExecFile("tar", ["-tvzf", archivePath]);
  for (const line of verbose.stdout.split(/\r?\n/)) {
    if (line.length === 0) continue;
    const kind = line[0];
    if (kind === "h" || kind === "c" || kind === "b" || kind === "p") {
      throw new Error("Update archive contains forbidden link or device entry.");
    }
    if (kind === "l") {
      const arrow = line.indexOf(" -> ");
      const target = arrow >= 0 ? line.slice(arrow + 4).trim() : "";
      if (target === "" || target.startsWith("/") || target.startsWith("\\") || DOTDOT_RE.test(target)) {
        throw new Error("Update archive contains unsafe symlink target.");
      }
    }
  }
}

async function defaultExtractArchive(archivePath: string, destDir: string, platform: string): Promise<void> {
  mkdirSync(destDir, { recursive: true });
  if (platform === "win32") {
    await runExecFile(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Expand-Archive -LiteralPath $env:SCRIM_UPDATE_ARCHIVE -DestinationPath $env:SCRIM_UPDATE_DEST -Force",
      ],
      {
        ...process.env,
        SCRIM_UPDATE_ARCHIVE: archivePath,
        SCRIM_UPDATE_DEST: destDir,
      },
    );
  } else if (platform === "linux") {
    await verifyTarEntriesBeforeExtract(archivePath);
    await runExecFile("tar", ["-xzf", archivePath, "-C", destDir]);
  } else {
    throw new Error(`Unsupported platform for update extraction: ${platform}`);
  }
  await assertSafeExtractedTree(destDir);
}

function defaultSpawnDetached(req: SpawnDetachedOptions): void {
  const child = spawn(req.command, [...req.args], {
    ...(req.cwd ? { cwd: req.cwd } : {}),
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
}

export class DesktopUpdater {
  private current: DesktopUpdateState;
  private staged: StagedUpdate | null = null;
  private activeDownload: Promise<DesktopUpdateState> | null = null;
  private readonly listeners = new Set<(state: DesktopUpdateState) => void>();
  private readonly updatesDir: string;

  constructor(private readonly opts: DesktopUpdaterOptions) {
    this.updatesDir = join(opts.userDataDir, UPDATES_DIR_NAME);
    const eligible = this.checkEligibility();
    this.current = { phase: "idle", canInstall: eligible.ok };
  }

  /** Current snapshot of the updater state. */
  state(): DesktopUpdateState {
    return this.current;
  }

  /** Subscribe to live updater state transitions; returns an unsubscribe callback. */
  subscribe(listener: (state: DesktopUpdateState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Remove any stale temporary files left in `<userData>/updates/` from earlier runs. */
  cleanupStaleUpdates(): void {
    try {
      if (existsSync(this.updatesDir)) {
        rmSync(this.updatesDir, { recursive: true, force: true });
      }
    } catch (err) {
      this.opts.log(`updater: stale cleanup skipped (${err instanceof Error ? err.message : String(err)})`);
    }
  }

  /**
   * User-triggered click-to-update flow: fetches `/releases/latest`, streams the platform archive,
   * verifies SHA-256 against `SHA256SUMS.txt`, extracts safely, and runs `verifyInstallIntegrity`
   * before entering `phase: "ready"`.
   */
  download(notice?: UpdateNotice): Promise<DesktopUpdateState> {
    if (this.activeDownload) return this.activeDownload;
    if (this.current.phase === "ready" || this.current.phase === "installing") {
      return Promise.resolve(this.current);
    }
    this.activeDownload = this.runDownload(notice).finally(() => {
      this.activeDownload = null;
    });
    return this.activeDownload;
  }

  /**
   * Spawn the detached swap-and-relaunch script and quit the running app.
   * Only allowed when `phase === "ready"` and installation is eligible.
   */
  async install(): Promise<boolean> {
    if (this.current.phase !== "ready" || !this.staged) return false;
    const eligible = this.checkEligibility();
    if (!eligible.ok) {
      this.emit({
        phase: "error",
        version: this.staged.version,
        url: this.staged.url,
        message: eligible.reason,
        canInstall: false,
      });
      return false;
    }
    const platform = this.opts.platform;
    if (platform !== "win32" && platform !== "linux") return false;

    const { version, url, workDir, stagedRoot } = this.staged;
    const scriptName = platform === "win32" ? "apply-update.ps1" : "apply-update.sh";
    const scriptPath = join(this.updatesDir, scriptName);
    const logPath = join(this.opts.userDataDir, "updater.log");
    // Spawn outside `installDir` and `workDir` so Windows never holds a CWD lock on the folder being moved.
    const spawnCwd = dirname(this.opts.installDir);
    try {
      mkdirSync(this.updatesDir, { recursive: true });
      const generated = generateSwapScript({
        platform,
        pid: this.opts.pid,
        installDir: this.opts.installDir,
        stagedDir: stagedRoot,
        workDir,
        scriptPath,
        logPath,
      });
      writeFileSync(scriptPath, generated.content, "utf8");
      if (platform === "linux") chmodSync(scriptPath, 0o700);

      const spawner = this.opts.spawnDetached ?? defaultSpawnDetached;
      // On Windows, spawning `powershell.exe` directly with `detached: true` passes DETACHED_PROCESS
      // (causing PowerShell 5.1 to exit 0 without running `-File`), while wrapping with `cmd.exe` pops
      // a visible Windows Terminal tab that stays attached to the relaunched app. Launching via
      // `wscript.exe` (GUI subsystem) runs PowerShell completely hidden (`SW_HIDE`) with zero console.
      let command = "/bin/sh";
      let args: readonly string[] = [scriptPath];
      if (platform === "win32") {
        const launcher = generateWinLauncherVbs(scriptPath);
        const vbsPath = join(this.updatesDir, launcher.filename);
        writeFileSync(vbsPath, launcher.content, "utf8");
        command = "wscript.exe";
        args = ["//B", "//NoLogo", vbsPath];
      }
      spawner({ command, args, scriptPath, cwd: spawnCwd });

      this.opts.log(`updater: installing v${version} via detached swap script (log: ${logPath})`);
      this.emit({ phase: "installing", version, url, canInstall: true });
      this.opts.onQuit();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.opts.log(`updater: install failed (${msg})`);
      this.emit({ phase: "error", version, url, message: `Could not launch updater: ${msg}`, canInstall: eligible.ok });
      return false;
    }
  }

  private checkEligibility() {
    return canSelfUpdate({
      isPackaged: this.opts.isPackaged,
      dev: this.opts.dev,
      debugApi: this.opts.debugApi,
      platform: this.opts.platform,
      arch: this.opts.arch,
      installDir: this.opts.installDir,
      ...(this.opts.fs ? { fs: this.opts.fs } : {}),
    });
  }

  private emit(next: DesktopUpdateState): void {
    this.current = next;
    for (const listener of [...this.listeners]) listener(next);
  }

  private async runDownload(notice?: UpdateNotice): Promise<DesktopUpdateState> {
    const eligible = this.checkEligibility();
    if (!eligible.ok) {
      this.emit({
        phase: "error",
        ...(notice ? { version: notice.version, url: notice.url } : {}),
        message: eligible.reason,
        canInstall: false,
      });
      return this.current;
    }

    const fetchFn = this.opts.fetchFn ?? fetch;
    const endpoint = this.opts.endpoint ?? UPDATE_RELEASE_URL;
    let version = notice?.version;
    let releaseUrl = notice?.url;
    let workDir: string | null = null;

    this.staged = null;
    this.emit({ phase: "checking", ...(version ? { version } : {}), ...(releaseUrl ? { url: releaseUrl } : {}), canInstall: true });

    try {
      const metaRes = await safeHttpsGet(fetchFn, endpoint, "application/vnd.github+json", META_TIMEOUT_MS);
      if (!metaRes.ok) throw new Error(`Release lookup failed (HTTP ${metaRes.status}).`);
      const payload = (await metaRes.json()) as unknown;

      const parsedNotice = parseReleasePayload(payload);
      if (parsedNotice) {
        version = parsedNotice.version;
        releaseUrl = parsedNotice.url;
      }

      const release = parseReleaseUpdate(payload, this.opts.platform, this.opts.arch);
      if (!release) {
        throw new Error("Latest release is missing a verified platform archive or SHA256SUMS.txt.");
      }
      version = release.version;
      releaseUrl = release.url;

      if (!isNewerVersion(release.version, this.opts.currentVersion)) {
        this.emit({ phase: "idle", canInstall: true });
        return this.current;
      }

      this.emit({ phase: "available", version, url: releaseUrl, canInstall: true });

      // Clear any previous staged attempts before streaming a new update.
      this.cleanupStaleUpdates();
      workDir = join(this.updatesDir, `v${version}`);
      const archivePath = join(workDir, release.asset.name);
      const stagedParent = join(workDir, "staged");
      mkdirSync(workDir, { recursive: true });

      this.opts.log(`updater: downloading ${release.asset.name} (v${version})`);
      this.emit({ phase: "downloading", version, url: releaseUrl, percent: 0, canInstall: true });
      await this.streamDownload(fetchFn, release.asset.downloadUrl, archivePath, release.asset.size, version, releaseUrl);

      this.emit({ phase: "verifying", version, url: releaseUrl, canInstall: true });
      const sumsRes = await safeHttpsGet(fetchFn, release.checksumsUrl, "text/plain, application/octet-stream", META_TIMEOUT_MS);
      if (!sumsRes.ok) throw new Error(`Could not fetch SHA256SUMS.txt (HTTP ${sumsRes.status}).`);
      const sumsText = await sumsRes.text();
      if (Buffer.byteLength(sumsText, "utf8") > CHECKSUMS_MAX_BYTES) {
        throw new Error("SHA256SUMS.txt exceeds maximum allowed size.");
      }

      const expectedHash = lookupSha256Sum(sumsText, release.asset.name);
      if (!expectedHash) {
        throw new Error(`SHA256SUMS.txt does not contain a valid checksum for ${release.asset.name}.`);
      }
      const actualHash = await sha256File(archivePath);
      if (!safeEqualHex(actualHash, expectedHash)) {
        throw new Error("Downloaded archive failed SHA-256 checksum verification.");
      }
      this.opts.log(`updater: SHA-256 verified for ${release.asset.name}`);

      this.emit({ phase: "extracting", version, url: releaseUrl, canInstall: true });
      const extract = this.opts.extractArchive ?? defaultExtractArchive;
      await extract(archivePath, stagedParent, this.opts.platform);

      const stagedRoot = this.locateStagedRoot(stagedParent);
      if (!stagedRoot) {
        throw new Error("Extracted archive does not contain a valid Scrim installation.");
      }

      const verify = this.opts.verifyIntegrity ?? ((root) => verifyInstallIntegrity(join(root, "resources")));
      const report = await verify(stagedRoot);
      if (!report.ok || !report.verified) {
        throw new Error(report.reason ?? "Staged update failed install integrity verification.");
      }
      this.opts.log(`updater: staged integrity verified for v${version} (${report.bundleHash.slice(0, 12)})`);

      this.staged = { version, url: releaseUrl, workDir, stagedRoot };
      this.emit({ phase: "ready", version, url: releaseUrl, percent: 100, canInstall: true });
      return this.current;
    } catch (err) {
      if (workDir) {
        try {
          rmSync(workDir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors.
        }
      }
      this.staged = null;
      const msg = err instanceof Error ? err.message : String(err);
      this.opts.log(`updater: failed (${msg})`);
      this.emit({
        phase: "error",
        ...(version ? { version } : {}),
        ...(releaseUrl ? { url: releaseUrl } : {}),
        message: msg,
        canInstall: eligible.ok,
      });
      return this.current;
    }
  }

  private async streamDownload(
    fetchFn: typeof fetch,
    url: string,
    destPath: string,
    expectedSize: number,
    version: string,
    releaseUrl: string,
  ): Promise<void> {
    const res = await safeHttpsGet(fetchFn, url, "application/octet-stream", DOWNLOAD_TIMEOUT_MS);
    if (!res.ok) throw new Error(`Update download failed (HTTP ${res.status}).`);
    const clHeader = res.headers.get("content-length");
    const contentLength = clHeader ? Number(clHeader) : 0;
    if (Number.isFinite(contentLength) && contentLength > UPDATE_MAX_BYTES) {
      throw new Error("Update archive exceeds 600 MB limit.");
    }
    const total = Number.isFinite(contentLength) && contentLength > 0 ? contentLength : expectedSize;
    if (!res.body) throw new Error("Update download response has no body.");

    const now = this.opts.now ?? (() => Date.now());
    const throttleMs = this.opts.progressThrottleMs ?? DEFAULT_PROGRESS_THROTTLE_MS;
    const reader = res.body.getReader();
    const fh = await open(destPath, "w");
    let received = 0;
    let lastPct = 0;
    let lastEmitAt = now();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        received += value.byteLength;
        if (received > UPDATE_MAX_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new Error("Update archive exceeded 600 MB size cap.");
        }
        await fh.write(value);
        if (total > 0) {
          const pct = Math.min(100, Math.floor((received / total) * 100));
          const t = now();
          if (pct !== lastPct && (pct === 100 || t - lastEmitAt >= throttleMs)) {
            lastPct = pct;
            lastEmitAt = t;
            this.emit({ phase: "downloading", version, url: releaseUrl, percent: pct, canInstall: true });
          }
        }
      }
    } finally {
      await fh.close();
    }
    if (received === 0) throw new Error("Downloaded update archive is empty.");
    if (lastPct !== 100) {
      this.emit({ phase: "downloading", version, url: releaseUrl, percent: 100, canInstall: true });
    }
  }

  private locateStagedRoot(stagedParent: string): string | null {
    const exeName = platformExeName(this.opts.platform);
    const rootName = platformArchiveRootName(this.opts.platform);
    if (!exeName || !rootName) return null;
    const nested = join(stagedParent, rootName);
    if (existsSync(join(nested, exeName))) return nested;
    if (existsSync(join(stagedParent, exeName))) return stagedParent;
    return null;
  }
}
