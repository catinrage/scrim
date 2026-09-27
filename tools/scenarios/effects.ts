/**
 * effects track scenarios (own file), on Dust Yard with the bots still:
 *
 * - `fx-burst`: the golden-hour rifle burst across the courtyard (PLAN §8
 *   moment 1): flash, light, tracers, casings on the paving, the far wall
 *   sparking and chipping; close-ups of the wall and the brass.
 *
 * Frames are taken right after a shot (stepUntil) so the 60 ms flash is in
 * them. Every scenario fails the run if an effect it expects never happened.
 */
import type { Page } from "playwright-core";
import { fail, run, type Scenarios } from "./common";

const js = (v: unknown) => JSON.stringify(v);

interface FxStats {
  glow: number;
  lit: number;
  lights: number;
  shocks: number;
  events: Record<string, number>;
  hidden: number;
  dropped: number;
  wallMarks: number;
  decals: { pending: number; prints: number; hidden: number; sent: number; dropped: number };
}

const stats = async (page: Page): Promise<FxStats> => JSON.parse((await run(page, "JSON.stringify(__echo.ext.effects.stats())")) as string) as FxStats;

/** Bots stand still, the player cannot die, golden hour unless told otherwise. */
async function still(page: Page, time: number | string = "golden"): Promise<void> {
  await run(page, `(() => { Object.assign(__echo.game.settings, { botsAi: false, godMode: true }); __echo.game.applySettings(); __echo.timeOfDay(${js(time)}); })()`);
}

/** Render once and wait for the GPU (software GL builds each shader on first use). */
async function warmUp(page: Page): Promise<void> {
  const ms = await run(page, `(() => { const g = __echo.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Math.round(performance.now() - t); })()`);
  console.log(`[fx] warm-up frame: ${ms} ms`);
}

/**
 * Advance tick by tick (64 fps, forcing `cmd`) until `cond` (page JS) holds or
 * `max` seconds pass, then render once. Returns the seconds stepped.
 */
async function stepUntil(page: Page, cond: string, max: number, cmd: Record<string, unknown> | null = null): Promise<number> {
  const force = cmd ? `g.forced = { ...before, ...${js(cmd)} };` : "";
  return (await run(
    page,
    `(() => { const g = __echo.game; const before = g.forced; ${force} let t = 0; const fx = () => __echo.ext.effects.stats();
      try { while (t < ${max}) { g.advance(1 / 64, false); t += 1 / 64; if (${cond}) break; } } finally { g.forced = before; }
      g.render(); return t; })()`,
  )) as number;
}

const shots = "fx().events.shot || 0";

/** Button bits (sim/command.ts BUTTON). */
const FIRE = 1;
const ALT = 2;
const RELOAD = 4;

/** Hold Fire (plus `extra` buttons) until `n` more shots have gone off, then render: the last flash is in the frame. */
async function fireShots(page: Page, n: number, extra = 0, max = 3): Promise<void> {
  const start = (await stats(page)).events.shot ?? 0;
  await stepUntil(page, `(${shots}) >= ${start + n}`, max, { buttons: FIRE | extra });
}

async function pin(page: Page, x: number, y: number, viewHeight: number): Promise<void> {
  await run(page, `__echo.camera(${js({ x, y, viewHeight })})`);
}

async function unpin(page: Page): Promise<void> {
  await run(page, "__echo.camera(null)");
}

function expectEvents(s: FxStats, what: Record<string, number>, label: string): void {
  for (const [k, n] of Object.entries(what)) if ((s.events[k] ?? 0) < n) fail(`${label}: expected ${n}+ ${k}, saw ${s.events[k] ?? 0}`);
}

export const EFFECTS_SCENARIOS: Scenarios = {
  /** PLAN §8 moment 1: a carbine emptied across the golden-hour courtyard. */
  async "fx-burst"(page, snap) {
    await still(page);
    await run(page, "__echo.teleport(27.5, 18.5)");
    await run(page, "__echo.setAim(39.4, 13.5)");
    await run(page, "__echo.debugStep(0.4)");
    await warmUp(page);
    await snap("before");
    await fireShots(page, 5);
    await snap("mid-burst");
    await stepUntil(page, "false", 2 / 64, { buttons: FIRE });
    await fireShots(page, 3);
    await stepUntil(page, "false", 3 / 64, { buttons: FIRE });
    await snap("tracers");
    await fireShots(page, 6);
    await run(page, "__echo.debugStep(0.7)");
    await snap("after-burst");
    const s = await stats(page);
    console.log(`[fx] after the burst: ${js(s)}`);
    expectEvents(s, { shot: 14, bullet: 14, impact: 10 }, "burst");
    if (s.wallMarks < 5) fail(`only ${s.wallMarks} bullet holes on the wall`);
    // Close-ups: the far wall's faces (seen from the west, as the shooter sees them), the brass on the paving.
    await pin(page, 35.5, 15.5, 5);
    await run(page, "__echo.debugStep(0.02)");
    await snap("wall-close");
    await pin(page, 28.3, 20, 3.5);
    await run(page, "__echo.debugStep(0.02)");
    await snap("casings-close");
    // A second burst seen closer, the flash and tracers large.
    await pin(page, 31, 16.5, 8);
    await fireShots(page, 4);
    await snap("close-flash");
    await stepUntil(page, "false", 3 / 64, { buttons: FIRE });
    await snap("close-tracers");
    await unpin(page);
  },
};
