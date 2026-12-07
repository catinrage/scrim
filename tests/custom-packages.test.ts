/**
 * Dota-style self-contained Custom Game Addon Packages & compressed `.scrimpack` auto-download tests:
 * 1. Manifest v2 parsing & backwards-compatible v1 validation + path traversal / reserved key rejection.
 * 2. `.scrimpack` deterministic gzip compression/decompression, SHA-256 verification, strict script/code exclusion,
 *    zip-bomb protection (>32 MB decompressed cap), path-traversal rejection, and wire `ServerInfo.pack` round-trip.
 * 3. `PackCache` (`MemoryPackCache` + `StoredPackCache` fallback) LRU eviction by bytes and file count.
 * 4. Server `/packs/<sha256>.scrimpack` HTTP serving (CORS, 200/403/404/405/HEAD) + client `serverPack` streaming
 *    download with live progress formatting and verified cache reuse.
 * 5. End-to-end join flow over real WebSockets + HTTP with `examples/packages/arena-duel/` (custom map, static data,
 *    server-only QuickJS-ng script, zero bundled maps on client, `contentHash()` untouched).
 * 6. `createAddonPackage` scaffolding, desktop `AddonFolder`, single-player local Play (`customGames` + `setupPlan` +
 *    loopback `openMatch`), and `--addon` / `HostSetup.addon` config wiring.
 */
import { afterEach, describe, expect, test } from "bun:test";
import * as nodeFs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AddonFolder, createAddonPackage, nodeAddonFs } from "../desktop/addons";
import { hostArgs } from "../desktop/host";
import { configOf, parseArgs } from "../server/config";
import { applyAddonToConfig, loadAddonPackage } from "../server/packages";
import { hostScripts } from "../server/scripts";
import { addonMetas, closeAddons, refreshAddons } from "../src/client/addons";
import { cleanHostSetup, type DesktopBridge } from "../src/client/desktop-api";
import { joinServer } from "../src/client/join/join";
import { MemoryPackCache, StoredPackCache } from "../src/client/join/pack-cache";
import { formatPackProgress, packDownloadUrl, serverPack, type PackFetch } from "../src/client/join/pack-download";
import { openMatch } from "../src/client/listen";
import { DUST_YARD } from "../src/maps/dust-yard";
import { serializeMapDef } from "../src/maps/json-map";
import { PROTOCOL, type HelloMessage } from "../src/net/protocol";
import { dictionary, Wire } from "../src/net/wire";
import { cleanServerPack, packServerPack, unpackServerPack } from "../src/net/wire/messages";
import { Packer, Unpacker } from "../src/net/wire/values";
import { Reader, Writer } from "../src/net/wire/bytes";
import {
  gzipBytes,
  normalizeClientPackPath,
  PACK_COMPRESSED_MAX,
  PACK_FILES_MAX,
  PACK_MAGIC,
  PACK_UNCOMPRESSED_MAX,
  packClientBundle,
  packPath,
  parsePackageManifest,
  sanitizeManifestForClient,
  sha256Hex,
  unpackClientBundle,
} from "../src/packages";
import { ScriptHost } from "../src/script/host/host";
import { MatchServer } from "../src/server/match-server";
import { lookup } from "../src/server/admin/defs";
import { contentHash } from "../src/sim/content";
import { parseMap } from "../src/sim/map-parser";
import { customGames } from "../src/ui/shell/games";
import { defaultHost, hostSetup } from "../src/ui/shell/host";
import { defaultSetup, setupPlan } from "../src/ui/shell/setup";
import { HeadlessClient } from "../tools/net-client";
import { stopHosts, testServer, until } from "./net-fixtures";

const ARENA_DUEL_DIR = join(import.meta.dir, "..", "examples", "packages", "arena-duel");
const PRISM_SHOWCASE_DIR = join(import.meta.dir, "..", "examples", "packages", "prism-showcase");
const enc = new TextEncoder();
const dec = new TextDecoder();
const tempDirs: string[] = [];
const clients: HeadlessClient[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** Craft a raw `SCRIMPK1` archive bypassing packer safety checks, for negative unpacker security tests. */
function rawArchive(entries: readonly (readonly [string, Uint8Array])[]): Uint8Array {
  const parts = entries.map(([p, d]) => ({ pathBytes: enc.encode(p), data: d }));
  let total = 12;
  for (const e of parts) total += 2 + e.pathBytes.length + 4 + e.data.byteLength;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out.set(enc.encode(PACK_MAGIC), 0);
  view.setUint32(8, parts.length, true);
  let at = 12;
  for (const e of parts) {
    view.setUint16(at, e.pathBytes.length, true);
    at += 2;
    out.set(e.pathBytes, at);
    at += e.pathBytes.length;
    view.setUint32(at, e.data.byteLength, true);
    at += 4;
    out.set(e.data, at);
    at += e.data.byteLength;
  }
  return out;
}

afterEach(() => {
  for (const c of clients.splice(0)) c.leave();
  stopHosts();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("package manifest v2 & v1 validation", () => {
  test("parses full v2 manifest fields and supports backwards-compatible v1 manifests", () => {
    const v2 = parsePackageManifest(
      "neon-duel",
      JSON.stringify({
        id: "neon-duel",
        title: "Neon Duel",
        blurb: "Custom map + tuned attributes.",
        version: "2.1.0",
        author: "Ada",
        baseMode: "tdm",
        map: "maps/arena.scrimmap.json",
        defaultHour: 20.5,
        defaultWeather: "rain",
        bots: [3, 3],
        maxPlayers: 12,
        rules: { respawnDelay: 2, friendlyFire: true },
        modeOptions: { scoreLimit: 30, timeLimit: 480 },
        scripts: ["scripts/main.ts", "scripts/rounds.js"],
        data: { attributes: "data/attributes.json", teams: "data/teams.json" },
        assets: { icon: "assets/icon.png", cover: "assets/cover.webp", sounds: { gong: "assets/gong.ogg" } },
      }),
    );
    expect(v2.ok).toBe(true);
    if (v2.ok) {
      expect(v2.manifest).toMatchObject({
        id: "neon-duel",
        title: "Neon Duel",
        version: "2.1.0",
        author: "Ada",
        baseMode: "tdm",
        map: "maps/arena.scrimmap.json",
        defaultHour: 20.5,
        defaultWeather: "rain",
        bots: [3, 3],
        maxPlayers: 12,
        scripts: ["scripts/main.ts", "scripts/rounds.js"],
      });
      const sanitized = sanitizeManifestForClient(v2.manifest);
      expect("scripts" in sanitized).toBe(false);
    }

    // Backwards-compatible v1 manifest (`entry` + `mode`).
    const v1 = parsePackageManifest(
      "legacy-mod",
      JSON.stringify({ title: "Legacy Mod", entry: "./src/index.ts", mode: "dm", map: "dust-yard" }),
    );
    expect(v1.ok).toBe(true);
    if (v1.ok) {
      expect(v1.manifest.baseMode).toBe("dm");
      expect(v1.manifest.scripts).toEqual(["src/index.ts"]);
      expect(v1.manifest.map).toBe("dust-yard");
    }
  });

  test("rejects path traversal, absolute paths, drive letters, prototype pollution, and invalid fields", () => {
    for (const badPath of ["../escape.scrimmap.json", "/etc/a.scrimmap.json", "C:\\a.scrimmap.json", ".hidden/a.scrimmap.json"]) {
      expect(parsePackageManifest("bad", JSON.stringify({ title: "Bad", map: badPath })).ok).toBe(false);
    }
    for (const badScript of ["../evil.ts", "/abs/evil.js", "scripts\\evil.ts", "scripts/not-code.json"]) {
      expect(parsePackageManifest("bad", JSON.stringify({ title: "Bad", scripts: [badScript] })).ok).toBe(false);
    }
    expect(parsePackageManifest("bad", '{"title":"Bad","baseMode":"dm","__proto__":{"polluted":true}}').ok).toBe(false);
    expect(parsePackageManifest("bad", JSON.stringify({ title: "Bad", baseMode: "dm", defaultWeather: "tornado" })).ok).toBe(false);
    expect(parsePackageManifest("bad", JSON.stringify({ title: "Bad", baseMode: "dm", defaultHour: 25 })).ok).toBe(false);
    expect(parsePackageManifest("bad", JSON.stringify({ title: "Bad", baseMode: "dm", maxPlayers: 999 })).ok).toBe(false);
    expect(parsePackageManifest("bad", JSON.stringify({ title: "Bad", baseMode: "dm", assets: { icon: "assets/evil.svg" } })).ok).toBe(false);
  });
});

describe("compressed .scrimpack bundling & hard security guarantees", () => {
  test("round-trips deterministically, verifies SHA-256, and strictly excludes scripts and unsafe extensions", async () => {
    const parsed = parsePackageManifest(
      "test-pack",
      JSON.stringify({
        id: "test-pack",
        title: "Test Pack",
        version: "1.0.0",
        baseMode: "tdm",
        map: "maps/main.scrimmap.json",
        scripts: ["scripts/server-secret.ts"],
        data: { attributes: "data/attributes.json" },
        assets: { icon: "assets/icon.png" },
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const mapJson = JSON.stringify({ ...serializeMapDef(DUST_YARD), id: "test-pack-map", name: "Test Pack Map" });
    const files = new Map<string, Uint8Array>([
      ["maps/main.scrimmap.json", enc.encode(mapJson)],
      ["data/attributes.json", enc.encode(JSON.stringify({ rules: { respawnDelay: 2 }, player: { maxHp: 125 } }))],
      ["assets/icon.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4])],
      // Server scripts and forbidden file types MUST NEVER enter the pack!
      ["scripts/server-secret.ts", enc.encode("const SECRET_TOKEN = 'never-send-to-client';")],
      ["scripts/helper.js", enc.encode("export const x = 1;")],
      ["scripts/config.json", enc.encode('{"secret":true}')],
      ["evil.ts", enc.encode("alert(1)")],
      ["evil.js", enc.encode("alert(1)")],
      ["evil.mjs", enc.encode("export default 1")],
      ["evil.cjs", enc.encode("module.exports = 1")],
      ["evil.wasm", new Uint8Array([0, 97, 115, 109])],
      ["evil.html", enc.encode("<script>alert(1)</script>")],
      ["evil.svg", enc.encode("<svg onload=alert(1)/>")],
      ["../escape.json", enc.encode("{}")],
    ]);

    const packA = await packClientBundle(parsed.manifest, files);
    const packB = await packClientBundle(parsed.manifest, files);
    // Deterministic output & SHA-256.
    expect(packA.hash).toBe(packB.hash);
    expect(packA.bytes).toEqual(packB.bytes);
    expect(packA.size).toBeLessThan(packA.uncompressedSize);

    // Only safe files included — zero scripts or code extensions!
    expect(packA.files).toEqual(["assets/icon.png", "data/attributes.json", "maps/main.scrimmap.json", "scrim.json"]);

    const unpacked = await unpackClientBundle(packA.bytes, packA.hash);
    expect(unpacked.hash).toBe(packA.hash);
    expect(unpacked.manifest.id).toBe("test-pack");
    expect("scripts" in unpacked.manifest).toBe(false);
    expect(unpacked.customMap?.id).toBe("test-pack-map");
    expect(unpacked.data?.attributes?.player?.maxHp).toBe(125);
    expect(unpacked.assets.get("assets/icon.png")).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]));
    expect(dec.decode(unpacked.files.get("scrim.json")!)).not.toContain("server-secret");

    // SHA-256 mismatch is rejected.
    const wrongHash = "0".repeat(64);
    await expect(unpackClientBundle(packA.bytes, wrongHash)).rejects.toThrow(/SHA-256/);
  });

  test("unpacker rejects zip-bombs (>32 MB decompressed), path traversal, scripts, and disallowed extensions", async () => {
    // 1. Zip-bomb: 33 MB of zeros compresses to ~34 KB in gzip, MUST be aborted during streaming gunzip!
    const huge = new Uint8Array(PACK_UNCOMPRESSED_MAX + 1024 * 1024);
    const bomb = await gzipBytes(huge);
    expect(bomb.byteLength).toBeLessThan(200_000);
    await expect(unpackClientBundle(bomb, await sha256Hex(bomb))).rejects.toThrow(/decompressed size exceeds limit/);

    // 2. Oversized compressed payload (>16 MB).
    await expect(unpackClientBundle(new Uint8Array(PACK_COMPRESSED_MAX + 1))).rejects.toThrow(/compressed size/);

    // 3. Hand-crafted archives with traversal, leading slash, scripts/**, or forbidden extensions MUST fail.
    const validManifest = enc.encode(JSON.stringify({ id: "x", title: "X", version: "1.0.0", baseMode: "dm" }));
    const hostilePaths = [
      "../escape.json",
      "/etc/passwd.json",
      "scripts/main.ts",
      "scripts/data.json",
      "payload.js",
      "payload.mjs",
      "payload.cjs",
      "payload.wasm",
      "payload.html",
      "payload.svg",
    ];
    for (const bad of hostilePaths) {
      expect(normalizeClientPackPath(bad)).toBeNull();
      const gz = await gzipBytes(rawArchive([["scrim.json", validManifest], [bad, enc.encode("bad")]]));
      await expect(unpackClientBundle(gz, await sha256Hex(gz))).rejects.toThrow(/unsafe or disallowed/);
    }

    // 4. Unsanitized scrim.json containing server `scripts` field inside a pack MUST fail.
    const leakedManifest = enc.encode(JSON.stringify({ id: "x", title: "X", version: "1.0.0", scripts: ["scripts/a.ts"] }));
    const gzLeak = await gzipBytes(rawArchive([["scrim.json", leakedManifest]]));
    await expect(unpackClientBundle(gzLeak, await sha256Hex(gzLeak))).rejects.toThrow(/must not declare server scripts/);

    // 5. Too many files (>128).
    const tooMany: [string, Uint8Array][] = [["scrim.json", validManifest]];
    for (let i = 0; i < PACK_FILES_MAX; i++) tooMany.push([`data/f${i}.json`, enc.encode("{}")]);
    const gzMany = await gzipBytes(rawArchive(tooMany));
    await expect(unpackClientBundle(gzMany, await sha256Hex(gzMany))).rejects.toThrow(/invalid file count/);
  });

  test("ServerInfo.pack encodes and decodes cleanly over the binary wire codec", () => {
    const packInfo = { id: "arena-duel", title: "Arena Duel", version: "1.0.0", hash: "a".repeat(64), size: 12_345 };
    expect(cleanServerPack(packInfo)).toEqual(packInfo);
    expect(cleanServerPack({ ...packInfo, hash: "not-hex" })).toBeNull();
    expect(cleanServerPack({ ...packInfo, size: 0 })).toBeNull();

    // Direct positional codec round-trip.
    const d = dictionary();
    const w = new Writer();
    packServerPack(new Packer(w, d), packInfo);
    const decoded = unpackServerPack(new Unpacker(new Reader(w.take()), d));
    expect(decoded).toEqual(packInfo);

    // Full HelloMessage with `server.pack` round-trips through `Wire`.
    const wire = new Wire(d);
    const hello: Pick<HelloMessage, "t" | "n" | "protocol" | "you" | "operator" | "scale" | "step" | "server"> = {
      t: "hello",
      n: 1,
      protocol: PROTOCOL,
      you: -1,
      operator: false,
      scale: 1,
      step: 0,
      server: { name: "Arena Server", mapHash: 12345, mapDownload: true, players: 0, maxPlayers: 8, pack: packInfo },
    };
    const out = wire.unpack(wire.pack(hello));
    expect(out.bad).toBeUndefined();
    expect((out.message as HelloMessage).server?.pack).toEqual(packInfo);
  });
});

describe("PackCache LRU, HTTP /packs serving, and client serverPack download", () => {
  test("MemoryPackCache and StoredPackCache fallback enforce LRU eviction and defensive copies", async () => {
    const h1 = "1".repeat(64);
    const h2 = "2".repeat(64);
    const h3 = "3".repeat(64);
    const h4 = "4".repeat(64);
    const cache = new MemoryPackCache(6, 2);

    const a = new Uint8Array([1, 2, 3]);
    await cache.write(h1, a);
    a[0] = 99;
    await cache.write(h2, new Uint8Array([4, 5, 6]));
    // Touch h1 so h2 becomes LRU.
    expect(await cache.read(h1)).toEqual(new Uint8Array([1, 2, 3]));
    await cache.write(h3, new Uint8Array([7, 8]));
    expect(await cache.read(h2)).toBeNull();
    expect(await cache.read(h1)).toEqual(new Uint8Array([1, 2, 3]));
    // Write 4-byte entry exceeding total byte cap (6) -> evicts older entries.
    await cache.write(h4, new Uint8Array([9, 10, 11, 12]));
    expect(await cache.read(h3)).toBeNull();
    expect(await cache.read(h1)).toBeNull();
    expect(await cache.read(h4)).toEqual(new Uint8Array([9, 10, 11, 12]));
    await cache.remove(h4);
    expect(await cache.read(h4)).toBeNull();

    // StoredPackCache without IndexedDB falls back cleanly to memory.
    const fallback = new StoredPackCache(undefined);
    await fallback.write(h1, new Uint8Array([5, 6]));
    expect(await fallback.read(h1)).toEqual(new Uint8Array([5, 6]));
  });

  test("PackDownload serves /packs/<hash>.scrimpack with CORS and serverPack streams progress + caches", async () => {
    const pkg = await loadAddonPackage(process.cwd(), ARENA_DUEL_DIR);
    const origins = ["app://scrim", "http://localhost:*"];
    const req = (path = packPath(pkg.pack.hash), origin = "app://scrim", method = "GET") =>
      new Request(`http://host:4477${path}`, { method, headers: { origin } });

    const ok = pkg.download.answer(req(), origins)!;
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/octet-stream");
    expect(ok.headers.get("access-control-allow-origin")).toBe("app://scrim");
    expect(ok.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(Array.from(new Uint8Array(await ok.arrayBuffer()))).toEqual(Array.from(pkg.pack.bytes));

    expect(pkg.download.answer(req("/status"), origins)).toBeUndefined();
    expect(pkg.download.answer(req("/packs/0000.scrimpack"), origins)?.status).toBe(404);
    expect(pkg.download.answer(req(undefined, "https://evil.example"), origins)?.status).toBe(403);
    expect(pkg.download.answer(req(undefined, undefined, "POST"), origins)?.status).toBe(405);
    expect(await pkg.download.answer(req(undefined, undefined, "HEAD"), origins)!.text()).toBe("");

    // Client `serverPack` downloads once with live progress, then hits cache on second call.
    const cache = new MemoryPackCache();
    const progressLines: string[] = [];
    let fetches = 0;
    const fetchPack: PackFetch = async (url) => {
      fetches++;
      expect(url).toBe(`http://host:4477${packPath(pkg.pack.hash)}`);
      return pkg.download.answer(new Request(url, { headers: { origin: "app://scrim" } }), origins)!;
    };
    const first = await serverPack("ws://host:4477", pkg.download.info, new AbortController().signal, {
      cache,
      fetch: fetchPack,
      progress: (m) => progressLines.push(m),
    });
    expect(first.manifest.id).toBe("arena-duel");
    expect(first.customMap?.id).toBe("arena-duel-map");
    expect(first.data?.attributes?.player?.maxHp).toBe(120);
    expect(first.data?.teams?.length).toBe(2);
    expect(progressLines.some((l) => l.startsWith("Downloading Arena Duel v1.0.0 · ") && l.includes("KB") && l.includes("%"))).toBe(true);

    const second = await serverPack("ws://host:4477", pkg.download.info, new AbortController().signal, {
      cache,
      fetch: fetchPack,
      progress: (m) => progressLines.push(m),
    });
    expect(second.hash).toBe(first.hash);
    expect(fetches).toBe(1);
    expect(progressLines.some((l) => l.includes("(cached)"))).toBe(true);
    expect(packDownloadUrl("wss://play.example/ws?secret=1", pkg.pack.hash)).toBe(`https://play.example${packPath(pkg.pack.hash)}`);
    expect(formatPackProgress("Arena Duel", "1.0.0", 2048, 4096)).toBe("Downloading Arena Duel v1.0.0 · 2 KB / 4 KB (50%)");
  });
});

describe("end-to-end custom game join flow & reference package (arena-duel)", () => {
  test("dedicated server boots arena-duel, runs server-only script, serves .scrimpack, and client joins with custom map + cache", async () => {
    const hashBefore = contentHash();
    const pkg = await loadAddonPackage(process.cwd(), ARENA_DUEL_DIR);
    // Verify server scripts are compiled on server, while strictly absent from client `.scrimpack`.
    expect(pkg.scripts.length).toBe(1);
    expect(pkg.pack.files.some((f) => f.includes("scripts/") || f.endsWith(".ts") || f.endsWith(".js"))).toBe(false);

    const made = configOf({ port: 0, host: "127.0.0.1", logEvery: 0, seed: 42, addon: ARENA_DUEL_DIR });
    expect(made.errors).toEqual([]);
    const finalConfig = applyAddonToConfig(made.config, pkg);
    expect(finalConfig.mode).toBe("tdm");
    expect(finalConfig.map).toBe("arena-duel-map");
    expect(finalConfig.hour).toBe(18.5);
    expect(finalConfig.bots).toEqual([3, 3]);
    expect(finalConfig.rules.respawnDelay).toBe(2.5);
    expect(finalConfig.rules.damageScale).toBe(1.15);

    const scriptHost = await hostScripts([], () => {}, (n) => lookup(n) !== null, process.cwd(), pkg.scripts);
    const s = testServer(
      {
        mode: finalConfig.mode,
        bots: finalConfig.bots,
        maxPlayers: finalConfig.maxPlayers,
        time: finalConfig.hour,
        weather: finalConfig.weather,
        rules: finalConfig.rules,
        modeOptions: finalConfig.modeOptions,
      },
      {},
      { addonPackage: pkg, scripts: scriptHost },
    );
    // Use the package's custom map as the server's active map.
    expect(s.dedicated.match.sim.scripts.has("arena-duel")).toBe(true);
    expect(s.dedicated.match.sim.state.scripts!.bags["arena-duel"]!.data.mode).toBe("arena-duel");
    // Player maxHp from `data/attributes.json` applied deterministically on the authoritative server.
    expect(s.dedicated.match.sim.state.soldiers.every((sol) => sol.hp === 120)).toBe(true);

    // Now test with a server explicitly running `arena-duel-map` as its active map!
    const pkgServer = testServer(
      {
        mode: "tdm",
        bots: "2v2",
        maxPlayers: 8,
        time: 18.5,
      },
      {},
      { addonPackage: pkg, scripts: scriptHost },
    );
    expect(pkgServer.dedicated.changeLevel("arena-duel-map", "tdm")).toBeNull();
    expect(pkgServer.dedicated.match.sim.map.data.def.id).toBe("arena-duel-map");

    const packCache = new MemoryPackCache();
    let packFetches = 0;
    const progressEvents: string[] = [];
    const fetchPack: PackFetch = (...args) => {
      packFetches++;
      return fetch(...args);
    };

    // Client has NO built-in maps at all — must auto-download `.scrimpack`, unpack `arena-duel-map`, and join!
    const p1 = await new Promise<HeadlessClient>((resolve, reject) => {
      // Use joinServer directly first to observe progress callbacks cleanly.
      const handle = joinServer(
        { address: pkgServer.url, name: "Ada" },
        {
          progress: (msg) => progressEvents.push(msg),
          joined: (match) => {
            expect(match.map.id).toBe("arena-duel-map");
            expect(match.pack?.manifest.id).toBe("arena-duel");
            expect(match.pack?.data?.attributes?.player?.maxHp).toBe(120);
            expect(match.pack?.files.has("scripts/main.ts")).toBe(false);
            handle.cancel();
            resolve(null as unknown as HeadlessClient);
          },
          failed: (why) => reject(new Error(`${why.title}: ${why.message}`)),
        },
        { maps: [], packCache, fetchPack, timed: false },
      );
    });
    void p1;
    await until(() => pkgServer.dedicated.match.clients === 0);
    expect(packFetches).toBe(1);
    expect(progressEvents.some((m) => m.includes("Downloading Arena Duel v1.0.0"))).toBe(true);

    // Second join with a real HeadlessClient hits the LRU packCache with ZERO additional HTTP transfers and seats into the match!
    const p2 = await HeadlessClient.join(pkgServer.url, "Grace", {
      env: { maps: [], packCache, fetchPack, timed: false },
    });
    clients.push(p2);
    expect(p2.match.map.id).toBe("arena-duel-map");
    expect(p2.match.pack?.manifest.id).toBe("arena-duel");
    p2.enter();
    await until(() => p2.you >= 0);
    expect(p2.sim.map.data.def.id).toBe("arena-duel-map");
    expect(p2.sim.soldier(p2.you)?.hp).toBe(120);
    expect(packFetches).toBe(1);

    // Content hash must remain 100% deterministic and untouched!
    expect(contentHash()).toBe(hashBefore);
    scriptHost.close();
  }, 20_000);
});

describe("Dota-style package scaffolder, desktop AddonFolder, single-player Play, and CLI/Host config", () => {
  test("createAddonPackage scaffolds a complete playable custom game loaded by both desktop AddonFolder and server", async () => {
    const root = makeTempDir("scrim-scaffold-");
    const addonsDir = join(root, "addons");
    mkdirSync(addonsDir);
    const fs = nodeAddonFs(nodeFs);

    const created = createAddonPackage(
      addonsDir,
      { id: "cyber-arena", title: "Cyber Arena", baseMode: "tdm", baseMap: "dust-yard", author: "Modder" },
      fs,
      join,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    // Refuses duplicate creation.
    const dup = createAddonPackage(
      addonsDir,
      { id: "cyber-arena", title: "Cyber Arena", baseMode: "tdm", baseMap: "dust-yard" },
      fs,
      join,
    );
    expect(dup.ok).toBe(false);

    expect(existsSync(join(created.dir, "scrim.json"))).toBe(true);
    expect(existsSync(join(created.dir, "maps", "main.scrimmap.json"))).toBe(true);
    expect(existsSync(join(created.dir, "data", "attributes.json"))).toBe(true);
    expect(existsSync(join(created.dir, "scripts", "main.ts"))).toBe(true);

    // Server loader loads and packs it cleanly without leaking scripts/main.ts.
    const serverPkg = await loadAddonPackage(root, "cyber-arena");
    expect(serverPkg.manifest.id).toBe("cyber-arena");
    expect(serverPkg.customMap?.id).toBe("cyber-arena-map");
    expect(serverPkg.scripts.length).toBe(1);
    expect(serverPkg.pack.files.includes("maps/main.scrimmap.json")).toBe(true);
    expect(serverPkg.pack.files.includes("data/attributes.json")).toBe(true);
    expect(serverPkg.pack.files.some((f) => f.includes("scripts"))).toBe(false);

    // Desktop AddonFolder lists it, reads metadata, reads packageData, and reads stripped scripts.
    const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser" });
    const folder = new AddonFolder(addonsDir, fs, join, (code) => transpiler.transformSync(code));
    expect(folder.list()).toEqual(["cyber-arena"]);
    const meta = folder.meta("cyber-arena");
    expect(meta).toMatchObject({
      file: "cyber-arena",
      id: "cyber-arena",
      title: "Cyber Arena",
      author: "Modder",
      version: "1.0.0",
      hasCustomMap: true,
      customMapPath: "maps/main.scrimmap.json",
      isPackage: true,
    });
    const pkgPayload = folder.packageData("cyber-arena");
    expect(pkgPayload?.mapJson).toBeDefined();
    expect(pkgPayload?.attributesJson).toBeDefined();
    const scripts = folder.readScripts("cyber-arena");
    expect(scripts?.length).toBe(1);

    // Single-player Play -> Custom flow resolves custom map, package data, and hosts server script on loopback MatchServer!
    const bridge = {
      addons: {
        list: async () => folder.list(),
        read: async (n: string) => folder.read(n),
        readScripts: async (n: string) => folder.readScripts(n),
        meta: async (n: string) => folder.meta(n),
        packageData: async (n: string) => folder.packageData(n),
      },
    } as unknown as DesktopBridge;

    await refreshAddons(bridge);
    const entries = customGames(addonMetas());
    const entry = entries.find((g) => g.id === "custom:cyber-arena")!;
    expect(entry).toMatchObject({
      title: "Cyber Arena",
      baseMode: "tdm",
      isPackage: true,
      hasCustomMap: true,
      author: "Modder",
      mark: "Package",
    });
    expect(entry.customMapDef?.id).toBe("cyber-arena-map");
    expect(entry.facts).toContain("Custom Map");
    expect(entry.facts).toContain("by Modder");

    const plan = setupPlan(defaultSetup(entry), entry);
    expect(plan.map?.id).toBe("cyber-arena-map");
    expect(plan.packageData?.attributes?.rules?.respawnDelay).toBe(3);

    // Boot single-player loopback MatchServer with the custom map + package data.
    const opened = openMatch(
      { mode: plan.mode!, map: parseMap(plan.map!), bots: [1, 1], seed: 99, options: { rules: plan.packageRules } },
      { scripts: plan.scripts, packageData: plan.packageData },
    );
    try {
      expect(opened.sim.map.data.def.id).toBe("cyber-arena-map");
    } finally {
      opened.driver.close();
      closeAddons(opened.driver);
    }

    // Host setup & hostArgs propagate `--addon=cyber-arena` and omit built-in `--map=` for custom package map.
    const draft = defaultHost(entry);
    const built = hostSetup(draft, "Ada", entry);
    expect(built.setup).toBeDefined();
    const cleaned = cleanHostSetup(built.setup);
    expect(cleaned?.addon).toBe("cyber-arena");
    expect(cleaned?.customMap).toBe(true);
    const args = hostArgs(cleaned!);
    expect(args).toContain("--addon=cyber-arena");
    expect(args.some((a) => a.startsWith("--map="))).toBe(false);
    expect(args.some((a) => a === "--script=cyber-arena")).toBe(false);

    // Server CLI `--addon=cyber-arena` parses cleanly.
    const parsedCli = parseArgs(["--addon=cyber-arena", "--port=4499"]);
    expect(parsedCli.errors).toEqual([]);
    const cfg = configOf(undefined, parsedCli.values);
    expect(cfg.errors).toEqual([]);
    expect(cfg.config.addon).toBe("cyber-arena");
    expect(cfg.config.port).toBe(4499);
  });

  test("reference arena-duel files on disk parse and validate cleanly", () => {
    const raw = readFileSync(join(ARENA_DUEL_DIR, "scrim.json"), "utf8");
    const parsed = parsePackageManifest("arena-duel", raw);
    expect(parsed.ok).toBe(true);
  });

  test("reference prism-showcase package packs, validates shaders/models/vfx/items/surface UI, and boots cleanly", async () => {
    const raw = readFileSync(join(PRISM_SHOWCASE_DIR, "scrim.json"), "utf8");
    const parsed = parsePackageManifest("prism-showcase", raw);
    expect(parsed.ok).toBe(true);

    const loaded = await loadAddonPackage(process.cwd(), PRISM_SHOWCASE_DIR);
    expect(loaded.manifest.id).toBe("prism-showcase");
    expect(loaded.scripts.length).toBe(1);
    expect(loaded.pack.bytes.byteLength).toBeGreaterThan(0);

    const unpacked = await unpackClientBundle(loaded.pack.bytes, loaded.pack.hash);

    // Client bundle has transpiled Surface UI, 3 custom models, 4 custom VFX, 3 custom items, 3 validated shaders, and ZERO scripts.
    expect(unpacked.uiEntry).toBe("ui/index.html");
    expect(unpacked.uiFiles?.has("ui/main.js")).toBe(true);
    expect(unpacked.uiFiles?.has("ui/main.ts")).toBe(false);
    expect(Object.keys(unpacked.data?.models?.models ?? {}).length).toBe(3);
    expect(unpacked.data?.vfx?.length).toBe(4);
    expect(unpacked.data?.items?.length).toBe(3);
    expect(unpacked.shaders?.size).toBe(3);
    for (const [id, shader] of unpacked.shaders!) {
      expect({ id, ok: shader.wrappedSource.length > 0 }).toEqual({ id, ok: true });
    }
    for (const path of unpacked.files.keys()) {
      expect(path.startsWith("scripts/")).toBe(false);
    }

    // Server script boots cleanly on Dust Yard with zero runtime errors.
    const server = new MatchServer({ mode: "tdm", map: DUST_YARD, bots: [2, 2], seed: 77 });
    const errors: unknown[] = [];
    const host = new ScriptHost(loaded.scripts, { report: (r) => { if (r.level === "error") errors.push(r); } });
    await host.attachTo(server);
    try {
      server.step();
      expect(errors).toEqual([]);
      expect(server.sim.scripts.has("prism-showcase")).toBe(true);
    } finally {
      host.close();
      server.close();
    }
  });
});
