/**
 * Local zero-telemetry "Export Bug Report" utility (`desktop/bug-report-core.ts`, `desktop/bug-report.ts`,
 * `desktop/bridge.ts`, `src/ui/settings/`): report collection, secret/token redaction, log & replay size caps,
 * standards-compliant uncompressed ZIP output, bridge rate limiting, and Settings UI integration.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  bugReportFilename,
  crc32,
  createStoreZip,
  LOG_TAIL_MAX_BYTES,
  prepareLogTail,
  REPLAY_ATTACH_MAX_BYTES,
  sanitizeSettings,
  sanitizeText,
  sanitizeValue,
} from "../desktop/bug-report-core";
import { BUG_REPORTS_DIR, exportLocalBugReport } from "../desktop/bug-report";
import { BUG_REPORT_GAP_MS, CHANNEL, serveBridge, type BridgeIpc, type BridgeSender } from "../desktop/bridge";
import { NODE_REPLAY_FS } from "../desktop/replay-fs";
import { ReplayFolder } from "../desktop/replays";
import { SettingsHost } from "../src/client/config/host";
import { SettingsStore } from "../src/client/config/store";
import { UiSounds } from "../src/ui/kit/sounds";
import { rowsOf } from "../src/ui/settings/rows";
import { SettingsScreen } from "../src/ui/settings/screen";
import { fakeEvent, installFakeDom, type FakeDom, type FakeElement } from "./fake-dom";

const utf8Decode = new TextDecoder("utf-8");

/** Minimal ZIP Store parser verifying local headers, central directory, EOCD, and CRC-32 checksums. */
function parseStoreZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Find EOCD at the end (no comment => last 22 bytes).
  const eocdPos = bytes.length - 22;
  expect(view.getUint32(eocdPos, true)).toBe(0x06054b50);
  const entryCount = view.getUint16(eocdPos + 10, true);
  const cdSize = view.getUint32(eocdPos + 12, true);
  const cdOffset = view.getUint32(eocdPos + 16, true);
  expect(cdOffset + cdSize).toBe(eocdPos);

  const files = new Map<string, Uint8Array>();
  let pos = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    expect(view.getUint32(pos, true)).toBe(0x02014b50);
    const method = view.getUint16(pos + 10, true);
    expect(method).toBe(0);
    const expectedCrc = view.getUint32(pos + 16, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    expect(compSize).toBe(uncompSize);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const name = utf8Decode.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    // Verify matching local file header.
    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    const localName = utf8Decode.decode(bytes.subarray(localOffset + 30, localOffset + 30 + localNameLen));
    expect(localName).toBe(name);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const data = bytes.subarray(dataStart, dataStart + compSize);
    expect(crc32(data)).toBe(expectedCrc);
    files.set(name, new Uint8Array(data));
  }
  expect(pos).toBe(eocdPos);
  return files;
}

/** Build a valid minimal `.scrim-replay` file accepted by `ReplayFolder`. */
function fakeReplayBytes(bodyBytes: number): Uint8Array {
  const body = new Uint8Array(bodyBytes);
  for (let i = 0; i < body.length; i++) body[i] = i & 0xff;
  const header = `${JSON.stringify({
    scrim: "replay",
    format: 2,
    tape: 1,
    build: "0.4.0 (806779b6, 2026-12-07)",
    engine: "01234567",
    content: "89abcdef",
    mode: "tdm",
    modeName: "Team Deathmatch",
    map: "dust-yard",
    mapName: "Dust Yard",
    teams: ["Raiders", "Task Force"],
    players: [{ id: 1, name: "Ada", team: 0, bot: false }],
    date: "2026-12-08T12:00:00Z",
    steps: 640,
    ended: "score",
    winner: 0,
    result: "Raiders won",
    kept: false,
    bytes: bodyBytes,
    sum: 0,
  })}\n`;
  const head = new TextEncoder().encode(header);
  const out = new Uint8Array(head.length + body.length);
  out.set(head, 0);
  out.set(body, head.length);
  return out;
}

describe("bug-report sanitization & ZIP encoding", () => {
  test("redacts admin tokens, rcon passwords, query secrets, auth headers, and sensitive env vars", () => {
    const raw = [
      "join ws://example.com:4477/?token=superSecretToken123&password=myPass99&name=Ada",
      "spawn scrim-server --admin-token=AdmTok_XYZ --password=LobbySecret --port=4477",
      "console: rcon_password TopSecretRcon42; sv.password ClanPass; sv_admin_token RootTok",
      "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig",
      "env SCRIM_ADMIN_TOKEN=EnvSecret999 MY_API_KEY=KeyValue777",
      '{"adminToken":"JsonAdminTok","reconnectToken":"RecTok","player":"Ada"}',
    ].join("\n");

    const clean = sanitizeText(raw);
    for (const secret of [
      "superSecretToken123",
      "myPass99",
      "AdmTok_XYZ",
      "LobbySecret",
      "TopSecretRcon42",
      "ClanPass",
      "RootTok",
      "eyJhbGciOiJIUzI1NiJ9.payload.sig",
      "EnvSecret999",
      "KeyValue777",
      "JsonAdminTok",
      "RecTok",
    ]) {
      expect(clean).not.toContain(secret);
    }
    expect(clean).toContain("name=Ada");
    expect(clean).toContain('"player":"Ada"');
    expect(clean).toContain("[REDACTED]");
  });

  test("sanitizes structured settings and nested objects", () => {
    const settings = sanitizeSettings({
      "game.name": "Ada",
      "console.binds": "F9 rcon_password HiddenRconPass; F10 sv.password HiddenServerPass",
      "sv.admin_token": "ShouldNeverLeak",
      "video.scale": 1,
      "audio.master": 0.8,
    });
    expect(settings["game.name"]).toBe("Ada");
    expect(settings["sv.admin_token"]).toBe("[REDACTED]");
    expect(String(settings["console.binds"])).not.toContain("HiddenRconPass");
    expect(String(settings["console.binds"])).not.toContain("HiddenServerPass");

    const obj = sanitizeValue({ ok: true, nested: { api_key: "secret-key", note: "url?token=abc" } }) as Record<string, unknown>;
    expect(obj).toEqual({ ok: true, nested: { api_key: "[REDACTED]", note: "url?token=[REDACTED]" } });
  });

  test("caps log tail to 128 KB and aligns to line boundary", () => {
    const line = "2026-12-08T10:00:00.000Z tick info line with some normal text payload\n";
    const big = line.repeat(3000) + "2026-12-08T10:59:59.000Z FINAL_LINE --admin-token=SecretEnd\n";
    expect(big.length).toBeGreaterThan(LOG_TAIL_MAX_BYTES);

    const tail = prepareLogTail(big, LOG_TAIL_MAX_BYTES);
    expect(tail.truncated).toBe(true);
    expect(new TextEncoder().encode(tail.text).length).toBeLessThanOrEqual(LOG_TAIL_MAX_BYTES);
    expect(tail.text.startsWith("[... truncated to last 128 KB ...]\n")).toBe(true);
    expect(tail.text).toContain("FINAL_LINE --admin-token=[REDACTED]");
    expect(tail.text).not.toContain("SecretEnd");
  });

  test("creates a valid uncompressed ZIP archive and rejects traversal paths", () => {
    const zip = createStoreZip(
      [
        { name: "report.json", data: new TextEncoder().encode('{"ok":true}\n') },
        { name: "scrim.log", data: new TextEncoder().encode("hello log\n") },
      ],
      new Date("2026-12-08T12:00:00Z"),
    );
    const parsed = parseStoreZip(zip);
    expect([...parsed.keys()]).toEqual(["report.json", "scrim.log"]);
    expect(utf8Decode.decode(parsed.get("report.json")!)).toBe('{"ok":true}\n');
    expect(utf8Decode.decode(parsed.get("scrim.log")!)).toBe("hello log\n");
    expect(() => createStoreZip([{ name: "../escape.txt", data: new Uint8Array(1) }])).toThrow();
    expect(bugReportFilename(new Date("2026-12-08T09:05:07Z"))).toBe("scrim-bug-report-20261208-090507.zip");
  });
});

describe("exportLocalBugReport end-to-end", () => {
  const temps: string[] = [];
  afterEach(() => {
    for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  function makeTempDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "scrim-bug-report-"));
    temps.push(dir);
    return dir;
  }

  test("writes valid zip containing report.json, sanitized scrim.log, and latest replay <= 2 MB", () => {
    const dir = makeTempDir();
    const logFile = join(dir, "main.log");
    writeFileSync(
      logFile,
      "2026-12-08T10:00:00Z start Scrim 0.4.0\n2026-12-08T10:00:05Z SCRIM_ADMIN_TOKEN=MustNotAppear\n",
      "utf8",
    );
    const replaysDir = join(dir, "replays");
    const replays = new ReplayFolder(replaysDir, NODE_REPLAY_FS, join);
    const replayBytes = fakeReplayBytes(1024);
    const savedName = replays.save(replayBytes);
    expect(savedName).not.toBeNull();

    const now = new Date("2026-12-08T12:34:56Z");
    const res = exportLocalBugReport({
      userDataDir: dir,
      logFile,
      replays,
      version: "0.4.0",
      commit: "806779b6",
      built: "2026-12-07T23:00:00Z",
      buildLabel: "0.4.0 (806779b6, 2026-12-07)",
      packaged: true,
      toolsMode: false,
      gpuPlan: { backend: "vulkan", own: true, switches: [["use-angle", "vulkan"]], why: "Vulkan" },
      gpuFallback: null,
      gpuFeatures: { gpu_compositing: "enabled", webgl2: "enabled" },
      integrity: { ok: true, verified: true, build: "0.4.0", bundleHash: "abcdef123456", missing: [], mismatched: [] },
      client: {
        settings: { "game.name": "Ada", "video.quality": "high", "console.binds": "F8 rcon_password SecretBind" },
        gpuFacts: ["NVIDIA GeForce RTX 3080", "Vulkan · 1920 × 1080"],
      },
      now,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.path).toBe(join(dir, BUG_REPORTS_DIR, "scrim-bug-report-20261208-123456.zip"));
    const zipBytes = new Uint8Array(readFileSync(res.path));
    expect(zipBytes.length).toBe(res.bytes);

    const files = parseStoreZip(zipBytes);
    expect(files.has("README.txt")).toBe(true);
    const readmeText = utf8Decode.decode(files.get("README.txt")!);
    expect(readmeText).toContain("https://github.com/catinrage/scrim/issues/new?template=bug_report.yml");
    expect(readmeText).toContain("version=0.4.0");
    expect(readmeText).toContain("scrim-bug-report-20261208-123456.zip");
    expect(files.has("report.json")).toBe(true);
    expect(files.has("scrim.log")).toBe(true);
    expect(files.has(savedName!)).toBe(true);
    expect(files.get(savedName!)).toEqual(replayBytes);

    const logText = utf8Decode.decode(files.get("scrim.log")!);
    expect(logText).toContain("start Scrim 0.4.0");
    expect(logText).not.toContain("MustNotAppear");

    const report = JSON.parse(utf8Decode.decode(files.get("report.json")!)) as Record<string, unknown>;
    expect(report.app).toMatchObject({ version: "0.4.0", commit: "806779b6", packaged: true });
    expect(report.integrity).toMatchObject({ ok: true, verified: true, bundleHash: "abcdef123456" });
    expect((report.settings as Record<string, unknown>)["console.binds"]).not.toContain("SecretBind");
    expect(report.attachments).toMatchObject({ replayIncluded: savedName, logTruncated: false });

    // Exporting again at the exact same second picks a unique filename without overwriting.
    const res2 = exportLocalBugReport({
      userDataDir: dir,
      logFile,
      replays,
      version: "0.4.0",
      commit: "806779b6",
      built: "2026-12-07T23:00:00Z",
      buildLabel: "0.4.0 (806779b6, 2026-12-07)",
      packaged: true,
      toolsMode: false,
      gpuPlan: { backend: "vulkan", own: true, switches: [], why: "Vulkan" },
      gpuFallback: null,
      gpuFeatures: null,
      integrity: null,
      client: {},
      now,
    });
    expect(res2.ok).toBe(true);
    if (res2.ok) expect(res2.filename).toBe("scrim-bug-report-20261208-123456-1.zip");
  });

  test("skips latest replay when it exceeds the 2 MB cap", () => {
    const dir = makeTempDir();
    const logFile = join(dir, "main.log");
    writeFileSync(logFile, "ok\n", "utf8");
    const replays = new ReplayFolder(join(dir, "replays"), NODE_REPLAY_FS, join);
    const bigReplay = fakeReplayBytes(REPLAY_ATTACH_MAX_BYTES + 128);
    expect(replays.save(bigReplay)).not.toBeNull();

    const res = exportLocalBugReport({
      userDataDir: dir,
      logFile,
      replays,
      version: "0.4.0",
      commit: "806779b6",
      built: "2026-12-07T23:00:00Z",
      buildLabel: "0.4.0",
      packaged: false,
      toolsMode: false,
      gpuPlan: { backend: "default", own: true, switches: [], why: "OpenGL" },
      gpuFallback: null,
      gpuFeatures: null,
      integrity: null,
      client: {},
      now: new Date("2026-12-08T12:00:00Z"),
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const files = parseStoreZip(new Uint8Array(readFileSync(res.path)));
    expect([...files.keys()]).toEqual(["README.txt", "report.json", "scrim.log"]);
    const report = JSON.parse(utf8Decode.decode(files.get("report.json")!)) as { attachments: { replayIncluded: string | null; replaySkippedReason?: string } };
    expect(report.attachments.replayIncluded).toBeNull();
    expect(report.attachments.replaySkippedReason).toContain("exceeds 2 MB cap");
  });
});

describe("desktop bridge & Settings UI wiring", () => {
  let dom: FakeDom | null = null;
  afterEach(() => {
    dom?.restore();
    dom = null;
  });

  test("serveBridge enforces origin trust and rate limiting for CHANNEL.exportBugReport", async () => {
    const handlers = new Map<string, (sender: BridgeSender, ...args: unknown[]) => unknown>();
    const ipc: BridgeIpc = {
      on() {},
      handle(channel, fn) {
        handlers.set(channel, fn);
      },
      remove(channel) {
        handlers.delete(channel);
      },
    };
    let clock = 10_000;
    let calls = 0;
    const release = serveBridge(ipc, {
      origin: "app://scrim/",
      mode: () => "windowed",
      setMode: () => "windowed",
      quit: () => {},
      log: () => {},
      now: () => clock,
      exportBugReport: async () => {
        calls++;
        return { ok: true, path: "/tmp/scrim-bug-report.zip", filename: "scrim-bug-report.zip", bytes: 512 };
      },
    });

    const fn = handlers.get(CHANNEL.exportBugReport)!;
    expect(fn).toBeDefined();
    // Untrusted origin refused.
    expect(await fn({ url: "https://evil.example/", main: true }, {})).toEqual({ ok: false, error: "Bug report export is unavailable." });
    expect(calls).toBe(0);
    // Trusted main frame succeeds.
    expect(await fn({ url: "app://scrim/index.html", main: true }, { settings: { "game.name": "Ada" } })).toEqual({
      ok: true,
      path: "/tmp/scrim-bug-report.zip",
      filename: "scrim-bug-report.zip",
      bytes: 512,
    });
    expect(calls).toBe(1);
    // Immediate retry rate-limited.
    clock += 100;
    expect(await fn({ url: "app://scrim/index.html", main: true }, {})).toEqual({
      ok: false,
      error: "A bug report was just exported: wait a moment.",
    });
    expect(calls).toBe(1);
    // After gap, allowed again.
    clock += BUG_REPORT_GAP_MS;
    expect((await fn({ url: "app://scrim/index.html", main: true }, {})) as { ok: boolean }).toMatchObject({ ok: true });
    expect(calls).toBe(2);
    release();
    expect(handlers.has(CHANNEL.exportBugReport)).toBe(false);
  });

  test("Settings Game tab shows Export bug report only when desktop bridge provides it, and displays saved status", async () => {
    // Web / no bridge: absent.
    expect(rowsOf("game", { desktop: false }).some((r) => r.kind === "action")).toBe(false);
    expect(rowsOf("game", { desktop: true, bugReport: true }).some((r) => r.kind === "action" && r.id === "export-bug-report")).toBe(true);

    const d = (dom = installFakeDom());
    const host = new SettingsHost(new SettingsStore(null), { input: { setBindings: () => {} }, root: d.document.documentElement as never });
    let exported = 0;
    const screen = new SettingsScreen(d.document.body as unknown as HTMLElement, {
      profile: host,
      sounds: new UiSounds(() => null),
      back: "Main",
      mark: "§ 04",
      desktop: true,
      still: true,
      close: () => {},
      facts: () => ["NVIDIA GeForce RTX 3080", "Vulkan · 1920 × 1080"],
      exportBugReport: async () => {
        exported++;
        return { ok: true, path: "/home/user/.config/Scrim/bug-reports/scrim-bug-report-test.zip", filename: "scrim-bug-report-test.zip", bytes: 4200 };
      },
    });
    screen.show();
    screen.go("game");

    const btn = d.document.querySelector<FakeElement>('[data-action="export-bug-report"]');
    expect(btn).not.toBeNull();
    btn!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(exported).toBe(1);
    const status = d.document.querySelector<FakeElement>(".settings-action-status");
    expect(status?.textContent).toBe("Saved scrim-bug-report-test.zip — create a GitHub issue & attach it:");
    expect(status?.title).toBe("Saved to /home/user/.config/Scrim/bug-reports/scrim-bug-report-test.zip");
    expect(status?.classList.contains("is-alarm")).toBe(false);
    const link = d.document.querySelector<FakeElement>(".settings-action-link");
    expect(link?.hidden).toBe(false);
    const href = (link as unknown as { href?: string } | null)?.href ?? "";
    const parsedUrl = new URL(href);
    expect(`${parsedUrl.origin}${parsedUrl.pathname}`).toBe("https://github.com/catinrage/scrim/issues/new");
    expect(parsedUrl.searchParams.get("template")).toBe("bug_report.yml");
    expect(parsedUrl.searchParams.get("platform")).toContain("Desktop App");
    expect(parsedUrl.searchParams.get("version")).toBeTruthy();
    expect(parsedUrl.searchParams.get("attachments")).toContain("scrim-bug-report-test.zip");
    expect(parsedUrl.searchParams.get("attachments")).toContain("NVIDIA GeForce RTX 3080");
    expect(link?.textContent).toContain("Open GitHub Issues");
    // Avoid unused import warning for fakeEvent if needed.
    expect(typeof fakeEvent).toBe("function");
    screen.dispose();
  });

  test("Settings Game tab Check for updates row queries live and displays status + release link", async () => {
    const d = (dom = installFakeDom());
    const host = new SettingsHost(new SettingsStore(null), { input: { setBindings: () => {} }, root: d.document.documentElement as never });
    let checks = 0;
    const screen = new SettingsScreen(d.document.body as unknown as HTMLElement, {
      profile: host,
      sounds: new UiSounds(() => null),
      back: "Main",
      mark: "§ 06",
      desktop: true,
      still: true,
      close: () => {},
      checkForUpdates: async () => {
        checks++;
        return {
          status: "available",
          notice: { version: "0.4.1.2", url: "https://github.com/catinrage/scrim/releases/tag/v0.4.1.2" },
        };
      },
    });
    screen.show();
    screen.go("game");

    const btn = d.document.querySelector<FakeElement>('[data-action="check-updates"]');
    expect(btn).not.toBeNull();
    btn!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(checks).toBe(1);
    const status = d.document.querySelector<FakeElement>(".settings-action-status");
    expect(status?.textContent).toBe("v0.4.1.2 available — update from the Main Menu footer");
    const link = d.document.querySelector<FakeElement>(".settings-action-link");
    expect(link?.hidden).toBe(false);
    expect((link as unknown as { href?: string } | null)?.href).toBe("https://github.com/catinrage/scrim/releases/tag/v0.4.1.2");
    screen.dispose();
  });
});
