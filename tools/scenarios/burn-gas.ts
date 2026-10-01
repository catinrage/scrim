/**
 * The burn paths and the gas (the burn-gas round) on Dust Yard, fog of war off, bots still — three stills:
 *
 *   burn-night: a flamethrower poured and swept over the floor by the courtyard's south wall (splashes of burnt fuel,
 *               embers, its patches burning), then the laser swept along the wall's face and across the floor (its
 *               burn strokes, the hot line cooling over them) — at night
 *   melt-snow:  the laser fired level across the snowy courtyard, once east and once on a diagonal: the strips it
 *               melts under its beam (bare wet ground, a slush rim, ragged edges — never a staircase of squares)
 *   gas-golden: a gas grenade's cloud on a breeze with a soldier standing in it, at golden hour: a thin lit volume
 *               he shows through
 *
 * BURN_GAS_PARTS="burn,melt,gas" picks the parts (all by default).
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { FIRE, hold, warmUp } from "./effects-kit";
import { hud } from "./looks-kit";
import { frameAt, put, recruit, stage } from "./signature-kit";
import { js } from "./soldier-kit";
import { weatherNow } from "./weather";

type Snap = (n: string) => Promise<void>;

const parts = (): Set<string> => new Set((process.env.BURN_GAS_PARTS ?? "burn,melt,gas").split(","));

/** What the renderer has stamped so far and what the beams and areas drew last frame (the run's log). */
async function logState(page: Page, label: string): Promise<void> {
  const s = await run(
    page,
    `JSON.stringify({ decals: __scrim.game.renderer.decals.stamped, faces: __scrim.game.renderer.decals.faces.stamped, beams: __scrim.ext.beams.stats(), areas: __scrim.ext.areas.stats() })`,
  );
  console.log(`[burn-gas] ${label}: ${s}`);
}

/** Hold Fire (and `extra`, e.g. an aim height) while the aim point runs from (x0, y0) to (x1, y1) over `s` s, tick by tick. */
async function sweep(page: Page, x0: number, y0: number, x1: number, y1: number, s: number, extra: Record<string, unknown> = {}): Promise<void> {
  await run(
    page,
    `(() => { const g = __scrim.game; const before = g.forced; g.forced = { ...before, buttons: ${FIRE}, ...${js(extra)} }; const n = ${Math.round(s * 64)};
      try { for (let i = 0; i < n; i++) { const k = i / Math.max(1, n - 1); const e = k * k * (3 - 2 * k);
        g.aimOverride = { x: ${x0} + (${x1 - x0}) * e, y: ${y0} + (${y1 - y0}) * e }; g.advance(1 / 64, false); } }
      finally { g.forced = before; g.aimOverride = null; }
      g.render(); })()`,
  );
}

/** Put `item` in soldier `id`'s hands at (x, y), aiming at (ax, ay), cool and full; let it come up. */
async function wield(page: Page, id: number, item: string, x: number, y: number, ax: number, ay: number): Promise<void> {
  await put(page, id, x, y, Math.atan2(ay - y, ax - x), item);
  await run(page, `(() => { const it = __scrim.held(); if (it?.instance) { it.instance.heat = 0; it.instance.locked = false; } __scrim.setAim(${ax}, ${ay}); })()`);
  await hold(page, 0.4);
}

/** The flamethrower over the floor by the south wall, then the laser along the wall's face and across the floor. */
async function burnPart(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("night")`);
  await wield(page, me, "flamethrower", 26.2, 23.9, 29.4, 24.9);
  await sweep(page, 29.2, 24.6, 29.8, 26.2, 1.3);
  await wield(page, me, "laser-rifle", 21.2, 23.7, 19.6, 27);
  await sweep(page, 19.6, 27, 23.2, 27, 1.0);
  // Down onto the floor (an aim point on it): the end sweeps a curve across the sand.
  await sweep(page, 19.9, 25.9, 23.4, 25.1, 0.8, { aimZ: 0 });
  await hold(page, 0.12);
  await logState(page, "burn");
  await frameAt(page, snap, "burn-night", [24.6, 25, 7]);
}

/** Snow on the courtyard: the laser fired level east, then on a diagonal. */
async function meltPart(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `__scrim.timeOfDay("noon")`);
  await weatherNow(page, "snow", { intensity: 0.5, ground: { snowCover: 1 } });
  await wield(page, me, "laser-rifle", 24.2, 13.5, 38, 13.5);
  await sweep(page, 38, 13.5, 38, 13.9, 0.7);
  await wield(page, me, "laser-rifle", 24.2, 13.5, 36.5, 9.5);
  await sweep(page, 36.5, 9.6, 35.4, 9.6, 0.7);
  await hold(page, 0.3);
  await logState(page, "melt");
  await frameAt(page, snap, "melt-snow", [30.2, 12.2, 8]);
  await weatherNow(page, "clear");
}

/** A gas cloud on a breeze across the courtyard, a soldier standing in it. */
async function gasPart(page: Page, snap: Snap, me: number): Promise<void> {
  await run(page, `(() => { __scrim.timeOfDay("golden"); __scrim.ext.areas.clear(); const r = __scrim.game.sim.rules; r.windX = 1.6; r.windY = 0.4; })()`);
  await put(page, me, 36.8, 17.2, 0.3);
  const foe = await recruit(page, 1, "Viper");
  await put(page, foe, 42.6, 20.4, Math.PI * 0.9);
  await run(page, `__scrim.ext.areas.start("gas", 41.8, 20.3)`);
  await hold(page, 3.2);
  await logState(page, "gas");
  await frameAt(page, snap, "gas-golden", [42.4, 20.2, 10]);
  await run(page, `(() => { const r = __scrim.game.sim.rules; r.windX = 0; r.windY = 0; __scrim.ext.areas.clear(); })()`);
}

export const BURN_GAS_SCENARIOS: Scenarios = {
  async "burn-gas"(page, shoot) {
    // BURN_GAS_DRY=1: the run and its log, no stills.
    const snap: Snap = process.env.BURN_GAS_DRY ? async () => {} : shoot;
    const want = parts();
    const [me] = await stage(page, { time: "night", ai: false, fog: false, god: true });
    await hud(page, false);
    await warmUp(page);
    if (want.has("burn")) await burnPart(page, snap, me!);
    if (want.has("melt")) await meltPart(page, snap, me!);
    if (want.has("gas")) await gasPart(page, snap, me!);
  },
};
