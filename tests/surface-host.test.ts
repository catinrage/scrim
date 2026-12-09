/**
 * Tests for Scrim Surface sandboxed iframe host, CSP injection, blob asset lifecycle,
 * replica-only fog-of-war safety, `worldToScreen` projection math, hit regions, and rate limits.
 */
import { describe, expect, test } from "bun:test";
import { Camera } from "../src/client/camera";
import { mapById } from "../src/maps";
import { createMatch } from "../src/sim/recipe";
import { parseMap } from "../src/sim/map-parser";
import {
  buildMatchSnapshot,
  buildSurfaceDocument,
  buildRosterSnapshot,
  buildSelfSnapshot,
  cleanHitRegions,
  hitRegionContains,
  SURFACE_CSP,
  SURFACE_HIT_REGIONS_MAX,
  SURFACE_OUT_BURST,
  SURFACE_OUT_PAYLOAD_MAX,
  rewriteCssUrls,
  UiClientRateLimiter,
  worldToScreenPx,
} from "../src/ui/surface/bridge";
import { buildClientSdkScript } from "../src/ui/surface/client-sdk";
import { STD_HUD_HTML } from "../src/ui/surface/std-hud/html";
import { STD_HUD_JS } from "../src/ui/surface/std-hud/js";
import { createSurfaceAssets, type BlobUrlApi } from "../src/ui/surface/host";

const enc = new TextEncoder();

describe("Surface CSP, HTML/CSS rewriting, and blob: asset lifecycle", () => {
  test("injects locked-down CSP, strips author CSP/<base>, rewrites local assets, and neutralizes external URLs", () => {
    expect(SURFACE_CSP).toContain("default-src 'none'");
    expect(SURFACE_CSP).toContain("connect-src 'none'");
    expect(SURFACE_CSP).toContain("object-src 'none'");
    expect(SURFACE_CSP).toContain("base-uri 'none'");
    expect(SURFACE_CSP).toContain("form-action 'none'");

    const assets = new Map<string, string>([
      ["ui/style.css", "blob:scrim/1"],
      ["ui/main.js", "blob:scrim/2"],
      ["ui/icons/gold.svg", "blob:scrim/3"],
    ]);

    const rawHtml = `<!doctype html>
<html>
  <head>
    <meta http-equiv="Content-Security-Policy" content="default-src *">
    <base href="https://evil.example/">
    <link rel="stylesheet" href="./style.css">
    <link rel="stylesheet" href="https://evil.example/track.css">
  </head>
  <body>
    <img src="icons/gold.svg">
    <img src="../scripts/secret.ts">
    <script src="./main.ts"></script>
    <script src="https://evil.example/evil.js"></script>
  </body>
</html>`;

    const doc = buildSurfaceDocument(rawHtml, "ui/index.html", assets, "window.__SDK=1;");

    // Author CSP & <base> stripped; strict SURFACE_CSP injected before anything else.
    expect(doc).not.toContain("default-src *");
    expect(doc).not.toContain("<base");
    expect(doc).toContain(`<meta http-equiv="Content-Security-Policy" content="${SURFACE_CSP}">`);
    expect(doc.indexOf(SURFACE_CSP)).toBeLessThan(doc.indexOf("window.__SDK=1;"));
    expect(doc.indexOf("window.__SDK=1;")).toBeLessThan(doc.indexOf('href="blob:scrim/1"'));

    // Local assets (including main.ts -> ui/main.js) mapped to blob URLs; external & traversal URLs neutralized.
    expect(doc).toContain('href="blob:scrim/1"');
    expect(doc).toContain('src="blob:scrim/3"');
    expect(doc).toContain('src="blob:scrim/2"');
    expect(doc).not.toContain("evil.example");
    expect(doc).not.toContain("secret.ts");
  });

  test("rewrites CSS url(...) to blob URLs while blocking external origins and traversal", () => {
    const assets = new Map<string, string>([
      ["ui/fonts/hud.woff2", "blob:scrim/font"],
      ["ui/img/bg.png", "blob:scrim/bg"],
    ]);
    const css = `
      @font-face { src: url("../fonts/hud.woff2"); }
      .a { background: url("./bg.png"); }
      .b { background: url("https://evil.example/pixel.png"); }
      .c { background: url("../../scripts/secret.ts"); }
      .d { background: url("data:image/png;base64,AAAA"); }
    `;
    const out = rewriteCssUrls(css, "ui/img/theme.css", assets);
    expect(out).toContain('url("blob:scrim/font")');
    expect(out).toContain('url("blob:scrim/bg")');
    expect(out).toContain('url("data:image/png;base64,AAAA")');
    expect(out).not.toContain("evil.example");
    expect(out).not.toContain("secret.ts");
  });

  test("createSurfaceAssets allocates blob URLs and revokeAll() revokes every single one cleanly", async () => {
    const created: { url: string; blob: Blob }[] = [];
    const revoked: string[] = [];
    const fakeUrlApi: BlobUrlApi = {
      createObjectURL(blob) {
        const url = `blob:test/${created.length + 1}`;
        created.push({ url, blob });
        return url;
      },
      revokeObjectURL(url) {
        revoked.push(url);
      },
    };

    const bundle = {
      entry: "ui/index.html",
      files: new Map<string, Uint8Array>([
        ["ui/index.html", enc.encode('<html><head><link rel="stylesheet" href="./style.css"></head><body><script src="./main.js"></script></body></html>')],
        ["ui/style.css", enc.encode('.icon { background: url("./icon.png"); }')],
        ["ui/icon.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
        ["ui/main.js", enc.encode("ScrimUI.setInteractive(false);")],
      ]),
    };

    const reg = createSurfaceAssets(bundle, "/* sdk */", fakeUrlApi);
    expect(created.length).toBe(3);
    expect(reg.assetUrls.get("ui/icon.png")).toStartWith("data:image/png;base64,");
    expect(reg.assetUrls.get("ui/main.js")).toBe("blob:test/1");
    expect(reg.assetUrls.get("ui/style.css")).toBe("blob:test/2");
    expect(reg.entryUrl).toBe("blob:test/3");

    // Verify opaque-origin safe self-contained HTML: CSS & JS inlined directly, image rewritten to data: URI.
    expect(reg.entryHtml).toContain("<style>");
    expect(reg.entryHtml).toContain('url("data:image/png;base64,');
    expect(reg.entryHtml).toContain("<script>ScrimUI.setInteractive(false);</script>");
    expect(reg.entryHtml).toContain(SURFACE_CSP);

    // Revoking releases all created blob URLs with zero leaks.
    reg.revokeAll();
    expect(revoked).toEqual(["blob:test/1", "blob:test/2", "blob:test/3"]);
    expect(reg.assetUrls.size).toBe(0);
  });

  test("client SDK inline script parses cleanly as valid JavaScript", () => {
    const sdk = buildClientSdkScript();
    expect(sdk).toContain("ScrimUI");
    expect(sdk).toContain("worldToScreen");
    expect(sdk).toContain("data-interactive");
    expect(() => new Function(sdk)).not.toThrow();
  });
});

describe("Replica-safe snapshots, fog-of-war isolation, worldToScreen, hit regions, and rate limiting", () => {
  test("buildRosterSnapshot NEVER leaks fog-of-war hidden enemy positions", () => {
    const match = createMatch({ mode: "tdm", map: parseMap(mapById("dust-yard")), bots: [2, 2], seed: 3 });
    const sim = match.sim;
    const team0 = sim.state.soldiers.filter((s) => s.team === 0);
    const team1 = sim.state.soldiers.filter((s) => s.team === 1);
    const me = team0[0]!;
    const ally = team0[1]!;
    const visibleEnemy = team1[0]!;
    const hiddenEnemy = team1[1]!;

    const visibility = {
      canSeeSoldier: (_x: number, _y: number, _z?: number, id?: number) => id === visibleEnemy.id,
    };

    const roster = buildRosterSnapshot(sim, visibility, me.id, new Map([[me.id, 12]]));
    const meRow = roster.find((r) => r.id === me.id)!;
    const allyRow = roster.find((r) => r.id === ally.id)!;
    const visRow = roster.find((r) => r.id === visibleEnemy.id)!;
    const hidRow = roster.find((r) => r.id === hiddenEnemy.id)!;

    expect(meRow.x).toBe(me.x);
    expect(meRow.y).toBe(me.y);
    expect(meRow.ping).toBe(12);
    expect(allyRow.x).toBe(ally.x);
    expect(visRow.x).toBe(visibleEnemy.x);
    // Fog-of-war hidden enemy MUST NOT expose coordinates!
    expect(hidRow.x).toBeUndefined();
    expect(hidRow.y).toBeUndefined();

    const selfSnap = buildSelfSnapshot(sim, me.id)!;
    expect(selfSnap.id).toBe(me.id);
    expect(selfSnap.hpMax).toBeGreaterThan(0);
    expect(buildSelfSnapshot(sim, -1)).toBeNull();

    const matchSnap = buildMatchSnapshot(sim);
    expect(matchSnap.mode).toBe("tdm");
    expect(matchSnap.map).toBe("dust-yard");
    expect(matchSnap.scores.length).toBe(2);
  });

  test("worldToScreenPx matches Camera.worldToScreen exactly at ground and elevated Z", () => {
    const camera = new Camera();
    camera.snap(24, 18);
    camera.viewHeight = 16;
    camera.height = 20.4;
    camera.aspect = 16 / 9;
    const view = camera.view();
    const camState = {
      x: view.x,
      y: view.y,
      viewHeight: view.viewHeight,
      height: view.height,
      aspect: 16 / 9,
      viewportWidth: 1920,
      viewportHeight: 1080,
    };

    // Center maps to exact viewport center.
    const center = worldToScreenPx(camState, 24, 18, 0);
    expect(center.x).toBeCloseTo(960, 5);
    expect(center.y).toBeCloseTo(540, 5);
    expect(center.visible).toBe(true);

    // Arbitrary point with height z=1.6 matches Camera.worldToScreen * viewport size.
    const ref = camera.worldToScreen(28.5, 14.2, 16 / 9, 1.6);
    const got = worldToScreenPx(camState, 28.5, 14.2, 1.6);
    expect(got.x).toBeCloseTo(ref.x * 1920, 5);
    expect(got.y).toBeCloseTo(ref.y * 1080, 5);
    expect(got.visible).toBe(true);

    // Off-screen world coordinate reports visible: false.
    expect(worldToScreenPx(camState, 200, 200, 0).visible).toBe(false);
  });

  test("hitRegionContains, cleanHitRegions, and UiClientRateLimiter enforce bounds", () => {
    const rects = cleanHitRegions([
      { x: 10, y: 20, w: 100, h: 40 },
      { x: NaN, y: 0, w: 10, h: 10 },
      { x: 0, y: 0, w: -5, h: 10 },
      "bad",
    ]);
    expect(rects).toEqual([{ x: 10, y: 20, w: 100, h: 40 }]);
    expect(hitRegionContains(rects, 50, 35)).toBe(true);
    expect(hitRegionContains(rects, 5, 35)).toBe(false);

    const many = Array.from({ length: 100 }, (_, i) => ({ x: i, y: 0, w: 5, h: 5 }));
    expect(cleanHitRegions(many).length).toBe(SURFACE_HIT_REGIONS_MAX);

    const limiter = new UiClientRateLimiter();
    expect(limiter.take("bad/name", {}, 1000)).toBeNull();
    expect(limiter.take("ok", { pad: "a".repeat(SURFACE_OUT_PAYLOAD_MAX + 1) }, 1000)).toBeNull();
    let okCount = 0;
    for (let i = 0; i < SURFACE_OUT_BURST + 5; i++) {
      if (limiter.take("click", { i }, 1000) !== null) okCount++;
    }
    expect(okCount).toBe(SURFACE_OUT_BURST);
    // Tokens refill over time.
    expect(limiter.take("click", { i: 99 }, 2000)).toBe('{"i":99}');
  });

  test("STD_HUD_JS parses cleanly and every DOM id it references exists in STD_HUD_HTML", () => {
    expect(() => new Function(STD_HUD_JS)).not.toThrow();
    const htmlIds = new Set([...STD_HUD_HTML.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]!));
    const missing: string[] = [];
    for (const m of STD_HUD_JS.matchAll(/\$\("([^"]+)"\)/g)) {
      if (!htmlIds.has(m[1]!)) missing.push(m[1]!);
    }
    const hideArr = STD_HUD_JS.match(/hideIds\s*=\s*\[([^\]]+)\]/)?.[1] ?? "";
    for (const m of hideArr.matchAll(/"([^"]+)"/g)) {
      if (!htmlIds.has(m[1]!)) missing.push(m[1]!);
    }
    expect(missing).toEqual([]);
  });
});
