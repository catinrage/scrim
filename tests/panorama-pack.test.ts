/**
 * Tests for Scrim Panorama package & manifest support (`ui/` in `.scrimpack`, TS transpilation,
 * desktop `AddonFolder`, `scrim-ui.d.ts` scaffolding, and Scrim Tools `scaffoldCustomUi`).
 */
import { afterEach, describe, expect, test } from "bun:test";
import * as nodeFs from "node:fs";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AddonFolder, createAddonPackage, nodeAddonFs } from "../desktop/addons";
import { loadAddonPackage } from "../server/packages";
import { parseLocalPackagePayload } from "../src/client/addons";
import { cleanToolsProjectPath } from "../src/client/desktop-api";
import {
  DEFAULT_UI_ENTRY,
  gzipBytes,
  isServerScriptPath,
  normalizeClientPackPath,
  normalizeUiAssetPath,
  normalizeUiEntryPath,
  PACK_MAGIC,
  packClientBundle,
  parsePackageManifest,
  resolveUiRelativePath,
  sha256Hex,
  unpackClientBundle,
} from "../src/packages";
import { MemoryProjectStore } from "../src/tools-app/bridge";
import { packAddonClientBundle, scaffoldCustomUi } from "../src/tools-app/pack-tab";
import { buildNewProjectFiles } from "../src/tools-app/project-factory";
import { buildStarterUiFiles } from "../src/ui/panorama/starter";

const enc = new TextEncoder();
const dec = new TextDecoder();
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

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
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("Scrim Panorama manifest & ui/ path allowlist", () => {
  test("parses optional ui manifest section, defaults entry to ui/index.html, and rejects invalid ui entries", () => {
    const defUi = parsePackageManifest("hud-mod", JSON.stringify({ title: "HUD Mod", ui: {} }));
    expect(defUi.ok).toBe(true);
    if (defUi.ok) expect(defUi.manifest.ui).toEqual({ entry: DEFAULT_UI_ENTRY });

    const customUi = parsePackageManifest("hud-mod", JSON.stringify({ title: "HUD Mod", ui: { entry: "ui/app/hud.html" } }));
    expect(customUi.ok).toBe(true);
    if (customUi.ok) expect(customUi.manifest.ui).toEqual({ entry: "ui/app/hud.html" });

    for (const bad of ["index.html", "ui/main.js", "ui/../evil.html", "/ui/index.html", "scripts/index.html", "ui/.hidden.html"]) {
      expect(normalizeUiEntryPath(bad)).toBeNull();
      expect(parsePackageManifest("bad", JSON.stringify({ title: "Bad", ui: { entry: bad } })).ok).toBe(false);
    }
    expect(parsePackageManifest("bad", JSON.stringify({ title: "Bad", ui: { entry: "ui/index.html", extra: true } })).ok).toBe(false);
  });

  test("allows safe UI extensions ONLY under ui/ and strictly rejects scripts/, traversal, and unsafe extensions", () => {
    const allowedUi = [
      "ui/index.html",
      "ui/style.css",
      "ui/main.js",
      "ui/icons/logo.svg",
      "ui/img/bg.png",
      "ui/img/banner.webp",
      "ui/img/photo.jpg",
      "ui/fonts/tektur.woff2",
      "ui/strings.json",
    ];
    for (const p of allowedUi) {
      expect(normalizeUiAssetPath(p)).toBe(p);
      expect(normalizeClientPackPath(p)).toBe(p);
      expect(isServerScriptPath(p)).toBe(false);
    }

    const rejected = [
      // Disallowed outside ui/
      "index.html",
      "style.css",
      "main.js",
      "icon.svg",
      "font.woff2",
      "assets/icon.svg",
      // Server scripts strictly excluded
      "scripts/main.ts",
      "scripts/helper.js",
      "scripts/ui/index.html",
      "scripts/data.json",
      // Disallowed inside ui/
      "ui/main.ts",
      "ui/types.d.ts",
      "ui/mod.mjs",
      "ui/mod.cjs",
      "ui/native.wasm",
      "ui/tsconfig.json",
      "scrim-ui.d.ts",
      // Traversal / absolute / hidden
      "ui/../scripts/main.js",
      "../ui/index.html",
      "/ui/index.html",
      "ui/.secret.json",
      "ui\\index.html",
    ];
    for (const bad of rejected) {
      expect(normalizeClientPackPath(bad)).toBeNull();
    }

    // Relative path resolution stays locked inside ui/.
    expect(resolveUiRelativePath("ui/index.html", "./style.css")).toBe("ui/style.css");
    expect(resolveUiRelativePath("ui/sub/page.html", "../icons/a.svg")).toBe("ui/icons/a.svg");
    expect(resolveUiRelativePath("ui/index.html", "../scripts/secret.ts")).toBeNull();
    expect(resolveUiRelativePath("ui/index.html", "https://evil.example/a.js")).toBeNull();
    expect(resolveUiRelativePath("ui/index.html", "//evil.example/a.js")).toBeNull();
  });
});

describe(".scrimpack UI bundling, TS transpilation, and unpacker security", () => {
  test("transpiles ui/*.ts to ui/*.js during packing, exposes uiFiles/uiEntry, and excludes scripts/**", async () => {
    const parsed = parsePackageManifest(
      "pano-demo",
      JSON.stringify({
        id: "pano-demo",
        title: "Panorama Demo",
        baseMode: "tdm",
        scripts: ["scripts/server.ts"],
        ui: { entry: "ui/index.html" },
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const files = new Map<string, Uint8Array>([
      ["scripts/server.ts", enc.encode("export const SECRET = 'server-only';")],
      ["ui/index.html", enc.encode('<!doctype html><html><head><link rel="stylesheet" href="./style.css"></head><body><script src="./main.js"></script></body></html>')],
      ["ui/style.css", enc.encode("body { color: gold; }")],
      ["ui/main.ts", enc.encode("const label: string = 'Hello Panorama';\nScrimUI.send('ready', { label });")],
      ["ui/icon.svg", enc.encode("<svg xmlns='http://www.w3.org/2000/svg'/>")],
      ["ui/font.woff2", new Uint8Array([0x77, 0x4f, 0x46, 0x32])],
      ["ui/evil.wasm", new Uint8Array([0, 97, 115, 109])],
      ["ui/types.d.ts", enc.encode("declare const x: number;")],
      ["root-evil.html", enc.encode("<script>alert(1)</script>")],
    ]);

    const packed = await packClientBundle(parsed.manifest, files);
    expect(packed.files).toEqual([
      "scrim.json",
      "ui/font.woff2",
      "ui/icon.svg",
      "ui/index.html",
      "ui/main.js",
      "ui/style.css",
    ]);
    expect(packed.files.some((f) => f.startsWith("scripts/") || f.endsWith(".ts") || f.endsWith(".wasm"))).toBe(false);

    const unpacked = await unpackClientBundle(packed.bytes, packed.hash);
    expect(unpacked.uiEntry).toBe("ui/index.html");
    expect(unpacked.uiFiles?.size).toBe(5);
    expect(dec.decode(unpacked.uiFiles!.get("ui/main.js")!)).toContain("Hello Panorama");
    expect(dec.decode(unpacked.uiFiles!.get("ui/main.js")!)).not.toContain(": string");
    expect(unpacked.assets.size).toBe(0);
  });

  test("unpacker rejects raw ui/*.ts, traversal inside archive, and missing declared ui.entry", async () => {
    const manifestWithUi = enc.encode(JSON.stringify({ id: "x", title: "X", version: "1.0.0", baseMode: "dm", ui: { entry: "ui/index.html" } }));

    // Missing declared ui.entry fails unpack.
    const gzMissing = await gzipBytes(rawArchive([["scrim.json", manifestWithUi]]));
    await expect(unpackClientBundle(gzMissing, await sha256Hex(gzMissing))).rejects.toThrow(/declared ui entry/);

    // Raw .ts or traversal inside ui/ fails unpack.
    for (const bad of ["ui/main.ts", "ui/../scripts/a.js", "ui/bad.wasm", "scripts/ui.js"]) {
      const gz = await gzipBytes(rawArchive([["scrim.json", manifestWithUi], ["ui/index.html", enc.encode("<html></html>")], [bad, enc.encode("x")]]));
      await expect(unpackClientBundle(gz, await sha256Hex(gz))).rejects.toThrow(/unsafe or disallowed/);
    }
  });
});

describe("Desktop AddonFolder, Server loader, and Scrim Tools Custom UI scaffolding", () => {
  test("scaffolds ui/, auto-syncs scrim-ui.d.ts, loads via server & desktop, and compiles starter ui/main.ts against scrim-ui.d.ts", async () => {
    const root = makeTempDir("scrim-pano-pkg-");
    const addonsDir = join(root, "addons");
    mkdirSync(addonsDir);
    const fs = nodeAddonFs(nodeFs);
    const created = createAddonPackage(addonsDir, { id: "pano-arena", title: "Pano Arena", baseMode: "tdm", baseMap: "dust-yard" }, fs, join);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const transpiler = new Bun.Transpiler({ loader: "ts", target: "browser" });
    const folder = new AddonFolder(addonsDir, fs, join, (code) => transpiler.transformSync(code));

    // Before ui/ exists, scrim-ui.d.ts is not written and writeProjectFile accepts ui/* allowlist.
    expect(existsSync(join(created.dir, "scrim-ui.d.ts"))).toBe(false);
    expect(cleanToolsProjectPath("ui/index.html")).toBe("ui/index.html");
    expect(cleanToolsProjectPath("ui/main.ts")).toBe("ui/main.ts");
    expect(cleanToolsProjectPath("ui/types.d.ts")).toBeNull();
    expect(cleanToolsProjectPath("ui/../evil.ts")).toBeNull();

    // Scaffold starter UI via Scrim Tools workflow directly through AddonFolder.writeProjectFile!
    const projBefore = folder.readProject("pano-arena")!;
    const scaffoldRes = await scaffoldCustomUi(projBefore, async (id, rel, content) => folder.writeProjectFile(id, rel, content));
    expect(scaffoldRes.ok).toBe(true);
    if (!scaffoldRes.ok) return;

    expect(existsSync(join(created.dir, "ui", "index.html"))).toBe(true);
    expect(existsSync(join(created.dir, "ui", "style.css"))).toBe(true);
    expect(existsSync(join(created.dir, "ui", "main.ts"))).toBe(true);
    expect(existsSync(join(created.dir, "scrim-ui.d.ts"))).toBe(true);
    expect(existsSync(join(created.dir, "ui", "tsconfig.json"))).toBe(true);
    expect(readFileSync(join(created.dir, "scrim-ui.d.ts"), "utf8")).toContain("interface ScrimUIApi");

    // Verify starter ui/main.ts type-checks cleanly against generated scrim-ui.d.ts and ui/tsconfig.json!
    const tsc = Bun.spawnSync([join(import.meta.dir, "..", "node_modules/.bin/tsc"), "-p", join(created.dir, "ui", "tsconfig.json")]);
    expect({ exit: tsc.exitCode, out: tsc.stdout.toString(), err: tsc.stderr.toString() }).toEqual({ exit: 0, out: "", err: "" });

    // Desktop packageData reads transpiled ui/main.js for local single-player play.
    const payload = folder.packageData("pano-arena");
    expect(payload?.uiEntry).toBe("ui/index.html");
    expect(payload?.uiFiles?.["ui/main.js"]).toBeDefined();
    const localPkg = parseLocalPackagePayload(payload!);
    expect(localPkg.ui?.entry).toBe("ui/index.html");
    expect(localPkg.ui?.files.has("ui/main.js")).toBe(true);

    // Server loader loads and packs .scrimpack cleanly with transpiled ui/main.js and 0 server scripts.
    const serverPkg = await loadAddonPackage(root, "pano-arena");
    expect(serverPkg.pack.files).toContain("ui/index.html");
    expect(serverPkg.pack.files).toContain("ui/style.css");
    expect(serverPkg.pack.files).toContain("ui/main.js");
    expect(serverPkg.pack.files.some((f) => f.startsWith("scripts/") || f.endsWith(".ts"))).toBe(false);

    // Scrim Tools MemoryProjectStore + packAddonClientBundle works in browser mode too.
    const mem = new MemoryProjectStore();
    const built = buildNewProjectFiles({ id: "mem-hud", title: "Mem HUD", baseMode: "dm", startingMap: "dust-yard" });
    mem.put(built.files, { "scripts/main.ts": built.scriptCode });
    const memUi = await scaffoldCustomUi(mem.get("mem-hud")!, async (id, rel, text) => mem.writeFile(id, rel, text));
    expect(memUi.ok).toBe(true);
    if (!memUi.ok) return;
    const preview = await packAddonClientBundle(memUi.project);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.scriptsExcludedConfirmed).toBe(true);
    expect(preview.entries.some((e) => e.path === "ui/index.html" && e.category === "UI")).toBe(true);
    expect(preview.entries.some((e) => e.path === "ui/main.js" && e.category === "UI")).toBe(true);

    // Starter files helper smoke check.
    const starter = buildStarterUiFiles("Test <Game>");
    expect(starter["ui/index.html"]).toContain("Test &lt;Game&gt;");
    writeFileSync(join(created.dir, "ui", "extra.json"), '{"v":1}');
    expect(folder.readProject("pano-arena")?.uiFiles).toContain("ui/extra.json");
  }, 20_000);
});
