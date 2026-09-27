/**
 * Headless screenshot harness for visual iteration (ported from Sonic Sense).
 *
 *   bun tools/shot.ts <scenario> [outDir]
 *
 * Scenarios live in tools/scenarios/ (one file per track, merged in index.ts).
 *
 * Serves the game on a random port, drives it through a scenario via the
 * debug API (window.__echo) and writes PNG frames. Browser console errors are
 * echoed and make the run fail (exit code 1).
 *
 * Environment:
 *   SHOT_SCRIPT  "js;; snap name;; js…" for the `custom` scenario
 *   SHOT_LIVE=1  run `custom` against the live loop instead of ?manual
 *   SHOT_W / SHOT_H  viewport (default 1280×720)
 *   SHOT_QUERY   extra URL query
 *   SHOT_VIDEO=1 record a real-time video of the run
 *   SHOT_NO_PARALLEL=1  simulate a browser without KHR_parallel_shader_compile
 */
import { chromium } from "playwright-core";
import index from "../src/index.html";
import { SCENARIOS } from "./scenarios";

const name = process.argv[2] ?? "basic";
const outDir = process.argv[3] ?? "/tmp/echo-strike-shots";
const scenario = SCENARIOS[name];
if (!scenario) throw new Error(`Unknown scenario "${name}". Known: ${Object.keys(SCENARIOS).join(", ")}`);

const server = Bun.serve({ port: 0, routes: { "/": index }, development: { hmr: false, console: false } });
const width = Number(process.env.SHOT_W ?? 1280);
const height = Number(process.env.SHOT_H ?? 720);
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
});
let errors = 0;

try {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
    ...(process.env.SHOT_VIDEO ? { recordVideo: { dir: outDir, size: { width, height } } } : {}),
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") errors++;
    if (msg.type() === "error" || msg.type() === "warning") console.log(`[browser ${msg.type()}] ${msg.text()}`);
  });
  page.on("pageerror", (err) => {
    errors++;
    console.log(`[pageerror] ${err.message}`);
  });
  if (process.env.SHOT_NO_PARALLEL) {
    await page.addInitScript(() => {
      const original = WebGL2RenderingContext.prototype.getExtension;
      WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, ext: string) {
        return ext === "KHR_parallel_shader_compile" ? null : Reflect.apply(original, this, [ext]);
      } as typeof original;
    });
  }
  const query = process.env.SHOT_QUERY ?? "";
  const manual = name !== "live" && !process.env.SHOT_LIVE;
  await page.goto(`${server.url}?${manual ? "manual" : "live"}${query ? "&" + query : ""}`);
  await page.waitForFunction("window.__echo !== undefined || document.getElementById('fatal')?.hidden === false", null, {
    timeout: 60_000,
  });
  await page
    .waitForFunction("(window.__echo && window.__echo.ready) || document.getElementById('fatal')?.hidden === false", null, {
      timeout: 120_000,
      polling: 100,
    })
    .catch((e) => console.log(`shader build wait failed: ${e}`));
  const fatal = await page.evaluate("document.getElementById('fatal')?.hidden === false ? document.getElementById('fatal').textContent : ''");
  if (fatal) {
    errors++;
    console.log(`FATAL:\n${fatal}`);
  } else {
    await Bun.$`mkdir -p ${outDir}`;
    let n = 0;
    const snap = async (label: string) => {
      const file = `${outDir}/${name}-${String(n++).padStart(2, "0")}-${label}.png`;
      await page.screenshot({ path: file });
      console.log(`saved ${file}`);
    };
    const t0 = performance.now();
    await scenario(page, snap);
    console.log(`scenario "${name}" finished in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
  }
} finally {
  await browser.close();
  if (process.env.SHOT_VIDEO) console.log(`video written to ${outDir}`);
  server.stop(true);
}
if (errors > 0) {
  console.log(`${errors} browser error(s)`);
  process.exitCode = 1;
}
