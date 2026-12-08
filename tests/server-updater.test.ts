/**
 * Dedicated server CLI self-updater tests (`server/updater.ts`, `server/config.ts`):
 * version parsing/comparison (4-segment & legacy 3-segment), strict GitHub HTTPS allowlist,
 * SHA256SUMS.txt verification, standalone binary detection, Linux atomic swap, Windows detached
 * swap script generation, symlink escape rejection, and CLI flag parsing.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "../server/config";
import {
  ALLOWED_SERVER_UPDATE_HOSTS,
  assertSafeServerTree,
  buildWinServerLauncherVbs,
  buildWinServerSwapScript,
  checkServerUpdate,
  compareServerVersion,
  isAllowedServerUpdateUrl,
  isNewerServerVersion,
  isStandaloneServerBinary,
  parseServerRelease,
  parseServerSha256Sums,
  parseServerVersion,
  runServerUpdate,
  serverAssetName,
} from "../server/updater";

const sha256Hex = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function mkTemp(): string {
  const dir = mkdtempSync(join(tmpdir(), "scrim-srv-updater-"));
  temps.push(dir);
  return dir;
}

function sampleRelease(ver = "0.4.2.0", platform: "linux" | "win32" = "linux", size = 1024) {
  const name = serverAssetName(ver, platform, "x64")!;
  const assetUrl = `https://github.com/catinrage/scrim/releases/download/v${ver}/${name}`;
  const sumsUrl = `https://github.com/catinrage/scrim/releases/download/v${ver}/SHA256SUMS.txt`;
  return {
    tag_name: `v${ver}`,
    html_url: `https://github.com/catinrage/scrim/releases/tag/v${ver}`,
    draft: false,
    prerelease: false,
    assets: [
      { name, size, browser_download_url: assetUrl },
      { name: "SHA256SUMS.txt", size: 256, browser_download_url: sumsUrl },
    ],
  };
}

describe("server updater parsing, allowlist, and CLI flags", () => {
  test("parses --version, -v, --check-update, and --update flags cleanly", () => {
    expect(parseArgs(["--version"])).toMatchObject({ version: true, checkUpdate: false, update: false, errors: [] });
    expect(parseArgs(["-v"])).toMatchObject({ version: true, errors: [] });
    expect(parseArgs(["--check-update"])).toMatchObject({ checkUpdate: true, update: false, errors: [] });
    expect(parseArgs(["--update"])).toMatchObject({ update: true, checkUpdate: false, errors: [] });
  });

  test("parses and compares 4-segment and legacy 3-segment versions and resolves server asset names", () => {
    expect(compareServerVersion(parseServerVersion("0.4.1")!, parseServerVersion("0.4.1.0")!)).toBe(0);
    expect(isNewerServerVersion("0.4.1.2", "0.4.1.1")).toBe(true);
    expect(isNewerServerVersion("0.4.1.1", "0.4.1")).toBe(true);
    expect(isNewerServerVersion("0.4.1.0", "0.4.1")).toBe(false);
    expect(serverAssetName("v0.4.1.2", "linux", "x64")).toBe("scrim-server-0.4.1.2-linux-x64.tar.gz");
    expect(serverAssetName("v0.4.1.2", "win32", "x64")).toBe("scrim-server-0.4.1.2-win32-x64.zip");
    expect(serverAssetName("v0.4.1", "linux", "x64")).toBe("scrim-server-0.4.1-linux-x64.tar.gz");
    expect(serverAssetName("v0.4.1.2-rc.1", "linux", "x64")).toBeNull();
    expect(serverAssetName("v0.4.1.2", "darwin", "x64")).toBeNull();
    expect(serverAssetName("v0.4.1.2", "linux", "arm64")).toBeNull();
  });

  test("enforces strict GitHub HTTPS allowlist and SHA256SUMS parsing", () => {
    for (const host of ALLOWED_SERVER_UPDATE_HOSTS) {
      expect(isAllowedServerUpdateUrl(`https://${host}/catinrage/scrim/releases/latest`)).toBe(true);
    }
    for (const bad of ["http://github.com/a", "https://evil.example/a", "https://github.com.evil.example/a", "https://user:pass@github.com/a"]) {
      expect(isAllowedServerUpdateUrl(bad)).toBe(false);
    }
    const h1 = "a".repeat(64);
    const h2 = "b".repeat(64);
    const parsed = parseServerSha256Sums(
      `${h1}  scrim-server-0.4.2.0-linux-x64.tar.gz\n${h2} *scrim-server-0.4.2.0-win32-x64.zip\n${h1}  ../escape.tar.gz\n`,
    );
    expect(parsed.get("scrim-server-0.4.2.0-linux-x64.tar.gz")).toBe(h1);
    expect(parsed.get("scrim-server-0.4.2.0-win32-x64.zip")).toBe(h2);
    expect(parsed.has("../escape.tar.gz")).toBe(false);
    expect(parseServerRelease(sampleRelease("0.4.2.0", "linux", 2048), "linux", "x64")?.asset?.name).toBe("scrim-server-0.4.2.0-linux-x64.tar.gz");
  });

  test("detects standalone binaries vs bun source runs and validates Windows swap scripts", () => {
    expect(isStandaloneServerBinary("/opt/scrim/scrim-server", "linux")).toBe(true);
    expect(isStandaloneServerBinary("/usr/local/bin/bun", "linux")).toBe(false);
    expect(isStandaloneServerBinary("C:\\Scrim\\scrim-server.exe", "win32")).toBe(true);
    expect(isStandaloneServerBinary("C:\\Users\\a\\.bun\\bin\\bun.exe", "win32")).toBe(false);

    const ps1 = buildWinServerSwapScript({
      targetExe: "C:\\Scrim\\scrim-server.exe",
      stagedExe: "C:\\Temp\\staged\\scrim-server.exe",
      stagingDir: "C:\\Temp\\staged",
      pid: 4242,
    });
    expect(ps1).toContain("$targetPid = 4242");
    expect(ps1).toContain(".old");
    const vbs = buildWinServerLauncherVbs("C:\\Temp\\scrim-server-swap.ps1");
    expect(vbs).toContain('CreateObject("WScript.Shell")');
    expect(vbs).toContain('scrim-server-swap.ps1" & """", 0, False');
    expect(() => buildWinServerLauncherVbs("C:\\Temp\\bad\"quote.ps1")).toThrow(/Unsafe Windows path/);
    expect(() =>
      buildWinServerSwapScript({
        targetExe: "C:\\Scrim\\bad'quote\\scrim-server.exe",
        stagedExe: "C:\\Temp\\staged\\scrim-server.exe",
        stagingDir: "C:\\Temp\\staged",
        pid: 4242,
      }),
    ).toThrow(/Unsafe Windows path/);
  });
});

describe("checkServerUpdate and runServerUpdate end-to-end", () => {
  const hostPlatform = process.platform === "win32" ? "win32" : "linux";
  const hostExe = hostPlatform === "win32" ? "scrim-server.exe" : "scrim-server";

  function mockFetchFor(opts: {
    version?: string;
    archiveBytes: Uint8Array;
    checksumOverride?: string;
    redirectTo?: string;
  }): typeof fetch {
    const version = opts.version ?? "0.4.2.0";
    const name = serverAssetName(version, hostPlatform, "x64")!;
    const assetUrl = `https://github.com/catinrage/scrim/releases/download/v${version}/${name}`;
    const cdnUrl = opts.redirectTo ?? `https://objects.githubusercontent.com/assets/${name}`;
    const sumsUrl = `https://github.com/catinrage/scrim/releases/download/v${version}/SHA256SUMS.txt`;
    const hash = opts.checksumOverride ?? sha256Hex(opts.archiveBytes);

    return (async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url === "https://api.github.com/repos/catinrage/scrim/releases/latest") {
        return new Response(JSON.stringify(sampleRelease(version, hostPlatform, opts.archiveBytes.byteLength)), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === assetUrl) return new Response(null, { status: 302, headers: { location: cdnUrl } });
      if (url === cdnUrl) return new Response(new Uint8Array(opts.archiveBytes), { status: 200 });
      if (url === sumsUrl) return new Response(`${hash}  ${name}\n`, { status: 200 });
      return new Response("not found", { status: 404 });
    }) as unknown as typeof fetch;
  }

  test("checkServerUpdate reports available and up-to-date states", async () => {
    const bytes = new Uint8Array(128).fill(0x41);
    const avail = await checkServerUpdate({
      currentVersion: "0.4.1.2",
      platform: hostPlatform,
      arch: "x64",
      fetchFn: mockFetchFor({ version: "0.4.2.0", archiveBytes: bytes }),
    });
    expect(avail).toEqual({
      status: "available",
      current: "0.4.1.2",
      latest: "0.4.2.0",
      url: "https://github.com/catinrage/scrim/releases/tag/v0.4.2.0",
    });

    const same = await checkServerUpdate({
      currentVersion: "0.4.2.0",
      platform: hostPlatform,
      arch: "x64",
      fetchFn: mockFetchFor({ version: "0.4.2.0", archiveBytes: bytes }),
    });
    expect(same).toEqual({ status: "up-to-date", current: "0.4.2.0", latest: "0.4.2.0" });
  });

  test("runServerUpdate refuses bun source runs, fails closed on bad SHA-256 / bad redirect / symlinks, and swaps standalone binary", async () => {
    const dir = mkTemp();
    const archiveBytes = new Uint8Array(256).fill(0x55);

    // 1. Source checkout refusal
    const srcRes = await runServerUpdate({
      currentVersion: "0.4.1.2",
      platform: hostPlatform,
      arch: "x64",
      execPath: join(dir, hostPlatform === "win32" ? "bun.exe" : "bun"),
      fetchFn: mockFetchFor({ archiveBytes }),
      log: () => {},
    });
    expect(srcRes).toMatchObject({ status: "error", message: expect.stringContaining("source checkout") });

    const exePath = join(dir, hostExe);
    writeFileSync(exePath, "OLD_BINARY_0.4.1.2");

    // 2. SHA-256 mismatch fails closed without touching binary
    const badHash = await runServerUpdate({
      currentVersion: "0.4.1.2",
      platform: hostPlatform,
      arch: "x64",
      execPath: exePath,
      fetchFn: mockFetchFor({ archiveBytes, checksumOverride: "0".repeat(64) }),
      log: () => {},
    });
    expect(badHash).toMatchObject({ status: "error", message: expect.stringContaining("SHA-256 mismatch") });
    expect(readFileSync(exePath, "utf8")).toBe("OLD_BINARY_0.4.1.2");

    // 3. Untrusted redirect host fails closed
    const badRedir = await runServerUpdate({
      currentVersion: "0.4.1.2",
      platform: hostPlatform,
      arch: "x64",
      execPath: exePath,
      fetchFn: mockFetchFor({ archiveBytes, redirectTo: "https://evil.example/server.tar.gz" }),
      log: () => {},
    });
    expect(badRedir).toMatchObject({ status: "error", message: expect.stringContaining("untrusted host") });

    // 4. Symlink escape fails closed
    const outside = join(dir, "outside.txt");
    const stagedBad = join(dir, "bad-tree");
    mkdirSync(stagedBad, { recursive: true });
    writeFileSync(outside, "nope");
    symlinkSync(outside, join(stagedBad, "link"));
    expect(() => assertSafeServerTree(stagedBad)).toThrow(/Symlink rejected/);

    // 5. Happy path swap
    const spawned: string[] = [];
    const ok = await runServerUpdate({
      currentVersion: "0.4.1.2",
      platform: hostPlatform,
      arch: "x64",
      execPath: exePath,
      pid: 9001,
      fetchFn: mockFetchFor({ version: "0.4.2.0", archiveBytes }),
      extractArchive: async (_archive, dest) => {
        const sub = join(dest, `scrim-server-0.4.2.0-${hostPlatform}-x64`);
        mkdirSync(sub, { recursive: true });
        writeFileSync(join(sub, hostExe), "NEW_BINARY_0.4.2.0");
        writeFileSync(join(sub, "THIRD-PARTY-NOTICES.md"), "NOTICES_0.4.2.0");
      },
      spawnDetached: (_cmd, _args, scriptPath) => {
        spawned.push(scriptPath);
      },
      log: () => {},
    });
    expect(ok).toEqual({
      status: "updated",
      from: "0.4.1.2",
      to: "0.4.2.0",
      deferredSwap: hostPlatform === "win32",
    });
    expect(readFileSync(join(dir, "THIRD-PARTY-NOTICES.md"), "utf8")).toBe("NOTICES_0.4.2.0");
    if (hostPlatform === "linux") {
      expect(readFileSync(exePath, "utf8")).toBe("NEW_BINARY_0.4.2.0");
      expect(existsSync(`${exePath}.old`)).toBe(false);
    } else {
      expect(spawned).toHaveLength(1);
      expect(readFileSync(spawned[0]!, "utf8")).toContain("$targetPid = 9001");
      rmSync(spawned[0]!, { force: true });
    }
  });
});
