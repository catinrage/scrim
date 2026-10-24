/**
 * Shared pieces of the shot-harness scenarios (tools/shot.ts). A scenario
 * drives the page through the debug API (window.__scrim) and calls `snap(name)`
 * for each frame it wants saved.
 */
import type { Page } from "playwright-core";
import { bootProblems, type BootReport } from "../../src/client/boot/timeline";

export type Scenario = (page: Page, snap: (name: string) => Promise<void>) => Promise<void>;
export type Scenarios = Readonly<Record<string, Scenario>>;

/** Evaluate page JS. */
export const run = (page: Page, js: string): Promise<unknown> => page.evaluate(js);

/** Print the local soldier's summary. */
export const log = async (page: Page, label: string): Promise<void> =>
  console.log(`${label}: ${await run(page, "JSON.stringify(__scrim.soldier())")}`);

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
    .waitForFunction("Math.hypot(__scrim.soldier().vx, __scrim.soldier().vy) === 0", null, { timeout, polling: 50 })
    .catch(() => {});
}

/*
 * How long the GPU legitimately keeps a page waiting, measured on the WSL d3d12
 * setup with another run sharing the GPU: the shader build takes ~10 s (boot()
 * blocks on it, so a page's `load` event comes only then); the first frame
 * after it 20–25 s (the driver finishes each program on first use), as does
 * the first frame after a weather switch (~24 s); leaving a page whose first
 * frame is still in the driver waits for that frame (~21 s) before the next
 * page even starts. More runs on the GPU stretch all of these: with two or
 * three other agents' runs on it, first frames took up to 57 s, and ui-live's
 * four reloads 7 minutes, all inside these timeouts.
 */
/** Default for every page wait (a screenshot, a click, a waitForFunction without its own timeout): tools/shot.ts. */
export const PAGE_TIMEOUT = 120_000;
/**
 * A navigation's commit, then the page's shader build until `__scrim.ready`: each may take this long (ms). SHOT_LOAD_TIMEOUT
 * (seconds) overrides it: a run that probes every program (`SHOT_QUERY=glprobe=1`) waits for the driver to compile
 * each one at its first draw, minutes in all on a busy machine.
 */
export const LOAD_TIMEOUT = Number(process.env.SHOT_LOAD_TIMEOUT ?? 180) * 1000;

/**
 * The page's URL options for a run: the scenario's own map unless SHOT_QUERY (`extra`) names one, and no first draw of
 * every program as it is built (`glprobe=0`) unless SHOT_QUERY asks for it — on the harness's backend (Mesa over
 * D3D12) each first draw is where the driver compiles the program, seconds apiece: a minute or two more for every
 * page. The run still fails on a program that failed to build and on any GL error its frames raised (renderProblems).
 */
export function pageQuery(extra: string, map: string): string {
  const has = (key: string): boolean => new RegExp(`(^|&)${key}=`).test(extra);
  // (A heist's level as drawn — its safe and its loot where the map puts them —, not a run's shuffle: sim/heist/shuffle.ts.)
  return [has("map") ? "" : `map=${map}`, has("glprobe") ? "" : "glprobe=0", has("shuffle") ? "" : "shuffle=0", extra].filter(Boolean).join("&");
}

const READY = "(window.__scrim && window.__scrim.ready) || document.getElementById('fatal')?.hidden === false";
const FATAL = "document.getElementById('fatal')?.hidden === false ? document.getElementById('fatal').textContent : ''";

/**
 * Wait until the page's shaders are built, then warm the GPU up (`warmUp`): a
 * scenario starts on a page whose first frame is done. Throws — failing the
 * run — when the page shows a fatal error or the build does not finish within
 * LOAD_TIMEOUT: a scenario never runs on a page that draws only black.
 */
export async function waitForGame(page: Page): Promise<void> {
  const failure = await page.waitForFunction(READY, null, { timeout: LOAD_TIMEOUT, polling: 100 }).then(
    () => null,
    (e: unknown) => (e instanceof Error ? e.message.split("\n")[0] : String(e)),
  );
  const fatal = (await page.evaluate(FATAL).catch(() => "")) as string;
  if (fatal) throw new Error(`the page failed to start:\n${fatal}`);
  // `failure` says why: Playwright's "Timeout 180000ms exceeded" (LOAD_TIMEOUT), a crashed page …
  if (failure !== null) throw new Error(`the page never got its shaders built: ${failure}`);
  // The scenarios read an enemy's name tag as a probe (its fade in smoke, its bar as a blow lands): the sandbox's debug
  // view is on for them. A player has no tag over an enemy (ui/floaters.ts `tagOver`), which `ui-hud` checks.
  await page.evaluate("window.__scrim?.game && (window.__scrim.game.settings.showFoeTags = true)").catch(() => undefined);
  await warmUp(page);
}

/**
 * What went wrong with the page's rendering, a line each ([] when nothing did; defect K4): the shader programs that
 * failed to build or to draw, and the GL errors any call raised since the page opened — its boot report's
 * (client/boot/timeline.ts `bootProblems`; reading it reads the context's pending errors, so one read at the end of a
 * run finds an error raised by any frame of it; `SHOT_QUERY=gldebug=1` names the pass). tools/shot.ts fails the run on
 * any. A page without a game (none opened yet, or one that never started) has nothing to say here.
 */
export async function renderProblems(page: Page): Promise<string[]> {
  const json = await page.evaluate("window.__scrim ? JSON.stringify(window.__scrim.boot) : 'null'").catch(() => "null");
  try {
    return bootProblems(JSON.parse(String(json)) as BootReport | null);
  } catch {
    return [];
  }
}

/**
 * Open `url` and wait for the game (waitForGame). The navigation waits for the
 * commit only, not for `load` (that comes after the whole shader build). The
 * page being left is checked first (renderProblems: its GL errors would go
 * with it).
 */
export async function openGame(page: Page, url: string): Promise<void> {
  for (const problem of await renderProblems(page)) fail(problem);
  await page.goto(url, { waitUntil: "commit", timeout: LOAD_TIMEOUT });
  await waitForGame(page);
}

/**
 * Reload the page with extra URL options (client/url-options.ts: `map=test-yard`,
 * `ai=1`, `bots=2v3`), wait until the shaders are built again and warm the
 * GPU up (openGame). For a scenario that needs something other than the
 * default page.
 */
export async function reopen(page: Page, query: string): Promise<void> {
  const url = new URL(page.url());
  for (const [k, v] of new URLSearchParams(query)) url.searchParams.set(k, v);
  await openGame(page, url.toString());
}

/**
 * Reopen on the real-time loop (`?live` for `?manual`) with extra options, keeping the page's others (its map), as
 * `reopen` does; nothing to do when the page is already live with them (SHOT_LIVE=1 and SHOT_QUERY skip the reload).
 */
export async function reopenLive(page: Page, query = ""): Promise<void> {
  const url = new URL(page.url());
  const want = new URLSearchParams(query);
  const have = url.searchParams;
  if (!have.has("manual") && [...want].every(([k, v]) => have.get(k) === v)) return;
  have.delete("manual");
  have.set("live", "");
  for (const [k, v] of want) have.set(k, v);
  await openGame(page, url.toString());
}

/**
 * The page as the desktop app's (the primary client): from the next page opened on, the bridge the app's preload
 * would expose is there (src/client/desktop-api.ts) — a stand-in that keeps what it is asked (`window.__desktop.calls`:
 * "quit", "mode:<mode>") and whose window does as it is told (`window.__desktop.change(mode)`: the app's own F11).
 * The main menu and the pause menu then offer Quit, and the settings page shows the window's row.
 */
export async function asDesktop(page: Page): Promise<void> {
  await page.addInitScript(`(() => {
    const calls = [];
    const heard = new Set();
    let mode = "windowed";
    const change = (m) => { mode = m; for (const f of [...heard]) f(m); };
    window.__desktop = { calls, change, mode: () => mode };
    window.scrimDesktop = {
      quit() { calls.push("quit"); },
      windowMode: () => Promise.resolve(mode),
      setWindowMode(m) { calls.push("mode:" + m); change(m); return Promise.resolve(m); },
      onWindowMode(f) { heard.add(f); return () => heard.delete(f); },
    };
  })()`);
}

/**
 * Render one frame and wait for the GPU: the first frame after the shaders
 * are built still takes the driver tens of seconds (it finishes each program
 * on first use), longer than a screenshot should wait. The harness warms every
 * page up (waitForGame); a scenario calls this itself after something that
 * draws with programs not used before (a weather switch, say).
 */
export async function warmUp(page: Page): Promise<void> {
  const ms = await page.evaluate(
    "(() => { const g = __scrim.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Math.round(performance.now() - t); })()",
  );
  console.log(`[shot] warm-up frame: ${ms} ms`);
}

/** Fail the run (exit code 1) with a message, without stopping the scenario. */
export function fail(message: string): void {
  console.log(`[shot] CHECK FAILED: ${message}`);
  process.exitCode = 1;
}
