/**
 * Team skins (soldier track): four faction looks per team, like Counter-Strike's.
 *
 *  - skins-perf: the GPU cost of the soldiers' draws with six soldiers of mixed skins (GPU timer
 *                queries, detailed per shader: `ent:soldier`), close up and at play zoom, 1080p.
 *                SKINS_ROUNDS (default 4) benches per zoom; it runs on a build without skins too
 *                (the skins it sets are then ignored), for a before / after.
 */
import type { Page } from "playwright-core";
import { run, type Scenarios } from "./common";
import { js, place, recruit, stage, warmUp, type Weapon } from "./soldier-kit";

/** The group's centre on the courtyard's paving (Dust Yard). */
const AT = { x: 30.5, y: 21.3 };

/** Give soldier `id` its team's skin `skin` (a build without skins ignores it). */
export const wear = (page: Page, id: number, skin: number): Promise<unknown> =>
  run(page, `(() => { const sim = __echo.game.sim; if (sim.setSkin) sim.setSkin(${id}, ${skin}); else sim.soldier(${id}).skin = ${skin}; })()`);

/** Soldiers [raiders..., force...] of each team (the player and Viper first), `n` a side. */
export async function squads(page: Page, n: number): Promise<{ raiders: number[]; force: number[] }> {
  const ids = (await run(page, `__echo.game.sim.state.soldiers.map((s) => s.id)`)) as number[];
  const raiders = [ids[0]!];
  const force = [ids[1]!];
  while (raiders.length < n) raiders.push(await recruit(page, 0, `R${raiders.length}`));
  while (force.length < n) force.push(await recruit(page, 1, `F${force.length}`));
  return { raiders, force };
}

async function resize(page: Page, w: number, h: number): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await run(page, `(() => { const r = __echo.game.renderer; r.renderScale = 1; r.resize(true); return [r.width, r.height]; })()`);
}

interface Bench {
  gpu: { median: number; medians: Record<string, number>; details: Record<string, number> };
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;

export const SKINS_SCENARIOS: Scenarios = {
  async "skins-perf"(page, snap) {
    await stage(page, "golden", false);
    const { raiders, force } = await squads(page, 3);
    const guns: Weapon[] = ["carbine", "scattergun", "longshot"];
    for (let i = 0; i < 3; i++) {
      await place(page, raiders[i]!, AT.x - 1.6 + i * 1.6, AT.y - 0.8, 0.3 * i, guns[i]);
      await place(page, force[i]!, AT.x - 1.6 + i * 1.6, AT.y + 0.8, Math.PI - 0.3 * i, guns[i]);
      await wear(page, raiders[i]!, i + 1);
      await wear(page, force[i]!, (i + 1) % 4);
    }
    await run(page, `__echo.setAim(${AT.x + 8}, ${AT.y})`);
    await run(page, `__echo.debugStep(0.5)`);
    await warmUp(page);
    await resize(page, 1920, 1080);
    await run(page, `document.getElementById("ui").style.visibility = "hidden"`);
    await run(page, `__echo.ext.perf.settle(${Number(process.env.SKINS_SETTLE ?? 8000)})`);
    const rounds = Number(process.env.SKINS_ROUNDS ?? 4);
    for (const [label, view] of [
      ["close", 5],
      ["play", 15],
    ] as const) {
      await run(page, `__echo.camera(${js({ x: AT.x, y: AT.y, viewHeight: view })}); __echo.game.render()`);
      await snap(`perf-${label}`);
      const soldier: number[] = [];
      const shadow: number[] = [];
      const entities: number[] = [];
      const total: number[] = [];
      for (let r = 0; r < rounds; r++) {
        const b = JSON.parse((await run(page, `__echo.ext.perf.bench(120, { detailed: true }).then(JSON.stringify)`)) as string) as Bench;
        soldier.push(b.gpu.details["ent:soldier"] ?? 0);
        shadow.push(b.gpu.details["ent:soldier-shadow"] ?? 0);
        entities.push(b.gpu.medians.entities ?? 0);
        total.push(b.gpu.median);
      }
      const f = (xs: number[]) => `${median(xs).toFixed(3)} [${xs.map((x) => x.toFixed(3)).join(" ")}]`;
      console.log(`[skins] ${label} (6 soldiers, 1080p): soldier ${f(soldier)} · shadow ${f(shadow)} · entities pass ${f(entities)} · GPU total ${f(total)} ms`);
    }
    await run(page, `document.getElementById("ui").style.visibility = ""`);
    await run(page, `__echo.camera(null)`);
  },
};
