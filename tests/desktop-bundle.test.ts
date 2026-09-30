import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import { bundleHandler, contentType, resolveBundleFile } from "../desktop/bundle";

describe("the bundled game on app://echo-strike/ (desktop/bundle.ts)", () => {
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
    const root = "C:\\Users\\me\\EchoStrike\\resources\\app.asar\\game";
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
  });

  describe("the protocol handler", () => {
    const root = mkdtempSync(join(tmpdir(), "echo-bundle-"));
    mkdirSync(join(root, "game"));
    writeFileSync(join(root, "game", "index.html"), "<!doctype html><title>Echo Strike</title>");
    writeFileSync(join(root, "game", "chunk-a.js"), "export {};");
    writeFileSync(join(root, "secret.txt"), "no");
    afterAll(() => rmSync(root, { recursive: true, force: true }));
    const misses: string[] = [];
    const handle = bundleHandler(join(root, "game"), "echo-strike", (m) => misses.push(m));

    test("serves the page and its files with their types", async () => {
      const page = await handle(new Request("app://echo-strike/?map=dust-yard"));
      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toStartWith("text/html");
      expect(await page.text()).toContain("<title>Echo Strike</title>");
      const js = await handle(new Request("app://echo-strike/chunk-a.js"));
      expect(js.headers.get("content-type")).toStartWith("text/javascript");
      expect(await js.text()).toBe("export {};");
    });

    test("404 for a missing file, another host or a way out of the bundle; 405 for anything but GET", async () => {
      expect((await handle(new Request("app://echo-strike/nope.js"))).status).toBe(404);
      expect((await handle(new Request("app://elsewhere/index.html"))).status).toBe(404);
      expect((await handle(new Request("app://echo-strike/..%2Fsecret.txt"))).status).toBe(404);
      expect((await handle(new Request("app://echo-strike/__bench", { method: "POST", body: "{}" }))).status).toBe(405);
      expect(misses.some((m) => m.includes("nope.js"))).toBe(true);
    });
  });
});
