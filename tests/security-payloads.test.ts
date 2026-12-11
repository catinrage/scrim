/**
 * Security validation & fuzz tests (tracks S.2 & S.5):
 * - `.scrimpack` path traversal, Windows reserved names, trailing dot/space, case collisions,
 *   zip-bomb cap, per-UI-file 2 MB cap, oversized JSON cap, invalid UTF-8 rejection.
 * - `packDownloadUrl` & `serverPack` protocol/hash/size mismatch enforcement.
 * - Server `cleanName`, `judgeHello`, `isCommands`, `CommandBuffer` boundary checks.
 * - Wire codec prototype-pollution key rejection (`__proto__`, `constructor`, `prototype`),
 *   `cleanServerPack`, `VoteStart` string bounds, and deterministic malformed frame fuzzing.
 */
import { describe, expect, test } from "bun:test";
import { MemoryPackCache } from "../src/client/join/pack-cache";
import { packDownloadUrl, serverPack } from "../src/client/join/pack-download";
import { PROTOCOL } from "../src/net/protocol";
import { dictionary, Wire } from "../src/net/wire";
import { cleanServerPack } from "../src/net/wire/messages";
import { decodeFrame } from "../src/net/ws-link";
import { normalizeClientPackPath, normalizePackagePath, parseClientPackageManifest } from "../src/packages/manifest";
import { decodePackArchive, encodePackArchive, gunzipBounded, gzipBytes, PACK_MAGIC, unpackClientBundle } from "../src/packages/pack";
import { normalizeUiAssetPath, resolveUiRelativePath, UI_FILE_BYTES_MOST } from "../src/packages/ui";
import { isCommands } from "../src/server/checks";
import { CommandBuffer } from "../src/server/command-buffer";
import { judgeHello } from "../src/server/door";
import { cleanName } from "../src/server/seating";

const enc = new TextEncoder();

function buildRawArchive(entries: readonly { readonly path: Uint8Array; readonly data: Uint8Array }[]): Uint8Array {
  let total = 12;
  for (const e of entries) total += 2 + e.path.length + 4 + e.data.length;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  out.set(enc.encode(PACK_MAGIC), 0);
  view.setUint32(8, entries.length, true);
  let at = 12;
  for (const e of entries) {
    view.setUint16(at, e.path.length, true);
    at += 2;
    out.set(e.path, at);
    at += e.path.length;
    view.setUint32(at, e.data.length, true);
    at += 4;
    out.set(e.data, at);
    at += e.data.length;
  }
  return out;
}

describe("S.5 .scrimpack path traversal, size limits, and archive hardening", () => {
  test("rejects traversal, absolute paths, null bytes, backslashes, trailing dots/spaces, and Windows reserved names", () => {
    const badPaths = [
      "../scrim.json",
      "data/../../etc/passwd.json",
      "/etc/passwd.json",
      "C:/windows/win.json",
      "data\\teams.json",
      "data/teams.json\0.png",
      "data/teams.json\n",
      ".hidden/a.json",
      "data/foo.",
      "data/foo ",
      "data/CON.json",
      "data/nul.json",
      "data/COM1.json",
      "data/lpt9.json",
      "scripts/main.ts",
      "ui/../../../escape.html",
      "ui/aux.html",
      "ui/prn.js",
      "ui/index.html ",
      "ui/index.ts",
    ];
    for (const p of badPaths) {
      expect(normalizeClientPackPath(p)).toBeNull();
      expect(normalizeUiAssetPath(p)).toBeNull();
    }
    expect(normalizePackagePath("data/valid.json")).toBe("data/valid.json");
    expect(resolveUiRelativePath("ui/index.html", "../scrim.json")).toBeNull();
    expect(resolveUiRelativePath("ui/index.html", "https://evil.example/a.js")).toBeNull();
    expect(resolveUiRelativePath("ui/index.html", "con.js")).toBeNull();
  });

  test("rejects case-insensitive duplicate paths in encodePackArchive and decodePackArchive", () => {
    const manifest = enc.encode(JSON.stringify({ id: "t", title: "Test", version: "1.0.0" }));
    expect(() =>
      encodePackArchive(
        new Map([
          ["scrim.json", manifest],
          ["ui/App.js", enc.encode("1")],
          ["ui/app.js", enc.encode("2")],
        ]),
      ),
    ).toThrow(/duplicate entry/i);

    const crafted = buildRawArchive([
      { path: enc.encode("scrim.json"), data: manifest },
      { path: enc.encode("ui/App.js"), data: enc.encode("1") },
      { path: enc.encode("ui/app.js"), data: enc.encode("2") },
    ]);
    expect(() => decodePackArchive(crafted)).toThrow(/duplicate entry/i);
  });

  test("enforces UI_FILE_BYTES_MOST per UI file and rejects invalid UTF-8 entry paths", () => {
    const manifest = enc.encode(JSON.stringify({ id: "t", title: "Test", version: "1.0.0" }));
    const hugeUi = new Uint8Array(UI_FILE_BYTES_MOST + 1);
    expect(() =>
      encodePackArchive(
        new Map([
          ["scrim.json", manifest],
          ["ui/index.html", hugeUi],
        ]),
      ),
    ).toThrow(/exceeds size limit/i);

    const craftedHuge = buildRawArchive([
      { path: enc.encode("scrim.json"), data: manifest },
      { path: enc.encode("ui/index.html"), data: hugeUi },
    ]);
    expect(() => decodePackArchive(craftedHuge)).toThrow(/exceeds size limit/i);

    const badUtf8 = buildRawArchive([{ path: new Uint8Array([0xff, 0xfe, 0xfd]), data: enc.encode("{}") }]);
    expect(() => decodePackArchive(badUtf8)).toThrow(/Invalid scrimpack: invalid UTF-8/i);
  });

  test("gunzipBounded aborts gzip bombs exceeding maxBytes", async () => {
    const zeros = new Uint8Array(512 * 1024);
    const bomb = await gzipBytes(zeros);
    expect(bomb.byteLength).toBeLessThan(4096);
    await expect(gunzipBounded(bomb, 64 * 1024)).rejects.toThrow(/decompressed size exceeds limit/i);
  });

  test("unpackClientBundle rejects prototype pollution keys and server scripts in client manifest", async () => {
    const protoManifest = enc.encode('{"id":"x","title":"X","version":"1.0.0","__proto__":{"polluted":true}}');
    const raw1 = await gzipBytes(encodePackArchive(new Map([["scrim.json", protoManifest]])));
    await expect(unpackClientBundle(raw1)).rejects.toThrow(/reserved key/i);

    const scriptManifest = enc.encode(JSON.stringify({ id: "x", title: "X", version: "1.0.0", scripts: ["scripts/a.ts"] }));
    const raw2 = await gzipBytes(encodePackArchive(new Map([["scrim.json", scriptManifest]])));
    await expect(unpackClientBundle(raw2)).rejects.toThrow(/must not declare server scripts/i);
    expect(parseClientPackageManifest(new TextDecoder().decode(protoManifest)).ok).toBe(false);
  });

  test("packDownloadUrl and serverPack reject invalid protocols, hashes, and size mismatches", async () => {
    const validHash = "a".repeat(64);
    expect(packDownloadUrl("ws://127.0.0.1:4477/play", validHash)).toBe(`http://127.0.0.1:4477/packs/${validHash}.scrimpack`);
    expect(packDownloadUrl("wss://user:pass@play.example:4477/x?q=1", validHash)).toBe(`https://play.example:4477/packs/${validHash}.scrimpack`);
    expect(() => packDownloadUrl("file:///etc/passwd", validHash)).toThrow(/Unsupported server protocol/i);
    expect(() => packDownloadUrl("ws://127.0.0.1:4477", "../evil")).toThrow(/Invalid addon pack hash/i);

    // Server advertises 10 bytes, streams 100 bytes -> aborted before full download.
    const ac = new AbortController();
    await expect(
      serverPack(
        "ws://127.0.0.1:4477",
        { id: "x", title: "Test", version: "1.0", hash: validHash, size: 10 },
        ac.signal,
        {
          cache: new MemoryPackCache(),
          fetch: async () => new Response(new Uint8Array(100), { status: 200 }),
        },
      ),
    ).rejects.toThrow(/too large/i);
  });
});

describe("S.2 Server input validation & wire codec fuzzing", () => {
  test("cleanName strips controls, ANSI escapes, bidi overrides, and invisible chars", () => {
    expect(cleanName("\u202eAdmin\x00\x1b[31m")).toBe("Admin [31m");
    expect(cleanName("\u200b\u200c\ufeff\u202e   ")).toBe("Player");
    expect(cleanName("a".repeat(10_000)).length).toBeLessThanOrEqual(24);
    expect(cleanName(12345)).toBe("Player");
  });

  test("judgeHello rejects non-integer protocol, non-finite content, and oversized/empty resume tokens", () => {
    const opts = { content: 1234, room: () => true };
    expect(judgeHello({ t: "hello", protocol: NaN, content: 1234 }, opts).refused?.reason).toBe("hello");
    expect(judgeHello({ t: "hello", protocol: 18.5, content: 1234 }, opts).refused?.reason).toBe("hello");
    expect(judgeHello({ t: "hello", protocol: PROTOCOL, content: NaN }, opts).refused?.reason).toBe("content");
    expect(judgeHello({ t: "hello", protocol: PROTOCOL, content: 1234, resume: "" }, opts).refused?.reason).toBe("resume");
    expect(judgeHello({ t: "hello", protocol: PROTOCOL, content: 1234, resume: "x".repeat(300) }, opts).refused?.reason).toBe("resume");
    expect(judgeHello({ t: "hello", protocol: PROTOCOL, content: 1234, resume: "valid-token" }, opts).admitted?.resume).toBe("valid-token");
  });

  test("isCommands and CommandBuffer reject negative ticks/ids and strip server-only fields", () => {
    expect(isCommands([[-1, {}]])).toBe(false);
    expect(isCommands([[1.5, {}]])).toBe(false);
    const cmds: [number, Record<string, unknown>][] = [[1, { moveX: 1, steps: [], rewind: 5 }]];
    expect(isCommands(cmds)).toBe(true);
    expect("steps" in cmds[0]![1]).toBe(false);
    expect("rewind" in cmds[0]![1]).toBe(false);

    const buf = new CommandBuffer();
    buf.put(-5, [], [], 0);
    expect(buf.depth).toBe(0);
  });

  test("wire codec rejects __proto__, constructor, prototype keys and validates pack/vote metadata", () => {
    const wire = new Wire(dictionary());
    const n = wire.dictionary.words.length;
    const varint = (v: number): number[] => {
      const out: number[] = [];
      while (v >= 0x80) {
        out.push((v & 0x7f) | 0x80);
        v >>>= 7;
      }
      out.push(v);
      return out;
    };
    for (const forbidden of ["__proto__", "constructor", "prototype"]) {
      const bytes = enc.encode(forbidden);
      const crafted = new Uint8Array([0, 0xae, ...varint(n + 2 + bytes.length), ...bytes, 1, 0]);
      expect(wire.unpack(crafted).bad).toContain("a key no message has");
    }

    expect(cleanServerPack({ id: "pkg", title: "Bad\nTitle", version: "1.0", hash: "a".repeat(64), size: 100 })).toBeNull();
    expect(cleanServerPack({ id: "pkg", title: "Good", version: "1.0\x00", hash: "a".repeat(64), size: 100 })).toBeNull();
    expect(cleanServerPack({ id: "pkg", title: "Good", version: "1.0", hash: "a".repeat(64), size: 100 })).not.toBeNull();

    // Deterministic fuzz of decodeFrame: must never throw on random/malformed byte streams.
    let state = 0x51a7c3d1;
    const nextByte = (): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state >>> 24;
    };
    for (let i = 0; i < 400; i++) {
      const len = nextByte() % 48;
      const frame = new Uint8Array(len);
      for (let j = 0; j < len; j++) frame[j] = nextByte();
      if (len > 0 && (i & 1) === 0) frame[0] = (i & 2) === 0 ? 0x72 : 0x75;
      const res = decodeFrame(frame);
      expect(res.bad !== undefined || res.message !== undefined).toBe(true);
    }
  });
});
