/**
 * Helpers for the effects track's scenarios (tools/scenarios/effects.ts):
 * stepping tick by tick until an effect happens (so a 60 ms flash is caught),
 * firing, holding and throwing grenades, pinning the camera, and reading
 * `__echo.ext.effects.stats()`.
 */
import type { Page } from "playwright-core";
import { fail, run } from "./common";

export const js = (v: unknown): string => JSON.stringify(v);

/** Button bits (sim/command.ts BUTTON). */
export const FIRE = 1;
export const ALT = 2;
export const RELOAD = 4;

export interface FxStats {
  glow: number;
  lit: number;
  lights: number;
  shocks: number;
  events: Record<string, number>;
  hidden: number;
  dropped: number;
  wallMarks: number;
  arcDots: number;
  smokePuffs: number;
  decals: { pending: number; prints: number; hidden: number; sent: number; dropped: number };
}

export const stats = async (page: Page): Promise<FxStats> => JSON.parse((await run(page, "JSON.stringify(__echo.ext.effects.stats())")) as string) as FxStats;

/** Bots stand still, the player cannot die; the hour (a preset or hours). */
export async function still(page: Page, time: number | string = "golden"): Promise<void> {
  await run(page, `(() => { Object.assign(__echo.game.settings, { botsAi: false, godMode: true }); __echo.game.applySettings(); __echo.timeOfDay(${js(time)}); })()`);
}

/** Render once and wait for the GPU (software GL builds each shader on first use). */
export async function warmUp(page: Page): Promise<void> {
  const ms = await run(page, `(() => { const g = __echo.game; const gl = g.renderer.gl; const t = performance.now(); g.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return Math.round(performance.now() - t); })()`);
  console.log(`[fx] warm-up frame: ${ms} ms`);
}

/**
 * Advance tick by tick (64 fps, forcing `cmd`) until `cond` (page JS; `fx()`
 * is the effects' stats) holds or `max` seconds pass, then render once.
 */
export async function stepUntil(page: Page, cond: string, max: number, cmd: Record<string, unknown> | null = null): Promise<number> {
  const force = cmd ? `g.forced = { ...before, ...${js(cmd)} };` : "";
  return (await run(
    page,
    `(() => { const g = __echo.game; const before = g.forced; ${force} let t = 0; const fx = () => __echo.ext.effects.stats();
      try { while (t < ${max}) { g.advance(1 / 64, false); t += 1 / 64; if (${cond}) break; } } finally { g.forced = before; }
      g.render(); return t; })()`,
  )) as number;
}

/** Step `seconds` holding `cmd` (tick by tick), then render. */
export const hold = (page: Page, seconds: number, cmd: Record<string, unknown> | null = null): Promise<number> => stepUntil(page, "false", seconds, cmd);

/** How many of an effects event have happened. */
export const eventCount = async (page: Page, event: string): Promise<number> => (await stats(page)).events[event] ?? 0;

/** Hold Fire (plus `extra` buttons) until `n` more shots have gone off, then render: the last flash is in the frame. */
export async function fireShots(page: Page, n: number, extra = 0, max = 3): Promise<void> {
  const start = await eventCount(page, "shot");
  await stepUntil(page, `(fx().events.shot || 0) >= ${start + n}`, max, { buttons: FIRE | extra });
}

/** Put `weapon` in the local player's hands, drawn and loaded. */
export async function arm(page: Page, weapon: string): Promise<void> {
  await run(
    page,
    `(() => { const s = __echo.game.sim.soldier(__echo.game.localId); const slot = ${js(weapon)} === "sidearm" ? 1 : 0;
      s.slots[slot] = { id: ${js(weapon)}, mag: 20, reserve: 90 }; s.activeSlot = slot; s.drawTimer = 0; s.reloadStage = "idle"; s.reloadTimer = 0; s.fireCooldown = 0; })()`,
  );
}

/** Put a grenade of `kind` in the local player's hand, drawn and ready. */
export async function grenadeInHand(page: Page, kind: string): Promise<void> {
  await run(page, `(() => { const s = __echo.game.sim.soldier(__echo.game.localId); s.activeSlot = 3; s.grenadeKind = ${js(kind)}; s.drawTimer = 0; s.actionTimer = 0; s.grenadeHold = 0; })()`);
}

/** Search the aim points on a grid for a throw that ends inside a box (x0, y0)–(x1, y1) with `bounces`+ bounces. */
export async function findThrow(page: Page, box: [number, number, number, number], grid: [number, number, number, number], bounces: number, lob = false): Promise<{ x: number; y: number } | null> {
  return (await run(
    page,
    `(() => { const [x0, y0, x1, y1] = ${js(box)}; const [gx0, gy0, gx1, gy1] = ${js(grid)};
      for (let y = gy0; y <= gy1; y += 0.25) for (let x = gx0; x <= gx1; x += 0.25) {
        const a = __echo.ext.effects.arc(x, y, ${lob}); if (!a) return null;
        if (a.bounces >= ${bounces} && a.end.x > x0 && a.end.x < x1 && a.end.y > y0 && a.end.y < y1) return { x, y };
      } return null; })()`,
  )) as { x: number; y: number } | null;
}

/** Pin the camera (x, y, view height), or null to follow again. */
export const pin = (page: Page, x: number, y: number, viewHeight: number): Promise<unknown> => run(page, `__echo.camera(${js({ x, y, viewHeight })})`);
export const unpin = (page: Page): Promise<unknown> => run(page, "__echo.camera(null)");

export function expectEvents(s: FxStats, what: Record<string, number>, label: string): void {
  for (const [k, n] of Object.entries(what)) if ((s.events[k] ?? 0) < n) fail(`${label}: expected ${n}+ ${k}, saw ${s.events[k] ?? 0}`);
}

/** The local soldier's post layers this frame. */
export const postState = async (page: Page): Promise<Record<string, number>> =>
  JSON.parse((await run(page, `JSON.stringify((({ whiteout, afterimage, damage, damageDir, lowHp, scope, flash }) => ({ whiteout, afterimage, damage, damageDir, lowHp, scope, flash: flash[3] }))(__echo.game.post))`)) as string) as Record<string, number>;

/** The local soldier takes a blow travelling along `angle` (world, y down) without the sim's damage. */
export const hitMe = (page: Page, angle: number, damage: number): Promise<unknown> =>
  run(
    page,
    `(() => { const me = __echo.game.sim.soldier(__echo.game.localId); __echo.game.sim.events.emit("hit", { targetId: me.id, targetKind: "soldier", attackerId: -1, source: "carbine", damage: ${damage}, armourDamage: 0, hpLeft: me.hp, x: me.x, y: me.y, z: 1.2, angle: ${angle}, headshot: false }); })()`,
  );
