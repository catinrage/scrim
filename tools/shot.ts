/**
 * Headless screenshot harness for visual iteration (ported from Sonic Sense).
 *
 *   bun tools/shot.ts <scenario> [outDir]
 *
 * Scenarios live in tools/scenarios/ (one file per track, merged in index.ts).
 *
 * Serves the game on a random port, drives it through a scenario via the
 * debug API (window.__scrim) and writes PNG frames. Browser console errors are
 * echoed and make the run fail (exit code 1), as do a fatal error on the page,
 * a shader build that does not finish (common.ts LOAD_TIMEOUT), a shader
 * program that failed to build or to draw, and any GL error a frame of the
 * run raised (common.ts renderProblems; SHOT_QUERY=gldebug=1 names the pass). The
 * scenario starts once the shaders are built and a first frame is drawn
 * (common.ts waitForGame warms the GPU up), so its first screenshot does not
 * wait on the driver.
 *
 * Environment:
 *   SHOT_SCRIPT  "js;; snap name;; js…" for the `custom` scenario
 *   SHOT_LIVE=1  run `custom` against the live loop instead of ?manual
 *   SHOT_W / SHOT_H  viewport (default 1280×720)
 *   SHOT_QUERY   extra URL query (a `map=` in it overrides the scenario's map, tools/scenarios/index.ts pageMapFor;
 *                `glprobe=1`: every program draws once as it is built and its GL errors are read
 *                (src/render/program-probe.ts) — off here by default: this backend compiles each program for seconds
 *                at its first draw; with it, raise SHOT_LOAD_TIMEOUT)
 *   SHOT_LOAD_TIMEOUT  seconds a page may take to build its shaders (default 180)
 *   SHOT_VIDEO=1 record a real-time video of the run, saved as <outDir>/<scenario>.webm
 *   SHOT_NO_PARALLEL=1  simulate a browser without KHR_parallel_shader_compile
 *   SHOT_GPU=0   force SwiftShader (default: the real GPU when running under WSL with d3d12)
 *   SHOT_GPU_ADAPTER  d3d12 adapter name to prefer (default NVIDIA)
 *   SHOT_UNCAPPED=1  no vsync / frame-rate cap (live frame times show the real cost, not 16.7 ms)
 */
import { chromium, type Video } from "playwright-core";
import { SURFACE_FRAME_PATH, surfaceFrameResponse } from "../desktop/bundle";
import index from "../src/index.html";
import { pageMapFor, pageOptionsFor, SCENARIOS } from "./scenarios";
import { openGame, pageQuery, PAGE_TIMEOUT, renderProblems } from "./scenarios/common";

const name = process.argv[2] ?? "basic";
const outDir = process.argv[3] ?? "/tmp/scrim-shots";
const scenario = SCENARIOS[name];
if (!scenario) throw new Error(`Unknown scenario "${name}". Known: ${Object.keys(SCENARIOS).join(", ")}`);

const server = Bun.serve({ port: 0, routes: { "/": index, [SURFACE_FRAME_PATH]: (req) => surfaceFrameResponse(req.method) }, development: { hmr: false, console: false } });
const width = Number(process.env.SHOT_W ?? 1280);
const height = Number(process.env.SHOT_H ?? 720);
// Under WSL the real GPU is reachable through Mesa's d3d12 driver; elsewhere (or with SHOT_GPU=0) use SwiftShader.
const WSL_GPU_LIBS = "/usr/lib/wsl/lib";
const useGpu = process.env.SHOT_GPU !== "0" && (await Bun.file(`${WSL_GPU_LIBS}/libd3d12.so`).exists());
const uncapped = process.env.SHOT_UNCAPPED ? ["--disable-gpu-vsync", "--disable-frame-rate-limit"] : [];
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  args: [
    ...(useGpu
      ? ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"]
      : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"]),
    ...uncapped,
  ],
  env: useGpu
    ? {
        ...(process.env as Record<string, string>),
        GALLIUM_DRIVER: "d3d12",
        MESA_D3D12_DEFAULT_ADAPTER_NAME: process.env.SHOT_GPU_ADAPTER ?? "NVIDIA",
        LD_LIBRARY_PATH: [WSL_GPU_LIBS, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
      }
    : undefined,
});
console.log(`renderer: ${useGpu ? "GPU (WSL d3d12)" : "SwiftShader"}`);
let errors = 0;
let video: Video | null = null;
let closePage: (() => Promise<void>) | null = null;

try {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1,
    ...(process.env.SHOT_VIDEO ? { recordVideo: { dir: outDir, size: { width, height } } } : {}),
  });
  video = page.video();
  closePage = () => page.close();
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
  // A GPU shared with other runs makes Playwright's 30 s default too short for a screenshot (common.ts PAGE_TIMEOUT).
  page.setDefaultTimeout(PAGE_TIMEOUT);
  // The scenario's own map unless SHOT_QUERY names one (Dust Yard for everything written before Dust Valley).
  const extra = [process.env.SHOT_QUERY ?? "", pageOptionsFor(name)].filter(Boolean).join("&");
  const query = pageQuery(extra, pageMapFor(name));
  const manual = name !== "live" && !process.env.SHOT_LIVE;
  // The shaders built and the first frame drawn, or the run fails here: never a scenario over black frames.
  const started = await openGame(page, `${server.url}?${manual ? "manual" : "live"}${query ? "&" + query : ""}`).then(
    () => true,
    (e: unknown) => {
      errors++;
      console.log(`[shot] FATAL: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    },
  );
  if (started) {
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
    // Failed programs, and the GL errors of any frame of the run (the last page's: reopen checked the ones before).
    for (const problem of await renderProblems(page)) {
      errors++;
      console.log(`[shot] RENDER: ${problem}`);
    }
  }
} finally {
  // The video is complete once its page closes; name it after the scenario.
  await closePage?.().catch(() => {});
  if (video) {
    const file = `${outDir}/${name}.webm`;
    await video
      .saveAs(file)
      .then(() => video?.delete())
      .then(() => console.log(`video written to ${file}`))
      .catch((e) => console.log(`video not saved: ${e}`));
  }
  await browser.close();
  server.stop(true);
}
if (errors > 0) {
  console.log(`${errors} error(s) (browser console, page, failed programs or GL errors, or the page never started)`);
  process.exitCode = 1;
}
