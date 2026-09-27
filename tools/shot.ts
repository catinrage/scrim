/**
 * Headless screenshot harness for visual iteration (ported from Sonic Sense).
 *
 *   bun tools/shot.ts <scenario> [outDir]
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
import { chromium, type Page } from "playwright-core";
import index from "../src/index.html";

type Scenario = (page: Page, snap: (name: string) => Promise<void>) => Promise<void>;

const run = (page: Page, js: string) => page.evaluate(js);
const log = async (page: Page, label: string) => console.log(`${label}: ${await run(page, "JSON.stringify(__echo.soldier())")}`);

/** Hold a key until `condition` (page JS) holds, or give up after `timeout` ms; then let the soldier stop. */
async function holdUntil(page: Page, key: string, condition: string, timeout = 8000): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForFunction(condition, null, { timeout, polling: 50 }).catch(() => console.log(`[shot] "${condition}" not reached`));
  await page.keyboard.up(key);
  await page.waitForFunction("Math.hypot(__echo.soldier().vx, __echo.soldier().vy) === 0", null, { timeout, polling: 50 }).catch(() => {});
}

const scenarios: Record<string, Scenario> = {
  /** The yard from the spawn, then aimed four ways (the camera leans toward the aim). */
  async basic(page, snap) {
    await run(page, "__echo.setAim(30, 10.5)");
    await run(page, "__echo.debugStep(1.0)");
    await snap("spawn-aim-east");
    await run(page, "__echo.setAim(12, 4)");
    await run(page, "__echo.debugStep(1.0)");
    await snap("aim-north-west");
    await run(page, "__echo.setAim(20, 20)");
    await run(page, "__echo.debugStep(1.0)");
    await snap("aim-south");
    await log(page, "soldier");
  },
  /** Walls of three heights near the screen edges: they must lean away from the centre. */
  async walls(page, snap) {
    for (const [x, y, label] of [
      [15, 9, "tall-block"],
      [30, 5, "room"],
      [22, 15, "low-and-crates"],
      [10, 15, "arcade"],
    ] as const) {
      await run(page, `__echo.teleport(${x}, ${y})`);
      await run(page, `__echo.setAim(${x + 0.01}, ${y})`);
      await run(page, "__echo.debugStep(0.5)");
      await snap(label);
    }
  },
  /** Deterministic movement: commands forced through the sim, snapshots along the way. */
  async move(page, snap) {
    await run(page, "__echo.setAim(30, 10.5)");
    await run(page, "__echo.debugStep(0.3)");
    await snap("start");
    await run(page, "__echo.debugStep(0.8, 60, { moveX: 1, moveY: 0 })");
    await log(page, "after D");
    await snap("moved-east");
    await run(page, "__echo.debugStep(0.6, 60, { moveX: 0, moveY: -1 })");
    await log(page, "after W");
    await snap("moved-north");
    await run(page, "__echo.setAim(10, 16)");
    await run(page, "__echo.debugStep(1.2, 60, { moveX: -0.7071, moveY: 0.7071 })");
    await log(page, "after S+A, aiming south-west");
    await snap("moved-south-west");
    await run(page, "__echo.debugStep(3, 60, { moveX: 1, moveY: 0 })");
    await log(page, "into the crates");
    await snap("blocked-by-crates");
  },
  /** Real-time smoke test through the live loop: WASD on the keyboard, aim with the mouse. */
  async live(page, snap) {
    const w = Number(process.env.SHOT_W ?? 1280);
    const h = Number(process.env.SHOT_H ?? 720);
    await page.mouse.move(w * 0.8, h * 0.5);
    await page.waitForTimeout(800);
    await snap("idle-aim-right");
    await log(page, "idle");
    // Hold each key until the soldier has covered the distance: slow software frames must not drop the press.
    await holdUntil(page, "KeyD", "__echo.soldier().x > 21.5");
    await log(page, "after D");
    await snap("walked-right");
    await page.mouse.move(w * 0.3, h * 0.15);
    await holdUntil(page, "KeyW", "__echo.soldier().y < 9");
    await log(page, "after W, aiming up-left");
    await snap("walked-up-aim-up-left");
    await page.mouse.move(w * 0.5, h * 0.95);
    await page.waitForTimeout(600);
    await log(page, "aiming down");
    await snap("aim-down");
  },
  async custom(page, snap) {
    const script = process.env.SHOT_SCRIPT ?? "";
    for (const line of script.split(";;")) {
      const cmd = line.trim();
      if (!cmd) continue;
      if (cmd.startsWith("snap ")) {
        await snap(cmd.slice(5).trim());
        continue;
      }
      if (cmd.startsWith("wait ")) {
        await page.waitForTimeout(Number(cmd.slice(5)));
        continue;
      }
      const out = await run(page, cmd);
      if (out !== undefined) console.log(`=> ${typeof out === "string" ? out : JSON.stringify(out)}`);
    }
  },
};

const name = process.argv[2] ?? "basic";
const outDir = process.argv[3] ?? "/tmp/echo-strike-shots";
const scenario = scenarios[name];
if (!scenario) throw new Error(`Unknown scenario "${name}". Known: ${Object.keys(scenarios).join(", ")}`);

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
