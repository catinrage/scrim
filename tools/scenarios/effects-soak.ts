/**
 * `fx-soak` (effects track): a bot firefight on Dust Yard (?ai=1&bots=3v3)
 * with two HEs going off in the middle of it. Checks, every half second of
 * game time, that the particle pools, effect lights and screen warps stay in
 * budget, that nothing in the particle batches is NaN, that the blasts still
 * draw their fire when the pools are busy, and how long a frame of effects
 * takes on the CPU; snaps the fight around each blast.
 */
import type { Page } from "playwright-core";
import { fail, reopen, run } from "./common";
import { js, pin, stats, unpin, warmUp } from "./effects-kit";

/** Budgets the effects promise (effects-core.ts, frame-uniforms.ts). */
const MAX_FX_LIGHTS = 10;
const MAX_LIGHTS = 16;
const MAX_FX_SHOCKS = 6;

interface Sample {
  t: number;
  glow: number;
  lit: number;
  glowCap: number;
  litCap: number;
  fxLights: number;
  shocks: number;
  bad: number;
  fire: number;
  ms: number;
}

/** Advance `seconds` tick by tick without drawing, then render once; returns what the pools hold. */
async function step(page: Page, seconds: number): Promise<Sample> {
  return JSON.parse(
    (await run(
      page,
      `(() => { const g = __scrim.game; let worst = 0; const n = Math.round(${seconds} * 64);
        for (let i = 0; i < n; i++) { const t0 = performance.now(); g.advance(1 / 64, false); worst = Math.max(worst, performance.now() - t0); }
        g.render();
        const fx = __scrim.ext.effects.stats();
        let bad = 0; let fire = 0;
        for (const pool of [g.glow, g.lit]) { const b = pool.batch(); for (let i = 0; i < b.count * 12; i++) if (!Number.isFinite(b.data[i])) bad++; }
        for (let i = 0; i < g.lit.count; i++) if (Math.floor(g.lit.peek(i).kind) === 11) fire++;
        return JSON.stringify({ t: fx.time, glow: g.glow.count, lit: g.lit.count, glowCap: g.glow.capacity, litCap: g.lit.capacity,
          fxLights: fx.lights, shocks: fx.shocks, bad, fire, ms: Math.round(worst * 10) / 10 }); })()`,
    )) as string,
  ) as Sample;
}

function check(s: Sample, label: string): void {
  if (s.glow > s.glowCap || s.lit > s.litCap) fail(`${label}: a pool over capacity ${js(s)}`);
  if (s.fxLights > MAX_FX_LIGHTS) fail(`${label}: ${s.fxLights} effect lights (max ${MAX_FX_LIGHTS})`);
  if (s.shocks > MAX_FX_SHOCKS) fail(`${label}: ${s.shocks} screen warps (max ${MAX_FX_SHOCKS})`);
  if (s.bad > 0) fail(`${label}: ${s.bad} non-finite numbers in the particle batches`);
}

/** Where the fight is: the middle of the living soldiers. */
async function fightCentre(page: Page): Promise<{ x: number; y: number }> {
  return JSON.parse(
    (await run(
      page,
      `(() => { const alive = __scrim.game.sim.state.soldiers.filter((s) => s.alive); const n = Math.max(1, alive.length);
        return JSON.stringify({ x: alive.reduce((m, s) => m + s.x, 0) / n, y: alive.reduce((m, s) => m + s.y, 0) / n }); })()`,
    )) as string,
  ) as { x: number; y: number };
}

/** An HE goes off at (x, y) (the effects only: the sim does not know). */
const blast = (page: Page, x: number, y: number, id: number): Promise<unknown> =>
  run(page, `(() => { const g = __scrim.game; g.sim.events.emit("explode", { grenadeId: ${id}, ownerId: g.localId, x: ${x}, y: ${y}, z: g.sim.map.groundAt(${x}, ${y}), radius: 4.5 }); })()`);

export async function soak(page: Page, snap: (name: string) => Promise<void>): Promise<void> {
  await reopen(page, "ai=1&bots=3v3");
  await run(page, `(() => { Object.assign(__scrim.game.settings, { godMode: true }); __scrim.game.applySettings(); __scrim.timeOfDay("golden"); })()`);
  await warmUp(page);
  const samples: Sample[] = [];
  let worstMs = 0;
  let maxLit = 0;
  let maxGlow = 0;
  for (let k = 0; k < 40; k++) {
    if (k === 12 || k === 18) {
      const c = await fightCentre(page);
      const fireBefore = (await step(page, 0)).fire;
      await blast(page, c.x, c.y, 900 + k);
      await pin(page, c.x, c.y, 15);
      const s = await step(page, 3 / 64);
      if (s.fire <= fireBefore) fail(`the HE at ${k / 2} s drew no fire (pools ${s.glow} / ${s.lit})`);
      await snap(`he-${k / 2}s`);
      samples.push(await step(page, 0.3));
      await snap(`he-${k / 2}s-after`);
      await unpin(page);
      continue;
    }
    const s = await step(page, 0.5);
    samples.push(s);
    check(s, `t=${s.t.toFixed(1)}`);
    worstMs = Math.max(worstMs, s.ms);
    maxLit = Math.max(maxLit, s.lit);
    maxGlow = Math.max(maxGlow, s.glow);
    if (k === 8) {
      const c = await fightCentre(page);
      await pin(page, c.x, c.y, 15);
      await step(page, 0);
      await snap("firefight");
      await unpin(page);
    }
  }
  for (const s of samples) check(s, `t=${s.t.toFixed(1)}`);
  const fx = await stats(page);
  console.log(`[fx] soak: worst tick ${worstMs} ms (sim + effects + particles, no render); pools peaked at ${maxGlow} glow / ${maxLit} lit; ${js(fx.events)} dropped ${fx.dropped} hidden ${fx.hidden}`);
  if ((fx.events.shot ?? 0) < 20) fail(`only ${fx.events.shot ?? 0} shots in the firefight`);
}
