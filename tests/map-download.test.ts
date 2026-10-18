/** Missing and updated maps arrive before seating, are checked as data, and are reused by content hash. */
import { afterEach, describe, expect, test } from "bun:test";
import { MapDownload } from "../server/map-download";
import { MemoryMapCache, StoredMapCache } from "../src/client/join/map-cache";
import { downloadUrl, serverMap, type MapFetch } from "../src/client/join/map-download";
import { joinServer } from "../src/client/join/join";
import { MAPS } from "../src/maps";
import { DOGHOUSE } from "../src/maps/doghouse";
import { DUST_YARD } from "../src/maps/dust-yard";
import { MAP_BYTES_MOST, MAP_TILES_MOST, mapPath, readMap } from "../src/maps/transfer";
import { hashValue } from "../src/sim/hash";
import { HeadlessClient } from "../tools/net-client";
import { stopHosts, testServer, until } from "./net-fixtures";

const bytes = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));
const signal = (): AbortSignal => new AbortController().signal;
const cache = (): MemoryMapCache => new MemoryMapCache();
const clients: HeadlessClient[] = [];
afterEach(() => { for (const c of clients.splice(0)) c.leave(); stopHosts(); });

describe("map files", () => {
  test("every bundled map survives transfer unchanged, including all authored geometry and its hash", () => {
    for (const map of MAPS) expect(readMap(bytes(map), map.id, hashValue(map))).toEqual(map);
    expect(readMap(bytes(DOGHOUSE), "doghouse", hashValue(DOGHOUSE)).entities).toEqual(DOGHOUSE.entities);
  });

  test("a corrupt identity, hash, schema or unbounded geometry is refused before becoming a map", () => {
    const bad = (map: unknown) => expect(() => readMap(bytes(map), DUST_YARD.id, hashValue(map))).toThrow();
    expect(() => readMap(bytes(DUST_YARD), "elsewhere", hashValue(DUST_YARD))).toThrow(/identity/);
    expect(() => readMap(bytes(DUST_YARD), DUST_YARD.id, 1)).toThrow(/hash/);
    for (const v of [null, [], { ...DUST_YARD, map: [] }, { ...DUST_YARD, map: [7] }, { ...DUST_YARD, map: ["A".repeat(2049)] }, { ...DUST_YARD, map: Array(1025).fill("A".repeat(1024)) }, { ...DUST_YARD, run: "alert(1)" }, { ...DUST_YARD, legend: { q: { tile: { floor: "unknown" } } } }, { ...DUST_YARD, legend: { q: { marker: { kind: "spawn", team: -1 } } } }, { ...DUST_YARD, props: [{ prop: "__proto__", x: 1, y: 1 }] }, { ...DUST_YARD, entities: [{ kind: "script", x: 1, y: 1, angle: 0 }] }, { ...DUST_YARD, entities: [{ kind: "item", x: 1, y: 1, angle: 0, params: { item: {} } }] }, { ...DUST_YARD, radarRange: -1 }]) bad(v);
    const polluted = new TextEncoder().encode('{"__proto__":{"x":1}}');
    expect(() => readMap(polluted, "x", 1)).toThrow(/reserved/);
    expect(() => readMap(new Uint8Array(MAP_BYTES_MOST + 1), "x", 1)).toThrow(/size/);
    expect(MAP_TILES_MOST).toBeGreaterThanOrEqual(768 * 768);
  });

  test("the server sends exactly its hash-addressed map, with CORS for the same origins as its socket", async () => {
    const file = new MapDownload(DOGHOUSE);
    const request = (path = mapPath(file.hash), origin = "app://scrim", method = "GET") => new Request(`http://host:4478${path}`, { method, headers: { origin } });
    const origins = ["app://scrim", "http://localhost:*"];
    const got = file.answer(request(), origins)!;
    expect([got.status, got.headers.get("access-control-allow-origin"), got.headers.get("cache-control")]).toEqual([200, "app://scrim", "public, max-age=31536000, immutable"]);
    expect(await got.json()).toEqual(DOGHOUSE);
    expect(file.answer(request("/status"), origins)).toBeUndefined();
    expect(file.answer(request("/maps/../maps/no.json"), origins)?.status).toBe(404);
    expect(file.answer(request(undefined, "https://elsewhere.example"), origins)?.status).toBe(403);
    expect(file.answer(request(undefined, undefined, "POST"), origins)?.status).toBe(405);
    expect((await file.answer(request(undefined, undefined, "HEAD"), origins)!.text())).toBe("");
  });
});

describe("the downloaded map cache", () => {
  test("it stores copies, refreshes recent entries, and evicts by both bytes and file count", async () => {
    const c = new MemoryMapCache(6, 2);
    const a = new Uint8Array([1, 2, 3]);
    await c.write(1, a); a[0] = 99;
    await c.write(2, new Uint8Array([4, 5, 6]));
    expect(await c.read(1)).toEqual(new Uint8Array([1, 2, 3]));
    await c.write(3, new Uint8Array([7, 8]));
    expect(await c.read(2)).toBeNull();
    const held = (await c.read(1))!; held[0] = 99;
    expect((await c.read(1))![0]).toBe(1);
    await c.write(4, new Uint8Array([1, 2, 3, 4]));
    expect(await c.read(3)).toBeNull();
    expect(await c.read(1)).toBeNull();
    await c.remove(4);
    expect(await c.read(4)).toBeNull();
    const unavailable = new StoredMapCache(undefined);
    await unavailable.write(1, a);
    expect(await unavailable.read(1)).toEqual(a);
  });

  test("a second join uses the verified cache; a new hash or damaged cached copy downloads again", async () => {
    const c = cache();
    let count = 0;
    let map = DOGHOUSE;
    const fetchMap = (async (url: string | URL | Request) => {
      count++;
      expect(String(url)).toBe(`http://host:4478${mapPath(hashValue(map))}`);
      return Response.json(map);
    }) as MapFetch;
    const load = () => serverMap("ws://host:4478", map.id, hashValue(map), signal(), { cache: c, fetch: fetchMap });
    expect(await load()).toEqual(map);
    expect(await load()).toEqual(map);
    expect(count).toBe(1);
    map = { ...map, name: "Doghouse revised" };
    expect(await load()).toEqual(map);
    expect(count).toBe(2);
    await c.write(hashValue(map), bytes({ ...map, name: "damaged" }));
    expect(await load()).toEqual(map);
    expect(count).toBe(3);
    expect(downloadUrl("wss://host/game?secret=x", 1)).toBe("https://host/maps/00000001.json");
  });

  test("invalid, oversized and failed transfers never enter the cache; failed storage still permits play", async () => {
    const c = cache();
    for (const response of [new Response("no", { status: 404 }), Response.json({ ...DOGHOUSE, name: "wrong" }), new Response("x", { headers: { "content-length": String(MAP_BYTES_MOST + 1) } }), new Response(new Uint8Array(MAP_BYTES_MOST + 1))]) {
      await expect(serverMap("ws://host", DOGHOUSE.id, hashValue(DOGHOUSE), signal(), { cache: c, fetch: async () => response })).rejects.toThrow();
      expect(await c.read(hashValue(DOGHOUSE))).toBeNull();
    }
    const broken = { read: async () => { throw new Error("storage"); }, write: async () => { throw new Error("quota"); }, remove: async () => {} };
    expect(await serverMap("ws://host", DOGHOUSE.id, hashValue(DOGHOUSE), signal(), { cache: broken, fetch: async () => Response.json(DOGHOUSE) })).toEqual(DOGHOUSE);
  });
});

describe("joining with a downloaded map", () => {
  test("a client without the map joins over real sockets, reuses its cache, and uses the server's revision over a bundled map", async () => {
    const s = testServer({ bots: "1v1" });
    const c = cache();
    let transfers = 0;
    const fetchMap: MapFetch = (...args) => { transfers++; return fetch(...args); };
    for (const maps of [[], [], [{ ...DUST_YARD, name: "Old Yard" }]]) {
      const p = await HeadlessClient.join(s.url, "Ada", { env: { maps, mapCache: c, fetchMap, timed: false } });
      clients.push(p);
      expect(p.match.map).toEqual(DUST_YARD);
      expect(p.you).toBe(-1);
      p.enter();
      await until(() => p.you >= 0);
      expect(p.sim.map.data.def).toEqual(DUST_YARD);
      p.leave();
      await until(() => s.dedicated.match.clients === 0);
    }
    expect(transfers).toBe(1);
    expect(MAPS.find((m) => m.id === DUST_YARD.id)).toBe(DUST_YARD);
  });

  test("cancel while downloading closes its seat and never joins, reports failure, or caches a late response", async () => {
    const s = testServer();
    const c = cache();
    let release!: (r: Response) => void;
    let fetching = false;
    let joined = 0;
    let failed = 0;
    const joining = joinServer({ address: s.url }, { joined: () => joined++, failed: () => failed++ }, { maps: [], mapCache: c, fetchMap: () => { fetching = true; return new Promise<Response>((r) => { release = r; }); } });
    await until(() => fetching);
    joining.cancel();
    release(Response.json(DUST_YARD));
    await until(() => s.dedicated.match.clients === 0);
    expect([joined, failed, await c.read(hashValue(DUST_YARD))]).toEqual([0, 0, null]);
  });

  test("a stalled download times out, and a rejected map closes the loading seat with useful words", async () => {
    const s = testServer();
    await expect(HeadlessClient.join(s.url, "Timeout", { env: { maps: [], mapCache: cache(), mapWaitMs: 10, fetchMap: () => new Promise<Response>(() => {}) } })).rejects.toMatchObject({ failure: { kind: "map", title: "Map download timed out" } });
    await until(() => s.dedicated.match.clients === 0);
    await expect(HeadlessClient.join(s.url, "Bad", { env: { maps: [], mapCache: cache(), fetchMap: async () => Response.json({ ...DUST_YARD, name: "Corrupt" }) } })).rejects.toMatchObject({ failure: { kind: "map", title: "Map download failed" } });
    await until(() => s.dedicated.match.clients === 0);
  });
});
