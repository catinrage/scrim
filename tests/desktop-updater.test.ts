/**
 * Tests for the cryptographically verified GitHub Release click-to-update desktop auto-updater:
 * 1. Pure core (`desktop/updater-core.ts`): platform assets, release parsing, HTTPS allowlist, `SHA256SUMS.txt`, `canSelfUpdate`, swap scripts.
 * 2. Orchestrator (`desktop/updater.ts`) & IPC (`desktop/bridge.ts`): full state machine, fail-closed hash/redirect/integrity/symlink checks, sender validation.
 * 3. Main Menu footer badge (`src/ui/shell/view.ts`): click-to-update phases vs browser/non-installable link fallback.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHANNEL, serveBridge, type BridgeIpc, type BridgeSender } from "../desktop/bridge";
import { writeInstallIntegrityManifest } from "../desktop/integrity";
import { assertSafeExtractedTree, DesktopUpdater, type DesktopUpdaterOptions, type SpawnDetachedOptions } from "../desktop/updater";
import {
  ALLOWED_DOWNLOAD_HOSTS,
  canSelfUpdate,
  generateSwapScript,
  generateWinLauncherVbs,
  isAllowedDownloadUrl,
  isSafeScriptPath,
  lookupSha256Sum,
  parseReleaseUpdate,
  parseSha256Sums,
  platformAssetName,
  UPDATE_MAX_BYTES,
  type SelfUpdateFs,
} from "../desktop/updater-core";
import { cleanDesktopUpdateState, type DesktopUpdateState } from "../src/client/desktop-api";
import { UPDATE_RELEASES_PAGE, type UpdateNotice } from "../src/client/update-check";
import { formatUpdateBadge } from "../src/ui/shell/view";

const tempDirs: string[] = [];
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const mkTemp = (prefix = "scrim-updater-"): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

const sha256Of = (data: Uint8Array | string): string => createHash("sha256").update(data).digest("hex");

function sampleReleasePayload(over: Record<string, unknown> = {}) {
  return {
    tag_name: "v0.5.0",
    html_url: "https://github.com/catinrage/scrim/releases/tag/v0.5.0",
    draft: false,
    prerelease: false,
    assets: [
      { name: "Scrim-0.5.0-win32-x64.zip", size: 120_000_000, browser_download_url: "https://github.com/catinrage/scrim/releases/download/v0.5.0/Scrim-0.5.0-win32-x64.zip" },
      { name: "Scrim-0.5.0-linux-x64.tar.gz", size: 110_000_000, browser_download_url: "https://github.com/catinrage/scrim/releases/download/v0.5.0/Scrim-0.5.0-linux-x64.tar.gz" },
      { name: "SHA256SUMS.txt", size: 512, browser_download_url: "https://github.com/catinrage/scrim/releases/download/v0.5.0/SHA256SUMS.txt" },
    ],
    ...over,
  };
}

// ---------------------------------------------------------------- 1. Pure Core

describe("updater core: assets, release parsing, HTTPS allowlist, and SHA256SUMS", () => {
  test("resolves supported platform assets and rejects unsupported targets/prereleases", () => {
    expect(platformAssetName("0.5.0", "win32", "x64")).toBe("Scrim-0.5.0-win32-x64.zip");
    expect(platformAssetName("v0.5.0", "linux", "x64")).toBe("Scrim-0.5.0-linux-x64.tar.gz");
    expect(platformAssetName("v0.4.1.1", "win32", "x64")).toBe("Scrim-0.4.1.1-win32-x64.zip");
    expect(platformAssetName("v0.4.1.1", "linux", "x64")).toBe("Scrim-0.4.1.1-linux-x64.tar.gz");
    for (const [ver, os, arch] of [["0.5.0", "darwin", "x64"], ["0.5.0", "linux", "arm64"], ["0.5.0-rc.1", "win32", "x64"], ["bad", "linux", "x64"]] as const) {
      expect(platformAssetName(ver, os, arch)).toBeNull();
    }
  });

  test("enforces strict HTTPS allowlist for GitHub hosts only", () => {
    for (const host of ALLOWED_DOWNLOAD_HOSTS) {
      expect(isAllowedDownloadUrl(`https://${host}/catinrage/scrim/releases/download/v0.5.0/file.zip`)).toBe(true);
    }
    for (const bad of [
      "http://github.com/catinrage/scrim/releases/download/v0.5.0/file.zip",
      "http://objects.githubusercontent.com/file.zip",
      "https://github.com.evil.com/file.zip",
      "https://evil-github.com/file.zip",
      "https://objects.githubusercontent.com.attacker.org/file.zip",
      "https://user:pass@github.com/file.zip",
      "https://github.com:8443/file.zip",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "",
    ]) {
      expect({ bad, allowed: isAllowedDownloadUrl(bad) }).toEqual({ bad, allowed: false });
    }
  });

  test("parses release payload and fails closed on drafts, missing checksums, oversized assets, or untrusted URLs", () => {
    expect(parseReleaseUpdate(sampleReleasePayload(), "win32", "x64")).toEqual({
      version: "0.5.0",
      url: "https://github.com/catinrage/scrim/releases/tag/v0.5.0",
      asset: {
        name: "Scrim-0.5.0-win32-x64.zip",
        size: 120_000_000,
        downloadUrl: "https://github.com/catinrage/scrim/releases/download/v0.5.0/Scrim-0.5.0-win32-x64.zip",
      },
      checksumsUrl: "https://github.com/catinrage/scrim/releases/download/v0.5.0/SHA256SUMS.txt",
    });
    expect(parseReleaseUpdate(sampleReleasePayload(), "linux", "x64")?.asset.name).toBe("Scrim-0.5.0-linux-x64.tar.gz");
    expect(parseReleaseUpdate(sampleReleasePayload({ draft: true }), "win32", "x64")).toBeNull();
    expect(parseReleaseUpdate(sampleReleasePayload({ prerelease: true }), "win32", "x64")).toBeNull();

    const winAsset = { name: "Scrim-0.5.0-win32-x64.zip", size: 1000, browser_download_url: "https://github.com/catinrage/scrim/releases/download/v0.5.0/Scrim-0.5.0-win32-x64.zip" };
    const sumsAsset = { name: "SHA256SUMS.txt", size: 100, browser_download_url: "https://github.com/catinrage/scrim/releases/download/v0.5.0/SHA256SUMS.txt" };
    expect(parseReleaseUpdate(sampleReleasePayload({ assets: [winAsset] }), "win32", "x64")).toBeNull();
    expect(parseReleaseUpdate(sampleReleasePayload({ assets: [{ ...winAsset, browser_download_url: "https://evil.example/Scrim.zip" }, sumsAsset] }), "win32", "x64")).toBeNull();
    expect(parseReleaseUpdate(sampleReleasePayload({ assets: [{ ...winAsset, size: UPDATE_MAX_BYTES + 1 }, sumsAsset] }), "win32", "x64")).toBeNull();
  });

  test("parses SHA256SUMS.txt (space & asterisk) and fails closed on missing, invalid, or conflicting hashes", () => {
    const hashA = "a".repeat(64);
    const hashB = "B".repeat(64);
    const hashC = "c".repeat(64);
    const sums = [
      `${hashA}  Scrim-0.5.0-win32-x64.zip`,
      `${hashB} *Scrim-0.5.0-linux-x64.tar.gz`,
      "short  bad-entry.zip",
      `${hashC}  ../escape.zip`,
      `${hashA}  conflict.zip`,
      `${hashC}  conflict.zip`,
    ].join("\n");

    const parsed = parseSha256Sums(sums);
    expect(parsed.get("Scrim-0.5.0-win32-x64.zip")).toBe(hashA);
    expect(parsed.get("Scrim-0.5.0-linux-x64.tar.gz")).toBe(hashB.toLowerCase());
    expect([parsed.has("bad-entry.zip"), parsed.has("../escape.zip"), parsed.has("conflict.zip")]).toEqual([false, false, false]);
    expect(lookupSha256Sum(sums, "Scrim-0.5.0-win32-x64.zip")).toBe(hashA);
    expect(lookupSha256Sum(sums, "Scrim-0.5.0-linux-x64.tar.gz")).toBe(hashB.toLowerCase());
    expect([lookupSha256Sum(sums, "missing.zip"), lookupSha256Sum(sums, "conflict.zip"), lookupSha256Sum(sums, "../escape.zip")]).toEqual([null, null, null]);
  });
});

// ---------------------------------------------------------------- 2. canSelfUpdate

describe("canSelfUpdate eligibility checks", () => {
  function fakeFs(dirs: string[], files: string[], writable: string[]): SelfUpdateFs {
    const d = new Set(dirs);
    const f = new Set(files);
    const w = new Set(writable);
    return { exists: (p) => d.has(p) || f.has(p), isDirectory: (p) => d.has(p), isWritable: (p) => w.has(p) };
  }

  const baseEnv = {
    isPackaged: true,
    dev: false,
    debugApi: false,
    platform: "win32",
    arch: "x64",
    installDir: "C:\\Users\\Ada\\Scrim",
    fs: fakeFs(["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim"], ["C:\\Users\\Ada\\Scrim\\Scrim.exe"], ["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim"]),
  };

  test("allows packaged release on win32/linux x64 with exe, writable dirs, and no .itch marker", () => {
    expect(canSelfUpdate(baseEnv)).toEqual({ ok: true });
    expect(
      canSelfUpdate({
        isPackaged: true,
        dev: false,
        debugApi: false,
        platform: "linux",
        arch: "x64",
        installDir: "/home/ada/Scrim",
        fs: fakeFs(["/home/ada", "/home/ada/Scrim"], ["/home/ada/Scrim/Scrim"], ["/home/ada", "/home/ada/Scrim"]),
      }),
    ).toEqual({ ok: true });
  });

  test("refuses unpackaged, dev, check builds, unsupported OS/arch, missing exe, read-only dirs, and itch.io installs", () => {
    expect(canSelfUpdate({ ...baseEnv, isPackaged: false }).ok).toBe(false);
    expect(canSelfUpdate({ ...baseEnv, dev: true }).ok).toBe(false);
    expect(canSelfUpdate({ ...baseEnv, debugApi: true }).ok).toBe(false);
    expect(canSelfUpdate({ ...baseEnv, platform: "darwin" }).ok).toBe(false);
    expect(canSelfUpdate({ ...baseEnv, arch: "arm64" }).ok).toBe(false);
    expect(canSelfUpdate({ ...baseEnv, fs: fakeFs(["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim"], [], ["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim"]) }).ok).toBe(false);

    // .itch marker in install dir or parent dir
    expect(
      canSelfUpdate({
        ...baseEnv,
        fs: fakeFs(["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim", "C:\\Users\\Ada\\Scrim\\.itch"], ["C:\\Users\\Ada\\Scrim\\Scrim.exe"], ["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim"]),
      }),
    ).toEqual({ ok: false, reason: expect.stringContaining("itch.io") });
    expect(
      canSelfUpdate({
        ...baseEnv,
        fs: fakeFs(["C:\\Users\\Ada", "C:\\Users\\Ada\\.itch", "C:\\Users\\Ada\\Scrim"], ["C:\\Users\\Ada\\Scrim\\Scrim.exe"], ["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim"]),
      }),
    ).toEqual({ ok: false, reason: expect.stringContaining("itch.io") });

    // Non-writable install dir or parent dir
    expect(canSelfUpdate({ ...baseEnv, fs: fakeFs(["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim"], ["C:\\Users\\Ada\\Scrim\\Scrim.exe"], ["C:\\Users\\Ada"]) }).ok).toBe(false);
    expect(canSelfUpdate({ ...baseEnv, fs: fakeFs(["C:\\Users\\Ada", "C:\\Users\\Ada\\Scrim"], ["C:\\Users\\Ada\\Scrim\\Scrim.exe"], ["C:\\Users\\Ada\\Scrim"]) }).ok).toBe(false);
  });
});

// ---------------------------------------------------------------- 3. Swap Scripts

describe("detached swap-and-relaunch script generation", () => {
  test("generates Windows .ps1 and Linux .sh scripts with PID wait, .old backup, exe check, relaunch, and rollback", () => {
    const win = generateSwapScript({
      platform: "win32",
      pid: 4242,
      installDir: "C:\\Users\\Ada Smith\\Scrim",
      stagedDir: "C:\\Users\\Ada Smith\\AppData\\Roaming\\Scrim\\updates\\v0.5.0\\staged\\Scrim-win32-x64",
      workDir: "C:\\Users\\Ada Smith\\AppData\\Roaming\\Scrim\\updates\\v0.5.0",
      scriptPath: "C:\\Users\\Ada Smith\\AppData\\Roaming\\Scrim\\updates\\apply-update.ps1",
      logPath: "C:\\Users\\Ada Smith\\AppData\\Roaming\\Scrim\\updater.log",
    });
    expect(win.filename).toBe("apply-update.ps1");
    for (const frag of [
      "$targetPid = 4242",
      "$parentDir = 'C:\\Users\\Ada Smith'",
      "$backupDir = 'C:\\Users\\Ada Smith\\Scrim.old'",
      "$logPath = 'C:\\Users\\Ada Smith\\AppData\\Roaming\\Scrim\\updater.log'",
      "[System.Environment]::CurrentDirectory = $parentDir",
      "Set-Location -LiteralPath $parentDir",
      "Get-Process -Id $targetPid",
      "Get-Process -Name $exeBase",
      "Move-Item -LiteralPath $installDir -Destination $backupDir",
      "Move-Item -LiteralPath $stagedDir -Destination $installDir",
      "Test-Path -LiteralPath $exePath -PathType Leaf",
      "Move-Item -LiteralPath $backupDir -Destination $installDir",
      "(New-Object -ComObject Shell.Application).ShellExecute($exePath, '', $installDir, 'open', 1)",
      "Start-Process -FilePath $exePath -WorkingDirectory $installDir -WindowStyle Normal",
    ]) expect(win.content).toContain(frag);

    const vbs = generateWinLauncherVbs("C:\\Users\\Ada Smith\\AppData\\Roaming\\Scrim\\updates\\apply-update.ps1");
    expect(vbs.filename).toBe("apply-update.vbs");
    expect(vbs.content).toContain('CreateObject("WScript.Shell")');
    expect(vbs.content).toContain('apply-update.ps1" & """", 0, False');
    expect(vbs.content).toContain("DeleteFile WScript.ScriptFullName, True");
    expect(() => generateWinLauncherVbs("C:\\Users\\Ada\\bad\"quote\\apply-update.ps1")).toThrow(/Unsafe path/);

    const lin = generateSwapScript({
      platform: "linux",
      pid: 9876,
      installDir: "/home/ada/Scrim",
      stagedDir: "/home/ada/.config/Scrim/updates/v0.5.0/staged/Scrim-linux-x64",
      workDir: "/home/ada/.config/Scrim/updates/v0.5.0",
      scriptPath: "/home/ada/.config/Scrim/updates/apply-update.sh",
      logPath: "/home/ada/.config/Scrim/updater.log",
    });
    expect(lin.filename).toBe("apply-update.sh");
    expect(lin.content.startsWith("#!/bin/sh\n")).toBe(true);
    for (const frag of [
      "TARGET_PID=9876",
      "PARENT_DIR='/home/ada'",
      "BACKUP_DIR='/home/ada/Scrim.old'",
      "LOG_PATH='/home/ada/.config/Scrim/updater.log'",
      'cd "$PARENT_DIR"',
      'kill -0 "$TARGET_PID"',
      'mv "$INSTALL_DIR" "$BACKUP_DIR"',
      'mv "$STAGED_DIR" "$INSTALL_DIR"',
      "restore()",
      'mv "$BACKUP_DIR" "$INSTALL_DIR"',
      'nohup "$EXE_PATH"',
    ]) expect(lin.content).toContain(frag);
  });

  test("rejects control chars, newlines, quotes, metachars, traversal, root dirs, and invalid PIDs", () => {
    for (const p of [
      "/home/ada/Scrim\nrm -rf /",
      "/home/ada/Scrim\r",
      "/home/ada/Scrim\0evil",
      "/home/ada/Scrim' ; id",
      '/home/ada/"Scrim"',
      "/home/ada/$(whoami)",
      "/home/ada/`id`",
      "/home/ada/Scrim|cat",
      "/home/ada/Scrim&echo",
      "/home/ada/../Scrim",
      "relative/Scrim",
      "/",
    ]) {
      expect(isSafeScriptPath(p, "linux") && p !== "/").toBe(false);
      expect(() => generateSwapScript({ platform: "linux", pid: 100, installDir: p, stagedDir: "/tmp/staged", workDir: "/tmp/work", scriptPath: "/tmp/apply.sh" })).toThrow();
    }
    expect(() => generateSwapScript({ platform: "linux", pid: 0, installDir: "/home/ada/Scrim", stagedDir: "/tmp/staged", workDir: "/tmp/work", scriptPath: "/tmp/apply.sh" })).toThrow();
    expect(() => generateSwapScript({ platform: "linux", pid: 100, installDir: "/home/ada/Scrim", stagedDir: "/tmp/staged", workDir: "/tmp/work", scriptPath: "/tmp/apply.sh", logPath: "/tmp/bad'log" })).toThrow();
  });
});

// ---------------------------------------------------------------- 4. End-to-End Orchestrator & IPC

describe("DesktopUpdater state machine, verification, and IPC bridge", () => {
  const hostPlatform = process.platform === "win32" ? "win32" : "linux";
  const hostExe = hostPlatform === "win32" ? "Scrim.exe" : "Scrim";
  const hostServer = hostPlatform === "win32" ? "scrim-server.exe" : "scrim-server";
  const hostDirName = hostPlatform === "win32" ? "Scrim-win32-x64" : "Scrim-linux-x64";
  const hostAssetName = hostPlatform === "win32" ? "Scrim-0.5.0-win32-x64.zip" : "Scrim-0.5.0-linux-x64.tar.gz";

  async function createStagedFixture(rootDir: string, tamperAsar = false): Promise<void> {
    const distDir = join(rootDir, "fake-dist");
    const appDir = join(rootDir, hostDirName);
    const resDir = join(appDir, "resources");
    mkdirSync(distDir, { recursive: true });
    mkdirSync(resDir, { recursive: true });
    writeFileSync(join(distDir, "index.html"), "<html>ok</html>");
    writeFileSync(join(appDir, hostExe), "#!/bin/sh\necho ok\n");
    writeFileSync(join(resDir, "app.asar"), "valid-asar-content-0.5.0");
    writeFileSync(join(resDir, hostServer), "valid-server-content-0.5.0");
    await writeInstallIntegrityManifest(appDir, distDir, "0.5.0 (abcd1234)", hostServer);
    if (tamperAsar) writeFileSync(join(resDir, "app.asar"), "TAMPERED-asar-content-0.5.0");
  }

  function makeMockFetch(opts: { archiveBytes: Uint8Array; checksumOverride?: string; redirectTo?: string }): typeof fetch {
    const name = hostAssetName;
    const assetUrl = `https://github.com/catinrage/scrim/releases/download/v0.5.0/${name}`;
    const cdnUrl = opts.redirectTo ?? `https://objects.githubusercontent.com/github-production-release-asset/${name}`;
    const sumsUrl = "https://github.com/catinrage/scrim/releases/download/v0.5.0/SHA256SUMS.txt";
    const hash = opts.checksumOverride ?? sha256Of(opts.archiveBytes);
    return (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://api.github.com/repos/catinrage/scrim/releases/latest") {
        return new Response(
          JSON.stringify(sampleReleasePayload({ assets: [{ name, size: opts.archiveBytes.byteLength, browser_download_url: assetUrl }, { name: "SHA256SUMS.txt", size: 128, browser_download_url: sumsUrl }] })),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url === assetUrl) return new Response(null, { status: 302, headers: { location: cdnUrl } });
      if (url === cdnUrl) {
        const half = Math.floor(opts.archiveBytes.byteLength / 2);
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(opts.archiveBytes.subarray(0, half));
            c.enqueue(opts.archiveBytes.subarray(half));
            c.close();
          },
        });
        return new Response(stream, { status: 200, headers: { "content-length": String(opts.archiveBytes.byteLength) } });
      }
      if (url === sumsUrl) return new Response(`${hash}  ${name}\n`, { status: 200 });
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;
  }

  function baseUpdaterOpts(root: string, over: Partial<DesktopUpdaterOptions>): DesktopUpdaterOptions {
    const installDir = join(root, "Scrim");
    const userDataDir = join(root, "profile");
    mkdirSync(installDir, { recursive: true });
    writeFileSync(join(installDir, hostExe), "#!/bin/sh\n");
    return {
      currentVersion: "0.4.0",
      isPackaged: true,
      dev: false,
      debugApi: false,
      platform: hostPlatform,
      arch: "x64",
      installDir,
      userDataDir,
      pid: 7777,
      onQuit: () => {},
      log: () => {},
      progressThrottleMs: 0,
      ...over,
    };
  }

  test("runs full state machine: available -> downloading -> verifying -> extracting -> ready -> installing", async () => {
    const root = mkTemp();
    const staleDir = join(root, "profile", "updates", "v0.3.9");
    mkdirSync(staleDir, { recursive: true });
    writeFileSync(join(staleDir, "leftover.tmp"), "stale");

    const spawned: SpawnDetachedOptions[] = [];
    const states: DesktopUpdateState[] = [];
    let quits = 0;
    const updater = new DesktopUpdater(
      baseUpdaterOpts(root, {
        onQuit: () => void quits++,
        fetchFn: makeMockFetch({ archiveBytes: new Uint8Array(4096).fill(0x5a) }),
        extractArchive: async (_archive, dest) => createStagedFixture(dest, false),
        spawnDetached: (req) => void spawned.push(req),
      }),
    );

    updater.cleanupStaleUpdates();
    expect(existsSync(staleDir)).toBe(false);
    expect(updater.state()).toEqual({ phase: "idle", canInstall: true });
    expect(await updater.install()).toBe(false);

    updater.subscribe((s) => states.push(s));
    expect(await updater.download()).toEqual({
      phase: "ready",
      version: "0.5.0",
      url: "https://github.com/catinrage/scrim/releases/tag/v0.5.0",
      percent: 100,
      canInstall: true,
    });

    const phases = states.map((s) => s.phase);
    for (const p of ["checking", "available", "downloading", "verifying", "extracting", "ready"] as const) expect(phases).toContain(p);
    expect(phases.indexOf("available")).toBeLessThan(phases.indexOf("downloading"));
    expect(phases.indexOf("downloading")).toBeLessThan(phases.indexOf("verifying"));
    expect(phases.indexOf("verifying")).toBeLessThan(phases.indexOf("extracting"));
    expect(phases.indexOf("extracting")).toBeLessThan(phases.indexOf("ready"));

    expect(await updater.install()).toBe(true);
    expect(quits).toBe(1);
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.command).toBe(hostPlatform === "win32" ? "wscript.exe" : "/bin/sh");
    if (hostPlatform === "win32") {
      expect(spawned[0]!.args.slice(0, 2)).toEqual(["//B", "//NoLogo"]);
      expect(spawned[0]!.args[2]!.endsWith("apply-update.vbs")).toBe(true);
      expect(readFileSync(spawned[0]!.args[2]!, "utf8")).toContain("apply-update.ps1");
    }
    expect(spawned[0]!.cwd).toBe(root);
    const scriptContent = readFileSync(spawned[0]!.scriptPath, "utf8");
    expect(scriptContent).toContain(hostPlatform === "win32" ? "$targetPid = 7777" : "TARGET_PID=7777");
    expect(scriptContent).toContain(join(root, "profile", "updater.log"));
    expect(updater.state().phase).toBe("installing");
  });

  test("fails closed on SHA-256 mismatch, disallowed redirect host, staged integrity failure, and symlink escape", async () => {
    const root = mkTemp();
    const archiveBytes = new Uint8Array(1024).fill(0x21);

    // 1. SHA-256 mismatch
    let extracted = false;
    const badHash = new DesktopUpdater(
      baseUpdaterOpts(root, {
        fetchFn: makeMockFetch({ archiveBytes, checksumOverride: "0".repeat(64) }),
        extractArchive: async () => void (extracted = true),
      }),
    );
    const hashFail = await badHash.download();
    expect(hashFail.phase).toBe("error");
    expect(hashFail.message).toContain("SHA-256");
    expect([extracted, existsSync(join(root, "profile", "updates", "v0.5.0")), await badHash.install()]).toEqual([false, false, false]);

    // 2. Disallowed redirect host
    const badRedirect = new DesktopUpdater(baseUpdaterOpts(root, { fetchFn: makeMockFetch({ archiveBytes, redirectTo: "https://evil.example/payload.tar.gz" }) }));
    expect(await badRedirect.download()).toMatchObject({ phase: "error", message: expect.stringContaining("untrusted host") });

    // 3. Staged integrity failure (tampered app.asar)
    const badIntegrity = new DesktopUpdater(
      baseUpdaterOpts(root, {
        fetchFn: makeMockFetch({ archiveBytes }),
        extractArchive: async (_archive, dest) => createStagedFixture(dest, true),
      }),
    );
    const integrityFail = await badIntegrity.download();
    expect(integrityFail.phase).toBe("error");
    expect(integrityFail.message).toContain("app.asar");
    expect([existsSync(join(root, "profile", "updates", "v0.5.0")), await badIntegrity.install()]).toEqual([false, false]);

    // 4. Symlink escape check
    const outside = join(root, "outside-secret.txt");
    const staged = join(root, "staged-escape");
    mkdirSync(staged, { recursive: true });
    writeFileSync(outside, "secret");
    symlinkSync(outside, join(staged, "escape-link"));
    await expect(assertSafeExtractedTree(staged)).rejects.toThrow(/escapes/);
  });

  test("bridge enforces sender validation on updater channels and cleanDesktopUpdateState sanitizes payloads", async () => {
    const handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
    const ipc: BridgeIpc = { on: () => {}, handle: (ch, fn) => void handlers.set(ch, fn), remove: (ch) => void handlers.delete(ch) };
    let downloads = 0;
    let installs = 0;
    const release = serveBridge(ipc, {
      origin: "app://scrim/",
      mode: () => "windowed",
      setMode: (m) => m,
      quit: () => {},
      log: () => {},
      updater: {
        state: () => ({ phase: "idle", canInstall: true }),
        download: async () => ({ phase: "ready", version: "0.5.0", canInstall: (downloads++, true) }),
        install: async () => (installs++, true),
      },
    });

    const trusted: BridgeSender = { url: "app://scrim/", main: true };
    const badOrigin: BridgeSender = { url: "https://evil.example/", main: true };
    const subframe: BridgeSender = { url: "app://scrim/frame.html", main: false };

    expect([handlers.get(CHANNEL.updateState)!(badOrigin), handlers.get(CHANNEL.updateState)!(subframe)]).toEqual([null, null]);
    expect(handlers.get(CHANNEL.updateState)!(trusted)).toEqual({ phase: "idle", canInstall: true });
    expect([await handlers.get(CHANNEL.updateDownload)!(badOrigin), await handlers.get(CHANNEL.updateInstall)!(subframe)]).toEqual([null, false]);
    expect([downloads, installs]).toEqual([0, 0]);
    expect(await handlers.get(CHANNEL.updateDownload)!(trusted)).toEqual({ phase: "ready", version: "0.5.0", canInstall: true });
    expect(await handlers.get(CHANNEL.updateInstall)!(trusted)).toBe(true);
    expect([downloads, installs]).toEqual([1, 1]);
    release();
    expect(handlers.size).toBe(0);

    expect(cleanDesktopUpdateState({ phase: "downloading", version: "0.5.0", url: "https://github.com/catinrage/scrim/releases/tag/v0.5.0", percent: 42.4, canInstall: true })).toEqual({
      phase: "downloading",
      version: "0.5.0",
      url: "https://github.com/catinrage/scrim/releases/tag/v0.5.0",
      percent: 42,
      canInstall: true,
    });
    expect([cleanDesktopUpdateState({ phase: "bogus", canInstall: true }), cleanDesktopUpdateState({ phase: "idle", canInstall: "yes" })]).toEqual([null, null]);
    expect(cleanDesktopUpdateState({ phase: "available", version: "0.5.0", url: "https://evil.example/", canInstall: true })?.url).toBeUndefined();
  });
});

// ---------------------------------------------------------------- 5. Shell Footer UI Transitions

describe("Main Menu footer update badge transitions (src/ui/shell/view.ts)", () => {
  const notice: UpdateNotice = { version: "0.5.0", url: "https://github.com/catinrage/scrim/releases/tag/v0.5.0" };

  test("hides when up to date and falls back to release link in browser or when !canInstall", () => {
    expect([formatUpdateBadge(null, null), formatUpdateBadge(null, { phase: "idle", canInstall: true }), formatUpdateBadge(null, { phase: "checking", canInstall: true })]).toEqual([
      { mode: "hidden" },
      { mode: "hidden" },
      { mode: "hidden" },
    ]);
    expect(formatUpdateBadge(notice, null)).toMatchObject({ mode: "link", label: "v0.5.0 available", href: notice.url });
    expect(formatUpdateBadge(notice, { phase: "idle", canInstall: false })).toMatchObject({ mode: "link", label: "v0.5.0 available", href: notice.url });
  });

  test("renders interactive click-to-update control across all desktop updater phases", () => {
    expect(formatUpdateBadge(notice, { phase: "idle", canInstall: true })).toMatchObject({ mode: "button", phase: "available", label: "UPDATE TO v0.5.0", disabled: false, action: "download" });
    expect(formatUpdateBadge(notice, { phase: "downloading", version: "0.5.0", url: notice.url, percent: 42, canInstall: true })).toMatchObject({ mode: "button", phase: "downloading", label: "DOWNLOADING v0.5.0 · 42%", disabled: true, action: null });
    expect(formatUpdateBadge(notice, { phase: "verifying", version: "0.5.0", url: notice.url, canInstall: true })).toMatchObject({ mode: "button", phase: "verifying", label: "VERIFYING v0.5.0…", disabled: true, action: null });
    expect(formatUpdateBadge(notice, { phase: "extracting", version: "0.5.0", url: notice.url, canInstall: true })).toMatchObject({ mode: "button", phase: "extracting", label: "PREPARING v0.5.0…", disabled: true, action: null });
    expect(formatUpdateBadge(notice, { phase: "ready", version: "0.5.0", url: notice.url, percent: 100, canInstall: true })).toMatchObject({ mode: "button", phase: "ready", label: "RESTART TO UPDATE (v0.5.0)", disabled: false, action: "install" });
    expect(formatUpdateBadge(notice, { phase: "installing", version: "0.5.0", url: notice.url, canInstall: true })).toMatchObject({ mode: "button", phase: "installing", label: "RESTARTING…", disabled: true, action: null });
    expect(formatUpdateBadge(notice, { phase: "error", version: "0.5.0", url: notice.url, message: "Checksum mismatch", canInstall: true })).toMatchObject({ mode: "button", phase: "error", label: "UPDATE FAILED — RETRY", disabled: false, action: "download", title: "Checksum mismatch" });
    expect(formatUpdateBadge(notice, { phase: "error", message: "Install directory is not writable.", canInstall: false })).toMatchObject({ mode: "link", phase: "error", label: "UPDATE FAILED — RETRY", href: notice.url, title: "Install directory is not writable." });
    expect(formatUpdateBadge(null, { phase: "error", message: "Offline", canInstall: false })).toMatchObject({ mode: "link", phase: "error", label: "UPDATE FAILED — RETRY", href: UPDATE_RELEASES_PAGE, title: "Offline" });
  });
});
