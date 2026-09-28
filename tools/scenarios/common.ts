/**
 * Shared pieces of the shot-harness scenarios (tools/shot.ts). A scenario
 * drives the page through the debug API (window.__echo) and calls `snap(name)`
 * for each frame it wants saved.
 */
import type { Page } from "playwright-core";

export type Scenario = (page: Page, snap: (name: string) => Promise<void>) => Promise<void>;
export type Scenarios = Readonly<Record<string, Scenario>>;

/** Evaluate page JS. */
export const run = (page: Page, js: string): Promise<unknown> => page.evaluate(js);

/** Print the local soldier's summary. */
export const log = async (page: Page, label: string): Promise<void> =>
  console.log(`${label}: ${await run(page, "JSON.stringify(__echo.soldier())")}`);

/** Viewport size the harness uses (SHOT_W / SHOT_H). */
export const viewport = (): { w: number; h: number } => ({
  w: Number(process.env.SHOT_W ?? 1280),
  h: Number(process.env.SHOT_H ?? 720),
});

/** Hold a key until `condition` (page JS) holds, or give up after `timeout` ms; then let the soldier stop. */
export async function holdUntil(page: Page, key: string, condition: string, timeout = 8000): Promise<void> {
  await page.keyboard.down(key);
  await page.waitForFunction(condition, null, { timeout, polling: 50 }).catch(() => console.log(`[shot] "${condition}" not reached`));
  await page.keyboard.up(key);
  await page
    .waitForFunction("Math.hypot(__echo.soldier().vx, __echo.soldier().vy) === 0", null, { timeout, polling: 50 })
    .catch(() => {});
}

/**
 * Reload the page with extra URL options (client/url-options.ts: `map=test-yard`,
 * `ai=1`, `bots=2v3`) and wait until the shaders are built again. For a
 * scenario that needs something other than the default page.
 */
export async function reopen(page: Page, query: string): Promise<void> {
  const url = new URL(page.url());
  for (const [k, v] of new URLSearchParams(query)) url.searchParams.set(k, v);
  await page.goto(url.toString());
  await page.waitForFunction("(window.__echo && window.__echo.ready) || document.getElementById('fatal')?.hidden === false", null, {
    timeout: 120_000,
    polling: 100,
  });
  const fatal = (await page.evaluate("document.getElementById('fatal')?.hidden === false ? document.getElementById('fatal').textContent : ''")) as string;
  if (fatal) fail(`reopen(${query}): ${fatal}`);
}

/**
 * Render one frame and wait for the GPU: the first frame after the shaders
 * are built still takes the driver tens of seconds (it finishes each program
 * on first use), longer than a screenshot waits.
 */
export async function warmUp(page: Page): Promise<void> {
  const ms = await page.evaluate(
    "(() => { const g = __echo.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Math.round(performance.now() - t); })()",
  );
  console.log(`[shot] warm-up frame: ${ms} ms`);
}

/** Fail the run (exit code 1) with a message, without stopping the scenario. */
export function fail(message: string): void {
  console.log(`[shot] CHECK FAILED: ${message}`);
  process.exitCode = 1;
}
