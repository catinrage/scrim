/**
 * Standalone dedicated server self-updater (`server/updater.ts`):
 * powers `scrim-server --check-update` and `scrim-server --update` (Windows x64 & Linux x64).
 *
 * Security invariants (mirroring `desktop/updater-core.ts`):
 * - Strict HTTPS host allowlist on GitHub Release metadata, downloads, and every redirect hop.
 * - Archive size cap (250 MB) and streaming SHA-256 verification against `SHA256SUMS.txt` (fail-closed).
 * - Safe archive extraction rejecting symlinks and path escapes outside staging.
 * - Refuses to overwrite non-standalone executables (e.g. `bun` when launched via `bun run server`).
 * - Rollback-safe binary swap: atomic rename with `.old` backup on Linux; detached PID-waiting PowerShell swap on Windows.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, resolve, win32 } from "node:path";
import { APP_VERSION, BUILD, buildLabel } from "../src/core/build-info";

export const SERVER_RELEASE_API = "https://api.github.com/repos/catinrage/scrim/releases/latest";
export const SERVER_RELEASES_PAGE = "https://github.com/catinrage/scrim/releases/latest";
export const SERVER_UPDATE_MAX_BYTES = 250 * 1024 * 1024;
export const SHA256SUMS_NAME = "SHA256SUMS.txt";
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;

export const ALLOWED_SERVER_UPDATE_HOSTS: ReadonlySet<string> = new Set([
  "api.github.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
  "github-releases.githubusercontent.com",
]);

const VERSION_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i;
const SHA256_LINE_RE = /^([0-9a-fA-F]{64})[ \t]+\*?([^\r\n]+)$/;
const BARE_FILENAME_RE = /^[A-Za-z0-9._-]{1,160}$/;
const UNSAFE_SCRIPT_CHAR_RE = /['"`$%!;&|<>^*?{}\[\]]/;
const DOTDOT_SEG_RE = /(?:^|[\\/])\.\.(?:$|[\\/])/;
const WIN_ABS_RE = /^[A-Za-z]:[\\/]/;

export interface ServerSemver {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  readonly hotfix: number;
  readonly parts: 3 | 4;
  readonly pre: string | null;
}

/** Parse a 4-segment `A.B.C.D[-pre]` or legacy 3-segment `A.B.C[-pre]` tag. */
export function parseServerVersion(raw: string): ServerSemver | null {
  const trimmed = raw.trim();
  if (trimmed === "" || trimmed.length > 64) return null;
  const m = VERSION_RE.exec(trimmed);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  const hasHotfix = m[4] !== undefined;
  const hotfix = hasHotfix ? Number(m[4]) : 0;
  if (!Number.isInteger(major) || !Number.isInteger(minor) || !Number.isInteger(patch) || !Number.isInteger(hotfix)) return null;
  const pre = m[5] ? m[5].trim() : null;
  if (pre !== null && (pre === "" || pre.startsWith(".") || pre.endsWith(".") || pre.includes(".."))) return null;
  return { major, minor, patch, hotfix, parts: hasHotfix ? 4 : 3, pre };
}

/** Format preserving 4-segment vs legacy 3-segment so GitHub Release archive names match verbatim. */
export function formatServerVersion(v: ServerSemver): string {
  const core = v.parts === 4 || v.hotfix > 0 ? `${v.major}.${v.minor}.${v.patch}.${v.hotfix}` : `${v.major}.${v.minor}.${v.patch}`;
  return `${core}${v.pre ? `-${v.pre}` : ""}`;
}

/** Compare two parsed versions (`-1`, `0`, `1`). Legacy `A.B.C` equals `A.B.C.0`. */
export function compareServerVersion(a: ServerSemver, b: ServerSemver): -1 | 0 | 1 {
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  if (a.hotfix !== b.hotfix) return a.hotfix < b.hotfix ? -1 : 1;
  if (a.pre === b.pre) return 0;
  if (a.pre === null) return 1;
  if (b.pre === null) return -1;
  return a.pre < b.pre ? -1 : 1;
}

export function isNewerServerVersion(candidate: string, current: string): boolean {
  const a = parseServerVersion(candidate);
  const b = parseServerVersion(current);
  return Boolean(a && b && compareServerVersion(a, b) > 0);
}

/** Expected GitHub Release archive name for `scrim-server` on `(platform, arch)`, or null if unsupported. */
export function serverAssetName(version: string, platform: string, arch: string): string | null {
  if (arch !== "x64") return null;
  const parsed = parseServerVersion(version);
  if (!parsed || parsed.pre !== null) return null;
  const ver = formatServerVersion(parsed);
  if (platform === "linux") return `scrim-server-${ver}-linux-x64.tar.gz`;
  if (platform === "win32") return `scrim-server-${ver}-win32-x64.zip`;
  return null;
}

/** Expected executable name for `platform`, or null if unsupported. */
export function serverExeName(platform: string): string | null {
  if (platform === "linux") return "scrim-server";
  if (platform === "win32") return "scrim-server.exe";
  return null;
}

/** Strict HTTPS allowlist for GitHub Releases metadata, downloads, and redirect targets. */
export function isAllowedServerUpdateUrl(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return false;
    if (u.username !== "" || u.password !== "" || u.port !== "") return false;
    return ALLOWED_SERVER_UPDATE_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** True iff `execPath` is a standalone compiled `scrim-server` binary (not `bun` running from source). */
export function isStandaloneServerBinary(execPath: string, platform: string = process.platform): boolean {
  const name = (platform === "win32" ? win32.basename(execPath) : posix.basename(execPath)).toLowerCase();
  if (platform === "win32") return name === "scrim-server.exe";
  return name === "scrim-server";
}

export interface ServerReleaseInfo {
  readonly version: string;
  readonly url: string;
  readonly asset: { readonly name: string; readonly downloadUrl: string; readonly size: number } | null;
  readonly checksumsUrl: string | null;
}

/** Parse a GitHub `/releases/latest` JSON body for `scrim-server` release metadata. */
export function parseServerRelease(raw: unknown, platform: string, arch: string): ServerReleaseInfo | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.draft === true || r.prerelease === true || typeof r.tag_name !== "string") return null;
  const parsed = parseServerVersion(r.tag_name);
  if (!parsed || parsed.pre !== null) return null;
  const version = formatServerVersion(parsed);
  const url =
    typeof r.html_url === "string" && isAllowedServerUpdateUrl(r.html_url)
      ? r.html_url
      : SERVER_RELEASES_PAGE;
  const wantedAsset = serverAssetName(version, platform, arch);
  const assets = Array.isArray(r.assets) ? r.assets : [];
  let asset: ServerReleaseInfo["asset"] = null;
  let checksumsUrl: string | null = null;

  for (const item of assets) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const a = item as Record<string, unknown>;
    if (typeof a.name !== "string" || typeof a.browser_download_url !== "string") continue;
    if (!isAllowedServerUpdateUrl(a.browser_download_url)) continue;
    if (wantedAsset && a.name === wantedAsset) {
      if (typeof a.size !== "number" || !Number.isInteger(a.size) || a.size <= 0 || a.size > SERVER_UPDATE_MAX_BYTES) return null;
      asset = { name: a.name, downloadUrl: a.browser_download_url, size: a.size };
    } else if (a.name === SHA256SUMS_NAME) {
      checksumsUrl = a.browser_download_url;
    }
  }
  return { version, url, asset, checksumsUrl };
}

/** Parse `SHA256SUMS.txt` strictly (rejecting path traversal and conflicting duplicates). */
export function parseServerSha256Sums(text: string): ReadonlyMap<string, string> {
  const sums = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = SHA256_LINE_RE.exec(line);
    if (!m) continue;
    const hash = m[1]!.toLowerCase();
    const name = m[2]!.trim();
    if (!BARE_FILENAME_RE.test(name) || name === "." || name === ".." || name.includes("..")) continue;
    const existing = sums.get(name);
    if (existing !== undefined && existing !== hash) {
      conflicts.add(name);
      sums.delete(name);
    } else if (!conflicts.has(name)) {
      sums.set(name, hash);
    }
  }
  return sums;
}

function isSafeWinPath(raw: string): boolean {
  if (!raw || raw.length > 512) return false;
  for (const ch of raw) {
    const c = ch.charCodeAt(0);
    if (c < 0x20 || c === 0x7f) return false;
  }
  if (UNSAFE_SCRIPT_CHAR_RE.test(raw) || DOTDOT_SEG_RE.test(raw)) return false;
  return WIN_ABS_RE.test(raw);
}

/** Generate a silent Windows Script Host (`wscript.exe`) launcher for a `.ps1` swap script. */
export function buildWinServerLauncherVbs(psScriptPath: string): string {
  if (!isSafeWinPath(psScriptPath)) throw new Error(`Unsafe Windows path for launcher script: "${psScriptPath}"`);
  return [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & "${psScriptPath}" & """", 0, False`,
    "On Error Resume Next",
    'CreateObject("Scripting.FileSystemObject").DeleteFile WScript.ScriptFullName, True',
    "",
  ].join("\r\n");
}

/** Generate a detached Windows PowerShell swap script for `scrim-server.exe` with `.old` rollback. */
export function buildWinServerSwapScript(opts: {
  readonly targetExe: string;
  readonly stagedExe: string;
  readonly stagingDir: string;
  readonly pid: number;
}): string {
  if (!Number.isInteger(opts.pid) || opts.pid <= 0) throw new Error(`Invalid PID: ${opts.pid}`);
  for (const p of [opts.targetExe, opts.stagedExe, opts.stagingDir]) {
    if (!isSafeWinPath(p)) throw new Error(`Unsafe Windows path for swap script: "${p}"`);
  }
  const backupExe = `${opts.targetExe}.old`;
  return [
    "$ErrorActionPreference = 'Stop'",
    `$targetPid = ${opts.pid}`,
    `$targetExe = '${opts.targetExe}'`,
    `$stagedExe = '${opts.stagedExe}'`,
    `$backupExe = '${backupExe}'`,
    `$stagingDir = '${opts.stagingDir}'`,
    "try { $tmp = [System.IO.Path]::GetTempPath(); [System.Environment]::CurrentDirectory = $tmp; Set-Location -LiteralPath $tmp } catch {}",
    "for ($i = 0; $i -lt 40; $i++) {",
    "  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }",
    "  Start-Sleep -Milliseconds 500",
    "}",
    "if (Get-Process -Id $targetPid -ErrorAction SilentlyContinue) { exit 1 }",
    "if (Test-Path -LiteralPath $backupExe) { Remove-Item -LiteralPath $backupExe -Force }",
    "Move-Item -LiteralPath $targetExe -Destination $backupExe -Force",
    "try {",
    "  Move-Item -LiteralPath $stagedExe -Destination $targetExe -Force",
    "  if (-not (Test-Path -LiteralPath $targetExe)) { throw 'Missing updated binary' }",
    "} catch {",
    "  if (Test-Path -LiteralPath $backupExe) { Move-Item -LiteralPath $backupExe -Destination $targetExe -Force }",
    "  exit 1",
    "}",
    "Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue",
    "Remove-Item -LiteralPath $stagingDir -Recurse -Force -ErrorAction SilentlyContinue",
    "Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue",
    "",
  ].join("\r\n");
}

/** Verify an extracted staging tree contains no symlinks or paths escaping `rootDir`. */
export function assertSafeServerTree(rootDir: string): void {
  const rootAbs = resolve(rootDir);
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const abs = resolve(full);
      if (abs !== rootAbs && !abs.startsWith(`${rootAbs}${process.platform === "win32" ? "\\" : "/"}`)) {
        throw new Error(`Extracted path escapes staging root: ${entry.name}`);
      }
      const st = lstatSync(full);
      if (st.isSymbolicLink()) throw new Error(`Symlink rejected in extracted archive: ${entry.name}`);
      if (st.isDirectory()) visit(full);
    }
  };
  visit(rootAbs);
}

async function fetchAllowlisted(fetchFn: typeof fetch, initialUrl: string, timeoutMs: number, accept?: string): Promise<Response> {
  let current = initialUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedServerUpdateUrl(current)) throw new Error(`Refused untrusted host: ${current}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(current, {
        method: "GET",
        redirect: "manual",
        headers: {
          "user-agent": `Scrim-Server/${APP_VERSION}`,
          ...(accept ? { accept } : {}),
        },
        signal: controller.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) throw new Error(`Redirect (${res.status}) missing location header`);
        current = new URL(loc, current).toString();
        continue;
      }
      if (!res.ok) throw new Error(`GitHub returned HTTP ${res.status}`);
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Too many redirects while contacting GitHub Releases");
}

async function downloadAndHash(fetchFn: typeof fetch, url: string, destPath: string, expectedMax: number): Promise<string> {
  const res = await fetchAllowlisted(fetchFn, url, DOWNLOAD_TIMEOUT_MS);
  const body = res.body;
  if (!body) throw new Error("Empty response body from GitHub Releases");
  const hash = createHash("sha256");
  const out = createWriteStream(destPath);
  let total = 0;
  const reader = body.getReader();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > expectedMax) throw new Error(`Archive exceeds maximum allowed size (${expectedMax} bytes)`);
      hash.update(value);
      if (!out.write(value)) await new Promise<void>((r) => out.once("drain", r));
    }
    await new Promise<void>((resDone, rej) => out.end((err?: Error | null) => (err ? rej(err) : resDone())));
  } catch (err) {
    out.destroy();
    try {
      unlinkSync(destPath);
    } catch {
      // ignore
    }
    throw err;
  } finally {
    reader.releaseLock();
  }
  return hash.digest("hex");
}

async function defaultExtractArchive(archivePath: string, destDir: string, platform: string): Promise<void> {
  mkdirSync(destDir, { recursive: true });
  const args =
    platform === "win32"
      ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", `Expand-Archive -LiteralPath '${archivePath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`]
      : ["tar", "-xzf", archivePath, "-C", destDir];
  const proc = Bun.spawn(args, { stdout: "pipe", stderr: "pipe" });
  const code = await proc.exited;
  if (code !== 0) {
    const errText = await new Response(proc.stderr).text();
    throw new Error(`Archive extraction failed (exit ${code}): ${errText.trim()}`);
  }
}

export interface ServerUpdaterOptions {
  readonly currentVersion?: string;
  readonly platform?: string;
  readonly arch?: string;
  readonly execPath?: string;
  readonly pid?: number;
  readonly endpoint?: string;
  readonly fetchFn?: typeof fetch;
  readonly extractArchive?: (archivePath: string, destDir: string, platform: string) => Promise<void>;
  readonly spawnDetached?: (command: string, args: readonly string[], scriptPath: string) => void;
  readonly log?: (line: string) => void;
}

export type ServerCheckResult =
  | { readonly status: "available"; readonly current: string; readonly latest: string; readonly url: string }
  | { readonly status: "up-to-date"; readonly current: string; readonly latest: string }
  | { readonly status: "error"; readonly current: string; readonly message: string };

/** Resolve the running server's version (stamped `BUILD.version` in standalone binaries, or `package.json` when run via `bun run server`). */
export function currentServerVersion(): string {
  if (BUILD?.version) return BUILD.version;
  try {
    const pkgPath = resolve(import.meta.dir, "..", "package.json");
    const parsed = JSON.parse(readFileSync(pkgPath, "utf8")) as { version?: unknown };
    if (typeof parsed.version === "string" && parsed.version.trim() !== "") return parsed.version.trim();
  } catch {
    // Fall back to compile-time fallback.
  }
  return APP_VERSION;
}

/** Query GitHub Releases for the latest `scrim-server` version. */
export async function checkServerUpdate(opts: ServerUpdaterOptions = {}): Promise<ServerCheckResult> {
  const current = opts.currentVersion ?? currentServerVersion();
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const fetchFn = opts.fetchFn ?? fetch;
  try {
    const res = await fetchAllowlisted(fetchFn, opts.endpoint ?? SERVER_RELEASE_API, FETCH_TIMEOUT_MS, "application/vnd.github+json");
    const info = parseServerRelease(await res.json(), platform, arch);
    if (!info) return { status: "error", current, message: "GitHub Releases returned no valid stable release." };
    if (isNewerServerVersion(info.version, current)) {
      return { status: "available", current, latest: info.version, url: info.url };
    }
    return { status: "up-to-date", current, latest: info.version };
  } catch (err) {
    return { status: "error", current, message: err instanceof Error ? err.message : String(err) };
  }
}

export type ServerUpdateResult =
  | { readonly status: "updated"; readonly from: string; readonly to: string; readonly deferredSwap: boolean }
  | { readonly status: "up-to-date"; readonly current: string }
  | { readonly status: "error"; readonly message: string };

/** Download, SHA-256 verify, extract, and atomically swap a standalone `scrim-server` binary. */
export async function runServerUpdate(opts: ServerUpdaterOptions = {}): Promise<ServerUpdateResult> {
  const current = opts.currentVersion ?? currentServerVersion();
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const execPath = opts.execPath ?? process.execPath;
  const pid = opts.pid ?? process.pid;
  const fetchFn = opts.fetchFn ?? fetch;
  const extract = opts.extractArchive ?? defaultExtractArchive;
  const log = opts.log ?? ((line: string) => console.log(line));

  const exeName = serverExeName(platform);
  if (!exeName || arch !== "x64") {
    return { status: "error", message: `Self-update is only supported on Linux x64 and Windows x64 (found ${platform}/${arch}).` };
  }
  if (!isStandaloneServerBinary(execPath, platform)) {
    return {
      status: "error",
      message: `Running from source checkout (${basename(execPath)}). Update with: git pull && bun install && bun run server:build`,
    };
  }

  let stagingDir: string | null = null;
  let keepStaging = false;
  try {
    log(`Checking GitHub Releases (current: ${current})...`);
    const relRes = await fetchAllowlisted(fetchFn, opts.endpoint ?? SERVER_RELEASE_API, FETCH_TIMEOUT_MS, "application/vnd.github+json");
    const info = parseServerRelease(await relRes.json(), platform, arch);
    if (!info) return { status: "error", message: "GitHub Releases returned no valid stable release." };
    if (!isNewerServerVersion(info.version, current)) return { status: "up-to-date", current };
    if (!info.asset || !info.checksumsUrl) {
      return { status: "error", message: `Release v${info.version} is missing ${serverAssetName(info.version, platform, arch)} or ${SHA256SUMS_NAME}.` };
    }

    const sumsRes = await fetchAllowlisted(fetchFn, info.checksumsUrl, FETCH_TIMEOUT_MS);
    const sums = parseServerSha256Sums(await sumsRes.text());
    const expectedHash = sums.get(info.asset.name);
    if (!expectedHash) return { status: "error", message: `${SHA256SUMS_NAME} has no SHA-256 entry for ${info.asset.name}.` };

    const targetDir = dirname(execPath);
    stagingDir = mkdtempSync(join(platform === "win32" ? tmpdir() : targetDir, ".scrim-server-update-"));
    const archivePath = join(stagingDir, info.asset.name);
    log(`Downloading ${info.asset.name} (${(info.asset.size / 1048576).toFixed(1)} MB)...`);
    const actualHash = await downloadAndHash(fetchFn, info.asset.downloadUrl, archivePath, SERVER_UPDATE_MAX_BYTES);
    if (actualHash !== expectedHash) {
      return { status: "error", message: `SHA-256 mismatch for ${info.asset.name} (expected ${expectedHash.slice(0, 12)}..., got ${actualHash.slice(0, 12)}...).` };
    }

    const extractDir = join(stagingDir, "extracted");
    log(`Verified SHA-256. Extracting...`);
    await extract(archivePath, extractDir, platform);
    assertSafeServerTree(extractDir);

    const expectedFolder = join(extractDir, `scrim-server-${info.version}-${platform}-x64`);
    const stagedBin = existsSync(join(expectedFolder, exeName)) ? join(expectedFolder, exeName) : join(extractDir, exeName);
    if (!existsSync(stagedBin) || !statSync(stagedBin).isFile() || statSync(stagedBin).size === 0) {
      return { status: "error", message: `Extracted archive did not contain ${exeName}.` };
    }

    const stagedNotices = join(dirname(stagedBin), "THIRD-PARTY-NOTICES.md");
    if (existsSync(stagedNotices)) {
      try {
        copyFileSync(stagedNotices, join(targetDir, "THIRD-PARTY-NOTICES.md"));
      } catch {
        // Non-fatal notices refresh failure.
      }
    }

    if (platform === "linux") {
      chmodSync(stagedBin, 0o755);
      const backupPath = `${execPath}.old`;
      if (existsSync(backupPath)) rmSync(backupPath, { force: true });
      renameSync(execPath, backupPath);
      try {
        renameSync(stagedBin, execPath);
      } catch (err) {
        if (existsSync(backupPath)) renameSync(backupPath, execPath);
        throw err;
      }
      rmSync(backupPath, { force: true });
      log(`Updated scrim-server ${current} -> ${info.version}. Restart the service to run the new binary.`);
      return { status: "updated", from: current, to: info.version, deferredSwap: false };
    }

    const stamp = `${pid}-${Date.now()}`;
    const scriptPath = join(tmpdir(), `scrim-server-swap-${stamp}.ps1`);
    const vbsPath = join(tmpdir(), `scrim-server-swap-${stamp}.vbs`);
    const scriptText = buildWinServerSwapScript({ targetExe: execPath, stagedExe: stagedBin, stagingDir, pid });
    writeFileSync(scriptPath, scriptText, "utf8");
    writeFileSync(vbsPath, buildWinServerLauncherVbs(scriptPath), "utf8");
    const spawnArgs = ["//B", "//NoLogo", vbsPath];
    if (opts.spawnDetached) {
      opts.spawnDetached("wscript.exe", spawnArgs, scriptPath);
    } else {
      const child = spawn("wscript.exe", spawnArgs, { cwd: tmpdir(), detached: true, stdio: "ignore", windowsHide: true });
      child.unref();
    }
    keepStaging = true;
    log(`Staged scrim-server.exe ${current} -> ${info.version}. Completing swap on exit...`);
    return { status: "updated", from: current, to: info.version, deferredSwap: true };
  } catch (err) {
    return { status: "error", message: err instanceof Error ? err.message : String(err) };
  } finally {
    if (stagingDir && !keepStaging) {
      try {
        rmSync(stagingDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}

/** Human-readable `--version` banner for `scrim-server`. */
export const serverVersionBanner = (): string => `scrim-server ${BUILD ? buildLabel(BUILD, true) : `${currentServerVersion()} (dev)`}`;
