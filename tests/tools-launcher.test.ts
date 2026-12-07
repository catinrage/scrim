/**
 * Two-App Desktop Split (Scrim vs. Scrim Tools) tests:
 * 1. `--tools` CLI option parsing (accepted in release & dev builds) and `startUrl` `?tools=1` generation.
 * 2. Safe Tools project I/O (`AddonFolder.readProject`, `writeProjectFile`, `projectDir`, starter `scrim.d.ts`):
 *    allowlisted paths, JSON schema validation, 4 MB cap, and strict path-traversal / symlink rejection.
 * 3. `ToolsBridge` IPC origin gating, payload sanitization, rate limiting, and non-tools refusal (`desktop/bridge.ts`,
 *    `src/client/desktop-api.ts`, `src/client/desktop-bridge.ts`).
 * 4. `ToolsLauncher` (`desktop/tools-launch.ts`) server + live `Scrim.exe` spawn/stop lifecycle with mocked processes.
 * 5. Clean player client menu (`src/ui/shell/view.ts`) and desktop install/launcher split.
 */
import { afterEach, describe, expect, test } from "bun:test";
import * as nodeFs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AddonFolder, createAddonPackage, nodeAddonFs } from "../desktop/addons";
import { APP_ORIGIN, parseArgs, startUrl, TOOLS_APP_ID, TOOLS_LINUX_LAUNCHER, TOOLS_NAME, TOOLS_TITLE, TOOLS_WIN_LAUNCHER } from "../desktop/args";
import { CHANNEL, serveBridge, TOOLS_LAUNCH_GAP_MS, type BridgeIpc, type BridgeSender, type ToolsKeeper } from "../desktop/bridge";
import { TOOLS_ARG } from "../desktop/channels";
import type { HostChild } from "../desktop/host";
import { testClientArgs, testServerArgs, ToolsLauncher, type ToolsClientChild } from "../desktop/tools-launch";
import { failedLine, listeningLine } from "../server/announce";
import {
  cleanLaunchTestRequest,
  cleanLaunchTestResult,
  cleanTestGameStatus,
  cleanToolsProjectPath,
  TOOLS_FILE_BYTES_MOST,
  type DesktopBridge,
  type LaunchTestRequest,
  type TestGameStatus,
} from "../src/client/desktop-api";
import { canUseTools, toolsBridge } from "../src/client/desktop-bridge";
import { DUST_YARD } from "../src/maps/dust-yard";
import { serializeMapDef } from "../src/maps/json-map";

const tempDirs: string[] = [];
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

// ---------------------------------------------------------------- 1. --tools CLI flag & startUrl

describe("1. --tools CLI flag & startUrl (desktop/args.ts)", () => {
  test("accepts --tools in both release (debug: false) and debug builds and appends tools=1 to startUrl", () => {
    const rel = parseArgs(["--tools"], { debug: false });
    expect(rel.tools).toBe(true);
    expect(rel.errors).toEqual([]);
    expect(startUrl(rel)).toBe(`${APP_ORIGIN}/?tools=1`);

    const dev = parseArgs(["--dev", "--tools"], { debug: true });
    expect(dev.tools).toBe(true);
    expect(dev.errors).toEqual([]);
    expect(startUrl(dev)).toBe("http://localhost:4433/?tools=1");

    const withQuery = parseArgs(["--dev=http://localhost:4433/?ai=0", "--query=project=arena", "--tools"], { debug: true });
    expect(startUrl(withQuery)).toBe("http://localhost:4433/?ai=0&project=arena&tools=1");

    // Does not duplicate tools=1 if already present in query.
    expect(startUrl(parseArgs(["--query=tools=1", "--tools"], { debug: false }))).toBe(`${APP_ORIGIN}/?tools=1`);

    // Explicit false disables tools; bad value produces a clean error.
    expect(parseArgs(["--tools=false"], { debug: false })).toMatchObject({ tools: false, errors: [] });
    expect(parseArgs(["--tools=0"], { debug: false })).toMatchObject({ tools: false, errors: [] });
    const bad = parseArgs(["--tools=hammer"], { debug: false });
    expect(bad.tools).toBe(false);
    expect(bad.errors.length).toBe(1);
    expect(bad.errors[0]).toContain("--tools");

    // Constants match the desktop split contract.
    expect([TOOLS_NAME, TOOLS_TITLE, TOOLS_APP_ID, TOOLS_WIN_LAUNCHER, TOOLS_LINUX_LAUNCHER]).toEqual([
      "Scrim Tools",
      "Scrim Tools · Hammer",
      "scrim.tools",
      "Scrim-Tools.cmd",
      "Scrim-Tools",
    ]);
  });
});

// ---------------------------------------------------------------- 2. Project I/O & traversal/symlink rejection

describe("2. Tools project I/O validation, traversal & symlink rejection (desktop/addons.ts)", () => {
  test("createAddonPackage writes starter scrim.d.ts and readProject / writeProjectFile round-trip allowlisted files", () => {
    const root = makeTempDir("scrim-tools-io-");
    const addonsDir = join(root, "addons");
    mkdirSync(addonsDir);
    const fs = nodeAddonFs(nodeFs);
    const created = createAddonPackage(
      addonsDir,
      { id: "neon-brawl", title: "Neon Brawl", baseMode: "tdm", baseMap: "dust-yard", author: "Ada" },
      fs,
      join,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Full generated scrim.d.ts + tsconfig.json are written for IDE autocomplete; data/teams.json remains optional.
    expect(existsSync(join(created.dir, "scrim.d.ts"))).toBe(true);
    const dts = readFileSync(join(created.dir, "scrim.d.ts"), "utf8");
    expect(dts).toContain('declare module "scrim"');
    expect(dts).toContain("export class Player");
    expect(dts).toContain("export const bot:");
    expect(dts).toContain("export interface ScrimEvents");
    expect(existsSync(join(created.dir, "tsconfig.json"))).toBe(true);
    const tsconfig = JSON.parse(readFileSync(join(created.dir, "tsconfig.json"), "utf8"));
    expect(tsconfig.include).toEqual(["scrim.d.ts", "scripts/**/*.ts"]);
    expect(existsSync(join(created.dir, "data", "teams.json"))).toBe(false);

    // Opening an existing package upgrades an outdated scrim.d.ts without overwriting a customized tsconfig.json.
    nodeFs.writeFileSync(join(created.dir, "scrim.d.ts"), "// outdated stub\n", "utf8");
    const customTsconfig = JSON.stringify({ ...tsconfig, compilerOptions: { ...tsconfig.compilerOptions, strict: false } }, null, 2);
    nodeFs.writeFileSync(join(created.dir, "tsconfig.json"), customTsconfig, "utf8");

    const folder = new AddonFolder(addonsDir, fs, join, (c) => c);
    expect(folder.projectDir("neon-brawl")).toBe(created.dir);
    expect(folder.projectDir("../escape")).toBeNull();
    expect(folder.projectDir("missing-pkg")).toBeNull();

    const proj = folder.readProject("neon-brawl");
    expect(proj).not.toBeNull();
    expect(readFileSync(join(created.dir, "scrim.d.ts"), "utf8")).toContain("export class Player");
    expect(readFileSync(join(created.dir, "tsconfig.json"), "utf8")).toBe(customTsconfig);
    expect(proj!.id).toBe("neon-brawl");
    expect(proj!.dir).toBe(created.dir);
    expect(proj!.mapPath).toBe("maps/main.scrimmap.json");
    expect(proj!.mapJson).toBeDefined();
    expect(proj!.attributesJson).toBeDefined();
    expect(proj!.teamsJson).toBeUndefined();
    expect(proj!.scripts).toEqual(["scripts/main.ts"]);

    // Write valid updates to all allowlisted categories.
    const nextManifest = JSON.stringify({ ...JSON.parse(proj!.manifestJson), title: "Neon Brawl v2", data: { attributes: "data/attributes.json", teams: "data/teams.json" } }, null, 2);
    expect(folder.writeProjectFile("neon-brawl", "scrim.json", nextManifest)).toEqual({ ok: true });

    const nextMap = JSON.stringify({ ...serializeMapDef(DUST_YARD), id: "neon-brawl-map", name: "Neon Arena" });
    expect(folder.writeProjectFile("neon-brawl", "maps/main.scrimmap.json", nextMap)).toEqual({ ok: true });

    const nextAttrs = JSON.stringify({ player: { maxHp: 150 }, rules: { respawnDelay: 2 } }, null, 2);
    expect(folder.writeProjectFile("neon-brawl", "data/attributes.json", nextAttrs)).toEqual({ ok: true });

    const nextTeams = JSON.stringify([{ index: 0, name: "Neon", shortName: "NEO", color: "#00ffcc" }], null, 2);
    expect(folder.writeProjectFile("neon-brawl", "data/teams.json", nextTeams)).toEqual({ ok: true });

    expect(folder.writeProjectFile("neon-brawl", "scripts/bonus.js", "export const bonus = 1;\n")).toEqual({ ok: true });

    const updated = folder.readProject("neon-brawl")!;
    expect(JSON.parse(updated.manifestJson).title).toBe("Neon Brawl v2");
    expect(JSON.parse(updated.mapJson!).name).toBe("Neon Arena");
    expect(JSON.parse(updated.attributesJson!).player.maxHp).toBe(150);
    expect(JSON.parse(updated.teamsJson!)[0].name).toBe("Neon");
    expect(updated.scripts).toEqual(["scripts/bonus.js", "scripts/main.ts"]);
  });

  test("writeProjectFile strictly rejects traversal, absolute paths, non-allowlisted files, symlinks, >4MB payloads, and bad JSON", () => {
    const root = makeTempDir("scrim-tools-sec-");
    const addonsDir = join(root, "addons");
    mkdirSync(addonsDir);
    const fs = nodeAddonFs(nodeFs);
    const created = createAddonPackage(
      addonsDir,
      { id: "safe-pkg", title: "Safe Pkg", baseMode: "tdm", baseMap: "dust-yard" },
      fs,
      join,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const folder = new AddonFolder(addonsDir, fs, join, (c) => c);

    // Path allowlist & traversal rejections.
    for (const badPath of [
      "../escape.json",
      "maps/../scrim.json",
      "maps/a..b.scrimmap.json",
      "/etc/passwd",
      "C:\\Windows\\win.ini",
      "scripts\\main.ts",
      "scripts/evil.exe",
      "scripts/evil.json",
      "data/other.json",
      "evil.ts",
      "README.md",
      "scrim.d.ts",
      "assets/icon.png",
      "scripts/a/b/c/d/too-deep.ts",
    ]) {
      expect(cleanToolsProjectPath(badPath)).toBeNull();
      expect(folder.writeProjectFile("safe-pkg", badPath, "{}").ok).toBe(false);
    }

    // Invalid JSON / schema rejections (must NOT corrupt existing files on disk).
    const beforeManifest = readFileSync(join(created.dir, "scrim.json"), "utf8");
    expect(folder.writeProjectFile("safe-pkg", "scrim.json", "{not-json").ok).toBe(false);
    expect(folder.writeProjectFile("safe-pkg", "scrim.json", '{"title":"X","__proto__":{"polluted":1}}').ok).toBe(false);
    expect(folder.writeProjectFile("safe-pkg", "maps/main.scrimmap.json", '{"version":1}').ok).toBe(false);
    expect(folder.writeProjectFile("safe-pkg", "data/attributes.json", '{"player":{"maxHp":999999}}').ok).toBe(false);
    expect(folder.writeProjectFile("safe-pkg", "data/teams.json", '[{"color":"not-hex"}]').ok).toBe(false);
    expect(readFileSync(join(created.dir, "scrim.json"), "utf8")).toBe(beforeManifest);

    // >4MB payload rejection.
    const huge = "a".repeat(TOOLS_FILE_BYTES_MOST + 1);
    expect(folder.writeProjectFile("safe-pkg", "scripts/main.ts", huge).ok).toBe(false);

    // Symlink rejections: file symlink, dangling symlink, directory symlink, and symlinked project root.
    const outside = join(root, "outside.ts");
    writeFileSync(outside, "ORIGINAL");
    symlinkSync(outside, join(created.dir, "scripts", "linked.ts"));
    symlinkSync(join(root, "nonexistent.ts"), join(created.dir, "scripts", "dangling.ts"));
    expect(folder.writeProjectFile("safe-pkg", "scripts/linked.ts", "OVERWRITTEN").ok).toBe(false);
    expect(folder.writeProjectFile("safe-pkg", "scripts/dangling.ts", "OVERWRITTEN").ok).toBe(false);
    expect(readFileSync(outside, "utf8")).toBe("ORIGINAL");

    const outsideDir = join(root, "outside-scripts");
    mkdirSync(outsideDir);
    symlinkSync(outsideDir, join(created.dir, "scripts", "sublink"));
    expect(folder.writeProjectFile("safe-pkg", "scripts/sublink/evil.ts", "OVERWRITTEN").ok).toBe(false);

    symlinkSync(created.dir, join(addonsDir, "symlink-pkg"));
    expect(folder.projectDir("symlink-pkg")).toBeNull();
    expect(folder.readProject("symlink-pkg")).toBeNull();
    expect(folder.writeProjectFile("symlink-pkg", "scripts/main.ts", "x").ok).toBe(false);
  });
});

// ---------------------------------------------------------------- 3. ToolsBridge IPC origin & payload sanitization

class FakeIpc implements BridgeIpc {
  readonly listeners = new Map<string, (sender: BridgeSender, ...args: unknown[]) => void>();
  readonly handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
  on(channel: string, listener: (sender: BridgeSender, ...args: unknown[]) => void): void {
    this.listeners.set(channel, listener);
  }
  handle(channel: string, handler: (sender: BridgeSender, ...args: unknown[]) => unknown): void {
    this.handlers.set(channel, handler);
  }
  remove(channel: string): void {
    this.listeners.delete(channel);
    this.handlers.delete(channel);
  }
  invoke(channel: string, sender: BridgeSender, ...args: unknown[]): unknown {
    const h = this.handlers.get(channel);
    if (!h) throw new Error(`no handler for ${channel}`);
    return h(sender, ...args);
  }
}

describe("3. ToolsBridge IPC origin gating & payload sanitization (desktop/bridge.ts, desktop-api.ts, desktop-bridge.ts)", () => {
  const PAGE: BridgeSender = { url: "app://scrim/?tools=1", main: true };
  const EVIL: BridgeSender = { url: "https://evil.example/?tools=1", main: true };
  const SUBFRAME: BridgeSender = { url: "app://scrim/?tools=1", main: false };

  test("sanitizes LaunchTestRequest, LaunchTestResult, and TestGameStatus payloads", () => {
    expect(cleanLaunchTestRequest({ addon: "arena-duel", mode: "tdm", bots: "3v3" })).toEqual({ addon: "arena-duel", mode: "tdm", bots: "3v3" });
    expect(cleanLaunchTestRequest({ addon: "arena-duel" })).toEqual({ addon: "arena-duel" });
    for (const bad of [
      null,
      {},
      { addon: "../escape" },
      { addon: "arena-duel", mode: "--exec=1" },
      { addon: "arena-duel", bots: "99v99" },
      { addon: "arena-duel", bots: "3v3;rm" },
    ]) {
      expect(cleanLaunchTestRequest(bad)).toBeNull();
    }

    expect(cleanLaunchTestResult({ ok: true, port: 51234, pid: 4242 })).toEqual({ ok: true, port: 51234, pid: 4242 });
    expect(cleanLaunchTestResult({ ok: false, error: "boom" })).toEqual({ ok: false, error: "boom" });
    expect(cleanLaunchTestResult({ ok: true, port: 0, pid: 1 })).toBeNull();

    expect(cleanTestGameStatus({ running: true, addon: "arena-duel", port: 4477, message: "Testing\nnow" })).toEqual({
      running: true,
      addon: "arena-duel",
      port: 4477,
      message: "Testing now",
    });
    expect(cleanTestGameStatus({ running: "yes" })).toBeNull();
    expect(cleanTestGameStatus({ running: true, addon: "../bad" })).toBeNull();
  });

  test("bridge refuses tools IPC when not in --tools mode, enforces origin/frame checks, and rate-limits launchTestGame", async () => {
    // Player Scrim.exe (no `tools` wired): every tools channel is refused cleanly.
    const playerIpc = new FakeIpc();
    const releasePlayer = serveBridge(playerIpc, {
      origin: "app://scrim/",
      mode: () => "windowed",
      setMode: (m) => m,
      quit: () => {},
      log: () => {},
    });
    expect(await playerIpc.invoke(CHANNEL.toolsReadProject, PAGE, "arena-duel")).toBeNull();
    expect(await playerIpc.invoke(CHANNEL.toolsWriteFile, PAGE, "arena-duel", "scripts/main.ts", "x")).toMatchObject({ ok: false });
    expect(await playerIpc.invoke(CHANNEL.toolsRevealProject, PAGE, "arena-duel")).toBe(false);
    expect(await playerIpc.invoke(CHANNEL.toolsLaunchTest, PAGE, { addon: "arena-duel" })).toMatchObject({ ok: false });
    releasePlayer();

    // Scrim Tools (`tools` wired): enforces origin, sanitizes inputs, rate-limits launches, cleans up on release.
    const ipc = new FakeIpc();
    const calls: string[] = [];
    let clock = 1000;
    const keeper: ToolsKeeper = {
      readProject: (name) => {
        calls.push(`read:${name}`);
        return { id: name, dir: `/addons/${name}`, manifestJson: "{}", scripts: ["scripts/main.ts"] };
      },
      writeProjectFile: (name, rel) => {
        calls.push(`write:${name}:${rel}`);
        return { ok: true };
      },
      revealProject: (name) => {
        calls.push(`reveal:${name}`);
        return true;
      },
      launchTestGame: async (req) => {
        calls.push(`launch:${req.addon}`);
        return { ok: true, port: 45123, pid: 9001 };
      },
      stopTestGame: () => {
        calls.push("stop");
      },
    };
    const release = serveBridge(ipc, {
      origin: "app://scrim/",
      mode: () => "windowed",
      setMode: (m) => m,
      quit: () => {},
      log: () => {},
      now: () => clock,
      tools: keeper,
    });

    // Wrong origin and subframe are refused.
    for (const badSender of [EVIL, SUBFRAME]) {
      expect(await ipc.invoke(CHANNEL.toolsReadProject, badSender, "arena-duel")).toBeNull();
      expect(await ipc.invoke(CHANNEL.toolsWriteFile, badSender, "arena-duel", "scripts/main.ts", "x")).toMatchObject({ ok: false });
      expect(await ipc.invoke(CHANNEL.toolsRevealProject, badSender, "arena-duel")).toBe(false);
      expect(await ipc.invoke(CHANNEL.toolsLaunchTest, badSender, { addon: "arena-duel" })).toMatchObject({ ok: false });
    }
    expect(calls).toEqual([]);

    // Valid calls from main frame of app://scrim succeed; traversal arguments are dropped before reaching keeper.
    expect(await ipc.invoke(CHANNEL.toolsReadProject, PAGE, "arena-duel")).toMatchObject({ id: "arena-duel" });
    expect(await ipc.invoke(CHANNEL.toolsReadProject, PAGE, "../bad")).toBeNull();
    expect(await ipc.invoke(CHANNEL.toolsWriteFile, PAGE, "arena-duel", "../bad.ts", "x")).toMatchObject({ ok: false });
    expect(await ipc.invoke(CHANNEL.toolsWriteFile, PAGE, "arena-duel", "scripts/main.ts", "export {};")).toEqual({ ok: true });
    expect(await ipc.invoke(CHANNEL.toolsRevealProject, PAGE, "arena-duel")).toBe(true);

    // Rate-limited test launch.
    expect(await ipc.invoke(CHANNEL.toolsLaunchTest, PAGE, { addon: "arena-duel" })).toEqual({ ok: true, port: 45123, pid: 9001 });
    expect(await ipc.invoke(CHANNEL.toolsLaunchTest, PAGE, { addon: "arena-duel" })).toMatchObject({ ok: false });
    clock += TOOLS_LAUNCH_GAP_MS;
    expect(await ipc.invoke(CHANNEL.toolsLaunchTest, PAGE, { addon: "arena-duel" })).toEqual({ ok: true, port: 45123, pid: 9001 });
    await ipc.invoke(CHANNEL.toolsStopTest, PAGE);

    release();
    expect(ipc.handlers.size).toBe(0);
    expect(calls).toEqual(["read:arena-duel", "write:arena-duel:scripts/main.ts", "reveal:arena-duel", "launch:arena-duel", "launch:arena-duel", "stop", "stop"]);
  });

  test("preload exposes scrimDesktop.tools only when TOOLS_ARG is present and toolsBridge wraps cleanly", async () => {
    const preloadSrc = await Bun.file(new URL("../desktop/preload.ts", import.meta.url)).text();
    expect(TOOLS_ARG).toBe("--scrim-tools");
    expect(preloadSrc).toContain("process.argv.includes(TOOLS_ARG)");
    expect(preloadSrc).toContain("...(toolsMode ? { tools: toolsBridgeApi } : {})");

    // Client helper `canUseTools` / `toolsBridge`.
    const baseBridge: DesktopBridge = {
      quit: () => {},
      windowMode: async () => "windowed",
      setWindowMode: async (m) => m,
      onWindowMode: () => () => {},
    };
    expect(canUseTools(baseBridge)).toBe(false);
    expect(toolsBridge(baseBridge)).toBeNull();

    const received: TestGameStatus[] = [];
    let emit: ((s: TestGameStatus) => void) | null = null;
    const withTools: DesktopBridge = {
      ...baseBridge,
      tools: {
        readProject: async () => null,
        writeProjectFile: async () => ({ ok: true }),
        revealProject: async () => true,
        launchTestGame: async () => ({ ok: true, port: 45555, pid: 1234 }),
        stopTestGame: async () => {},
        onTestStatus: (fn) => {
          emit = fn;
          return () => {
            emit = null;
          };
        },
      },
    };
    expect(canUseTools(withTools)).toBe(true);
    const wrapped = toolsBridge(withTools)!;
    const off = wrapped.onTestStatus((s) => received.push(s));
    emit!({ running: true, addon: "arena-duel", port: 45555 });
    emit!({ running: "bogus" as unknown as boolean });
    expect(received).toEqual([{ running: true, addon: "arena-duel", port: 45555 }]);
    expect(await wrapped.launchTestGame({ addon: "arena-duel" })).toEqual({ ok: true, port: 45555, pid: 1234 });
    off();
    expect(emit).toBeNull();
  });
});

// ---------------------------------------------------------------- 4. ToolsLauncher lifecycle

class FakeServerChild implements HostChild {
  readonly said: string[] = [];
  killed = false;
  private outListener: ((chunk: string, from: "out" | "err") => void) | null = null;
  private exitListener: ((code: number | null, err?: { readonly code?: string; readonly message: string }) => void) | null = null;

  onOutput(listener: (chunk: string, from: "out" | "err") => void): void {
    this.outListener = listener;
  }
  onExit(listener: (code: number | null, err?: { readonly code?: string; readonly message: string }) => void): void {
    this.exitListener = listener;
  }
  say(text: string): void {
    this.said.push(text);
  }
  kill(): void {
    this.killed = true;
  }
  emitOut(text: string): void {
    this.outListener?.(text, "out");
  }
  emitErr(text: string): void {
    this.outListener?.(text, "err");
  }
  emitExit(code: number | null, err?: { readonly code?: string; readonly message: string }): void {
    this.exitListener?.(code, err);
  }
}

class FakeClientChild implements ToolsClientChild {
  killed = false;
  private exitListener: ((code: number | null, err?: { readonly code?: string; readonly message: string }) => void) | null = null;

  constructor(readonly pid: number) {}
  onExit(listener: (code: number | null, err?: { readonly code?: string; readonly message: string }) => void): void {
    this.exitListener = listener;
  }
  kill(): void {
    this.killed = true;
  }
  emitExit(code: number | null, err?: { readonly code?: string; readonly message: string }): void {
    this.exitListener?.(code, err);
  }
}

describe("4. ToolsLauncher server + live Scrim.exe spawn/stop lifecycle (desktop/tools-launch.ts)", () => {
  function setup(opts: { serverExists?: boolean; devUrl?: string | null; devServer?: { program: string; args: string[] } } = {}) {
    const servers: { program: string; args: readonly string[]; env: Readonly<Record<string, string>>; child: FakeServerChild }[] = [];
    const clients: { program: string; args: readonly string[]; child: FakeClientChild }[] = [];
    const statuses: TestGameStatus[] = [];
    const logs: string[] = [];
    const timers: { ms: number; fn: () => void; cancelled: boolean }[] = [];

    const launcher = new ToolsLauncher({
      serverProgram: "/app/resources/scrim-server.exe",
      ...(opts.devServer ? { devServer: opts.devServer } : {}),
      clientProgram: "/app/Scrim.exe",
      devUrl: opts.devUrl ?? null,
      exists: () => opts.serverExists ?? true,
      spawnServer: (program, args, env) => {
        const child = new FakeServerChild();
        servers.push({ program, args, env, child });
        return child;
      },
      spawnClient: (program, args) => {
        const child = new FakeClientChild(7000 + clients.length);
        clients.push({ program, args, child });
        return child;
      },
      token: () => "tok-secret-123",
      later: (fn, ms) => {
        const t = { ms, fn, cancelled: false };
        timers.push(t);
        return () => {
          t.cancelled = true;
        };
      },
      onStatus: (s) => statuses.push(s),
      log: (line) => logs.push(line),
    });

    const flushTimers = (): void => {
      for (const t of [...timers]) {
        if (!t.cancelled) {
          t.cancelled = true;
          t.fn();
        }
      }
    };

    return { launcher, servers, clients, statuses, logs, timers, flushTimers };
  }

  test("builds loopback ephemeral server args and live Scrim.exe join args", () => {
    expect(testServerArgs({ addon: "arena-duel", mode: "tdm", bots: "3v3" })).toEqual([
      "--stop-with-parent",
      "--host=127.0.0.1",
      "--port=0",
      "--no-lan",
      "--addon=arena-duel",
      "--mode=tdm",
      "--bots=3v3",
      "--log-every=0",
      "--replays=off",
    ]);
    expect(testClientArgs(54321)).toEqual(["--query=join=ws://127.0.0.1:54321&menu=0"]);
    expect(testClientArgs(54321, "http://localhost:4433/")).toEqual([
      "--dev=http://localhost:4433/",
      "--query=join=ws://127.0.0.1:54321&menu=0",
    ]);
  });

  test("spawns server -> waits for listening port -> spawns Scrim.exe -> stops server when Scrim.exe exits", async () => {
    const h = setup({ devUrl: "http://localhost:4433/" });
    const pending = h.launcher.launch({ addon: "arena-duel", mode: "tdm", bots: "2v2" });

    expect(h.servers).toHaveLength(1);
    expect(h.servers[0]!.program).toBe("/app/resources/scrim-server.exe");
    expect(h.servers[0]!.args).toContain("--addon=arena-duel");
    expect(h.servers[0]!.args).toContain("--host=127.0.0.1");
    expect(h.servers[0]!.args).toContain("--port=0");
    expect(h.servers[0]!.args).toContain("--no-lan");

    // Server announces ephemeral port.
    h.servers[0]!.child.emitOut(`${listeningLine({ port: 51900, addresses: ["127.0.0.1"] })}\n`);
    const res = await pending;
    expect(res).toEqual({ ok: true, port: 51900, pid: 7000 });
    expect(h.launcher.running).toBe(true);

    // Client spawned with join query and dev URL.
    expect(h.clients).toHaveLength(1);
    expect(h.clients[0]!.program).toBe("/app/Scrim.exe");
    expect(h.clients[0]!.args).toEqual(["--dev=http://localhost:4433/", "--query=join=ws://127.0.0.1:51900&menu=0"]);
    expect(h.statuses).toEqual([{ running: true, addon: "arena-duel", port: 51900, message: "Testing arena-duel on port 51900" }]);

    // User closes the spawned Scrim.exe window -> server is asked to stop and running becomes false.
    h.clients[0]!.child.emitExit(0);
    expect(h.servers[0]!.child.said).toEqual(["stop\n"]);
    expect(h.statuses.at(-1)).toMatchObject({ running: false, addon: "arena-duel" });
    h.servers[0]!.child.emitExit(0);
    expect(h.launcher.running).toBe(false);
  });

  test("stop() terminates both client and server (killing server if grace expires) and relaunch stops prior session first", async () => {
    const h = setup();
    const first = h.launcher.launch({ addon: "game-a" });
    h.servers[0]!.child.emitOut(`${listeningLine({ port: 52001, addresses: ["127.0.0.1"] })}\n`);
    expect(await first).toEqual({ ok: true, port: 52001, pid: 7000 });

    // Launch second session while first is running: first client killed & server stopped before second spawns.
    const second = h.launcher.launch({ addon: "game-b" });
    expect(h.clients[0]!.child.killed).toBe(true);
    expect(h.servers[0]!.child.said).toEqual(["stop\n"]);
    expect(h.servers).toHaveLength(1); // Waits for first server to exit.

    h.servers[0]!.child.emitExit(0);
    await Promise.resolve();
    expect(h.servers).toHaveLength(2);
    expect(h.servers[1]!.args).toContain("--addon=game-b");
    h.servers[1]!.child.emitOut(`${listeningLine({ port: 52002, addresses: ["127.0.0.1"] })}\n`);
    expect(await second).toEqual({ ok: true, port: 52002, pid: 7001 });

    // Explicit stop() kills stubborn server after grace timer.
    const stopping = h.launcher.stop();
    expect(h.clients[1]!.child.killed).toBe(true);
    expect(h.servers[1]!.child.said).toEqual(["stop\n"]);
    expect(h.servers[1]!.child.killed).toBe(false);
    h.flushTimers();
    expect(h.servers[1]!.child.killed).toBe(true);
    h.servers[1]!.child.emitExit(null);
    await stopping;
    expect(h.launcher.running).toBe(false);
  });

  test("falls back to devServer (bun run server/main.ts) when packaged server is absent and handles errors cleanly", async () => {
    const dev = setup({ serverExists: false, devServer: { program: "bun", args: ["run", "server/main.ts"] } });
    const p = dev.launcher.launch({ addon: "dev-mod" });
    expect(dev.servers[0]!.program).toBe("bun");
    expect(dev.servers[0]!.args.slice(0, 2)).toEqual(["run", "server/main.ts"]);
    dev.servers[0]!.child.emitOut(`${listeningLine({ port: 53000, addresses: ["127.0.0.1"] })}\n`);
    expect(await p).toEqual({ ok: true, port: 53000, pid: 7000 });

    // Missing server with no devServer returns error.
    const missing = setup({ serverExists: false });
    expect(await missing.launcher.launch({ addon: "arena-duel" })).toMatchObject({ ok: false });

    // Server announces failure line.
    const fail = setup();
    const fp = fail.launcher.launch({ addon: "broken-mod" });
    fail.servers[0]!.child.emitOut(`${failedLine({ reason: "config", message: "bad manifest" })}\n`);
    expect(await fp).toEqual({ ok: false, error: "bad manifest" });
    expect(fail.clients).toHaveLength(0);

    // Invalid request rejected immediately without spawning.
    expect(await fail.launcher.launch({ addon: "../evil" } as LaunchTestRequest)).toMatchObject({ ok: false });
  });
});

// ---------------------------------------------------------------- 5. Player menu & desktop split hygiene

describe("5. Clean player client menu & desktop split wiring", () => {
  test("Play -> Custom player menu removes Map Editor and New Custom Game buttons while keeping Open addons folder", async () => {
    const viewSrc = await Bun.file(new URL("../src/ui/shell/view.ts", import.meta.url)).text();
    expect(viewSrc).not.toContain('"Map Editor"');
    expect(viewSrc).not.toContain('"New Custom Game"');
    expect(viewSrc).toContain('"Open addons folder"');
  });

  test("desktop/main.ts configures Windows AUMID, Tools window title, separate window-state-tools.json, and shared addons/", async () => {
    const mainSrc = await Bun.file(new URL("../desktop/main.ts", import.meta.url)).text();
    expect(mainSrc).toContain("app.setAppUserModelId(TOOLS_APP_ID)");
    expect(mainSrc).toContain("window-state-tools.json");
    expect(mainSrc).toContain('join(profileDir, "addons")');
    expect(mainSrc).toContain("tools ? TOOLS_TITLE");

    const installSrc = await Bun.file(new URL("../desktop/install.ts", import.meta.url)).text();
    expect(installSrc).toContain('{ name: TOOLS_NAME, args: "--tools"');
  });
});
