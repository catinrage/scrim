/**
 * Pure, testable core for Scrim's click-to-update desktop auto-updater (`desktop/updater.ts`).
 *
 * Responsibilities:
 * - Resolve platform release archive & executable names (`win32-x64`, `linux-x64`).
 * - Parse GitHub `/releases/latest` payloads for platform asset + `SHA256SUMS.txt`.
 * - Enforce a strict HTTPS download & redirect host allowlist (GitHub hosts only).
 * - Parse and look up exact SHA-256 digests from `SHA256SUMS.txt` (fail-closed).
 * - Evaluate `canSelfUpdate` eligibility (packaged release, supported OS/arch, exe present, writable, not itch-managed).
 * - Generate safe detached swap-and-relaunch scripts (Windows PowerShell `.ps1`, Linux POSIX `.sh`) with rollback.
 */
import { accessSync, closeSync, constants, existsSync, openSync, statSync, unlinkSync } from "node:fs";
import { posix, win32 } from "node:path";
import { formatSemver, parseReleasePayload, parseSemver } from "../src/client/update-check";

/** Maximum release archive size accepted by the desktop updater (600 MB). */
export const UPDATE_MAX_BYTES = 600 * 1024 * 1024;

/** Checksum manifest filename published alongside every GitHub Release. */
export const SHA256SUMS_ASSET_NAME = "SHA256SUMS.txt";

/** Strictly allowlisted HTTPS hosts for GitHub Release metadata, downloads, and redirect hops. */
export const ALLOWED_DOWNLOAD_HOSTS: ReadonlySet<string> = new Set([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com",
]);

const SHA256_LINE_RE = /^([0-9a-fA-F]{64})[ \t]+\*?([^\r\n]+)$/;
const BARE_FILENAME_RE = /^[A-Za-z0-9._-]{1,160}$/;
const UNSAFE_SCRIPT_CHAR_RE = /['"`$%!;&|<>^*?{}\[\]]/;
const DOTDOT_SEG_RE = /(?:^|[\\/])\.\.(?:$|[\\/])/;
const WIN_ABS_RE = /^[A-Za-z]:[\\/]/;

/** Return the release archive asset filename for a stable semver version on `(platform, arch)`, or null if unsupported. */
export function platformAssetName(version: string, platform: string, arch: string): string | null {
  if (arch !== "x64") return null;
  const parsed = parseSemver(version);
  if (!parsed || parsed.pre !== null) return null;
  const ver = formatSemver(parsed);
  if (platform === "win32") return `Scrim-${ver}-win32-x64.zip`;
  if (platform === "linux") return `Scrim-${ver}-linux-x64.tar.gz`;
  return null;
}

/** Return the installed app launcher/executable name for `platform`, or null if unsupported. */
export function platformExeName(platform: string): string | null {
  if (platform === "win32") return "Scrim.exe";
  if (platform === "linux") return "Scrim";
  return null;
}

/** Return the expected top-level archive folder name for `platform`, or null if unsupported. */
export function platformArchiveRootName(platform: string): string | null {
  if (platform === "win32") return "Scrim-win32-x64";
  if (platform === "linux") return "Scrim-linux-x64";
  return null;
}

/** Return true iff `raw` is a clean HTTPS URL pointing to one of `ALLOWED_DOWNLOAD_HOSTS` (no credentials or custom ports). */
export function isAllowedDownloadUrl(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    if (u.username !== "" || u.password !== "" || u.port !== "") return false;
    return ALLOWED_DOWNLOAD_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export interface ReleaseAssetInfo {
  readonly name: string;
  readonly downloadUrl: string;
  readonly size: number;
}

export interface ReleaseUpdateInfo {
  readonly version: string;
  readonly url: string;
  readonly asset: ReleaseAssetInfo;
  readonly checksumsUrl: string;
}

/**
 * Parse a GitHub `/releases/latest` JSON payload into verified release update metadata for `(platform, arch)`.
 * Fails closed (returns null) if draft, prerelease, missing matching platform archive, missing `SHA256SUMS.txt`,
 * oversized archive, or any download URL fails `isAllowedDownloadUrl`.
 */
export function parseReleaseUpdate(raw: unknown, platform: string, arch: string): ReleaseUpdateInfo | null {
  const notice = parseReleasePayload(raw);
  if (!notice) return null;
  const expectedAsset = platformAssetName(notice.version, platform, arch);
  if (!expectedAsset) return null;

  const assets = (raw as { readonly assets?: unknown }).assets;
  if (!Array.isArray(assets)) return null;

  let matchedAsset: ReleaseAssetInfo | null = null;
  let checksumsUrl: string | null = null;

  for (const item of assets) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const a = item as Record<string, unknown>;
    const name = a.name;
    const url = a.browser_download_url;
    if (typeof name !== "string" || typeof url !== "string") continue;
    if (!isAllowedDownloadUrl(url)) continue;

    if (name === expectedAsset) {
      const size = a.size;
      if (typeof size !== "number" || !Number.isInteger(size) || size <= 0 || size > UPDATE_MAX_BYTES) return null;
      matchedAsset = { name, downloadUrl: url, size };
    } else if (name === SHA256SUMS_ASSET_NAME) {
      checksumsUrl = url;
    }
  }

  if (!matchedAsset || !checksumsUrl) return null;
  return {
    version: notice.version,
    url: notice.url,
    asset: matchedAsset,
    checksumsUrl,
  };
}

function isBareFilename(name: string): boolean {
  return BARE_FILENAME_RE.test(name) && name !== "." && name !== ".." && !name.includes("..");
}

/**
 * Parse a `SHA256SUMS.txt` file (`<64-hex>  <filename>` or `<64-hex> *<filename>`).
 * Rejects entries with path separators/traversal; conflicting duplicate entries are excluded (fail-closed).
 */
export function parseSha256Sums(text: string): ReadonlyMap<string, string> {
  const sums = new Map<string, string>();
  const conflicted = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === "") continue;
    const match = SHA256_LINE_RE.exec(line);
    if (!match) continue;
    const digest = match[1]!.toLowerCase();
    const filename = match[2]!.trim();
    if (!isBareFilename(filename)) continue;
    if (conflicted.has(filename)) continue;
    const prev = sums.get(filename);
    if (prev !== undefined && prev !== digest) {
      sums.delete(filename);
      conflicted.add(filename);
      continue;
    }
    sums.set(filename, digest);
  }
  return sums;
}

/** Look up the expected lowercase 64-hex SHA-256 digest for `filename` in `SHA256SUMS.txt`. Returns null if missing or invalid. */
export function lookupSha256Sum(text: string, filename: string): string | null {
  if (!isBareFilename(filename)) return null;
  return parseSha256Sums(text).get(filename) ?? null;
}

/** Validate that a filesystem path is safe to embed inside a detached update script (no control chars, quotes, metachars, or traversal). */
export function isSafeScriptPath(raw: string, platform?: "win32" | "linux"): boolean {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 512 || raw !== raw.trim()) return false;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  if (UNSAFE_SCRIPT_CHAR_RE.test(raw)) return false;
  if (DOTDOT_SEG_RE.test(raw)) return false;
  if (platform === "win32") return WIN_ABS_RE.test(raw);
  if (platform === "linux") return raw.startsWith("/") && !raw.includes("\\");
  return raw.startsWith("/") || WIN_ABS_RE.test(raw);
}

/** Filesystem probes required by `canSelfUpdate` (injectable for deterministic unit tests). */
export interface SelfUpdateFs {
  exists(path: string): boolean;
  isDirectory(path: string): boolean;
  isWritable(path: string): boolean;
}

/** Default Node filesystem probes for `canSelfUpdate` (performs a real exclusive write probe for accuracy on Windows ACLs). */
export function nodeSelfUpdateFs(): SelfUpdateFs {
  return {
    exists: (p) => existsSync(p),
    isDirectory: (p) => {
      try {
        return statSync(p).isDirectory();
      } catch {
        return false;
      }
    },
    isWritable: (dir) => {
      try {
        accessSync(dir, constants.W_OK);
      } catch {
        return false;
      }
      const p = dir.includes("\\") || WIN_ABS_RE.test(dir) ? win32 : posix;
      const probe = p.join(dir, `.scrim-update-write-probe-${process.pid}-${Date.now()}`);
      let created = false;
      try {
        const fd = openSync(probe, "wx");
        created = true;
        closeSync(fd);
        return true;
      } catch {
        return false;
      } finally {
        if (created) {
          try {
            unlinkSync(probe);
          } catch {
            // Ignore cleanup failure.
          }
        }
      }
    },
  };
}

export interface SelfUpdateEnv {
  readonly isPackaged: boolean;
  readonly dev: boolean;
  readonly debugApi: boolean;
  readonly platform: string;
  readonly arch: string;
  readonly installDir: string;
  readonly fs?: SelfUpdateFs;
}

export type SelfUpdateEligibility =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

function pathOpsFor(path: string): typeof posix | typeof win32 {
  return WIN_ABS_RE.test(path) || path.includes("\\") ? win32 : posix;
}

function stripTrailingSeparators(path: string): string {
  const ops = pathOpsFor(path);
  const root = ops.parse(path).root;
  if (path === root) return path;
  return path.replace(/[\\/]+$/, "");
}

/**
 * Determine whether the running desktop installation can safely self-update in place.
 * Requires: packaged release (not dev/check/unpackaged), supported OS/arch (`win32`/`linux` x64),
 * install dir contains `Scrim.exe`/`Scrim`, install dir and parent are writable, and NOT itch.io managed.
 */
export function canSelfUpdate(env: SelfUpdateEnv): SelfUpdateEligibility {
  if (!env.isPackaged) return { ok: false, reason: "Unpackaged builds cannot self-update." };
  if (env.dev) return { ok: false, reason: "Development builds cannot self-update." };
  if (env.debugApi) return { ok: false, reason: "Check builds cannot self-update." };

  const exeName = platformExeName(env.platform);
  if (!exeName || env.arch !== "x64") {
    return { ok: false, reason: "Self-update is only supported on Windows x64 and Linux x64." };
  }

  if (!isSafeScriptPath(env.installDir)) {
    return { ok: false, reason: "Install directory path is not eligible for self-update." };
  }

  const ops = pathOpsFor(env.installDir);
  const installDir = stripTrailingSeparators(env.installDir);
  const parentDir = ops.dirname(installDir);
  if (!parentDir || parentDir === installDir) {
    return { ok: false, reason: "Install directory cannot be a filesystem root." };
  }

  const fs = env.fs ?? nodeSelfUpdateFs();
  if (!fs.isDirectory(installDir)) {
    return { ok: false, reason: "Install directory does not exist." };
  }
  if (!fs.exists(ops.join(installDir, exeName))) {
    return { ok: false, reason: `Install directory does not contain ${exeName}.` };
  }
  if (fs.exists(ops.join(installDir, ".itch")) || fs.exists(ops.join(parentDir, ".itch"))) {
    return { ok: false, reason: "Installation is managed by the itch.io desktop app." };
  }
  if (!fs.isWritable(installDir) || !fs.isWritable(parentDir)) {
    return { ok: false, reason: "Install directory is not writable." };
  }
  return { ok: true };
}

export interface SwapScriptParams {
  readonly platform: "win32" | "linux";
  readonly pid: number;
  readonly installDir: string;
  readonly stagedDir: string;
  readonly workDir: string;
  readonly scriptPath: string;
  readonly logPath?: string;
}

export interface GeneratedSwapScript {
  readonly filename: string;
  readonly content: string;
}

/**
 * Generate a tiny Windows Script Host (`wscript.exe`, GUI subsystem) launcher that invokes the
 * PowerShell swap script with `SW_HIDE` (`0`) and deletes itself. Because `wscript.exe` has no
 * console, Windows 11 never pops a Windows Terminal or PowerShell window and never attaches a
 * console handle to the relaunched `Scrim.exe`.
 */
export function generateWinLauncherVbs(psScriptPath: string): GeneratedSwapScript {
  if (!isSafeScriptPath(psScriptPath, "win32")) {
    throw new Error("Unsafe path for psScriptPath");
  }
  const content = [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & "${psScriptPath}" & """", 0, False`,
    "On Error Resume Next",
    'CreateObject("Scripting.FileSystemObject").DeleteFile WScript.ScriptFullName, True',
    "",
  ].join("\r\n");
  return { filename: "apply-update.vbs", content };
}

/**
 * Generate a detached OS swap-and-relaunch script (Windows PowerShell `.ps1`, Linux POSIX `.sh`).
 * Throws if any path or PID fails strict safety validation.
 */
export function generateSwapScript(params: SwapScriptParams): GeneratedSwapScript {
  const { platform, pid } = params;
  const exeName = platformExeName(platform);
  if (!exeName) throw new Error(`Unsupported update platform: ${platform}`);
  if (!Number.isInteger(pid) || pid <= 0 || pid > 2_147_483_647) {
    throw new Error(`Invalid updater target PID: ${String(pid)}`);
  }

  const checkedPaths: Array<readonly [string, string]> = [
    ["installDir", params.installDir],
    ["stagedDir", params.stagedDir],
    ["workDir", params.workDir],
    ["scriptPath", params.scriptPath],
  ];
  if (params.logPath !== undefined) checkedPaths.push(["logPath", params.logPath]);
  for (const [label, value] of checkedPaths) {
    if (!isSafeScriptPath(value, platform)) {
      throw new Error(`Unsafe path for ${label}`);
    }
  }

  const ops = platform === "win32" ? win32 : posix;
  const installDir = stripTrailingSeparators(params.installDir);
  const stagedDir = stripTrailingSeparators(params.stagedDir);
  const workDir = stripTrailingSeparators(params.workDir);
  const scriptPath = params.scriptPath;
  const logPath = params.logPath ?? "";
  const parentDir = ops.dirname(installDir);
  if (!parentDir || parentDir === installDir) {
    throw new Error("installDir cannot be a filesystem root");
  }
  if (installDir === stagedDir) {
    throw new Error("stagedDir cannot equal installDir");
  }

  const backupDir = `${installDir}.old`;
  const exePath = ops.join(installDir, exeName);

  if (platform === "win32") {
    const content = [
      "$ErrorActionPreference = 'Stop'",
      `$targetPid = ${pid}`,
      `$parentDir = '${parentDir}'`,
      `$installDir = '${installDir}'`,
      `$backupDir = '${backupDir}'`,
      `$stagedDir = '${stagedDir}'`,
      `$workDir = '${workDir}'`,
      `$exePath = '${exePath}'`,
      `$scriptPath = '${scriptPath}'`,
      `$logPath = '${logPath}'`,
      "",
      "function Write-UpdateLog([string]$msg) {",
      "  if (-not $logPath) { return }",
      "  try {",
      "    $ts = (Get-Date).ToUniversalTime().ToString('o')",
      "    Add-Content -LiteralPath $logPath -Value \"$ts $msg\" -Encoding UTF8",
      "  } catch {}",
      "}",
      "",
      "# Release any inherited working-directory handle inside $installDir or $workDir so Move-Item never self-locks.",
      "try {",
      "  [System.Environment]::CurrentDirectory = $parentDir",
      "  Set-Location -LiteralPath $parentDir",
      "} catch {}",
      "",
      "Write-UpdateLog \"swap start (pid=$targetPid, install=$installDir)\"",
      "",
      "for ($i = 0; $i -lt 40; $i++) {",
      "  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }",
      "  Start-Sleep -Milliseconds 500",
      "}",
      "if (Get-Process -Id $targetPid -ErrorAction SilentlyContinue) {",
      "  Write-UpdateLog \"timeout waiting for pid $targetPid to exit\"",
      "  exit 1",
      "}",
      "",
      "# Wait briefly for Electron child processes (GPU, renderer, crashpad) spawned from $exePath to release file handles.",
      "$exeBase = [System.IO.Path]::GetFileNameWithoutExtension($exePath)",
      "for ($i = 0; $i -lt 20; $i++) {",
      "  $running = @(Get-Process -Name $exeBase -ErrorAction SilentlyContinue | Where-Object {",
      "    try { $_.Path -eq $exePath } catch { $false }",
      "  })",
      "  if ($running.Count -eq 0) { break }",
      "  Start-Sleep -Milliseconds 500",
      "}",
      "",
      "if (Test-Path -LiteralPath $backupDir) {",
      "  Remove-Item -LiteralPath $backupDir -Recurse -Force -ErrorAction SilentlyContinue",
      "}",
      "",
      "$backedUp = $false",
      "$lastBackupErr = ''",
      "for ($i = 0; $i -lt 30; $i++) {",
      "  try {",
      "    Move-Item -LiteralPath $installDir -Destination $backupDir -Force -ErrorAction Stop",
      "    $backedUp = $true",
      "    break",
      "  } catch {",
      "    $lastBackupErr = $_.Exception.Message",
      "    Start-Sleep -Milliseconds 500",
      "  }",
      "}",
      "if (-not $backedUp) {",
      "  Write-UpdateLog \"backup move failed: $lastBackupErr\"",
      "  exit 1",
      "}",
      "",
      "try {",
      "  try {",
      "    Move-Item -LiteralPath $stagedDir -Destination $installDir -Force -ErrorAction Stop",
      "  } catch {",
      "    if (Test-Path -LiteralPath $installDir) {",
      "      Remove-Item -LiteralPath $installDir -Recurse -Force -ErrorAction SilentlyContinue",
      "    }",
      "    Copy-Item -LiteralPath $stagedDir -Destination $installDir -Recurse -Force -ErrorAction Stop",
      "  }",
      "  if (-not (Test-Path -LiteralPath $exePath -PathType Leaf)) {",
      "    throw 'Updated executable missing'",
      "  }",
      "  $toolsLnk = Join-Path $backupDir 'Scrim Tools.lnk'",
      "  $newToolsLnk = Join-Path $installDir 'Scrim Tools.lnk'",
      "  if ((Test-Path -LiteralPath $toolsLnk -PathType Leaf) -and -not (Test-Path -LiteralPath $newToolsLnk)) {",
      "    Copy-Item -LiteralPath $toolsLnk -Destination $newToolsLnk -Force -ErrorAction SilentlyContinue",
      "  }",
      "} catch {",
      "  Write-UpdateLog \"swap failed, rolling back: $($_.Exception.Message)\"",
      "  if (Test-Path -LiteralPath $installDir) {",
      "    Remove-Item -LiteralPath $installDir -Recurse -Force -ErrorAction SilentlyContinue",
      "  }",
      "  if (Test-Path -LiteralPath $backupDir) {",
      "    Move-Item -LiteralPath $backupDir -Destination $installDir -Force -ErrorAction SilentlyContinue",
      "  }",
      "  exit 1",
      "}",
      "",
      "Write-UpdateLog \"swap succeeded, launching $exePath\"",
      "try {",
      "  (New-Object -ComObject Shell.Application).ShellExecute($exePath, '', $installDir, 'open', 1)",
      "} catch {",
      "  Start-Process -FilePath $exePath -WorkingDirectory $installDir -WindowStyle Normal",
      "}",
      "Remove-Item -LiteralPath $backupDir -Recurse -Force -ErrorAction SilentlyContinue",
      "Remove-Item -LiteralPath $workDir -Recurse -Force -ErrorAction SilentlyContinue",
      "Remove-Item -LiteralPath $scriptPath -Force -ErrorAction SilentlyContinue",
      "",
    ].join("\r\n");
    return { filename: "apply-update.ps1", content };
  }

  const content = [
    "#!/bin/sh",
    "set -eu",
    `TARGET_PID=${pid}`,
    `PARENT_DIR='${parentDir}'`,
    `INSTALL_DIR='${installDir}'`,
    `BACKUP_DIR='${backupDir}'`,
    `STAGED_DIR='${stagedDir}'`,
    `WORK_DIR='${workDir}'`,
    `EXE_PATH='${exePath}'`,
    `SCRIPT_PATH='${scriptPath}'`,
    `LOG_PATH='${logPath}'`,
    "",
    "log_msg() {",
    '  if [ -n "$LOG_PATH" ]; then',
    '    printf "%s %s\\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ 2>/dev/null || echo now)" "$1" >> "$LOG_PATH" 2>/dev/null || true',
    "  fi",
    "}",
    "",
    'cd "$PARENT_DIR" 2>/dev/null || true',
    'log_msg "swap start (pid=$TARGET_PID, install=$INSTALL_DIR)"',
    "",
    "i=0",
    'while [ "$i" -lt 20 ]; do',
    '  if ! kill -0 "$TARGET_PID" 2>/dev/null; then',
    "    break",
    "  fi",
    "  sleep 1",
    "  i=$((i + 1))",
    "done",
    'if kill -0 "$TARGET_PID" 2>/dev/null; then',
    '  log_msg "timeout waiting for pid $TARGET_PID to exit"',
    "  exit 1",
    "fi",
    "",
    'rm -rf "$BACKUP_DIR"',
    'mv "$INSTALL_DIR" "$BACKUP_DIR"',
    "",
    "restore() {",
    '  log_msg "swap failed, rolling back"',
    '  rm -rf "$INSTALL_DIR"',
    '  if [ -e "$BACKUP_DIR" ]; then',
    '    mv "$BACKUP_DIR" "$INSTALL_DIR" || true',
    "  fi",
    "}",
    "",
    'if ! mv "$STAGED_DIR" "$INSTALL_DIR" 2>/dev/null; then',
    '  rm -rf "$INSTALL_DIR"',
    '  if ! cp -a "$STAGED_DIR" "$INSTALL_DIR" 2>/dev/null; then',
    "    restore",
    "    exit 1",
    "  fi",
    "fi",
    "",
    'if [ ! -x "$EXE_PATH" ]; then',
    '  chmod 755 "$EXE_PATH" 2>/dev/null || true',
    "fi",
    'if [ ! -f "$EXE_PATH" ]; then',
    "  restore",
    "  exit 1",
    "fi",
    "",
    'log_msg "swap succeeded, launching $EXE_PATH"',
    '(cd "$INSTALL_DIR" && nohup "$EXE_PATH" >/dev/null 2>&1 &)',
    'rm -rf "$BACKUP_DIR" "$WORK_DIR" "$SCRIPT_PATH" 2>/dev/null || true',
    "",
  ].join("\n");
  return { filename: "apply-update.sh", content };
}
