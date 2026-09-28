/**
 * The perf scenarios' fight (PLAN §9): a 3 v 3 on Dust Yard (?bots=2v3), the
 * soldiers placed facing each other across the courtyard, a smoke lobbed
 * between the teams and an HE on the nearest enemy, stepped tick by tick so
 * the measured frame is the same on every run.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run } from "./common";

export const FIRE = 1;
const ALT = 2;
export const js = (v: unknown): string => JSON.stringify(v);

/** The page options every perf scenario runs with (pass them as SHOT_QUERY to skip a reload). */
export const PERF_QUERY = "bots=2v3&ai=1";

/**
 * Reload with PERF_QUERY unless the harness already opened the page with it
 * (a reload right after the first build can wait a long time on a GPU process
 * still optimising the first page's programs).
 */
export async function openPerf(page: Page): Promise<void> {
  const have = new URL(page.url()).searchParams;
  if ([...new URLSearchParams(PERF_QUERY)].every(([k, v]) => have.get(k) === v)) return;
  await reopen(page, PERF_QUERY);
}

/** Where the fight is framed (the camera is pinned here for every measured frame). */
export const VIEW = { x: 28, y: 13 };
/** Roster with ?bots=2v3: Player, Viper, Hawk, Cobra, Falcon, Jackal (addBots interleaves them). */
export const PLACES: Record<string, [number, number]> = {
  Player: [24.5, 14.5],
  Hawk: [22.5, 16.5],
  Falcon: [23.5, 11.5],
  Viper: [32.5, 13.5],
  Cobra: [34.5, 15.5],
  Jackal: [31.5, 11.5],
};
/** Aim the player at the nearest enemy it can see (else east); the target's name. */
const ENGAGE = `(() => {
  const g = __echo.game; const me = g.sim.soldier(g.localId);
  if (!me || !me.alive) return "";
  const foes = g.sim.state.soldiers.filter((s) => s.alive && s.team !== me.team && g.visibility.canSee(s.x, s.y));
  foes.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
  const f = foes[0];
  __echo.setAim(f ? f.x : me.x + 8, f ? f.y : me.y);
  return f ? f.name : "";
})()`;

/** Step tick by tick (64 Hz) holding `cmd`, re-aiming each tick, until page JS `cond` holds or `max` s pass. */
const stepUntil = (page: Page, cond: string, max: number, cmd: Record<string, unknown> | null): Promise<unknown> =>
  run(
    page,
    `(() => { const g = __echo.game; const before = g.forced; let t = 0;
      try { while (t < ${max}) { ${ENGAGE}; g.forced = ${cmd ? `{ ...before, ...${js(cmd)} }` : "before"}; g.advance(1 / 64, false); t += 1 / 64; if (${cond}) break; } }
      finally { g.forced = before; }
      g.render(); return t; })()`,
  );

/** Throw the held grenade kind at (x, y): full throw (Fire) or lob (Alt). */
async function throwGrenade(page: Page, kind: "he" | "smoke", x: number, y: number, lob: boolean): Promise<void> {
  await run(page, `__echo.debugStep(0.05, 64, { slot: 3 })`);
  await run(page, `(() => { __echo.game.sim.soldier(__echo.game.localId).grenadeKind = ${js(kind)}; })()`);
  await run(page, `__echo.setAim(${x}, ${y})`);
  await run(page, `__echo.debugStep(0.45, 64)`);
  await run(page, `__echo.debugStep(0.3, 64, { buttons: ${lob ? ALT : FIRE} })`);
  // Release (the throw), let it leave the hand, then back to the gun.
  await run(page, `__echo.debugStep(0.3, 64)`);
  await run(page, `__echo.debugStep(0.05, 64, { slot: 0 })`);
}

/** The fight up to the frame that is measured: the smoke lobbed between the teams, then an HE, measured just after it blows. */
export async function stageFight(page: Page): Promise<void> {
  const ids = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.map((s) => [s.name, s.id]))`)) as string) as [string, number][];
  for (const [name, id] of ids) {
    const at = PLACES[name];
    if (at) await run(page, `__echo.teleport(${at[0]}, ${at[1]}, ${id})`);
  }
  await run(page, `(() => { window.__blasts = 0; __echo.game.sim.events.on("explode", () => window.__blasts++); })()`);
  await stepUntil(page, "false", 0.8, { buttons: FIRE });
  await throwGrenade(page, "smoke", 28.5, 12.5, true);
  await stepUntil(page, "false", 1.0, { buttons: FIRE });
  const target = (await run(page, ENGAGE)) as string;
  const foe = JSON.parse((await run(page, `JSON.stringify(__echo.game.sim.state.soldiers.find((s) => s.name === ${js(target || "Viper")}))`)) as string) as { x: number; y: number };
  await throwGrenade(page, "he", foe.x, foe.y, false);
  const t = (await stepUntil(page, "window.__blasts > 0", 4, { buttons: FIRE })) as number;
  if (!((await run(page, "window.__blasts")) as number)) fail("the HE never went off");
  await stepUntil(page, "false", 0.25, { buttons: FIRE });
  console.log(`[perf] HE after ${t.toFixed(2)} s; ${await run(page, `JSON.stringify(__echo.ext.effects.stats().events)`)}`);
}
