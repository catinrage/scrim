/**
 * Regression tests for desktop security hardening (Track 1D: fix-desktop-sec):
 * 1. HostSetup.rules allowlist against CLI flag injection (desktop-api.ts, desktop/host.ts).
 * 2. F12 DevTools gating and --dev / --boot-report release gating + loopback restriction (desktop/args.ts, window.ts, main.ts).
 * 3. LaneRelay WebSocket 101 check, privileged UDP port rejection, and DNS pinning (desktop/window.ts, lane.ts, lane-socket.ts).
 * 4. Symlink refusal and bounded fd reads in replay-fs and addons (desktop/replay-fs.ts, replays.ts, addons.ts).
 */
import { afterEach, describe, expect, test } from "bun:test";
import * as nodeFs from "node:fs";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CHANNEL,
  CREATE_GAP_MS,
  originOf,
  REVEAL_GAP_MS,
  safeExternalUrl,
  serveBridge,
  UPDATE_GAP_MS,
  type BridgeIpc,
  type BridgeSender,
} from "../desktop/bridge";
import { AddonFolder, nodeAddonFs } from "../desktop/addons";
import { parseArgs } from "../desktop/args";
import { gpuPlan } from "../desktop/gpu-config";
import { hostArgs } from "../desktop/host";
import { LaneRelay, type RelaySocket } from "../desktop/lane";
import { askUdpPort, connectUdp, resolveHost } from "../desktop/lane-socket";
import { NODE_REPLAY_FS } from "../desktop/replay-fs";
import { ReplayFolder } from "../desktop/replays";
import { configOf, parseArgs as serverArgs } from "../server/config";
import {
  ADDON_BYTES_MOST,
  cleanHostName,
  cleanHostSetup,
  cleanToolsProjectPath,
  HOST_RULE_FLAGS,
  isAddonFileName,
  isAddonPackageName,
  type HostSetup,
} from "../src/client/desktop-api";
import { flagOf, MATCH_RULES } from "../src/sim/match-rules";
import { tapeFile } from "./replay-fixtures";

const readSrc = (file: string): Promise<string> => Bun.file(new URL(`../${file}`, import.meta.url)).text();

const BASE_SETUP: HostSetup = {
  mode: "tdm",
  map: "dust-yard",
  bots: [3, 3],
  difficulty: "normal",
  hour: 18,
  weather: "clear",
  maxPlayers: 8,
  port: 4477,
  name: "Ada's game",
};

// ---------------------------------------------------------------- 1. HostSetup.rules CLI flag injection

describe("1. HostSetup.rules CLI flag injection hardening", () => {
  const INJECTED: Readonly<Record<string, number | boolean>> = {
    "admin-token": 1,
    port: 80,
    host: 0,
    script: 1,
    config: 1,
  };

  test("cleanHostSetup rejects non-match-rule flags in setup.rules", () => {
    expect(cleanHostSetup({ ...BASE_SETUP, rules: INJECTED })).toBeNull();
    for (const flag of ["admin-token", "port", "host", "script", "config", "replays", "origin", "cheats", "console", "password", "udp", "trusted-proxy", "hosted", "stop-with-parent", "unknown-rule"]) {
      expect(cleanHostSetup({ ...BASE_SETUP, rules: { [flag]: 1 } })).toBeNull();
      expect(cleanHostSetup({ ...BASE_SETUP, rules: { "friendly-fire": true, [flag]: 1 } })).toBeNull();
    }
    const valid = { ...BASE_SETUP, rules: { "friendly-fire": true, regen: true, "regen-delay": 3, "time-limit": 5 } };
    expect(cleanHostSetup(valid)).toEqual(valid);
  });

  test("hostArgs strips non-allowlisted flags even if called directly without cleanHostSetup", () => {
    const argv = hostArgs({ ...BASE_SETUP, rules: { ...INJECTED, "friendly-fire": true, "regen-delay": 4 } });
    expect(argv).toContain("--friendly-fire=1");
    expect(argv).toContain("--regen-delay=4");
    expect(argv).toContain("--port=4477");
    for (const forbidden of ["--admin-token=", "--port=80", "--host=", "--script=", "--config="]) {
      expect(argv.some((a) => a.startsWith(forbidden))).toBe(false);
    }
    const parsed = serverArgs(argv);
    const { config, errors } = configOf(undefined, parsed.values);
    expect([parsed.errors, errors]).toEqual([[], []]);
    expect(config).toMatchObject({ hosted: true, port: 4477, host: "0.0.0.0", adminToken: "", scripts: [] });
    expect(config.rules).toMatchObject({ friendlyFire: true, regenDelay: 4 });
  });

  test("every hostable MATCH_RULES flag passes cleanHostSetup and hostArgs", () => {
    const expected = new Set(MATCH_RULES.all.filter((d) => d.host).map(flagOf));
    expect(HOST_RULE_FLAGS).toEqual(expected);
    for (const def of MATCH_RULES.all.filter((d) => d.host)) {
      const flag = flagOf(def);
      const val = def.type === "toggle" ? true : (def.min ?? 1);
      const setup: HostSetup = { ...BASE_SETUP, rules: { [flag]: val } };
      expect(cleanHostSetup(setup)).toEqual(setup);
      expect(hostArgs(setup)).toContain(`--${flag}=${typeof val === "boolean" ? 1 : val}`);
    }
  });
});

// ---------------------------------------------------------------- 2. DevTools & --dev / --boot-report gating

describe("2. F12 DevTools & --dev / --boot-report hardening", () => {
  test("--dev rejects remote and non-loopback URLs even when debug is enabled", () => {
    const bad = [
      "--dev=https://evil.example/",
      "--dev=http://evil.example:4433/",
      "--dev=http://192.168.1.5:4433/",
      "--dev=http://localhost.evil.example:4433/",
      "--dev=http://127.0.0.2:4433/",
      "--dev=http://user:pass@localhost:4433/",
      "--dev=0",
      "--dev=70000",
    ];
    for (const arg of bad) {
      const o = parseArgs([arg], { debug: true });
      expect(o.dev).toBeNull();
      expect(o.errors.length).toBe(1);
      expect(o.errors[0]).toContain("--dev");
    }
    const remoteReport = parseArgs(["--boot-report=https://evil.example/report"], { debug: true });
    expect(remoteReport.bootReport).toBeNull();
    expect(remoteReport.errors.length).toBe(1);
    expect(remoteReport.errors[0]).toContain("--boot-report");
  });

  test("--dev accepts loopback hosts (localhost, 127.0.0.1, [::1]) and valid ports when debug is enabled", () => {
    expect(parseArgs(["--dev"], { debug: true })).toMatchObject({ dev: "http://localhost:4433/", errors: [] });
    expect(parseArgs(["--dev=4455"], { debug: true })).toMatchObject({ dev: "http://localhost:4455/", errors: [] });
    expect(parseArgs(["--dev=http://localhost:5000"], { debug: true })).toMatchObject({ dev: "http://localhost:5000/", errors: [] });
    expect(parseArgs(["--dev=http://127.0.0.1:4433"], { debug: true })).toMatchObject({ dev: "http://127.0.0.1:4433/", errors: [] });
    expect(parseArgs(["--dev=http://[::1]:4433"], { debug: true })).toMatchObject({ dev: "http://[::1]:4433/", errors: [] });
    expect(parseArgs(["--dev=https://127.0.0.1:8443/"], { debug: true })).toMatchObject({ dev: "https://127.0.0.1:8443/", errors: [] });
  });

  test("release builds (debug: false) refuse --dev and --boot-report while allowing normal flags", () => {
    for (const arg of ["--dev", "--dev=4433", "--dev=http://localhost:4433/"]) {
      const o = parseArgs([arg], { debug: false });
      expect(o.dev).toBeNull();
      expect(o.errors.length).toBe(1);
      expect(o.errors[0]).toContain("--dev");
    }
    const report = parseArgs(["--boot-report=http://localhost:4466/report"], { debug: false });
    expect(report.bootReport).toBeNull();
    expect(report.errors.length).toBe(1);
    expect(report.errors[0]).toContain("--boot-report");
    const ok = parseArgs(["--query=map=dust-yard", "--profile=/tmp/p", "--gpu=default", "--host-bind=127.0.0.1", "--tools"], { debug: false });
    expect(ok).toMatchObject({ dev: null, bootReport: null, query: "map=dust-yard", profile: "/tmp/p", gpu: "default", hostBind: "127.0.0.1", tools: true, errors: [] });
  });

  test("F12 DevTools is gated behind dev || DEBUG_API in desktop/window.ts and desktop/main.ts", async () => {
    const windowSrc = await readSrc("desktop/window.ts");
    const mainSrc = await readSrc("desktop/main.ts");
    expect(windowSrc).toContain("devTools");
    expect(windowSrc).toMatch(/if\s*\(\s*!allowDevTools\s*\)\s*return/);
    expect(mainSrc).toContain("devTools: dev || DEBUG_API");
    expect(mainSrc).toContain("parseArgs(process.argv.slice(1), { debug: DEBUG_API })");
  });
});

// ---------------------------------------------------------------- 3. LaneRelay SSRF & DNS pinning

describe("3. LaneRelay SSRF and DNS rebinding hardening", () => {
  const stops: (() => void)[] = [];
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
  });

  test("desktop/window.ts hooks webRequest.onHeadersReceived and requires HTTP 101 before relay.joined", async () => {
    const windowSrc = await readSrc("desktop/window.ts");
    const mainSrc = await readSrc("desktop/main.ts");
    expect(windowSrc).not.toContain("webRequest.onBeforeRequest");
    expect(windowSrc).toContain("webRequest.onHeadersReceived");
    expect(windowSrc).toContain("details.statusCode !== 101");
    expect(mainSrc).toContain("resolve: resolveHost");
  });

  test("LaneRelay rejects privileged UDP ports (< 1024) and pins resolved IP across /status and connect", async () => {
    // Privileged ports rejected in LaneRelay.open
    for (const priv of [1, 53, 123, 161, 1023]) {
      let connected = 0;
      const relay = new LaneRelay({
        connect: () => {
          connected++;
          return Promise.resolve({ send: () => {}, close: () => {} });
        },
        udpPort: () => Promise.resolve(priv),
        deliver: () => {},
        now: () => 0,
        log: () => {},
      });
      relay.joined("ws://192.0.2.10:4477/");
      expect(await relay.open()).toBe(false);
      expect(connected).toBe(0);
    }

    // DNS pinning: resolve called once, pinned IP passed to udpPort AND connect (simulated DNS rebind)
    const ips = ["203.0.113.10", "127.0.0.1"];
    let lookups = 0;
    const seenUdp: [string, number, boolean, string | undefined][] = [];
    const seenConnect: [string, number][] = [];
    const relay = new LaneRelay({
      resolve: async () => {
        lookups++;
        return ips.shift()!;
      },
      udpPort: async (host, port, secure, address?: string) => {
        seenUdp.push([host, port, secure, address]);
        return 4490;
      },
      connect: async (host, port): Promise<RelaySocket> => {
        seenConnect.push([host, port]);
        return { send: () => {}, close: () => {} };
      },
      deliver: () => {},
      now: () => 0,
      log: () => {},
    });
    relay.joined("ws://rebind.example:4477/");
    expect(await relay.open()).toBe(true);
    expect(lookups).toBe(1);
    expect(seenUdp).toEqual([["rebind.example", 4477, false, "203.0.113.10"]]);
    expect(seenConnect).toEqual([["203.0.113.10", 4490]]);
  });

  test("askUdpPort rejects privileged ports (< 1024), connects to pinned IP with Host header, and connectUdp rejects < 1024", async () => {
    expect([await resolveHost("127.0.0.1"), await resolveHost("::1")]).toEqual(["127.0.0.1", "::1"]);
    let udp = 4490;
    let lastHost = "";
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(req) {
        lastHost = req.headers.get("host") ?? "";
        return new Response(JSON.stringify({ udp }), { headers: { "content-type": "application/json" } });
      },
    });
    stops.push(() => void server.stop(true));

    // Pinned IP avoids DNS lookup for unresolvable hostname while preserving Host header
    expect(await askUdpPort("rebind.invalid", server.port!, false, "127.0.0.1")).toBe(4490);
    expect(lastHost).toBe(`rebind.invalid:${server.port!}`);

    // Privileged UDP ports rejected
    for (const priv of [1, 53, 123, 1023]) {
      udp = priv;
      expect(await askUdpPort("127.0.0.1", server.port!, false)).toBe(0);
    }
    udp = 1024;
    expect(await askUdpPort("127.0.0.1", server.port!, false)).toBe(1024);

    // connectUdp also rejects privileged ports
    await expect(connectUdp("127.0.0.1", 53, () => {})).rejects.toBeDefined();
  });
});

// ---------------------------------------------------------------- 4. Symlink & TOCTOU hardening

describe("4. Symlink and bounded fd read hardening (replay-fs & addons)", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function makeDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  }

  test("NODE_REPLAY_FS and ReplayFolder refuse symlinks and enforce bounded fd reads", async () => {
    const root = makeDir("scrim-sec-replays-");
    const replaysDir = join(root, "replays");
    mkdirSync(replaysDir);
    const bytes = await tapeFile(16);
    const outsideTape = join(root, "outside.scrim-replay");
    const outsideSecret = join(root, "secret.txt");
    writeFileSync(outsideTape, bytes);
    writeFileSync(outsideSecret, "TOP_SECRET_DATA");

    const tapeLink = join(replaysDir, "20261002-201600-tdm-dust-yard.scrim-replay");
    const secretLink = join(replaysDir, "20261002-201700-tdm-dust-yard.scrim-replay");
    const dirNamedLikeTape = join(replaysDir, "20261002-201800-tdm-dust-yard.scrim-replay");
    symlinkSync(outsideTape, tapeLink);
    symlinkSync(outsideSecret, secretLink);
    mkdirSync(dirNamedLikeTape);

    const folder = new ReplayFolder(replaysDir, NODE_REPLAY_FS, join);
    expect(folder.list()).toEqual([]);
    expect(folder.has("20261002-201600-tdm-dust-yard.scrim-replay")).toBe(false);
    expect(folder.read("20261002-201600-tdm-dust-yard.scrim-replay")).toBeNull();
    expect(folder.read("20261002-201700-tdm-dust-yard.scrim-replay")).toBeNull();

    // Direct NODE_REPLAY_FS calls refuse symlinks and directories
    for (const p of [tapeLink, secretLink, dirNamedLikeTape]) {
      expect(NODE_REPLAY_FS.size(p)).toBeNull();
      expect(NODE_REPLAY_FS.head(p, 64)).toBeNull();
      expect(NODE_REPLAY_FS.read(p)).toBeNull();
    }

    // Bounded read refuses files larger than maxBytes and accepts exact size
    const bounded = join(replaysDir, "bounded.bin");
    writeFileSync(bounded, new Uint8Array(32).fill(0x41));
    expect(NODE_REPLAY_FS.read(bounded, 16)).toBeNull();
    expect(NODE_REPLAY_FS.read(bounded, 32)?.length).toBe(32);

    // Real replay saved in folder still works
    const saved = folder.save(bytes)!;
    expect(saved).toBe("20261002-201600-tdm-dust-yard-2.scrim-replay");
    expect(folder.read(saved)).toEqual(bytes);
  });

  test("nodeAddonFs and AddonFolder refuse symlinks, directories, and oversized files on direct read", () => {
    const root = makeDir("scrim-sec-addons-");
    const addonsDir = join(root, "addons");
    mkdirSync(addonsDir);
    const outsideSecret = join(root, "secret.js");
    writeFileSync(outsideSecret, 'export const secret = "LEAKED";');

    const link = join(addonsDir, "evil.js");
    symlinkSync(outsideSecret, link);
    const dirEntry = join(addonsDir, "folder.js");
    mkdirSync(dirEntry);
    const good = join(addonsDir, "good.js");
    writeFileSync(good, "export const ok = 1;");
    const huge = join(addonsDir, "huge.js");
    writeFileSync(huge, new Uint8Array(ADDON_BYTES_MOST + 1).fill(0x61));

    const fs = nodeAddonFs(nodeFs);
    const folder = new AddonFolder(addonsDir, fs, join, (c) => c);

    expect(folder.list()).toEqual(["good.js", "huge.js"]);
    expect(folder.read("evil.js")).toBeNull();
    expect(folder.read("folder.js")).toBeNull();
    expect(folder.read("huge.js")).toBeNull();
    expect(folder.read("good.js")).toBe("export const ok = 1;");

    // Direct fs.read calls (closing TOCTOU window) refuse symlinks, directories, and oversized files
    expect(fs.read(link)).toBeNull();
    expect(fs.read(dirEntry)).toBeNull();
    expect(fs.read(huge)).toBeNull();
    expect(fs.read(good, 5)).toBeNull();
    expect(fs.read(good, 64)).toBe("export const ok = 1;");
  });
});

// ---------------------------------------------------------------- 5. IPC validators, rate limits, URL & subframe isolation

describe("5. Desktop IPC validators, URL safety, subframe isolation, and BrowserWindow sandbox", () => {
  test("originOf rejects non-app/http(s) schemes and empty hosts", () => {
    expect(originOf("app://scrim/index.html")).toBe("app://scrim");
    expect(originOf("http://localhost:4433/")).toBe("http://localhost:4433");
    expect(originOf("https://scrim.example/")).toBe("https://scrim.example");
    for (const bad of ["data:text/html,hi", "file:///etc/passwd", "javascript:alert(1)", "blob:https://example/1", "about:blank", "not a url"]) {
      expect(originOf(bad)).toBe("");
    }
  });

  test("safeExternalUrl allows clean http(s) URLs and rejects schemes, credentials, control chars, and oversized URLs", () => {
    expect(safeExternalUrl("https://discord.gg/scrim")).toBe("https://discord.gg/scrim");
    expect(safeExternalUrl("http://example.com/docs")).toBe("http://example.com/docs");
    for (const bad of [
      "file:///C:/Windows/System32/calc.exe",
      "javascript:alert(1)",
      "app://scrim/",
      "https://user:pass@evil.example/",
      "https://evil.example/a\nb",
      "https://evil.example/\x00",
      `https://evil.example/${"a".repeat(3000)}`,
      "",
      null,
    ]) {
      expect(safeExternalUrl(bad)).toBeNull();
    }
  });

  test("addon names, project paths, and host names reject Windows reserved names, trailing dots, and bidi/control chars", () => {
    for (const bad of ["CON", "nul", "COM1", "LPT9", "aux", "../evil", "a/b"]) {
      expect(isAddonPackageName(bad)).toBe(false);
    }
    for (const bad of ["con.js", "NUL.ts", "bad..js", "a/b.ts"]) {
      expect(isAddonFileName(bad)).toBe(false);
    }
    for (const bad of ["scripts/CON.ts", "ui/aux.html", "maps/foo.scrimmap.json ", "ui/a..b.js", "../scrim.json"]) {
      expect(cleanToolsProjectPath(bad)).toBeNull();
    }
    expect(isAddonPackageName("my-mod")).toBe(true);
    expect(isAddonFileName("my-script.ts")).toBe(true);
    expect(cleanToolsProjectPath("scripts/main.ts")).toBe("scripts/main.ts");
    expect(cleanHostName("\u202eMy\x00Game\x1b[31m")).toBe("My Game [31m");
  });

  test("serveBridge validates addonWriteMap package names, rejects empty replaySave, and enforces rate limits", async () => {
    const handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
    const ipc: BridgeIpc = {
      on() {},
      handle(channel, handler) {
        handlers.set(channel, handler);
      },
      remove(channel) {
        handlers.delete(channel);
      },
    };
    let clock = 10_000;
    let mapWrites = 0;
    let reveals = 0;
    let creates = 0;
    let downloads = 0;
    let installs = 0;
    const stop = serveBridge(ipc, {
      origin: "app://scrim/index.html",
      mode: () => "windowed",
      setMode: (m) => m,
      quit() {},
      log() {},
      now: () => clock,
      replays: {
        list: () => [],
        read: () => null,
        save: () => "20261002-201600-tdm-dust-yard.scrim-replay",
        remove: () => false,
        reveal: () => false,
        pick: async () => null,
      },
      addons: {
        list: () => [],
        read: () => null,
        writePackageMap: () => {
          mapWrites++;
          return true;
        },
        createPackage: (req) => {
          creates++;
          return { ok: true, id: req.id, dir: "/tmp/x" };
        },
        reveal: async () => {
          reveals++;
          return true;
        },
      },
      updater: {
        state: () => ({ phase: "idle", canInstall: false }),
        download: async () => {
          downloads++;
          return { phase: "ready", version: "0.6.0", canInstall: true };
        },
        install: async () => {
          installs++;
          return true;
        },
      },
    });

    const okSender: BridgeSender = { url: "app://scrim/index.html", main: true };
    const subSender: BridgeSender = { url: "app://scrim/__surface", main: false };

    // addonWriteMap rejects single-file script names, empty JSON, and subframe senders
    expect(handlers.get(CHANNEL.addonWriteMap)!(okSender, "script.ts", "{}")).toBe(false);
    expect(handlers.get(CHANNEL.addonWriteMap)!(okSender, "my-pkg", "")).toBe(false);
    expect(handlers.get(CHANNEL.addonWriteMap)!(subSender, "my-pkg", "{}")).toBe(false);
    expect(handlers.get(CHANNEL.addonWriteMap)!(okSender, "my-pkg", "{}")).toBe(true);
    expect(mapWrites).toBe(1);

    // replaySave rejects empty buffer
    expect(handlers.get(CHANNEL.replaySave)!(okSender, new Uint8Array(0))).toBeNull();
    expect(handlers.get(CHANNEL.replaySave)!(okSender, new Uint8Array([1, 2, 3]))).toBe("20261002-201600-tdm-dust-yard.scrim-replay");

    // addonReveal rate-limited
    expect(await handlers.get(CHANNEL.addonReveal)!(okSender)).toBe(true);
    expect(await handlers.get(CHANNEL.addonReveal)!(okSender)).toBe(false);
    clock += REVEAL_GAP_MS;
    expect(await handlers.get(CHANNEL.addonReveal)!(okSender)).toBe(true);
    expect(reveals).toBe(2);

    // addonCreatePackage rate-limited
    const req = { id: "my-mod", title: "My Mod", baseMode: "tdm", baseMap: "dust-yard" };
    expect((await handlers.get(CHANNEL.addonCreatePackage)!(okSender, req)) as { ok: boolean }).toMatchObject({ ok: true });
    expect((await handlers.get(CHANNEL.addonCreatePackage)!(okSender, req)) as { ok: boolean }).toMatchObject({ ok: false });
    clock += CREATE_GAP_MS;
    expect((await handlers.get(CHANNEL.addonCreatePackage)!(okSender, req)) as { ok: boolean }).toMatchObject({ ok: true });
    expect(creates).toBe(2);

    // updater download & install independently rate-limited
    expect(await handlers.get(CHANNEL.updateDownload)!(okSender)).toMatchObject({ phase: "ready" });
    expect(await handlers.get(CHANNEL.updateDownload)!(okSender)).toMatchObject({ phase: "idle" });
    expect(await handlers.get(CHANNEL.updateInstall)!(okSender)).toBe(true);
    expect(await handlers.get(CHANNEL.updateInstall)!(okSender)).toBe(false);
    clock += UPDATE_GAP_MS;
    expect(await handlers.get(CHANNEL.updateDownload)!(okSender)).toMatchObject({ phase: "ready" });
    expect(await handlers.get(CHANNEL.updateInstall)!(okSender)).toBe(true);
    expect([downloads, installs]).toEqual([2, 2]);
    stop();
  });

  test("preload requires top-level window, BrowserViews keep sandbox/isolation, and Windows keeps disable-gpu-sandbox (D24)", async () => {
    const preloadSrc = await readSrc("desktop/preload.ts");
    const frameSrc = await readSrc("desktop/window-frame.ts");
    const titleBarSrc = await readSrc("desktop/title-bar.ts");
    const windowSrc = await readSrc("desktop/window.ts");

    expect(preloadSrc).toContain("window === window.top");
    expect(frameSrc).toContain("contextIsolation: true");
    expect(frameSrc).toContain("nodeIntegration: false");
    expect(frameSrc).toContain("sandbox: true");
    expect(frameSrc).toContain("webviewTag: false");
    expect(titleBarSrc).toContain("contextIsolation: true");
    expect(titleBarSrc).toContain("sandbox: true");
    expect(windowSrc).toContain("will-attach-webview");
    expect(windowSrc).toContain("setPermissionRequestHandler");
    expect(windowSrc).toContain("setPermissionCheckHandler");

    // Verify D24 invariant: disable-gpu-sandbox stays enabled on Windows Vulkan.
    const plan = gpuPlan({
      override: null,
      commandLine: { has: () => false, value: () => "" },
      fallback: null,
      build: "0.5.0",
      platform: "win32",
    });
    expect(plan.switches.some(([k]) => k === "disable-gpu-sandbox")).toBe(true);
  });
});
