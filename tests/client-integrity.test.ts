/**
 * Client install integrity tests:
 * 1. Pure `integrity.json` manifest & claim parsing/validation (`src/core/integrity.ts`).
 * 2. Build-time manifest generation & runtime SHA-256 verification (`desktop/integrity.ts`).
 * 3. Electron FuseV1 hardening policy (`desktop/fuses.ts`).
 * 4. `sv.pure` & `sv.pure_hash` server door enforcement, CLI config, and console cvars.
 */
import { afterEach, describe, expect, test } from "bun:test";
import { FuseV1Options, FuseVersion } from "@electron/fuses";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desktopFuseConfig } from "../desktop/fuses";
import { computeDirBundleHash, verifyInstallIntegrity, writeInstallIntegrityManifest } from "../desktop/integrity";
import { configOf, parseArgs } from "../server/config";
import {
  cleanClientIntegrityClaim,
  cleanIntegrityReport,
  INTEGRITY_FILE,
  isSha256Hex,
  parseIntegrityManifest,
  serializeIntegrityManifest,
} from "../src/core/integrity";
import { PROTOCOL, type JoinMessage } from "../src/net/protocol";
import { judgeHello } from "../src/server/door";

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function mkTemp(): string {
  const d = mkdtempSync(join(tmpdir(), "scrim-integrity-"));
  tempDirs.push(d);
  return d;
}

describe("pure integrity manifest & claim validation (src/core/integrity.ts)", () => {
  test("round-trips valid manifests and rejects malformed or path-traversal keys", () => {
    const raw = serializeIntegrityManifest({
      version: 1,
      build: "0.4.0 (abcd1234)",
      bundleHash: HASH_A,
      files: { "scrim-server.exe": HASH_B, "app.asar": HASH_A },
    });
    const parsed = parseIntegrityManifest(raw);
    expect(parsed).toEqual({
      version: 1,
      build: "0.4.0 (abcd1234)",
      bundleHash: HASH_A,
      files: { "app.asar": HASH_A, "scrim-server.exe": HASH_B },
    });

    expect(parseIntegrityManifest("not json")).toBeNull();
    expect(parseIntegrityManifest(JSON.stringify({ version: 2, build: "0.4.0", bundleHash: HASH_A, files: { "app.asar": HASH_A } }))).toBeNull();
    expect(parseIntegrityManifest(JSON.stringify({ version: 1, build: "0.4.0", bundleHash: "short", files: { "app.asar": HASH_A } }))).toBeNull();
    expect(parseIntegrityManifest(JSON.stringify({ version: 1, build: "0.4.0", bundleHash: HASH_A, files: { "../evil": HASH_A } }))).toBeNull();
    expect(parseIntegrityManifest(JSON.stringify({ version: 1, build: "0.4.0", bundleHash: HASH_A, files: {} }))).toBeNull();
  });

  test("sanitizes IPC integrity reports and client integrity claims", () => {
    expect(cleanIntegrityReport({ ok: true, verified: true, build: "0.4.0", bundleHash: HASH_A, missing: [], mismatched: [] })).toEqual({
      ok: true,
      verified: true,
      build: "0.4.0",
      bundleHash: HASH_A,
      missing: [],
      mismatched: [],
    });
    expect(cleanIntegrityReport({ ok: "yes" })).toBeNull();

    expect(cleanClientIntegrityClaim({ verified: true, hash: HASH_A })).toEqual({ verified: true, hash: HASH_A });
    // A `verified: true` claim with a bad/empty hash is downgraded to `verified: false`.
    expect(cleanClientIntegrityClaim({ verified: true, hash: "bad" })).toEqual({ verified: false, hash: "" });
    expect(cleanClientIntegrityClaim(null)).toBeUndefined();
  });
});

describe("desktop build manifest & runtime verification (desktop/integrity.ts)", () => {
  test("verifies intact packaged resources and detects 1-byte tampering, deletions, and corrupted manifests", async () => {
    const root = mkTemp();
    const distDir = join(root, "dist");
    const pkgDir = join(root, "packaged");
    const resDir = join(pkgDir, "resources");
    mkdirSync(distDir, { recursive: true });
    mkdirSync(resDir, { recursive: true });

    writeFileSync(join(distDir, "index.html"), "<html>ok</html>");
    writeFileSync(join(distDir, "chunk-12345678.js"), "console.warn('ok');");
    writeFileSync(join(distDir, "build.json"), '{"version":"0.4.0","commit":"aaaa1111","built":"2026-12-07 19:00"}');
    writeFileSync(join(resDir, "app.asar"), "fake-asar-payload-bytes");
    writeFileSync(join(resDir, "scrim-server.exe"), "fake-server-binary-bytes");

    const bundleHash = await computeDirBundleHash(distDir);
    expect(isSha256Hex(bundleHash)).toBe(true);

    const manifest = await writeInstallIntegrityManifest(pkgDir, distDir, "0.4.0 (aaaa1111)", "scrim-server.exe");
    expect(manifest.bundleHash).toBe(bundleHash);

    // 1. Clean install passes.
    const clean = await verifyInstallIntegrity(resDir);
    expect(clean).toEqual({
      ok: true,
      verified: true,
      build: "0.4.0 (aaaa1111)",
      bundleHash,
      missing: [],
      mismatched: [],
    });

    // 2. Tampering with 1 byte of app.asar fails verification and clears bundleHash.
    writeFileSync(join(resDir, "app.asar"), "fake-asar-payload-byteZ");
    const tampered = await verifyInstallIntegrity(resDir);
    expect(tampered.ok).toBe(false);
    expect(tampered.verified).toBe(true);
    expect(tampered.bundleHash).toBe("");
    expect(tampered.mismatched).toEqual(["app.asar"]);
    expect(tampered.missing).toEqual([]);
    expect(tampered.reason).toContain("app.asar");

    // 3. Deleting scrim-server.exe reports it missing.
    writeFileSync(join(resDir, "app.asar"), "fake-asar-payload-bytes");
    unlinkSync(join(resDir, "scrim-server.exe"));
    const missing = await verifyInstallIntegrity(resDir);
    expect(missing.ok).toBe(false);
    expect(missing.missing).toEqual(["scrim-server.exe"]);
    expect(missing.mismatched).toEqual([]);

    // 4. Corrupting integrity.json itself fails cleanly.
    writeFileSync(join(resDir, INTEGRITY_FILE), "{corrupted");
    const broken = await verifyInstallIntegrity(resDir);
    expect(broken.ok).toBe(false);
    expect(broken.mismatched).toEqual([INTEGRITY_FILE]);
  });
});

describe("Electron FuseV1 hardening policy (desktop/fuses.ts)", () => {
  test("Windows enables embedded ASAR integrity + OnlyLoadAppFromAsar and disables node/inspect/file escapes", () => {
    const win = desktopFuseConfig({ linux: false });
    expect(win.version).toBe(FuseVersion.V1);
    expect(win[FuseV1Options.RunAsNode]).toBe(false);
    expect(win[FuseV1Options.EnableNodeOptionsEnvironmentVariable]).toBe(false);
    expect(win[FuseV1Options.EnableNodeCliInspectArguments]).toBe(false);
    expect(win[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]).toBe(true);
    expect(win[FuseV1Options.OnlyLoadAppFromAsar]).toBe(true);
    expect(win[FuseV1Options.GrantFileProtocolExtraPrivileges]).toBe(false);

    const linux = desktopFuseConfig({ linux: true });
    expect(linux[FuseV1Options.EnableEmbeddedAsarIntegrityValidation]).toBe(false);
    expect(linux[FuseV1Options.OnlyLoadAppFromAsar]).toBe(true);
    expect(linux[FuseV1Options.RunAsNode]).toBe(false);
  });
});

describe("sv.pure & sv.pure_hash server door and CLI config", () => {
  const CONTENT = 0x12345678;
  const baseHello = (over: Partial<JoinMessage> = {}): JoinMessage => ({
    t: "hello",
    protocol: PROTOCOL,
    content: CONTENT,
    name: "Ada",
    ...over,
  });

  test("sv.pure off allows browser/unverified clients; sv.pure on requires verified desktop install and optional hash", () => {
    const doorBase = { content: CONTENT, adminToken: "op-secret", room: () => true };

    // sv.pure off: unverified client admitted.
    expect(judgeHello(baseHello(), { ...doorBase, pure: () => false }).admitted?.name).toBe("Ada");

    // sv.pure on: browser/unverified client refused with reason "integrity".
    expect(judgeHello(baseHello(), { ...doorBase, pure: () => true }).refused).toMatchObject({ t: "refused", reason: "integrity" });
    expect(judgeHello(baseHello({ integrity: { verified: false, hash: "" } }), { ...doorBase, pure: () => true }).refused).toMatchObject({ t: "refused", reason: "integrity" });
    expect(judgeHello(baseHello({ integrity: { verified: true, hash: "not-a-sha256" } }), { ...doorBase, pure: () => true }).refused).toMatchObject({ t: "refused", reason: "integrity" });

    // sv.pure on: verified desktop client admitted.
    expect(judgeHello(baseHello({ integrity: { verified: true, hash: HASH_A } }), { ...doorBase, pure: () => true }).admitted?.name).toBe("Ada");

    // sv.pure on + sv.pure_hash: wrong hash refused, exact hash admitted.
    expect(judgeHello(baseHello({ integrity: { verified: true, hash: HASH_B } }), { ...doorBase, pure: () => true, pureHash: () => HASH_A }).refused).toMatchObject({
      t: "refused",
      reason: "integrity",
    });
    expect(judgeHello(baseHello({ integrity: { verified: true, hash: HASH_A } }), { ...doorBase, pure: () => true, pureHash: () => HASH_A }).admitted?.name).toBe("Ada");

    // Authenticated operator is always admitted even without integrity claim.
    expect(judgeHello(baseHello({ token: "op-secret" }), { ...doorBase, pure: () => true, pureHash: () => HASH_A }).admitted).toEqual({
      name: "Ada",
      operator: true,
    });
  });

  test("server CLI --pure and --pure-hash parse and validate SHA-256 hashes", () => {
    const ok = configOf(undefined, parseArgs(["--pure", `--pure-hash=${HASH_A}`]).values);
    expect(ok.errors).toEqual([]);
    expect(ok.config.pure).toBe(true);
    expect(ok.config.pureHash).toBe(HASH_A);

    const bad = configOf(undefined, parseArgs(["--pure", "--pure-hash=short"]).values);
    expect(bad.errors.some((e) => e.includes("pureHash"))).toBe(true);
  });
});
