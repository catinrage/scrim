/**
 * What ships (tools/shipped.ts): the game is built and the desktop app staged, as `bun run build` and
 * `bun run desktop:build` do it, into a folder of the test's own — and the files there are the minified bundle, its
 * assets and the app's own code: no source file, no source map, no comment of the source, nothing unknown. The
 * lists then refuse what must not ship, and hold the packaged folder to Electron's files, the app and its licences.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundleHandler, withPageHeaders } from "../desktop/bundle";
import { stageApp } from "../desktop/stage";
import { CONTENT_SECURITY_POLICY } from "../src/client/page-policy";
import { parseBuild, type BuildInfo } from "../src/core/build-info";
import { buildGame, withoutComments, type GameBuild } from "../tools/build-game";
import { APP_FILES, filesUnder, GAME_FILES, lacking, PACKAGE_FILES, PACKAGE_REQUIRED, refuseStrangers, strangers } from "../tools/shipped";

const INFO: BuildInfo = { version: "0.1.0", commit: "5c121abc", built: "2026-10-02 11:08" };
const dir = mkdtempSync(join(tmpdir(), "scrim-shipped-"));
const DIST = join(dir, "dist");
const STAGE = join(dir, "stage");
let build: GameBuild;
let dist: string[] = [];
let stage: string[] = [];
const read = (...path: string[]): string => readFileSync(join(dir, ...path), "utf8");

beforeAll(async () => {
  build = await buildGame(DIST, INFO);
  await stageApp(STAGE, DIST, INFO);
  dist = await filesUnder(DIST);
  stage = await filesUnder(STAGE);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the game's build (dist/)", () => {
  test("the page, one script, one stylesheet, the images they name, the build's number and the notices — and nothing else", () => {
    expect(strangers(dist, GAME_FILES)).toEqual([]);
    // One page, one script, one stylesheet, the number and the notices; whatever else is there is an asset by its hash
    // (the icons today: another image a stylesheet or the page comes to name joins them without a change here).
    const kinds = dist.map((f) => f.replace(/-[a-z0-9]{8}\./, "-<hash>.")).sort();
    // (And the script engine's WebAssembly: src/script/engine/wasm.ts.)
    expect(kinds.filter((f) => !/-<hash>\.(?:png|jpg|webp|svg|woff2|mp3|wasm)$/.test(f))).toEqual(["THIRD-PARTY-NOTICES.md", "build.json", "chunk-<hash>.css", "chunk-<hash>.js", "index.html"]);
    expect(kinds).toContain("scrim-256-<hash>.png");
    // What the build says it made is what is in the folder.
    expect(build.files.map((f) => f.path).sort()).toEqual(dist);
    expect(parseBuild(read("dist", "build.json"))).toEqual(INFO);
  });

  test("no debug interface: the release has no window.__scrim, nothing registers a helper, and its own app knows it has none", () => {
    const js = read("dist", dist.find((f) => f.endsWith(".js"))!);
    // (src/core/debug-gate.ts: the bundler wrote `false` for the gate, and cut what stands behind it.)
    expect(js.includes("__scrim")).toBe(false);
    expect(js.includes("SCRIM_DEBUG_API")).toBe(false);
    expect(js.includes("debugStep")).toBe(false);
    // The app's main process is told the same: a test run of it says it has nothing for a check to drive.
    const main = read("stage", "main.js");
    expect(main.includes("SCRIM_DEBUG_API")).toBe(false);
    expect(main).toContain("This app is a release");
  });

  test("a check build has the harness (what the desktop checks drive), and its app knows it", async () => {
    const checks = join(dir, "dist-check");
    await buildGame(checks, INFO, { checks: true });
    const js = readFileSync(join(checks, (await filesUnder(checks)).find((f) => f.endsWith(".js"))!), "utf8");
    expect(js.includes("__scrim")).toBe(true);
    expect(js.includes("SCRIM_DEBUG_API")).toBe(false);
  });

  test("no source file and no source map; no file points at a map", () => {
    expect(dist.filter((f) => /\.(ts|tsx|map)$/.test(f))).toEqual([]);
    for (const f of dist.filter((f) => /\.(js|css|html)$/.test(f))) expect({ f, map: read("dist", f).includes("sourceMappingURL") }).toEqual({ f, map: false });
  });

  test("the script is minified, names no file of the source, and carries the build's number", () => {
    const js = read("dist", dist.find((f) => f.endsWith(".js"))!);
    // (Minified: long lines. The source's are under 250 characters.)
    expect(js.length / js.split("\n").length).toBeGreaterThan(150);
    expect(js.match(/\bsrc\/[\w/-]+\.ts\b/g) ?? []).toEqual([]);
    expect(js).toContain(INFO.commit);
  });

  test("no comment of the shaders is in the script: neither the GLSL's own nor the modules' around it", async () => {
    const js = read("dist", dist.find((f) => f.endsWith(".js"))!);
    const glsl = join(import.meta.dir, "../src/render/glsl");
    const left: string[] = [];
    let sampled = 0;
    for await (const name of new Glob("*.ts").scan(glsl)) {
      // The three longest comment lines of each module: prose that is nowhere else.
      const comments = (await Bun.file(join(glsl, name)).text())
        .split("\n")
        .map((l) => /^\s*(?:\/\/|\*|\/\*\*?)\s?(.*)$/.exec(l)?.[1]?.trim() ?? "")
        .filter((c) => c.length >= 60 && !c.includes("${"))
        .sort((a, b) => b.length - a.length)
        .slice(0, 3);
      for (const c of comments) {
        sampled++;
        if (js.includes(c)) left.push(`${name}: ${c}`);
      }
    }
    expect(sampled).toBeGreaterThan(150);
    expect(left).toEqual([]);
  });

  test("the page: held to its policy, none of its own comments, and only files of the build named", () => {
    const html = read("dist", "index.html");
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />`);
    expect(html).not.toContain("<!--");
    expect(html).not.toMatch(/\n\s*\n/);
    const named = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]!);
    expect(named.length).toBeGreaterThanOrEqual(4);
    for (const address of named) expect({ address, built: address.startsWith("./") && dist.includes(address.slice(2)) }).toEqual({ address, built: true });
    expect(withoutComments("<body>\n    <!-- what fills it (src/ui/game-ui.ts) -->\n    <div id=\"ui\"></div>\n\n    <!-- two\n         lines -->\n  </body>\n")).toBe('<body>\n    <div id="ui"></div>\n  </body>\n');
  });

  test("served as the web server and the app serve it, every file answers with its type and the page's policy", async () => {
    const serve = withPageHeaders(bundleHandler(DIST, null));
    for (const f of ["", ...dist]) {
      const res = await serve(new Request(`http://localhost:3000/${f}`));
      expect({ f, status: res.status, policy: res.headers.get("content-security-policy") === CONTENT_SECURITY_POLICY, typed: res.headers.get("content-type") !== "application/octet-stream" }).toEqual({ f, status: 200, policy: true, typed: true });
    }
  });
});

describe("the app's own files (what goes into its asar)", () => {
  test("the main process, the preload, the package.json Electron starts from, and the game: nothing else", () => {
    expect(strangers(stage, APP_FILES)).toEqual([]);
    expect(stage.filter((f) => !f.startsWith("game/"))).toEqual(["main.js", "package.json", "preload.js"]);
    expect(stage.filter((f) => f.startsWith("game/")).map((f) => f.slice(5))).toEqual(dist);
    expect(stage.filter((f) => /\.(ts|tsx|map)$/.test(f) || f.includes("node_modules"))).toEqual([]);
    expect(JSON.parse(read("stage", "package.json"))).toEqual({ name: "scrim", productName: "Scrim", version: INFO.version, private: true, type: "commonjs", main: "main.js" });
  });

  test("the app's code is minified like the game's, stamped with the same build, and asks for no module but Electron and Node's own", () => {
    for (const f of ["main.js", "preload.js"]) {
      const js = read("stage", f);
      expect({ f, minified: js.length / js.split("\n").length > 150, map: js.includes("sourceMappingURL") }).toEqual({ f, minified: true, map: false });
      const required = [...js.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]!);
      expect({ f, others: required.filter((name) => name !== "electron" && !name.startsWith("node:")) }).toEqual({ f, others: [] });
    }
    expect(read("stage", "main.js")).toContain(INFO.commit);
    // The sandboxed preload: Electron alone.
    expect([...read("stage", "preload.js").matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1])).toEqual(["electron"]);
  });
});

describe("the lists of what ships (tools/shipped.ts)", () => {
  test("a source file, a source map, a test, a tool, a doc, an env file, a module folder: none may be in a build", () => {
    const never = ["main.ts", "src/main.ts", "src/render/glsl/scene.ts", "chunk-abcd1234.js.map", "index.html.map", "tests/sim.test.ts", "tools/build.ts", "docs/plan/README.md", "README.md", "AGENTS.md", ".env", ".env.local", "node_modules/electron/index.js", "package.json", "bun.lock", "tsconfig.json", "chunk-abcd1234.ts", "notes.txt"];
    expect(strangers(never, GAME_FILES)).toEqual(never);
    expect(strangers(never.filter((f) => f !== "package.json").flatMap((f) => [f, `game/${f}`]), APP_FILES)).toEqual(never.filter((f) => f !== "package.json").flatMap((f) => [f, `game/${f}`]));
    expect(() => refuseStrangers("dist", ["index.html", "chunk-abcd1234.js.map"], GAME_FILES)).toThrow(/chunk-abcd1234\.js\.map.*tools\/shipped\.ts/);
    expect(() => refuseStrangers("dist", ["index.html", "chunk-abcd1234.js"], GAME_FILES)).not.toThrow();
    // (A file of the game is one in the asar only under game/, and the app's own are not the game's.)
    expect(strangers(["chunk-abcd1234.js", "game/main.js"], APP_FILES)).toEqual(["chunk-abcd1234.js", "game/main.js"]);
  });

  /** The packaged folder as Electron 44 for Windows and the app's packaging make it. */
  const LOCALES = "af am ar bg bn ca cs da de el en-GB en-US es-419 es et fa fi fil fr gu he hi hr hu id it ja kn ko lt lv ml mr ms nb nl pl pt-BR pt-PT ro ru sk sl sr sv sw ta te th tr uk ur vi zh-CN zh-TW".split(" ");
  const PACKAGED = [
    "LICENSE",
    "LICENSES.chromium.html",
    "Scrim-Tools.cmd",
    "Scrim.exe",
    "chrome_100_percent.pak",
    "chrome_200_percent.pak",
    "d3dcompiler_47.dll",
    "dxcompiler.dll",
    "dxil.dll",
    "ffmpeg.dll",
    "icudtl.dat",
    ...LOCALES.map((l) => `locales/${l}.pak`),
    "resources.pak",
    "resources/THIRD-PARTY-NOTICES.md",
    "resources/app.asar",
    "resources/integrity.json",
    "resources/scrim-server.exe",
    "resources/scrim.ico",
    "snapshot_blob.bin",
    "v8_context_snapshot.bin",
    "version",
    "vk_swiftshader.dll",
    "vk_swiftshader_icd.json",
    "vulkan-1.dll",
  ];

  test("the packaged folder: Electron's files, the app's asar, its integrity manifest, its icon, the notices, the Tools launcher, and the server it hosts with — 78 files, none else", () => {
    expect(PACKAGED.length).toBe(78);
    expect(strangers(PACKAGED, PACKAGE_FILES)).toEqual([]);
    const never = ["resources/app/main.js", "resources/app/src/main.ts", "resources/default_app.asar", "resources/app.asar.unpacked/x.node", "resources/app.asar.map", "Scrim.exe.map", "debug.log", ".env", "locales/readme.txt", "src/main.ts", "resources/scrim-server", "resources/server.json", "scrim-server.exe"];
    expect(strangers([...PACKAGED, ...never], PACKAGE_FILES)).toEqual(never);
  });

  test("without the licences of what it is built on, the notices or the app, it is not a release", () => {
    expect(lacking(PACKAGED, PACKAGE_REQUIRED)).toEqual([]);
    for (const file of ["LICENSE", "LICENSES.chromium.html", "resources/THIRD-PARTY-NOTICES.md", "resources/app.asar", "resources/integrity.json", "resources/scrim-server.exe", "Scrim.exe", "Scrim-Tools.cmd"]) {
      expect(lacking(PACKAGED.filter((f) => f !== file), PACKAGE_REQUIRED)).toEqual([file]);
    }
  });
});
