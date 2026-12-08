/**
 * Capture a fresh 1920×1080 desktop Main Menu screenshot to `docs/media/main-menu.png`
 * from the current production bundle (`dist/`). Run on every release after bumping
 * `package.json` so the README hero always matches the shipped version and UI.
 *
 *   bun run media:menu               # builds dist/ first, then captures docs/media/main-menu.png
 *   bun tools/capture-main-menu.ts --no-build [outPath]
 */
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";
import { bundleHandler, withPageHeaders } from "../desktop/bundle";
import { BRIDGE_GLOBAL } from "../src/client/desktop-api";

const ROOT = resolve(import.meta.dir, "..");
const DIST_DIR = join(ROOT, "dist");
const DEFAULT_OUT = join(ROOT, "docs", "media", "main-menu.png");
const WSL_GPU_LIBS = "/usr/lib/wsl/lib";

function parseArgs(argv: readonly string[]): { build: boolean; outPath: string } {
  let build = true;
  let outPath = DEFAULT_OUT;
  for (const arg of argv) {
    if (arg === "--no-build") build = false;
    else if (!arg.startsWith("-")) outPath = resolve(process.cwd(), arg);
    else throw new Error(`Unknown option: ${arg}`);
  }
  return { build, outPath };
}

function resolveBrowserPath(): string | undefined {
  for (const candidate of ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function main(): Promise<void> {
  const { build, outPath } = parseArgs(process.argv.slice(2));
  if (build) {
    const res = Bun.spawnSync([process.execPath, "tools/build.ts"], { cwd: ROOT, stdio: ["ignore", "inherit", "inherit"] });
    if (res.exitCode !== 0) throw new Error(`Production build failed (exit ${res.exitCode})`);
  }
  if (!existsSync(join(DIST_DIR, "index.html"))) {
    throw new Error(`Missing ${join(DIST_DIR, "index.html")}. Run without --no-build or run 'bun run build' first.`);
  }

  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: withPageHeaders(bundleHandler(DIST_DIR, null)),
  });

  const useGpu = process.env.SHOT_GPU !== "0" && existsSync(`${WSL_GPU_LIBS}/libd3d12.so`);
  const executablePath = resolveBrowserPath();
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: useGpu
      ? ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"]
      : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"],
    env: useGpu
      ? {
          ...(process.env as Record<string, string>),
          GALLIUM_DRIVER: "d3d12",
          MESA_D3D12_DEFAULT_ADAPTER_NAME: process.env.SHOT_GPU_ADAPTER ?? "NVIDIA",
          LD_LIBRARY_PATH: [WSL_GPU_LIBS, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":"),
        }
      : undefined,
  });

  const errors: string[] = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const line = `[console.error] ${msg.text()}`;
        errors.push(line);
        console.error(line);
      }
    });
    page.on("pageerror", (err) => {
      const line = `[pageerror] ${err.message}`;
      errors.push(line);
      console.error(line);
    });

    // Stub the desktop bridge so the capture renders the authentic Desktop Main Menu (Quit entry, Desktop footer, clean integrity).
    await page.addInitScript((globalKey: string) => {
      const stub = {
        quit: () => {},
        windowMode: async () => "windowed",
        setWindowMode: async () => "windowed",
        onWindowMode: () => () => {},
        host: async () => ({ ok: false, error: "capture" }),
        stopHost: () => {},
        verifyIntegrity: async () => ({ ok: true, verified: true, build: "capture", bundleHash: "0".repeat(64), missing: [], mismatched: [] }),
      };
      Object.defineProperty(window, globalKey, { value: stub, configurable: true });
    }, BRIDGE_GLOBAL);

    // Block outbound update-check requests so the screenshot never captures a stale update badge.
    await page.route("https://api.github.com/**", (route) => route.abort());

    console.log(`loading ${server.url}?menu=1 (${useGpu ? "GPU" : "SwiftShader"})…`);
    await page.goto(`${server.url}?menu=1`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForFunction(
      () => {
        const loading = document.getElementById("loading");
        const shell = document.getElementById("shell");
        const entries = document.querySelectorAll(".shell-list--main .k-entry-label").length;
        const hiddenLoading = !loading || loading.hidden || getComputedStyle(loading).display === "none" || getComputedStyle(loading).opacity === "0";
        return Boolean(shell && !shell.hidden && entries >= 6 && hiddenLoading);
      },
      undefined,
      { timeout: 180_000 },
    );

    // Let the live Dust Yard backdrop animate a few frames so shadows, dust, and soldiers settle cleanly.
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          let frames = 0;
          const step = () => {
            if (++frames >= 24) done();
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }),
    );

    await page.screenshot({ path: outPath });
    console.log(`captured ${outPath} (1920x1080, ${useGpu ? "GPU" : "SwiftShader"})`);
  } finally {
    await browser.close();
    server.stop(true);
  }

  if (errors.length > 0) {
    throw new Error(`Browser errors during capture:\n${errors.join("\n")}`);
  }
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
