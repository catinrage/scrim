/**
 * UDP LAN server discovery (server/lan-beacon.ts, desktop/lan-discover.ts,
 * desktop/bridge.ts, src/client/desktop-bridge.ts) and non-intrusive Main Menu
 * update check (src/client/update-check.ts):
 * - beacon serialization, parsing, sanitization, and malformed packet rejection;
 * - server `--no-lan` config flag and subnet broadcast computation;
 * - desktop LAN server tracker deduplication, IPv4-mapped normalization, cap, and TTL expiry;
 * - bridge IPC wiring & sanitization;
 * - semver parsing/comparison, GitHub release payload parsing, skip guards, and 12h cache.
 */
import { describe, expect, test } from "bun:test";
import { CHANNEL, serveBridge, type BridgeIpc, type BridgeSender } from "../desktop/bridge";
import { LanServerTracker, localVirtualAddresses, normalizeLanAddress } from "../desktop/lan-discover";
import { configOf, parseArgs } from "../server/config";
import { broadcastTargets, encodeLanBeacon, ipv4Broadcast, LAN_PACKET_MAX, LAN_SERVER_TTL_MS, parseLanBeacon } from "../server/lan-beacon";
import { cleanLanServer, cleanLanServers, type DesktopBridge, type LanServerInfo } from "../src/client/desktop-api";
import { canDiscoverLan, lanDiscovery } from "../src/client/desktop-bridge";
import type { SettingStorage } from "../src/client/config/store";
import {
  checkForUpdate,
  checkForUpdateDetailed,
  compareSemver,
  isNewerVersion,
  parseReleasePayload,
  parseSemver,
  shouldCheckForUpdates,
  UPDATE_CACHE_KEY,
  UPDATE_CACHE_TTL_MS,
  UPDATE_RELEASES_PAGE,
} from "../src/client/update-check";

describe("LAN beacon serialization and parsing (server/lan-beacon.ts)", () => {
  test("round-trips a valid server snapshot with all fields preserved", () => {
    const bytes = encodeLanBeacon({
      name: "Friday Night LAN",
      mode: "tdm",
      map: "dust-yard",
      players: 4,
      maxPlayers: 10,
      port: 4477,
      version: "0.3.0",
      passworded: true,
    });
    expect(bytes.byteLength).toBeLessThan(LAN_PACKET_MAX);
    const parsed = parseLanBeacon(bytes);
    expect(parsed).toEqual({
      game: "scrim",
      name: "Friday Night LAN",
      mode: "tdm",
      map: "dust-yard",
      players: 4,
      maxPlayers: 10,
      port: 4477,
      version: "0.3.0",
      passworded: true,
    });
    const withSid = encodeLanBeacon({
      name: "Friday Night LAN",
      mode: "tdm",
      map: "dust-yard",
      players: 4,
      maxPlayers: 10,
      port: 4477,
      version: "0.3.0",
      passworded: false,
      sid: "a1b2c3d4e5f6",
    });
    expect(parseLanBeacon(withSid)?.sid).toBe("a1b2c3d4e5f6");
    expect(parseLanBeacon(JSON.stringify({ ...parsed, sid: "bad sid!" }))).toBeNull();
    expect(parseLanBeacon(JSON.stringify({ ...parsed, sid: 123 }))).toBeNull();
  });

  test("sanitizes control characters and excess whitespace on encode and parse", () => {
    const bytes = encodeLanBeacon({
      name: "  Lan\n\tParty\x07  ",
      mode: "strike",
      map: "dust-strike",
      players: 0,
      maxPlayers: 10,
      port: 4500,
      version: "0.3.0",
      passworded: false,
    });
    expect(parseLanBeacon(bytes)?.name).toBe("Lan Party");
  });

  test("rejects malformed, foreign, oversized, or out-of-range packets", () => {
    const base = {
      game: "scrim",
      name: "Alpha",
      mode: "tdm",
      map: "dust-yard",
      players: 2,
      maxPlayers: 10,
      port: 4477,
      version: "0.3.0",
      passworded: false,
    };
    const badPayloads: (Uint8Array | string)[] = [
      "",
      new Uint8Array(0),
      new Uint8Array([0xff, 0xfe, 0xfd]), // invalid UTF-8
      "{not json",
      "[]",
      "null",
      JSON.stringify({ ...base, game: "other" }),
      JSON.stringify({ ...base, port: 0 }),
      JSON.stringify({ ...base, port: 70000 }),
      JSON.stringify({ ...base, port: 4477.5 }),
      JSON.stringify({ ...base, players: -1 }),
      JSON.stringify({ ...base, players: 99 }),
      JSON.stringify({ ...base, maxPlayers: 0 }),
      JSON.stringify({ ...base, maxPlayers: 65 }),
      JSON.stringify({ ...base, name: "   " }),
      JSON.stringify({ ...base, mode: "../evil" }),
      JSON.stringify({ ...base, map: "bad map!" }),
      JSON.stringify({ ...base, passworded: "yes" }),
      JSON.stringify({ ...base, version: 3 }),
      "x".repeat(LAN_PACKET_MAX + 1),
    ];
    for (const bad of badPayloads) {
      expect(parseLanBeacon(bad)).toBeNull();
    }
  });

  test("computes IPv4 subnet broadcast targets and respects --no-lan flag", () => {
    expect(ipv4Broadcast("192.168.1.42", "255.255.255.0")).toBe("192.168.1.255");
    expect(ipv4Broadcast("10.0.5.9", "255.255.0.0")).toBe("10.0.255.255");
    expect(ipv4Broadcast("bad", "255.255.255.0")).toBeNull();
    const targets = broadcastTargets({
      eth0: [
        { address: "192.168.1.42", netmask: "255.255.255.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "192.168.1.42/24" },
      ],
      lo: [
        { address: "127.0.0.1", netmask: "255.0.0.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: true, cidr: "127.0.0.1/8" },
      ],
    });
    expect(targets).toEqual(["255.255.255.255", "192.168.1.255"]);

    // Virtual adapters (WSL, Docker, VMware) are skipped when a real LAN adapter exists.
    const mixed = broadcastTargets({
      "Wi-Fi": [
        { address: "10.95.76.153", netmask: "255.255.255.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "10.95.76.153/24" },
      ],
      "vEthernet (WSL)": [
        { address: "172.28.32.1", netmask: "255.255.240.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "172.28.32.1/20" },
      ],
      docker0: [
        { address: "172.19.0.1", netmask: "255.255.0.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "172.19.0.1/16" },
      ],
      "VMware Network Adapter VMnet8": [
        { address: "192.168.64.1", netmask: "255.255.255.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "192.168.64.1/24" },
      ],
    });
    expect(mixed).toEqual(["255.255.255.255", "10.95.76.255"]);

    // Falls back to virtual adapters when a machine has no real non-internal IPv4 adapter.
    const onlyVirtual = broadcastTargets({
      docker0: [
        { address: "172.19.0.1", netmask: "255.255.0.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "172.19.0.1/16" },
      ],
    });
    expect(onlyVirtual).toEqual(["255.255.255.255", "172.19.255.255"]);

    const def = configOf(undefined);
    expect([def.errors, def.config.lan]).toEqual([[], true]);
    const disabled = configOf(undefined, parseArgs(["--no-lan"]).values);
    expect([disabled.errors, disabled.config.lan]).toEqual([[], false]);
    const byFile = configOf({ lan: false });
    expect([byFile.errors, byFile.config.lan]).toEqual([[], false]);
  });
});

describe("desktop LAN server tracker and TTL expiry (desktop/lan-discover.ts)", () => {
  const packet = (over: Partial<Parameters<typeof encodeLanBeacon>[0]> = {}): Uint8Array =>
    encodeLanBeacon({
      name: "Lan Box",
      mode: "tdm",
      map: "dust-yard",
      players: 2,
      maxPlayers: 10,
      port: 4477,
      version: "0.3.0",
      passworded: false,
      ...over,
    });

  test("tracks servers by remote address + port, normalizes IPv4-mapped IPv6, and updates on change", () => {
    let clock = 1000;
    const snapshots: (readonly LanServerInfo[])[] = [];
    const tracker = new LanServerTracker(() => clock, LAN_SERVER_TTL_MS, (s) => snapshots.push(s));

    expect(normalizeLanAddress("::ffff:192.168.1.20")).toBe("192.168.1.20");
    expect(tracker.ingest(packet({ name: "Bravo" }), "::ffff:192.168.1.20")).toBe(true);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]![0]).toMatchObject({ id: "192.168.1.20:4477", address: "192.168.1.20", port: 4477, name: "Bravo" });

    // Identical heartbeat refreshes timestamp without redundant UI emit.
    clock += 2000;
    expect(tracker.ingest(packet({ name: "Bravo" }), "192.168.1.20")).toBe(true);
    expect(snapshots).toHaveLength(1);

    // Player count change emits updated snapshot; second server sorts alphabetically by name.
    clock += 1000;
    expect(tracker.ingest(packet({ name: "Alpha", port: 4488, players: 5 }), "192.168.1.21")).toBe(true);
    expect(snapshots).toHaveLength(2);
    expect(snapshots[1]!.map((s) => s.name)).toEqual(["Alpha", "Bravo"]);

    // Malformed packet or invalid address is rejected silently.
    expect(tracker.ingest("garbage", "192.168.1.22")).toBe(false);
    expect(tracker.ingest(packet(), "not an ip")).toBe(false);
    expect(snapshots).toHaveLength(2);
  });

  test("expires stale servers after TTL and notifies listeners", () => {
    let clock = 0;
    const snapshots: (readonly LanServerInfo[])[] = [];
    const tracker = new LanServerTracker(() => clock, 6000, (s) => snapshots.push(s));

    tracker.ingest(packet({ name: "One" }), "192.168.1.10");
    clock = 3000;
    tracker.ingest(packet({ name: "Two", port: 4478 }), "192.168.1.11");
    expect(tracker.list().map((s) => s.name)).toEqual(["One", "Two"]);

    // At 5999 ms neither has expired.
    clock = 5999;
    expect(tracker.prune()).toBe(false);
    expect(tracker.list()).toHaveLength(2);

    // At 6001 ms "One" expires while "Two" (last seen at 3000) stays live.
    clock = 6001;
    expect(tracker.prune()).toBe(true);
    expect(tracker.list().map((s) => s.name)).toEqual(["Two"]);
    expect(snapshots.at(-1)!.map((s) => s.name)).toEqual(["Two"]);

    // At 9001 ms "Two" expires too.
    clock = 9001;
    expect(tracker.prune()).toBe(true);
    expect(tracker.list()).toEqual([]);
    expect(snapshots.at(-1)).toEqual([]);
  });

  test("deduplicates one server heard across multiple NICs by sid, prefers real LAN IP, and fails over cleanly", () => {
    let clock = 1000;
    const snapshots: (readonly LanServerInfo[])[] = [];
    const virtuals = localVirtualAddresses({
      "Wi-Fi": [
        { address: "10.95.76.153", netmask: "255.255.255.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "10.95.76.153/24" },
      ],
      "vEthernet (WSL)": [
        { address: "172.28.32.1", netmask: "255.255.240.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "172.28.32.1/20" },
      ],
      docker0: [
        { address: "172.19.0.1", netmask: "255.255.0.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: false, cidr: "172.19.0.1/16" },
      ],
    });
    const tracker = new LanServerTracker(() => clock, 6000, (s) => snapshots.push(s), virtuals);

    // Virtual adapters arrive first, then the real LAN IP: collapses into 1 row showing the real LAN IP.
    const sameServer = packet({ name: "ra1n's game", mode: "sandbox", sid: "abc123def456" });
    tracker.ingest(sameServer, "172.19.0.1");
    tracker.ingest(sameServer, "172.28.32.1");
    tracker.ingest(sameServer, "192.168.64.1");
    tracker.ingest(sameServer, "10.95.76.153");
    expect(tracker.list()).toHaveLength(1);
    expect(tracker.list()[0]).toMatchObject({ id: "10.95.76.153:4477", address: "10.95.76.153", name: "ra1n's game" });

    // Subsequent heartbeats from virtual adapters do not flicker the chosen address or emit redundant UI updates.
    const beforeCount = snapshots.length;
    clock = 3000;
    tracker.ingest(sameServer, "172.19.0.1");
    tracker.ingest(sameServer, "172.28.32.1");
    tracker.ingest(sameServer, "192.168.64.1");
    expect(tracker.list()).toHaveLength(1);
    expect(tracker.list()[0]!.address).toBe("10.95.76.153");
    expect(snapshots).toHaveLength(beforeCount);

    // Distinct server with a different sid (even identical name and port) stays a separate entry.
    const otherServer = packet({ name: "ra1n's game", mode: "sandbox", sid: "999888777666" });
    tracker.ingest(otherServer, "10.95.76.200");
    expect(tracker.list()).toHaveLength(2);

    // If the primary interface stops responding while a secondary stays fresh, prune fails over cleanly.
    clock = 7500;
    expect(tracker.prune()).toBe(true);
    const remaining = tracker.list().filter((s) => s.address !== "10.95.76.200");
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.address).toBe("192.168.64.1");

    // Once all interfaces expire, the server is removed.
    clock = 9500;
    expect(tracker.prune()).toBe(true);
    expect(tracker.list()).toEqual([]);
  });

  test("bridge sanitizes LAN server payloads and enforces origin checks", async () => {
    const sample: LanServerInfo = {
      id: "192.168.1.5:4477",
      address: "192.168.1.5",
      port: 4477,
      name: "Office Match",
      mode: "ctf",
      map: "dust-yard",
      players: 3,
      maxPlayers: 10,
      version: "0.3.0",
      passworded: false,
    };
    expect(cleanLanServer(sample)).toEqual(sample);
    expect(cleanLanServer({ ...sample, port: 0 })).toBeNull();
    expect(cleanLanServer({ ...sample, address: "evil host" })).toBeNull();
    expect(cleanLanServers([sample, { bad: true }])).toEqual([sample]);

    const listeners = new Map<string, (sender: BridgeSender, ...args: unknown[]) => void>();
    const handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
    const ipc: BridgeIpc = {
      on: (c, f) => void listeners.set(c, f),
      handle: (c, f) => void handlers.set(c, f),
      remove: (c) => {
        listeners.delete(c);
        handlers.delete(c);
      },
    };
    let starts = 0;
    let stops = 0;
    const release = serveBridge(ipc, {
      origin: "app://scrim/",
      mode: () => "windowed",
      setMode: (m) => m,
      quit: () => {},
      log: () => {},
      lan: {
        start: () => {
          starts++;
          return [sample];
        },
        stop: () => {
          stops++;
        },
      },
    });
    const page: BridgeSender = { url: "app://scrim/", main: true };
    const stranger: BridgeSender = { url: "https://evil.example/", main: true };
    expect(await handlers.get(CHANNEL.lanStart)!(stranger)).toEqual([]);
    expect(starts).toBe(0);
    expect(await handlers.get(CHANNEL.lanStart)!(page)).toEqual([sample]);
    expect(starts).toBe(1);
    listeners.get(CHANNEL.lanStop)!(page);
    expect(stops).toBe(1);
    release();
    expect(stops).toBe(2);

    // Client-side desktop-bridge wrapper returns null in browser builds and sanitizes in desktop builds.
    expect(canDiscoverLan(null)).toBe(false);
    expect(lanDiscovery(null)).toBeNull();
    let pushed: readonly LanServerInfo[] = [];
    let emit: ((list: readonly LanServerInfo[]) => void) | null = null;
    const fake: DesktopBridge = {
      quit: () => {},
      windowMode: () => Promise.resolve("windowed"),
      setWindowMode: (m) => Promise.resolve(m),
      onWindowMode: () => () => {},
      lan: {
        start: () => Promise.resolve([sample, { ...sample, port: -1 } as LanServerInfo]),
        stop: () => {},
        onServers: (fn) => {
          emit = fn;
          return () => {
            emit = null;
          };
        },
      },
    };
    const bridge = lanDiscovery(fake)!;
    expect(bridge).not.toBeNull();
    expect(await bridge.start()).toEqual([sample]);
    const unsub = bridge.onServers((list) => (pushed = list));
    emit!([sample, { ...sample, address: "bad host" } as LanServerInfo]);
    expect(pushed).toEqual([sample]);
    unsub();
  });
});

describe("non-intrusive update check (src/client/update-check.ts)", () => {
  test("parses and compares 4-segment and legacy 3-segment versions accurately", () => {
    expect(parseSemver("v0.4.0")).toEqual({ major: 0, minor: 4, patch: 0, hotfix: 0, parts: 3, pre: null });
    expect(parseSemver("v0.4.1.1")).toEqual({ major: 0, minor: 4, patch: 1, hotfix: 1, parts: 4, pre: null });
    expect(parseSemver("1.2.3-beta.2+meta")).toEqual({ major: 1, minor: 2, patch: 3, hotfix: 0, parts: 3, pre: "beta.2" });
    expect(parseSemver("1.2.3.4-rc.1")).toEqual({ major: 1, minor: 2, patch: 3, hotfix: 4, parts: 4, pre: "rc.1" });
    for (const bad of ["", "dev", "0.3", "v1.2.3.4.5", "1.-2.3", "v0.3.0-"]) expect(parseSemver(bad)).toBeNull();

    expect(compareSemver(parseSemver("0.4.0")!, parseSemver("0.3.0")!)).toBe(1);
    expect(compareSemver(parseSemver("0.3.0")!, parseSemver("0.3.0")!)).toBe(0);
    expect(compareSemver(parseSemver("0.4.1")!, parseSemver("0.4.1.0")!)).toBe(0);
    expect(compareSemver(parseSemver("0.4.1.1")!, parseSemver("0.4.1")!)).toBe(1);
    expect(compareSemver(parseSemver("0.4.1.1")!, parseSemver("0.4.2.0")!)).toBe(-1);
    expect(compareSemver(parseSemver("0.3.0")!, parseSemver("0.3.1")!)).toBe(-1);
    expect(compareSemver(parseSemver("0.4.0")!, parseSemver("0.4.0-rc.1")!)).toBe(1);
    expect(compareSemver(parseSemver("0.4.0-rc.2")!, parseSemver("0.4.0-rc.10")!)).toBe(-1);

    expect(isNewerVersion("v0.4.0", "0.3.0")).toBe(true);
    expect(isNewerVersion("v0.3.1", "0.3.0")).toBe(true);
    expect(isNewerVersion("v0.4.1.1", "0.4.1")).toBe(true);
    expect(isNewerVersion("v0.4.1.1", "0.4.1.0")).toBe(true);
    expect(isNewerVersion("v0.4.1.0", "0.4.1")).toBe(false);
    expect(isNewerVersion("v1.0.0.0", "0.9.9.9")).toBe(true);
    expect(isNewerVersion("v0.3.0", "0.3.0")).toBe(false);
    expect(isNewerVersion("v0.2.9", "0.3.0")).toBe(false);
    expect(isNewerVersion("not-a-tag", "0.3.0")).toBe(false);
  });

  test("parses GitHub release payloads safely, rejecting drafts/prereleases and untrusted URLs", () => {
    expect(
      parseReleasePayload({
        tag_name: "v0.4.0",
        html_url: "https://github.com/catinrage/scrim/releases/tag/v0.4.0",
        draft: false,
        prerelease: false,
      }),
    ).toEqual({
      version: "0.4.0",
      url: "https://github.com/catinrage/scrim/releases/tag/v0.4.0",
    });

    // Untrusted html_url falls back to the canonical GitHub Releases URL.
    expect(
      parseReleasePayload({
        tag_name: "v0.4.1",
        html_url: "https://evil.example/malware.exe",
      }),
    ).toEqual({
      version: "0.4.1",
      url: UPDATE_RELEASES_PAGE,
    });

    expect(parseReleasePayload({ tag_name: "v0.5.0", draft: true })).toBeNull();
    expect(parseReleasePayload({ tag_name: "v0.5.0", prerelease: true })).toBeNull();
    expect(parseReleasePayload({ tag_name: "v0.5.0-rc.1" })).toBeNull();
    expect(parseReleasePayload(null)).toBeNull();
  });

  test("skips checks in test, dev, debug-harness, headless, offline, and manual modes", () => {
    // Default environment in bun test must strictly skip.
    expect(shouldCheckForUpdates()).toBe(false);
    const prod = { still: false, dev: false, debugApi: false, hasBuild: true, hasWindow: true, online: true, webdriver: false, search: "" };
    expect(shouldCheckForUpdates({ ...prod, still: true })).toBe(false);
    expect(shouldCheckForUpdates({ ...prod, dev: true })).toBe(false);
    expect(shouldCheckForUpdates({ ...prod, debugApi: true })).toBe(false);
    expect(shouldCheckForUpdates({ ...prod, hasBuild: false })).toBe(false);
    expect(shouldCheckForUpdates({ ...prod, online: false })).toBe(false);
    expect(shouldCheckForUpdates({ ...prod, webdriver: true })).toBe(false);
    expect(shouldCheckForUpdates({ ...prod, search: "?manual" })).toBe(false);
    expect(shouldCheckForUpdates({ ...prod, search: "?boot=1" })).toBe(false);
  });

  test("caches results for 12 hours and only notifies when release is newer than current version", async () => {
    const kept = new Map<string, string>();
    const storage: SettingStorage = {
      getItem: (k) => kept.get(k) ?? null,
      setItem: (k, v) => void kept.set(k, v),
    };
    let clock = 10_000;
    let calls = 0;
    let tag = "v0.4.0";
    const fakeFetch = (async () => {
      calls++;
      return new Response(
        JSON.stringify({
          tag_name: tag,
          html_url: `https://github.com/catinrage/scrim/releases/tag/${tag}`,
          draft: false,
          prerelease: false,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    // First call hits API and caches.
    const first = await checkForUpdate({ force: true, currentVersion: "0.3.0", storage, now: () => clock, fetchFn: fakeFetch });
    expect(first).toEqual({ version: "0.4.0", url: "https://github.com/catinrage/scrim/releases/tag/v0.4.0" });
    expect(calls).toBe(1);
    expect(kept.has(UPDATE_CACHE_KEY)).toBe(true);

    // Second call within 12 hours uses cache without fetching.
    clock += UPDATE_CACHE_TTL_MS - 1000;
    const second = await checkForUpdate({ force: true, currentVersion: "0.3.0", storage, now: () => clock, fetchFn: fakeFetch });
    expect(second).toEqual(first);
    expect(calls).toBe(1);

    // If current version is already >= cached version, returns null from cache.
    const upToDate = await checkForUpdate({ force: true, currentVersion: "0.4.0", storage, now: () => clock, fetchFn: fakeFetch });
    expect(upToDate).toBeNull();
    expect(calls).toBe(1);

    // After 12 hours, cache expires and fetches again.
    clock += 2000;
    tag = "v0.4.2";
    const third = await checkForUpdate({ force: true, currentVersion: "0.4.0", storage, now: () => clock, fetchFn: fakeFetch });
    expect(third).toEqual({ version: "0.4.2", url: "https://github.com/catinrage/scrim/releases/tag/v0.4.2" });
    expect(calls).toBe(2);

    // Bypass cache forces an immediate live fetch even within TTL.
    tag = "v0.4.2.1";
    const forced = await checkForUpdateDetailed({
      force: true,
      bypassCache: true,
      currentVersion: "0.4.2.0",
      storage,
      now: () => clock,
      fetchFn: fakeFetch,
    });
    expect(forced).toEqual({
      status: "available",
      notice: { version: "0.4.2.1", url: "https://github.com/catinrage/scrim/releases/tag/v0.4.2.1" },
    });
    expect(calls).toBe(3);

    // Network failure degrades silently to null without poisoning the cache.
    clock += UPDATE_CACHE_TTL_MS + 1;
    const failed = await checkForUpdate({
      force: true,
      currentVersion: "0.3.0",
      storage,
      now: () => clock,
      fetchFn: (async () => {
        throw new Error("offline");
      }) as unknown as typeof fetch,
    });
    expect(failed).toBeNull();
  });
});
