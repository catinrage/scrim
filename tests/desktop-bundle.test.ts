import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { APP_HOST } from "../desktop/args";
import { bundleHandler, cacheControl, contentType, resolveBundleFile } from "../desktop/bundle";

describe("the bundled game on app://scrim/ (desktop/bundle.ts)", () => {
  test("a URL path names a file under the bundle; / is index.html", () => {
    expect(resolveBundleFile("/app/game", "/", posix)).toBe("/app/game/index.html");
    expect(resolveBundleFile("/app/game", "/chunk-3zeye0ax.js", posix)).toBe("/app/game/chunk-3zeye0ax.js");
    expect(resolveBundleFile("/app/game", "/sub/", posix)).toBe("/app/game/sub/index.html");
    expect(resolveBundleFile("/app/game", "/a%20b.css", posix)).toBe("/app/game/a b.css");
  });

  test("nothing outside the bundle, however the path is spelled (POSIX and Windows paths)", () => {
    for (const p of ["/../secret", "/%2e%2e/secret", "/..%2Fsecret", "/a/../../secret", "/%00", "/%E0%A4%A"]) {
      expect(resolveBundleFile("/app/game", p, posix)).toBeNull();
    }
    const root = "C:\\Users\\me\\Scrim\\resources\\app.asar\\game";
    for (const p of ["/..%5C..%5Cwin.ini", "/C:/Windows/win.ini", "/D:/x.txt", "/..\\secret"]) {
      expect(resolveBundleFile(root, p, win32)).toBeNull();
    }
    expect(resolveBundleFile(root, "/index.html", win32)).toBe(`${root}\\index.html`);
  });

  test("content types: the page, its script (a module script needs a JavaScript type) and its styles", () => {
    expect(contentType("/g/index.html")).toStartWith("text/html");
    expect(contentType("C:\\g\\chunk-abc.js")).toStartWith("text/javascript");
    expect(contentType("/g/chunk-abc.css")).toStartWith("text/css");
    expect(contentType("/g/blob.bin")).toBe("application/octet-stream");
    expect(contentType("/g/THIRD-PARTY-NOTICES.md")).toStartWith("text/markdown");
  });

  test("how long a file may be kept: for good when the bundler named it after its content, else asked for anew", () => {
    for (const hashed of ["/g/chunk-ngj6xk3k.js", "/g/chunk-ztjmf4nj.css", "C:\\g\\scrim-256-kabn9d08.png"]) expect(cacheControl(hashed)).toBe("public, max-age=31536000, immutable");
    for (const named of ["/g/index.html", "/g/build.json", "/g/THIRD-PARTY-NOTICES.md", "/g/chunk-short.js", "/g/third-party-notices.md"]) expect(cacheControl(named)).toBe("no-cache");
  });

  describe("the protocol handler", () => {
    const root = mkdtempSync(join(tmpdir(), "scrim-bundle-"));
    mkdirSync(join(root, "game"));
    writeFileSync(join(root, "game", "index.html"), "<!doctype html><title>Scrim</title>");
    writeFileSync(join(root, "game", "chunk-a.js"), "export {};");
    writeFileSync(join(root, "secret.txt"), "no");
    afterAll(() => rmSync(root, { recursive: true, force: true }));
    const misses: string[] = [];
    const handle = bundleHandler(join(root, "game"), APP_HOST, (m) => misses.push(m));

    test("serves the page and its files with their types", async () => {
      const page = await handle(new Request("app://scrim/?map=dust-yard"));
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toStartWith("text/html");
      expect(await page.text()).toContain("<title>Scrim</title>");
      const js = await handle(new Request("app://scrim/chunk-a.js"));
      expect(js.headers.get("content-type")).toStartWith("text/javascript");
      expect(await js.text()).toBe("export {};");
    });

    test("404 for a missing file, another host or a way out of the bundle; 405 for anything but GET", async () => {
      expect((await handle(new Request("app://scrim/nope.js"))).status).toBe(404);
      expect((await handle(new Request("app://elsewhere/index.html"))).status).toBe(404);
      expect((await handle(new Request("app://scrim/..%2Fsecret.txt"))).status).toBe(404);
      expect((await handle(new Request("app://scrim/__bench", { method: "POST", body: "{}" }))).status).toBe(405);
      expect(misses.some((m) => m.includes("nope.js"))).toBe(true);
    });

    test("each file says how long it may be kept", async () => {
      expect((await handle(new Request("app://scrim/"))).headers.get("cache-control")).toBe("no-cache");
      expect((await handle(new Request("app://scrim/chunk-a.js"))).headers.get("cache-control")).toBe("no-cache");
    });

    test("serves HTTP byte ranges (206 Partial Content) for audio streaming and rejects out-of-range requests with 416", async () => {
      const full = await handle(new Request("app://scrim/chunk-a.js"));
      expect(full.headers.get("accept-ranges")).toBe("bytes");
      expect(full.headers.get("content-length")).toBe("10");

      const partial = await handle(new Request("app://scrim/chunk-a.js", { headers: { range: "bytes=0-5" } }));
      expect(partial.status).toBe(206);
      expect(partial.headers.get("content-range")).toBe("bytes 0-5/10");
      expect(partial.headers.get("content-length")).toBe("6");
      expect(await partial.text()).toBe("export");

      const openEnd = await handle(new Request("app://scrim/chunk-a.js", { headers: { range: "bytes=7-" } }));
      expect(openEnd.status).toBe(206);
      expect(openEnd.headers.get("content-range")).toBe("bytes 7-9/10");
      expect(await openEnd.text()).toBe("{};");

      const bad = await handle(new Request("app://scrim/chunk-a.js", { headers: { range: "bytes=99-120" } }));
      expect(bad.status).toBe(416);
      expect(bad.headers.get("content-range")).toBe("bytes */10");
    });

    test("with no host named — the production web server's (index.ts) — the bundle answers under any name, and still nothing outside it", async () => {
      const web = bundleHandler(join(root, "game"), null);
      for (const origin of ["http://localhost:3000", "http://192.168.1.20:4433", "https://scrim.example"]) {
        const page = await web(new Request(`${origin}/?menu=1`));
        expect([page.status, page.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
        expect((await web(new Request(`${origin}/..%2Fsecret.txt`))).status).toBe(404);
        expect((await web(new Request(`${origin}/src/main.ts`))).status).toBe(404);
      }
    });
  });
});
