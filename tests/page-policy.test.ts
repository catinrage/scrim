/**
 * The page's content security policy (src/client/page-policy.ts): the header's text, held here word for word — a
 * change to what the page may load is a change to this file too —, what it never grants, that the desktop app's
 * protocol handler sends it with everything it answers, and that the page's own code asks for nothing it refuses
 * (a page that breaks its policy is refused in silence: no test runs under a browser to say so).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_HOST } from "../desktop/args";
import { bundleHandler, withPageHeaders } from "../desktop/bundle";
import { settingsPage, withSettingsPage } from "../desktop/settings-carry";
import { CONTENT_SECURITY_POLICY, PAGE_HEADERS, PAGE_POLICY } from "../src/client/page-policy";
import { withPolicy } from "../tools/build-game";

const SRC = join(import.meta.dir, "../src");

describe("the page's content security policy", () => {
  test("the header's text", () => {
    expect(CONTENT_SECURITY_POLICY).toBe(
      "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ws: wss: http: https:; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'self'; form-action 'none'",
    );
    expect(PAGE_HEADERS).toEqual({ "content-security-policy": CONTENT_SECURITY_POLICY, "x-content-type-options": "nosniff" });
  });

  test("what it never grants: eval, inline script or style elements, any origin but the page's own — save a game server's socket (and WebAssembly's compiling, for the script engine)", () => {
    const of = (name: string): readonly string[] => PAGE_POLICY.find(([directive]) => directive === name)?.slice(1) ?? [];
    expect(PAGE_POLICY.map(([directive]) => directive)).toEqual([...new Set(PAGE_POLICY.map(([directive]) => directive))]);
    expect(of("default-src")).toEqual(["'self'"]);
    // (WebAssembly may be compiled — the script engine single player hosts its scripts in: src/script/engine/wasm.ts —,
    // the one thing beyond the bundle's own script: JS's eval is still not granted.)
    expect(of("script-src")).toEqual(["'self'", "'wasm-unsafe-eval'"]);
    expect(of("style-src")).toEqual(["'self'"]);
    for (const [directive, ...sources] of PAGE_POLICY) {
      expect(sources.length).toBeGreaterThan(0);
      for (const source of sources) {
        const wasm = directive === "script-src" && source === "'wasm-unsafe-eval'";
        const mapData = directive === "connect-src" && (source === "http:" || source === "https:");
        const panoramaFrame = directive === "frame-src" && source === "blob:";
        expect({ directive, source, ok: wasm || mapData || panoramaFrame || !/unsafe-eval|wasm-unsafe-eval|unsafe-hashes|\*|^https?:|^blob:|^filesystem:/.test(source) }).toEqual({ directive, source, ok: true });
        // Inline is granted to one thing: a `style` attribute an element of the HUD is born with.
        if (source === "'unsafe-inline'") expect(directive).toBe("style-src-attr");
        if (source === "ws:" || source === "wss:") expect(directive).toBe("connect-src");
        if (source === "data:") expect(["img-src", "font-src"]).toContain(directive);
      }
    }
    for (const closed of ["object-src", "base-uri", "form-action"]) expect(of(closed)).toEqual(["'none'"]);
    expect(of("frame-src")).toEqual(["'self'"]);
  });

  describe("the desktop app's protocol handler", () => {
    const root = mkdtempSync(join(tmpdir(), "scrim-policy-"));
    mkdirSync(join(root, "game"));
    writeFileSync(join(root, "game", "index.html"), "<!doctype html><title>Scrim</title>");
    writeFileSync(join(root, "game", "chunk-a.js"), "export {};");
    afterAll(() => rmSync(root, { recursive: true, force: true }));
    const handle = withPageHeaders(withSettingsPage("#120d08", bundleHandler(join(root, "game"), APP_HOST)));

    test("sends the policy, and no guessing at types, with everything it answers: the page, a file, the settings page, a refusal", async () => {
      const answers = [
        await handle(new Request("app://scrim/?menu=0")),
        await handle(new Request("app://scrim/chunk-a.js")),
        await handle(new Request(settingsPage("app://some-older-name"))),
        await handle(new Request("app://scrim/nope.js")),
        await handle(new Request("app://scrim/__bench", { method: "POST", body: "{}" })),
      ];
      expect(answers.map((r) => r.status)).toEqual([200, 200, 200, 404, 405]);
      for (const r of answers) {
        expect(r.headers.get("content-security-policy")).toBe(CONTENT_SECURITY_POLICY);
        expect(r.headers.get("x-content-type-options")).toBe("nosniff");
      }
      // (What a file is stays what the handler said: the headers are added, nothing is taken.)
      expect(answers[1]!.headers.get("content-type")).toStartWith("text/javascript");
    });
  });
});

describe("a production build's page (tools/build-game.ts withPolicy)", () => {
  test("carries the policy in its head, right after its charset: before anything it loads", () => {
    const page = '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8" />\n    <title>Scrim</title>\n    <link rel="stylesheet" href="./chunk-a.css">\n  </head>\n</html>\n';
    const out = withPolicy(page);
    expect(out).toContain(`<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}" />\n    <title>Scrim</title>`);
    expect(out.indexOf("Content-Security-Policy")).toBeLessThan(out.indexOf("<link"));
    // (The policy's text needs no escaping inside the attribute's double quotes.)
    expect(CONTENT_SECURITY_POLICY).not.toMatch(/["&<>]/);
    expect(() => withPolicy("<!doctype html><title>Scrim</title>")).toThrow(/charset/);
  });

  test("the page as it is written has none: the dev server's bundle runs a script of its own in it", async () => {
    expect(await Bun.file(join(SRC, "index.html")).text()).not.toContain("Content-Security-Policy");
  });
});

describe("the page asks for nothing its policy refuses", () => {
  /** What the policy would refuse, and what to do about it. */
  const REFUSED: readonly (readonly [RegExp, string])[] = [
    [/\beval\s*\(|\bnew Function\s*\(/, "script from a string (script-src has no 'unsafe-eval')"],
    [/\bset(?:Timeout|Interval)\s*\(\s*["'`]/, "a timer given a string to run (script-src has no 'unsafe-eval')"],
    // (Markup, not a type's parameter: `WeakMap<object, …>` is no <object>.)
    [/(?<![\w$])<script\b|\bon(?:click|load|error|input|change|submit|key\w+|mouse\w+|pointer\w+)\s*=\s*["']/, "inline script in markup (script-src is the bundle's file only)"],
    [/(?<![\w$])<style\b|createElement\(\s*["']style["']\s*\)/, "a <style> element (style-src is the bundle's stylesheet only; set a custom property, or add a rule to a stylesheet)"],
    [/createObjectURL|["'`]blob:/, "a blob: address (no directive grants blob:: an image, a font or a worker loaded from one needs it added to its directive in src/client/page-policy.ts, with why)"],
    [/\bnew (?:Shared)?Worker\s*\(|serviceWorker\.register|\.addModule\s*\(/, "a worker or a worklet (worker-src is the bundle's own files: check it loads one, and say so in src/client/page-policy.ts)"],
    [/(?<![\w$])<(?:iframe|object|embed|base)(?=[\s>/])/, "a frame, a plug-in or a <base> (frame-src, object-src and base-uri are 'none')"],
    // (Something loaded from an address, not an address named: the server's list of origins, an SVG's namespace.)
    [/\b(?:fetch|import)\s*\(\s*["'`]https?:\/\/|\burl\(\s*["']?https?:\/\/|\b(?:src|href)\s*=\s*["'`]https?:\/\//, "something loaded from another origin (default-src is the page's own; a game server is reached by ws: or wss:)"],
  ];

  test("no module or stylesheet of the page, nor its HTML, uses what the policy refuses", async () => {
    const hits: string[] = [];
    let files = 0;
    for await (const path of new Glob("**/*.{ts,css,html}").scan(SRC)) {
      files++;
      // Sandboxed Panorama UI runtime (`src/ui/panorama/`) builds isolated `blob:` documents & starter HTML for `sandbox="allow-scripts"` iframes.
      const norm = path.replaceAll("\\", "/");
      if (norm.startsWith("ui/panorama/")) continue;
      const text = await Bun.file(join(SRC, path)).text();
      text.split("\n").forEach((line, i) => {
        const code = line.trim();
        // (Prose is not code: a comment may name what it likes. The page's own script tag is the bundle's file.)
        if (code.startsWith("*") || code.startsWith("//") || code.startsWith("/*") || code.startsWith("<!--")) return;
        if (norm === "client/page-policy.ts" && code === '["frame-src", "blob:"],') return;
        if (path === "index.html" && /<script type="module" src="\.\/main\.ts"><\/script>/.test(code)) return;
        for (const [pattern, why] of REFUSED) if (pattern.test(code)) hits.push(`src/${path}:${i + 1}: ${why}`);
      });
    }
    expect(files).toBeGreaterThan(1000);
    expect(hits).toEqual([]);
  });

  test("the rule finds what it is for", () => {
    const found = (code: string): boolean => REFUSED.some(([pattern]) => pattern.test(code));
    for (const bad of ['eval("1")', "new Function('return 1')", 'setTimeout("tick()", 10)', '<button onclick="go()">', "`<style>p{}</style>`", 'document.createElement("style")', "URL.createObjectURL(blob)", 'new Worker("w.js")', '`<iframe src="x">`', '"<object data=x>"', 'fetch("https://example.com/x")', '@import url("https://fonts.example/css");', '`<img src="https://example.com/a.png">`']) {
      expect({ bad, found: found(bad) }).toEqual({ bad, found: true });
    }
    for (const fine of ['el.style.setProperty("--team", color)', '` style="--team:${color}"`', 'new WebSocket("wss://" + host)', "setTimeout(() => tick(), 10)", "xmlns='http://www.w3.org/2000/svg'", "const onClick = handler;", "new WeakMap<object, number>()", "const seen: Set<object> = new Set();", 'const ORIGINS = ["app://scrim", "http://localhost:*"];', 'fetch("/replays/a.json")']) {
      expect({ fine, found: found(fine) }).toEqual({ fine, found: false });
    }
  });
});
